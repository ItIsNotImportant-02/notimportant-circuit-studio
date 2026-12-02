/**
 * Šipky napětí a proudu ve schématu: k jakým uzlům a vodičům patří, jakou hodnotu ukazují
 * a jak ji zapsat (stejnosměrně, okamžitá hodnota, fázor jako amplituda a fáze, Re/Im, efektivní hodnota).
 * Šipka nic neměří ani nezatěžuje, jen čte výsledky simulace.
 */
import type { Blok, Bod, InstanceBloku, Obvod, Sipka, ZobrazeniAC } from './model';
import { polohyPinuBloku, polohyPinuSoucastky, type OdvozeneSite } from './geometrie';
import { formatujHodnotu } from './jednotky';

export interface Fazor {
  re: number;
  im: number;
}

const stejne = (a: Bod, b: Bod) => a.x === b.x && a.y === b.y;

function naUsecce(p: Bod, a: Bod, b: Bod): boolean {
  if (a.x === b.x) return p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
  if (a.y === b.y) return p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x);
  return false;
}

/** Uzel v bodě schématu: vývod součástky nebo bloku, vodič, název uzlu. */
export function uzelVBode(
  o: Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>,
  site: OdvozeneSite | undefined,
  p: Bod,
  blokDef: (b: InstanceBloku) => Pick<Blok, 'porty' | 'symbol'> | undefined = () => undefined,
): string | undefined {
  for (const s of o.soucastky) {
    if (!s.umisteni) continue;
    let pp: Bod[];
    try {
      pp = polohyPinuSoucastky(s);
    } catch {
      continue;
    }
    const i = pp.findIndex((q) => stejne(q, p));
    if (i >= 0 && s.piny[i]) return s.piny[i];
  }
  for (const b of o.bloky) {
    const d = blokDef(b);
    if (!d || !b.umisteni) continue;
    const i = polohyPinuBloku(b, d).findIndex((q) => stejne(q, p));
    if (i >= 0 && b.piny[i]) return b.piny[i];
  }
  for (const w of o.kresba?.vodice ?? []) {
    for (let i = 0; i + 1 < w.body.length; i++) if (naUsecce(p, w.body[i], w.body[i + 1]) && site?.vodice[w.id]) return site.vodice[w.id];
  }
  for (const n of o.kresba?.navesti ?? []) if (stejne(n.bod, p)) return /^(0|gnd)$/i.test(n.nazev) ? '0' : n.nazev.replace(/[^A-Za-z0-9_]/g, '_');
  return undefined;
}

/** Označení šipky napětí ze jmen uzlů: U_A (proti GND), U_AB, u delších jmen U_{A,B}. */
export function indexNapeti(a: string, b: string): string {
  if (b === 'GND') return a;
  if (a === 'GND') return `GND,${b}`;
  return a.length <= 2 && b.length <= 2 ? `${a}${b}` : `${a},${b}`;
}

export interface UsekProudu {
  a: Bod;
  b: Bod;
  i: number;
}

/**
 * Proud šipky ve směru a → b. Šipka položená na dvoupólové součástce (mezi jejími vývody)
 * bere proud součástky, šipka na vodiči proud úseku vodiče (z rozložení proudů pro animaci).
 */
export function proudSipky(
  o: Pick<Obvod, 'soucastky' | 'kresba'>,
  s: Pick<Sipka, 'a' | 'b'>,
  proudy: Record<string, number>,
  useky: UsekProudu[],
): { i?: number; ref?: string } {
  const d = { x: s.b.x - s.a.x, y: s.b.y - s.a.y };
  for (const x of o.soucastky) {
    if (!x.umisteni) continue;
    let pp: Bod[];
    try {
      pp = polohyPinuSoucastky(x);
    } catch {
      continue;
    }
    if (pp.length !== 2) continue;
    if (naUsecce(s.a, pp[0], pp[1]) && naUsecce(s.b, pp[0], pp[1])) {
      const smer = Math.sign(d.x * (pp[1].x - pp[0].x) + d.y * (pp[1].y - pp[0].y));
      const i = proudy[x.ref];
      return { i: i === undefined || !smer ? undefined : smer * i, ref: x.ref };
    }
  }
  const m = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
  for (const u of useky) {
    const vodorovny = u.a.y === u.b.y;
    const lezi = vodorovny ? m.y === u.a.y && m.x >= Math.min(u.a.x, u.b.x) && m.x <= Math.max(u.a.x, u.b.x) : m.x === u.a.x && m.y >= Math.min(u.a.y, u.b.y) && m.y <= Math.max(u.a.y, u.b.y);
    if (!lezi) continue;
    const smer = Math.sign(d.x * (u.b.x - u.a.x) + d.y * (u.b.y - u.a.y));
    if (smer) return { i: smer * u.i };
  }
  return {};
}

export function modulFazoru(f: Fazor): number {
  return Math.hypot(f.re, f.im);
}

export function fazeFazoru(f: Fazor): number {
  return (Math.atan2(f.im, f.re) * 180) / Math.PI;
}

const cislo = (x: number, c = 4) => formatujHodnotu(x, '', { cislic: c }).trim();

/**
 * Text hodnoty. Stejnosměrná nebo okamžitá hodnota: „5,000 V“. Fázor (amplituda = modul,
 * jak ho počítá AC analýza): „5,000 V ∠ −12,3°“, „3,000 + j4,000 V“, nebo efektivní „3,536 V ef“.
 */
export function textHodnoty(h: { cislo?: number; fazor?: Fazor }, jednotka: 'V' | 'A', zobrazeni: ZobrazeniAC = 'amp_faze'): string {
  if (h.fazor) {
    const f = h.fazor;
    if (zobrazeni === 're_im') {
      const z = f.im < 0 ? '−' : '+';
      return `${cislo(f.re)} ${z} j${cislo(Math.abs(f.im))} ${jednotka}`;
    }
    if (zobrazeni === 'ef') return `${formatujHodnotu(modulFazoru(f) / Math.SQRT2, jednotka, { cislic: 4 })} ef`;
    const faze = fazeFazoru(f);
    return `${formatujHodnotu(modulFazoru(f), jednotka, { cislic: 4 })} ∠ ${faze < 0 ? '−' : ''}${Math.abs(faze).toFixed(1).replace('.', ',')}°`;
  }
  if (h.cislo === undefined || !Number.isFinite(h.cislo)) return '—';
  return formatujHodnotu(h.cislo, jednotka, { cislic: 4 });
}

/** Rozdíl fázorů a − b. */
export function rozdilFazoru(a: Fazor | undefined, b: Fazor | undefined): Fazor | undefined {
  if (!a || !b) return undefined;
  return { re: a.re - b.re, im: a.im - b.im };
}
