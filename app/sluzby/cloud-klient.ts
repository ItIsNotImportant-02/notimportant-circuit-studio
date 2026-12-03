/**
 * Synchronizace pracovního prostoru s NICS cloudem (jako ve Fusion 360: soubory jsou na serveru,
 * aplikace pracuje s místní kopií, takže jede i bez připojení, a změny si vyměňuje se serverem).
 *
 * Postup jednoho kola: stáhnout změny ze serveru (od posledního `seq`), pak nahrát místní změny.
 * Když se stejný soubor změnil na obou stranách, vyhraje verze ze serveru a místní se uloží do
 * `.nics-konflikty/` (nic se neztratí, server navíc drží historii všech verzí).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { hashObsahu, platnaCesta } from './cloud-server';

export interface PripojeniCloudu {
  server: string;
  jmeno: string;
  token: string;
}

interface StavSynchronizace {
  server: string;
  jmeno: string;
  seq: number;
  soubory: Record<string, { rev: number; hash: string }>;
}

export interface StavCloudu {
  prihlasen: boolean;
  server?: string;
  jmeno?: string;
  slozka?: string;
  faze: 'odhlaseno' | 'synchronizuji' | 'ok' | 'offline' | 'chyba';
  chyba?: string;
  posledni?: number;
  /** soubory, které čekají na nahrání */
  cekajici?: number;
  konflikty: string[];
  /** zvyšuje se, když synchronizace změnila místní soubory (rozhraní si znovu načte přehled) */
  verzeZmen: number;
}

const STAV = '.nics-cloud.json';
const KONFLIKTY = '.nics-konflikty';

/** Normalizuje adresu serveru: doplní http:// a výchozí port. */
export function adresaServeru(s: string): string {
  let a = s.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(a)) a = `http://${a}`;
  const u = new URL(a);
  if (!u.port && u.protocol === 'http:') u.port = '5190';
  return u.toString().replace(/\/+$/, '');
}

async function volej(server: string, cesta: string, init: RequestInit & { token?: string } = {}): Promise<Response> {
  const { token, ...zbytek } = init;
  let r: Response;
  try {
    r = await fetch(`${server}${cesta}`, { ...zbytek, headers: { ...(zbytek.headers ?? {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    throw Object.assign(new Error(`Server ${server} není dostupný (${(e as Error).message}).`), { offline: true });
  }
  return r;
}

async function chybaOdpovedi(r: Response): Promise<Error> {
  let zprava = `Server odpověděl ${r.status}.`;
  try {
    zprava = ((await r.json()) as { chyba?: string }).chyba ?? zprava;
  } catch {
    /* není JSON */
  }
  return Object.assign(new Error(zprava), { kod: r.status });
}

/** Přihlášení: vrátí token. */
export async function prihlasCloud(server: string, jmeno: string, heslo: string): Promise<PripojeniCloudu> {
  const s = adresaServeru(server);
  const info = await volej(s, '/api/info');
  if (!info.ok || ((await info.json().catch(() => ({}))) as { nazev?: string }).nazev !== 'nics-cloud') throw new Error(`Na adrese ${s} neběží NICS cloud.`);
  const r = await volej(s, '/api/prihlaseni', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jmeno, heslo }) });
  if (!r.ok) throw await chybaOdpovedi(r);
  const j = (await r.json()) as { token: string; jmeno: string };
  return { server: s, jmeno: j.jmeno, token: j.token };
}

/** Všechny soubory místního prostoru (relativní cesty), bez interních souborů synchronizace. */
async function mistniSoubory(koren: string, rel = ''): Promise<string[]> {
  let polozky: import('node:fs').Dirent[];
  try {
    polozky = await fs.readdir(path.join(koren, rel), { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const p of polozky) {
    if (p.name === STAV || p.name === KONFLIKTY || p.name === '.git' || p.name.endsWith('.tmp')) continue;
    const r = rel ? `${rel}/${p.name}` : p.name;
    if (p.isDirectory()) out.push(...(await mistniSoubory(koren, r)));
    else if (p.isFile()) out.push(r);
  }
  return out;
}

const jeVydanaVerze = (c: string) => /(^|\/)verze\/[^/]+\//.test(c);

export class SynchronizaceCloudu {
  stav: StavCloudu;
  private bezi?: Promise<void>;
  private znovu = false;
  private casovac?: NodeJS.Timeout;
  private odlozene?: NodeJS.Timeout;

  constructor(
    readonly pripojeni: PripojeniCloudu,
    readonly slozka: string,
    private readonly priZmenach: () => void = () => undefined,
  ) {
    this.stav = { prihlasen: true, server: pripojeni.server, jmeno: pripojeni.jmeno, slozka, faze: 'synchronizuji', konflikty: [], verzeZmen: 0 };
  }

  /** Pravidelná synchronizace (výchozí každých 20 s). */
  spust(interval = 20_000) {
    this.zastav();
    this.casovac = setInterval(() => void this.synchronizuj().catch(() => undefined), interval);
    this.casovac.unref?.();
  }

  zastav() {
    if (this.casovac) clearInterval(this.casovac);
    if (this.odlozene) clearTimeout(this.odlozene);
    this.casovac = this.odlozene = undefined;
  }

  /** Po místní změně: nahrát za chvíli (víc zápisů najednou jde jedním kolem). */
  naplanuj(zpozdeni = 1500) {
    if (this.odlozene) clearTimeout(this.odlozene);
    this.odlozene = setTimeout(() => void this.synchronizuj().catch(() => undefined), zpozdeni);
    this.odlozene.unref?.();
  }

  private async nactiStav(): Promise<StavSynchronizace> {
    try {
      const s = JSON.parse(await fs.readFile(path.join(this.slozka, STAV), 'utf8')) as StavSynchronizace;
      if (s.server === this.pripojeni.server && s.jmeno === this.pripojeni.jmeno) return s;
    } catch {
      /* první synchronizace */
    }
    return { server: this.pripojeni.server, jmeno: this.pripojeni.jmeno, seq: 0, soubory: {} };
  }

  private async ulozStav(s: StavSynchronizace) {
    const p = path.join(this.slozka, STAV);
    await fs.writeFile(`${p}.tmp`, JSON.stringify(s));
    await fs.rename(`${p}.tmp`, p);
  }

  private soubor(c: string) {
    return path.join(this.slozka, ...platnaCesta(c).split('/'));
  }

  private async hashMistni(c: string): Promise<string | undefined> {
    try {
      return hashObsahu(await fs.readFile(this.soubor(c)));
    } catch {
      return undefined;
    }
  }

  private async zapisMistni(c: string, obsah: Buffer | null) {
    const p = this.soubor(c);
    await fs.chmod(p, 0o644).catch(() => undefined);
    if (obsah === null) {
      await fs.rm(p, { force: true });
      return;
    }
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(`${p}.cloud.tmp`, obsah);
    await fs.rename(`${p}.cloud.tmp`, p);
    if (jeVydanaVerze(c)) await fs.chmod(p, 0o444).catch(() => undefined);
  }

  private async ulozKonflikt(c: string) {
    try {
      const obsah = await fs.readFile(this.soubor(c));
      const cil = path.join(this.slozka, KONFLIKTY, `${new Date().toISOString().replace(/[:.]/g, '-')}`, ...c.split('/'));
      await fs.mkdir(path.dirname(cil), { recursive: true });
      await fs.writeFile(cil, obsah);
      this.stav.konflikty = [...this.stav.konflikty, c].slice(-50);
    } catch {
      /* místní soubor už není */
    }
  }

  /** Jedno kolo synchronizace (souběžná volání se spojí). */
  synchronizuj(): Promise<void> {
    if (this.bezi) {
      this.znovu = true;
      return this.bezi;
    }
    this.bezi = (async () => {
      try {
        do {
          this.znovu = false;
          await this.kolo();
        } while (this.znovu);
      } finally {
        this.bezi = undefined;
      }
    })();
    return this.bezi;
  }

  private async kolo() {
    const { server, token } = this.pripojeni;
    this.stav.faze = 'synchronizuji';
    let zmenenoMistne = false;
    try {
      await fs.mkdir(this.slozka, { recursive: true });
      const s = await this.nactiStav();

      // 1) stáhnout změny ze serveru
      const r = await volej(server, `/api/zmeny?od=${s.seq}`, { token });
      if (!r.ok) throw await chybaOdpovedi(r);
      const { seq, zmeny } = (await r.json()) as { seq: number; zmeny: Array<{ cesta: string; rev: number; hash: string; smazano: boolean }> };
      for (const z of zmeny) {
        const znamy = s.soubory[z.cesta];
        if (znamy && znamy.rev >= z.rev) continue;
        const mistni = await this.hashMistni(z.cesta);
        if (mistni === (z.smazano ? undefined : z.hash)) {
          // obsah už je stejný
          if (z.smazano) delete s.soubory[z.cesta];
          else s.soubory[z.cesta] = { rev: z.rev, hash: z.hash };
          continue;
        }
        const mistneZmeneno = mistni !== undefined && mistni !== znamy?.hash;
        if (mistneZmeneno) await this.ulozKonflikt(z.cesta);
        if (z.smazano) {
          await this.zapisMistni(z.cesta, null);
          delete s.soubory[z.cesta];
        } else {
          const g = await volej(server, `/api/soubor?cesta=${encodeURIComponent(z.cesta)}`, { token });
          if (g.status === 404) continue;
          if (!g.ok) throw await chybaOdpovedi(g);
          const obsah = Buffer.from(await g.arrayBuffer());
          await this.zapisMistni(z.cesta, obsah);
          s.soubory[z.cesta] = { rev: Number(g.headers.get('X-Rev') ?? z.rev), hash: hashObsahu(obsah) };
        }
        zmenenoMistne = true;
      }
      s.seq = Math.max(s.seq, seq);
      await this.ulozStav(s);

      // 2) nahrát místní změny
      const mistni = await mistniSoubory(this.slozka);
      const sada = new Set(mistni);
      let cekajici = 0;
      for (const c of mistni) {
        let obsah: Buffer;
        try {
          obsah = await fs.readFile(this.soubor(c));
        } catch {
          continue;
        }
        const h = hashObsahu(obsah);
        const znamy = s.soubory[c];
        if (znamy?.hash === h) continue;
        cekajici++;
        const p = await volej(server, `/api/soubor?cesta=${encodeURIComponent(c)}&zakladni=${znamy?.rev ?? 0}`, { method: 'PUT', token, body: new Uint8Array(obsah), headers: { 'Content-Type': 'application/octet-stream' } });
        if (p.status === 409) {
          // změněno i jinde: příští kolo stáhne verzi ze serveru a místní uloží jako konflikt
          this.znovu = true;
          continue;
        }
        if (!p.ok) throw await chybaOdpovedi(p);
        const j = (await p.json()) as { rev: number; seq: number };
        s.soubory[c] = { rev: j.rev, hash: h };
        cekajici--;
      }
      for (const c of Object.keys(s.soubory)) {
        if (sada.has(c)) continue;
        const d = await volej(server, `/api/soubor?cesta=${encodeURIComponent(c)}&zakladni=${s.soubory[c].rev}`, { method: 'DELETE', token });
        if (d.status === 409) {
          this.znovu = true;
          continue;
        }
        if (!d.ok) throw await chybaOdpovedi(d);
        delete s.soubory[c];
      }
      await this.ulozStav(s);
      Object.assign(this.stav, { faze: 'ok', chyba: undefined, posledni: Date.now(), cekajici });
    } catch (e) {
      const err = e as Error & { offline?: boolean; kod?: number };
      Object.assign(this.stav, { faze: err.offline ? 'offline' : 'chyba', chyba: err.message });
      if (err.kod === 401) this.stav.chyba = `${err.message} (Předvolby → Cloud)`;
    } finally {
      if (zmenenoMistne) {
        this.stav.verzeZmen++;
        this.priZmenach();
      }
    }
  }
}
