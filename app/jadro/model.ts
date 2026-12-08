/**
 * Datový model obvodu, bloku a analýz.
 *
 * Zapojení se v jádru popisuje přímo jmény uzlů (pole `piny` u součástky), stejně jako
 * v souboru bloku. Editor schématu k tomu ukládá rozmístění a vodiče a jména uzlů
 * z nich odvozuje (viz geometrie.ts), takže jádro i testy fungují bez geometrie.
 */

export type Uroven = 'idealni' | 'realna' | 'dil';

export const UROVNE: Uroven[] = ['idealni', 'realna', 'dil'];

export const NAZVY_UROVNI: Record<Uroven, string> = {
  idealni: 'Ideální',
  realna: 'Reálná',
  dil: 'Konkrétní díl',
};

/** Bod na plátně (v jednotkách mřížky = 10 px). */
export interface Bod {
  x: number;
  y: number;
}

export type Otoceni = 0 | 90 | 180 | 270;

export interface Umisteni {
  x: number;
  y: number;
  rot?: Otoceni;
  zrcadlo?: boolean;
}

/** Součástka v obvodu nebo ve vnitřku bloku. */
export interface Soucastka {
  /** jedinečné označení v rámci obvodu/bloku: R1, C2, V1, U1… */
  ref: string;
  /** typ ze seznamu součástek (soucastky.ts): rezistor, kondenzator… */
  typ: string;
  /** hodnoty parametrů součástky, např. { hodnota: "10k" } nebo { dc: "5", ac: "1" } */
  hodnoty: Record<string, string>;
  /** jména uzlů v pořadí pinů typu. "0" nebo "GND" = zem obvodu. */
  piny: string[];
  /** přepsání globální úrovně modelu jen pro tuto součástku */
  uroven?: Uroven;
  /** přiřazený díl z katalogu (id dílu) */
  dil?: string;
  /** rozmístění v editoru */
  umisteni?: Umisteni;
  /** volný popisek */
  popis?: string;
  /** co se u součástky ve schématu ukazuje (chybějící = podle předvoleb) */
  zobrazeni?: ZobrazeniSoucastky;
  /** posun popisku (označení, hodnota, proud…) od výchozího místa, v dílcích */
  posunPopisku?: Bod;
  /** posun údaje voltmetru / ampérmetru od výchozího místa vedle značky */
  posunUdaje?: Bod;
  /** popisek a údaj jsou zamčené (nejdou omylem odtáhnout), se součástkou se dál posouvají */
  zamcenePopisky?: boolean;
}

/** Co ukazovat u součástky ve schématu. */
export interface ZobrazeniSoucastky {
  nazev?: boolean;
  hodnota?: boolean;
  proud?: boolean;
  napeti?: boolean;
}

export const VYCHOZI_ZOBRAZENI_SOUCASTKY: Required<ZobrazeniSoucastky> = { nazev: true, hodnota: true, proud: true, napeti: false };

/** Použití bloku v obvodu (nebo v jiném bloku). */
export interface InstanceBloku {
  ref: string;
  blok: OdkazNaBlok;
  /** hodnoty parametrů bloku; chybějící se berou z výchozích hodnot */
  parametry: Record<string, string>;
  /** uzly připojené k portům, ve stejném pořadí jako porty bloku */
  piny: string[];
  umisteni?: Umisteni;
  /** v editoru rozbalený na místě */
  rozbaleno?: boolean;
  /** varianta vnitřku bloku (id), nebo nic = podle globálního přepínače modelů */
  varianta?: string;
}

export interface OdkazNaBlok {
  id: string;
  /** číslo vydané verze, nebo "koncept" (jen pro zkoušení v rozpracovaném bloku) */
  verze: number | 'koncept';
}

/** Vodič v editoru: lomená čára mezi body mřížky. */
export interface Vodic {
  id: string;
  body: Bod[];
}

/** Návěští uzlu v editoru: pojmenuje uzel, do kterého je zapojené. */
export interface Navesti {
  id: string;
  nazev: string;
  bod: Bod;
  /** posun popisku od bodu připojení (v dílcích); bez posunu leží popisek hned vedle bodu */
  posun?: Bod;
  /** co popisek ukazuje: jen jméno, napětí proti GND, nebo napětí proti jinému uzlu */
  zobrazeni?: ZobrazeniNavesti;
  /** spojnice od bodu k odtaženému popisku (chybí = podle předvoleb) */
  spojnice?: 'vzdy' | 'vyber' | 'nikdy';
  zamceno?: boolean;
}

export interface ZobrazeniNavesti {
  druh: 'jmeno' | 'proti_gnd' | 'proti_uzlu';
  /** druhý uzel pro „proti_uzlu“ (jméno uzlu nebo návěští) */
  uzel?: string;
  zobrazeniAC?: 'auto' | ZobrazeniAC;
  rezim?: 'auto' | 'okamzita' | 'fazor';
}

/** Jak ukázat střídavou veličinu: amplituda a fáze, reálná a imaginární část, efektivní hodnota. */
export type ZobrazeniAC = 'amp_faze' | 're_im' | 'ef';

/**
 * Šipka napětí nebo proudu ve schématu (informativní, nic neměří ani nezatěžuje).
 * Napětí: od bodu a k bodu b, hodnota U = V(a) − V(b). Proud: na vodiči nebo součástce, směr a → b.
 */
export interface Sipka {
  id: string;
  druh: 'napeti' | 'proud';
  a: Bod;
  b: Bod;
  /** vlastní označení (jinak se odvodí ze jmen uzlů: U_A, U_AB, I_R1) */
  popis?: string;
  zobrazeni?: 'auto' | ZobrazeniAC;
  /** okamžitá hodnota z přechodového děje, nebo ustálený fázor z AC analýzy */
  rezim?: 'auto' | 'okamzita' | 'fazor';
  /** posun čáry šipky od výchozího místa (v dílcích); body a, b zůstávají na uzlech */
  posun?: Bod;
  /** posun popisku (U_AB = …) od výchozího místa */
  posunPopisku?: Bod;
  zamceno?: boolean;
  /** šipka uvnitř bloku mezi porty: ukázat ji i na značce bloku mezi vývody (bod 56) */
  naZnacce?: boolean;
}

/** Panel měřicího přístroje vložený do schématu (živý displej svázaný se součástkou). */
export interface PanelVeSchematu {
  id: string;
  /** ref voltmetru, ampérmetru nebo laboratorního zdroje */
  ref: string;
  /** levý horní roh panelu */
  bod: Bod;
  zamceno?: boolean;
}

export interface Schema {
  vodice: Vodic[];
  navesti: Navesti[];
  /** textové poznámky na plátně */
  texty?: Array<{ id: string; text: string; bod: Bod }>;
  sipky?: Sipka[];
  panely?: PanelVeSchematu[];
}

// ---------------------------------------------------------------- analýzy

export type Analyza =
  | { typ: 'op' }
  | { typ: 'dc'; zdroj: string; od: string; do: string; krok: string; parametr?: string }
  | { typ: 'ac'; rozmitani: 'dec' | 'oct' | 'lin'; bodu: number; od: string; do: string }
  | { typ: 'tran'; krok: string; konec: string; start?: string; maxKrok?: string; uic?: boolean }
  | { typ: 'tf'; vystup: string; zdroj: string }
  | { typ: 'noise'; vystup: string; reference?: string; zdroj: string; rozmitani: 'dec' | 'oct' | 'lin'; bodu: number; od: string; do: string }
  | { typ: 'four'; frekvence: string; vystupy: string[]; konec: string; krok: string }
  | { typ: 'sens'; vystup: string }
  | { typ: 'pz'; vstup: [string, string]; vystup: [string, string]; druh?: 'vol' | 'cur' };

export type TypAnalyzy = Analyza['typ'];

export const NAZVY_ANALYZ: Record<TypAnalyzy, string> = {
  op: 'Pracovní bod',
  dc: 'DC sweep',
  ac: 'AC (frekvenční)',
  tran: 'Přechodový děj',
  tf: 'Přenosová funkce',
  noise: 'Šum',
  four: 'Fourier / THD',
  sens: 'Citlivost',
  pz: 'Póly a nuly',
};

/** Parametrický sweep: stejná analýza pro více hodnot jedné veličiny. */
export interface Rozmitani {
  /** ref součástky nebo instance bloku */
  ref: string;
  /** který parametr: "hodnota" u R/C/L, jméno parametru u bloku */
  parametr: string;
  hodnoty: string[];
}

export interface NastaveniSimulace {
  uroven: Uroven;
  /** napětí globálních napájecích sítí (VCC = 15, VEE = -15…) pro nezapojené napájecí vývody bloků */
  napajeni?: Record<string, string>;
  teplota?: number;
  rozmitani?: Rozmitani;
  monteCarlo?: { behu: number; seed?: number };
}

// ---------------------------------------------------------------- obvod

export interface Pristroj {
  id: string;
  typ: 'multimetr' | 'osciloskop' | 'generator' | 'zdroj_lab' | 'bode' | 'wattmetr' | 'logicky_analyzator';
  /** ref součástky na plátně, která přístroj zastupuje (u přístrojů zapojených do obvodu) */
  ref?: string;
  nastaveni: Record<string, unknown>;
}

export interface Obvod {
  schema: 'nics-obvod/1';
  id: string;
  nazev: string;
  popis?: string;
  predmet?: string;
  soucastky: Soucastka[];
  bloky: InstanceBloku[];
  /** geometrie pro editor (vodiče, návěští). Uzly se odvozují z ní. */
  kresba?: Schema;
  analyzy: Analyza[];
  simulace: NastaveniSimulace;
  pristroje?: Pristroj[];
  /**
   * nastavení grafů: `panely` jsou uživatelské grafy (bod 68), `dc` starší volba os DC rozmítání (bod 67).
   * Veličiny: osa (čas/kmitočet/rozmítané napětí), s:<šipka>, u:<uzel>, i:<ref>.
   */
  grafy?: { dc?: NastaveniOsGrafu; panely?: PanelGrafu[] };
  upraveno?: string;
}

export interface KrivkaGrafu {
  /** veličina (s:<šipka>, u:<uzel>, i:<ref>) */
  id: string;
  /** barva čáry (#rrggbb), jinak podle pořadí */
  barva?: string;
  /** jas / sytost čáry 0.1–1 */
  jas?: number;
  tloustka?: number;
  skryta?: boolean;
  /** body v místech výpočtu */
  body?: boolean;
  /** čárkovaná */
  carkovana?: boolean;
}

export interface PanelGrafu {
  id: string;
  nazev?: string;
  /** analýza, ze které graf kreslí; bez ní první dostupná (přechodový děj, DC, AC) */
  analyza?: 'tran' | 'dc' | 'ac';
  /** veličina na ose X; bez ní osa analýzy (čas, kmitočet, rozmítané napětí) */
  x?: string;
  logX?: boolean;
  logY?: boolean;
  /** vlastní popisky os (jinak z veličin) */
  popisX?: string;
  popisY?: string;
  /** pevný rozsah os (prázdné = automaticky) */
  rozsahX?: { min?: number; max?: number };
  rozsahY?: { min?: number; max?: number };
  /** skrýt mřížku */
  bezMrizky?: boolean;
  vyska?: number;
  rady: KrivkaGrafu[];
}

export interface NastaveniOsGrafu {
  x: string;
  y: string[];
  logY?: boolean;
}

export function novyObvod(id: string, nazev: string): Obvod {
  return {
    schema: 'nics-obvod/1',
    id,
    nazev,
    soucastky: [],
    bloky: [],
    kresba: { vodice: [], navesti: [] },
    analyzy: [{ typ: 'op' }],
    simulace: { uroven: 'idealni' },
    pristroje: [],
  };
}

// ---------------------------------------------------------------- blok

export type SmerPortu = 'vstup' | 'vystup' | 'obousmerny' | 'napajeni' | 'zem';
export type TypPortu = 'analog' | 'digital';

export interface Port {
  id: string;
  smer: SmerPortu;
  typ: TypPortu;
  popis?: string;
}

export interface ParametrBloku {
  id: string;
  jednotka: string;
  vychozi: string;
  rozsah?: [string, string];
  popis?: string;
  /** odvozený parametr: výraz z jiných parametrů (pak se nezadává) */
  vyraz?: string;
}

export interface Vzorec {
  id: string;
  nazev: string;
  latex: string;
  /** výpočetní výraz v syntaxi math.js nad parametry bloku */
  vyraz: string;
  jednotka?: string;
  popis?: string;
}

export interface Charakteristika {
  id: string;
  nazev: string;
  /**
   * dc_zatez: zatěžovací charakteristika (rozmítá se odpor zátěže na portu)
   * dc_prevod: převodní charakteristika (rozmítá se vstupní napětí)
   * ac: frekvenční charakteristika
   * tran: odezva na průběh na vstupu
   */
  druh: 'dc_zatez' | 'dc_prevod' | 'ac' | 'tran';
  vstup?: string;
  vystup: string;
  zem?: string;
  /** rozsah veličiny na ose x */
  od: string;
  do: string;
  bodu?: number;
  log?: boolean;
  /** budicí signál na vstupu (u dc_zatez napětí, u tran tvar průběhu) */
  buzeni?: string;
  osaY?: string;
}

/** Způsob měření veličiny při ověření vzorce simulací. */
export type Mereni =
  | { typ: 'prenos_dc'; vstup: string; vystup: string; zem: string; zatez?: string }
  | { typ: 'r_vystup'; vstup: string; vystup: string; zem: string }
  | { typ: 'r_vstup'; vstup: string; vystup: string; zem: string }
  | { typ: 'prenos_ac'; vstup: string; vystup: string; zem: string; frekvence: string; db?: boolean }
  | { typ: 'faze_ac'; vstup: string; vystup: string; zem: string; frekvence: string }
  | { typ: 'f_3db'; vstup: string; vystup: string; zem: string; od?: string; do?: string }
  | { typ: 'napeti_op'; buzeni: Record<string, string>; zem: string; uzel: string };

export interface TestBloku {
  id: string;
  /** který vzorec test ověřuje */
  vzorec: string;
  mereni: Mereni;
  /** sady parametrů; prázdná sada = výchozí hodnoty */
  sady: Array<Record<string, string>>;
  /** relativní tolerance (výchozí 1e-3) */
  tolerance?: number;
  /** absolutní tolerance (pro hodnoty blízké nule) */
  toleranceAbs?: number;
}

export interface DoporucenyDil {
  ref: string;
  dil?: string;
  poznamka?: string;
}

export interface VnitrekBloku {
  soucastky: Soucastka[];
  bloky: InstanceBloku[];
  kresba?: Schema;
}

export interface Blok {
  schema: 'nics-blok/1';
  id: string;
  nazev: string;
  popis?: string;
  predmet?: string;
  kapitola?: string;
  autor?: string;
  /** "koncept" v rozpracované podobě, číslo ve vydané verzi */
  verze: number | 'koncept';
  /** u vydané verze: co se změnilo proti předchozí */
  zmeny?: string;
  vydano?: string;
  porty: Port[];
  parametry: ParametrBloku[];
  vnitrek: VnitrekBloku;
  vzorce: Vzorec[];
  charakteristiky: Charakteristika[];
  provedeni?: { dily: DoporucenyDil[]; poznamka?: string };
  /**
   * další varianty vnitřku (chyba 53): stejné rozhraní (porty, značka), jiné zapojení.
   * Základní `vnitrek` je vždy varianta „idealni“.
   */
  varianty?: VariantaBloku[];
  /** živé veličiny z výsledků simulace (výstupní napětí, účinnost…), bod 56 */
  veliciny?: VelicinaBloku[];
  /** rozmístění portů na symbolu bloku (strana) */
  symbol?: {
    sirka?: number;
    vyska?: number;
    porty?: Record<string, 'vlevo' | 'vpravo' | 'nahore' | 'dole'>;
    /** přesné polohy vývodů vůči středu značky (blok z ohraničení: místo, kde vodič protnul rámeček) */
    polohy?: Record<string, Bod>;
    /** blok vznikl z ohraničení: vnitřek je kreslený ve stejných souřadnicích jako značka (střed = 0,0) */
    ramecek?: boolean;
    /** vlastní kresba na značce (souřadnice v dílcích mřížky vůči středu značky) */
    kresba?: PrvekSymbolu[];
    /** co krabička značky ukazuje */
    zobrazit?: ZobrazeniSymbolu;
  };
}

/**
 * Živá veličina bloku (bod 56): výraz nad V(port), V(a, b), I(port), P(port), parametry,
 * vzorci a dřívějšími veličinami. Počítá se z výsledků simulace pro každou instanci.
 */
export interface VelicinaBloku {
  id: string;
  nazev?: string;
  jednotka?: string;
  vyraz: string;
  popis?: string;
  /** pevný počet desetinných míst (jinak SI předpona) */
  desetin?: number;
  /** obarvení hodnoty: oranžově / červeně, když je pod nebo nad mezí */
  prahy?: PrahVeliciny[];
}

export interface PrahVeliciny {
  kdyz: 'pod' | 'nad';
  mez: number;
  barva: 'ok' | 'warn' | 'err';
}

/** Varianta vnitřku bloku (reálná, s konkrétními díly…). */
export interface VariantaBloku {
  id: string;
  nazev: string;
  druh: 'idealni' | 'realna' | 'dil';
  vnitrek: VnitrekBloku;
  /** parametry jen této varianty (ESR, typ dílu…) */
  parametry?: ParametrBloku[];
  popis?: string;
}

/** Prvek vlastní kresby na značce bloku (chyba 52). */
export type PrvekSymbolu =
  | { id: string; druh: 'cara'; a: Bod; b: Bod }
  | { id: string; druh: 'obdelnik'; a: Bod; b: Bod }
  | { id: string; druh: 'kruh'; stred: Bod; r: number }
  | { id: string; druh: 'text'; bod: Bod; text: string; velikost?: number }
  /** vzorec: LaTeX, nebo odkaz na vzorec bloku (id ze seznamu Vzorce) */
  | { id: string; druh: 'vzorec'; bod: Bod; latex?: string; vzorec?: string; velikost?: number }
  /** malá značka součástky (typ z knihovny, např. rezistor, oz) */
  | { id: string; druh: 'ikona'; bod: Bod; typ: string }
  /** živá hodnota veličiny bloku (id ze seznamu Veličiny), s popiskem */
  | { id: string; druh: 'velicina'; bod: Bod; velicina: string; popisek?: boolean; velikost?: number }
  /** šipka napětí mezi dvěma vývody značky (porty) s živou hodnotou */
  | { id: string; druh: 'sipka'; a: string; b: string; popis?: string };

export interface ZobrazeniSymbolu {
  /** označení instance (B1) */
  oznaceni?: boolean;
  /** název bloku v hlavičce */
  nazev?: boolean;
  /** parametry s hodnotami */
  parametry?: boolean;
  /** jména vývodů uvnitř krabičky */
  porty?: boolean;
  /** verze (koncept, v1…) */
  verze?: boolean;
}

export const VYCHOZI_ZOBRAZENI_SYMBOLU: Required<ZobrazeniSymbolu> = { oznaceni: true, nazev: true, parametry: true, porty: true, verze: true };

/** Celý blok načtený z disku: definice + testy + poznámky. */
export interface BalikBloku {
  blok: Blok;
  testy: TestBloku[];
  poznamky: string;
}

// ---------------------------------------------------------------- výsledky

export interface Vektor {
  nazev: string;
  /** reálná část / hodnoty */
  re: number[];
  /** imaginární část (jen u komplexních výsledků – AC, noise) */
  im?: number[];
  jednotka?: string;
}

export interface VysledekAnalyzy {
  /** jméno plotu v ngspice (op1, dc1, ac1, tran1…) */
  plot: string;
  typ: TypAnalyzy | 'neznama';
  /** jméno vektoru osy x (time, frequency, v-sweep…) */
  osa?: string;
  vektory: Record<string, Vektor>;
}

export interface Hlaseni {
  uroven: 'info' | 'upozorneni' | 'chyba';
  kod: string;
  zprava: string;
  /** návrh řešení */
  reseni?: string;
  /** dotčené součástky / uzly */
  ref?: string[];
  /** dotčené uzly (plovoucí síť, volný konec) – pro zvýraznění v obvodu */
  uzly?: string[];
  /** dotčené vývody: ref součástky nebo bloku a index pinu/portu */
  piny?: Array<{ ref: string; pin: number }>;
  /** původní text z ngspice */
  puvodni?: string;
}

export interface VysledekSimulace {
  ok: boolean;
  analyzy: VysledekAnalyzy[];
  hlaseni: Hlaseni[];
  netlist: string;
  /** výstup ngspice (pro záložku Zprávy) */
  vystup: string[];
  trvaniMs: number;
}
