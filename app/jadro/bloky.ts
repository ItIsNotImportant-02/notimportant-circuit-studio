/**
 * Bloky: výpočet vzorců, úplnost, testy proti simulaci, návrhy od Clauda, verze a rozdíly.
 */
import { create, all } from 'mathjs';
import type { BalikBloku, Blok, Hlaseni, InstanceBloku, Mereni, Obvod, OdkazNaBlok, Port, SmerPortu, Soucastka, TestBloku } from './model';
import { parsujHodnotu, zkusParsovat, formatujSpice } from './jednotky';
import { simulujObvod, type KontextKnihovny, type Simulator } from './simulace';
import { modul, fazeStupne, mezniKmitocet, najdiAnalyzu, napetiUzlu } from './vysledky';
import { kontrolaERC } from './erc';
import { zemniPortyBloku } from './zemBloku';
import { definice } from './soucastky';
import { kontrolaVariant, vychoziNapajeni } from './varianty';

const math = create(all, {});
math.import(
  {
    /** paralelní kombinace: par(R1, R2) = R1·R2/(R1+R2) */
    par: (...x: number[]) => 1 / x.reduce((s, v) => s + 1 / v, 0),
    db: (x: number) => 20 * Math.log10(x),
  },
  { override: true },
);

// ------------------------------------------------------------------ vzorce

/** Číselné hodnoty parametrů bloku (výchozí + zadané, odvozené dopočítané). */
export function hodnotyParametru(blok: Blok, zadane: Record<string, string> = {}): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of blok.parametry) {
    if (p.vyraz) continue;
    const t = zadane[p.id] ?? p.vychozi;
    out[p.id] = parsujHodnotu(t);
  }
  // odvozené parametry mohou záviset na sobě navzájem – vyhodnotit v pořadí, opakovat
  const odvozene = blok.parametry.filter((p) => p.vyraz);
  for (let kolo = 0; kolo < odvozene.length + 1; kolo++) {
    for (const p of odvozene) {
      if (p.id in out) continue;
      try {
        out[p.id] = vyhodnot(p.vyraz!, out);
      } catch {
        /* zatím chybí závislost */
      }
    }
  }
  for (const p of odvozene) if (!(p.id in out)) throw new Error(`Odvozený parametr ${p.id} nelze spočítat (${p.vyraz}).`);
  return out;
}

export function vyhodnot(vyraz: string, promenne: Record<string, number>): number {
  const v = math.evaluate(vyraz, { ...promenne });
  const n = typeof v === 'number' ? v : Number(v?.valueOf?.());
  if (!Number.isFinite(n)) throw new Error(`Výraz „${vyraz}“ nedává konečné číslo.`);
  return n;
}

/**
 * Vnitřek bloku s dosazenými parametry instance (chyba 65): hodnoty „{R1}“ nebo „{R1*2}“
 * nahradí čísly, se kterými simulace běží (např. „10k“). Pro zobrazení rozbaleného bloku v obvodu.
 */
export function dosadParametry<T extends { soucastky: Soucastka[] }>(vnitrek: T, blok: Pick<Blok, 'parametry'>, zadane: Record<string, string> = {}): T {
  let p: Record<string, number>;
  try {
    p = hodnotyParametru(blok as Blok, zadane);
  } catch {
    return vnitrek;
  }
  if (!Object.keys(p).length) return vnitrek;
  const dosad = (h: string) =>
    h.replace(/\{([^{}]+)\}/g, (cele, vyraz: string) => {
      try {
        return formatujSpice(vyhodnot(vyraz, p));
      } catch {
        return cele;
      }
    });
  return { ...vnitrek, soucastky: vnitrek.soucastky.map((x) => (Object.values(x.hodnoty).some((h) => typeof h === 'string' && h.includes('{')) ? { ...x, hodnoty: Object.fromEntries(Object.entries(x.hodnoty).map(([k, h]) => [k, typeof h === 'string' ? dosad(h) : h])) } : x)) };
}

/** Kontrola výrazu: jen známé proměnné a funkce. */
export function zkontrolujVyraz(vyraz: string, promenne: string[]): string | undefined {
  try {
    const uzel = math.parse(vyraz);
    const nezname: string[] = [];
    uzel.traverse((n: { type: string; name?: string }, _cesta: string, rodic: { type?: string; fn?: unknown } | null) => {
      if (n.type === 'SymbolNode' && n.name && !(rodic?.type === 'FunctionNode' && (rodic as { fn?: { name?: string } }).fn?.name === n.name)) {
        if (!promenne.includes(n.name) && !(n.name in math) && !['pi', 'e'].includes(n.name)) nezname.push(n.name);
      }
    });
    if (nezname.length) return `Neznámé proměnné: ${[...new Set(nezname)].join(', ')}.`;
    return undefined;
  } catch (e) {
    return `Výraz nelze přečíst: ${(e as Error).message}`;
  }
}

export function vypoctiVzorce(blok: Blok, zadane: Record<string, string> = {}): Record<string, number | string> {
  const p = hodnotyParametru(blok, zadane);
  const out: Record<string, number | string> = {};
  for (const v of blok.vzorce) {
    try {
      out[v.id] = vyhodnot(v.vyraz, p);
    } catch (e) {
      out[v.id] = (e as Error).message;
    }
  }
  return out;
}

// ------------------------------------------------------------------ úplnost

export const CASTI_BLOKU = ['zapojeni', 'porty', 'parametry', 'vzorce', 'charakteristiky', 'testy', 'poznamky', 'provedeni'] as const;
export type CastBloku = (typeof CASTI_BLOKU)[number];

export const NAZVY_CASTI: Record<CastBloku, string> = {
  zapojeni: 'Zapojení',
  porty: 'Porty',
  parametry: 'Parametry',
  vzorce: 'Vzorce',
  charakteristiky: 'Charakteristiky',
  testy: 'Testy',
  poznamky: 'Poznámky',
  provedeni: 'Provedení',
};

export function uplnost(b: BalikBloku): { casti: Record<CastBloku, boolean>; hotovo: number; celkem: number } {
  const casti: Record<CastBloku, boolean> = {
    zapojeni: b.blok.vnitrek.soucastky.filter((s) => s.typ !== 'port').length + b.blok.vnitrek.bloky.length > 0,
    porty: b.blok.porty.length > 0,
    parametry: b.blok.parametry.length > 0,
    vzorce: b.blok.vzorce.length > 0,
    charakteristiky: b.blok.charakteristiky.length > 0,
    testy: b.testy.length > 0,
    poznamky: b.poznamky.trim().length > 0,
    provedeni: (b.blok.provedeni?.dily.length ?? 0) > 0,
  };
  return { casti, hotovo: Object.values(casti).filter(Boolean).length, celkem: CASTI_BLOKU.length };
}

// ------------------------------------------------------------------ testovací obvody

/** Pomocný obvod pro měření bloku: zdroj na vstupu, blok, volné porty přes 1 GΩ k zemi. */
export function testovaciObvod(
  blok: Blok,
  odkaz: OdkazNaBlok,
  parametry: Record<string, string>,
  buzeni: Record<string, { dc?: string; ac?: string; prubeh?: Record<string, string> }>,
  zem: string,
  zatez?: { port: string; hodnota: string },
): Pick<Obvod, 'nazev' | 'soucastky' | 'bloky' | 'analyzy' | 'simulace'> {
  const soucastky: Soucastka[] = [{ ref: 'GND1', typ: 'zem', hodnoty: {}, piny: ['0'] }];
  const piny = blok.porty.map((p) => (p.id === zem ? '0' : `p_${p.id}`));
  let i = 1;
  for (const [port, b] of Object.entries(buzeni)) {
    if (!blok.porty.some((p) => p.id === port)) throw new Error(`Blok ${blok.id} nemá port ${port}.`);
    soucastky.push({ ref: `VTEST${i === 1 ? '' : i}`, typ: 'zdroj_napeti', hodnoty: { dc: b.dc ?? '0', ac: b.ac ?? '0', ...(b.prubeh ?? {}) }, piny: [`p_${port}`, '0'] });
    i++;
  }
  // volné porty: aby nebyly plovoucí; napájecí vývody dostanou výchozí napětí (VCC 15 V, VEE −15 V)
  for (const p of blok.porty) {
    if (p.id === zem || p.id in buzeni) continue;
    if (p.smer === 'napajeni') {
      soucastky.push({ ref: `VNAP_${p.id}`, typ: 'zdroj_napeti', hodnoty: { dc: vychoziNapajeni(p.id) }, piny: [`p_${p.id}`, '0'] });
      continue;
    }
    if (zatez && zatez.port === p.id) continue;
    soucastky.push({ ref: `RVOLNY_${p.id}`, typ: 'rezistor', hodnoty: { hodnota: '1T' }, piny: [`p_${p.id}`, '0'] });
  }
  if (zatez) soucastky.push({ ref: 'RZATEZ', typ: 'rezistor', hodnoty: { hodnota: zatez.hodnota }, piny: [`p_${zatez.port}`, '0'] });
  const instance: InstanceBloku = { ref: 'XTEST', blok: odkaz, parametry, piny };
  return { nazev: `Test bloku ${blok.nazev}`, soucastky, bloky: [instance], analyzy: [{ typ: 'op' }], simulace: { uroven: 'idealni' } };
}

export interface VysledekTestu {
  test: string;
  vzorec: string;
  sada: Record<string, string>;
  ocekavano?: number;
  zmereno?: number;
  odchylka?: number;
  ok: boolean;
  chyba?: string;
}

/** Změří veličinu bloku simulací podle definice měření. */
export async function zmerBlok(
  blok: Blok,
  odkaz: OdkazNaBlok,
  parametry: Record<string, string>,
  mereni: Mereni,
  sim: Simulator,
  k: KontextKnihovny,
  uroven: 'idealni' | 'realna' | 'dil' = 'idealni',
): Promise<number> {
  const port = (id: string) => (id === (mereni as { zem?: string }).zem ? '0' : `p_${id}`);
  let obvod;
  switch (mereni.typ) {
    case 'prenos_dc':
    case 'r_vystup':
    case 'r_vstup': {
      obvod = testovaciObvod(blok, odkaz, parametry, { [mereni.vstup]: { dc: '1' } }, mereni.zem, mereni.typ === 'prenos_dc' && mereni.zatez ? { port: mereni.vystup, hodnota: mereni.zatez } : undefined);
      obvod.analyzy = mereni.typ === 'prenos_dc' ? [{ typ: 'op' }] : [{ typ: 'tf', vystup: port(mereni.vystup), zdroj: 'VTEST' }];
      break;
    }
    case 'prenos_ac':
    case 'faze_ac':
      obvod = testovaciObvod(blok, odkaz, parametry, { [mereni.vstup]: { dc: '0', ac: '1' } }, mereni.zem);
      obvod.analyzy = [{ typ: 'ac', rozmitani: 'lin', bodu: 1, od: mereni.frekvence, do: mereni.frekvence }];
      break;
    case 'f_3db':
      obvod = testovaciObvod(blok, odkaz, parametry, { [mereni.vstup]: { dc: '0', ac: '1' } }, mereni.zem);
      obvod.analyzy = [{ typ: 'ac', rozmitani: 'dec', bodu: 200, od: mereni.od ?? '0.1', do: mereni.do ?? '1G' }];
      break;
    case 'napeti_op':
      obvod = testovaciObvod(blok, odkaz, parametry, Object.fromEntries(Object.entries(mereni.buzeni).map(([p, v]) => [p, { dc: v }])), mereni.zem);
      obvod.analyzy = [{ typ: 'op' }];
      break;
  }
  const v = await simulujObvod(obvod, sim, k, { uroven });
  if (!v.ok || !v.mapa) throw new Error(v.hlaseni.filter((h) => h.uroven === 'chyba').map((h) => h.zprava).join(' ') || 'Simulace selhala.');
  switch (mereni.typ) {
    case 'prenos_dc': {
      const a = najdiAnalyzu(v, 'op')!;
      return napetiUzlu(a, v.mapa, port(mereni.vystup))!.re[0];
    }
    case 'r_vystup':
    case 'r_vstup': {
      const a = najdiAnalyzu(v, 'tf')!;
      const klic = Object.keys(a.vektory).find((x) => (mereni.typ === 'r_vystup' ? /^output_impedance/.test(x) : /input_impedance$/.test(x)));
      if (!klic) throw new Error('ngspice nevrátil výsledek přenosové funkce.');
      return a.vektory[klic].re[0];
    }
    case 'prenos_ac': {
      const a = najdiAnalyzu(v, 'ac')!;
      const m = modul(napetiUzlu(a, v.mapa, port(mereni.vystup))!)[0];
      return mereni.db ? 20 * Math.log10(m) : m;
    }
    case 'faze_ac': {
      const a = najdiAnalyzu(v, 'ac')!;
      return fazeStupne(napetiUzlu(a, v.mapa, port(mereni.vystup))!)[0];
    }
    case 'f_3db': {
      const a = najdiAnalyzu(v, 'ac')!;
      const f = a.vektory.frequency.re;
      const m = modul(napetiUzlu(a, v.mapa, port(mereni.vystup))!);
      const fm = mezniKmitocet(f, m);
      if (fm === undefined) throw new Error('V rozsahu kmitočtů nebyl nalezen pokles o 3 dB.');
      return fm;
    }
    case 'napeti_op': {
      const a = najdiAnalyzu(v, 'op')!;
      return napetiUzlu(a, v.mapa, port(mereni.uzel))!.re[0];
    }
  }
}

/** Spustí testy bloku: každý vzorec spočítá a porovná se simulací pro všechny sady parametrů. */
export async function testujBlok(balik: BalikBloku, sim: Simulator, k: KontextKnihovny): Promise<VysledekTestu[]> {
  const { blok } = balik;
  const odkaz: OdkazNaBlok = { id: blok.id, verze: blok.verze };
  const kontext: KontextKnihovny = {
    ...k,
    bloky: (o) => (o.id === blok.id && o.verze === blok.verze ? blok : k.bloky?.(o)),
  };
  const out: VysledekTestu[] = [];
  for (const t of balik.testy) {
    const vzorec = blok.vzorce.find((v) => v.id === t.vzorec);
    const sady = t.sady.length ? t.sady : [{}];
    for (const sada of sady) {
      const zaklad: VysledekTestu = { test: t.id, vzorec: t.vzorec, sada, ok: false };
      if (!vzorec) {
        out.push({ ...zaklad, chyba: `Test odkazuje na vzorec „${t.vzorec}“, který blok nemá.` });
        continue;
      }
      try {
        const ocekavano = vyhodnot(vzorec.vyraz, hodnotyParametru(blok, sada));
        const zmereno = await zmerBlok(blok, odkaz, sada, t.mereni, sim, kontext);
        const odchylka = Math.abs(zmereno - ocekavano);
        const tol = t.tolerance ?? 1e-3;
        const ok = odchylka <= Math.max(tol * Math.abs(ocekavano), t.toleranceAbs ?? 1e-12);
        out.push({ ...zaklad, ocekavano, zmereno, odchylka, ok });
      } catch (e) {
        out.push({ ...zaklad, chyba: (e as Error).message });
      }
    }
  }
  return out;
}

/**
 * Rozhraní bloku (porty) odvozené ze zapojení: každá součástka „port“ ve schématu je jeden port,
 * jeho jméno a směr se berou ze součástky. Zapojení je jediný zdroj pravdy, rozhraní se jen dopočítá.
 *
 * - Port, který ve schématu zůstal, si drží pořadí, typ a popis.
 * - Přejmenovaný port (staré jméno ve schématu chybí, objevilo se nové) převezme místo
 *   starého, aby obvody používající blok měly vývody ve stejném pořadí.
 * - Port bez součástky ve schématu zmizí.
 * Blok bez jediné součástky „port“ (starší formát) se nemění.
 */
export function synchronizujPorty(blok: Blok): { porty: Port[]; zmeneno: boolean } {
  const ve = blok.vnitrek.soucastky.filter((s) => s.typ === 'port');
  if (!ve.length) return { porty: blok.porty, zmeneno: false };
  const jmeno = (s: Soucastka) => (s.hodnoty.nazev ?? s.ref).trim().replace(/[^A-Za-z0-9_]/g, '_') || s.ref;
  // směr ze součástky, jen když je výslovně nastavený; jinak zůstane původní (zem pro GND)
  const smerSouc = (s: Soucastka): SmerPortu | undefined => (['vstup', 'vystup', 'obousmerny', 'napajeni', 'zem'].includes(s.hodnoty.smer) ? (s.hodnoty.smer as SmerPortu) : undefined);
  const zeSchematu: Array<{ id: string; smer?: SmerPortu }> = [];
  for (const s of ve) {
    const id = jmeno(s);
    if (!zeSchematu.some((x) => x.id === id)) zeSchematu.push({ id, smer: smerSouc(s) });
  }
  const nova = zeSchematu.filter((x) => !blok.porty.some((p) => p.id === x.id));
  const porty: Port[] = [];
  for (const p of blok.porty) {
    const zustal = zeSchematu.find((x) => x.id === p.id);
    if (zustal) porty.push({ ...p, smer: zustal.smer ?? p.smer });
    else {
      const prejmenovany = nova.shift();
      if (prejmenovany) porty.push({ ...p, id: prejmenovany.id, smer: prejmenovany.smer ?? p.smer });
    }
  }
  for (const x of nova) porty.push({ id: x.id, smer: x.smer ?? (/^(GND|0|ZEM)$/i.test(x.id) ? 'zem' : 'vstup'), typ: 'analog' });
  const zmeneno = JSON.stringify(porty) !== JSON.stringify(blok.porty);
  return { porty, zmeneno };
}

/** ERC uvnitř bloku (porty se považují za připojené zvenku). */
export function kontrolaBloku(blok: Blok, bloky?: (o: OdkazNaBlok) => Blok | undefined): Hlaseni[] {
  const porty = synchronizujPorty(blok).porty;
  const vBloku = { porty: porty.map((p) => p.id), zem: zemniPortyBloku({ porty }), napajeni: porty.filter((p) => p.smer === 'napajeni').map((p) => p.id) };
  const h = kontrolaERC(blok.vnitrek, { bloky, vBloku });
  // každá další varianta: vlastní ERC vnitřku a stejné rozhraní (chyba 53)
  for (const v of blok.varianty ?? []) {
    for (const x of kontrolaERC(v.vnitrek, { bloky, vBloku })) h.push({ ...x, zprava: `Varianta „${v.nazev}“: ${x.zprava}` });
  }
  h.push(...kontrolaVariant({ ...blok, porty }));
  const ids = new Set<string>();
  for (const p of blok.porty) {
    if (ids.has(p.id)) h.push({ uroven: 'chyba', kod: 'duplicitni-port', zprava: `Port ${p.id} je v bloku dvakrát.` });
    ids.add(p.id);
  }
  const jmenaParametru = blok.parametry.map((p) => p.id);
  for (const v of blok.vzorce) {
    const chyba = zkontrolujVyraz(v.vyraz, jmenaParametru);
    if (chyba) h.push({ uroven: 'chyba', kod: 'vzorec', zprava: `Vzorec „${v.nazev}“: ${chyba}` });
  }
  for (const p of blok.parametry) {
    if (!p.vyraz && zkusParsovat(p.vychozi) === undefined) h.push({ uroven: 'chyba', kod: 'parametr', zprava: `Parametr ${p.id}: výchozí hodnota „${p.vychozi}“ není číslo.` });
  }
  return h;
}

// ------------------------------------------------------------------ návrhy (spolupráce s Claudem)

export type Autor = 'Jakub' | 'Claude' | string;

export interface Navrh {
  id: string;
  /** JSON Pointer do balíku bloku: /blok/vzorce/-, /testy/0, /poznamky */
  cesta: string;
  operace: 'pridat' | 'nahradit' | 'odebrat';
  hodnota?: unknown;
  autor: Autor;
  zduvodneni: string;
  overeni?: { stav: 'ok' | 'chyba' | 'neovereno'; detail?: string };
  vytvoreno: string;
  stav: 'cekajici' | 'prijaty' | 'zamitnuty';
  vyrizeno?: string;
}

export interface Pozadavek {
  id: string;
  text: string;
  akce?: 'doplnit' | 'zkontrolovat' | 'navrhnout-dily' | 'jine';
  autor: Autor;
  vytvoreno: string;
  stav: 'otevreny' | 'vyrizeny';
}

export interface SouborNavrhu {
  schema: 'nics-navrhy/1';
  pozadavky: Pozadavek[];
  navrhy: Navrh[];
}

export interface ZaznamHistorie {
  cas: string;
  autor: Autor;
  akce: string;
  cesta?: string;
  popis?: string;
}

function rozdelUkazatel(cesta: string): string[] {
  if (cesta === '') return [];
  if (!cesta.startsWith('/')) throw new Error(`Cesta „${cesta}“ musí začínat lomítkem (JSON Pointer).`);
  return cesta
    .slice(1)
    .split('/')
    .map((x) => x.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/** Provede změnu podle JSON Pointeru. Vrací novou kopii objektu. */
export function aplikujZmenu<T>(cil: T, cesta: string, operace: Navrh['operace'], hodnota?: unknown): T {
  const kopie = structuredClone(cil) as unknown;
  const casti = rozdelUkazatel(cesta);
  if (casti.length === 0) throw new Error('Nelze nahradit celý blok najednou.');
  let rodic = kopie as Record<string, unknown> | unknown[];
  for (const c of casti.slice(0, -1)) {
    const dalsi = Array.isArray(rodic) ? rodic[Number(c)] : (rodic as Record<string, unknown>)[c];
    if (dalsi === undefined || dalsi === null || typeof dalsi !== 'object') throw new Error(`Cesta ${cesta} v bloku neexistuje (${c}).`);
    rodic = dalsi as Record<string, unknown> | unknown[];
  }
  const posledni = casti[casti.length - 1];
  if (Array.isArray(rodic)) {
    if (posledni === '-') {
      if (operace !== 'pridat') throw new Error('Na konec seznamu lze jen přidávat.');
      rodic.push(hodnota);
    } else {
      const i = Number(posledni);
      if (!Number.isInteger(i) || i < 0 || i > rodic.length) throw new Error(`Neplatný index ${posledni} v cestě ${cesta}.`);
      if (operace === 'pridat') rodic.splice(i, 0, hodnota);
      else if (operace === 'nahradit') {
        if (i >= rodic.length) throw new Error(`Položka ${cesta} neexistuje.`);
        rodic[i] = hodnota;
      } else rodic.splice(i, 1);
    }
  } else {
    const o = rodic as Record<string, unknown>;
    if (operace === 'odebrat') delete o[posledni];
    else {
      if (operace === 'nahradit' && !(posledni in o)) throw new Error(`Položka ${cesta} neexistuje.`);
      o[posledni] = hodnota;
    }
  }
  return kopie as T;
}

export function prijmiNavrh(balik: BalikBloku, navrh: Navrh, upravenaHodnota?: unknown): BalikBloku {
  if (navrh.stav !== 'cekajici') throw new Error('Návrh už byl vyřízen.');
  if (balik.blok.verze !== 'koncept') throw new Error('Návrhy lze přijímat jen do konceptu, vydaná verze se nemění.');
  return aplikujZmenu(balik, navrh.cesta, navrh.operace, upravenaHodnota ?? navrh.hodnota);
}

// ------------------------------------------------------------------ verze

export function vydejVerzi(koncept: BalikBloku, cislo: number, zmeny: string, vysledkyTestu: VysledekTestu[]): BalikBloku {
  if (koncept.blok.verze !== 'koncept') throw new Error('Vydat lze jen koncept.');
  if (vysledkyTestu.length === 0 && koncept.testy.length > 0) throw new Error('Před vydáním je potřeba spustit testy.');
  const neproslo = vysledkyTestu.filter((t) => !t.ok);
  if (neproslo.length) throw new Error(`Verzi nelze vydat: ${neproslo.length} test(ů) neprošlo.`);
  if (!zmeny.trim()) throw new Error('Napiš, co se změnilo proti minulé verzi.');
  const k = structuredClone(koncept);
  k.blok.verze = cislo;
  k.blok.zmeny = zmeny.trim();
  k.blok.vydano = new Date().toISOString();
  return k;
}

export interface Rozdil {
  oblast: 'porty' | 'parametry' | 'vzorce' | 'zapojeni' | 'charakteristiky' | 'ostatni';
  popis: string;
}

/** Rozdíly mezi dvěma verzemi bloku (pro nabídku aktualizace v obvodu). */
export function rozdilBloku(a: Blok, b: Blok): Rozdil[] {
  const out: Rozdil[] = [];
  const porovnej = <T extends { id: string }>(oblast: Rozdil['oblast'], xa: T[], xb: T[], nazev: (x: T) => string) => {
    const ma = new Map(xa.map((x) => [x.id, x]));
    const mb = new Map(xb.map((x) => [x.id, x]));
    for (const [id, x] of mb) {
      if (!ma.has(id)) out.push({ oblast, popis: `přidáno: ${nazev(x)}` });
      else if (JSON.stringify(ma.get(id)) !== JSON.stringify(x)) out.push({ oblast, popis: `změněno: ${nazev(x)}` });
    }
    for (const [id, x] of ma) if (!mb.has(id)) out.push({ oblast, popis: `odebráno: ${nazev(x)}` });
  };
  porovnej('porty', a.porty, b.porty, (p) => p.id);
  porovnej('parametry', a.parametry, b.parametry, (p) => `${p.id} (${p.vychozi} ${p.jednotka})`);
  porovnej('vzorce', a.vzorce, b.vzorce, (v) => v.nazev);
  porovnej('charakteristiky', a.charakteristiky, b.charakteristiky, (c) => c.nazev);
  porovnej(
    'zapojeni',
    a.vnitrek.soucastky.map((s) => ({ ...s, id: s.ref, umisteni: undefined })),
    b.vnitrek.soucastky.map((s) => ({ ...s, id: s.ref, umisteni: undefined })),
    (s) => `${s.ref} (${s.typ})`,
  );
  porovnej(
    'zapojeni',
    a.vnitrek.bloky.map((s) => ({ ...s, id: s.ref, umisteni: undefined })),
    b.vnitrek.bloky.map((s) => ({ ...s, id: s.ref, umisteni: undefined })),
    (s) => `${s.ref} (blok ${s.blok.id} v${s.blok.verze})`,
  );
  return out;
}

/** Bloky použité v obvodu nebo bloku (rekurzivně), pro zavislosti.json a kontrolu cyklů. */
export function zavislostiBloku(
  vstup: { bloky: InstanceBloku[] },
  nacti: (o: OdkazNaBlok) => Blok | undefined,
  zasobnik: string[] = [],
): Map<string, OdkazNaBlok['verze']> {
  const out = new Map<string, OdkazNaBlok['verze']>();
  for (const b of vstup.bloky) {
    const klic = `${b.blok.id}@${b.blok.verze}`;
    if (zasobnik.includes(klic)) throw new Error(`Cyklická závislost bloků: ${[...zasobnik, klic].join(' → ')}.`);
    const predtim = out.get(b.blok.id);
    if (predtim !== undefined && predtim !== b.blok.verze) {
      throw new Error(`Blok ${b.blok.id} je použitý ve dvou verzích (${predtim} a ${b.blok.verze}). Sjednoť verze.`);
    }
    out.set(b.blok.id, b.blok.verze);
    const def = nacti(b.blok);
    if (def) for (const [id, v] of zavislostiBloku(def.vnitrek, nacti, [...zasobnik, klic])) out.set(id, v);
  }
  return out;
}

/** Prázdný koncept nového bloku. */
export function novyBalik(id: string, nazev: string, autor: Autor = 'Jakub'): BalikBloku {
  return {
    blok: {
      schema: 'nics-blok/1',
      id,
      nazev,
      autor,
      verze: 'koncept',
      porty: [],
      parametry: [],
      vnitrek: { soucastky: [], bloky: [] },
      vzorce: [],
      charakteristiky: [],
      provedeni: { dily: [] },
    },
    testy: [],
    poznamky: '',
  };
}

export function platneIdBloku(id: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id);
}

/** Z názvu udělá id: "Dělič napětí" → "delic-napeti". */
export function idZNazvu(nazev: string): string {
  return nazev
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Nový blok z výběru součástek obvodu: uzly, které vedou ven z výběru, se stanou porty.
 * Vrací koncept bloku a upravený obvod, kde je výběr nahrazený instancí bloku.
 */
export function blokZVyberu(obvod: Obvod, refy: string[], id: string, nazev: string): { balik: BalikBloku; obvod: Obvod } {
  if (!platneIdBloku(id)) throw new Error('Id bloku smí obsahovat jen malá písmena bez diakritiky, číslice a pomlčky.');
  const vybrane = obvod.soucastky.filter((s) => refy.includes(s.ref) && s.typ !== 'zem');
  const vybraneBloky = obvod.bloky.filter((b) => refy.includes(b.ref));
  if (vybrane.length + vybraneBloky.length === 0) throw new Error('Výběr je prázdný.');
  const zbytek = obvod.soucastky.filter((s) => !vybrane.includes(s));
  const zbytekBloky = obvod.bloky.filter((b) => !vybraneBloky.includes(b));
  const jeZem = (u: string) => ['0', 'GND', 'gnd'].includes(u);
  const uvnitr = new Set([...vybrane.flatMap((s) => s.piny), ...vybraneBloky.flatMap((b) => b.piny)].filter(Boolean));
  const venku = new Set([...zbytek.flatMap((s) => (s.typ === 'zem' ? [] : s.piny)), ...zbytekBloky.flatMap((b) => b.piny)].filter(Boolean));
  const porty: string[] = [];
  let maZem = false;
  for (const u of uvnitr) {
    if (jeZem(u)) {
      maZem = true;
      continue;
    }
    if (venku.has(u)) porty.push(u);
  }
  const jmenoPortu = (u: string) => u.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
  const mapaPortu = new Map(porty.map((u) => [u, jmenoPortu(u)]));
  const prejmenuj = (u: string) => (jeZem(u) ? 'GND' : (mapaPortu.get(u) ?? u));
  const balik = novyBalik(id, nazev);
  balik.blok.porty = [...porty.map((u) => ({ id: jmenoPortu(u), smer: 'obousmerny' as const, typ: 'analog' as const }))];
  if (maZem) balik.blok.porty.push({ id: 'GND', smer: 'zem', typ: 'analog' });
  balik.blok.vnitrek = {
    soucastky: vybrane.map((s) => ({ ...structuredClone(s), piny: s.piny.map(prejmenuj) })),
    bloky: vybraneBloky.map((b) => ({ ...structuredClone(b), piny: b.piny.map(prejmenuj) })),
  };
  const ref = (() => {
    for (let i = 1; ; i++) {
      const r = `B${i}`;
      if (![...obvod.soucastky, ...obvod.bloky].some((x) => x.ref === r)) return r;
    }
  })();
  const stred = vybrane.filter((s) => s.umisteni).map((s) => s.umisteni!);
  const instance: InstanceBloku = {
    ref,
    blok: { id, verze: 'koncept' },
    parametry: {},
    piny: [...porty, ...(maZem ? ['0'] : [])],
    umisteni: stred.length ? { x: Math.round(stred.reduce((s, u) => s + u.x, 0) / stred.length), y: Math.round(stred.reduce((s, u) => s + u.y, 0) / stred.length) } : undefined,
  };
  const novy = structuredClone(obvod);
  novy.soucastky = zbytek;
  novy.bloky = [...zbytekBloky, instance];
  return { balik, obvod: novy };
}

export type { TestBloku };

/** Vlastnosti součástky, které jde nahradit parametrem bloku (číselné, ne volby). */
export function vlastnostiKParametrizaci(s: Soucastka): Array<{ id: string; nazev: string; jednotka: string; hodnota: string; hlavni: boolean }> {
  let d;
  try {
    d = definice(s.typ);
  } catch {
    return [];
  }
  return d.parametry
    .filter((p) => !p.text && !p.volby)
    .map((p) => ({ id: p.id, nazev: p.nazev, jednotka: p.jednotka, hodnota: s.hodnoty[p.id] ?? p.vychozi, hlavni: p.id === d.hlavni }))
    .sort((a, b) => Number(b.hlavni) - Number(a.hlavni));
}

/**
 * Parametrizuje hodnotu součástky uvnitř bloku jedním krokem (chyba 47): vznikne parametr
 * (id podle označení, výchozí = současná hodnota) a hodnota součástky se přepíše na {id}.
 * Mění předané pole součástek a parametrů na místě; vrací id parametru.
 */
export function parametrizujHodnotu(soucastky: Soucastka[], parametry: Blok['parametry'], ref: string, vlastnost?: string, id?: string): string {
  const s = soucastky.find((x) => x.ref === ref);
  if (!s) throw new Error(`Součástka ${ref} v zapojení bloku není.`);
  const moznosti = vlastnostiKParametrizaci(s);
  const vl = moznosti.find((m) => m.id === (vlastnost ?? moznosti[0]?.id));
  if (!vl) throw new Error(`Součástka ${ref} nemá hodnotu „${vlastnost}“, kterou jde parametrizovat (má: ${moznosti.map((m) => m.id).join(', ') || 'žádnou'}).`);
  const uz = /^\{\s*([A-Za-z_]\w*)\s*\}$/.exec(vl.hodnota.trim());
  if (uz) throw new Error(`Hodnota ${ref} ${vl.nazev} už je parametr {${uz[1]}}.`);
  const zaklad = (id?.trim() || (vl.hlavni ? ref : `${ref}_${vl.id}`)).replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1');
  let nove = zaklad;
  for (let i = 2; parametry.some((p) => p.id === nove); i++) nove = `${zaklad}_${i}`;
  let popisSouc = s.typ;
  try {
    popisSouc = definice(s.typ).nazev;
  } catch {
    /* neznámý typ */
  }
  parametry.push({ id: nove, jednotka: vl.jednotka, vychozi: vl.hodnota, popis: `${popisSouc} ${ref}: ${vl.nazev.toLowerCase()}` });
  s.hodnoty[vl.id] = `{${nove}}`;
  return nove;
}
