/**
 * Úpravy tvaru vodiče: posun úseku a rohu, zjednodušení lomené čáry.
 * Vodič je pravoúhlá lomená čára v dílcích mřížky. Konce vodiče zůstávají na místě
 * (jsou připojené k vývodům nebo jiným vodičům); když se posouvá krajní úsek, přidá se roh.
 */
import type { Bod } from './model';

const stejne = (a: Bod, b: Bod) => a.x === b.x && a.y === b.y;

/** Odstraní zdvojené body a body uprostřed přímého úseku (i když se čára vrací zpět). */
export function zjednodus(body: Bod[]): Bod[] {
  const out: Bod[] = [];
  for (const b of body) {
    const p = out[out.length - 1];
    if (p && stejne(p, b)) continue;
    out.push(b);
    while (out.length >= 3) {
      const [a, m, c] = out.slice(-3);
      if ((a.x === m.x && m.x === c.x) || (a.y === m.y && m.y === c.y)) out.splice(out.length - 2, 1);
      else break;
    }
  }
  return out;
}

/** Úsek i (mezi body i a i+1) je vodorovný? (nulový úsek bere jako vodorovný) */
export function jeVodorovny(body: Bod[], i: number): boolean {
  return body[i].y === body[i + 1].y;
}

/**
 * Posune úsek i kolmo na jeho směr (vodorovný o dy, svislý o dx). Sousední úseky se
 * prodlouží nebo zkrátí. Krajní body vodiče se nehýbou: u krajního úseku vznikne nový roh.
 */
export function posunUsek(body: Bod[], i: number, dx: number, dy: number): Bod[] {
  if (i < 0 || i + 1 >= body.length) return body;
  const vodorovny = jeVodorovny(body, i);
  const d = vodorovny ? { x: 0, y: dy } : { x: dx, y: 0 };
  if (!d.x && !d.y) return body;
  const a = body[i];
  const b = body[i + 1];
  const a2 = { x: a.x + d.x, y: a.y + d.y };
  const b2 = { x: b.x + d.x, y: b.y + d.y };
  const out = body.slice(0, i);
  // začátek úseku: krajní bod zůstane a připojí se novým rohem, jinak se posune
  if (i === 0) out.push(a, a2);
  else out.push(a2);
  if (i + 1 === body.length - 1) out.push(b2, b);
  else out.push(b2);
  out.push(...body.slice(i + 2));
  return zjednodus(out);
}

/** Posune vnitřní roh k (oba úseky, které se v něm stýkají). Krajní bod se neposouvá. */
export function posunRoh(body: Bod[], k: number, dx: number, dy: number): Bod[] {
  if (k <= 0 || k >= body.length - 1) return body;
  // nejdřív úsek před rohem, pak za ním; index se po vložení rohu může posunout
  const predVodorovny = jeVodorovny(body, k - 1);
  let b = posunUsek(body, k - 1, predVodorovny ? 0 : dx, predVodorovny ? dy : 0);
  // najít nové umístění rohu: bod posunutý o (dx, dy)
  const cil = { x: body[k].x + (predVodorovny ? 0 : dx), y: body[k].y + (predVodorovny ? dy : 0) };
  const j = b.findIndex((p) => stejne(p, cil));
  if (j < 0 || j >= b.length - 1) return b;
  const zaVodorovny = jeVodorovny(b, j);
  b = posunUsek(b, j, zaVodorovny ? 0 : dx, zaVodorovny ? dy : 0);
  return b;
}

/** Nejbližší úsek vodiče k bodu (přesné souřadnice), nebo -1, když je dál než `max`. */
export function nejblizsiUsek(body: Bod[], p: Bod, max = 0.6): number {
  let nej = -1;
  let vzd = max;
  for (let i = 0; i + 1 < body.length; i++) {
    const a = body[i];
    const b = body[i + 1];
    const x = Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), p.x));
    const y = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), p.y));
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= vzd) {
      vzd = d;
      nej = i;
    }
  }
  return nej;
}

/** Vnitřní roh vodiče blízko bodu, nebo -1. */
export function nejblizsiRoh(body: Bod[], p: Bod, max = 0.45): number {
  for (let k = 1; k < body.length - 1; k++) if (Math.hypot(body[k].x - p.x, body[k].y - p.y) <= max) return k;
  return -1;
}

/**
 * Srovná „schody“ (vznikají natahováním konců při přesunu součástek): když jde vodič
 * jen jedním směrem vodorovně i svisle (monotónně), nahradí ho jedním rohem. Směr prvního
 * úseku se zachová. Vodič, který se vrací (objíždí překážku), nechá být.
 */
export function srovnejSchody(body: Bod[]): Bod[] {
  const b = zjednodus(body);
  if (b.length <= 3) return b;
  const sx = new Set<number>();
  const sy = new Set<number>();
  for (let i = 0; i + 1 < b.length; i++) {
    const dx = Math.sign(b[i + 1].x - b[i].x);
    const dy = Math.sign(b[i + 1].y - b[i].y);
    if (dx) sx.add(dx);
    if (dy) sy.add(dy);
  }
  if (sx.size > 1 || sy.size > 1) return b;
  const a = b[0];
  const c = b[b.length - 1];
  const prvniVodorovny = jeVodorovny(b, 0);
  return zjednodus(prvniVodorovny ? [a, { x: c.x, y: a.y }, c] : [a, { x: a.x, y: c.y }, c]);
}
