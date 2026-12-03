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
  // graf: uzly = body vodičů, hrany = úseky (vodivost ∝ 1/délka, aby se proud v paralelních
  // vodičích rozdělil jako ve skutečnosti a ne „náhodně“ podle kostry grafu)
  const sousede = new Map<string, Array<{ kam: string; hrana: number }>>();
  hrany.forEach(([a, b], idx) => {
    if (!sousede.has(k(a))) sousede.set(k(a), []);
    if (!sousede.has(k(b))) sousede.set(k(b), []);
    sousede.get(k(a))!.push({ kam: k(b), hrana: idx });
    sousede.get(k(b))!.push({ kam: k(a), hrana: idx });
  });
  const tok = new Array<number>(hrany.length).fill(NaN);
  const navstiveno = new Set<string>();
  for (const start of sousede.keys()) {
    if (navstiveno.has(start)) continue;
    const poradi: string[] = [];
    const fronta = [start];
    navstiveno.add(start);
    while (fronta.length) {
      const u = fronta.shift()!;
      poradi.push(u);
      for (const s of sousede.get(u)!) {
        if (navstiveno.has(s.kam)) continue;
        navstiveno.add(s.kam);
        fronta.push(s.kam);
      }
    }
    const hranyOstrova = [...new Set(poradi.flatMap((u) => sousede.get(u)!.map((x) => x.hrana)))];
    let nez = poradi.filter((u) => nezname.has(u));
    // zem je jeden uzel: všechny zemní neznámé jsou společný odtok
    const vsechnyZemni = nez.length > 0 && nez.every((u) => zemni.has(u));
    if (nez.length > 1 && !vsechnyZemni) continue;
    const soucet = poradi.reduce((a, u) => a + (injekce.get(u) ?? 0), 0);
    const maxInj = Math.max(1e-15, ...poradi.map((u) => Math.abs(injekce.get(u) ?? 0)));
    if (!nez.length) {
      // všechno známé: Kirchhoff musí sedět (jinak chybí proud nějakého vývodu a kreslit nic nebudeme)
      if (Math.abs(soucet) > 0.02 * maxInj + 1e-12) continue;
      nez = [poradi[0]];
    }
    const proudy = resUzlove(poradi, hranyOstrova, hrany, injekce, new Set(nez));
    if (!proudy) continue;
    for (const [h, i] of proudy) tok[h] = Math.abs(i) < 1e-9 * maxInj ? 0 : i;
  }
  return hrany.map(([a, b], i) => ({ a, b, i: tok[i] })).filter((x) => Number.isFinite(x.i));
}

/**
 * Uzlová analýza sítě vodičů: uzly `odtok` mají potenciál 0 a pohltí zbytek proudu, ostatní uzly
 * splňují Kirchhoffův zákon. Vrátí proud každé hrany ve směru a → b.
 */
function resUzlove(uzly: string[], hranyOstrova: number[], hrany: Array<[Bod, Bod]>, injekce: Map<string, number>, odtok: Set<string>): Map<number, number> | undefined {
  const volne = uzly.filter((u) => !odtok.has(u));
  const idx = new Map(volne.map((u, i) => [u, i]));
  const n = volne.length;
  const vodivost = (h: number) => {
    const [a, b] = hrany[h];
    return 1 / Math.max(0.5, Math.abs(a.x - b.x) + Math.abs(a.y - b.y));
  };
  const A = Array.from({ length: n }, () => new Float64Array(n));
  const rhs = new Float64Array(n);
  for (const u of volne) rhs[idx.get(u)!] = injekce.get(u) ?? 0;
  for (const h of hranyOstrova) {
    const [a, b] = hrany[h];
    const g = vodivost(h);
    const ia = idx.get(k(a));
    const ib = idx.get(k(b));
    if (ia !== undefined) A[ia][ia] += g;
    if (ib !== undefined) A[ib][ib] += g;
    if (ia !== undefined && ib !== undefined) {
      A[ia][ib] -= g;
      A[ib][ia] -= g;
    }
  }
  // Gaussova eliminace (ostrovy jsou malé)
  const phi = new Float64Array(n);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-14) return undefined;
    [A[c], A[p]] = [A[p], A[c]];
    [rhs[c], rhs[p]] = [rhs[p], rhs[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let j = c; j < n; j++) A[r][j] -= f * A[c][j];
      rhs[r] -= f * rhs[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let x = rhs[r];
    for (let j = r + 1; j < n; j++) x -= A[r][j] * phi[j];
    phi[r] = x / A[r][r];
  }
  const pot = (u: string) => {
    const i = idx.get(u);
    return i === undefined ? 0 : phi[i];
  };
  const out = new Map<number, number>();
  // injekce = proud do uzlu ze součástek; uzel s vyšším „potenciálem“ posílá proud do sousedů
  for (const h of hranyOstrova) {
    const [a, b] = hrany[h];
    out.set(h, (pot(k(a)) - pot(k(b))) * vodivost(h));
  }
  return out;
}
