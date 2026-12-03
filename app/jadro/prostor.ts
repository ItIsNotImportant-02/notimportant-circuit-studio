/**
 * Pracovní prostor: složka s obvody, bloky, díly, modely a motivy.
 *
 * Přístup k souborům jde přes rozhraní `Soubory`, takže jádro funguje na disku (Node/Electron)
 * i v paměti (testy). Cesty jsou vždy s lomítky "/" a relativní ke kořeni prostoru.
 */
import type { BalikBloku, Blok, Obvod, OdkazNaBlok, TestBloku } from './model';
import { over, schemaBloku, schemaHistorie, schemaNavrhu, schemaObvodu, schemaTestu, schemaZavislosti, jsonSchemata, ChybaFormatu } from './schemata';
import { novyBalik, platneIdBloku, prijmiNavrh, uplnost, vydejVerzi, zavislostiBloku, type Autor, type Navrh, type Pozadavek, type SouborNavrhu, type VysledekTestu, type ZaznamHistorie } from './bloky';
import type { Dil } from './katalog';
import { NAVOD_CLAUDE } from './navod-claude';

export interface Soubory {
  cti(cesta: string): Promise<string>;
  zapis(cesta: string, obsah: string): Promise<void>;
  existuje(cesta: string): Promise<boolean>;
  /** položky složky (jen jména) */
  seznam(cesta: string): Promise<Array<{ nazev: string; slozka: boolean }>>;
  vytvorSlozku(cesta: string): Promise<void>;
  smaz(cesta: string): Promise<void>;
  /** jen pro čtení (vydané verze bloků) */
  zamkni?(cesta: string): Promise<void>;
}

/** Soubory v paměti – pro testy a ukázky v prohlížeči. */
export class PametoveSoubory implements Soubory {
  soubory = new Map<string, string>();
  slozky = new Set<string>(['']);
  async cti(c: string) {
    const v = this.soubory.get(c);
    if (v === undefined) throw new Error(`Soubor ${c} neexistuje.`);
    return v;
  }
  async zapis(c: string, obsah: string) {
    const casti = c.split('/');
    for (let i = 1; i < casti.length; i++) this.slozky.add(casti.slice(0, i).join('/'));
    this.soubory.set(c, obsah);
  }
  async existuje(c: string) {
    return this.soubory.has(c) || this.slozky.has(c);
  }
  async seznam(c: string) {
    const pre = c === '' ? '' : `${c}/`;
    const out = new Map<string, boolean>();
    for (const s of this.slozky) if (s.startsWith(pre) && s !== c && !s.slice(pre.length).includes('/')) out.set(s.slice(pre.length), true);
    for (const s of this.soubory.keys()) if (s.startsWith(pre) && !s.slice(pre.length).includes('/')) out.set(s.slice(pre.length), false);
    return [...out].map(([nazev, slozka]) => ({ nazev, slozka }));
  }
  async vytvorSlozku(c: string) {
    const casti = c.split('/');
    for (let i = 1; i <= casti.length; i++) this.slozky.add(casti.slice(0, i).join('/'));
  }
  async smaz(c: string) {
    this.soubory.delete(c);
    for (const s of [...this.soubory.keys()]) if (s.startsWith(`${c}/`)) this.soubory.delete(s);
    for (const s of [...this.slozky]) if (s === c || s.startsWith(`${c}/`)) this.slozky.delete(s);
  }
}

export interface PolozkaObvodu {
  id: string;
  nazev: string;
  predmet?: string;
  upraveno?: string;
  bloky: Array<{ id: string; verze: OdkazNaBlok['verze'] }>;
  chyba?: string;
}

export interface PolozkaBloku {
  id: string;
  nazev: string;
  predmet?: string;
  popis?: string;
  verze: number[];
  maKoncept: boolean;
  uplnost: { hotovo: number; celkem: number };
  overeni?: { ok: number; celkem: number; cas: string };
  pouzitoV: string[];
  cekajicichNavrhu: number;
  chyba?: string;
}

const json = (x: unknown) => `${JSON.stringify(x, null, 2)}\n`;

export class PracovniProstor {
  constructor(
    readonly fs: Soubory,
    /** kdo právě pracuje (do historie) */
    public autor: Autor = 'Jakub',
  ) {}

  async inicializuj(): Promise<void> {
    for (const s of ['obvody', 'bloky', 'dily', 'modely', 'motivy', 'schema']) await this.fs.vytvorSlozku(s);
    if (!(await this.fs.existuje('CLAUDE.md'))) await this.fs.zapis('CLAUDE.md', NAVOD_CLAUDE);
    if (!(await this.fs.existuje('.gitignore'))) await this.fs.zapis('.gitignore', '# mezipaměť výsledků simulace\nobvody/*/vysledky/\n*.raw\n# tajné údaje\n*.secret.json\n');
    if (!(await this.fs.existuje('dily/katalog.json'))) await this.fs.zapis('dily/katalog.json', json({ schema: 'nics-dily/1', dily: [] }));
    for (const [n, s] of Object.entries(jsonSchemata())) await this.fs.zapis(`schema/${n}`, json(s));
  }

  async jePracovniProstor(): Promise<boolean> {
    return (await this.fs.existuje('obvody')) && (await this.fs.existuje('bloky'));
  }

  private async ctiJson<T>(cesta: string): Promise<T> {
    const text = await this.fs.cti(cesta);
    try {
      return JSON.parse(text) as T;
    } catch (e) {
      throw new ChybaFormatu(cesta, [`neplatný JSON: ${(e as Error).message}`]);
    }
  }

  // ------------------------------------------------------------ obvody

  async seznamObvodu(): Promise<PolozkaObvodu[]> {
    if (!(await this.fs.existuje('obvody'))) return [];
    const out: PolozkaObvodu[] = [];
    for (const p of await this.fs.seznam('obvody')) {
      if (!p.slozka || !(await this.fs.existuje(`obvody/${p.nazev}/obvod.json`))) continue;
      try {
        const o = await this.nactiObvod(p.nazev);
        out.push({ id: o.id, nazev: o.nazev, predmet: o.predmet, upraveno: o.upraveno, bloky: o.bloky.map((b) => ({ id: b.blok.id, verze: b.blok.verze })) });
      } catch (e) {
        out.push({ id: p.nazev, nazev: p.nazev, bloky: [], chyba: (e as Error).message });
      }
    }
    return out.sort((a, b) => (b.upraveno ?? '').localeCompare(a.upraveno ?? ''));
  }

  async nactiObvod(id: string): Promise<Obvod> {
    const o = over(schemaObvodu, await this.ctiJson(`obvody/${id}/obvod.json`), `obvody/${id}/obvod.json`) as Obvod;
    if (o.id !== id) o.id = id;
    return o;
  }

  async ulozObvod(obvod: Obvod, knihovna?: Knihovna): Promise<Obvod> {
    if (!platneIdBloku(obvod.id)) throw new Error('Id obvodu smí obsahovat jen malá písmena bez diakritiky, číslice a pomlčky.');
    const k = { ...obvod, upraveno: new Date().toISOString() };
    over(schemaObvodu, k, `obvody/${obvod.id}/obvod.json`);
    await this.fs.vytvorSlozku(`obvody/${obvod.id}`);
    await this.fs.zapis(`obvody/${obvod.id}/obvod.json`, json(k));
    const kn = knihovna ?? (await this.nactiKnihovnu());
    const zav = zavislostiBloku(k, kn.blok);
    await this.fs.zapis(`obvody/${obvod.id}/zavislosti.json`, json({ schema: 'nics-zavislosti/1', bloky: Object.fromEntries(zav) }));
    return k;
  }

  async zavislostiObvodu(id: string): Promise<Record<string, OdkazNaBlok['verze']>> {
    const c = `obvody/${id}/zavislosti.json`;
    if (!(await this.fs.existuje(c))) return {};
    return over(schemaZavislosti, await this.ctiJson(c), c).bloky;
  }

  async smazObvod(id: string): Promise<void> {
    await this.fs.smaz(`obvody/${id}`);
  }

  // ------------------------------------------------------------ bloky

  private slozkaVerze(id: string, verze: OdkazNaBlok['verze']) {
    return verze === 'koncept' ? `bloky/${id}/koncept` : `bloky/${id}/verze/v${verze}`;
  }

  async verzeBloku(id: string): Promise<number[]> {
    if (!(await this.fs.existuje(`bloky/${id}/verze`))) return [];
    return (await this.fs.seznam(`bloky/${id}/verze`))
      .filter((p) => p.slozka && /^v\d+$/.test(p.nazev))
      .map((p) => Number(p.nazev.slice(1)))
      .sort((a, b) => a - b);
  }

  async nactiBalik(id: string, verze: OdkazNaBlok['verze']): Promise<BalikBloku> {
    const sl = this.slozkaVerze(id, verze);
    if (!(await this.fs.existuje(`${sl}/blok.json`))) throw new Error(`Blok ${id} ve verzi ${verze} neexistuje.`);
    const blok = over(schemaBloku, await this.ctiJson(`${sl}/blok.json`), `${sl}/blok.json`) as Blok;
    if (blok.id !== id) throw new ChybaFormatu(`${sl}/blok.json`, [`id v souboru (${blok.id}) neodpovídá složce (${id})`]);
    if (blok.verze !== verze) throw new ChybaFormatu(`${sl}/blok.json`, [`verze v souboru (${blok.verze}) neodpovídá složce (${verze})`]);
    const testy = (await this.fs.existuje(`${sl}/testy.json`)) ? (over(schemaTestu, await this.ctiJson(`${sl}/testy.json`), `${sl}/testy.json`) as TestBloku[]) : [];
    const poznamky = (await this.fs.existuje(`${sl}/poznamky.md`)) ? await this.fs.cti(`${sl}/poznamky.md`) : '';
    return { blok, testy, poznamky };
  }

  async novyBlok(id: string, nazev: string): Promise<BalikBloku> {
    if (!platneIdBloku(id)) throw new Error('Id bloku smí obsahovat jen malá písmena bez diakritiky, číslice a pomlčky.');
    if (await this.fs.existuje(`bloky/${id}`)) throw new Error(`Blok ${id} už existuje.`);
    const b = novyBalik(id, nazev, this.autor);
    await this.ulozKoncept(b, 'vytvořen blok');
    return b;
  }

  async ulozKoncept(balik: BalikBloku, popis = 'úprava konceptu'): Promise<void> {
    if (balik.blok.verze !== 'koncept') throw new Error('Vydaná verze bloku se nemění. Uprav koncept a vydej novou verzi.');
    over(schemaBloku, balik.blok, 'blok.json');
    over(schemaTestu, balik.testy, 'testy.json');
    const sl = this.slozkaVerze(balik.blok.id, 'koncept');
    await this.fs.vytvorSlozku(sl);
    await this.fs.zapis(`${sl}/blok.json`, json(balik.blok));
    await this.fs.zapis(`${sl}/testy.json`, json(balik.testy));
    await this.fs.zapis(`${sl}/poznamky.md`, balik.poznamky);
    await this.zapisHistorii(balik.blok.id, { cas: new Date().toISOString(), autor: this.autor, akce: 'uprava', popis });
  }

  async vydejVerzi(id: string, zmeny: string, vysledkyTestu: VysledekTestu[]): Promise<BalikBloku> {
    const koncept = await this.nactiBalik(id, 'koncept');
    const verze = await this.verzeBloku(id);
    const cislo = (verze.at(-1) ?? 0) + 1;
    const vydany = vydejVerzi(koncept, cislo, zmeny, vysledkyTestu);
    const sl = this.slozkaVerze(id, cislo);
    await this.fs.vytvorSlozku(sl);
    await this.fs.zapis(`${sl}/blok.json`, json(vydany.blok));
    await this.fs.zapis(`${sl}/testy.json`, json(vydany.testy));
    await this.fs.zapis(`${sl}/poznamky.md`, vydany.poznamky);
    await this.fs.zapis(`${sl}/overeni.json`, json({ cas: new Date().toISOString(), vysledky: vysledkyTestu }));
    for (const f of ['blok.json', 'testy.json', 'poznamky.md', 'overeni.json']) await this.fs.zamkni?.(`${sl}/${f}`);
    await this.zapisHistorii(id, { cas: new Date().toISOString(), autor: this.autor, akce: 'vydani', popis: `vydána verze v${cislo}: ${zmeny}` });
    return vydany;
  }

  /** Kde se blok používá: obvody a zapojení jiných bloků (koncepty i verze). */
  async pouzitiBloku(id: string): Promise<string[]> {
    const out = (await this.seznamObvodu()).filter((o) => o.bloky.some((x) => x.id === id)).map((o) => `obvod ${o.id}`);
    if (await this.fs.existuje('bloky')) {
      for (const p of await this.fs.seznam('bloky')) {
        if (!p.slozka || p.nazev === id) continue;
        for (const v of ['koncept' as const, ...(await this.verzeBloku(p.nazev))]) {
          try {
            const b = (await this.nactiBalik(p.nazev, v)).blok;
            const vsechna = [b.vnitrek, ...(b.varianty ?? []).map((x) => x.vnitrek)];
            if (vsechna.some((vn) => vn.bloky.some((x) => x.blok.id === id))) out.push(`blok ${p.nazev} ${v === 'koncept' ? 'koncept' : `v${v}`}`);
          } catch {
            /* nečitelná verze */
          }
        }
      }
    }
    return out;
  }

  private async kopirujStrom(z: string, kam: string): Promise<void> {
    await this.fs.vytvorSlozku(kam);
    for (const p of await this.fs.seznam(z)) {
      if (p.slozka) await this.kopirujStrom(`${z}/${p.nazev}`, `${kam}/${p.nazev}`);
      else await this.fs.zapis(`${kam}/${p.nazev}`, await this.fs.cti(`${z}/${p.nazev}`));
    }
  }

  /**
   * Smaže blok: celá složka se přesune do koše prostoru (`kos/bloky/<id>-<čas>`), odkud jde vrátit.
   * Používaný blok smazat nejde (chyba 59).
   */
  async smazBlok(id: string): Promise<{ kos: string }> {
    if (!(await this.fs.existuje(`bloky/${id}`))) throw new Error(`Blok ${id} neexistuje.`);
    const pouziti = await this.pouzitiBloku(id);
    if (pouziti.length) throw new Error(`Blok ${id} se používá (${pouziti.join(', ')}). Nejdřív ho odstraň z těchto míst.`);
    const kos = `kos/bloky/${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    await this.kopirujStrom(`bloky/${id}`, kos);
    await this.fs.smaz(`bloky/${id}`);
    return { kos };
  }

  /** Přejmenuje blok (zobrazovaný název v konceptu; id a vydané verze zůstávají, aby nerozbil obvody). */
  async prejmenujBlok(id: string, nazev: string): Promise<BalikBloku> {
    if (!nazev.trim()) throw new Error('Název nesmí být prázdný.');
    const b = await this.nactiKoncept(id);
    const novy: BalikBloku = { ...b, blok: { ...b.blok, nazev: nazev.trim() } };
    await this.ulozKoncept(novy, `přejmenován na „${nazev.trim()}“`);
    return novy;
  }

  /** Nový blok jako kopie konceptu (nebo poslední verze) jiného bloku. */
  async duplikujBlok(id: string, noveId: string, nazev?: string): Promise<BalikBloku> {
    if (!platneIdBloku(noveId)) throw new Error('Id bloku smí obsahovat jen malá písmena bez diakritiky, číslice a pomlčky.');
    if (await this.fs.existuje(`bloky/${noveId}`)) throw new Error(`Blok ${noveId} už existuje.`);
    const b = await this.nactiKoncept(id);
    const novy: BalikBloku = { ...b, blok: { ...b.blok, id: noveId, nazev: nazev?.trim() || `${b.blok.nazev} (kopie)`, verze: 'koncept' } };
    await this.ulozKoncept(novy, `kopie bloku ${id}`);
    return novy;
  }

  /** Koncept bloku; když chybí, vychází z poslední vydané verze. */
  private async nactiKoncept(id: string): Promise<BalikBloku> {
    if (await this.fs.existuje(`${this.slozkaVerze(id, 'koncept')}/blok.json`)) return this.nactiBalik(id, 'koncept');
    const v = (await this.verzeBloku(id)).at(-1);
    if (v === undefined) throw new Error(`Blok ${id} neexistuje.`);
    const b = await this.nactiBalik(id, v);
    return { ...b, blok: { ...b.blok, verze: 'koncept' } };
  }

  async ulozOvereni(id: string, vysledky: VysledekTestu[]): Promise<void> {
    await this.fs.zapis(`${this.slozkaVerze(id, 'koncept')}/overeni.json`, json({ cas: new Date().toISOString(), vysledky }));
  }

  async nactiOvereni(id: string, verze: OdkazNaBlok['verze'] = 'koncept'): Promise<{ cas: string; vysledky: VysledekTestu[] } | undefined> {
    const c = `${this.slozkaVerze(id, verze)}/overeni.json`;
    if (!(await this.fs.existuje(c))) return undefined;
    return this.ctiJson(c);
  }

  async seznamBloku(): Promise<PolozkaBloku[]> {
    if (!(await this.fs.existuje('bloky'))) return [];
    const obvody = await this.seznamObvodu();
    const out: PolozkaBloku[] = [];
    for (const p of await this.fs.seznam('bloky')) {
      if (!p.slozka) continue;
      const id = p.nazev;
      try {
        const verze = await this.verzeBloku(id);
        const maKoncept = await this.fs.existuje(`bloky/${id}/koncept/blok.json`);
        // prázdná složka (blok smazaný zvenku, Google Disk ještě nedosynchronizoval): nebrat
        if (!verze.length && !maKoncept) continue;
        const posledni: OdkazNaBlok['verze'] = maKoncept ? 'koncept' : (verze.at(-1) ?? 'koncept');
        const b = await this.nactiBalik(id, posledni);
        const ov = await this.nactiOvereni(id, posledni);
        const navrhy = await this.nactiNavrhy(id);
        out.push({
          id,
          nazev: b.blok.nazev,
          predmet: b.blok.predmet,
          popis: b.blok.popis,
          verze,
          maKoncept,
          uplnost: uplnost(b),
          overeni: ov ? { ok: ov.vysledky.filter((v) => v.ok).length, celkem: ov.vysledky.length, cas: ov.cas } : undefined,
          pouzitoV: obvody.filter((o) => o.bloky.some((x) => x.id === id)).map((o) => o.id),
          cekajicichNavrhu: navrhy.navrhy.filter((n) => n.stav === 'cekajici').length,
        });
      } catch (e) {
        out.push({ id, nazev: id, verze: [], maKoncept: false, uplnost: { hotovo: 0, celkem: 8 }, pouzitoV: [], cekajicichNavrhu: 0, chyba: (e as Error).message });
      }
    }
    return out.sort((a, b) => a.nazev.localeCompare(b.nazev, 'cs'));
  }

  /** Načte všechny bloky (všechny verze a koncepty) do paměti pro generování netlistu. */
  async nactiKnihovnu(): Promise<Knihovna> {
    const mapa = new Map<string, Blok>();
    const chyby: string[] = [];
    if (await this.fs.existuje('bloky')) {
      for (const p of await this.fs.seznam('bloky')) {
        if (!p.slozka) continue;
        const verze: OdkazNaBlok['verze'][] = [...(await this.verzeBloku(p.nazev))];
        if (await this.fs.existuje(`bloky/${p.nazev}/koncept/blok.json`)) verze.push('koncept');
        for (const v of verze) {
          try {
            mapa.set(`${p.nazev}@${v}`, (await this.nactiBalik(p.nazev, v)).blok);
          } catch (e) {
            chyby.push((e as Error).message);
          }
        }
      }
    }
    return { blok: (o) => mapa.get(`${o.id}@${o.verze}`), vse: mapa, chyby };
  }

  // ------------------------------------------------------------ návrhy a historie

  async nactiNavrhy(id: string): Promise<SouborNavrhu> {
    const c = `bloky/${id}/navrhy.json`;
    if (!(await this.fs.existuje(c))) return { schema: 'nics-navrhy/1', pozadavky: [], navrhy: [] };
    return over(schemaNavrhu, await this.ctiJson(c), c) as SouborNavrhu;
  }

  async ulozNavrhy(id: string, n: SouborNavrhu): Promise<void> {
    over(schemaNavrhu, n, 'navrhy.json');
    await this.fs.zapis(`bloky/${id}/navrhy.json`, json(n));
  }

  /** Přidá návrh (typicky od Clauda přes MCP server). */
  async pridejNavrh(id: string, navrh: Omit<Navrh, 'id' | 'vytvoreno' | 'stav'>): Promise<Navrh> {
    const n = await this.nactiNavrhy(id);
    const novy: Navrh = { ...navrh, id: `n${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`, vytvoreno: new Date().toISOString(), stav: 'cekajici' };
    // ověřit, že návrh jde na koncept použít
    prijmiNavrh(await this.nactiBalik(id, 'koncept'), novy);
    n.navrhy.push(novy);
    await this.ulozNavrhy(id, n);
    await this.zapisHistorii(id, { cas: novy.vytvoreno, autor: navrh.autor, akce: 'navrh', cesta: navrh.cesta, popis: navrh.zduvodneni });
    return novy;
  }

  async vyridNavrh(id: string, navrhId: string, prijmout: boolean, upravenaHodnota?: unknown): Promise<BalikBloku> {
    const n = await this.nactiNavrhy(id);
    const navrh = n.navrhy.find((x) => x.id === navrhId);
    if (!navrh) throw new Error(`Návrh ${navrhId} neexistuje.`);
    let balik = await this.nactiBalik(id, 'koncept');
    if (prijmout) {
      balik = prijmiNavrh(balik, navrh, upravenaHodnota);
      await this.ulozKoncept(balik, `přijat návrh (${navrh.autor}): ${navrh.zduvodneni}`);
    }
    navrh.stav = prijmout ? 'prijaty' : 'zamitnuty';
    navrh.vyrizeno = new Date().toISOString();
    await this.ulozNavrhy(id, n);
    await this.zapisHistorii(id, { cas: navrh.vyrizeno, autor: this.autor, akce: prijmout ? 'prijeti' : 'zamitnuti', cesta: navrh.cesta, popis: `${prijmout ? 'přijat' : 'zamítnut'} návrh od ${navrh.autor}${upravenaHodnota !== undefined ? ' (upraveno)' : ''}` });
    return balik;
  }

  async pridejPozadavek(id: string, text: string, akce?: Pozadavek['akce']): Promise<Pozadavek> {
    const n = await this.nactiNavrhy(id);
    const p: Pozadavek = { id: `p${Date.now().toString(36)}`, text, akce, autor: this.autor, vytvoreno: new Date().toISOString(), stav: 'otevreny' };
    n.pozadavky.push(p);
    await this.ulozNavrhy(id, n);
    return p;
  }

  async historie(id: string): Promise<ZaznamHistorie[]> {
    const c = `bloky/${id}/historie.json`;
    if (!(await this.fs.existuje(c))) return [];
    return over(schemaHistorie, await this.ctiJson(c), c);
  }

  private async zapisHistorii(id: string, z: ZaznamHistorie): Promise<void> {
    const h = await this.historie(id);
    h.push(z);
    await this.fs.vytvorSlozku(`bloky/${id}`);
    await this.fs.zapis(`bloky/${id}/historie.json`, json(h));
  }

  // ------------------------------------------------------------ katalog

  async uzivatelskeDily(): Promise<Dil[]> {
    if (!(await this.fs.existuje('dily/katalog.json'))) return [];
    const d = await this.ctiJson<{ dily: Dil[] }>('dily/katalog.json');
    return d.dily ?? [];
  }

  async ulozDil(dil: Dil): Promise<void> {
    const dily = (await this.uzivatelskeDily()).filter((d) => d.id !== dil.id);
    dily.push({ ...dil, puvod: dil.puvod === 'vestaveny' ? 'uzivatel' : dil.puvod });
    await this.fs.zapis('dily/katalog.json', json({ schema: 'nics-dily/1', dily }));
  }

  async seznamModelu(): Promise<string[]> {
    if (!(await this.fs.existuje('modely'))) return [];
    return (await this.fs.seznam('modely')).filter((p) => !p.slozka && /\.(lib|mod|cir|sub|txt|spi)$/i.test(p.nazev)).map((p) => `modely/${p.nazev}`);
  }
}

export interface Knihovna {
  blok: (o: OdkazNaBlok) => Blok | undefined;
  vse: Map<string, Blok>;
  chyby: string[];
}
