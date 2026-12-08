/**
 * Jednotky a SI předpony.
 *
 * Hodnoty se zadávají tak, jak se píšou v elektrotechnice: 4k7, 100n, 2u2, 10Meg, 1,5 kΩ.
 * Interně se pracuje s čísly v základních jednotkách. Pro ngspice se hodnoty převádějí
 * do jeho zápisu (pozor: v SPICE je "M" mili, mega je "Meg").
 */

export const PREDPONY: Record<string, number> = {
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  µ: 1e-6,
  μ: 1e-6,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  Meg: 1e6,
  MEG: 1e6,
  meg: 1e6,
  G: 1e9,
  T: 1e12,
};

/** Jednotky, které se smí objevit za číslem a ignorují se při převodu. */
const ZNAME_JEDNOTKY = ['Ω', 'ohm', 'Ohm', 'V', 'A', 'F', 'H', 'Hz', 'W', 's', 'S', '%', '°C', 'dB', 'VA', 'var'];

export class ChybaHodnoty extends Error {
  constructor(public readonly vstup: string, zprava: string) {
    super(zprava);
    this.name = 'ChybaHodnoty';
  }
}

/**
 * Převede zápis hodnoty na číslo.
 *
 * Podporuje: "4k7" (= 4700), "100n", "2u2", "10Meg", "1,5k", "1.5 kΩ", "-3.3", "1e-6", "47 µF", "10%".
 * U "M" platí elektrotechnická konvence: samotné "M" = mega (1M = 1 MΩ). Mili se píše "m".
 */
export function parsujHodnotu(vstup: string | number): number {
  if (typeof vstup === 'number') {
    if (!Number.isFinite(vstup)) throw new ChybaHodnoty(String(vstup), 'Hodnota není konečné číslo.');
    return vstup;
  }
  const puvodni = vstup;
  let s = vstup.trim().replace(/\s+/g, '').replace(/−/g, '-');
  if (s === '') throw new ChybaHodnoty(puvodni, 'Hodnota je prázdná.');

  // odstranit jednotku na konci (nejdelší shoda první)
  const jednotky = [...ZNAME_JEDNOTKY].sort((a, b) => b.length - a.length);
  for (const j of jednotky) {
    if (s.endsWith(j) && s.length > j.length) {
      // "m" nesmí být uříznuto jako jednotka, "F" po předponě ano: "100nF"
      s = s.slice(0, -j.length);
      break;
    }
  }
  s = s.replace(',', '.');

  // čisté číslo včetně exponentu
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return Number(s);

  // číslo + předpona (+ volitelné číslice za předponou: 4k7)
  const m = /^([-+]?)(\d*\.?\d*)(Meg|MEG|meg|[fpnuµμmkKMGT])(\d*)$/.exec(s);
  if (m) {
    const [, znamenko, cela, predpona, zbytek] = m;
    if (cela === '' && zbytek === '') throw new ChybaHodnoty(puvodni, `„${puvodni}“ není platná hodnota.`);
    let cislo: number;
    if (zbytek !== '') {
      if (cela.includes('.')) throw new ChybaHodnoty(puvodni, `„${puvodni}“: zápis typu 4k7 nesmí obsahovat desetinnou tečku.`);
      cislo = Number(`${cela || '0'}.${zbytek}`);
    } else {
      cislo = Number(cela);
    }
    if (!Number.isFinite(cislo)) throw new ChybaHodnoty(puvodni, `„${puvodni}“ není platná hodnota.`);
    const v = cislo * PREDPONY[predpona];
    return znamenko === '-' ? -v : v;
  }
  throw new ChybaHodnoty(puvodni, `„${puvodni}“ není platná hodnota. Příklady: 4k7, 100n, 2u2, 10Meg, 1,5k.`);
}

/** Zkusí převést hodnotu, při chybě vrátí undefined. */
export function zkusParsovat(vstup: string | number | undefined | null): number | undefined {
  if (vstup === undefined || vstup === null) return undefined;
  try {
    return parsujHodnotu(vstup);
  } catch {
    return undefined;
  }
}

const ZOBRAZOVANE: Array<[number, string]> = [
  [1e12, 'T'],
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
  [1e-15, 'f'],
];

/** Zaokrouhlí na daný počet platných číslic a vrátí text bez zbytečných nul. */
function platneCislice(x: number, cislic: number): string {
  if (x === 0) return '0';
  const s = Number(x.toPrecision(cislic));
  // vyhnout se exponentu u běžných čísel
  let t = s.toString();
  if (/e/.test(t)) t = s.toFixed(Math.max(0, cislic - 1));
  return t;
}

export interface MoznostiFormatu {
  /** počet platných číslic (výchozí 4) */
  cislic?: number;
  /** desetinná čárka (výchozí true – česky) */
  carka?: boolean;
  /** mezera mezi číslem a jednotkou (výchozí true) */
  mezera?: boolean;
}

/**
 * Naformátuje číslo s SI předponou a jednotkou: 4700 → "4,7 kΩ", 1e-7 → "100 n".
 * Desetinná čárka, jednotka vždy u hodnoty.
 */
export function formatujHodnotu(x: number, jednotka = '', moznosti: MoznostiFormatu = {}): string {
  const cislic = moznosti.cislic ?? 4;
  const carka = moznosti.carka ?? true;
  const mezera = moznosti.mezera ?? true;
  if (!Number.isFinite(x)) return Number.isNaN(x) ? '—' : x > 0 ? '∞' : '−∞';
  const abs = Math.abs(x);
  let text: string;
  if (abs === 0) {
    text = '0';
    return `${text}${jednotka ? (mezera ? ' ' : '') + jednotka : ''}`;
  }
  let vybrano: [number, string] = ZOBRAZOVANE[ZOBRAZOVANE.length - 1];
  for (const p of ZOBRAZOVANE) {
    if (abs >= p[0] * 0.9995) {
      vybrano = p;
      break;
    }
  }
  if (abs < 1e-15) vybrano = [1e-15, 'f'];
  let mantisa = Number(platneCislice(x / vybrano[0], cislic));
  // zaokrouhlení může přetéct na 1000 → posunout předponu
  const idx = ZOBRAZOVANE.indexOf(vybrano);
  if (Math.abs(mantisa) >= 1000 && idx > 0) {
    vybrano = ZOBRAZOVANE[idx - 1];
    mantisa = Number(platneCislice(x / vybrano[0], cislic));
  }
  text = String(mantisa).replace('-', '−');
  if (carka) text = text.replace('.', ',');
  const pripona = vybrano[1] + jednotka;
  return pripona ? `${text}${mezera ? ' ' : ''}${pripona}` : text;
}

/** Zápis hodnoty pro ngspice: 4700 → "4.7k", 1e6 → "1Meg", 1e-3 → "1m". */
export function formatujSpice(x: number): string {
  if (!Number.isFinite(x)) throw new ChybaHodnoty(String(x), 'Hodnota pro ngspice musí být konečné číslo.');
  if (x === 0) return '0';
  const abs = Math.abs(x);
  const tabulka: Array<[number, string]> = [
    [1e12, 'T'],
    [1e9, 'G'],
    [1e6, 'Meg'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'u'],
    [1e-9, 'n'],
    [1e-12, 'p'],
    [1e-15, 'f'],
  ];
  for (const [nasobek, pripona] of tabulka) {
    if (abs >= nasobek) {
      const m = Number((x / nasobek).toPrecision(12));
      return `${m}${pripona}`;
    }
  }
  return x.toExponential(12).replace(/\.?0+e/, 'e');
}

/**
 * Převede uživatelský zápis na zápis pro ngspice.
 * Výrazy ve složených závorkách ({R1*2}) a odkazy na parametry se nechají beze změny.
 */
export function hodnotaProSpice(vstup: string | number): string {
  if (typeof vstup === 'string') {
    const t = vstup.trim();
    if (t.startsWith('{') && t.endsWith('}')) return t;
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t) && zkusParsovat(t) === undefined) return `{${t}}`;
  }
  return formatujSpice(parsujHodnotu(vstup));
}

/** Řada E (E6, E12, E24, E96) – pro výběr nejbližší vyráběné hodnoty. */
export const RADY_E: Record<'E6' | 'E12' | 'E24', number[]> = {
  E6: [1.0, 1.5, 2.2, 3.3, 4.7, 6.8],
  E12: [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2],
  E24: [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1],
};

/** Nejbližší hodnota z řady E (logaritmicky). */
export function nejblizsiE(x: number, rada: keyof typeof RADY_E = 'E24'): number {
  if (x <= 0) throw new ChybaHodnoty(String(x), 'Hodnota z řady E musí být kladná.');
  const dek = Math.floor(Math.log10(x));
  let nejlepsi = x;
  let nejmensiChyba = Infinity;
  for (const d of [dek - 1, dek, dek + 1]) {
    for (const z of RADY_E[rada]) {
      const kandidat = Number((z * 10 ** d).toPrecision(3));
      const chyba = Math.abs(Math.log(kandidat / x));
      if (chyba < nejmensiChyba) {
        nejmensiChyba = chyba;
        nejlepsi = kandidat;
      }
    }
  }
  return nejlepsi;
}
