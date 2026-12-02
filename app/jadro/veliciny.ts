/**
 * Živé veličiny bloku (bod 56): výrazy nad simulovanými napětími a proudy portů instance,
 * parametry a vzorci bloku. Příklad pro dělič napětí:
 *   U_OUT = V(V_OUT, GND_2)
 *   P_in  = V(V_IN, GND) * I(V_IN)
 *   P_z   = -V(V_OUT, GND_2) * I(V_OUT)
 *   eta   = 100 * P_z / P_in           (jednotka %)
 * Funkce: V(port) napětí proti zemi, V(a, b) = V(a) − V(b), I(port) proud do bloku tím portem,
 * P(port) = V(port)·I(port) (výkon, který blok tím portem přijímá). Ostatní je math.js.
 */
import { create, all } from 'mathjs';
import type { Blok, Bod, InstanceBloku, PrahVeliciny, VelicinaBloku } from './model';
import { hodnotyParametru, vypoctiVzorce } from './bloky';
import { formatujHodnotu } from './jednotky';
import { aktualizujPiny } from './geometrie';
import { uzelVBode } from './sipky';

const math = create(all, {});

export interface VstupVelicin {
  /** napětí portu (id) proti zemi obvodu */
  napeti: (port: string) => number | undefined;
  /** proud tekoucí portem do bloku */
  proud: (port: string) => number | undefined;
  /** zadané hodnoty parametrů instance (texty jako „10k“) */
  parametry?: Record<string, string>;
}

export interface HodnotaVeliciny {
  hodnota?: number;
  /** text k zobrazení (s jednotkou), „—“ když hodnota není */
  text: string;
  chyba?: string;
  /** barva podle prahů */
  stav?: PrahVeliciny['barva'];
}

class ChybiHodnota extends Error {}

/** Číslo pro zobrazení: % a bez jednotky s pevným počtem desetin, jinak SI předpona. */
export function formatujVelicinu(x: number | undefined, v: Pick<VelicinaBloku, 'jednotka' | 'desetin'>): string {
  if (x === undefined || !Number.isFinite(x)) return '—';
  if (v.jednotka === '%') return `${x.toFixed(v.desetin ?? 1).replace('.', ',').replace('-', '−')} %`;
  if (v.desetin !== undefined) return `${x.toFixed(v.desetin).replace('.', ',').replace('-', '−')}${v.jednotka ? ` ${v.jednotka}` : ''}`;
  return formatujHodnotu(x, v.jednotka ?? '', { cislic: 3 });
}

export function stavVeliciny(x: number | undefined, prahy: PrahVeliciny[] | undefined): PrahVeliciny['barva'] | undefined {
  if (x === undefined || !Number.isFinite(x) || !prahy?.length) return undefined;
  let stav: PrahVeliciny['barva'] | undefined;
  for (const p of prahy) {
    const splneno = p.kdyz === 'pod' ? x < p.mez : x > p.mez;
    if (splneno && (stav !== 'err' || p.barva === 'err')) stav = p.barva;
  }
  return stav;
}

/** Spočítá všechny veličiny bloku (v pořadí; pozdější smí použít dřívější). */
export function vyhodnotVeliciny(def: Pick<Blok, 'porty' | 'parametry' | 'vzorce' | 'veliciny'>, vstup: VstupVelicin): Record<string, HodnotaVeliciny> {
  const out: Record<string, HodnotaVeliciny> = {};
  const veliciny = def.veliciny ?? [];
  if (!veliciny.length) return out;
  const porty = new Set(def.porty.map((p) => p.id));
  let scope: Record<string, unknown> = {};
  try {
    const par = hodnotyParametru(def as Blok, vstup.parametry ?? {});
    scope = { ...par };
    const vz = vypoctiVzorce(def as Blok, vstup.parametry ?? {});
    for (const [k, v] of Object.entries(vz)) if (typeof v === 'number') scope[k] = v;
  } catch {
    /* parametry nejdou spočítat: veličiny je nepoužijí */
  }
  const jmenoPortu = (x: unknown): string => {
    if (typeof x === 'string' && porty.has(x)) return x;
    throw new Error(`„${String(x)}“ není port bloku.`);
  };
  const vPortu = (p: unknown) => {
    const u = vstup.napeti(jmenoPortu(p));
    if (u === undefined || !Number.isFinite(u)) throw new ChybiHodnota();
    return u;
  };
  const iPortu = (p: unknown) => {
    const i = vstup.proud(jmenoPortu(p));
    if (i === undefined || !Number.isFinite(i)) throw new ChybiHodnota();
    return i;
  };
  // porty jako jména (V(V_OUT) dostane řetězec „V_OUT“)
  for (const p of porty) if (!(p in scope)) scope[p] = p;
  scope.V = (a: unknown, b?: unknown) => vPortu(a) - (b === undefined ? 0 : vPortu(b));
  scope.I = (a: unknown) => iPortu(a);
  scope.P = (a: unknown) => vPortu(a) * iPortu(a);
  for (const v of veliciny) {
    try {
      const r = math.evaluate(v.vyraz, scope);
      const x = typeof r === 'number' ? r : Number(r?.valueOf?.());
      if (typeof x !== 'number' || Number.isNaN(x)) throw new Error('Výraz nedává číslo.');
      scope[v.id] = x;
      out[v.id] = { hodnota: x, text: formatujVelicinu(x, v), stav: stavVeliciny(x, v.prahy) };
    } catch (e) {
      out[v.id] = e instanceof ChybiHodnota ? { text: '—' } : { text: '—', chyba: (e as Error).message };
    }
  }
  return out;
}

/** Vstup pro veličiny z výsledků obvodu: napětí vnějších uzlů instance a proudy portů. */
export function vstupInstance(b: InstanceBloku, def: Pick<Blok, 'porty'>, napeti: Record<string, number>, proudyPortu: Array<number | undefined> | undefined, vnitrni?: Record<string, number>): VstupVelicin {
  return {
    napeti: (port) => {
      const i = def.porty.findIndex((p) => p.id === port);
      if (i < 0) return undefined;
      const uz = b.piny[i];
      if (uz === '0') return 0;
      if (uz && napeti[uz] !== undefined) return napeti[uz];
      return vnitrni?.[port];
    },
    proud: (port) => {
      const i = def.porty.findIndex((p) => p.id === port);
      return i < 0 ? undefined : proudyPortu?.[i];
    },
    parametry: b.parametry,
  };
}

export interface SipkaNaZnacce {
  id: string;
  /** porty, mezi kterými šipka vede (U = V(a) − V(b)) */
  a: string;
  b: string;
  popis?: string;
}

/**
 * Šipky napětí nakreslené uvnitř bloku se zapnutým „zobrazit i na značce“: když oba konce
 * leží na sítích portů, vrátí dvojici portů (šipka se pak kreslí mezi vývody značky).
 */
export function sipkyNaZnacce(def: Pick<Blok, 'porty' | 'symbol' | 'vnitrek'>, blokDef: (b: InstanceBloku) => Pick<Blok, 'porty' | 'symbol'> | undefined = () => undefined): SipkaNaZnacce[] {
  const sipky = (def.vnitrek.kresba?.sipky ?? []).filter((s) => s.druh === 'napeti' && s.naZnacce);
  const prvky = def.symbol?.kresba?.filter((p): p is Extract<NonNullable<NonNullable<Blok['symbol']>['kresba']>[number], { druh: 'sipka' }> => p.druh === 'sipka') ?? [];
  const out: SipkaNaZnacce[] = prvky.map((p) => ({ id: p.id, a: p.a, b: p.b, popis: p.popis }));
  if (!sipky.length) return out;
  const porty = new Set(def.porty.map((p) => p.id));
  let a: ReturnType<typeof aktualizujPiny<Blok['vnitrek']>>;
  try {
    a = aktualizujPiny(def.vnitrek, blokDef);
  } catch {
    return out;
  }
  // síť portu = jméno portu (komponenta „port“ uvnitř), zem uvnitř = zemní port
  const zemni = def.porty.find((p) => p.smer === 'zem')?.id;
  const port = (bod: Bod) => {
    const u = uzelVBode(a, a.site, bod, blokDef);
    if (!u) return undefined;
    if (porty.has(u)) return u;
    if (u === '0' && zemni) return zemni;
    return undefined;
  };
  for (const s of sipky) {
    const pa = port(s.a);
    const pb = port(s.b);
    if (pa && pb && pa !== pb) out.push({ id: s.id, a: pa, b: pb, popis: s.popis });
  }
  return out;
}

export type { VelicinaBloku };
