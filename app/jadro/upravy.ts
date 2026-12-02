/**
 * Úpravy schématu popsané daty – pro živé ovládání aplikace Claudem přes MCP (a pro testy).
 * Čisté funkce: vezmou obvod a seznam úprav, vrátí nový obvod a popis toho, co se stalo.
 * Uzly (piny) se dopočítají až v editoru z geometrie (aktualizujPiny).
 */
import type { Analyza, Bod, Obvod, Otoceni, Umisteni } from './model';
import { definice, vychoziHodnoty, dalsiRef } from './soucastky';

export type Uprava =
  | { op: 'pridej_soucastku'; typ: string; ref?: string; x: number; y: number; rot?: number; zrcadlo?: boolean; hodnoty?: Record<string, string> }
  | { op: 'nastav'; ref: string; parametr: string; hodnota: string }
  | { op: 'prejmenuj'; ref: string; novy: string }
  | { op: 'presun'; ref: string; x: number; y: number; rot?: number; zrcadlo?: boolean }
  | { op: 'smaz'; ref: string }
  | { op: 'pridej_vodic'; body: Bod[] }
  | { op: 'smaz_vodic'; id: string }
  | { op: 'pridej_navesti'; nazev: string; x: number; y: number }
  | { op: 'smaz_navesti'; id: string }
  | { op: 'vloz_blok'; id: string; verze?: number | 'koncept'; ref?: string; x: number; y: number; rot?: number; parametry?: Record<string, string> }
  | { op: 'nastav_analyzy'; analyzy: Analyza[] }
  | { op: 'nastav_obvod'; nazev?: string; popis?: string; predmet?: string };

const ROTACE = [0, 90, 180, 270];
const rot = (r?: number): Otoceni | undefined => {
  if (r === undefined) return undefined;
  const n = (((Math.round(r / 90) * 90) % 360) + 360) % 360;
  if (!ROTACE.includes(n)) throw new Error(`Otočení musí být 0, 90, 180 nebo 270 (ne ${r}).`);
  return n as Otoceni;
};
const cele = (x: number, co: string) => {
  if (!Number.isFinite(x)) throw new Error(`${co}: souřadnice musí být číslo.`);
  return Math.round(x);
};

let citac = 0;
const noveId = (p: string) => `${p}${Date.now().toString(36)}${(citac++).toString(36)}`;

export function aplikujUpravy(vstup: Obvod, upravy: Uprava[]): { obvod: Obvod; zmeny: string[] } {
  const o = structuredClone(vstup);
  o.kresba = o.kresba ?? { vodice: [], navesti: [] };
  const zmeny: string[] = [];
  const refy = () => [...o.soucastky.map((s) => s.ref), ...o.bloky.map((b) => b.ref)];
  const soucastka = (ref: string) => o.soucastky.find((s) => s.ref === ref);
  const blok = (ref: string) => o.bloky.find((b) => b.ref === ref);

  upravy.forEach((u, i) => {
    const kde = `úprava ${i + 1} (${u.op})`;
    switch (u.op) {
      case 'pridej_soucastku': {
        const d = definice(u.typ);
        const ref = u.ref ?? dalsiRef(u.typ, refy());
        if (refy().includes(ref)) throw new Error(`${kde}: označení ${ref} už existuje.`);
        const hodnoty = { ...vychoziHodnoty(u.typ), ...(u.hodnoty ?? {}) };
        if (u.typ === 'port' && !u.hodnoty?.nazev) hodnoty.nazev = ref;
        for (const k of Object.keys(u.hodnoty ?? {})) if (!d.parametry.some((p) => p.id === k)) throw new Error(`${kde}: ${d.nazev} nemá parametr „${k}“ (má: ${d.parametry.map((p) => p.id).join(', ')}).`);
        o.soucastky.push({ ref, typ: u.typ, hodnoty, piny: [], umisteni: { x: cele(u.x, kde), y: cele(u.y, kde), rot: rot(u.rot), zrcadlo: u.zrcadlo || undefined } });
        zmeny.push(`přidána ${d.nazev} ${ref}`);
        break;
      }
      case 'nastav': {
        const s = soucastka(u.ref);
        const b = blok(u.ref);
        if (s) {
          const d = definice(s.typ);
          if (!d.parametry.some((p) => p.id === u.parametr)) throw new Error(`${kde}: ${s.ref} nemá parametr „${u.parametr}“ (má: ${d.parametry.map((p) => p.id).join(', ')}).`);
          s.hodnoty[u.parametr] = u.hodnota;
        } else if (b) b.parametry[u.parametr] = u.hodnota;
        else throw new Error(`${kde}: prvek ${u.ref} neexistuje.`);
        zmeny.push(`${u.ref}.${u.parametr} = ${u.hodnota}`);
        break;
      }
      case 'prejmenuj': {
        const x = soucastka(u.ref) ?? blok(u.ref);
        if (!x) throw new Error(`${kde}: prvek ${u.ref} neexistuje.`);
        if (refy().includes(u.novy)) throw new Error(`${kde}: označení ${u.novy} už existuje.`);
        x.ref = u.novy;
        const s = soucastka(u.novy);
        if (s?.typ === 'port') s.hodnoty.nazev = u.novy;
        zmeny.push(`${u.ref} → ${u.novy}`);
        break;
      }
      case 'presun': {
        const x = soucastka(u.ref) ?? blok(u.ref);
        if (!x) throw new Error(`${kde}: prvek ${u.ref} neexistuje.`);
        const um: Umisteni = { ...(x.umisteni ?? { x: 0, y: 0 }), x: cele(u.x, kde), y: cele(u.y, kde) };
        if (u.rot !== undefined) um.rot = rot(u.rot);
        if (u.zrcadlo !== undefined) um.zrcadlo = u.zrcadlo || undefined;
        x.umisteni = um;
        zmeny.push(`${u.ref} přesunut na (${um.x}, ${um.y})`);
        break;
      }
      case 'smaz': {
        const pred = o.soucastky.length + o.bloky.length;
        o.soucastky = o.soucastky.filter((s) => s.ref !== u.ref);
        o.bloky = o.bloky.filter((b) => b.ref !== u.ref);
        if (o.soucastky.length + o.bloky.length === pred) throw new Error(`${kde}: prvek ${u.ref} neexistuje.`);
        zmeny.push(`smazán ${u.ref}`);
        break;
      }
      case 'pridej_vodic': {
        if (!Array.isArray(u.body) || u.body.length < 2) throw new Error(`${kde}: vodič potřebuje aspoň 2 body.`);
        const body = u.body.map((b) => ({ x: cele(b.x, kde), y: cele(b.y, kde) }));
        for (let k = 1; k < body.length; k++) {
          if (body[k].x !== body[k - 1].x && body[k].y !== body[k - 1].y) throw new Error(`${kde}: úsek ${k} vede šikmo – vodiče jsou jen vodorovné a svislé (přidej roh).`);
        }
        const id = noveId('w');
        o.kresba!.vodice.push({ id, body });
        zmeny.push(`vodič ${id}: ${body.map((b) => `(${b.x},${b.y})`).join('–')}`);
        break;
      }
      case 'smaz_vodic': {
        const pred = o.kresba!.vodice.length;
        o.kresba!.vodice = o.kresba!.vodice.filter((w) => w.id !== u.id);
        if (o.kresba!.vodice.length === pred) throw new Error(`${kde}: vodič ${u.id} neexistuje.`);
        zmeny.push(`smazán vodič ${u.id}`);
        break;
      }
      case 'pridej_navesti': {
        const id = noveId('n');
        o.kresba!.navesti.push({ id, nazev: u.nazev, bod: { x: cele(u.x, kde), y: cele(u.y, kde) } });
        zmeny.push(`návěští ${u.nazev} na (${u.x}, ${u.y})`);
        break;
      }
      case 'smaz_navesti': {
        const pred = o.kresba!.navesti.length;
        o.kresba!.navesti = o.kresba!.navesti.filter((n) => n.id !== u.id && n.nazev !== u.id);
        if (o.kresba!.navesti.length === pred) throw new Error(`${kde}: návěští ${u.id} neexistuje.`);
        zmeny.push(`smazáno návěští ${u.id}`);
        break;
      }
      case 'vloz_blok': {
        let ref = u.ref;
        if (!ref) for (let k = 1; !ref || refy().includes(ref); k++) ref = `B${k}`;
        if (refy().includes(ref)) throw new Error(`${kde}: označení ${ref} už existuje.`);
        o.bloky.push({ ref, blok: { id: u.id, verze: u.verze ?? 'koncept' }, parametry: u.parametry ?? {}, piny: [], umisteni: { x: cele(u.x, kde), y: cele(u.y, kde), rot: rot(u.rot) } });
        zmeny.push(`vložen blok ${u.id} jako ${ref}`);
        break;
      }
      case 'nastav_analyzy':
        o.analyzy = u.analyzy;
        zmeny.push(`analýzy: ${u.analyzy.map((a) => a.typ).join(', ') || 'žádné'}`);
        break;
      case 'nastav_obvod':
        if (u.nazev !== undefined) o.nazev = u.nazev;
        if (u.popis !== undefined) o.popis = u.popis;
        if (u.predmet !== undefined) o.predmet = u.predmet;
        zmeny.push('vlastnosti obvodu');
        break;
      default:
        throw new Error(`${kde}: neznámá úprava.`);
    }
  });
  return { obvod: o, zmeny };
}

/** Stručný popis obvodu pro Clauda: prvky s uzly na vývodech, vodiče, návěští, analýzy. */
export function souhrnObvodu(o: Obvod) {
  return {
    id: o.id,
    nazev: o.nazev,
    soucastky: o.soucastky.map((s) => ({ ref: s.ref, typ: s.typ, hodnoty: s.hodnoty, uzly: s.piny, poloha: s.umisteni })),
    bloky: o.bloky.map((b) => ({ ref: b.ref, blok: `${b.blok.id}@${b.blok.verze}`, parametry: b.parametry, uzly: b.piny, poloha: b.umisteni })),
    vodice: (o.kresba?.vodice ?? []).map((w) => ({ id: w.id, body: w.body })),
    navesti: (o.kresba?.navesti ?? []).map((n) => ({ id: n.id, nazev: n.nazev, bod: n.bod })),
    analyzy: o.analyzy,
  };
}
