/**
 * Knihovna typů součástek: piny, parametry a převod do SPICE ve třech úrovních modelu
 * (ideální → reálná → konkrétní díl).
 *
 * Každý typ má funkci `generuj`, která vrátí řádky netlistu. Pomocné modely (.model)
 * se ukládají do kontextu, aby se v netlistu objevily jen jednou.
 */
import type { Hlaseni, Soucastka, Uroven } from './model';
import { hodnotaProSpice, formatujSpice, parsujHodnotu, zkusParsovat } from './jednotky';
import type { Dil } from './katalog';

export type Kategorie = 'pasivni' | 'zdroje' | 'polovodice' | 'oz' | 'logika' | 'pristroje' | 'ostatni';

export interface DefinicePinu {
  id: string;
  nazev: string;
  /** pin smí zůstat nepřipojený (např. napájení ideálního OZ) */
  volitelny?: boolean;
  /** logický pin hradla */
  logika?: 'vstup' | 'vystup';
}

export interface DefiniceParametru {
  id: string;
  nazev: string;
  jednotka: string;
  vychozi: string;
  /** úrovně, kde parametr dává smysl (chybí = všechny) */
  urovne?: Uroven[];
  volby?: string[];
  popis?: string;
  /** parametr je text (ne číslo) */
  text?: boolean;
}

export interface KontextNetlistu {
  uroven: Uroven;
  /** .model / .subckt definice podle jména (aby se neopakovaly) */
  modely: Map<string, string>;
  /** soubory pro .include (modely výrobců z pracovního prostoru) */
  include: Set<string>;
  hlaseni: Hlaseni[];
  dil: (id: string) => Dil | undefined;
  /** jsme uvnitř .subckt (zem "GND" pak není globální) */
  vSubcktu: boolean;
}

export interface VystupGenerovani {
  radky: string[];
  /** jméno vektoru proudu tekoucího z pinu 0 do součástky (pro sondy a animaci) */
  proud?: string;
  /** další pojmenované vektory (např. stav CV/CC zdroje) */
  vektory?: Record<string, string>;
}

export interface DefiniceSoucastky {
  typ: string;
  nazev: string;
  kategorie: Kategorie;
  /** předpona označení (R1, C1, U1…) */
  predpona: string;
  piny: DefinicePinu[];
  parametry: DefiniceParametru[];
  /** dvojice pinů s vodivou stejnosměrnou cestou (pro kontrolu plovoucích uzlů) */
  vodiveDC: Array<[number, number]>;
  /** dvojice pinů, mezi kterými je ideální zdroj napětí (kontrola smyček) */
  zdrojNapeti?: [number, number];
  /** součástka je ideální zdroj proudu mezi piny */
  zdrojProudu?: [number, number];
  /** logická součástka (XSPICE) */
  logicka?: boolean;
  /** přístroj (multimetr, osciloskop…) */
  pristroj?: boolean;
  /** hlavní hodnota zobrazovaná u značky */
  hlavni?: string;
  /** úrovně, které typ podporuje */
  urovne: Uroven[];
  generuj: (s: Soucastka, ctx: KontextNetlistu) => VystupGenerovani;
}

// ------------------------------------------------------------------ pomocné funkce

export function hodnota(s: Soucastka, def: DefiniceSoucastky, id: string): string {
  const v = s.hodnoty[id];
  if (v !== undefined && v !== '') return v;
  const p = def.parametry.find((x) => x.id === id);
  if (!p) throw new Error(`Součástka ${s.ref}: neznámý parametr ${id}.`);
  return p.vychozi;
}

function sp(v: string): string {
  return hodnotaProSpice(v);
}

/** Jméno prvku pro ngspice: musí začínat správným písmenem. */
export function spiceJmeno(pismeno: string, ref: string): string {
  const r = ref.replace(/[^A-Za-z0-9_]/g, '_');
  return r.toUpperCase().startsWith(pismeno.toUpperCase()) ? r : `${pismeno}${r}`;
}

/** Vnitřní uzel součástky – nekoliduje s uzly uživatele (ty nesmí začínat podtržítkem). */
export function vnitrniUzel(ref: string, nazev: string): string {
  return `_${ref.replace(/[^A-Za-z0-9_]/g, '_')}_${nazev}`;
}

function pridejModel(ctx: KontextNetlistu, jmeno: string, definice: string) {
  if (!ctx.modely.has(jmeno)) ctx.modely.set(jmeno, definice);
}

export function urovenSoucastky(s: Soucastka, ctx: KontextNetlistu, def: DefiniceSoucastky): Uroven {
  let u = s.uroven ?? ctx.uroven;
  if (u === 'dil' && !s.dil) {
    // bez přiřazeného dílu se použije reálný obecný model
    u = 'realna';
  }
  if (!def.urovne.includes(u)) u = def.urovne.includes('realna') ? 'realna' : 'idealni';
  return u;
}

function dilSoucastky(s: Soucastka, ctx: KontextNetlistu): Dil | undefined {
  if (!s.dil) return undefined;
  const d = ctx.dil(s.dil);
  if (!d) {
    ctx.hlaseni.push({
      uroven: 'upozorneni',
      kod: 'dil-nenalezen',
      zprava: `Díl „${s.dil}“ u ${s.ref} není v katalogu. Použije se reálný obecný model.`,
      ref: [s.ref],
    });
  }
  return d;
}

/** Parametry modelu jako text: { IS: '1n', N: '1.8' } → "IS=1n N=1.8" */
function parametryModelu(p: Record<string, string | number>): string {
  return Object.entries(p)
    .filter(([, v]) => v !== '' && v !== undefined)
    .map(([k, v]) => `${k}=${typeof v === 'number' ? formatujSpice(v) : sp(v)}`)
    .join(' ');
}

function sinZapis(s: Soucastka, def: DefiniceSoucastky): string {
  const off = sp(hodnota(s, def, 'offset'));
  const amp = sp(hodnota(s, def, 'amplituda'));
  const f = sp(hodnota(s, def, 'frekvence'));
  const td = sp(hodnota(s, def, 'zpozdeni'));
  const faze = sp(hodnota(s, def, 'faze'));
  return `SIN(${off} ${amp} ${f} ${td} 0 ${faze})`;
}

function pulseZapis(s: Soucastka, def: DefiniceSoucastky): string {
  const v1 = sp(hodnota(s, def, 'v1'));
  const v2 = sp(hodnota(s, def, 'v2'));
  const td = sp(hodnota(s, def, 'zpozdeni'));
  const tr = sp(hodnota(s, def, 'nabeh'));
  const tf = sp(hodnota(s, def, 'sestup'));
  const pw = sp(hodnota(s, def, 'sirka'));
  const per = sp(hodnota(s, def, 'perioda'));
  return `PULSE(${v1} ${v2} ${td} ${tr} ${tf} ${pw} ${per})`;
}

/** Společné parametry průběhu zdrojů. */
const PARAMETRY_PRUBEHU: DefiniceParametru[] = [
  { id: 'prubeh', nazev: 'Průběh', jednotka: '', vychozi: 'dc', volby: ['dc', 'sin', 'pulse', 'pwl'], text: true },
  { id: 'ac', nazev: 'AC amplituda', jednotka: '', vychozi: '0', popis: 'pro frekvenční analýzu' },
  { id: 'acFaze', nazev: 'AC fáze', jednotka: '°', vychozi: '0' },
  { id: 'offset', nazev: 'Stejnosměrná složka', jednotka: '', vychozi: '0' },
  { id: 'amplituda', nazev: 'Amplituda', jednotka: '', vychozi: '1' },
  { id: 'frekvence', nazev: 'Kmitočet', jednotka: 'Hz', vychozi: '1k' },
  { id: 'zpozdeni', nazev: 'Zpoždění', jednotka: 's', vychozi: '0' },
  { id: 'faze', nazev: 'Fáze', jednotka: '°', vychozi: '0' },
  { id: 'v1', nazev: 'Počáteční hodnota', jednotka: '', vychozi: '0' },
  { id: 'v2', nazev: 'Hodnota pulzu', jednotka: '', vychozi: '5' },
  { id: 'nabeh', nazev: 'Náběh', jednotka: 's', vychozi: '1n' },
  { id: 'sestup', nazev: 'Sestup', jednotka: 's', vychozi: '1n' },
  { id: 'sirka', nazev: 'Šířka pulzu', jednotka: 's', vychozi: '0.5m' },
  { id: 'perioda', nazev: 'Perioda', jednotka: 's', vychozi: '1m' },
  { id: 'pwl', nazev: 'Body PWL (t v, t v…)', jednotka: '', vychozi: '0 0 1m 1', text: true },
];

function zapisZdroje(s: Soucastka, def: DefiniceSoucastky): string {
  const dc = sp(hodnota(s, def, 'dc'));
  const ac = hodnota(s, def, 'ac');
  const prubeh = hodnota(s, def, 'prubeh');
  let t = `DC ${dc}`;
  if (ac && zkusParsovat(ac) !== 0) t += ` AC ${sp(ac)} ${sp(hodnota(s, def, 'acFaze'))}`;
  if (prubeh === 'sin') t += ` ${sinZapis(s, def)}`;
  else if (prubeh === 'pulse') t += ` ${pulseZapis(s, def)}`;
  else if (prubeh === 'pwl') {
    const body = hodnota(s, def, 'pwl')
      .split(/[\s;]+/)
      .filter(Boolean)
      .map((x) => sp(x));
    if (body.length % 2 !== 0) throw new Error(`Zdroj ${s.ref}: body PWL musí být po dvojicích (čas hodnota).`);
    t += ` PWL(${body.join(' ')})`;
  }
  return t;
}

// ------------------------------------------------------------------ definice typů

const PASIVNI_UROVNE: Uroven[] = ['idealni', 'realna', 'dil'];

const rezistor: DefiniceSoucastky = {
  typ: 'rezistor',
  nazev: 'Rezistor',
  kategorie: 'pasivni',
  predpona: 'R',
  hlavni: 'hodnota',
  piny: [
    { id: '1', nazev: '1' },
    { id: '2', nazev: '2' },
  ],
  parametry: [
    { id: 'hodnota', nazev: 'Odpor', jednotka: 'Ω', vychozi: '10k' },
    { id: 'tolerance', nazev: 'Tolerance', jednotka: '%', vychozi: '1', urovne: ['realna', 'dil'] },
    { id: 'tk', nazev: 'Teplotní koeficient', jednotka: 'ppm/K', vychozi: '100', urovne: ['realna', 'dil'] },
    { id: 'pmax', nazev: 'Max. výkon', jednotka: 'W', vychozi: '0.25', urovne: ['realna', 'dil'] },
    { id: 'lpar', nazev: 'Parazitní indukčnost', jednotka: 'H', vychozi: '0', urovne: ['realna', 'dil'] },
    { id: 'cpar', nazev: 'Parazitní kapacita', jednotka: 'F', vychozi: '0', urovne: ['realna', 'dil'] },
  ],
  vodiveDC: [[0, 1]],
  urovne: PASIVNI_UROVNE,
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, this);
    const jm = spiceJmeno('R', s.ref);
    const [a, b] = s.piny;
    const R = sp(hodnota(s, this, 'hodnota'));
    if (u === 'idealni') return { radky: [`${jm} ${a} ${b} ${R}`], proud: `@${jm.toLowerCase()}[i]` };
    const d = u === 'dil' ? dilSoucastky(s, ctx) : undefined;
    const tkText = d?.parametry.tk ?? hodnota(s, this, 'tk');
    const tk = (zkusParsovat(tkText) ?? 0) * 1e-6;
    const lpar = zkusParsovat(d?.parametry.lpar ?? hodnota(s, this, 'lpar')) ?? 0;
    const cpar = zkusParsovat(d?.parametry.cpar ?? hodnota(s, this, 'cpar')) ?? 0;
    const radky: string[] = [];
    let konec = b;
    if (lpar > 0) {
      konec = vnitrniUzel(s.ref, 'l');
      radky.push(`L_${jm} ${konec} ${b} ${formatujSpice(lpar)}`);
    }
    radky.unshift(`${jm} ${a} ${konec} ${R}${tk ? ` tc1=${formatujSpice(tk)}` : ''}`);
    if (cpar > 0) radky.push(`C_${jm} ${a} ${b} ${formatujSpice(cpar)}`);
    return { radky, proud: `@${jm.toLowerCase()}[i]` };
  },
};

const kondenzator: DefiniceSoucastky = {
  typ: 'kondenzator',
  nazev: 'Kondenzátor',
  kategorie: 'pasivni',
  predpona: 'C',
  hlavni: 'hodnota',
  piny: [
    { id: '1', nazev: '1' },
    { id: '2', nazev: '2' },
  ],
  parametry: [
    { id: 'hodnota', nazev: 'Kapacita', jednotka: 'F', vychozi: '100n' },
    { id: 'ic', nazev: 'Počáteční napětí', jednotka: 'V', vychozi: '' },
    { id: 'tolerance', nazev: 'Tolerance', jednotka: '%', vychozi: '10', urovne: ['realna', 'dil'] },
    { id: 'esr', nazev: 'ESR', jednotka: 'Ω', vychozi: '10m', urovne: ['realna', 'dil'] },
    { id: 'rleak', nazev: 'Svodový odpor', jednotka: 'Ω', vychozi: '1G', urovne: ['realna', 'dil'] },
    { id: 'umax', nazev: 'Max. napětí', jednotka: 'V', vychozi: '50', urovne: ['realna', 'dil'] },
  ],
  vodiveDC: [],
  urovne: PASIVNI_UROVNE,
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, this);
    const jm = spiceJmeno('C', s.ref);
    const [a, b] = s.piny;
    const C = sp(hodnota(s, this, 'hodnota'));
    const ic = hodnota(s, this, 'ic');
    const icText = ic ? ` IC=${sp(ic)}` : '';
    if (u === 'idealni') return { radky: [`${jm} ${a} ${b} ${C}${icText}`], proud: `@${jm.toLowerCase()}[i]` };
    const d = u === 'dil' ? dilSoucastky(s, ctx) : undefined;
    const esr = zkusParsovat(d?.parametry.esr ?? hodnota(s, this, 'esr')) ?? 0;
    const rleak = zkusParsovat(d?.parametry.rleak ?? hodnota(s, this, 'rleak')) ?? 0;
    const radky: string[] = [];
    let zacatek = a;
    if (esr > 0) {
      zacatek = vnitrniUzel(s.ref, 'esr');
      radky.push(`R_${jm}_esr ${a} ${zacatek} ${formatujSpice(esr)}`);
    }
    radky.unshift(`${jm} ${zacatek} ${b} ${C}${icText}`);
    if (rleak > 0) radky.push(`R_${jm}_leak ${zacatek} ${b} ${formatujSpice(rleak)}`);
    return { radky, proud: `@${jm.toLowerCase()}[i]` };
  },
};

const civka: DefiniceSoucastky = {
  typ: 'civka',
  nazev: 'Cívka',
  kategorie: 'pasivni',
  predpona: 'L',
  hlavni: 'hodnota',
  piny: [
    { id: '1', nazev: '1' },
    { id: '2', nazev: '2' },
  ],
  parametry: [
    { id: 'hodnota', nazev: 'Indukčnost', jednotka: 'H', vychozi: '1m' },
    { id: 'ic', nazev: 'Počáteční proud', jednotka: 'A', vychozi: '' },
    { id: 'rs', nazev: 'Odpor vinutí', jednotka: 'Ω', vychozi: '0.5', urovne: ['realna', 'dil'] },
    { id: 'cp', nazev: 'Mezizávitová kapacita', jednotka: 'F', vychozi: '0', urovne: ['realna', 'dil'] },
    { id: 'imax', nazev: 'Max. proud', jednotka: 'A', vychozi: '1', urovne: ['realna', 'dil'] },
  ],
  vodiveDC: [[0, 1]],
  urovne: PASIVNI_UROVNE,
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, this);
    const jm = spiceJmeno('L', s.ref);
    const [a, b] = s.piny;
    const L = sp(hodnota(s, this, 'hodnota'));
    const ic = hodnota(s, this, 'ic');
    const icText = ic ? ` IC=${sp(ic)}` : '';
    if (u === 'idealni') return { radky: [`${jm} ${a} ${b} ${L}${icText}`], proud: `i(${jm.toLowerCase()})` };
    const d = u === 'dil' ? dilSoucastky(s, ctx) : undefined;
    const rs = zkusParsovat(d?.parametry.rs ?? hodnota(s, this, 'rs')) ?? 0;
    const cp = zkusParsovat(d?.parametry.cp ?? hodnota(s, this, 'cp')) ?? 0;
    const radky: string[] = [];
    let konec = b;
    if (rs > 0) {
      konec = vnitrniUzel(s.ref, 'rs');
      radky.push(`R_${jm}_s ${konec} ${b} ${formatujSpice(rs)}`);
    }
    radky.unshift(`${jm} ${a} ${konec} ${L}${icText}`);
    if (cp > 0) radky.push(`C_${jm}_p ${a} ${b} ${formatujSpice(cp)}`);
    return { radky, proud: `i(${jm.toLowerCase()})` };
  },
};

const potenciometr: DefiniceSoucastky = {
  typ: 'potenciometr',
  nazev: 'Potenciometr',
  kategorie: 'pasivni',
  predpona: 'P',
  hlavni: 'hodnota',
  piny: [
    { id: 'A', nazev: 'A' },
    { id: 'W', nazev: 'jezdec' },
    { id: 'B', nazev: 'B' },
  ],
  parametry: [
    { id: 'hodnota', nazev: 'Celkový odpor', jednotka: 'Ω', vychozi: '10k' },
    { id: 'poloha', nazev: 'Poloha jezdce (0–1)', jednotka: '', vychozi: '0.5' },
  ],
  vodiveDC: [
    [0, 1],
    [1, 2],
  ],
  urovne: ['idealni', 'realna'],
  generuj(s) {
    const R = parsujHodnotu(hodnota(s, this, 'hodnota'));
    let k = parsujHodnotu(hodnota(s, this, 'poloha'));
    k = Math.min(1, Math.max(0, k));
    const jm = spiceJmeno('R', s.ref);
    const [a, w, b] = s.piny;
    // nulový odpor by vytvořil zkrat – použije se 1 mΩ
    const ra = Math.max(R * k, 1e-3);
    const rb = Math.max(R * (1 - k), 1e-3);
    return { radky: [`${jm}_a ${a} ${w} ${formatujSpice(ra)}`, `${jm}_b ${w} ${b} ${formatujSpice(rb)}`], proud: `@${jm.toLowerCase()}_a[i]` };
  },
};

const spinac: DefiniceSoucastky = {
  typ: 'spinac',
  nazev: 'Spínač',
  kategorie: 'pasivni',
  predpona: 'S',
  hlavni: 'stav',
  piny: [
    { id: '1', nazev: '1' },
    { id: '2', nazev: '2' },
  ],
  parametry: [
    { id: 'stav', nazev: 'Stav', jednotka: '', vychozi: 'zapnuto', volby: ['zapnuto', 'vypnuto'], text: true },
    { id: 'ron', nazev: 'Odpor sepnutého', jednotka: 'Ω', vychozi: '1m' },
    { id: 'roff', nazev: 'Odpor rozepnutého', jednotka: 'Ω', vychozi: '1T' },
  ],
  vodiveDC: [[0, 1]],
  urovne: ['idealni', 'realna'],
  generuj(s) {
    const zap = hodnota(s, this, 'stav') === 'zapnuto';
    const R = sp(hodnota(s, this, zap ? 'ron' : 'roff'));
    const jm = spiceJmeno('R', s.ref);
    return { radky: [`${jm} ${s.piny[0]} ${s.piny[1]} ${R}`], proud: `@${jm.toLowerCase()}[i]` };
  },
};

const zdrojNapeti: DefiniceSoucastky = {
  typ: 'zdroj_napeti',
  nazev: 'Zdroj napětí',
  kategorie: 'zdroje',
  predpona: 'V',
  hlavni: 'dc',
  piny: [
    { id: '+', nazev: '+' },
    { id: '-', nazev: '−' },
  ],
  parametry: [
    { id: 'dc', nazev: 'Napětí', jednotka: 'V', vychozi: '5' },
    ...PARAMETRY_PRUBEHU,
    { id: 'ri', nazev: 'Vnitřní odpor', jednotka: 'Ω', vychozi: '0', urovne: ['realna', 'dil'] },
    { id: 'minusZem', nazev: 'Mínus = zem (GND)', jednotka: '', vychozi: 'ne', volby: ['ano', 'ne'], text: true, popis: 'Záporný vývod je zem obvodu (uzel 0), značka země není potřeba. Zapnuté u prvního zdroje v obvodu.' },
  ],
  vodiveDC: [[0, 1]],
  zdrojNapeti: [0, 1],
  urovne: ['idealni', 'realna'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, this);
    const jm = spiceJmeno('V', s.ref);
    const [p, n] = s.piny;
    const ri = u === 'idealni' ? 0 : (zkusParsovat(hodnota(s, this, 'ri')) ?? 0);
    // proud ngspice měří do kladného pinu; "proud" zde = proud tekoucí z + pinu do obvodu
    if (ri > 0) {
      const vn = vnitrniUzel(s.ref, 'ri');
      return { radky: [`${jm} ${vn} ${n} ${zapisZdroje(s, this)}`, `R_${jm}_i ${vn} ${p} ${formatujSpice(ri)}`], proud: `i(${jm.toLowerCase()})` };
    }
    return { radky: [`${jm} ${p} ${n} ${zapisZdroje(s, this)}`], proud: `i(${jm.toLowerCase()})` };
  },
};

const zdrojProudu: DefiniceSoucastky = {
  typ: 'zdroj_proudu',
  nazev: 'Zdroj proudu',
  kategorie: 'zdroje',
  predpona: 'I',
  hlavni: 'dc',
  piny: [
    { id: '+', nazev: 'výstup' },
    { id: '-', nazev: 'vstup' },
  ],
  parametry: [
    { id: 'dc', nazev: 'Proud', jednotka: 'A', vychozi: '1m' },
    ...PARAMETRY_PRUBEHU,
    { id: 'ri', nazev: 'Vnitřní (paralelní) odpor', jednotka: 'Ω', vychozi: '1G', urovne: ['realna', 'dil'] },
    { id: 'minusZem', nazev: 'Mínus = zem (GND)', jednotka: '', vychozi: 'ne', volby: ['ano', 'ne'], text: true, popis: 'Záporný vývod je zem obvodu (uzel 0), značka země není potřeba. Zapnuté u prvního zdroje v obvodu.' },
  ],
  vodiveDC: [],
  zdrojProudu: [0, 1],
  urovne: ['idealni', 'realna'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, this);
    const jm = spiceJmeno('I', s.ref);
    const [p, n] = s.piny;
    // SPICE: I n+ n- teče z n+ přes zdroj do n-. Chceme, aby proud vytékal z pinu "+" do obvodu.
    const radky = [`${jm} ${n} ${p} ${zapisZdroje(s, this)}`];
    if (u !== 'idealni') {
      const ri = zkusParsovat(hodnota(s, this, 'ri')) ?? 0;
      if (ri > 0) radky.push(`R_${jm}_i ${p} ${n} ${formatujSpice(ri)}`);
    }
    return { radky, proud: `-@${jm.toLowerCase()}[current]` };
  },
};

const zem: DefiniceSoucastky = {
  typ: 'zem',
  nazev: 'Zem',
  kategorie: 'zdroje',
  predpona: 'GND',
  piny: [{ id: '0', nazev: 'zem' }],
  parametry: [],
  vodiveDC: [],
  urovne: ['idealni', 'realna', 'dil'],
  generuj() {
    return { radky: [] };
  },
};

const port: DefiniceSoucastky = {
  typ: 'port',
  nazev: 'Port bloku',
  kategorie: 'ostatni',
  predpona: 'P',
  hlavni: 'nazev',
  piny: [{ id: 'p', nazev: 'port' }],
  parametry: [
    { id: 'nazev', nazev: 'Jméno portu', jednotka: '', vychozi: 'IN', text: true },
    { id: 'smer', nazev: 'Směr', jednotka: '', vychozi: 'vstup', volby: ['vstup', 'vystup', 'obousmerny', 'napajeni', 'zem'], text: true },
  ],
  vodiveDC: [],
  urovne: ['idealni', 'realna', 'dil'],
  generuj() {
    return { radky: [] };
  },
};

/** Řízené zdroje E (napětím řízený zdroj napětí) a G (napětím řízený zdroj proudu). */
const zdrojE: DefiniceSoucastky = {
  typ: 'zdroj_e',
  nazev: 'Napětím řízený zdroj napětí',
  kategorie: 'zdroje',
  predpona: 'E',
  hlavni: 'zesileni',
  piny: [
    { id: '+', nazev: '+' },
    { id: '-', nazev: '−' },
    { id: 'r+', nazev: 'řízení +' },
    { id: 'r-', nazev: 'řízení −' },
  ],
  parametry: [{ id: 'zesileni', nazev: 'Zesílení', jednotka: 'V/V', vychozi: '10' }],
  vodiveDC: [[0, 1]],
  zdrojNapeti: [0, 1],
  urovne: ['idealni'],
  generuj(s) {
    const jm = spiceJmeno('E', s.ref);
    return { radky: [`${jm} ${s.piny[0]} ${s.piny[1]} ${s.piny[2]} ${s.piny[3]} ${sp(hodnota(s, this, 'zesileni'))}`], proud: `i(${jm.toLowerCase()})` };
  },
};

const zdrojG: DefiniceSoucastky = {
  typ: 'zdroj_g',
  nazev: 'Napětím řízený zdroj proudu',
  kategorie: 'zdroje',
  predpona: 'G',
  hlavni: 'strmost',
  piny: [
    { id: '+', nazev: 'výstup' },
    { id: '-', nazev: 'vstup' },
    { id: 'r+', nazev: 'řízení +' },
    { id: 'r-', nazev: 'řízení −' },
  ],
  parametry: [{ id: 'strmost', nazev: 'Strmost', jednotka: 'S', vychozi: '1m' }],
  vodiveDC: [],
  zdrojProudu: [0, 1],
  urovne: ['idealni'],
  generuj(s) {
    const jm = spiceJmeno('G', s.ref);
    return { radky: [`${jm} ${s.piny[1]} ${s.piny[0]} ${s.piny[2]} ${s.piny[3]} ${sp(hodnota(s, this, 'strmost'))}`] };
  },
};

// ------------------------------------------------------------------ polovodiče

/** Ideální dioda: prahový model (zdroj U_F v sérii s téměř ideální diodou). */
function idealniDioda(s: Soucastka, ctx: KontextNetlistu, uf: string, uz?: string): VystupGenerovani {
  const jm = spiceJmeno('D', s.ref);
  const [a, k] = s.piny;
  pridejModel(ctx, 'NICS_DIDEAL', '.model NICS_DIDEAL D(IS=1e-12 N=0.05 RS=1m)');
  const x = vnitrniUzel(s.ref, 'f');
  const radky = [`V_${jm}_f ${a} ${x} DC ${sp(uf)}`, `${jm} ${x} ${k} NICS_DIDEAL`];
  if (uz) {
    // závěrná větev Zenerovy diody: vede při U_KA > U_Z
    const y = vnitrniUzel(s.ref, 'z');
    radky.push(`V_${jm}_z ${k} ${y} DC ${sp(uz)}`, `${jm}_z ${y} ${a} NICS_DIDEAL`);
    return { radky, proud: `i(v_${jm.toLowerCase()}_f)`, vektory: { zener: `i(v_${jm.toLowerCase()}_z)` } };
  }
  return { radky, proud: `i(v_${jm.toLowerCase()}_f)` };
}

function diodaZModelu(s: Soucastka, ctx: KontextNetlistu, jmenoModelu: string, definice: string): VystupGenerovani {
  const jm = spiceJmeno('D', s.ref);
  pridejModel(ctx, jmenoModelu, definice);
  return { radky: [`${jm} ${s.piny[0]} ${s.piny[1]} ${jmenoModelu}`], proud: `@${jm.toLowerCase()}[id]` };
}

function modelDilu(s: Soucastka, ctx: KontextNetlistu, ocekavanyTyp: string): { jmeno: string; definice?: string; soubor?: string; subckt?: string } | undefined {
  const d = dilSoucastky(s, ctx);
  if (!d) return undefined;
  if (!d.model) {
    ctx.hlaseni.push({ uroven: 'upozorneni', kod: 'dil-bez-modelu', zprava: `Díl ${d.mpn} u ${s.ref} nemá SPICE model. Použije se reálný obecný model.`, ref: [s.ref] });
    return undefined;
  }
  if (d.typ !== ocekavanyTyp) {
    ctx.hlaseni.push({ uroven: 'chyba', kod: 'dil-spatny-typ', zprava: `Díl ${d.mpn} (${d.typ}) nelze přiřadit součástce ${s.ref} typu ${ocekavanyTyp}.`, ref: [s.ref] });
    return undefined;
  }
  if (d.model.soubor) ctx.include.add(d.model.soubor);
  return { jmeno: d.model.jmeno, definice: d.model.definice, soubor: d.model.soubor, subckt: d.model.subckt };
}

const dioda: DefiniceSoucastky = {
  typ: 'dioda',
  nazev: 'Dioda',
  kategorie: 'polovodice',
  predpona: 'D',
  piny: [
    { id: 'A', nazev: 'anoda' },
    { id: 'K', nazev: 'katoda' },
  ],
  parametry: [
    { id: 'uf', nazev: 'Prahové napětí U_F', jednotka: 'V', vychozi: '0.7', urovne: ['idealni'] },
    { id: 'is', nazev: 'Saturační proud I_S', jednotka: 'A', vychozi: '2.52n', urovne: ['realna'] },
    { id: 'n', nazev: 'Emisní koeficient n', jednotka: '', vychozi: '1.752', urovne: ['realna'] },
    { id: 'rs', nazev: 'Sériový odpor R_S', jednotka: 'Ω', vychozi: '0.568', urovne: ['realna'] },
    { id: 'cjo', nazev: 'Kapacita přechodu C_J0', jednotka: 'F', vychozi: '4p', urovne: ['realna'] },
    { id: 'tt', nazev: 'Doba průletu', jednotka: 's', vychozi: '20n', urovne: ['realna'] },
    { id: 'bv', nazev: 'Průrazné napětí', jednotka: 'V', vychozi: '100', urovne: ['realna'] },
    { id: 'imax', nazev: 'Max. proud', jednotka: 'A', vychozi: '200m', urovne: ['realna', 'dil'] },
  ],
  vodiveDC: [[0, 1]],
  urovne: ['idealni', 'realna', 'dil'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, this);
    if (u === 'idealni') return idealniDioda(s, ctx, hodnota(s, this, 'uf'));
    if (u === 'dil') {
      const m = modelDilu(s, ctx, 'dioda');
      if (m?.definice) return diodaZModelu(s, ctx, m.jmeno, m.definice);
      if (m?.soubor) return { radky: [`${spiceJmeno('D', s.ref)} ${s.piny[0]} ${s.piny[1]} ${m.jmeno}`], proud: `@${spiceJmeno('D', s.ref).toLowerCase()}[id]` };
    }
    const p = parametryModelu({
      IS: hodnota(s, this, 'is'),
      N: hodnota(s, this, 'n'),
      RS: hodnota(s, this, 'rs'),
      CJO: hodnota(s, this, 'cjo'),
      TT: hodnota(s, this, 'tt'),
      BV: hodnota(s, this, 'bv'),
      IBV: '100u',
    });
    const jmenoModelu = `NICS_D_${s.ref.replace(/\W/g, '_')}`;
    return diodaZModelu(s, ctx, jmenoModelu, `.model ${jmenoModelu} D(${p})`);
  },
};

const zenerova: DefiniceSoucastky = {
  ...dioda,
  typ: 'zenerova_dioda',
  nazev: 'Zenerova dioda',
  parametry: [
    { id: 'uz', nazev: 'Zenerovo napětí U_Z', jednotka: 'V', vychozi: '5.1' },
    { id: 'uf', nazev: 'Prahové napětí U_F', jednotka: 'V', vychozi: '0.7', urovne: ['idealni'] },
    { id: 'rz', nazev: 'Dynamický odpor r_Z', jednotka: 'Ω', vychozi: '10', urovne: ['realna'] },
    { id: 'is', nazev: 'Saturační proud I_S', jednotka: 'A', vychozi: '1n', urovne: ['realna'] },
    { id: 'pmax', nazev: 'Max. výkon', jednotka: 'W', vychozi: '0.5', urovne: ['realna', 'dil'] },
  ],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, zenerova);
    if (u === 'idealni') return idealniDioda(s, ctx, hodnota(s, zenerova, 'uf'), hodnota(s, zenerova, 'uz'));
    if (u === 'dil') {
      const m = modelDilu(s, ctx, 'zenerova_dioda');
      if (m?.definice) return diodaZModelu(s, ctx, m.jmeno, m.definice);
    }
    const uz = parsujHodnotu(hodnota(s, zenerova, 'uz'));
    const jmenoModelu = `NICS_DZ_${s.ref.replace(/\W/g, '_')}`;
    const p = parametryModelu({ IS: hodnota(s, zenerova, 'is'), N: '1', RS: hodnota(s, zenerova, 'rz'), BV: formatujSpice(uz), IBV: '5m', CJO: '50p' });
    return diodaZModelu(s, ctx, jmenoModelu, `.model ${jmenoModelu} D(${p})`);
  },
};

const led: DefiniceSoucastky = {
  ...dioda,
  typ: 'led',
  nazev: 'LED',
  parametry: [
    { id: 'barva', nazev: 'Barva', jednotka: '', vychozi: 'červená', volby: ['červená', 'zelená', 'žlutá', 'modrá', 'bílá'], text: true },
    { id: 'uf', nazev: 'Prahové napětí U_F', jednotka: 'V', vychozi: '1.8', urovne: ['idealni'] },
    { id: 'is', nazev: 'Saturační proud I_S', jednotka: 'A', vychozi: '1e-19', urovne: ['realna'] },
    { id: 'n', nazev: 'Emisní koeficient n', jednotka: '', vychozi: '1.8', urovne: ['realna'] },
    { id: 'rs', nazev: 'Sériový odpor R_S', jednotka: 'Ω', vychozi: '2', urovne: ['realna'] },
    { id: 'imax', nazev: 'Max. proud', jednotka: 'A', vychozi: '20m', urovne: ['realna', 'dil'] },
    { id: 'svit', nazev: 'Proud pro plný svit', jednotka: 'A', vychozi: '10m' },
  ],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, led);
    if (u === 'idealni') return idealniDioda(s, ctx, hodnota(s, led, 'uf'));
    if (u === 'dil') {
      const m = modelDilu(s, ctx, 'led');
      if (m?.definice) return diodaZModelu(s, ctx, m.jmeno, m.definice);
    }
    const jmenoModelu = `NICS_LED_${s.ref.replace(/\W/g, '_')}`;
    const p = parametryModelu({ IS: hodnota(s, led, 'is'), N: hodnota(s, led, 'n'), RS: hodnota(s, led, 'rs'), CJO: '20p', BV: '5', IBV: '10u' });
    return diodaZModelu(s, ctx, jmenoModelu, `.model ${jmenoModelu} D(${p})`);
  },
};

function bjt(typ: 'npn' | 'pnp'): DefiniceSoucastky {
  const def: DefiniceSoucastky = {
    typ: `bjt_${typ}`,
    nazev: `Tranzistor ${typ.toUpperCase()}`,
    kategorie: 'polovodice',
    predpona: 'Q',
    piny: [
      { id: 'C', nazev: 'kolektor' },
      { id: 'B', nazev: 'báze' },
      { id: 'E', nazev: 'emitor' },
    ],
    parametry: [
      { id: 'bf', nazev: 'Proudový zesilovací činitel β', jednotka: '', vychozi: '100' },
      { id: 'is', nazev: 'Saturační proud I_S', jednotka: 'A', vychozi: '1e-14', urovne: ['realna'] },
      { id: 'vaf', nazev: 'Earlyho napětí', jednotka: 'V', vychozi: '100', urovne: ['realna'] },
      { id: 'cje', nazev: 'Kapacita B-E', jednotka: 'F', vychozi: '10p', urovne: ['realna'] },
      { id: 'cjc', nazev: 'Kapacita B-C', jednotka: 'F', vychozi: '5p', urovne: ['realna'] },
      { id: 'tf', nazev: 'Doba průletu', jednotka: 's', vychozi: '0.5n', urovne: ['realna'] },
      { id: 'pmax', nazev: 'Max. výkon', jednotka: 'W', vychozi: '0.5', urovne: ['realna', 'dil'] },
    ],
    vodiveDC: [
      [0, 2],
      [1, 2],
      [0, 1],
    ],
    urovne: ['idealni', 'realna', 'dil'],
    generuj(s, ctx) {
      const u = urovenSoucastky(s, ctx, def);
      const jm = spiceJmeno('Q', s.ref);
      const [c, b, e] = s.piny;
      const proud = `@${jm.toLowerCase()}[ic]`;
      if (u === 'dil') {
        const m = modelDilu(s, ctx, def.typ);
        if (m?.definice) {
          pridejModel(ctx, m.jmeno, m.definice);
          return { radky: [`${jm} ${c} ${b} ${e} ${m.jmeno}`], proud };
        }
        if (m?.soubor) return { radky: [`${jm} ${c} ${b} ${e} ${m.jmeno}`], proud };
      }
      const jmenoModelu = `NICS_Q${typ.toUpperCase()}_${s.ref.replace(/\W/g, '_')}`;
      const zaklad = { BF: hodnota(s, def, 'bf') };
      const p =
        u === 'idealni'
          ? parametryModelu({ ...zaklad, IS: '1e-14' })
          : parametryModelu({ ...zaklad, IS: hodnota(s, def, 'is'), VAF: hodnota(s, def, 'vaf'), CJE: hodnota(s, def, 'cje'), CJC: hodnota(s, def, 'cjc'), TF: hodnota(s, def, 'tf'), RB: '10', RC: '1', RE: '0.5' });
      pridejModel(ctx, jmenoModelu, `.model ${jmenoModelu} ${typ.toUpperCase()}(${p})`);
      return { radky: [`${jm} ${c} ${b} ${e} ${jmenoModelu}`], proud };
    },
  };
  return def;
}

function mosfet(typ: 'n' | 'p'): DefiniceSoucastky {
  const def: DefiniceSoucastky = {
    typ: `mosfet_${typ}`,
    nazev: `MOSFET s kanálem ${typ.toUpperCase()}`,
    kategorie: 'polovodice',
    predpona: 'M',
    piny: [
      { id: 'D', nazev: 'drain' },
      { id: 'G', nazev: 'gate' },
      { id: 'S', nazev: 'source' },
    ],
    parametry: [
      { id: 'vto', nazev: 'Prahové napětí U_GS(th)', jednotka: 'V', vychozi: typ === 'n' ? '2' : '-2' },
      { id: 'kp', nazev: 'Převodní parametr K_P', jednotka: 'A/V²', vychozi: '100m' },
      { id: 'lambda', nazev: 'Modulace délky kanálu λ', jednotka: '1/V', vychozi: '0.01', urovne: ['realna'] },
      { id: 'cgso', nazev: 'Kapacita G-S', jednotka: 'F', vychozi: '50p', urovne: ['realna'] },
      { id: 'cgdo', nazev: 'Kapacita G-D', jednotka: 'F', vychozi: '10p', urovne: ['realna'] },
      { id: 'rd', nazev: 'Odpor drainu', jednotka: 'Ω', vychozi: '0.1', urovne: ['realna'] },
    ],
    vodiveDC: [[0, 2]],
    urovne: ['idealni', 'realna', 'dil'],
    generuj(s, ctx) {
      const u = urovenSoucastky(s, ctx, def);
      const jm = spiceJmeno('M', s.ref);
      const [d, g, src] = s.piny;
      const proud = `@${jm.toLowerCase()}[id]`;
      if (u === 'dil') {
        const m = modelDilu(s, ctx, def.typ);
        if (m?.definice) {
          pridejModel(ctx, m.jmeno, m.definice);
          return { radky: [`${jm} ${d} ${g} ${src} ${src} ${m.jmeno}`], proud };
        }
      }
      const jmenoModelu = `NICS_M${typ.toUpperCase()}_${s.ref.replace(/\W/g, '_')}`;
      const zaklad = { LEVEL: '1', VTO: hodnota(s, def, 'vto'), KP: hodnota(s, def, 'kp') };
      const p =
        u === 'idealni'
          ? parametryModelu(zaklad)
          : parametryModelu({ ...zaklad, LAMBDA: hodnota(s, def, 'lambda'), CGSO: hodnota(s, def, 'cgso'), CGDO: hodnota(s, def, 'cgdo'), RD: hodnota(s, def, 'rd'), RS: '0.05' });
      pridejModel(ctx, jmenoModelu, `.model ${jmenoModelu} ${typ.toUpperCase()}MOS(${p})`);
      // L=W=1 → K_P se uplatní přímo; rovnice: I_D = K_P/2 · (U_GS − U_th)²
      return { radky: [`${jm} ${d} ${g} ${src} ${src} ${jmenoModelu} L=1 W=1`], proud };
    },
  };
  return def;
}

// ------------------------------------------------------------------ operační zesilovač

export interface ParametryOZ {
  a0: number;
  gbw: number;
  sr: number;
  rin: number;
  rout: number;
  vos: number;
  /** odstup výstupu od napájení nahoře a dole */
  rezervaH: number;
  rezervaL: number;
  iq: number;
}

/** Behaviorální model reálného OZ: zesílení, GBW (jeden pól), rychlost přeběhu, saturace, R_vst, R_výst, offset. */
export function makromodelOZ(jm: string, piny: { inp: string; inn: string; out: string; vcc: string; vee: string }, p: ParametryOZ, ref: string): string[] {
  const n1 = vnitrniUzel(ref, 'n1');
  const ni = vnitrniUzel(ref, 'vos');
  const n2 = vnitrniUzel(ref, 'n2');
  const R1 = 1e6;
  const fp = p.gbw / p.a0;
  const C1 = 1 / (2 * Math.PI * R1 * fp);
  const gm = p.a0 / R1;
  const imax = p.sr * C1;
  const f = formatujSpice;
  return [
    `V_${jm}_os ${piny.inp} ${ni} DC ${f(p.vos)}`,
    `R_${jm}_in ${ni} ${piny.inn} ${f(p.rin)}`,
    // transkonduktanční stupeň s omezeným proudem = rychlost přeběhu
    `B_${jm}_gm 0 ${n1} I=min(max(${f(gm)}*(V(${ni})-V(${piny.inn})),-${f(imax)}),${f(imax)})`,
    `R_${jm}_1 ${n1} 0 ${f(R1)}`,
    `C_${jm}_1 ${n1} 0 ${f(C1)}`,
    // omezení výstupu napájecím napětím
    `B_${jm}_out ${n2} 0 V=min(max(V(${n1}),V(${piny.vee})+${f(p.rezervaL)}),V(${piny.vcc})-${f(p.rezervaH)})`,
    `R_${jm}_out ${n2} ${piny.out} ${f(p.rout)}`,
    `I_${jm}_q ${piny.vcc} ${piny.vee} DC ${f(p.iq)}`,
  ];
}

const VYCHOZI_OZ: Record<string, string> = { a0: '100k', gbw: '1Meg', sr: '0.5Meg', rin: '2Meg', rout: '75', vos: '1m', rezervaH: '1.5', rezervaL: '1.5', iq: '1m' };

export const oz: DefiniceSoucastky = {
  typ: 'oz',
  nazev: 'Operační zesilovač',
  kategorie: 'oz',
  predpona: 'U',
  piny: [
    { id: '+', nazev: 'neinvertující vstup' },
    { id: '-', nazev: 'invertující vstup' },
    { id: 'OUT', nazev: 'výstup' },
    { id: 'VCC', nazev: 'napájení +', volitelny: true },
    { id: 'VEE', nazev: 'napájení −', volitelny: true },
  ],
  parametry: [
    { id: 'a', nazev: 'Zesílení (ideální)', jednotka: 'V/V', vychozi: '1G', urovne: ['idealni'] },
    { id: 'a0', nazev: 'Zesílení naprázdno A₀', jednotka: 'V/V', vychozi: VYCHOZI_OZ.a0, urovne: ['realna'] },
    { id: 'gbw', nazev: 'Tranzitní kmitočet GBW', jednotka: 'Hz', vychozi: VYCHOZI_OZ.gbw, urovne: ['realna'] },
    { id: 'sr', nazev: 'Rychlost přeběhu SR', jednotka: 'V/s', vychozi: VYCHOZI_OZ.sr, urovne: ['realna'] },
    { id: 'rin', nazev: 'Vstupní odpor', jednotka: 'Ω', vychozi: VYCHOZI_OZ.rin, urovne: ['realna'] },
    { id: 'rout', nazev: 'Výstupní odpor', jednotka: 'Ω', vychozi: VYCHOZI_OZ.rout, urovne: ['realna'] },
    { id: 'vos', nazev: 'Vstupní napěťová nesymetrie', jednotka: 'V', vychozi: VYCHOZI_OZ.vos, urovne: ['realna'] },
    { id: 'rezervaH', nazev: 'Odstup výstupu od +U', jednotka: 'V', vychozi: VYCHOZI_OZ.rezervaH, urovne: ['realna'] },
    { id: 'rezervaL', nazev: 'Odstup výstupu od −U', jednotka: 'V', vychozi: VYCHOZI_OZ.rezervaL, urovne: ['realna'] },
    { id: 'iq', nazev: 'Klidový proud', jednotka: 'A', vychozi: VYCHOZI_OZ.iq, urovne: ['realna'] },
    { id: 'iomax', nazev: 'Max. výstupní proud', jednotka: 'A', vychozi: '20m', urovne: ['realna', 'dil'] },
  ],
  vodiveDC: [],
  urovne: ['idealni', 'realna', 'dil'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, oz);
    const jm = spiceJmeno('X', s.ref).replace(/^X/, '');
    const [inp, inn, out, vcc, vee] = s.piny;
    if (u === 'idealni') {
      // ideální OZ: A = 10⁹, nekonečný vstupní odpor (pomocné vodivosti 1 TΩ proti plovoucím uzlům)
      return {
        radky: [`E_${jm} ${out} 0 ${inp} ${inn} ${sp(hodnota(s, oz, 'a'))}`, `R_${jm}_p ${inp} 0 1T`, `R_${jm}_n ${inn} 0 1T`],
        proud: `i(e_${jm.toLowerCase()})`,
      };
    }
    if (!vcc || !vee || vcc === '' || vee === '') {
      ctx.hlaseni.push({
        uroven: 'chyba',
        kod: 'oz-bez-napajeni',
        zprava: `Reálný OZ ${s.ref} potřebuje připojené napájení (VCC a VEE).`,
        reseni: 'Připoj napájecí piny, nebo přepni OZ na ideální úroveň.',
        ref: [s.ref],
      });
      return { radky: [] };
    }
    let p: Record<string, string> = {};
    if (u === 'dil') {
      const d = dilSoucastky(s, ctx);
      if (d?.model?.subckt && d.model.soubor) {
        // model výrobce: pořadí pinů podle dílu
        const poradi = d.model.poradiPinu ?? ['+', '-', 'VCC', 'VEE', 'OUT'];
        const mapa: Record<string, string> = { '+': inp, '-': inn, OUT: out, VCC: vcc, VEE: vee };
        ctx.include.add(d.model.soubor);
        return { radky: [`X${jm} ${poradi.map((x) => mapa[x]).join(' ')} ${d.model.subckt}`] };
      }
      if (d?.parametry) p = d.parametry;
    }
    const cti = (id: string) => parsujHodnotu(p[id] ?? hodnota(s, oz, id));
    const radky = makromodelOZ(
      jm,
      { inp, inn, out, vcc, vee },
      { a0: cti('a0'), gbw: cti('gbw'), sr: cti('sr'), rin: cti('rin'), rout: cti('rout'), vos: cti('vos'), rezervaH: cti('rezervaH'), rezervaL: cti('rezervaL'), iq: cti('iq') },
      s.ref,
    );
    return { radky, proud: `@r_${jm.toLowerCase()}_out[i]` };
  },
};

// ------------------------------------------------------------------ logika (XSPICE)

export interface LogickaRodina {
  id: string;
  nazev: string;
  vcc: number;
  /** prahy vstupu: pod in_low = L, nad in_high = H */
  vil: number;
  vih: number;
  /** výstupní úrovně */
  vol: number;
  voh: number;
  tpd: number;
  tr: number;
  rout: number;
}

export const LOGICKE_RODINY: Record<string, LogickaRodina> = {
  HC: { id: 'HC', nazev: '74HC (CMOS, 5 V)', vcc: 5, vil: 1.35, vih: 3.15, vol: 0, voh: 5, tpd: 10e-9, tr: 6e-9, rout: 50 },
  HCT: { id: 'HCT', nazev: '74HCT (TTL vstupy, 5 V)', vcc: 5, vil: 0.8, vih: 2.0, vol: 0, voh: 5, tpd: 12e-9, tr: 6e-9, rout: 50 },
  LVC: { id: 'LVC', nazev: '74LVC (3,3 V)', vcc: 3.3, vil: 0.8, vih: 2.0, vol: 0, voh: 3.3, tpd: 4e-9, tr: 2e-9, rout: 25 },
};

function rodinaSoucastky(s: Soucastka): LogickaRodina {
  return LOGICKE_RODINY[s.hodnoty.rodina ?? 'HC'] ?? LOGICKE_RODINY.HC;
}

/** Převodníky analog → logika a logika → analog pro danou rodinu. */
function prevodniky(ctx: KontextNetlistu, r: LogickaRodina, idealni: boolean): { adc: string; dac: string } {
  const f = formatujSpice;
  const adc = `NICS_ADC_${r.id}`;
  const dac = `NICS_DAC_${r.id}`;
  pridejModel(ctx, adc, `.model ${adc} adc_bridge(in_low=${f(r.vil)} in_high=${f(r.vih)})`);
  pridejModel(ctx, dac, `.model ${dac} dac_bridge(out_low=${f(r.vol)} out_high=${f(r.voh)} out_undef=${f((r.vol + r.voh) / 2)} t_rise=${f(r.tr)} t_fall=${f(r.tr)})`);
  void idealni;
  return { adc, dac };
}

function hradlo(id: string, nazev: string, xspice: string, vstupu: number): DefiniceSoucastky {
  const piny: DefinicePinu[] = [];
  for (let i = 0; i < vstupu; i++) piny.push({ id: String.fromCharCode(65 + i), nazev: `vstup ${String.fromCharCode(65 + i)}`, logika: 'vstup' });
  piny.push({ id: 'Y', nazev: 'výstup', logika: 'vystup' });
  const def: DefiniceSoucastky = {
    typ: id,
    nazev,
    kategorie: 'logika',
    predpona: 'U',
    logicka: true,
    piny,
    parametry: [
      { id: 'rodina', nazev: 'Logická rodina', jednotka: '', vychozi: 'HC', volby: Object.keys(LOGICKE_RODINY), text: true },
      { id: 'tpd', nazev: 'Zpoždění', jednotka: 's', vychozi: '', popis: 'prázdné = podle rodiny' },
    ],
    vodiveDC: [],
    urovne: ['idealni', 'realna', 'dil'],
    generuj(s, ctx) {
      const u = urovenSoucastky(s, ctx, def);
      const r = rodinaSoucastky(s);
      const { adc, dac } = prevodniky(ctx, r, u === 'idealni');
      const jm = s.ref.replace(/\W/g, '_');
      const tpd = zkusParsovat(s.hodnoty.tpd) ?? (u === 'idealni' ? 1e-9 : r.tpd);
      const mod = `NICS_${xspice.toUpperCase()}_${formatujSpice(tpd).replace(/\W/g, '_')}`;
      pridejModel(ctx, mod, `.model ${mod} ${xspice}(rise_delay=${formatujSpice(tpd)} fall_delay=${formatujSpice(tpd)})`);
      const vstupy = s.piny.slice(0, vstupu);
      const dv = vstupy.map((_, i) => vnitrniUzel(s.ref, `d${i}`));
      const dy = vnitrniUzel(s.ref, 'dy');
      const radky = [`A_${jm}_adc [${vstupy.join(' ')}] [${dv.join(' ')}] ${adc}`];
      const vstupText = xspice === 'd_inverter' || xspice === 'd_buffer' ? dv[0] : `[${dv.join(' ')}]`;
      radky.push(`A_${jm} ${vstupText} ${dy} ${mod}`);
      const out = s.piny[vstupu];
      if (u === 'idealni') {
        radky.push(`A_${jm}_dac [${dy}] [${out}] ${dac}`);
      } else {
        const ao = vnitrniUzel(s.ref, 'ao');
        radky.push(`A_${jm}_dac [${dy}] [${ao}] ${dac}`, `R_${jm}_out ${ao} ${out} ${formatujSpice(r.rout)}`);
      }
      return { radky };
    },
  };
  return def;
}

const schmittInvertor: DefiniceSoucastky = {
  typ: 'schmitt_invertor',
  nazev: 'Invertor se Schmittovým klopným obvodem (74HC14)',
  kategorie: 'logika',
  predpona: 'U',
  logicka: true,
  piny: [
    { id: 'A', nazev: 'vstup', logika: 'vstup' },
    { id: 'Y', nazev: 'výstup', logika: 'vystup' },
  ],
  parametry: [
    { id: 'rodina', nazev: 'Logická rodina', jednotka: '', vychozi: 'HC', volby: Object.keys(LOGICKE_RODINY), text: true },
    { id: 'vtp', nazev: 'Horní překlápěcí úroveň U_T+', jednotka: 'V', vychozi: '2.7' },
    { id: 'vtn', nazev: 'Dolní překlápěcí úroveň U_T−', jednotka: 'V', vychozi: '1.8' },
  ],
  vodiveDC: [],
  urovne: ['idealni', 'realna', 'dil'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, schmittInvertor);
    const r = rodinaSoucastky(s);
    const vtp = parsujHodnotu(hodnota(s, schmittInvertor, 'vtp'));
    const vtn = parsujHodnotu(hodnota(s, schmittInvertor, 'vtn'));
    const jm = s.ref.replace(/\W/g, '_');
    const f = formatujSpice;
    // analogový model s hysterezí (XSPICE "hyst"), výstup invertovaný
    const stred = (vtp + vtn) / 2;
    const mod = `NICS_HYST_${jm}`;
    pridejModel(
      ctx,
      mod,
      `.model ${mod} hyst(in_low=${f(stred - 0.01)} in_high=${f(stred + 0.01)} hyst=${f((vtp - vtn) / 2)} out_lower_limit=${f(r.voh)} out_upper_limit=${f(r.vol)} fraction=FALSE input_domain=0.01)`,
    );
    const [a, y] = s.piny;
    if (u === 'idealni') return { radky: [`A_${jm} ${a} ${y} ${mod}`] };
    const ao = vnitrniUzel(s.ref, 'ao');
    return { radky: [`A_${jm} ${a} ${ao} ${mod}`, `R_${jm}_out ${ao} ${y} ${f(r.rout)}`, `C_${jm}_in ${a} 0 3.5p`] };
  },
};

const klopnyD: DefiniceSoucastky = {
  typ: 'klopny_d',
  nazev: 'Klopný obvod D (74HC74)',
  kategorie: 'logika',
  predpona: 'U',
  logicka: true,
  piny: [
    { id: 'D', nazev: 'data', logika: 'vstup' },
    { id: 'CLK', nazev: 'hodiny', logika: 'vstup' },
    { id: 'Q', nazev: 'Q', logika: 'vystup' },
    { id: 'NQ', nazev: 'Q negované', logika: 'vystup', volitelny: true },
  ],
  parametry: [{ id: 'rodina', nazev: 'Logická rodina', jednotka: '', vychozi: 'HC', volby: Object.keys(LOGICKE_RODINY), text: true }],
  vodiveDC: [],
  urovne: ['idealni', 'realna', 'dil'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, klopnyD);
    const r = rodinaSoucastky(s);
    const { adc, dac } = prevodniky(ctx, r, u === 'idealni');
    const jm = s.ref.replace(/\W/g, '_');
    const tpd = u === 'idealni' ? 1e-9 : r.tpd;
    const mod = `NICS_DFF_${formatujSpice(tpd).replace(/\W/g, '_')}`;
    pridejModel(ctx, mod, `.model ${mod} d_dff(clk_delay=${formatujSpice(tpd)} set_delay=${formatujSpice(tpd)} reset_delay=${formatujSpice(tpd)})`);
    const [d, clk, q, nq] = s.piny;
    const dd = vnitrniUzel(s.ref, 'dd');
    const dc = vnitrniUzel(s.ref, 'dclk');
    const dq = vnitrniUzel(s.ref, 'dq');
    const dnq = vnitrniUzel(s.ref, 'dnq');
    const radky = [`A_${jm}_adc [${d} ${clk}] [${dd} ${dc}] ${adc}`, `A_${jm} ${dd} ${dc} NULL NULL ${dq} ${dnq} ${mod}`];
    const vystupy = nq ? [dq, dnq] : [dq];
    const analog = nq ? [q, nq] : [q];
    radky.push(`A_${jm}_dac [${vystupy.join(' ')}] [${analog.join(' ')}] ${dac}`);
    return { radky };
  },
};

// ------------------------------------------------------------------ přístroje

const voltmetr: DefiniceSoucastky = {
  typ: 'voltmetr',
  nazev: 'Voltmetr',
  kategorie: 'pristroje',
  predpona: 'VM',
  pristroj: true,
  piny: [
    { id: '+', nazev: '+' },
    { id: '-', nazev: 'COM' },
  ],
  parametry: [
    { id: 'rvst', nazev: 'Vstupní odpor', jednotka: 'Ω', vychozi: '10Meg', urovne: ['realna', 'dil'] },
    { id: 'rezim', nazev: 'Režim', jednotka: '', vychozi: 'DC', volby: ['DC', 'AC'], text: true },
  ],
  vodiveDC: [],
  urovne: ['idealni', 'realna'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, voltmetr);
    if (u === 'idealni') return { radky: [] };
    const jm = spiceJmeno('R', s.ref);
    // proud voltmetrem (reálný vstupní odpor): pro šipky a rozložení proudů do vodičů
    return { radky: [`${jm} ${s.piny[0]} ${s.piny[1]} ${sp(hodnota(s, voltmetr, 'rvst'))}`], proud: `@${jm.toLowerCase()}[i]` };
  },
};

const ampermetr: DefiniceSoucastky = {
  typ: 'ampermetr',
  nazev: 'Ampérmetr',
  kategorie: 'pristroje',
  predpona: 'AM',
  pristroj: true,
  piny: [
    { id: '+', nazev: '+ (vstup proudu)' },
    { id: '-', nazev: 'COM' },
  ],
  parametry: [
    { id: 'rbocnik', nazev: 'Vnitřní odpor (bočník)', jednotka: 'Ω', vychozi: '1', urovne: ['realna', 'dil'] },
    { id: 'rezim', nazev: 'Režim', jednotka: '', vychozi: 'DC', volby: ['DC', 'AC'], text: true },
  ],
  vodiveDC: [[0, 1]],
  zdrojNapeti: [0, 1],
  urovne: ['idealni', 'realna'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, ampermetr);
    const jm = spiceJmeno('V', s.ref);
    if (u === 'idealni') return { radky: [`${jm} ${s.piny[0]} ${s.piny[1]} DC 0`], proud: `i(${jm.toLowerCase()})` };
    const x = vnitrniUzel(s.ref, 'sh');
    return { radky: [`${jm} ${s.piny[0]} ${x} DC 0`, `R_${jm}_sh ${x} ${s.piny[1]} ${sp(hodnota(s, ampermetr, 'rbocnik'))}`], proud: `i(${jm.toLowerCase()})` };
  },
};

const sondaOsciloskopu: DefiniceSoucastky = {
  typ: 'sonda_osc',
  nazev: 'Sonda osciloskopu',
  kategorie: 'pristroje',
  predpona: 'CH',
  pristroj: true,
  piny: [
    { id: 'S', nazev: 'hrot' },
    { id: 'G', nazev: 'zem sondy' },
  ],
  parametry: [
    { id: 'kanal', nazev: 'Kanál', jednotka: '', vychozi: '1', volby: ['1', '2', '3', '4'], text: true },
    { id: 'sonda', nazev: 'Sonda', jednotka: '', vychozi: '1x', volby: ['1x', '10x'], text: true },
    { id: 'rvst', nazev: 'Vstupní odpor osciloskopu', jednotka: 'Ω', vychozi: '1Meg', urovne: ['realna'] },
    { id: 'cvst', nazev: 'Vstupní kapacita osciloskopu', jednotka: 'F', vychozi: '20p', urovne: ['realna'] },
    { id: 'ckabel', nazev: 'Kapacita kabelu sondy', jednotka: 'F', vychozi: '80p', urovne: ['realna'] },
  ],
  vodiveDC: [],
  urovne: ['idealni', 'realna'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, sondaOsciloskopu);
    if (u === 'idealni') return { radky: [] };
    const jm = s.ref.replace(/\W/g, '_');
    const [hrot, z] = s.piny;
    const R = parsujHodnotu(hodnota(s, sondaOsciloskopu, 'rvst'));
    const C = parsujHodnotu(hodnota(s, sondaOsciloskopu, 'cvst')) + parsujHodnotu(hodnota(s, sondaOsciloskopu, 'ckabel'));
    if (hodnota(s, sondaOsciloskopu, 'sonda') === '10x') {
      // kompenzovaná sonda 10:1 – R_s = 9 R, C_s = C / 9 (R_s C_s = R C)
      const x = vnitrniUzel(s.ref, 'vst');
      return {
        radky: [`R_${jm}_s ${hrot} ${x} ${formatujSpice(9 * R)}`, `C_${jm}_s ${hrot} ${x} ${formatujSpice(C / 9)}`, `R_${jm}_vst ${x} ${z} ${formatujSpice(R)}`, `C_${jm}_vst ${x} ${z} ${formatujSpice(C)}`],
        vektory: { vstup: x },
      };
    }
    return { radky: [`R_${jm}_vst ${hrot} ${z} ${formatujSpice(R)}`, `C_${jm}_vst ${hrot} ${z} ${formatujSpice(C)}`] };
  },
};

const generator: DefiniceSoucastky = {
  typ: 'generator',
  nazev: 'Funkční generátor',
  kategorie: 'pristroje',
  predpona: 'G',
  pristroj: true,
  hlavni: 'frekvence',
  piny: [
    { id: 'OUT', nazev: 'výstup' },
    { id: 'COM', nazev: 'zem' },
  ],
  parametry: [
    { id: 'tvar', nazev: 'Tvar', jednotka: '', vychozi: 'sinus', volby: ['sinus', 'obdelnik', 'trojuhelnik', 'pulz', 'dc'], text: true },
    { id: 'frekvence', nazev: 'Kmitočet', jednotka: 'Hz', vychozi: '1k' },
    { id: 'amplituda', nazev: 'Amplituda (špička)', jednotka: 'V', vychozi: '1' },
    { id: 'offset', nazev: 'Offset', jednotka: 'V', vychozi: '0' },
    { id: 'strida', nazev: 'Střída', jednotka: '%', vychozi: '50' },
    { id: 'hrana', nazev: 'Doba hrany', jednotka: 's', vychozi: '10n' },
    { id: 'minusZem', nazev: 'Mínus = zem (GND)', jednotka: '', vychozi: 'ne', volby: ['ano', 'ne'], text: true, popis: 'Záporný vývod je zem obvodu (uzel 0), značka země není potřeba. Zapnuté u prvního zdroje v obvodu.' },
    { id: 'ac', nazev: 'AC amplituda (Bode)', jednotka: 'V', vychozi: '1' },
    { id: 'zatez', nazev: 'Nastavení zátěže', jednotka: '', vychozi: 'HiZ', volby: ['HiZ', '50'], text: true, popis: 'údaj na displeji platí pro tuto zátěž' },
    { id: 'rout', nazev: 'Výstupní odpor', jednotka: 'Ω', vychozi: '50', urovne: ['realna'] },
  ],
  vodiveDC: [[0, 1]],
  zdrojNapeti: [0, 1],
  urovne: ['idealni', 'realna'],
  generuj(s, ctx) {
    const u = urovenSoucastky(s, ctx, generator);
    const jm = spiceJmeno('V', s.ref);
    const f = parsujHodnotu(hodnota(s, generator, 'frekvence'));
    let amp = parsujHodnotu(hodnota(s, generator, 'amplituda'));
    let off = parsujHodnotu(hodnota(s, generator, 'offset'));
    const rout = u === 'idealni' ? 0 : parsujHodnotu(hodnota(s, generator, 'rout'));
    // generátor nastavený na zátěž 50 Ω ukazuje napětí na 50 Ω, vnitřní napětí je dvojnásobné
    if (u !== 'idealni' && hodnota(s, generator, 'zatez') === '50' && rout > 0) {
      const k = (rout + 50) / 50;
      amp *= k;
      off *= k;
    }
    const tvar = hodnota(s, generator, 'tvar');
    const T = 1 / f;
    const hrana = parsujHodnotu(hodnota(s, generator, 'hrana'));
    const strida = parsujHodnotu(hodnota(s, generator, 'strida')) / 100;
    const F = formatujSpice;
    let prubeh = '';
    if (tvar === 'sinus') prubeh = `SIN(${F(off)} ${F(amp)} ${F(f)})`;
    else if (tvar === 'obdelnik' || tvar === 'pulz') {
      const v1 = tvar === 'obdelnik' ? off - amp : off;
      const v2 = off + amp;
      prubeh = `PULSE(${F(v1)} ${F(v2)} 0 ${F(hrana)} ${F(hrana)} ${F(Math.max(T * strida - hrana, hrana))} ${F(T)})`;
    } else if (tvar === 'trojuhelnik') prubeh = `PULSE(${F(off - amp)} ${F(off + amp)} 0 ${F(T / 2)} ${F(T / 2)} ${F(T / 1e6)} ${F(T)})`;
    const dc = tvar === 'dc' ? off : tvar === 'obdelnik' || tvar === 'trojuhelnik' ? off - amp : off;
    const zdroj = `DC ${F(dc)} AC ${sp(hodnota(s, generator, 'ac'))} ${prubeh}`;
    const [o, c] = s.piny;
    if (rout > 0) {
      const x = vnitrniUzel(s.ref, 'int');
      return { radky: [`${jm} ${x} ${c} ${zdroj}`, `R_${jm}_out ${x} ${o} ${F(rout)}`], proud: `i(${jm.toLowerCase()})` };
    }
    return { radky: [`${jm} ${o} ${c} ${zdroj}`], proud: `i(${jm.toLowerCase()})` };
  },
};

const laboratorniZdroj: DefiniceSoucastky = {
  typ: 'zdroj_lab',
  nazev: 'Laboratorní zdroj (CV/CC)',
  kategorie: 'pristroje',
  predpona: 'PS',
  pristroj: true,
  hlavni: 'napeti',
  piny: [
    { id: '+', nazev: '+' },
    { id: '-', nazev: '−' },
  ],
  parametry: [
    { id: 'napeti', nazev: 'Nastavené napětí', jednotka: 'V', vychozi: '12' },
    { id: 'omezeni', nazev: 'Proudové omezení', jednotka: 'A', vychozi: '100m' },
    { id: 'vystup', nazev: 'Výstup', jednotka: '', vychozi: 'zapnuto', volby: ['zapnuto', 'vypnuto'], text: true },
    { id: 'umax', nazev: 'Rozsah napětí (U max)', jednotka: 'V', vychozi: '30', popis: 'Konec stupnice ovladače napětí na panelu zdroje ve schématu.' },
    { id: 'imax', nazev: 'Rozsah proudu (I max)', jednotka: 'A', vychozi: '1', popis: 'Konec stupnice ovladače proudového omezení na panelu zdroje.' },
    { id: 'minusZem', nazev: 'Mínus = zem (GND)', jednotka: '', vychozi: 'ne', volby: ['ano', 'ne'], text: true, popis: 'Záporný vývod je zem obvodu (uzel 0), značka země není potřeba. Zapnuté u prvního zdroje v obvodu.' },
  ],
  vodiveDC: [[0, 1]],
  urovne: ['idealni', 'realna'],
  generuj(s, ctx) {
    const jm = spiceJmeno('V', s.ref);
    const [p, n] = s.piny;
    const F = formatujSpice;
    const zap = hodnota(s, laboratorniZdroj, 'vystup') === 'zapnuto';
    const U = zap ? parsujHodnotu(hodnota(s, laboratorniZdroj, 'napeti')) : 0;
    const I = parsujHodnotu(hodnota(s, laboratorniZdroj, 'omezeni'));
    // CV/CC: zdroj napětí v sérii s (zdroj proudu ∥ téměř ideální dioda).
    // Pokud zátěž odebírá méně než I_lim, přebytek teče diodou → CV. Jinak dioda nevede → CC.
    // Úbytek na vedoucí diodě (v CV) vyrovná řízený zdroj B_…_kor, takže výstup je přesně U
    // (jako regulace skutečného zdroje). V CC dioda nevede, V(x,p) > 0 a korekce je nulová.
    const x = vnitrniUzel(s.ref, 'cv');
    const u = vnitrniUzel(s.ref, 'u');
    const mod = 'NICS_DLIM';
    pridejModel(ctx, mod, `.model ${mod} D(IS=1e-12 N=0.01)`);
    return {
      radky: [`${jm} ${u} ${n} DC ${F(U)}`, `B_${jm}_kor ${x} ${u} V=min(V(${x},${p}),0)`, `I_${jm}_lim ${x} ${p} DC ${F(I)}`, `D_${jm}_lim ${p} ${x} ${mod}`, `R_${jm}_min ${p} ${n} 1G`],
      proud: `i(${jm.toLowerCase()})`,
      vektory: { dioda: `@d_${jm.toLowerCase()}_lim[id]` },
    };
  },
};

// ------------------------------------------------------------------ registr

const SEZNAM: DefiniceSoucastky[] = [
  rezistor,
  kondenzator,
  civka,
  potenciometr,
  spinac,
  zdrojNapeti,
  zdrojProudu,
  zdrojE,
  zdrojG,
  zem,
  port,
  dioda,
  zenerova,
  led,
  bjt('npn'),
  bjt('pnp'),
  mosfet('n'),
  mosfet('p'),
  oz,
  hradlo('hradlo_not', 'Invertor (NOT)', 'd_inverter', 1),
  hradlo('hradlo_buf', 'Budič (BUF)', 'd_buffer', 1),
  hradlo('hradlo_and', 'Hradlo AND', 'd_and', 2),
  hradlo('hradlo_nand', 'Hradlo NAND', 'd_nand', 2),
  hradlo('hradlo_or', 'Hradlo OR', 'd_or', 2),
  hradlo('hradlo_nor', 'Hradlo NOR', 'd_nor', 2),
  hradlo('hradlo_xor', 'Hradlo XOR', 'd_xor', 2),
  hradlo('hradlo_xnor', 'Hradlo XNOR', 'd_xnor', 2),
  schmittInvertor,
  klopnyD,
  voltmetr,
  ampermetr,
  sondaOsciloskopu,
  generator,
  laboratorniZdroj,
];

export const SOUCASTKY: Record<string, DefiniceSoucastky> = Object.fromEntries(SEZNAM.map((d) => [d.typ, d]));

export function definice(typ: string): DefiniceSoucastky {
  const d = SOUCASTKY[typ];
  if (!d) throw new Error(`Neznámý typ součástky „${typ}“.`);
  return d;
}

export const NAZVY_KATEGORII: Record<Kategorie, string> = {
  pasivni: 'Pasivní',
  zdroje: 'Zdroje',
  polovodice: 'Polovodiče',
  oz: 'Operační zesilovače',
  logika: 'Logika',
  pristroje: 'Přístroje',
  ostatni: 'Ostatní',
};

/** Výchozí hodnoty parametrů nové součástky. */
/** Zdroje, jejichž mínus (pin 1) může být rovnou zem obvodu (hodnota minusZem). */
export const ZDROJE_MINUS_ZEM = new Set(['zdroj_napeti', 'zdroj_proudu', 'generator', 'zdroj_lab']);

/** Mínus = zem je ve výchozím stavu zapnuté u prvního zdroje v obvodu. */
export function vychoziMinusZem(typ: string, ostatni: Array<{ typ: string }>): 'ano' | 'ne' | undefined {
  if (!ZDROJE_MINUS_ZEM.has(typ)) return undefined;
  return ostatni.some((s) => ZDROJE_MINUS_ZEM.has(s.typ)) ? 'ne' : 'ano';
}

export function vychoziHodnoty(typ: string): Record<string, string> {
  const d = definice(typ);
  const h: Record<string, string> = {};
  for (const p of d.parametry) if (p.vychozi !== '') h[p.id] = p.vychozi;
  return h;
}

/** Navrhne další volné označení: R1, R2… */
export function dalsiRef(typ: string, existujici: Iterable<string>): string {
  const d = definice(typ);
  const pouzite = new Set(existujici);
  for (let i = 1; ; i++) {
    const r = `${d.predpona}${i}`;
    if (!pouzite.has(r)) return r;
  }
}
