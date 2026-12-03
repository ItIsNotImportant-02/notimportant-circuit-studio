/**
 * Zpracování výsledků: přiřazení vektorů uzlům a součástkám, modul a fáze, −3 dB,
 * měření jako na osciloskopu (Vpp, Vrms, f, t_r), interpolace pro přehrávání a Fourierova analýza.
 */
import type { MapaVysledku } from './netlist';
import type { Vektor, VysledekAnalyzy, VysledekSimulace } from './model';

export function najdiAnalyzu(v: VysledekSimulace | undefined, typ: VysledekAnalyzy['typ']): VysledekAnalyzy | undefined {
  return v?.analyzy.find((a) => a.typ === typ);
}

/** Vektor napětí uzlu obvodu (podle mapy z generátoru netlistu). */
export function napetiUzlu(a: VysledekAnalyzy, mapa: MapaVysledku, uzel: string): Vektor | undefined {
  const jm = mapa.uzly[uzel] ?? uzel.toLowerCase();
  if (jm === '0') {
    const delka = a.osa ? (a.vektory[a.osa]?.re.length ?? 1) : 1;
    return { nazev: '0', re: new Array(delka).fill(0) };
  }
  return a.vektory[jm] ?? a.vektory[`v(${jm})`];
}

export function proudSoucastky(a: VysledekAnalyzy, mapa: MapaVysledku, ref: string): Vektor | undefined {
  // proud = proud vtékající do prvního pinu součástky a tekoucí skrz ni (u zdroje dodávajícího výkon je záporný)
  let jm = mapa.proudy[ref];
  if (!jm) return undefined;
  const otocit = jm.startsWith('-');
  if (otocit) jm = jm.slice(1);
  let v = a.vektory[jm] ?? a.vektory[jm.replace(/^i\((.*)\)$/, '$1#branch')];
  const odpor = mapa.odpory?.[ref];
  if ((!v || v.re.length === 0) && odpor) {
    // ngspice v AC analýze neukládá proudy rezistorů → I = (U_a − U_b) / R
    const ua = odpor.a === '0' ? undefined : a.vektory[odpor.a];
    const ub = odpor.b === '0' ? undefined : a.vektory[odpor.b];
    const n = (ua ?? ub)?.re.length ?? 0;
    if (n) {
      v = {
        nazev: jm,
        re: Array.from({ length: n }, (_, i) => ((ua?.re[i] ?? 0) - (ub?.re[i] ?? 0)) / odpor.R),
        im: ua?.im || ub?.im ? Array.from({ length: n }, (_, i) => ((ua?.im?.[i] ?? 0) - (ub?.im?.[i] ?? 0)) / odpor.R) : undefined,
      };
    }
  }
  if (!v || v.re.length === 0) return undefined;
  if (otocit) return { ...v, re: v.re.map((x) => -x), im: v.im?.map((x) => -x) };
  return v;
}

/** Napětí všech uzlů obvodu v pracovním bodě. */
export function napetiPracovnihoBodu(a: VysledekAnalyzy, mapa: MapaVysledku): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of Object.keys(mapa.uzly)) {
    const v = napetiUzlu(a, mapa, u);
    if (v && v.re.length) out[u] = v.re[0];
  }
  return out;
}

export function proudyPracovnihoBodu(a: VysledekAnalyzy, mapa: MapaVysledku): Record<string, number> {
  const out: Record<string, number> = {};
  for (const ref of Object.keys(mapa.proudy)) {
    const v = proudSoucastky(a, mapa, ref);
    if (v && v.re.length) out[ref] = v.re[0];
  }
  return out;
}

export function modul(v: Vektor): number[] {
  return v.re.map((re, i) => Math.hypot(re, v.im?.[i] ?? 0));
}

export function modulDb(v: Vektor, reference?: Vektor): number[] {
  const m = modul(v);
  const r = reference ? modul(reference) : undefined;
  return m.map((x, i) => 20 * Math.log10(Math.max(x / (r ? r[i] : 1), 1e-300)));
}

/** Fáze ve stupních, rozbalená (bez skoků o 360°). */
export function fazeStupne(v: Vektor, reference?: Vektor): number[] {
  const out: number[] = [];
  let posun = 0;
  let predchozi: number | undefined;
  for (let i = 0; i < v.re.length; i++) {
    let f = Math.atan2(v.im?.[i] ?? 0, v.re[i]);
    if (reference) f -= Math.atan2(reference.im?.[i] ?? 0, reference.re[i]);
    let st = (f * 180) / Math.PI;
    if (predchozi !== undefined) {
      while (st + posun - predchozi > 180) posun -= 360;
      while (st + posun - predchozi < -180) posun += 360;
    }
    st += posun;
    out.push(st);
    predchozi = st;
  }
  return out;
}

/** Lineární interpolace y(x) pro rostoucí x. */
export function interpoluj(x: number[], y: number[], xi: number): number {
  if (x.length === 0) return NaN;
  if (xi <= x[0]) return y[0];
  if (xi >= x[x.length - 1]) return y[y.length - 1];
  let lo = 0;
  let hi = x.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (x[mid] <= xi) lo = mid;
    else hi = mid;
  }
  const t = (xi - x[lo]) / (x[hi] - x[lo] || 1);
  return y[lo] + t * (y[hi] - y[lo]);
}

/**
 * Mezní kmitočet: první kmitočet, kde modul klesne o 3 dB (přesně 1/√2) pod referenci.
 * Reference = modul na nejnižším kmitočtu (dolní propust) nebo maximum (pásmová propust).
 */
export function mezniKmitocet(f: number[], moduly: number[], moznosti: { reference?: 'prvni' | 'maximum'; smer?: 'pokles' | 'narust' } = {}): number | undefined {
  if (f.length < 2) return undefined;
  const ref = moznosti.reference === 'maximum' ? Math.max(...moduly) : moduly[0];
  const cil = ref / Math.SQRT2;
  const smer = moznosti.smer ?? 'pokles';
  for (let i = 1; i < f.length; i++) {
    const a = moduly[i - 1];
    const b = moduly[i];
    const prekroceno = smer === 'pokles' ? a >= cil && b < cil : a <= cil && b > cil;
    if (prekroceno) {
      // interpolace v logaritmických souřadnicích
      const la = Math.log10(f[i - 1]);
      const lb = Math.log10(f[i]);
      const da = 20 * Math.log10(a);
      const db = 20 * Math.log10(b);
      const dc = 20 * Math.log10(cil);
      const t = (dc - da) / (db - da || 1);
      return 10 ** (la + t * (lb - la));
    }
  }
  return undefined;
}

export interface MereniPrubehu {
  vpp: number;
  vmax: number;
  vmin: number;
  vstr: number;
  vrms: number;
  /** kmitočet (z průchodů středem) */
  f?: number;
  perioda?: number;
  /** doba náběhu 10–90 % */
  tr?: number;
  tf?: number;
  strida?: number;
}

/** Měření jako na osciloskopu z časového průběhu (nerovnoměrný krok ngspice se vyrovná). */
export function zmerPrubeh(t: number[], v: number[], odCasu = 0): MereniPrubehu {
  let i0 = t.findIndex((x) => x >= odCasu);
  if (i0 < 0) i0 = 0;
  const tt = t.slice(i0);
  const vv = v.slice(i0);
  const vmax = Math.max(...vv);
  const vmin = Math.min(...vv);
  // integrály lichoběžníkovým pravidlem (krok ngspice není stálý)
  let int1 = 0;
  let int2 = 0;
  for (let i = 1; i < tt.length; i++) {
    const dt = tt[i] - tt[i - 1];
    int1 += ((vv[i] + vv[i - 1]) / 2) * dt;
    int2 += ((vv[i] ** 2 + vv[i - 1] ** 2) / 2) * dt;
  }
  const T = tt[tt.length - 1] - tt[0] || 1;
  const vstr = int1 / T;
  const vrms = Math.sqrt(Math.max(int2 / T, 0));
  const stred = (vmax + vmin) / 2;
  const nahoru: number[] = [];
  const dolu: number[] = [];
  for (let i = 1; i < tt.length; i++) {
    if (vv[i - 1] < stred && vv[i] >= stred) nahoru.push(tt[i - 1] + ((stred - vv[i - 1]) / (vv[i] - vv[i - 1])) * (tt[i] - tt[i - 1]));
    if (vv[i - 1] > stred && vv[i] <= stred) dolu.push(tt[i - 1] + ((vv[i - 1] - stred) / (vv[i - 1] - vv[i])) * (tt[i] - tt[i - 1]));
  }
  const vysl: MereniPrubehu = { vpp: vmax - vmin, vmax, vmin, vstr, vrms };
  if (nahoru.length >= 2) {
    const perioda = (nahoru[nahoru.length - 1] - nahoru[0]) / (nahoru.length - 1);
    vysl.perioda = perioda;
    vysl.f = 1 / perioda;
    const d = dolu.find((x) => x > nahoru[0]);
    if (d !== undefined) vysl.strida = ((d - nahoru[0]) / perioda) * 100;
  }
  // doba náběhu 10–90 %
  const u10 = vmin + 0.1 * (vmax - vmin);
  const u90 = vmin + 0.9 * (vmax - vmin);
  const pruchod = (uroven: number, nahoru: boolean, od = 0) => {
    for (let i = Math.max(1, od); i < tt.length; i++) {
      if (nahoru ? vv[i - 1] < uroven && vv[i] >= uroven : vv[i - 1] > uroven && vv[i] <= uroven) {
        return { t: tt[i - 1] + ((uroven - vv[i - 1]) / (vv[i] - vv[i - 1])) * (tt[i] - tt[i - 1]), i };
      }
    }
    return undefined;
  };
  const a = pruchod(u10, true);
  if (a) {
    const b = pruchod(u90, true, a.i);
    if (b) vysl.tr = b.t - a.t;
  }
  const c = pruchod(u90, false);
  if (c) {
    const d = pruchod(u10, false, c.i);
    if (d) vysl.tf = d.t - c.t;
  }
  return vysl;
}

/** Převzorkování nerovnoměrného průběhu na rovnoměrný krok. */
export function prevzorkuj(t: number[], v: number[], n: number, od?: number, do_?: number): { t: number[]; v: number[] } {
  const a = od ?? t[0];
  const b = do_ ?? t[t.length - 1];
  const tt: number[] = [];
  const vv: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = a + ((b - a) * i) / (n - 1);
    tt.push(x);
    vv.push(interpoluj(t, v, x));
  }
  return { t: tt, v: vv };
}

export interface Fourier {
  zakladni: number;
  harmonicke: Array<{ n: number; f: number; amplituda: number; faze: number }>;
  dc: number;
  /** celkové harmonické zkreslení v % */
  thd: number;
}

/** Fourierova analýza (jako .four v SPICE): posledních `period` period základního kmitočtu. */
export function fourierovaAnalyza(t: number[], v: number[], f0: number, harmonickych = 9, period = 1): Fourier {
  const T = period / f0;
  const konec = t[t.length - 1];
  if (konec - t[0] < T * 0.999) throw new Error('Přechodový děj je kratší než perioda základního kmitočtu.');
  const n = 1024;
  const { v: vv } = prevzorkuj(t, v, n + 1, konec - T, konec);
  const vzorky = vv.slice(0, n);
  const dc = vzorky.reduce((s, x) => s + x, 0) / n;
  const harmonicke: Fourier['harmonicke'] = [];
  for (let k = 1; k <= harmonickych; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i++) {
      const uhel = (2 * Math.PI * k * period * i) / n;
      re += vzorky[i] * Math.cos(uhel);
      im -= vzorky[i] * Math.sin(uhel);
    }
    const amp = (2 / n) * Math.hypot(re, im);
    harmonicke.push({ n: k, f: k * f0, amplituda: amp, faze: (Math.atan2(im, re) * 180) / Math.PI + 90 });
  }
  const a1 = harmonicke[0].amplituda;
  const vyssi = Math.sqrt(harmonicke.slice(1).reduce((s, h) => s + h.amplituda ** 2, 0));
  return { zakladni: f0, harmonicke, dc, thd: a1 > 0 ? (vyssi / a1) * 100 : 0 };
}

/** Logický stav napětí podle prahů rodiny. */
export function logickyStav(u: number, vil: number, vih: number): 'H' | 'L' | 'X' {
  if (u >= vih) return 'H';
  if (u <= vil) return 'L';
  return 'X';
}

/** Hodnoty všech uzlů v čase t (pro přehrávání přechodového děje). */
export function stavVCase(a: VysledekAnalyzy, mapa: MapaVysledku, cas: number): { napeti: Record<string, number>; proudy: Record<string, number> } {
  const t = a.vektory[a.osa ?? 'time']?.re ?? [];
  const napeti: Record<string, number> = {};
  const proudy: Record<string, number> = {};
  for (const u of Object.keys(mapa.uzly)) {
    const v = napetiUzlu(a, mapa, u);
    if (v) napeti[u] = interpoluj(t, v.re, cas);
  }
  for (const r of Object.keys(mapa.proudy)) {
    const v = proudSoucastky(a, mapa, r);
    if (v) proudy[r] = interpoluj(t, v.re, cas);
  }
  return { napeti, proudy };
}
