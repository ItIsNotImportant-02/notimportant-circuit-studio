/**
 * Katalog dílů: generické díly a konkrétní výrobky (výrobce + MPN).
 *
 * Distributoři (TME, GME) jsou jen nabídky k dílu. Ceny a objednací kódy se do vestavěného
 * katalogu záměrně nevyplňují – doplní je uživatel (TME přes API s vlastním tokenem, GME ručně
 * nebo vložením odkazu). Modely polovodičů ve vestavěném katalogu jsou běžně publikované
 * parametry modelů; před použitím pro práci, kde záleží na přesnosti, je ověř proti modelu
 * výrobce (ten se vkládá do složky modely/ v pracovním prostoru).
 */

export interface Nabidka {
  obchod: 'TME' | 'GME' | string;
  kod?: string;
  odkaz?: string;
  cena?: number;
  mena?: string;
  sklad?: number;
  aktualizovano?: string;
}

export interface ModelDilu {
  /** jméno modelu (.model) nebo podobvodu (.subckt) */
  jmeno: string;
  /** úplná definice .model, pokud je vestavěná */
  definice?: string;
  /** soubor z pracovního prostoru (modely/…) s modelem výrobce */
  soubor?: string;
  /** jméno .subckt v souboru */
  subckt?: string;
  /** pořadí pinů podobvodu výrobce (u OZ) */
  poradiPinu?: string[];
  /** odkud model je a jak spolehlivý je */
  zdroj?: string;
}

export interface Dil {
  id: string;
  /** typ součástky (soucastky.ts), ke kterému díl patří */
  typ: string;
  /** "genericky" = stačí pro simulaci; "vyrobek" = konkrétní výrobek */
  druh: 'genericky' | 'vyrobek';
  nazev: string;
  vyrobce?: string;
  mpn?: string;
  popis?: string;
  /** hodnota (u pasivních dílů) */
  hodnota?: string;
  pouzdro?: string;
  montaz?: 'THT' | 'SMD';
  /** parametry pro simulaci a kontrolu mezních hodnot (tolerance, pmax, umax, imax, a0, gbw…) */
  parametry: Record<string, string>;
  model?: ModelDilu;
  kicad?: { symbol?: string; footprint?: string };
  datasheet?: string;
  nabidky: Nabidka[];
  /** odkud záznam pochází */
  puvod: 'vestaveny' | 'uzivatel' | 'tme' | 'gme';
}

const PSPICE_EVAL = 'běžně publikovaný model (PSpice eval knihovna) – ověř proti datasheetu';
const PRIBLIZNY = 'přibližný makromodel z katalogových parametrů – ne model výrobce';

export const VESTAVENY_KATALOG: Dil[] = [
  // ------------------------------------------------ rezistory (generické)
  {
    id: 'r-0207-1pct',
    typ: 'rezistor',
    druh: 'genericky',
    nazev: 'Metalizovaný rezistor 0207, 1 %, 0,6 W',
    pouzdro: '0207 (axiální)',
    montaz: 'THT',
    parametry: { tolerance: '1', tk: '50', pmax: '0.6', umax: '250', lpar: '5n', cpar: '0.3p' },
    kicad: { symbol: 'Device:R', footprint: 'Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'r-0805-1pct',
    typ: 'rezistor',
    druh: 'genericky',
    nazev: 'SMD rezistor 0805, 1 %, 0,125 W',
    pouzdro: '0805',
    montaz: 'SMD',
    parametry: { tolerance: '1', tk: '100', pmax: '0.125', umax: '150', lpar: '1n', cpar: '0.1p' },
    kicad: { symbol: 'Device:R', footprint: 'Resistor_SMD:R_0805_2012Metric' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'r-0603-1pct',
    typ: 'rezistor',
    druh: 'genericky',
    nazev: 'SMD rezistor 0603, 1 %, 0,1 W',
    pouzdro: '0603',
    montaz: 'SMD',
    parametry: { tolerance: '1', tk: '100', pmax: '0.1', umax: '75', lpar: '0.8n', cpar: '0.05p' },
    kicad: { symbol: 'Device:R', footprint: 'Resistor_SMD:R_0603_1608Metric' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  // ------------------------------------------------ kondenzátory
  {
    id: 'c-0805-x7r',
    typ: 'kondenzator',
    druh: 'genericky',
    nazev: 'Keramický kondenzátor 0805, X7R, 50 V',
    pouzdro: '0805',
    montaz: 'SMD',
    parametry: { tolerance: '10', esr: '20m', rleak: '10G', umax: '50' },
    kicad: { symbol: 'Device:C', footprint: 'Capacitor_SMD:C_0805_2012Metric' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'c-tht-keramicky',
    typ: 'kondenzator',
    druh: 'genericky',
    nazev: 'Keramický kondenzátor THT, rozteč 5 mm, 50 V',
    pouzdro: 'disk, rozteč 5 mm',
    montaz: 'THT',
    parametry: { tolerance: '10', esr: '50m', rleak: '10G', umax: '50' },
    kicad: { symbol: 'Device:C', footprint: 'Capacitor_THT:C_Disc_D5.0mm_W2.5mm_P5.00mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'c-elektrolyt-25v',
    typ: 'kondenzator',
    druh: 'genericky',
    nazev: 'Elektrolytický kondenzátor radiální, 25 V, 20 %',
    pouzdro: 'radiální D6,3 mm',
    montaz: 'THT',
    parametry: { tolerance: '20', esr: '0.5', rleak: '10Meg', umax: '25' },
    kicad: { symbol: 'Device:C_Polarized', footprint: 'Capacitor_THT:CP_Radial_D6.3mm_P2.50mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  // ------------------------------------------------ diody
  {
    id: '1n4148',
    typ: 'dioda',
    druh: 'vyrobek',
    nazev: '1N4148 – rychlá spínací dioda',
    vyrobce: 'různí (onsemi, Vishay…)',
    mpn: '1N4148',
    pouzdro: 'DO-35',
    montaz: 'THT',
    parametry: { imax: '300m', umax: '100', pmax: '0.5' },
    model: {
      jmeno: 'D1N4148',
      definice: '.model D1N4148 D(IS=2.682n N=1.836 RS=0.5664 IKF=44.17m XTI=3 EG=1.11 CJO=4p M=0.3333 VJ=0.5 FC=0.5 ISR=1.565n NR=2 BV=100 IBV=100u TT=11.54n)',
      zdroj: PSPICE_EVAL,
    },
    kicad: { symbol: 'Diode:1N4148', footprint: 'Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: '1n4007',
    typ: 'dioda',
    druh: 'vyrobek',
    nazev: '1N4007 – usměrňovací dioda 1 A, 1000 V',
    vyrobce: 'různí',
    mpn: '1N4007',
    pouzdro: 'DO-41',
    montaz: 'THT',
    parametry: { imax: '1', umax: '1000', pmax: '3' },
    model: {
      jmeno: 'D1N4007',
      definice: '.model D1N4007 D(IS=7.02767n RS=0.0341512 N=1.80803 EG=1.05743 XTI=5 BV=1000 IBV=5e-08 CJO=1e-11 VJ=0.7 M=0.5 FC=0.5 TT=1e-07)',
      zdroj: PSPICE_EVAL,
    },
    kicad: { symbol: 'Diode:1N4007', footprint: 'Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'bzx55c5v1',
    typ: 'zenerova_dioda',
    druh: 'vyrobek',
    nazev: 'BZX55C5V1 – Zenerova dioda 5,1 V, 0,5 W',
    vyrobce: 'různí',
    mpn: 'BZX55C5V1',
    pouzdro: 'DO-35',
    montaz: 'THT',
    parametry: { pmax: '0.5', uz: '5.1' },
    model: { jmeno: 'DBZX55C5V1', definice: '.model DBZX55C5V1 D(IS=1n N=1.2 RS=5 BV=5.1 IBV=5m CJO=150p)', zdroj: PRIBLIZNY },
    kicad: { symbol: 'Diode:BZX55C5V1', footprint: 'Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'led-cervena-5mm',
    typ: 'led',
    druh: 'genericky',
    nazev: 'LED červená 5 mm, 20 mA',
    pouzdro: 'LED 5 mm',
    montaz: 'THT',
    parametry: { imax: '20m', uf: '2' },
    model: { jmeno: 'DLED_RED', definice: '.model DLED_RED D(IS=1e-19 N=1.8 RS=2 CJO=20p BV=5 IBV=10u)', zdroj: PRIBLIZNY },
    kicad: { symbol: 'Device:LED', footprint: 'LED_THT:LED_D5.0mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  // ------------------------------------------------ tranzistory
  {
    id: '2n2222a',
    typ: 'bjt_npn',
    druh: 'vyrobek',
    nazev: '2N2222A – NPN tranzistor 40 V, 0,6 A',
    vyrobce: 'různí',
    mpn: '2N2222A',
    pouzdro: 'TO-92',
    montaz: 'THT',
    parametry: { pmax: '0.625', imax: '0.6', umax: '40' },
    model: {
      jmeno: 'Q2N2222',
      definice:
        '.model Q2N2222 NPN(IS=14.34f XTI=3 EG=1.11 VAF=74.03 BF=255.9 NE=1.307 ISE=14.34f IKF=0.2847 XTB=1.5 BR=6.092 NC=2 ISC=0 IKR=0 RC=1 CJC=7.306p MJC=0.3416 VJC=0.75 FC=0.5 CJE=22.01p MJE=0.377 VJE=0.75 TR=46.91n TF=411.1p ITF=0.6 VTF=1.7 XTF=3 RB=10)',
      zdroj: PSPICE_EVAL,
    },
    kicad: { symbol: 'Transistor_BJT:PN2222A', footprint: 'Package_TO_SOT_THT:TO-92_Inline' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'bc547b',
    typ: 'bjt_npn',
    druh: 'vyrobek',
    nazev: 'BC547B – NPN tranzistor 45 V, 0,1 A',
    vyrobce: 'různí',
    mpn: 'BC547B',
    pouzdro: 'TO-92',
    montaz: 'THT',
    parametry: { pmax: '0.5', imax: '0.1', umax: '45' },
    model: { jmeno: 'QBC547B', definice: '.model QBC547B NPN(IS=1.8f BF=290 VAF=60 IKF=0.1 RB=10 RC=1 RE=0.5 CJE=12p CJC=4p TF=0.5n BR=8)', zdroj: PRIBLIZNY },
    kicad: { symbol: 'Transistor_BJT:BC547', footprint: 'Package_TO_SOT_THT:TO-92_Inline' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'bc557b',
    typ: 'bjt_pnp',
    druh: 'vyrobek',
    nazev: 'BC557B – PNP tranzistor 45 V, 0,1 A',
    vyrobce: 'různí',
    mpn: 'BC557B',
    pouzdro: 'TO-92',
    montaz: 'THT',
    parametry: { pmax: '0.5', imax: '0.1', umax: '45' },
    model: { jmeno: 'QBC557B', definice: '.model QBC557B PNP(IS=2f BF=290 VAF=45 IKF=0.1 RB=10 RC=1 RE=0.5 CJE=15p CJC=6p TF=0.6n BR=8)', zdroj: PRIBLIZNY },
    kicad: { symbol: 'Transistor_BJT:BC557', footprint: 'Package_TO_SOT_THT:TO-92_Inline' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: '2n7000',
    typ: 'mosfet_n',
    druh: 'vyrobek',
    nazev: '2N7000 – N-MOSFET 60 V, 0,2 A',
    vyrobce: 'různí',
    mpn: '2N7000',
    pouzdro: 'TO-92',
    montaz: 'THT',
    parametry: { pmax: '0.4', imax: '0.2', umax: '60' },
    model: { jmeno: 'M2N7000', definice: '.model M2N7000 NMOS(LEVEL=1 VTO=2.1 KP=0.18 LAMBDA=0.01 RD=1 RS=0.5 CGSO=40p CGDO=8p)', zdroj: PRIBLIZNY },
    kicad: { symbol: 'Transistor_FET:2N7000', footprint: 'Package_TO_SOT_THT:TO-92_Inline' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  // ------------------------------------------------ operační zesilovače (makromodel z katalogových parametrů)
  {
    id: 'lm358',
    typ: 'oz',
    druh: 'vyrobek',
    nazev: 'LM358 – dvojitý OZ, jednoduché napájení',
    vyrobce: 'Texas Instruments a další',
    mpn: 'LM358',
    pouzdro: 'DIP-8 / SOIC-8',
    parametry: { a0: '100k', gbw: '0.7Meg', sr: '0.3Meg', rin: '2Meg', rout: '75', vos: '2m', rezervaH: '1.5', rezervaL: '0.02', iq: '0.5m', iomax: '30m' },
    model: { jmeno: 'NICS_LM358', zdroj: PRIBLIZNY },
    kicad: { symbol: 'Amplifier_Operational:LM358', footprint: 'Package_DIP:DIP-8_W7.62mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'tl072',
    typ: 'oz',
    druh: 'vyrobek',
    nazev: 'TL072 – dvojitý OZ s JFET vstupy',
    vyrobce: 'Texas Instruments a další',
    mpn: 'TL072',
    pouzdro: 'DIP-8 / SOIC-8',
    parametry: { a0: '200k', gbw: '3Meg', sr: '13Meg', rin: '1T', rout: '100', vos: '3m', rezervaH: '1.5', rezervaL: '1.5', iq: '1.4m', iomax: '30m' },
    model: { jmeno: 'NICS_TL072', zdroj: PRIBLIZNY },
    kicad: { symbol: 'Amplifier_Operational:TL072', footprint: 'Package_DIP:DIP-8_W7.62mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: 'mcp6002',
    typ: 'oz',
    druh: 'vyrobek',
    nazev: 'MCP6002 – rail-to-rail OZ 1 MHz, 1,8–6 V',
    vyrobce: 'Microchip',
    mpn: 'MCP6002',
    pouzdro: 'DIP-8 / SOIC-8',
    parametry: { a0: '100k', gbw: '1Meg', sr: '0.6Meg', rin: '10T', rout: '100', vos: '4.5m', rezervaH: '0.025', rezervaL: '0.025', iq: '0.1m', iomax: '20m' },
    model: { jmeno: 'NICS_MCP6002', zdroj: PRIBLIZNY },
    kicad: { symbol: 'Amplifier_Operational:MCP6002-xP', footprint: 'Package_DIP:DIP-8_W7.62mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  // ------------------------------------------------ logika
  {
    id: '74hc14',
    typ: 'schmitt_invertor',
    druh: 'vyrobek',
    nazev: '74HC14 – 6× invertor se Schmittovým KO',
    vyrobce: 'různí (Nexperia, TI…)',
    mpn: '74HC14',
    pouzdro: 'DIP-14 / SOIC-14',
    parametry: { rodina: 'HC', vtp: '2.7', vtn: '1.8' },
    kicad: { symbol: '74xx:74HC14', footprint: 'Package_DIP:DIP-14_W7.62mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: '74hc00',
    typ: 'hradlo_nand',
    druh: 'vyrobek',
    nazev: '74HC00 – 4× NAND',
    vyrobce: 'různí',
    mpn: '74HC00',
    pouzdro: 'DIP-14 / SOIC-14',
    parametry: { rodina: 'HC' },
    kicad: { symbol: '74xx:74HC00', footprint: 'Package_DIP:DIP-14_W7.62mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
  {
    id: '74hc74',
    typ: 'klopny_d',
    druh: 'vyrobek',
    nazev: '74HC74 – 2× klopný obvod D',
    vyrobce: 'různí',
    mpn: '74HC74',
    pouzdro: 'DIP-14 / SOIC-14',
    parametry: { rodina: 'HC' },
    kicad: { symbol: '74xx:74HC74', footprint: 'Package_DIP:DIP-14_W7.62mm' },
    nabidky: [],
    puvod: 'vestaveny',
  },
];

export interface FiltrKatalogu {
  text?: string;
  typ?: string;
  druh?: Dil['druh'];
  montaz?: 'THT' | 'SMD';
  obchod?: string;
  sModelem?: boolean;
  sFootprintem?: boolean;
}

export function filtrujKatalog(dily: Dil[], f: FiltrKatalogu): Dil[] {
  const t = f.text?.trim().toLowerCase();
  return dily.filter((d) => {
    if (f.typ && d.typ !== f.typ) return false;
    if (f.druh && d.druh !== f.druh) return false;
    if (f.montaz && d.montaz !== f.montaz) return false;
    if (f.obchod && !d.nabidky.some((n) => n.obchod === f.obchod)) return false;
    if (f.sModelem && !d.model) return false;
    if (f.sFootprintem && !d.kicad?.footprint) return false;
    if (t) {
      const hledat = [d.nazev, d.mpn, d.vyrobce, d.pouzdro, d.popis, d.id].filter(Boolean).join(' ').toLowerCase();
      if (!t.split(/\s+/).every((slovo) => hledat.includes(slovo))) return false;
    }
    return true;
  });
}

/** Vytvoří vyhledávací funkci nad vestavěným a uživatelským katalogem (uživatelský má přednost). */
export function vytvorKatalog(uzivatelske: Dil[] = []): { vse: Dil[]; najdi: (id: string) => Dil | undefined } {
  const mapa = new Map<string, Dil>();
  for (const d of VESTAVENY_KATALOG) mapa.set(d.id, d);
  for (const d of uzivatelske) mapa.set(d.id, d);
  return { vse: [...mapa.values()], najdi: (id) => mapa.get(id) };
}

/**
 * GME nemá veřejné API: z odkazu na produkt se vezme aspoň kód z adresy.
 * Např. https://www.gme.cz/v/1491633/… nebo …/rezistor-…-p123456 → kód zůstane jako odkaz.
 */
export function nabidkaZOdkazuGME(odkaz: string): Nabidka {
  let url: URL;
  try {
    url = new URL(odkaz);
  } catch {
    throw new Error('Odkaz na GME není platná adresa.');
  }
  if (!/(^|\.)gme\.(cz|sk)$/.test(url.hostname)) throw new Error('Odkaz nevede na gme.cz ani gme.sk.');
  const m = /\/v\/(\d+)/.exec(url.pathname) ?? /-p(\d+)(?:\/|$)/.exec(url.pathname) ?? /(\d{5,})/.exec(url.pathname);
  return { obchod: 'GME', kod: m ? m[1] : undefined, odkaz: url.toString(), aktualizovano: new Date().toISOString().slice(0, 10) };
}
