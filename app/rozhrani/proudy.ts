/**
 * Rozložení proudů do vodičů pro animaci: ze známých proudů součástek (dvoupólů) se
 * dopočítá proud v každém úseku vodiče (Kirchhoffův zákon na stromu vodičů).
 * Přístroje, které proud nevedou (voltmetr, sonda, port), mají proud nulový. Zem je jeden uzel:
 * když jsou v ostrově jen zemní neznámé (značky země, návěští GND), zbytek proudu teče do země.
 * Ostrov s více jinými neznámými (vícepólové prvky, návěští spojující ostrovy) se neanimuje.
 */
import type { Bod, Obvod } from '../jadro/model';
import { polohyPinuSoucastky } from '../jadro/geometrie';
import { definice } from '../jadro/soucastky';

export interface ProudUseku {
  a: Bod;
  b: Bod;
  /** proud ve směru a → b [A] */
  i: number;
}

const k = (b: Bod) => `${b.x},${b.y}`;

/** Součástky, které proud (téměř) nevedou: když simulace jejich proud nedá, je nulový. */
const NEVODIVE = new Set(['voltmetr', 'sonda_osc', 'port']);

function naUsecce(p: Bod, a: Bod, b: Bod): boolean {
  if (a.x === b.x) return p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
  if (a.y === b.y) return p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x);
  return false;
}

export function proudyVodicu(o: Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>, proudy: Record<string, number>, piny: Array<{ bod: Bod; i?: number }> = []): ProudUseku[] {
  const vodice = o.kresba?.vodice ?? [];
  // body: konce úseků, piny součástek, návěští, další piny (bloky)
  const injekce = new Map<string, number>();
  const nezname = new Set<string>();
  /** neznámé, které jsou zemí (všechny jsou jeden uzel) */
  const zemni = new Set<string>();
  const vsechnyBody: Bod[] = [];
  for (const s of o.soucastky) {
    const pp = polohyPinuSoucastky(s);
    try {
      definice(s.typ);
    } catch {
      continue;
    }
    const i = proudy[s.ref];
    pp.forEach((p, idx) => {
      vsechnyBody.push(p);
      if (pp.length === 2 && i !== undefined && Number.isFinite(i)) {
        // proud I vtéká do pinu 0 součástky → z vodiče odtéká I; z pinu 1 do vodiče přitéká I
        injekce.set(k(p), (injekce.get(k(p)) ?? 0) + (idx === 0 ? -i : i));
      } else if (NEVODIVE.has(s.typ)) {
        // nic neodebírá
      } else if (s.typ === 'zem') {
        nezname.add(k(p));
        zemni.add(k(p));
      } else nezname.add(k(p));
    });
  }
  // návěští je neznámý odběr jen tehdy, když stejné jméno existuje i jinde (spojuje ostrovy)
  const pocty = new Map<string, number>();
  for (const n of o.kresba?.navesti ?? []) pocty.set(n.nazev, (pocty.get(n.nazev) ?? 0) + 1);
  for (const n of o.kresba?.navesti ?? []) {
    vsechnyBody.push(n.bod);
    if (/^(0|gnd|zem)$/i.test(n.nazev)) {
      nezname.add(k(n.bod));
      zemni.add(k(n.bod));
    } else if ((pocty.get(n.nazev) ?? 0) > 1) nezname.add(k(n.bod));
  }
  for (const p of piny) {
    vsechnyBody.push(p.bod);
    if (p.i === undefined || !Number.isFinite(p.i)) nezname.add(k(p.bod));
    else injekce.set(k(p.bod), (injekce.get(k(p.bod)) ?? 0) - p.i);
  }
  // úseky rozdělené v bodech, které na nich leží
  const konce: Bod[] = vodice.flatMap((w) => [w.body[0], w.body[w.body.length - 1]]);
  const hrany: Array<[Bod, Bod]> = [];
  for (const w of vodice) {
    for (let i = 0; i + 1 < w.body.length; i++) {
      const a = w.body[i];
      const b = w.body[i + 1];
      const vnitrni = [...vsechnyBody, ...konce, ...w.body].filter((p) => naUsecce(p, a, b) && k(p) !== k(a) && k(p) !== k(b));
      const d = (p: Bod) => Math.abs(p.x - a.x) + Math.abs(p.y - a.y);
      const body = [a, ...[...new Map(vnitrni.map((p) => [k(p), p])).values()].sort((x, y) => d(x) - d(y)), b];
      for (let j = 0; j + 1 < body.length; j++) hrany.push([body[j], body[j + 1]]);
    }
  }
  // graf
  const sousede = new Map<string, Array<{ kam: string; hrana: number; smer: 1 | -1 }>>();
  const bod = new Map<string, Bod>();
  hrany.forEach(([a, b], idx) => {
    bod.set(k(a), a);
    bod.set(k(b), b);
    if (!sousede.has(k(a))) sousede.set(k(a), []);
    if (!sousede.has(k(b))) sousede.set(k(b), []);
    sousede.get(k(a))!.push({ kam: k(b), hrana: idx, smer: 1 });
    sousede.get(k(b))!.push({ kam: k(a), hrana: idx, smer: -1 });
  });
  const tok = new Array<number>(hrany.length).fill(NaN);
  const navstiveno = new Set<string>();
  for (const start of sousede.keys()) {
    if (navstiveno.has(start)) continue;
    // ostrov (BFS) + kostra
    const poradi: string[] = [];
    const rodic = new Map<string, { od: string; hrana: number; smer: 1 | -1 }>();
    const fronta = [start];
    navstiveno.add(start);
    while (fronta.length) {
      const u = fronta.shift()!;
      poradi.push(u);
      for (const s of sousede.get(u)!) {
        if (navstiveno.has(s.kam)) continue;
        navstiveno.add(s.kam);
        rodic.set(s.kam, { od: u, hrana: s.hrana, smer: s.smer });
        fronta.push(s.kam);
      }
    }
    let nez = poradi.filter((u) => nezname.has(u));
    // jen zemní neznámé: zem je jeden uzel, celý zbytek proudu ostrova teče do první z nich
    if (nez.length > 1 && nez.every((u) => zemni.has(u))) nez = [nez[0]];
    if (nez.length > 1) continue;
    const zbytek = new Map<string, number>();
    for (const u of poradi) zbytek.set(u, injekce.get(u) ?? 0);
    if (nez.length === 1) {
      const soucet = poradi.reduce((a, u) => a + (injekce.get(u) ?? 0), 0);
      zbytek.set(nez[0], (zbytek.get(nez[0]) ?? 0) - soucet);
    }
    // od listů ke kořeni: proud z uzlu u do rodiče = součet injekcí podstromu
    for (const u of [...poradi].reverse()) {
      const r = rodic.get(u);
      if (!r) continue;
      const i = zbytek.get(u)!;
      // hrana r.hrana vede od r.od k u ve směru r.smer (1 = a→b). Proud teče u → rodič.
      tok[r.hrana] = r.smer === 1 ? -i : i;
      zbytek.set(r.od, zbytek.get(r.od)! + i);
    }
    for (const s of poradi) for (const x of sousede.get(s)!) if (Number.isNaN(tok[x.hrana])) tok[x.hrana] = 0;
  }
  return hrany.map(([a, b], i) => ({ a, b, i: tok[i] })).filter((x) => Number.isFinite(x.i));
}
