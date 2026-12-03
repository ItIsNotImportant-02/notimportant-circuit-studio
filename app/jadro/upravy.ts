/**
 * Úpravy schématu popsané daty – pro živé ovládání aplikace Claudem přes MCP (a pro testy).
 * Čisté funkce: vezmou obvod a seznam úprav, vrátí nový obvod a popis toho, co se stalo.
 * Uzly (piny) se dopočítají až v editoru z geometrie (aktualizujPiny).
 */
import type { Analyza, Bod, Obvod, Otoceni, Umisteni } from './model';
import { definice, vychoziHodnoty, dalsiRef, vychoziMinusZem } from './soucastky';
import { jmenaUzlu } from './uzly';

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
  | { op: 'nastav_obvod'; nazev?: string; popis?: string; predmet?: string }
  | { op: 'pridej_sipku'; druh: 'napeti' | 'proud'; a: Bod; b: Bod; popis?: string }
  | { op: 'smaz_sipku'; id: string }
  | { op: 'pridej_panel'; ref: string; x: number; y: number }
  | { op: 'smaz_panel'; ref: string }
  | { op: 'posun_popisek'; id: string; dx: number; dy: number }
  /**
   * Zobrazení a poloha popisků: součástka (ref) – zobrazeni {nazev, hodnota, proud, napeti}, posunPopisku, posunUdaje, zamceno;
   * název uzlu (id nebo jméno) – zobrazeni {druh, uzel, zobrazeniAC}, posun, spojnice, zamceno;
   * šipka (id) – posun, posunPopisku, zamceno; panel (id nebo ref přístroje) – zamceno.
   */
  | {
      op: 'nastav_zobrazeni';
      id: string;
      zobrazeni?: Record<string, unknown>;
      posun?: Bod | null;
      posunPopisku?: Bod | null;
      posunUdaje?: Bod | null;
      spojnice?: 'vzdy' | 'vyber' | 'nikdy' | null;
      zamceno?: boolean;
    }
  /** varianta vnitřku bloku u instance (id varianty, nebo 'auto' = podle přepínače Modely) */
  | { op: 'nastav_variantu'; ref: string; varianta: string }
  /** napětí globální napájecí sítě (VCC, VEE…) pro nezapojené napájecí vývody bloků; null = výchozí */
  | { op: 'nastav_napajeni'; sit: string; napeti: string | null };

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
        const mz = vychoziMinusZem(u.typ, o.soucastky);
        if (mz && u.hodnoty?.minusZem === undefined) hodnoty.minusZem = mz;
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
        const doplnek = [u.rot !== undefined ? `otočen o ${um.rot ?? 0}°` : '', u.zrcadlo !== undefined ? (um.zrcadlo ? 'zrcadlen' : 'bez zrcadlení') : ''].filter(Boolean);
        zmeny.push(`${u.ref} přesunut na (${um.x}, ${um.y})${doplnek.length ? `, ${doplnek.join(', ')}` : ''}`);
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
      case 'nastav_variantu': {
        const b = o.bloky.find((x) => x.ref === u.ref);
        if (!b) throw new Error(`${kde}: blok ${u.ref} v obvodu není.`);
        if (u.varianta === 'auto' || !u.varianta) delete b.varianta;
        else b.varianta = u.varianta;
        zmeny.push(`${u.ref}: varianta ${u.varianta || 'auto'}`);
        break;
      }
      case 'nastav_napajeni': {
        const n = { ...(o.simulace.napajeni ?? {}) };
        if (u.napeti === null) delete n[u.sit];
        else n[u.sit] = u.napeti;
        o.simulace = { ...o.simulace, napajeni: Object.keys(n).length ? n : undefined };
        zmeny.push(`napájení ${u.sit} = ${u.napeti ?? 'výchozí'}`);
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
      case 'pridej_sipku': {
        if (u.druh !== 'napeti' && u.druh !== 'proud') throw new Error(`${kde}: druh šipky je napeti nebo proud.`);
        const a = { x: cele(u.a?.x, kde), y: cele(u.a?.y, kde) };
        const b = { x: cele(u.b?.x, kde), y: cele(u.b?.y, kde) };
        if (a.x === b.x && a.y === b.y) throw new Error(`${kde}: začátek a konec šipky musí být různé body.`);
        const id = noveId('a');
        (o.kresba!.sipky = o.kresba!.sipky ?? []).push({ id, druh: u.druh, a, b, ...(u.popis ? { popis: u.popis } : {}) });
        zmeny.push(`šipka ${u.druh === 'napeti' ? 'napětí' : 'proudu'} ${id}: (${a.x},${a.y}) → (${b.x},${b.y})`);
        break;
      }
      case 'smaz_sipku': {
        const pred = o.kresba!.sipky?.length ?? 0;
        o.kresba!.sipky = (o.kresba!.sipky ?? []).filter((x) => x.id !== u.id);
        if (o.kresba!.sipky.length === pred) throw new Error(`${kde}: šipka ${u.id} neexistuje.`);
        zmeny.push(`smazána šipka ${u.id}`);
        break;
      }
      case 'pridej_panel': {
        const s = soucastka(u.ref);
        if (!s || !['voltmetr', 'ampermetr', 'zdroj_lab', 'sonda_osc'].includes(s.typ)) throw new Error(`${kde}: panel jde jen k voltmetru, ampérmetru, laboratornímu zdroji nebo sondě osciloskopu.`);
        o.kresba!.panely = (o.kresba!.panely ?? []).filter((p) => p.ref !== u.ref);
        o.kresba!.panely.push({ id: noveId('p'), ref: u.ref, bod: { x: cele(u.x, kde), y: cele(u.y, kde) } });
        zmeny.push(`panel ${u.ref} na (${u.x}, ${u.y})`);
        break;
      }
      case 'smaz_panel':
        o.kresba!.panely = (o.kresba!.panely ?? []).filter((p) => p.ref !== u.ref);
        zmeny.push(`odebrán panel ${u.ref}`);
        break;
      case 'posun_popisek': {
        const n = o.kresba!.navesti.find((x) => x.id === u.id || x.nazev === u.id);
        if (!n) throw new Error(`${kde}: název uzlu ${u.id} neexistuje.`);
        n.posun = { x: cele(u.dx, kde), y: cele(u.dy, kde) };
        if (!n.posun.x && !n.posun.y) delete n.posun;
        zmeny.push(`popisek ${n.nazev} posunut o (${u.dx}, ${u.dy})`);
        break;
      }
      case 'nastav_zobrazeni': {
        const bodNebo = (b: Bod | null | undefined) => (b ? { x: cele(b.x, kde), y: cele(b.y, kde) } : undefined);
        const nastavBod = (x: Record<string, unknown>, k: string, b: Bod | null | undefined) => {
          if (b === undefined) return;
          const v = bodNebo(b);
          if (v && (v.x || v.y)) x[k] = v;
          else delete x[k];
        };
        const s = soucastka(u.id);
        const n = o.kresba!.navesti.find((x) => x.id === u.id || x.nazev === u.id);
        const a = o.kresba!.sipky?.find((x) => x.id === u.id);
        const p = o.kresba!.panely?.find((x) => x.id === u.id || x.ref === u.id);
        if (s) {
          if (u.zobrazeni) {
            const z = u.zobrazeni as Record<string, unknown>;
            for (const k of Object.keys(z)) if (!['nazev', 'hodnota', 'proud', 'napeti'].includes(k) || typeof z[k] !== 'boolean') throw new Error(`${kde}: zobrazení součástky má jen nazev, hodnota, proud, napeti (true/false).`);
            s.zobrazeni = { ...(s.zobrazeni ?? {}), ...(z as Record<string, boolean>) };
          }
          nastavBod(s as unknown as Record<string, unknown>, 'posunPopisku', u.posunPopisku);
          nastavBod(s as unknown as Record<string, unknown>, 'posunUdaje', u.posunUdaje);
          if (u.zamceno !== undefined) u.zamceno ? (s.zamcenePopisky = true) : delete s.zamcenePopisky;
          zmeny.push(`zobrazení ${s.ref}`);
        } else if (n) {
          if (u.zobrazeni) {
            const z = u.zobrazeni as { druh?: string; uzel?: string; zobrazeniAC?: string; rezim?: string };
            if (z.druh && !['jmeno', 'proti_gnd', 'proti_uzlu'].includes(z.druh)) throw new Error(`${kde}: druh je jmeno, proti_gnd nebo proti_uzlu.`);
            n.zobrazeni = { ...(n.zobrazeni ?? { druh: 'proti_gnd' }), ...(z as object) } as typeof n.zobrazeni;
          }
          nastavBod(n as unknown as Record<string, unknown>, 'posun', u.posun);
          if (u.spojnice !== undefined) u.spojnice ? (n.spojnice = u.spojnice) : delete n.spojnice;
          if (u.zamceno !== undefined) u.zamceno ? (n.zamceno = true) : delete n.zamceno;
          zmeny.push(`zobrazení popisku ${n.nazev}`);
        } else if (a) {
          nastavBod(a as unknown as Record<string, unknown>, 'posun', u.posun);
          nastavBod(a as unknown as Record<string, unknown>, 'posunPopisku', u.posunPopisku);
          if (u.zamceno !== undefined) u.zamceno ? (a.zamceno = true) : delete a.zamceno;
          zmeny.push(`zobrazení šipky ${a.id}`);
        } else if (p) {
          if (u.zamceno !== undefined) u.zamceno ? (p.zamceno = true) : delete p.zamceno;
          zmeny.push(`panel ${p.ref}${p.zamceno ? ' zamčen' : ''}`);
        } else throw new Error(`${kde}: prvek ${u.id} neexistuje (součástka, název uzlu, šipka nebo panel).`);
        break;
      }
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
    /** čitelná jména uzlů, jak je vidí uživatel (interní jméno → zobrazené) */
    nazvyUzlu: jmenaUzlu(o.soucastky, o.bloky),
    sipky: o.kresba?.sipky ?? [],
    panely: o.kresba?.panely ?? [],
  };
}
