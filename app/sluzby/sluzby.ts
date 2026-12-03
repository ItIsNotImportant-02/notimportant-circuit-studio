/**
 * Služby programu na straně Node: pracovní prostor, simulace, katalog, export, předvolby.
 * Používá je hlavní proces Electronu (přes IPC), vývojový webový server, MCP server i CLI.
 * Každá metoda vrací jen data převoditelná na JSON.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { PracovniProstor, type Knihovna } from '../jadro/prostor';
import { obnovSymbolRamecku } from '../jadro/ohraniceni';
import { DiskoveSoubory } from './soubory-node';
import { simulujObvod, rozmitej, porovnejUrovne, monteCarlo, kontrolaMeznichHodnot, type Simulator, type KontextKnihovny, type VysledekObvodu } from '../jadro/simulace';
import { testujBlok, vypoctiVzorce, zmerBlok, testovaciObvod, kontrolaBloku, synchronizujPorty, rozdilBloku, blokZVyberu, uplnost, hodnotyParametru, type VysledekTestu, type Navrh, type Pozadavek } from '../jadro/bloky';
import { vytvorKatalog, filtrujKatalog, nabidkaZOdkazuGME, type Dil, type FiltrKatalogu } from '../jadro/katalog';
import { zplostiObvod, seznamSoucastek, bomCSV, kicadNetlist, chybejiciProKiCad, celkovaCena } from '../jadro/export';
import { generujNetlist } from '../jadro/netlist';
import { najdiAnalyzu, napetiUzlu, modul, fazeStupne } from '../jadro/vysledky';
import { parsujHodnotu, formatujSpice, formatujHodnotu } from '../jadro/jednotky';
import type { Analyza, BalikBloku, Blok, Charakteristika, Obvod, OdkazNaBlok, Rozmitani, Uroven } from '../jadro/model';
import { SimulacniKlient } from '../simulace/klient';
import { hledejTME } from './tme';
import { CloudServer } from './cloud-server';
import { SynchronizaceCloudu, prihlasCloud, type PripojeniCloudu, type StavCloudu } from './cloud-klient';
import os from 'node:os';
import fsSync from 'node:fs';

/** Jméno složky s projekty uvnitř Google Disku / OneDrive / Dropboxu. */
export const SLOZKA_V_CLOUDU = 'NotImportant Circuit Studio';

export interface Predvolby {
  motiv: string;
  vlastniMotivy: Array<{ id: string; nazev: string; tokeny: Record<string, string> }>;
  pracovniProstor?: string;
  posledniObvod?: string;
  posledniBlok?: string;
  tmeToken?: string;
  tmeTajemstvi?: string;
  ngspiceCesta?: string;
  animaceProudu: boolean;
  hustota: 'kompaktni' | 'normalni';
  pismo: number;
  podklad: 'milimetrovy' | 'tecky' | 'prazdny';
  autor: string;
  /** živé ovládání aplikace Claudem přes MCP (http://127.0.0.1:port/mcp) */
  mcpZivy: boolean;
  mcpPort: number;
  /** přihlášení do NICS cloudu (prostor = místní kopie, synchronizovaná se serverem) */
  cloud?: PripojeniCloudu;
  /** NICS cloud server na tomto počítači */
  cloudServer?: { zapnuto: boolean; port: number };
  /** sama kontrolovat nové verze aplikace (při spuštění a každé 4 h) */
  aktualizaceAuto?: boolean;
  /** výchozí popisky součástek ve schématu (u součástky jde přepsat) */
  zobrazeniSoucastek?: { nazev?: boolean; hodnota?: boolean; proud?: boolean; napeti?: boolean };
  /** spojnice od uzlu k odtaženému popisku: vždy, jen u vybraného, nikdy */
  spojniceNavesti?: 'vzdy' | 'vyber' | 'nikdy';
  /** šířky a výška panelů editoru a jejich sbalení */
  rozlozeni?: { levy?: number; pravy?: number; spodni?: number; levySbalen?: boolean; pravySbalen?: boolean; spodniSbalen?: boolean };
  /** zoom celého rozhraní (1 = 100 %) */
  zoomRozhrani?: number;
  /** velikost ikon v pásu nástrojů */
  velikostIkon?: 'male' | 'stredni' | 'velke';
  /** vlastní pás nástrojů: id položek v pořadí (chybí = výchozí) */
  pasNastroju?: string[];
  /** součástky ve skupině Součástky pásu nástrojů (typy v pořadí; chybí = výchozí) */
  soucastkyPasu?: string[];
}

export const VYCHOZI_PREDVOLBY: Predvolby = {
  motiv: 'papir',
  vlastniMotivy: [],
  animaceProudu: true,
  hustota: 'normalni',
  pismo: 13,
  podklad: 'milimetrovy',
  autor: 'Jakub',
  mcpZivy: true,
  mcpPort: 5181,
  spojniceNavesti: 'vyber',
};

export interface MoznostiSluzeb {
  /** soubor s předvolbami (v uživatelských datech) */
  souborPredvoleb: string;
  /** složka s ukázkovým pracovním prostorem (knihovna/ukazky) */
  ukazky: string;
  simulator: Simulator & { info?: () => Promise<unknown>; ukonci?: () => void; restartuj?: () => void };
}

export class Sluzby {
  private prostor?: PracovniProstor;
  private cestaProstoru?: string;
  private knihovnaCache?: Knihovna;
  private sync?: SynchronizaceCloudu;
  private cloudSrv?: CloudServer;
  private chybaServeru?: string;
  predvolby: Predvolby = { ...VYCHOZI_PREDVOLBY };

  constructor(private readonly m: MoznostiSluzeb) {}

  static sKlientem(m: Omit<MoznostiSluzeb, 'simulator'> & { worker: string; resourcesDir?: string; execPath?: string }): Sluzby {
    const klient = new SimulacniKlient({ worker: m.worker, resourcesDir: m.resourcesDir, execPath: m.execPath, casovyLimitMs: 60000 });
    return new Sluzby({ ...m, simulator: { simuluj: (n) => klient.simuluj(n), info: () => klient.info(), ukonci: () => klient.ukonci(), restartuj: () => klient.restartuj() } });
  }

  // ------------------------------------------------------------ předvolby a prostor

  async nactiPredvolby(): Promise<Predvolby> {
    try {
      this.predvolby = { ...VYCHOZI_PREDVOLBY, ...JSON.parse(await fs.readFile(this.m.souborPredvoleb, 'utf8')) };
    } catch {
      this.predvolby = { ...VYCHOZI_PREDVOLBY };
    }
    if (this.predvolby.ngspiceCesta && !process.env.NICS_NGSPICE_LIB) process.env.NICS_NGSPICE_LIB = this.predvolby.ngspiceCesta;
    if (this.predvolby.pracovniProstor && !this.prostor) {
      try {
        await this.otevriProstor(this.predvolby.pracovniProstor);
      } catch {
        /* prostor mezitím zmizel – uživatel vybere znovu */
      }
    }
    return this.verejnePredvolby();
  }

  /** Předvolby bez tajných údajů (token TME se do rozhraní neposílá zpět). */
  verejnePredvolby(): Predvolby & { maTmeToken: boolean } {
    const { tmeToken, tmeTajemstvi, cloud, ...zbytek } = this.predvolby;
    return { ...zbytek, ...(cloud ? { cloud: { server: cloud.server, jmeno: cloud.jmeno, token: '' } } : {}), maTmeToken: !!(tmeToken && tmeTajemstvi) } as Predvolby & { maTmeToken: boolean };
  }

  async ulozPredvolby(zmena: Partial<Predvolby>): Promise<Predvolby> {
    // přihlášení do cloudu mění jen cloudPrihlas/cloudOdhlas (rozhraní token nevidí)
    if (zmena.cloud && !zmena.cloud.token) {
      zmena = { ...zmena };
      delete zmena.cloud;
    }
    this.predvolby = { ...this.predvolby, ...zmena };
    if ('ngspiceCesta' in zmena) {
      // vlastní cesta ke knihovně ngspice: simulační proces ji převezme při dalším startu
      if (zmena.ngspiceCesta) process.env.NICS_NGSPICE_LIB = zmena.ngspiceCesta;
      else delete process.env.NICS_NGSPICE_LIB;
      this.m.simulator.restartuj?.();
    }
    await fs.mkdir(path.dirname(this.m.souborPredvoleb), { recursive: true });
    await fs.writeFile(this.m.souborPredvoleb, JSON.stringify(this.predvolby, null, 2), 'utf8');
    return this.verejnePredvolby();
  }

  async info() {
    let ngspice: unknown;
    try {
      ngspice = await this.m.simulator.info?.();
    } catch (e) {
      ngspice = { chyba: (e as Error).message };
    }
    return { verze: process.env.NICS_VERZE ?? '0.1.0', ngspice, prostor: this.predvolby.pracovniProstor, platforma: process.platform };
  }

  async otevriProstor(cesta: string): Promise<{ cesta: string; novy: boolean }> {
    const p = new PracovniProstor(
      new DiskoveSoubory(cesta, () => {
        this.vlastniZapis = Date.now();
        if (this.sync && cesta === this.sync.slozka) this.sync.naplanuj();
      }),
      this.predvolby.autor,
    );
    const existuje = await p.jePracovniProstor();
    if (!existuje) {
      const obsah = await new DiskoveSoubory(cesta).seznam('');
      if (obsah.length > 0 && !obsah.some((x) => x.nazev === 'CLAUDE.md')) {
        throw new Error('Složka není prázdná a není to pracovní prostor. Vyber prázdnou složku nebo existující pracovní prostor.');
      }
      await p.inicializuj();
    }
    this.prostor = p;
    this.cestaProstoru = cesta;
    this.knihovnaCache = undefined;
    this.hlidej(cesta);
    await this.ulozPredvolby({ pracovniProstor: cesta });
    return { cesta, novy: !existuje };
  }

  /** Nový pracovní prostor s ukázkami (bloky z výuky a ukázkové obvody). */
  async vytvorProstor(cesta: string, sUkazkami: boolean): Promise<{ cesta: string }> {
    await fs.mkdir(cesta, { recursive: true });
    if (sUkazkami) await kopirujSlozku(this.m.ukazky, cesta);
    await this.otevriProstor(cesta);
    return { cesta };
  }

  private p(): PracovniProstor {
    if (!this.prostor) throw new Error('Není otevřený pracovní prostor. Vyber ho na domovské obrazovce.');
    return this.prostor;
  }

  async knihovna(): Promise<Knihovna> {
    this.knihovnaCache ??= await this.p().nactiKnihovnu();
    return this.knihovnaCache;
  }

  private zneplatni() {
    this.knihovnaCache = undefined;
  }

  async kontext(): Promise<KontextKnihovny> {
    const kn = await this.knihovna();
    const kat = await this.katalog();
    const koren = this.predvolby.pracovniProstor ?? '';
    return { bloky: kn.blok, dil: kat.najdi, cestaModelu: (s) => path.join(koren, s).replace(/\\/g, '/') };
  }

  // ------------------------------------------------------------ přehled

  async prehled() {
    const p = this.p();
    return { obvody: await p.seznamObvodu(), bloky: await p.seznamBloku(), prostor: this.predvolby.pracovniProstor, posledniObvod: this.predvolby.posledniObvod, posledniBlok: this.predvolby.posledniBlok };
  }

  /** Definice všech bloků (pro vkládání a vykreslení symbolů v editoru). */
  async definiceBloku(): Promise<Blok[]> {
    return [...(await this.knihovna()).vse.values()];
  }

  // ------------------------------------------------------------ obvody

  async nactiObvod(id: string): Promise<Obvod> {
    const o = await this.p().nactiObvod(id);
    if (this.predvolby.posledniObvod !== id) await this.ulozPredvolby({ posledniObvod: id });
    return o;
  }

  async ulozObvod(o: Obvod): Promise<Obvod & { konflikt?: string }> {
    // obvod mezitím uložil jiný počítač (Google Disk): jeho verzi schovat, nepřepsat bez stopy
    let konflikt: string | undefined;
    if (o.upraveno && this.cestaProstoru) {
      try {
        const disk = await this.p().nactiObvod(o.id);
        if (disk.upraveno && disk.upraveno > o.upraveno) {
          konflikt = `obvody/${o.id}/konflikt-${disk.upraveno.replace(/[:.]/g, '-')}.json`;
          await fs.copyFile(path.join(this.cestaProstoru, 'obvody', o.id, 'obvod.json'), path.join(this.cestaProstoru, ...konflikt.split('/')));
        }
      } catch {
        /* nový obvod */
      }
    }
    const r = await this.p().ulozObvod(o, await this.knihovna());
    return konflikt ? { ...r, konflikt } : r;
  }

  async smazObvod(id: string): Promise<void> {
    await this.p().smazObvod(id);
  }

  async simuluj(obvod: Obvod, moznosti: { analyzy?: Analyza[]; uroven?: Uroven } = {}): Promise<VysledekObvodu> {
    const k = await this.kontext();
    const v = await simulujObvod(obvod, this.m.simulator, k, moznosti);
    if (v.ok) v.hlaseni.push(...kontrolaMeznichHodnot(obvod, v, k.dil));
    return v;
  }

  async rozmitej(obvod: Obvod, r: Rozmitani, analyzy?: Analyza[]) {
    return rozmitej(obvod, r, this.m.simulator, await this.kontext(), { analyzy });
  }

  async porovnejUrovne(obvod: Obvod, urovne: Uroven[], analyzy?: Analyza[]) {
    return porovnejUrovne(obvod, urovne, this.m.simulator, await this.kontext(), { analyzy });
  }

  async monteCarlo(obvod: Obvod, behu: number, seed: number, analyzy?: Analyza[]) {
    return monteCarlo(obvod, behu, this.m.simulator, await this.kontext(), { analyzy, seed });
  }

  async netlist(obvod: Obvod, uroven?: Uroven): Promise<string> {
    const k = await this.kontext();
    return generujNetlist(obvod, { uroven, bloky: k.bloky, dil: k.dil, cestaModelu: k.cestaModelu }).text;
  }

  // ------------------------------------------------------------ bloky

  async nactiBalik(id: string, verze: OdkazNaBlok['verze']): Promise<BalikBloku> {
    const b = await this.p().nactiBalik(id, verze);
    // koncept: rozhraní vždy podle zapojení (porty nakreslené ve schématu)
    if (verze === 'koncept') b.blok.porty = synchronizujPorty(b.blok).porty;
    if (this.predvolby.posledniBlok !== id) await this.ulozPredvolby({ posledniBlok: id });
    return b;
  }

  async detailBloku(id: string) {
    const p = this.p();
    const verze = await p.verzeBloku(id);
    const navrhy = await p.nactiNavrhy(id);
    return {
      verze,
      navrhy,
      historie: await p.historie(id),
      overeniKoncept: await p.nactiOvereni(id, 'koncept'),
      overeniVerzi: Object.fromEntries(await Promise.all(verze.map(async (v) => [v, await p.nactiOvereni(id, v)] as const))),
      konceptShodny: await this.konceptShodny(id, verze),
    };
  }

  /** Je koncept stejný jako poslední vydaná verze? (chyba 61: „koncept = v1, beze změn“) */
  private async konceptShodny(id: string, verze: number[]): Promise<boolean> {
    const posledni = verze.at(-1);
    if (posledni === undefined) return false;
    try {
      const [k, v] = await Promise.all([this.p().nactiBalik(id, 'koncept'), this.p().nactiBalik(id, posledni)]);
      const cisty = (b: Blok) => {
        const { verze: _v, zmeny: _z, vydano: _d, ...zbytek } = b;
        return JSON.stringify(zbytek);
      };
      return cisty(k.blok) === cisty(v.blok);
    } catch {
      return false;
    }
  }

  async novyBlok(id: string, nazev: string): Promise<BalikBloku> {
    const b = await this.p().novyBlok(id, nazev);
    this.zneplatni();
    return b;
  }

  async ulozKoncept(b: BalikBloku, popis?: string): Promise<{ hlaseni: ReturnType<typeof kontrolaBloku>; uplnost: ReturnType<typeof uplnost>; porty: BalikBloku['blok']['porty'] }> {
    b = { ...b, blok: { ...b.blok, porty: synchronizujPorty(b.blok).porty } };
    // blok z ohraničení: vývody na značce tam, kde jsou porty ve vnitřním schématu
    if (b.blok.symbol?.ramecek) b.blok.symbol = obnovSymbolRamecku(b.blok);
    await this.p().ulozKoncept(b, popis);
    this.zneplatni();
    const kn = await this.knihovna();
    return { hlaseni: kontrolaBloku(b.blok, kn.blok), uplnost: uplnost(b), porty: b.blok.porty };
  }

  async testujBlok(id: string, verze: OdkazNaBlok['verze']): Promise<VysledekTestu[]> {
    const b = await this.p().nactiBalik(id, verze);
    const v = await testujBlok(b, this.m.simulator, await this.kontext());
    if (verze === 'koncept') await this.p().ulozOvereni(id, v);
    return v;
  }

  /** Hromadné ověření celé knihovny (regresní test bloků proti teorii). */
  async testujKnihovnu(): Promise<Array<{ id: string; verze: OdkazNaBlok['verze']; vysledky: VysledekTestu[] }>> {
    const out: Array<{ id: string; verze: OdkazNaBlok['verze']; vysledky: VysledekTestu[] }> = [];
    for (const b of await this.p().seznamBloku()) {
      const verze: OdkazNaBlok['verze'][] = [...b.verze];
      if (b.maKoncept) verze.push('koncept');
      for (const v of verze) out.push({ id: b.id, verze: v, vysledky: await this.testujBlok(b.id, v) });
    }
    return out;
  }

  async vydejVerzi(id: string, zmeny: string): Promise<{ balik?: BalikBloku; vysledky: VysledekTestu[]; chyba?: string }> {
    const vysledky = await this.testujBlok(id, 'koncept');
    try {
      const balik = await this.p().vydejVerzi(id, zmeny, vysledky);
      this.zneplatni();
      return { balik, vysledky };
    } catch (e) {
      return { vysledky, chyba: (e as Error).message };
    }
  }

  /** Vzorec vs. ngspice pro aktuální parametry (karta bloku). */
  /**
   * Zapíše do kořene prostoru `.mcp.json` se živým MCP (chyba 64). Adresa je 127.0.0.1, takže stejný soubor
   * (synchronizovaný přes Google Disk) funguje na každém počítači, kde běží aplikace i Claude Code.
   */
  async pripojClauda(port: number): Promise<{ soubor: string; prikaz: string }> {
    const fs = this.p().fs;
    let cfg: { mcpServers?: Record<string, unknown> } = {};
    if (await fs.existuje('.mcp.json')) {
      try {
        cfg = JSON.parse(await fs.cti('.mcp.json'));
      } catch {
        cfg = {};
      }
    }
    cfg.mcpServers = { ...(cfg.mcpServers ?? {}), 'nics-zivy': { type: 'http', url: `http://127.0.0.1:${port}/mcp` } };
    await fs.zapis('.mcp.json', `${JSON.stringify(cfg, null, 2)}\n`);
    return { soubor: `${this.predvolby.pracovniProstor ?? ''}/.mcp.json`, prikaz: `claude mcp add --transport http nics-zivy http://127.0.0.1:${port}/mcp` };
  }

  async smazBlok(id: string): Promise<{ kos: string }> {
    const r = await this.p().smazBlok(id);
    this.zneplatni();
    return r;
  }

  async prejmenujBlok(id: string, nazev: string): Promise<BalikBloku> {
    const r = await this.p().prejmenujBlok(id, nazev);
    this.zneplatni();
    return r;
  }

  async duplikujBlok(id: string, noveId: string, nazev?: string): Promise<BalikBloku> {
    const r = await this.p().duplikujBlok(id, noveId, nazev);
    this.zneplatni();
    return r;
  }

  async porovnaniVzorcu(id: string, verze: OdkazNaBlok['verze'], parametry: Record<string, string>) {
    const b = await this.p().nactiBalik(id, verze);
    const vzorce = vypoctiVzorce(b.blok, parametry);
    const k = await this.kontext();
    const out: Array<{ id: string; nazev: string; latex: string; jednotka?: string; vzorec: number | string; ngspice?: number; chyba?: string }> = [];
    for (const v of b.blok.vzorce) {
      const test = b.testy.find((t) => t.vzorec === v.id);
      let ngspice: number | undefined;
      let chyba: string | undefined;
      if (test) {
        try {
          ngspice = await zmerBlok(b.blok, { id, verze }, parametry, test.mereni, this.m.simulator, { ...k, bloky: (o) => (o.id === id && o.verze === verze ? b.blok : k.bloky?.(o)) });
        } catch (e) {
          chyba = (e as Error).message;
        }
      }
      out.push({ id: v.id, nazev: v.nazev, latex: v.latex, jednotka: v.jednotka, vzorec: vzorce[v.id], ngspice, chyba });
    }
    return out;
  }

  /** Data charakteristiky bloku (zatěžovací, převodní, frekvenční, odezva). */
  async charakteristika(id: string, verze: OdkazNaBlok['verze'], parametry: Record<string, string>, ch: Charakteristika, uroven: Uroven = 'idealni') {
    const b = await this.p().nactiBalik(id, verze);
    const k = await this.kontext();
    const kontext: KontextKnihovny = { ...k, bloky: (o) => (o.id === id && o.verze === verze ? b.blok : k.bloky?.(o)) };
    return vypoctiCharakteristiku(b.blok, { id, verze }, parametry, ch, this.m.simulator, kontext, uroven);
  }

  async navrhy(id: string) {
    return this.p().nactiNavrhy(id);
  }

  async vyridNavrh(id: string, navrhId: string, prijmout: boolean, upravenaHodnota?: unknown): Promise<BalikBloku> {
    const b = await this.p().vyridNavrh(id, navrhId, prijmout, upravenaHodnota);
    this.zneplatni();
    return b;
  }

  async pridejNavrh(id: string, n: Omit<Navrh, 'id' | 'vytvoreno' | 'stav'>): Promise<Navrh> {
    return this.p().pridejNavrh(id, n);
  }

  async pridejPozadavek(id: string, text: string, akce?: Pozadavek['akce']): Promise<Pozadavek> {
    return this.p().pridejPozadavek(id, text, akce);
  }

  async rozdilVerzi(id: string, a: OdkazNaBlok['verze'], b: OdkazNaBlok['verze']) {
    const p = this.p();
    return rozdilBloku((await p.nactiBalik(id, a)).blok, (await p.nactiBalik(id, b)).blok);
  }

  async blokZVyberu(obvod: Obvod, refy: string[], id: string, nazev: string): Promise<{ obvod: Obvod; balik: BalikBloku }> {
    const r = blokZVyberu(obvod, refy, id, nazev);
    await this.p().novyBlok(id, nazev);
    await this.p().ulozKoncept(r.balik, 'vytvořen z výběru v obvodu');
    this.zneplatni();
    return r;
  }

  // ------------------------------------------------------------ katalog a export

  async katalog() {
    return vytvorKatalog(this.prostor ? await this.prostor.uzivatelskeDily() : []);
  }

  async hledejDily(filtr: FiltrKatalogu): Promise<Dil[]> {
    return filtrujKatalog((await this.katalog()).vse, filtr);
  }

  async ulozDil(d: Dil): Promise<void> {
    await this.p().ulozDil(d);
  }

  async gmeOdkaz(dilId: string, odkaz: string): Promise<Dil> {
    const kat = await this.katalog();
    const d = kat.najdi(dilId);
    if (!d) throw new Error(`Díl ${dilId} není v katalogu.`);
    const n = nabidkaZOdkazuGME(odkaz);
    const novy: Dil = { ...d, nabidky: [...d.nabidky.filter((x) => x.obchod !== 'GME'), n] };
    await this.ulozDil(novy);
    return novy;
  }

  async hledejTME(text: string) {
    const { tmeToken, tmeTajemstvi } = this.predvolby;
    if (!tmeToken || !tmeTajemstvi) throw new Error('Zadej token a tajný klíč aplikace TME v Předvolbách (účet TME → API).');
    return hledejTME(text, { token: tmeToken, tajemstvi: tmeTajemstvi });
  }

  async export(obvod: Obvod, druh: 'bom' | 'kicad' | 'netlist') {
    const k = await this.kontext();
    if (druh === 'netlist') return { text: generujNetlist(obvod, { bloky: k.bloky, dil: k.dil, cestaModelu: k.cestaModelu }).text, pripona: 'cir', chybi: [] as string[] };
    const plochy = zplostiObvod(obvod, (o) => k.bloky?.(o));
    if (druh === 'bom') {
      const radky = seznamSoucastek(plochy, (id) => k.dil?.(id));
      return { text: bomCSV(radky), pripona: 'csv', chybi: [] as string[], cena: celkovaCena(radky) };
    }
    return { text: kicadNetlist(obvod.nazev, plochy, (id) => k.dil?.(id)), pripona: 'net', chybi: chybejiciProKiCad(plochy, (id) => k.dil?.(id)) };
  }

  ukonci() {
    this.m.simulator.ukonci?.();
    this.sync?.zastav();
    this.hlidac?.close();
    void this.cloudSrv?.zastav();
  }

  // ------------------------------------------------------------ cloudová složka (Google Disk, OneDrive, Dropbox)

  private hlidac?: import('node:fs').FSWatcher;
  private zmenyDisku = { verze: 0, cesty: [] as string[], cas: 0 };
  private vlastniZapis = 0;

  /** Složky cloudových služeb na tomto počítači (Google Disk má přednost). */
  async cloudoveSlozky(): Promise<Array<{ sluzba: string; cesta: string; prostor?: string }>> {
    const domov = os.homedir();
    const kandidati: Array<{ sluzba: string; cesta: string }> = process.env.NICS_CLOUD_SLOZKA ? [{ sluzba: 'Google Disk', cesta: process.env.NICS_CLOUD_SLOZKA }] : [];
    const jmenaGD = ['Můj disk', 'My Drive', 'Mein Ablage', 'Moja ablage'];
    if (process.platform === 'win32') {
      // Google Disk pro počítače: virtuální jednotka (G:) se složkou Můj disk / My Drive
      for (const pismeno of 'GHIJKLMNOPQRSTUVWXYZDEF') for (const j of jmenaGD) kandidati.push({ sluzba: 'Google Disk', cesta: `${pismeno}:\\${j}` });
    }
    for (const j of jmenaGD) kandidati.push({ sluzba: 'Google Disk', cesta: path.join(domov, j) }, { sluzba: 'Google Disk', cesta: path.join(domov, 'Google Drive', j) });
    kandidati.push({ sluzba: 'Google Disk', cesta: path.join(domov, 'Google Drive') });
    if (process.platform === 'darwin') {
      try {
        for (const d of await fs.readdir(path.join(domov, 'Library', 'CloudStorage'))) if (d.startsWith('GoogleDrive')) for (const j of jmenaGD) kandidati.push({ sluzba: 'Google Disk', cesta: path.join(domov, 'Library', 'CloudStorage', d, j) });
      } catch {
        /* není */
      }
    }
    if (process.env.OneDrive) kandidati.push({ sluzba: 'OneDrive', cesta: process.env.OneDrive });
    kandidati.push({ sluzba: 'Dropbox', cesta: path.join(domov, 'Dropbox') });
    const out: Array<{ sluzba: string; cesta: string; prostor?: string }> = [];
    for (const k of kandidati) {
      try {
        if (!(await fs.stat(k.cesta)).isDirectory() || out.some((o) => o.cesta === k.cesta)) continue;
        const prostor = path.join(k.cesta, SLOZKA_V_CLOUDU);
        const je = await new PracovniProstor(new DiskoveSoubory(prostor)).jePracovniProstor().catch(() => false);
        out.push({ ...k, prostor: je ? prostor : undefined });
      } catch {
        /* neexistuje */
      }
    }
    return out;
  }

  /**
   * Uloží projekty do cloudové složky: když tam už prostor je (z jiného počítače), jen ho otevře,
   * jinak do ní zkopíruje ten současný. Původní místní složka zůstane beze změny jako záloha.
   */
  async presunDoCloudu(slozkaSluzby: string): Promise<{ cesta: string; zkopirovano: boolean }> {
    const cil = path.join(slozkaSluzby, SLOZKA_V_CLOUDU);
    const existuje = await new PracovniProstor(new DiskoveSoubory(cil)).jePracovniProstor().catch(() => false);
    if (existuje) {
      await this.otevriProstor(cil);
      return { cesta: cil, zkopirovano: false };
    }
    if (this.cestaProstoru && path.resolve(this.cestaProstoru) !== path.resolve(cil)) {
      await fs.mkdir(cil, { recursive: true });
      await kopirujSlozku(this.cestaProstoru, cil);
      await this.otevriProstor(cil);
    } else await this.vytvorProstor(cil, true);
    return { cesta: cil, zkopirovano: true };
  }

  /** Je otevřený prostor v cloudové složce? (podle cesty) */
  sluzbaProstoru(c = this.cestaProstoru): string | undefined {
    if (!c) return undefined;
    const n = c.replace(/\\/g, '/').toLowerCase();
    if (/google ?drive|\/(můj disk|my drive)\/|googledrive/.test(n)) return 'Google Disk';
    if (n.includes('onedrive')) return 'OneDrive';
    if (n.includes('dropbox')) return 'Dropbox';
    return undefined;
  }

  /** Hlídání změn v otevřeném prostoru (přišly z jiného počítače přes Google Disk apod.). */
  private hlidej(cesta: string) {
    this.hlidac?.close();
    this.hlidac = undefined;
    try {
      this.hlidac = fsSync.watch(cesta, { recursive: true }, (_u, soubor) => {
        if (!soubor) return;
        const s = String(soubor).replace(/\\/g, '/');
        if (/(^|\/)\.|\.tmp$|\/vysledky\//.test(s) || s.startsWith('.nics')) return;
        if (Date.now() - this.vlastniZapis < 2500) return; // vlastní uložení
        this.knihovnaCache = undefined;
        this.zmenyDisku = { verze: this.zmenyDisku.verze + 1, cesty: [...this.zmenyDisku.cesty, s].slice(-20), cas: Date.now() };
      });
      this.hlidac.on('error', () => undefined);
    } catch {
      /* systém neumí rekurzivní hlídání: přehled se obnoví při návratu na domovskou obrazovku */
    }
  }

  /** Změny prostoru zvenku (pro rozhraní: znovu načíst seznamy, případně otevřený obvod). */
  async zmenyProstoru() {
    return { ...this.zmenyDisku, sluzba: this.sluzbaProstoru(), prostor: this.cestaProstoru };
  }

  // ------------------------------------------------------------ NICS cloud (projekty a bloky na serveru)

  private slozkaDat() {
    return path.dirname(this.m.souborPredvoleb);
  }

  /** Místní kopie cloudového prostoru pro dané přihlášení. */
  slozkaCloudu(c: Pick<PripojeniCloudu, 'server' | 'jmeno'>) {
    const host = new URL(c.server).host.replace(/[^a-zA-Z0-9.-]/g, '_');
    return path.join(this.slozkaDat(), 'cloud', `${c.jmeno}@${host}`);
  }

  private spustSynchronizaci(c: PripojeniCloudu) {
    this.sync?.zastav();
    this.sync = new SynchronizaceCloudu(c, this.slozkaCloudu(c), () => {
      if (this.cestaProstoru === this.sync?.slozka) this.knihovnaCache = undefined;
    });
    this.sync.spust();
    return this.sync;
  }

  /** Spustí cloud (synchronizaci a server) podle předvoleb; volá se po startu. */
  async startCloudu() {
    if (this.predvolby.cloud?.token) {
      const s = this.spustSynchronizaci(this.predvolby.cloud);
      s.synchronizuj().catch(() => undefined);
    }
    if (this.predvolby.cloudServer?.zapnuto) await this.spustServer().catch(() => undefined);
  }

  async cloudStav(): Promise<StavCloudu> {
    if (!this.sync) return { prihlasen: false, faze: 'odhlaseno', konflikty: [], verzeZmen: 0 };
    return { ...this.sync.stav, slozka: this.sync.slozka };
  }

  /** Přihlásí se k serveru, stáhne prostor a otevře ho (prázdný server dostane ukázky). */
  async cloudPrihlas(server: string, jmeno: string, heslo: string): Promise<StavCloudu> {
    const c = await prihlasCloud(server, jmeno.trim(), heslo);
    await this.ulozPredvolby({ cloud: c });
    const s = this.spustSynchronizaci(c);
    await s.synchronizuj();
    if (s.stav.faze !== 'ok') throw new Error(s.stav.chyba ?? 'Synchronizace se nepovedla.');
    const p = new PracovniProstor(new DiskoveSoubory(s.slozka), this.predvolby.autor);
    if (!(await p.jePracovniProstor())) await this.vytvorProstor(s.slozka, true);
    else await this.otevriProstor(s.slozka);
    await s.synchronizuj();
    return this.cloudStav();
  }

  /** Odhlášení: místní kopie zůstane na disku, prostor se zavře. */
  async cloudOdhlas(): Promise<void> {
    const slozka = this.sync?.slozka;
    await this.sync?.synchronizuj().catch(() => undefined);
    this.sync?.zastav();
    this.sync = undefined;
    const zmena: Partial<Predvolby> = { cloud: undefined };
    if (slozka && this.cestaProstoru === slozka) {
      this.prostor = undefined;
      this.cestaProstoru = undefined;
      zmena.pracovniProstor = undefined;
    }
    await this.ulozPredvolby(zmena);
  }

  /** Otevře cloudový prostor (když je přihlášení, ale je otevřený jiný). */
  async cloudOtevri(): Promise<void> {
    if (!this.sync) throw new Error('Nejsi přihlášený do cloudu.');
    await this.sync.synchronizuj();
    await this.otevriProstor(this.sync.slozka);
  }

  async cloudSynchronizuj(): Promise<StavCloudu> {
    if (!this.sync) throw new Error('Nejsi přihlášený do cloudu.');
    await this.sync.synchronizuj();
    return this.cloudStav();
  }

  private serveru() {
    this.cloudSrv ??= new CloudServer(path.join(this.slozkaDat(), 'cloud-server'));
    return this.cloudSrv;
  }

  private async spustServer() {
    this.chybaServeru = undefined;
    try {
      await this.serveru().spust(this.predvolby.cloudServer?.port ?? 5190);
    } catch (e) {
      this.chybaServeru = (e as Error).message;
      throw e;
    }
  }

  async cloudServerStav() {
    const srv = this.serveru();
    const adresy = Object.values(os.networkInterfaces())
      .flat()
      .filter((a): a is os.NetworkInterfaceInfo => !!a && a.family === 'IPv4' && !a.internal)
      .map((a) => a.address);
    return { bezi: srv.bezi, port: srv.port ?? this.predvolby.cloudServer?.port ?? 5190, zapnuto: !!this.predvolby.cloudServer?.zapnuto, adresy, pocitac: os.hostname(), uzivatele: await srv.seznamUzivatelu(), slozka: srv.slozka, chyba: this.chybaServeru };
  }

  async cloudServerNastav(z: { zapnuto?: boolean; port?: number }) {
    const nove = { zapnuto: z.zapnuto ?? !!this.predvolby.cloudServer?.zapnuto, port: z.port ?? this.predvolby.cloudServer?.port ?? 5190 };
    await this.ulozPredvolby({ cloudServer: nove });
    await this.serveru().zastav();
    if (nove.zapnuto) await this.spustServer().catch(() => undefined);
    return this.cloudServerStav();
  }

  /** Přidá uživatele serveru nebo změní heslo; heslo null ho odebere. */
  async cloudServerUzivatel(jmeno: string, heslo: string | null) {
    await this.serveru().nastavUzivatele(jmeno.trim(), heslo);
    return this.cloudServerStav();
  }
}

export async function vypoctiCharakteristiku(
  blok: Blok,
  odkaz: OdkazNaBlok,
  parametry: Record<string, string>,
  ch: Charakteristika,
  sim: Simulator,
  k: KontextKnihovny,
  uroven: Uroven = 'idealni',
): Promise<{ x: number[]; y: number[]; faze?: number[]; osaX: string; osaY: string; logX: boolean; podminka?: string }> {
  const zem = ch.zem ?? blok.porty.find((p) => p.smer === 'zem')?.id ?? 'GND';
  const vstup = ch.vstup ?? blok.porty.find((p) => p.smer === 'vstup')?.id ?? blok.porty[0].id;
  const od = parsujHodnotu(ch.od);
  const do_ = parsujHodnotu(ch.do);
  const n = ch.bodu ?? 60;
  const body = Array.from({ length: n }, (_, i) => (ch.log ? od * (do_ / od) ** (i / (n - 1)) : od + ((do_ - od) * i) / (n - 1)));
  const uzel = (p: string) => (p === zem ? '0' : `p_${p}`);
  if (ch.druh === 'dc_zatez') {
    const y: number[] = [];
    for (const R of body) {
      const o = testovaciObvod(blok, odkaz, parametry, { [vstup]: { dc: ch.buzeni ?? '1' } }, zem, { port: ch.vystup, hodnota: formatujSpice(R) });
      const v = await simulujObvod(o, sim, k, { uroven });
      if (!v.ok) throw new Error(v.hlaseni.map((h) => h.zprava).join(' '));
      y.push(napetiUzlu(najdiAnalyzu(v, 'op')!, v.mapa!, uzel(ch.vystup))!.re[0]);
    }
    return { x: body, y, osaX: 'R_z [Ω]', osaY: ch.osaY ?? `U_${ch.vystup} [V]`, logX: !!ch.log, podminka: `U_${vstup} = ${formatujHodnotu(parsujHodnotu(ch.buzeni ?? '1'), 'V', { cislic: 4 })}, zátěž R_z na ${ch.vystup}` };
  }
  if (ch.druh === 'dc_prevod') {
    const o = testovaciObvod(blok, odkaz, parametry, { [vstup]: { dc: '0' } }, zem);
    o.analyzy = [{ typ: 'dc', zdroj: 'VTEST', od: ch.od, do: ch.do, krok: formatujSpice((do_ - od) / (n - 1)) }];
    const v = await simulujObvod(o, sim, k, { uroven });
    if (!v.ok) throw new Error(v.hlaseni.map((h) => h.zprava).join(' '));
    const a = najdiAnalyzu(v, 'dc')!;
    return { x: a.vektory[a.osa ?? 'v-sweep'].re, y: napetiUzlu(a, v.mapa!, uzel(ch.vystup))!.re, osaX: `U_${vstup} [V]`, osaY: ch.osaY ?? `U_${ch.vystup} [V]`, logX: false, podminka: `${ch.vystup} naprázdno` };
  }
  if (ch.druh === 'ac') {
    const o = testovaciObvod(blok, odkaz, parametry, { [vstup]: { dc: '0', ac: '1' } }, zem);
    o.analyzy = [{ typ: 'ac', rozmitani: 'dec', bodu: Math.max(10, Math.round(n / Math.max(1, Math.log10(do_ / od)))), od: ch.od, do: ch.do }];
    const v = await simulujObvod(o, sim, k, { uroven });
    if (!v.ok) throw new Error(v.hlaseni.map((h) => h.zprava).join(' '));
    const a = najdiAnalyzu(v, 'ac')!;
    const out = napetiUzlu(a, v.mapa!, uzel(ch.vystup))!;
    return { x: a.vektory.frequency.re, y: modul(out).map((m) => 20 * Math.log10(Math.max(m, 1e-30))), faze: fazeStupne(out), osaX: 'f [Hz]', osaY: ch.osaY ?? `|U_${ch.vystup} / U_${vstup}| [dB]`, logX: true, podminka: `U_${vstup} = 1 V AC, ${ch.vystup} naprázdno` };
  }
  // tran: odezva na obdélník (buzeni = amplituda), rozsah od–do = čas
  const amp = ch.buzeni ?? '1';
  const T = do_;
  const o = testovaciObvod(blok, odkaz, parametry, { [vstup]: { dc: '0', prubeh: { prubeh: 'pulse', v1: '0', v2: amp, zpozdeni: formatujSpice(T / 10), nabeh: formatujSpice(T / 1e4), sestup: formatujSpice(T / 1e4), sirka: formatujSpice(T / 2), perioda: formatujSpice(T * 2) } } }, zem);
  o.analyzy = [{ typ: 'tran', krok: formatujSpice(T / 1000), konec: formatujSpice(T), maxKrok: formatujSpice(T / 500) }];
  const v = await simulujObvod(o, sim, k, { uroven });
  if (!v.ok) throw new Error(v.hlaseni.map((h) => h.zprava).join(' '));
  const a = najdiAnalyzu(v, 'tran')!;
  return { x: a.vektory.time.re, y: napetiUzlu(a, v.mapa!, uzel(ch.vystup))!.re, osaX: 't [s]', osaY: ch.osaY ?? `u_${ch.vystup} [V]`, logX: false, podminka: `u_${vstup}: obdélník 0 → ${formatujHodnotu(parsujHodnotu(amp), 'V', { cislic: 4 })}` };
}

async function kopirujSlozku(z: string, kam: string) {
  await fs.mkdir(kam, { recursive: true });
  for (const p of await fs.readdir(z, { withFileTypes: true })) {
    const a = path.join(z, p.name);
    const b = path.join(kam, p.name);
    if (p.isDirectory()) await kopirujSlozku(a, b);
    else {
      try {
        await fs.access(b);
      } catch {
        await fs.copyFile(a, b);
      }
    }
  }
}

export type { VysledekObvodu, hodnotyParametru };
