/**
 * Export: seznam součástek (BOM, CSV), netlist pro KiCad (formát .net, 1. fáze), data grafů (CSV).
 *
 * Hierarchie bloků se pro KiCad zatím zploští: součástky uvnitř bloků dostanou nová označení
 * a pole „Blok“ s cestou (D1/R1). Generování .kicad_sch s hierarchickými listy je 2. fáze.
 */
import type { Blok, InstanceBloku, Obvod, OdkazNaBlok, Soucastka } from './model';
import type { Dil } from './katalog';
import { definice } from './soucastky';
import { hodnotyParametru } from './bloky';
import { formatujHodnotu, zkusParsovat } from './jednotky';

export interface PlochaSoucastka {
  /** označení pro export (unikátní) */
  ref: string;
  /** cesta v hierarchii: D1/R1 */
  cesta: string;
  soucastka: Soucastka;
  /** uzly po zploštění */
  piny: string[];
  /** hodnota po dosazení parametrů bloku */
  hodnota: string;
}

const NEFYZICKE = new Set(['zem', 'port', 'zdroj_napeti', 'zdroj_proudu', 'voltmetr', 'ampermetr', 'sonda_osc', 'generator', 'zdroj_lab', 'zdroj_e', 'zdroj_g']);

/** Zploští obvod (bloky rozbalí) – pro BOM a KiCad. */
export function zplostiObvod(obvod: Pick<Obvod, 'soucastky' | 'bloky'>, nacti: (o: OdkazNaBlok) => Blok | undefined): PlochaSoucastka[] {
  const out: PlochaSoucastka[] = [];
  const projdi = (soucastky: Soucastka[], bloky: InstanceBloku[], prefix: string, mapaUzlu: (u: string) => string, parametry: Record<string, number>) => {
    for (const s of soucastky) {
      if (s.typ === 'zem' || s.typ === 'port') continue;
      const def = definice(s.typ);
      const hlavni = def.hlavni ?? 'hodnota';
      let h = s.hodnoty[hlavni] ?? def.parametry.find((p) => p.id === hlavni)?.vychozi ?? '';
      const m = /^\{(\w+)\}$/.exec(h.trim());
      if (m && m[1] in parametry) {
        const jednotka = def.parametry.find((p) => p.id === hlavni)?.jednotka ?? '';
        h = formatujHodnotu(parametry[m[1]], jednotka, { mezera: false, carka: false }).replace('Ω', '').replace(/µ/g, 'u');
      }
      out.push({ ref: s.ref, cesta: prefix ? `${prefix}/${s.ref}` : s.ref, soucastka: s, piny: s.piny.map(mapaUzlu), hodnota: h });
    }
    for (const b of bloky) {
      const blok = nacti(b.blok);
      if (!blok) throw new Error(`Blok ${b.blok.id} v${b.blok.verze} není v knihovně.`);
      const porty = new Map(blok.porty.map((p, i) => [p.id, mapaUzlu(b.piny[i])]));
      const cesta = prefix ? `${prefix}/${b.ref}` : b.ref;
      const zadane: Record<string, string> = {};
      for (const [k, v] of Object.entries(b.parametry)) {
        const mm = /^\{(\w+)\}$/.exec(v.trim());
        zadane[k] = mm && mm[1] in parametry ? String(parametry[mm[1]]) : v;
      }
      const p = hodnotyParametru(blok, zadane);
      projdi(blok.vnitrek.soucastky, blok.vnitrek.bloky, cesta, (u) => (porty.has(u) ? porty.get(u)! : u === '0' ? '0' : `${cesta}/${u}`), p);
    }
  };
  projdi(obvod.soucastky, obvod.bloky, '', (u) => (['0', 'GND', 'gnd'].includes(u) ? '0' : u), {});
  // unikátní označení: součástky v blocích se přečíslují
  const pouzite = new Set(out.filter((x) => !x.cesta.includes('/')).map((x) => x.ref));
  const dalsi = new Map<string, number>();
  for (const x of out) {
    if (!x.cesta.includes('/')) continue;
    const pred = /^[A-Za-z]+/.exec(x.ref)?.[0] ?? 'X';
    let n = dalsi.get(pred) ?? 100;
    while (pouzite.has(`${pred}${n}`)) n++;
    x.ref = `${pred}${n}`;
    pouzite.add(x.ref);
    dalsi.set(pred, n + 1);
  }
  return out;
}

function csvPole(x: string | number | undefined): string {
  const s = x === undefined ? '' : String(x);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface RadekBOM {
  oznaceni: string[];
  hodnota: string;
  typ: string;
  pouzdro?: string;
  vyrobce?: string;
  mpn?: string;
  tme?: string;
  gme?: string;
  cena?: number;
  mnozstvi: number;
}

export function seznamSoucastek(plochy: PlochaSoucastka[], dil: (id: string) => Dil | undefined): RadekBOM[] {
  const skupiny = new Map<string, RadekBOM>();
  for (const x of plochy) {
    if (NEFYZICKE.has(x.soucastka.typ)) continue;
    const d = x.soucastka.dil ? dil(x.soucastka.dil) : undefined;
    const klic = `${x.soucastka.typ}|${x.hodnota}|${x.soucastka.dil ?? ''}`;
    const r = skupiny.get(klic);
    if (r) {
      r.oznaceni.push(x.ref);
      r.mnozstvi++;
      continue;
    }
    skupiny.set(klic, {
      oznaceni: [x.ref],
      hodnota: x.hodnota,
      typ: definice(x.soucastka.typ).nazev,
      pouzdro: d?.pouzdro,
      vyrobce: d?.vyrobce,
      mpn: d?.mpn,
      tme: d?.nabidky.find((n) => n.obchod === 'TME')?.kod,
      gme: d?.nabidky.find((n) => n.obchod === 'GME')?.kod,
      cena: d?.nabidky.find((n) => n.cena !== undefined)?.cena,
      mnozstvi: 1,
    });
  }
  return [...skupiny.values()].sort((a, b) => a.oznaceni[0].localeCompare(b.oznaceni[0], 'cs', { numeric: true }));
}

export function bomCSV(radky: RadekBOM[]): string {
  const hlavicka = ['Označení', 'Hodnota', 'Typ', 'Pouzdro', 'Výrobce', 'MPN', 'Kód TME', 'Kód GME', 'Cena/ks', 'Množství'];
  const telo = radky.map((r) => [r.oznaceni.join(', '), r.hodnota, r.typ, r.pouzdro, r.vyrobce, r.mpn, r.tme, r.gme, r.cena !== undefined ? String(r.cena).replace('.', ',') : '', r.mnozstvi].map(csvPole).join(';'));
  // BOM na začátku kvůli diakritice v Excelu
  return `﻿${[hlavicka.join(';'), ...telo].join('\r\n')}\r\n`;
}

/** Co chybí pro export do KiCadu (díl s footprintem u každé fyzické součástky). */
export function chybejiciProKiCad(plochy: PlochaSoucastka[], dil: (id: string) => Dil | undefined): string[] {
  const out: string[] = [];
  for (const x of plochy) {
    if (NEFYZICKE.has(x.soucastka.typ)) continue;
    const d = x.soucastka.dil ? dil(x.soucastka.dil) : undefined;
    if (!d) out.push(`${x.cesta}: není přiřazený díl`);
    else if (!d.kicad?.footprint) out.push(`${x.cesta}: díl ${d.nazev} nemá footprint`);
  }
  return out;
}

const SYMBOL_PODLE_TYPU: Record<string, string> = {
  rezistor: 'Device:R',
  kondenzator: 'Device:C',
  civka: 'Device:L',
  potenciometr: 'Device:R_Potentiometer',
  dioda: 'Device:D',
  zenerova_dioda: 'Device:D_Zener',
  led: 'Device:LED',
  bjt_npn: 'Device:Q_NPN_BCE',
  bjt_pnp: 'Device:Q_PNP_BCE',
  mosfet_n: 'Device:Q_NMOS_DGS',
  mosfet_p: 'Device:Q_PMOS_DGS',
  oz: 'Amplifier_Operational:LM358',
  spinac: 'Switch:SW_SPST',
  zdroj_napeti: 'Connector:Conn_01x02_Pin',
  zdroj_proudu: 'Connector:Conn_01x02_Pin',
};

/** Čísla pinů KiCad symbolů v pořadí pinů naší součástky. */
const CISLA_PINU: Record<string, string[]> = {
  dioda: ['2', '1'],
  zenerova_dioda: ['2', '1'],
  led: ['2', '1'],
  bjt_npn: ['2', '1', '3'],
  bjt_pnp: ['2', '1', '3'],
  mosfet_n: ['1', '2', '3'],
  mosfet_p: ['1', '2', '3'],
  oz: ['3', '2', '1', '8', '4'],
};

function sx(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Netlist ve formátu KiCad (.net, verze E) – jde načíst do editoru DPS. */
export function kicadNetlist(nazev: string, plochy: PlochaSoucastka[], dil: (id: string) => Dil | undefined): string {
  const fyzicke = plochy.filter((x) => !NEFYZICKE.has(x.soucastka.typ));
  const comps = fyzicke.map((x) => {
    const d = x.soucastka.dil ? dil(x.soucastka.dil) : undefined;
    const symbol = d?.kicad?.symbol ?? SYMBOL_PODLE_TYPU[x.soucastka.typ] ?? 'Device:R';
    const [lib, part] = symbol.split(':');
    const pole = [
      d?.mpn ? `(field (name "MPN") ${sx(d.mpn)})` : '',
      d?.vyrobce ? `(field (name "Manufacturer") ${sx(d.vyrobce)})` : '',
      ...(d?.nabidky ?? []).filter((n) => n.kod).map((n) => `(field (name ${sx(n.obchod)}) ${sx(n.kod!)})`),
      x.cesta.includes('/') ? `(field (name "Blok") ${sx(x.cesta)})` : '',
    ].filter(Boolean);
    return `    (comp (ref ${sx(x.ref)})\n      (value ${sx(x.hodnota)})\n      (footprint ${sx(d?.kicad?.footprint ?? '')})${pole.length ? `\n      (fields ${pole.join(' ')})` : ''}\n      (libsource (lib ${sx(lib)}) (part ${sx(part ?? lib)}) (description ${sx(definice(x.soucastka.typ).nazev)})))`;
  });
  const site = new Map<string, Array<{ ref: string; pin: string }>>();
  for (const x of fyzicke) {
    const cisla = CISLA_PINU[x.soucastka.typ];
    x.piny.forEach((u, i) => {
      if (!u) return;
      const jm = u === '0' ? 'GND' : `/${u}`;
      if (!site.has(jm)) site.set(jm, []);
      site.get(jm)!.push({ ref: x.ref, pin: cisla?.[i] ?? String(i + 1) });
    });
  }
  let kod = 1;
  const nets = [...site.entries()].map(([jm, uzly]) => `    (net (code ${sx(String(kod++))}) (name ${sx(jm)})\n${uzly.map((u) => `      (node (ref ${sx(u.ref)}) (pin ${sx(u.pin)}))`).join('\n')})`);
  return `(export (version "E")\n  (design\n    (source ${sx(`${nazev}.nics`)})\n    (date ${sx(new Date().toISOString())})\n    (tool "NotImportant Circuit Studio"))\n  (components\n${comps.join('\n')})\n  (nets\n${nets.join('\n')}))\n`;
}

/** Data grafu do CSV (desetinná čárka, středník) pro protokoly. */
export function datovyCSV(sloupce: Array<{ nazev: string; data: number[] }>): string {
  const n = Math.max(...sloupce.map((s) => s.data.length));
  const radky = [sloupce.map((s) => csvPole(s.nazev)).join(';')];
  for (let i = 0; i < n; i++) radky.push(sloupce.map((s) => (s.data[i] === undefined ? '' : String(s.data[i]).replace('.', ','))).join(';'));
  return `﻿${radky.join('\r\n')}\r\n`;
}

export function celkovaCena(radky: RadekBOM[]): number | undefined {
  if (!radky.length || radky.some((r) => r.cena === undefined)) return undefined;
  return radky.reduce((s, r) => s + (r.cena ?? 0) * r.mnozstvi, 0);
}

export { zkusParsovat };
