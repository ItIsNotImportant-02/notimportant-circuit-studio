/**
 * Řízení simulace nezávislé na tom, kde ngspice běží: ERC → netlist → výpočet → překlad chyb.
 * Navíc parametrické rozmítání, porovnání úrovní modelů, Monte Carlo a kontrola mezních hodnot.
 */
import type { Analyza, Blok, Hlaseni, Obvod, OdkazNaBlok, Rozmitani, Soucastka, Uroven, VysledekAnalyzy, VysledekSimulace } from './model';
import { generujNetlist, ChybaNetlistu, type MapaVysledku } from './netlist';
import { kontrolaERC, maChyby } from './erc';
import { prelozVystup } from './chyby';
import type { Dil } from './katalog';
import { definice, hodnota } from './soucastky';
import { parsujHodnotu, zkusParsovat, formatujHodnotu, formatujSpice } from './jednotky';
import { najdiAnalyzu, proudyPracovnihoBodu, napetiPracovnihoBodu } from './vysledky';

export interface BehSimulatoru {
  analyzy: VysledekAnalyzy[];
  vystup: string[];
  chyba: boolean;
  trvaniMs: number;
}

/** Cokoli, co umí spustit netlist v ngspice (proces, přímá knihovna, vzdálený server…). */
export interface Simulator {
  simuluj(netlist: string): Promise<BehSimulatoru>;
}

export interface KontextKnihovny {
  bloky?: (odkaz: OdkazNaBlok) => Blok | undefined;
  dil?: (id: string) => Dil | undefined;
  cestaModelu?: (soubor: string) => string;
}

export interface MoznostiSimulace {
  analyzy?: Analyza[];
  uroven?: Uroven;
  teplota?: number;
  /** přeskočit ERC (jen pro testovací obvody generované programem) */
  bezERC?: boolean;
}

export interface VysledekObvodu extends VysledekSimulace {
  mapa?: MapaVysledku;
}

type ObvodProSimulaci = Pick<Obvod, 'nazev' | 'soucastky' | 'bloky' | 'analyzy' | 'simulace'>;

export async function simulujObvod(obvod: ObvodProSimulaci, sim: Simulator, k: KontextKnihovny, m: MoznostiSimulace = {}): Promise<VysledekObvodu> {
  const start = Date.now();
  const hlaseni: Hlaseni[] = [];
  if (!m.bezERC) {
    hlaseni.push(...kontrolaERC(obvod, { bloky: k.bloky }));
    if (maChyby(hlaseni)) return { ok: false, analyzy: [], hlaseni, netlist: '', vystup: [], trvaniMs: Date.now() - start };
  }
  let netlist;
  try {
    netlist = generujNetlist(obvod, { uroven: m.uroven, bloky: k.bloky, dil: k.dil, analyzy: m.analyzy, cestaModelu: k.cestaModelu, teplota: m.teplota });
  } catch (e) {
    if (e instanceof ChybaNetlistu) {
      hlaseni.push({ uroven: 'chyba', kod: 'netlist', zprava: e.message, ref: e.ref });
      return { ok: false, analyzy: [], hlaseni, netlist: '', vystup: [], trvaniMs: Date.now() - start };
    }
    throw e;
  }
  hlaseni.push(...netlist.hlaseni);
  if (maChyby(netlist.hlaseni)) return { ok: false, analyzy: [], hlaseni, netlist: netlist.text, vystup: [], trvaniMs: Date.now() - start, mapa: netlist.mapa };
  let beh: BehSimulatoru;
  try {
    beh = await sim.simuluj(netlist.text);
  } catch (e) {
    hlaseni.push({ uroven: 'chyba', kod: 'simulator', zprava: (e as Error).message });
    return { ok: false, analyzy: [], hlaseni, netlist: netlist.text, vystup: [], trvaniMs: Date.now() - start, mapa: netlist.mapa };
  }
  const prelozene = prelozVystup(beh.vystup);
  hlaseni.push(...prelozene);
  const ok = !beh.chyba && beh.analyzy.length > 0;
  if (!ok && !prelozene.some((h) => h.uroven === 'chyba')) {
    hlaseni.push({ uroven: 'chyba', kod: 'simulace-selhala', zprava: 'Simulace neproběhla.', reseni: 'Podívej se do záložky Zprávy na výstup ngspice.' });
  }
  return { ok, analyzy: beh.analyzy, hlaseni, netlist: netlist.text, vystup: beh.vystup, trvaniMs: beh.trvaniMs, mapa: netlist.mapa };
}

/** Kopie obvodu se změněnou hodnotou parametru součástky nebo bloku. */
export function sNastavenouHodnotou<T extends ObvodProSimulaci>(obvod: T, ref: string, parametr: string, hodnotaNova: string): T {
  const kopie = structuredClone(obvod);
  const s = kopie.soucastky.find((x) => x.ref === ref);
  if (s) {
    s.hodnoty[parametr] = hodnotaNova;
    return kopie;
  }
  const b = kopie.bloky.find((x) => x.ref === ref);
  if (b) {
    b.parametry[parametr] = hodnotaNova;
    return kopie;
  }
  throw new Error(`Rozmítání: ${ref} v obvodu není.`);
}

export async function rozmitej(obvod: ObvodProSimulaci, r: Rozmitani, sim: Simulator, k: KontextKnihovny, m: MoznostiSimulace = {}): Promise<Array<{ hodnota: string; vysledek: VysledekObvodu }>> {
  const out: Array<{ hodnota: string; vysledek: VysledekObvodu }> = [];
  for (const h of r.hodnoty) {
    out.push({ hodnota: h, vysledek: await simulujObvod(sNastavenouHodnotou(obvod, r.ref, r.parametr, h), sim, k, m) });
  }
  return out;
}

export async function porovnejUrovne(obvod: ObvodProSimulaci, urovne: Uroven[], sim: Simulator, k: KontextKnihovny, m: MoznostiSimulace = {}): Promise<Array<{ uroven: Uroven; vysledek: VysledekObvodu }>> {
  const out: Array<{ uroven: Uroven; vysledek: VysledekObvodu }> = [];
  for (const u of urovne) out.push({ uroven: u, vysledek: await simulujObvod(obvod, sim, k, { ...m, uroven: u }) });
  return out;
}

/** Deterministický generátor náhodných čísel (Mulberry32), aby šel Monte Carlo běh zopakovat. */
export function generatorNahody(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normální rozdělení (Box–Muller). */
function gauss(rnd: () => number): number {
  const u = Math.max(rnd(), 1e-12);
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const TYPY_S_TOLERANCI = new Set(['rezistor', 'kondenzator', 'civka']);

/** Tolerance součástky v %: z dílu, z hodnoty součástky, nebo výchozí. */
export function toleranceSoucastky(s: Soucastka, dil?: (id: string) => Dil | undefined): number | undefined {
  if (!TYPY_S_TOLERANCI.has(s.typ)) return undefined;
  const d = s.dil ? dil?.(s.dil) : undefined;
  const t = d?.parametry.tolerance ?? s.hodnoty.tolerance ?? definice(s.typ).parametry.find((p) => p.id === 'tolerance')?.vychozi;
  return zkusParsovat(t);
}

/**
 * Obvod s náhodnými hodnotami v toleranci. Rozdělení normální, tolerance = 3σ, oříznuté na ±tolerance
 * (výrobce vyřazuje kusy mimo toleranci).
 */
export function nahodnaVarianta<T extends ObvodProSimulaci>(obvod: T, rnd: () => number, dil?: (id: string) => Dil | undefined): { obvod: T; hodnoty: Record<string, number> } {
  const kopie = structuredClone(obvod);
  const hodnoty: Record<string, number> = {};
  for (const s of kopie.soucastky) {
    const tol = toleranceSoucastky(s, dil);
    if (tol === undefined || tol <= 0) continue;
    const def = definice(s.typ);
    const jmenovita = zkusParsovat(hodnota(s, def, 'hodnota'));
    if (jmenovita === undefined) continue;
    const odchylka = Math.max(-1, Math.min(1, gauss(rnd) / 3)) * (tol / 100);
    const v = jmenovita * (1 + odchylka);
    s.hodnoty.hodnota = formatujSpice(v);
    hodnoty[s.ref] = v;
  }
  return { obvod: kopie, hodnoty };
}

export async function monteCarlo(
  obvod: ObvodProSimulaci,
  behu: number,
  sim: Simulator,
  k: KontextKnihovny,
  m: MoznostiSimulace & { seed?: number } = {},
): Promise<Array<{ hodnoty: Record<string, number>; vysledek: VysledekObvodu }>> {
  const rnd = generatorNahody(m.seed ?? 1);
  const out: Array<{ hodnoty: Record<string, number>; vysledek: VysledekObvodu }> = [];
  for (let i = 0; i < behu; i++) {
    const { obvod: o, hodnoty } = nahodnaVarianta(obvod, rnd, k.dil);
    out.push({ hodnoty, vysledek: await simulujObvod(o, sim, k, { ...m, uroven: m.uroven ?? 'realna' }) });
  }
  return out;
}

export interface StatistikaMC {
  prumer: number;
  smerodatnaOdchylka: number;
  min: number;
  max: number;
  /** podíl běhů v mezích (výtěžnost), pokud jsou meze zadané */
  vytéznost?: number;
}

export function statistika(hodnoty: number[], meze?: [number, number]): StatistikaMC {
  const n = hodnoty.length;
  const prumer = hodnoty.reduce((s, x) => s + x, 0) / n;
  const rozptyl = hodnoty.reduce((s, x) => s + (x - prumer) ** 2, 0) / Math.max(n - 1, 1);
  const st: StatistikaMC = { prumer, smerodatnaOdchylka: Math.sqrt(rozptyl), min: Math.min(...hodnoty), max: Math.max(...hodnoty) };
  if (meze) st.vytéznost = hodnoty.filter((x) => x >= meze[0] && x <= meze[1]).length / n;
  return st;
}

/**
 * Kontrola mezních hodnot u reálných dílů podle pracovního bodu:
 * výkon rezistoru, napětí kondenzátoru, proud diodou/LED, výstupní proud OZ, výkon tranzistoru.
 */
export function kontrolaMeznichHodnot(obvod: Pick<Obvod, 'soucastky'>, vysledek: VysledekObvodu, dil?: (id: string) => Dil | undefined): Hlaseni[] {
  const op = najdiAnalyzu(vysledek, 'op');
  if (!op || !vysledek.mapa) return [];
  const napeti = napetiPracovnihoBodu(op, vysledek.mapa);
  const proudy = proudyPracovnihoBodu(op, vysledek.mapa);
  const u = (uzel: string | undefined) => (uzel === undefined ? 0 : ['0', 'GND', 'gnd'].includes(uzel) ? 0 : (napeti[uzel] ?? 0));
  const out: Hlaseni[] = [];
  for (const s of obvod.soucastky) {
    const def = definice(s.typ);
    const d = s.dil ? dil?.(s.dil) : undefined;
    const limit = (id: string) => zkusParsovat(d?.parametry[id] ?? s.hodnoty[id] ?? def.parametry.find((p) => p.id === id)?.vychozi);
    const I = proudy[s.ref];
    if (s.typ === 'rezistor' && I !== undefined) {
      const R = zkusParsovat(hodnota(s, def, 'hodnota')) ?? 0;
      const P = I * I * R;
      const pmax = limit('pmax');
      if (pmax && P > pmax) out.push({ uroven: 'upozorneni', kod: 'prekrocen-vykon', zprava: `${s.ref}: výkon ${formatujHodnotu(P, 'W')} překračuje dovolených ${formatujHodnotu(pmax, 'W')}.`, reseni: 'Použij rezistor s větší výkonovou ztrátou nebo zvětši odpor.', ref: [s.ref] });
    }
    if (s.typ === 'kondenzator') {
      const U = Math.abs(u(s.piny[0]) - u(s.piny[1]));
      const umax = limit('umax');
      if (umax && U > umax) out.push({ uroven: 'upozorneni', kod: 'prekroceno-napeti', zprava: `${s.ref}: napětí ${formatujHodnotu(U, 'V')} překračuje jmenovité ${formatujHodnotu(umax, 'V')}.`, ref: [s.ref] });
    }
    if ((s.typ === 'dioda' || s.typ === 'led' || s.typ === 'civka') && I !== undefined) {
      const imax = limit('imax');
      if (imax && Math.abs(I) > imax) out.push({ uroven: 'upozorneni', kod: 'prekrocen-proud', zprava: `${s.ref}: proud ${formatujHodnotu(Math.abs(I), 'A')} překračuje dovolených ${formatujHodnotu(imax, 'A')}.`, reseni: 'Přidej nebo zvětši předřadný odpor.', ref: [s.ref] });
    }
    if (s.typ === 'oz' && I !== undefined) {
      const imax = limit('iomax');
      if (imax && Math.abs(I) > imax) out.push({ uroven: 'upozorneni', kod: 'prekrocen-proud-oz', zprava: `${s.ref}: výstupní proud OZ ${formatujHodnotu(Math.abs(I), 'A')} je větší než ${formatujHodnotu(imax, 'A')}.`, reseni: 'Zvětši zátěž nebo odpory zpětné vazby.', ref: [s.ref] });
    }
    if ((s.typ === 'bjt_npn' || s.typ === 'bjt_pnp') && I !== undefined) {
      const P = Math.abs(I * (u(s.piny[0]) - u(s.piny[2])));
      const pmax = limit('pmax');
      if (pmax && P > pmax) out.push({ uroven: 'upozorneni', kod: 'prekrocen-vykon', zprava: `${s.ref}: ztrátový výkon ${formatujHodnotu(P, 'W')} překračuje ${formatujHodnotu(pmax, 'W')}.`, ref: [s.ref] });
    }
  }
  return out;
}

export { parsujHodnotu };
