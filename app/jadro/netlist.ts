/**
 * Generátor SPICE netlistu z obvodu.
 *
 * 1. Bloky → .subckt s parametry (hierarchie se nezplošťuje).
 * 2. Modely podle zvolené úrovně (ideální / reálná / konkrétní díl).
 * 3. Stabilní jména uzlů, aby šly výsledky přiřadit zpět vodičům.
 * 4. Analýzy → řídicí příkazy (.op, .dc, .ac, .tran, .tf, .noise, .sens, .pz).
 */
import type { Analyza, Blok, Hlaseni, InstanceBloku, Obvod, OdkazNaBlok, Soucastka, Uroven } from './model';
import { definice, spiceJmeno, type KontextNetlistu } from './soucastky';
import { hodnotaProSpice, formatujSpice, zkusParsovat } from './jednotky';
import type { Dil } from './katalog';
import { vnitrekSeZemniSiti } from './zemBloku';
import { ID_IDEALNI, blokVarianty, vyberVariantu, vychoziNapajeni } from './varianty';

export class ChybaNetlistu extends Error {
  constructor(
    zprava: string,
    public readonly ref?: string[],
  ) {
    super(zprava);
    this.name = 'ChybaNetlistu';
  }
}

export interface MoznostiNetlistu {
  uroven?: Uroven;
  /** vyhledání bloku v knihovně podle id a verze */
  bloky?: (odkaz: OdkazNaBlok) => Blok | undefined;
  /** vyhledání dílu v katalogu */
  dil?: (id: string) => Dil | undefined;
  /** analýzy (výchozí: analýzy obvodu) */
  analyzy?: Analyza[];
  /** převod cesty k souboru modelu (modely/…) na absolutní cestu */
  cestaModelu?: (soubor: string) => string;
  teplota?: number;
  /** ukládat proudy všech součástek (pro sondy a animaci); výchozí true */
  proudy?: boolean;
}

export interface MapaVysledku {
  /** uzel obvodu → jméno vektoru napětí (malými písmeny, bez v()) */
  uzly: Record<string, string>;
  /** ref součástky → vektor proudu */
  proudy: Record<string, string>;
  /** ref součástky → další pojmenované vektory */
  vektory: Record<string, Record<string, string>>;
  /** ref součástky → jméno prvku v ngspice */
  prvky: Record<string, string>;
  /** rezistory s číselnou hodnotou (proud v AC analýze se dopočítá z napětí, ngspice ho neukládá) */
  odpory?: Record<string, { a: string; b: string; R: number }>;
  /** ref instance bloku → jméno instance a podobvodu */
  bloky: Record<string, { instance: string; subckt: string; uzly: Record<string, string>; proudy: Record<string, string>; varianta?: string }>;
}

export interface Netlist {
  text: string;
  mapa: MapaVysledku;
  hlaseni: Hlaseni[];
}

const ZEM = new Set(['0', 'gnd', 'GND', 'zem', 'ZEM']);

/** Upraví jméno uzlu pro SPICE. Zem → "0". */
export function jmenoUzlu(uzel: string, vSubcktu = false): string {
  const t = uzel.trim();
  if (t === '') throw new ChybaNetlistu('Prázdné jméno uzlu (nepřipojený pin).');
  if (t === '0') return '0';
  if (!vSubcktu && ZEM.has(t)) return '0';
  const s = t.replace(/[^A-Za-z0-9_]/g, '_');
  return s.startsWith('_') ? `u${s}` : s;
}

export function jmenoPodobvodu(odkaz: OdkazNaBlok, varianta = ID_IDEALNI): string {
  const id = odkaz.id.replace(/[^A-Za-z0-9_]/g, '_');
  const v = varianta === ID_IDEALNI ? '' : `_${varianta.replace(/[^A-Za-z0-9_]/g, '_')}`;
  return `blk_${id}_${odkaz.verze === 'koncept' ? 'k' : `v${odkaz.verze}`}${v}`;
}

interface Stav {
  moznosti: MoznostiNetlistu;
  uroven: Uroven;
  podobvody: Map<string, string[]>;
  /** podobvody právě rozpracované (kontrola cyklů) */
  rozpracovane: string[];
  include: Set<string>;
  hlaseni: Hlaseni[];
}

function novyKontext(stav: Stav, vSubcktu: boolean): KontextNetlistu {
  return {
    uroven: stav.uroven,
    modely: new Map(),
    include: stav.include,
    hlaseni: stav.hlaseni,
    dil: (id) => stav.moznosti.dil?.(id),
    vSubcktu,
  };
}

/** Převede součástky a bloky (jedna úroveň hierarchie) na řádky. */
function generujUroven(
  soucastky: Soucastka[],
  bloky: InstanceBloku[],
  stav: Stav,
  ctx: KontextNetlistu,
  mapa: Omit<MapaVysledku, 'bloky'> | undefined,
  mapaBloku: MapaVysledku['bloky'] | undefined,
): string[] {
  const radky: string[] = [];
  const refy = new Set<string>();
  const kontrolaRef = (ref: string) => {
    if (refy.has(ref)) throw new ChybaNetlistu(`Označení ${ref} je v obvodu dvakrát.`, [ref]);
    refy.add(ref);
  };

  for (const s of soucastky) {
    kontrolaRef(s.ref);
    const def = definice(s.typ);
    if (def.typ === 'zem' || def.typ === 'port') continue;
    // piny: kontrola počtu a převod jmen uzlů
    const piny = def.piny.map((p, i) => {
      const u = s.piny[i];
      if (u === undefined || u === '') {
        if (p.volitelny) return '';
        throw new ChybaNetlistu(`Pin „${p.nazev}“ součástky ${s.ref} není připojený.`, [s.ref]);
      }
      return jmenoUzlu(u, ctx.vSubcktu);
    });
    let vystup;
    try {
      vystup = def.generuj.call(def, { ...s, piny }, ctx);
    } catch (e) {
      throw new ChybaNetlistu(`${s.ref}: ${(e as Error).message}`, [s.ref]);
    }
    radky.push(...vystup.radky);
    if (mapa) {
      if (vystup.proud) mapa.proudy[s.ref] = vystup.proud.toLowerCase();
      if (vystup.radky.length) mapa.prvky[s.ref] = vystup.radky[0].split(/\s+/)[0];
      if (s.typ === 'rezistor') {
        const R = zkusParsovat(s.hodnoty.hodnota ?? '10k');
        if (R) (mapa.odpory ??= {})[s.ref] = { a: piny[0].toLowerCase(), b: piny[1].toLowerCase(), R };
      }
      if (vystup.vektory) mapa.vektory[s.ref] = Object.fromEntries(Object.entries(vystup.vektory).map(([k, v]) => [k, v.toLowerCase()]));
      for (const [i, u] of s.piny.entries()) if (u) mapa.uzly[u] = jmenoUzlu(u, ctx.vSubcktu).toLowerCase();
    }
  }

  for (const b of bloky) {
    kontrolaRef(b.ref);
    const zaklad = nactiBlok(b.blok, stav);
    // varianta vnitřku (chyba 53): pevná u instance, jinak podle úrovně modelů
    const varianta = vyberVariantu(zaklad, b, stav.uroven);
    const blok = blokVarianty(zaklad, varianta);
    const subckt = generujPodobvod(blok, b.blok, stav, varianta);
    if (b.piny.length !== blok.porty.length) {
      throw new ChybaNetlistu(`Blok ${b.ref} (${blok.nazev}) má ${blok.porty.length} portů, ale připojeno je ${b.piny.length}.`, [b.ref]);
    }
    const piny = b.piny.map((u, i) => {
      // nezapojený napájecí vývod: globální síť stejného jména (jen v hlavním obvodu)
      if (!u && blok.porty[i].smer === 'napajeni' && !ctx.vSubcktu) return jmenoUzlu(blok.porty[i].id);
      if (!u) throw new ChybaNetlistu(`Port ${blok.porty[i].id} bloku ${b.ref} není připojený.`, [b.ref]);
      return jmenoUzlu(u, ctx.vSubcktu);
    });
    const parametry = blok.parametry
      .filter((p) => !p.vyraz)
      .map((p) => {
        const v = b.parametry[p.id] ?? p.vychozi;
        try {
          return `${p.id}=${hodnotaProSpice(v)}`;
        } catch (e) {
          throw new ChybaNetlistu(`Blok ${b.ref}, parametr ${p.id}: ${(e as Error).message}`, [b.ref]);
        }
      });
    const instance = spiceJmeno('X', b.ref);
    radky.push(`${instance} ${piny.join(' ')} ${subckt}${parametry.length ? ` ${parametry.join(' ')}` : ''}`);
    if (mapa) b.piny.forEach((u, i) => (mapa.uzly[u || blok.porty[i].id] = piny[i].toLowerCase()));
    if (mapaBloku) {
      // vnitřní uzly a proudy bloku (pro rozbalené zobrazení)
      const vnitrniMapa = { uzly: {} as Record<string, string>, proudy: {} as Record<string, string>, vektory: {}, prvky: {} } as MapaVysledku;
      const pomocnyCtx = novyKontext(stav, true);
      const vnitrek = vnitrekSLokalniZemi(blok);
      generujUroven(vnitrek.soucastky, [], { ...stav, hlaseni: [] }, pomocnyCtx, vnitrniMapa, undefined);
      const pre = instance.toLowerCase();
      const porty = new Map(blok.porty.map((p, i) => [p.id, piny[i].toLowerCase()]));
      const uzly: Record<string, string> = {};
      for (const [u, sp] of Object.entries(vnitrniMapa.uzly)) uzly[u] = porty.get(u) ?? (sp === '0' ? '0' : `${pre}.${sp}`);
      if (vnitrek.lokalni && porty.has(vnitrek.lokalni)) uzly['0'] = porty.get(vnitrek.lokalni)!;
      const proudy: Record<string, string> = {};
      for (const [ref, v] of Object.entries(vnitrniMapa.proudy)) proudy[ref] = vektorVPodobvodu(v, pre);
      // spojky zemních portů (V_zem_GND_2 GND_2 GND 0): jejich proud je proud dalších zemních portů
      for (const id of vnitrek.zemniPorty.slice(1)) proudy[`__zem_${id}`] = `i(v.${pre}.v_zem_${jmenoUzlu(id, true).toLowerCase()})`;
      mapaBloku[b.ref] = { instance: pre, subckt, uzly, proudy, varianta: varianta === ID_IDEALNI ? undefined : varianta };
    }
  }
  return radky;
}

/** Přejmenuje vektor proudu prvku na jméno uvnitř instance podobvodu (ngspice: @r.x1.r1[i], i(v.x1.v1)). */
function vektorVPodobvodu(v: string, instance: string): string {
  let m = /^@([a-z])([^[]*)\[(\w+)\]$/.exec(v);
  if (m) return `@${m[1]}.${instance}.${m[1]}${m[2]}[${m[3]}]`;
  m = /^i\(([a-z])(.*)\)$/.exec(v);
  if (m) return `i(${m[1]}.${instance}.${m[1]}${m[2]})`;
  return v;
}

function nactiBlok(odkaz: OdkazNaBlok, stav: Stav): Blok {
  const blok = stav.moznosti.bloky?.(odkaz);
  if (!blok) {
    throw new ChybaNetlistu(`Blok „${odkaz.id}“ ve verzi ${odkaz.verze} není v knihovně.`);
  }
  return blok;
}

/** Vnitřek bloku s lokální zemí a nulové zdroje, které spojí ostatní zemní porty s prvním. */
function vnitrekSLokalniZemi(blok: Blok): ReturnType<typeof vnitrekSeZemniSiti> & { spojky: string[] } {
  const v = vnitrekSeZemniSiti(blok);
  if (!v.lokalni) return { ...v, spojky: [] };
  const l = jmenoUzlu(v.lokalni, true);
  const spojky = v.zemniPorty.slice(1).map((id) => {
    const u = jmenoUzlu(id, true);
    return `V_zem_${u} ${u} ${l} DC 0`;
  });
  return { ...v, spojky };
}

function generujPodobvod(blok: Blok, odkaz: OdkazNaBlok, stav: Stav, varianta = ID_IDEALNI): string {
  const jmeno = jmenoPodobvodu(odkaz, varianta);
  if (stav.podobvody.has(jmeno)) return jmeno;
  if (stav.rozpracovane.includes(jmeno)) {
    throw new ChybaNetlistu(`Cyklická závislost bloků: ${[...stav.rozpracovane, jmeno].join(' → ')}.`);
  }
  stav.rozpracovane.push(jmeno);
  const ctx = novyKontext(stav, true);
  const porty = blok.porty.map((p) => jmenoUzlu(p.id, true));
  // vnitřní uzly portů: součástky odkazují na porty jejich jménem
  const vnitrek = vnitrekSLokalniZemi(blok);
  const telo = [...generujUroven(vnitrek.soucastky, vnitrek.bloky, stav, ctx, undefined, undefined), ...vnitrek.spojky];
  const zakladni = blok.parametry.filter((p) => !p.vyraz).map((p) => `${p.id}=${hodnotaProSpice(p.vychozi)}`);
  const odvozene = blok.parametry.filter((p) => p.vyraz).map((p) => `.param ${p.id}={${p.vyraz}}`);
  const radky = [
    `* blok ${blok.nazev} (${blok.id}, verze ${blok.verze}${varianta === ID_IDEALNI ? '' : `, varianta ${varianta}`})`,
    `.subckt ${jmeno} ${porty.join(' ')}${zakladni.length ? ` params: ${zakladni.join(' ')}` : ''}`,
    ...odvozene,
    ...telo,
    ...ctx.modely.values(),
    `.ends ${jmeno}`,
  ];
  stav.rozpracovane.pop();
  stav.podobvody.set(jmeno, radky);
  return jmeno;
}

function uzelVyrazu(u: string): string {
  return jmenoUzlu(u);
}

/** Výstup ve tvaru "OUT" nebo "OUT,IN" → v(out) / v(out,in). */
function vystupSpice(vystup: string): string {
  const casti = vystup.split(',').map((x) => uzelVyrazu(x.trim()));
  return `v(${casti.join(',')})`;
}

function radekAnalyzy(a: Analyza, mapa: MapaVysledku): string {
  const v = (x: string) => hodnotaProSpice(x);
  const zdroj = (ref: string) => {
    const p = mapa.prvky[ref];
    if (!p) throw new ChybaNetlistu(`Analýza odkazuje na zdroj ${ref}, který v obvodu není.`, [ref]);
    return p;
  };
  switch (a.typ) {
    case 'op':
      return '.op';
    case 'dc':
      return `.dc ${zdroj(a.zdroj)} ${v(a.od)} ${v(a.do)} ${v(a.krok)}`;
    case 'ac':
      return `.ac ${a.rozmitani} ${a.bodu} ${v(a.od)} ${v(a.do)}`;
    case 'tran': {
      let t = `.tran ${v(a.krok)} ${v(a.konec)}`;
      if (a.start || a.maxKrok) t += ` ${v(a.start ?? '0')}`;
      if (a.maxKrok) t += ` ${v(a.maxKrok)}`;
      if (a.uic) t += ' uic';
      return t;
    }
    case 'tf':
      return `.tf ${vystupSpice(a.vystup)} ${zdroj(a.zdroj)}`;
    case 'noise':
      return `.noise ${vystupSpice(a.reference ? `${a.vystup},${a.reference}` : a.vystup)} ${zdroj(a.zdroj)} ${a.rozmitani} ${a.bodu} ${v(a.od)} ${v(a.do)}`;
    case 'four':
      // Fourierova analýza se počítá z přechodového děje (viz vysledky.ts)
      return `.tran ${v(a.krok)} ${v(a.konec)}`;
    case 'sens':
      return `.sens ${vystupSpice(a.vystup)}`;
    case 'pz':
      return `.pz ${a.vstup.map(uzelVyrazu).join(' ')} ${a.vystup.map(uzelVyrazu).join(' ')} ${a.druh === 'cur' ? 'cur' : 'vol'} pz`;
  }
}

/** Sestaví netlist obvodu. */
/**
 * Napájecí sítě bloků (VCC, VEE…), které v obvodu nic nebudí: simulace přidá výchozí zdroj
 * podle nastavení obvodu (chyba 53a) a ohlásí to.
 */
function vychoziNapajeci(obvod: Pick<Obvod, 'soucastky' | 'bloky' | 'simulace'>, stav: Stav, mapa: MapaVysledku): string[] {
  const buzene = new Set<string>();
  for (const s of obvod.soucastky) if (s.typ !== 'port' && s.typ !== 'zem') for (const u of s.piny) if (u) buzene.add(jmenoUzlu(u));
  const site = new Map<string, string>();
  for (const b of obvod.bloky) {
    const blok = stav.moznosti.bloky?.(b.blok);
    if (!blok) continue;
    blok.porty.forEach((p, i) => {
      if (p.smer !== 'napajeni') return;
      const u = jmenoUzlu(b.piny[i] || p.id);
      if (u !== '0' && !buzene.has(u) && !site.has(u)) site.set(u, b.ref);
    });
  }
  const radky: string[] = [];
  for (const [u, ref] of site) {
    const nap = vychoziNapajeni(u, obvod.simulace?.napajeni);
    radky.push(`V_napajeni_${u} ${u} 0 DC ${hodnotaProSpice(nap)}`);
    mapa.uzly[u] = u.toLowerCase();
    stav.hlaseni.push({ uroven: 'info', kod: 'vychozi-napajeni', zprava: `Napájecí síť ${u} (blok ${ref}) nic nebudí, simulace použila výchozí ${nap} V. Napětí změníš v nastavení obvodu (Napájení), nebo síť zapoj ke zdroji.`, ref: [ref] });
  }
  return radky;
}

export function generujNetlist(obvod: Pick<Obvod, 'nazev' | 'soucastky' | 'bloky' | 'analyzy' | 'simulace'>, moznosti: MoznostiNetlistu = {}): Netlist {
  const uroven = moznosti.uroven ?? obvod.simulace?.uroven ?? 'idealni';
  const stav: Stav = { moznosti, uroven, podobvody: new Map(), rozpracovane: [], include: new Set(), hlaseni: [] };
  const ctx = novyKontext(stav, false);
  const mapa: MapaVysledku = { uzly: {}, proudy: {}, vektory: {}, prvky: {}, bloky: {} };
  const telo = generujUroven(obvod.soucastky, obvod.bloky, stav, ctx, mapa, mapa.bloky);
  telo.push(...vychoziNapajeci(obvod, stav, mapa));
  const analyzy = moznosti.analyzy ?? obvod.analyzy;
  const radkyAnalyz = analyzy.map((a) => radekAnalyzy(a, mapa));
  const teplota = moznosti.teplota ?? obvod.simulace?.teplota;
  const include = [...stav.include].map((s) => `.include "${moznosti.cestaModelu ? moznosti.cestaModelu(s) : s}"`);
  const text = [
    `* ${obvod.nazev} – NotImportant Circuit Studio (úroveň modelů: ${uroven})`,
    ...include,
    ...[...stav.podobvody.values()].flat(),
    ...telo,
    ...ctx.modely.values(),
    moznosti.proudy === false ? '' : '.options savecurrents',
    teplota !== undefined ? `.temp ${formatujSpice(teplota)}` : '',
    ...radkyAnalyz,
    '.end',
  ]
    .filter((r) => r !== '')
    .join('\n');
  return { text, mapa, hlaseni: stav.hlaseni };
}
