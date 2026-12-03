/**
 * NICS cloud: malý synchronizační server pro pracovní prostory (projekty, bloky, díly…).
 *
 * Běží uvnitř aplikace na počítači, který je pořád zapnutý (Předvolby → Cloud), nebo samostatně
 * (`node dist/cloud/server.mjs --data <složka> --port 5190`). Každý uživatel má vlastní prostor,
 * server drží revize souborů a starší verze (historie), klienti si změny stahují a nahrávají.
 *
 * Bezpečnost: hesla jsou uložená jako scrypt se solí, přihlášení vrací podepsaný token (HMAC,
 * platnost 90 dní), opakované špatné heslo zpomaluje. Přenos je HTTP: přes internet ho provozuj
 * v soukromé síti (Tailscale, ZeroTier) nebo za HTTPS proxy, ne holým přesměrováním portu.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface ZaznamSouboru {
  rev: number;
  hash: string;
  seq: number;
  smazano?: boolean;
  velikost?: number;
  upraveno?: string;
}

interface StavUzivatele {
  seq: number;
  soubory: Record<string, ZaznamSouboru>;
}

interface Uzivatel {
  sul: string;
  hash: string;
  vytvoreno: string;
}

const PLATNOST_TOKENU = 90 * 24 * 3600 * 1000;
const MAX_SOUBOR = 50 * 1024 * 1024;
const JMENO = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/;

export function hashObsahu(b: Buffer | string): string {
  return crypto.createHash('sha256').update(b).digest('hex');
}

/** Bezpečná relativní cesta v prostoru (lomítka, bez .., bez absolutních cest). */
export function platnaCesta(c: string | null | undefined): string {
  if (!c) throw new ChybaHttp(400, 'Chybí cesta.');
  const casti = c.replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  if (!casti.length || casti.some((x) => x === '..' || x.includes('\0') || /^[a-zA-Z]:$/.test(x))) throw new ChybaHttp(400, `Neplatná cesta ${c}.`);
  return casti.join('/');
}

class ChybaHttp extends Error {
  constructor(
    readonly kod: number,
    zprava: string,
    readonly data?: Record<string, unknown>,
  ) {
    super(zprava);
  }
}

export class CloudServer {
  private server?: http.Server;
  private tajemstvi?: Buffer;
  private zamky = new Map<string, Promise<unknown>>();
  private neuspechy = new Map<string, { pocet: number; do: number }>();
  port?: number;

  constructor(readonly slozka: string) {}

  // ------------------------------------------------------------ uživatelé
  private async uzivatele(): Promise<Record<string, Uzivatel>> {
    try {
      return JSON.parse(await fs.readFile(path.join(this.slozka, 'uzivatele.json'), 'utf8'));
    } catch {
      return {};
    }
  }

  private async ulozUzivatele(u: Record<string, Uzivatel>) {
    await fs.mkdir(this.slozka, { recursive: true });
    await zapisAtomicky(path.join(this.slozka, 'uzivatele.json'), JSON.stringify(u, null, 2));
  }

  async seznamUzivatelu(): Promise<string[]> {
    return Object.keys(await this.uzivatele()).sort();
  }

  /** Přidá uživatele nebo změní heslo; heslo null uživatele smaže (data zůstanou na disku). */
  async nastavUzivatele(jmeno: string, heslo: string | null): Promise<void> {
    if (!JMENO.test(jmeno)) throw new Error('Jméno: písmena, číslice, tečka, podtržítko, pomlčka (max. 40 znaků).');
    const u = await this.uzivatele();
    if (heslo === null) delete u[jmeno];
    else {
      if (heslo.length < 6) throw new Error('Heslo musí mít aspoň 6 znaků.');
      const sul = crypto.randomBytes(16).toString('hex');
      u[jmeno] = { sul, hash: crypto.scryptSync(heslo, sul, 32).toString('hex'), vytvoreno: u[jmeno]?.vytvoreno ?? new Date().toISOString() };
    }
    await this.ulozUzivatele(u);
  }

  async overHeslo(jmeno: string, heslo: string): Promise<boolean> {
    const u = (await this.uzivatele())[jmeno];
    if (!u) {
      crypto.scryptSync(heslo, 'x', 32); // stejná doba odpovědi
      return false;
    }
    const h = crypto.scryptSync(heslo, u.sul, 32);
    return crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'));
  }

  private async klic(): Promise<Buffer> {
    if (this.tajemstvi) return this.tajemstvi;
    const p = path.join(this.slozka, 'tajemstvi');
    try {
      this.tajemstvi = Buffer.from(await fs.readFile(p, 'utf8'), 'hex');
    } catch {
      this.tajemstvi = crypto.randomBytes(32);
      await fs.mkdir(this.slozka, { recursive: true });
      await fs.writeFile(p, this.tajemstvi.toString('hex'), { mode: 0o600 });
    }
    return this.tajemstvi;
  }

  async vydejToken(jmeno: string): Promise<string> {
    const telo = `${jmeno}.${Date.now() + PLATNOST_TOKENU}`;
    const podpis = crypto.createHmac('sha256', await this.klic()).update(telo).digest('base64url');
    return `${Buffer.from(telo).toString('base64url')}.${podpis}`;
  }

  async overToken(token: string | undefined): Promise<string> {
    if (!token) throw new ChybaHttp(401, 'Nejsi přihlášený.');
    const [t, podpis] = token.split('.');
    const telo = Buffer.from(t ?? '', 'base64url').toString();
    const ocekavany = crypto.createHmac('sha256', await this.klic()).update(telo).digest('base64url');
    if (!podpis || podpis.length !== ocekavany.length || !crypto.timingSafeEqual(Buffer.from(podpis), Buffer.from(ocekavany))) throw new ChybaHttp(401, 'Neplatné přihlášení, přihlas se znovu.');
    const i = telo.lastIndexOf('.');
    const jmeno = telo.slice(0, i);
    if (Number(telo.slice(i + 1)) < Date.now()) throw new ChybaHttp(401, 'Přihlášení vypršelo, přihlas se znovu.');
    if (!(await this.uzivatele())[jmeno]) throw new ChybaHttp(401, 'Uživatel už neexistuje.');
    return jmeno;
  }

  // ------------------------------------------------------------ soubory
  private koren(jmeno: string) {
    return path.join(this.slozka, 'data', jmeno);
  }

  private async stav(jmeno: string): Promise<StavUzivatele> {
    try {
      return JSON.parse(await fs.readFile(path.join(this.koren(jmeno), 'stav.json'), 'utf8'));
    } catch {
      return { seq: 0, soubory: {} };
    }
  }

  private async ulozStav(jmeno: string, s: StavUzivatele) {
    await fs.mkdir(this.koren(jmeno), { recursive: true });
    await zapisAtomicky(path.join(this.koren(jmeno), 'stav.json'), JSON.stringify(s));
  }

  /** Operace jednoho uživatele jdou za sebou (bez souběhu nad stav.json). */
  private sekvencne<T>(jmeno: string, f: () => Promise<T>): Promise<T> {
    const pred = this.zamky.get(jmeno) ?? Promise.resolve();
    const dalsi = pred.then(f, f);
    this.zamky.set(
      jmeno,
      dalsi.catch(() => undefined),
    );
    return dalsi;
  }

  async zmeny(jmeno: string, od: number) {
    const s = await this.stav(jmeno);
    const zmeny = Object.entries(s.soubory)
      .filter(([, z]) => z.seq > od)
      .map(([cesta, z]) => ({ cesta, rev: z.rev, hash: z.hash, smazano: !!z.smazano }));
    return { seq: s.seq, zmeny };
  }

  async cti(jmeno: string, cesta: string): Promise<{ obsah: Buffer; rev: number }> {
    const s = await this.stav(jmeno);
    const z = s.soubory[cesta];
    if (!z || z.smazano) throw new ChybaHttp(404, `Soubor ${cesta} na serveru není.`);
    return { obsah: await fs.readFile(path.join(this.koren(jmeno), 'soubory', ...cesta.split('/'))), rev: z.rev };
  }

  /** Zápis s kontrolou revize: `zakladni` je revize, ze které klient vycházel (0 = nový soubor). */
  zapis(jmeno: string, cesta: string, zakladni: number, obsah: Buffer | null) {
    return this.sekvencne(jmeno, async () => {
      const s = await this.stav(jmeno);
      const z = s.soubory[cesta];
      const aktualni = z ? z.rev : 0;
      if (aktualni !== zakladni && !(z?.smazano && zakladni === 0)) throw new ChybaHttp(409, `Soubor ${cesta} se mezitím změnil na jiném počítači.`, { rev: aktualni, hash: z?.hash, smazano: !!z?.smazano });
      const soubor = path.join(this.koren(jmeno), 'soubory', ...cesta.split('/'));
      // předchozí obsah do historie (Fusion-like verze souboru)
      if (z && !z.smazano) {
        const hist = path.join(this.koren(jmeno), 'historie', ...cesta.split('/'));
        await fs.mkdir(hist, { recursive: true });
        await fs.copyFile(soubor, path.join(hist, `r${z.rev}`)).catch(() => undefined);
      }
      s.seq += 1;
      if (obsah === null) {
        if (!z || z.smazano) return { rev: aktualni, seq: s.seq - 1 };
        await fs.rm(soubor, { force: true });
        s.soubory[cesta] = { rev: aktualni + 1, hash: '', seq: s.seq, smazano: true, upraveno: new Date().toISOString() };
      } else {
        await fs.mkdir(path.dirname(soubor), { recursive: true });
        await zapisAtomicky(soubor, obsah);
        s.soubory[cesta] = { rev: aktualni + 1, hash: hashObsahu(obsah), seq: s.seq, velikost: obsah.length, upraveno: new Date().toISOString() };
      }
      await this.ulozStav(jmeno, s);
      return { rev: s.soubory[cesta].rev, seq: s.seq };
    });
  }

  // ------------------------------------------------------------ HTTP
  async obsluz(req: http.IncomingMessage, res: http.ServerResponse) {
    const odpovez = (kod: number, data: unknown) => {
      res.writeHead(kod, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      const cesta = url.pathname;
      if (cesta === '/api/info') return odpovez(200, { nazev: 'nics-cloud', verze: 1 });
      if (cesta === '/api/prihlaseni' && req.method === 'POST') {
        const ip = req.socket.remoteAddress ?? '?';
        const n = this.neuspechy.get(ip);
        if (n && n.pocet >= 10 && n.do > Date.now()) throw new ChybaHttp(429, 'Moc pokusů o přihlášení, zkus to za pár minut.');
        const { jmeno, heslo } = JSON.parse((await telo(req, 10_000)).toString('utf8') || '{}') as { jmeno?: string; heslo?: string };
        if (!jmeno || !heslo || !(await this.overHeslo(jmeno, heslo))) {
          this.neuspechy.set(ip, { pocet: (n && n.do > Date.now() ? n.pocet : 0) + 1, do: Date.now() + 5 * 60_000 });
          await new Promise((r) => setTimeout(r, 400));
          throw new ChybaHttp(401, 'Špatné jméno nebo heslo.');
        }
        this.neuspechy.delete(ip);
        return odpovez(200, { token: await this.vydejToken(jmeno), jmeno });
      }
      const auth = req.headers.authorization?.replace(/^Bearer\s+/i, '');
      const jmeno = await this.overToken(auth);
      if (cesta === '/api/zmeny' && req.method === 'GET') return odpovez(200, await this.zmeny(jmeno, Number(url.searchParams.get('od') ?? 0) || 0));
      if (cesta === '/api/soubor') {
        const c = platnaCesta(url.searchParams.get('cesta'));
        if (req.method === 'GET') {
          const r = await this.cti(jmeno, c);
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'X-Rev': String(r.rev), 'Cache-Control': 'no-store' });
          return res.end(r.obsah);
        }
        const zakladni = Number(url.searchParams.get('zakladni') ?? 0) || 0;
        if (req.method === 'PUT') return odpovez(200, await this.zapis(jmeno, c, zakladni, await telo(req, MAX_SOUBOR)));
        if (req.method === 'DELETE') return odpovez(200, await this.zapis(jmeno, c, zakladni, null));
      }
      throw new ChybaHttp(404, 'Neznámý požadavek.');
    } catch (e) {
      if (e instanceof ChybaHttp) return odpovez(e.kod, { chyba: e.message, ...(e.data ?? {}) });
      return odpovez(500, { chyba: (e as Error).message });
    }
  }

  async spust(port: number, adresa = '0.0.0.0'): Promise<number> {
    await this.zastav();
    await fs.mkdir(this.slozka, { recursive: true });
    const server = http.createServer((req, res) => void this.obsluz(req, res));
    await new Promise<void>((ok, chyba) => {
      server.once('error', chyba);
      server.listen(port, adresa, () => ok());
    });
    this.server = server;
    this.port = (server.address() as { port: number }).port;
    return this.port;
  }

  async zastav() {
    const s = this.server;
    this.server = undefined;
    this.port = undefined;
    if (s) await new Promise<void>((ok) => s.close(() => ok()));
  }

  get bezi() {
    return !!this.server;
  }
}

async function telo(req: http.IncomingMessage, max: number): Promise<Buffer> {
  const kusy: Buffer[] = [];
  let delka = 0;
  for await (const k of req) {
    delka += (k as Buffer).length;
    if (delka > max) throw new ChybaHttp(413, 'Soubor je moc velký.');
    kusy.push(k as Buffer);
  }
  return Buffer.concat(kusy);
}

async function zapisAtomicky(p: string, obsah: string | Buffer) {
  const tmp = `${p}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  await fs.writeFile(tmp, obsah);
  await fs.rename(tmp, p);
}
