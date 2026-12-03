/**
 * Přístroje jako v laboratoři: multimetr s nejistotou údaje (jak se počítá v EMB),
 * osciloskop (časová základna, trigger, vazba, sonda, 8bitový převodník, měření).
 */
import { formatujHodnotu } from './jednotky';
import { interpoluj, zmerPrubeh, type MereniPrubehu } from './vysledky';

// ------------------------------------------------------------------ multimetr

export type FunkceMultimetru = 'DCV' | 'ACV' | 'DCA' | 'ACA' | 'OHM';

export interface RozsahMultimetru {
  /** největší zobrazitelná hodnota rozsahu (např. 2 V u 3½místného) */
  rozsah: number;
  /** přesnost ±(procenta z údaje + digity) */
  procenta: number;
  digity: number;
}

export interface PredvolbaMultimetru {
  id: string;
  nazev: string;
  /** počet bodů stupnice (1999, 19999, 5999…) */
  body: number;
  funkce: Partial<Record<FunkceMultimetru, RozsahMultimetru[]>>;
  /** vstupní odpor ve funkci voltmetru */
  rvst: number;
  poznamka?: string;
}

const rozsahy = (hodnoty: number[], procenta: number, digity: number): RozsahMultimetru[] => hodnoty.map((rozsah) => ({ rozsah, procenta, digity }));

/**
 * Obecné předvolby. Skutečné přístroje z labu EMB se doplní podle jejich katalogových listů
 * (otevřená otázka v ARCHITEKTURA.md kap. 19).
 */
export const PREDVOLBY_MULTIMETRU: PredvolbaMultimetru[] = [
  {
    id: 'obecny-3-5',
    nazev: 'Obecný 3½místný (2000 bodů)',
    body: 2000,
    rvst: 10e6,
    funkce: {
      DCV: rozsahy([0.2, 2, 20, 200, 1000], 0.5, 2),
      ACV: rozsahy([2, 20, 200, 750], 1.0, 3),
      DCA: rozsahy([200e-6, 2e-3, 20e-3, 200e-3, 10], 1.0, 2),
      ACA: rozsahy([2e-3, 20e-3, 200e-3, 10], 1.5, 3),
      OHM: rozsahy([200, 2e3, 20e3, 200e3, 2e6, 20e6], 0.8, 2),
    },
  },
  {
    id: 'obecny-4-5',
    nazev: 'Obecný 4½místný (20000 bodů)',
    body: 20000,
    rvst: 10e6,
    funkce: {
      DCV: rozsahy([0.2, 2, 20, 200, 1000], 0.05, 3),
      ACV: rozsahy([0.2, 2, 20, 200, 750], 0.5, 10),
      DCA: rozsahy([2e-3, 20e-3, 200e-3, 2, 10], 0.2, 5),
      ACA: rozsahy([2e-3, 20e-3, 200e-3, 2, 10], 0.8, 10),
      OHM: rozsahy([200, 2e3, 20e3, 200e3, 2e6, 20e6], 0.1, 3),
    },
  },
  {
    id: 'obecny-6-5',
    nazev: 'Stolní 6½místný (1 200 000 bodů)',
    body: 1200000,
    rvst: 10e9,
    funkce: {
      DCV: rozsahy([0.1, 1, 10, 100, 1000], 0.0035, 30),
      ACV: rozsahy([0.1, 1, 10, 100, 750], 0.06, 300),
      DCA: rozsahy([10e-3, 100e-3, 1, 3], 0.05, 50),
      ACA: rozsahy([1, 3], 0.1, 400),
      OHM: rozsahy([100, 1e3, 10e3, 100e3, 1e6, 10e6], 0.01, 40),
    },
    poznamka: 'R_vst > 10 GΩ na rozsazích do 10 V',
  },
];

export interface UdajMultimetru {
  /** zobrazený text (s rozlišením rozsahu) nebo "OL" */
  displej: string;
  hodnota: number;
  pretizeni: boolean;
  rozsah: RozsahMultimetru;
  rozliseni: number;
  /** maximální chyba Δ = δ % · |X| + D · rozlišení */
  maxChyba: number;
  /** standardní nejistota typu B: u = Δ / √3 */
  nejistota: number;
  /** relativní nejistota v % */
  relativni: number;
  /** zápis výsledku pro protokol */
  zapis: string;
}

/** Vybere nejmenší rozsah, kam se hodnota vejde (automatický rozsah). */
export function vyberRozsah(rozsahy: RozsahMultimetru[], x: number, body: number): RozsahMultimetru {
  for (const r of rozsahy) {
    const max = (r.rozsah * (body - 1)) / body;
    if (Math.abs(x) <= max * (1 + 1e-12)) return r;
  }
  return rozsahy[rozsahy.length - 1];
}

/** Zaokrouhlení nejistoty na 2 platné číslice a výsledku na stejný řád. */
export function zapisVysledku(x: number, u: number, jednotka: string): string {
  if (!(u > 0) || !Number.isFinite(u)) return formatujHodnotu(x, jednotka);
  const rad = Math.floor(Math.log10(u)) - 1;
  const krok = 10 ** rad;
  const xr = Math.round(x / krok) * krok;
  const ur = Math.ceil(u / krok - 1e-9) * krok;
  const desetin = Math.max(0, -rad);
  const f = (v: number) => v.toFixed(desetin).replace('.', ',').replace('-', '−');
  return `(${f(xr)} ± ${f(ur)}) ${jednotka}`;
}

const JEDNOTKY: Record<FunkceMultimetru, string> = { DCV: 'V', ACV: 'V', DCA: 'A', ACA: 'A', OHM: 'Ω' };

export function udajMultimetru(x: number, funkce: FunkceMultimetru, predvolba: PredvolbaMultimetru, pevnyRozsah?: number): UdajMultimetru {
  const seznam = predvolba.funkce[funkce];
  if (!seznam?.length) throw new Error(`Přístroj ${predvolba.nazev} nemá funkci ${funkce}.`);
  const rozsah = pevnyRozsah !== undefined ? (seznam.find((r) => r.rozsah === pevnyRozsah) ?? seznam[0]) : vyberRozsah(seznam, x, predvolba.body);
  const rozliseni = rozsah.rozsah / predvolba.body;
  const max = rozsah.rozsah - rozliseni;
  const pretizeni = Math.abs(x) > max * (1 + 1e-12);
  const zobrazeno = Math.round(x / rozliseni) * rozliseni;
  const desetin = Math.max(0, -Math.floor(Math.log10(rozliseni) + 1e-9));
  const jednotka = JEDNOTKY[funkce];
  const maxChyba = (rozsah.procenta / 100) * Math.abs(zobrazeno) + rozsah.digity * rozliseni;
  const nejistota = maxChyba / Math.sqrt(3);
  return {
    displej: pretizeni ? 'OL' : zobrazeno.toFixed(desetin).replace('.', ',').replace('-', '−'),
    hodnota: zobrazeno,
    pretizeni,
    rozsah,
    rozliseni,
    maxChyba,
    nejistota,
    relativni: zobrazeno !== 0 ? (nejistota / Math.abs(zobrazeno)) * 100 : Infinity,
    zapis: pretizeni ? 'přetížení – zvol vyšší rozsah' : zapisVysledku(zobrazeno, nejistota, jednotka),
  };
}

/** Efektivní hodnota střídavé složky (AC vazba, true RMS) z časového průběhu. */
export function acRms(t: number[], v: number[], odCasu = 0): number {
  const m = zmerPrubeh(t, v, odCasu);
  return Math.sqrt(Math.max(m.vrms ** 2 - m.vstr ** 2, 0));
}

// ------------------------------------------------------------------ osciloskop

export interface NastaveniKanalu {
  zapnuto: boolean;
  /** V/dílek (na displeji, už vynásobeno sondou) */
  voltNaDilek: number;
  /** posun v dílcích */
  posun: number;
  vazba: 'DC' | 'AC' | 'GND';
  sonda: 1 | 10;
  barva?: string;
}

export interface NastaveniOsciloskopu {
  kanaly: NastaveniKanalu[];
  /** s/dílek */
  casNaDilek: number;
  /** poloha triggeru v čase (střed obrazovky = 0) */
  posunCasu: number;
  trigger: { zdroj: number; uroven: number; hrana: 'vzestupna' | 'sestupna'; rezim: 'auto' | 'normal' | 'single' };
  /** reálný přístroj: 8bitový převodník a šířka pásma */
  realny: boolean;
  sirkaPasma: number;
}

export const VYCHOZI_OSCILOSKOP: NastaveniOsciloskopu = {
  kanaly: [1, 2, 3, 4].map((i) => ({ zapnuto: i <= 2, voltNaDilek: 1, posun: 0, vazba: 'DC' as const, sonda: 1 as const })),
  casNaDilek: 1e-3,
  posunCasu: 0,
  trigger: { zdroj: 0, uroven: 0, hrana: 'vzestupna', rezim: 'auto' },
  realny: false,
  sirkaPasma: 100e6,
};

export interface StopaOsciloskopu {
  kanal: number;
  /** body v dílcích: x ∈ ⟨−5, 5⟩, y ∈ ⟨−4, 4⟩ (ořezáno na ±4,2) */
  body: Array<[number, number]>;
  mereni: MereniPrubehu;
}

export interface ObrazOsciloskopu {
  stopy: StopaOsciloskopu[];
  spusteno: boolean;
  casTriggeru?: number;
}

/** Najde čas průchodu signálu úrovní triggeru (od zadaného času). */
export function najdiTrigger(t: number[], v: number[], uroven: number, hrana: 'vzestupna' | 'sestupna', od = 0): number | undefined {
  for (let i = 1; i < t.length; i++) {
    if (t[i] < od) continue;
    const a = v[i - 1];
    const b = v[i];
    const prechod = hrana === 'vzestupna' ? a < uroven && b >= uroven : a > uroven && b <= uroven;
    if (prechod) return t[i - 1] + ((uroven - a) / (b - a)) * (t[i] - t[i - 1]);
  }
  return undefined;
}

/** Jednopólová dolní propust (šířka pásma osciloskopu) na nerovnoměrně vzorkovaném průběhu. */
export function dolniPropust(t: number[], v: number[], fm: number): number[] {
  const tau = 1 / (2 * Math.PI * fm);
  const out = new Array<number>(v.length);
  out[0] = v[0];
  for (let i = 1; i < v.length; i++) {
    const a = 1 - Math.exp(-(t[i] - t[i - 1]) / tau);
    out[i] = out[i - 1] + a * (v[i] - out[i - 1]);
  }
  return out;
}

export function obrazOsciloskopu(prubehy: Array<{ t: number[]; v: number[] } | undefined>, n: NastaveniOsciloskopu, bodu = 500): ObrazOsciloskopu {
  // úprava průběhů podle vazby a reálného přístroje
  const upravene = prubehy.map((p, i) => {
    const k = n.kanaly[i];
    if (!p || !k?.zapnuto) return undefined;
    let v = p.v;
    if (n.realny) v = dolniPropust(p.t, v, n.sirkaPasma);
    if (k.vazba === 'AC') {
      const m = zmerPrubeh(p.t, v);
      v = v.map((x) => x - m.vstr);
    } else if (k.vazba === 'GND') v = v.map(() => 0);
    return { t: p.t, v };
  });
  const zdroj = upravene[n.trigger.zdroj];
  const okno = 10 * n.casNaDilek;
  let casTriggeru: number | undefined;
  let spusteno = false;
  if (zdroj) {
    // trigger se hledá až po polovině okna, aby byla vidět i doba před ním
    casTriggeru = najdiTrigger(zdroj.t, zdroj.v, n.trigger.uroven, n.trigger.hrana, zdroj.t[0] + okno / 2);
    spusteno = casTriggeru !== undefined;
  }
  if (!spusteno && n.trigger.rezim !== 'auto') return { stopy: [], spusteno: false };
  const konec = upravene.find(Boolean)?.t.at(-1) ?? 0;
  const stred = (spusteno ? casTriggeru! : Math.max(konec - okno / 2, okno / 2)) + n.posunCasu;
  const stopy: StopaOsciloskopu[] = [];
  upravene.forEach((p, i) => {
    if (!p) return;
    const k = n.kanaly[i];
    const body: Array<[number, number]> = [];
    const lsb = (8 * k.voltNaDilek) / 256;
    for (let j = 0; j < bodu; j++) {
      const x = -5 + (10 * j) / (bodu - 1);
      const cas = stred + x * n.casNaDilek;
      if (cas < p.t[0] || cas > p.t[p.t.length - 1]) continue;
      let u = interpoluj(p.t, p.v, cas);
      if (n.realny) u = Math.round(u / lsb) * lsb;
      const y = u / k.voltNaDilek + k.posun;
      body.push([x, Math.max(-4.2, Math.min(4.2, y))]);
    }
    const od = stred - okno / 2;
    stopy.push({ kanal: i, body, mereni: zmerPrubeh(p.t, p.v, Math.max(od, p.t[0])) });
  });
  return { stopy, spusteno, casTriggeru };
}

/** Řada 1-2-5 pro přepínače V/dílek a s/dílek. */
export function rada125(od: number, do_: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(od)); e <= Math.ceil(Math.log10(do_)); e++) {
    for (const m of [1, 2, 5]) {
      const x = Number((m * 10 ** e).toPrecision(3));
      if (x >= od * 0.999 && x <= do_ * 1.001) out.push(x);
    }
  }
  return out;
}

/** Automatické nastavení (tlačítko AUTOSET): V/dílek a čas/dílek podle signálu. */
export function autoset(t: number[], v: number[]): { voltNaDilek: number; casNaDilek: number; uroven: number } {
  const m = zmerPrubeh(t, v);
  // obrazovka má ±4 dílky od středu, signál má zůstat celý vidět (s malou rezervou)
  const vdil = rada125(1e-3, 100).find((x) => x * 3.8 >= Math.max(Math.abs(m.vmax), Math.abs(m.vmin), 1e-3)) ?? 10;
  const per = m.perioda ?? (t[t.length - 1] - t[0]) / 2;
  const tdil = rada125(1e-9, 10).find((x) => x * 10 >= 2.5 * per) ?? 1;
  return { voltNaDilek: vdil, casNaDilek: tdil, uroven: (m.vmax + m.vmin) / 2 };
}
