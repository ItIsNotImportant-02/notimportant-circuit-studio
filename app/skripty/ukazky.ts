/**
 * Vytvoří ukázkový pracovní prostor (knihovna/ukazky): bloky z výuky a ukázkové obvody.
 * Spuštění: npx tsx skripty/ukazky.ts
 *
 * Zapojení se kreslí stejně jako v editoru (součástky s umístěním + vodiče) a uzly se odvodí
 * geometrií. Skript ověří, že odvozené uzly odpovídají zamýšlenému zapojení, a spustí testy bloků.
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PracovniProstor } from '../jadro/prostor';
import { DiskoveSoubory } from '../sluzby/soubory-node';
import { aktualizujPiny, polohyPinuSoucastky, polohyPinuBloku, pravouhlaTrasa } from '../jadro/geometrie';
import { testujBlok } from '../jadro/bloky';
import { Ngspice } from '../simulace/ngspice';
import type { BalikBloku, Blok, Bod, InstanceBloku, Obvod, Soucastka, TestBloku, Vodic, Navesti, Otoceni } from '../jadro/model';
import { vychoziHodnoty } from '../jadro/soucastky';

const tady = path.dirname(fileURLToPath(import.meta.url));
const cil = path.resolve(tady, '..', 'knihovna', 'ukazky');

// ------------------------------------------------------------------ pomocník pro kreslení

class Kresba {
  soucastky: Soucastka[] = [];
  bloky: InstanceBloku[] = [];
  vodice: Vodic[] = [];
  navesti: Navesti[] = [];
  private n = 0;
  constructor(private readonly defBloku: (b: InstanceBloku) => Blok | undefined = () => undefined) {}

  s(ref: string, typ: string, x: number, y: number, hodnoty: Record<string, string> = {}, rot: Otoceni = 0, extra: Partial<Soucastka> = {}) {
    this.soucastky.push({ ref, typ, hodnoty: { ...vychoziHodnoty(typ), ...hodnoty }, piny: [], umisteni: { x, y, rot }, ...extra });
    return this;
  }
  b(ref: string, blok: Blok, x: number, y: number, parametry: Record<string, string> = {}) {
    this.bloky.push({ ref, blok: { id: blok.id, verze: blok.verze }, parametry, piny: [], umisteni: { x, y } });
    return this;
  }
  pin(ref: string, i: number): Bod {
    const s = this.soucastky.find((x) => x.ref === ref);
    if (s) return polohyPinuSoucastky(s)[i];
    const b = this.bloky.find((x) => x.ref === ref)!;
    return polohyPinuBloku(b, this.defBloku(b)!)[i];
  }
  /** vodič mezi body (pole bodů nebo [ref, pin]) */
  w(...body: Array<Bod | [string, number]>) {
    const p = body.map((b) => (Array.isArray(b) ? this.pin(b[0], b[1]) : b));
    this.vodice.push({ id: `w${++this.n}`, body: p });
    return this;
  }
  /** pravoúhlé spojení dvou pinů */
  spoj(a: [string, number], b: [string, number], svisle = false) {
    this.vodice.push({ id: `w${++this.n}`, body: pravouhlaTrasa(this.pin(...a), this.pin(...b), svisle) });
    return this;
  }
  nav(nazev: string, b: Bod | [string, number]) {
    this.navesti.push({ id: `n${++this.n}`, nazev, bod: Array.isArray(b) ? this.pin(b[0], b[1]) : b });
    return this;
  }
  vysledek(ocekavane: Record<string, string[]>) {
    const o = aktualizujPiny({ soucastky: this.soucastky, bloky: this.bloky, kresba: { vodice: this.vodice, navesti: this.navesti } }, this.defBloku);
    for (const [ref, piny] of Object.entries(ocekavane)) {
      const skutecne = o.soucastky.find((s) => s.ref === ref)?.piny ?? o.bloky.find((b) => b.ref === ref)?.piny;
      if (JSON.stringify(skutecne) !== JSON.stringify(piny)) throw new Error(`Kresba: ${ref} má piny ${JSON.stringify(skutecne)}, čekáno ${JSON.stringify(piny)}`);
    }
    return { soucastky: o.soucastky, bloky: o.bloky, kresba: { vodice: this.vodice, navesti: this.navesti } };
  }
}

const port = (k: Kresba, nazev: string, x: number, y: number, smer = 'vstup') => k.s(`P_${nazev}`, 'port', x, y, { nazev, smer });

// ------------------------------------------------------------------ bloky

function blokDelic(): BalikBloku {
  const k = new Kresba();
  port(k, 'IN', 0, 0);
  k.s('R1', 'rezistor', 4, 3, { hodnota: '{R1}' }, 90);
  k.s('R2', 'rezistor', 4, 11, { hodnota: '{R2}' }, 90);
  port(k, 'OUT', 10, 8, 'vystup');
  port(k, 'GND', 4, 16, 'zem');
  k.w({ x: 0, y: 0 }, ['R1', 0]).w(['R1', 1], ['R2', 0]).w({ x: 4, y: 8 }, { x: 10, y: 8 }).w(['R2', 1], { x: 4, y: 16 });
  const v = k.vysledek({ R1: ['IN', 'OUT'], R2: ['OUT', 'GND'] });
  const blok: Blok = {
    schema: 'nics-blok/1',
    id: 'delic-napeti',
    nazev: 'Dělič napětí',
    popis: 'Odporový dělič – základ měření napětí a převodníků.',
    predmet: 'EMB',
    kapitola: 'Měření napětí',
    autor: 'Jakub',
    verze: 'koncept',
    porty: [
      { id: 'IN', smer: 'vstup', typ: 'analog', popis: 'vstupní napětí U₁' },
      { id: 'OUT', smer: 'vystup', typ: 'analog', popis: 'výstupní napětí U₂' },
      { id: 'GND', smer: 'zem', typ: 'analog' },
    ],
    parametry: [
      { id: 'R1', jednotka: 'Ω', vychozi: '10k', rozsah: ['1', '10Meg'], popis: 'horní rezistor' },
      { id: 'R2', jednotka: 'Ω', vychozi: '10k', rozsah: ['1', '10Meg'], popis: 'dolní rezistor' },
    ],
    vnitrek: v,
    vzorce: [
      { id: 'prenos', nazev: 'Přenos naprázdno', latex: '\\frac{U_2}{U_1} = \\frac{R_2}{R_1 + R_2}', vyraz: 'R2 / (R1 + R2)' },
      { id: 'rvyst', nazev: 'Výstupní odpor', latex: 'R_{výst} = R_1 \\parallel R_2 = \\frac{R_1 R_2}{R_1 + R_2}', vyraz: 'par(R1, R2)', jednotka: 'Ω' },
      { id: 'rvst', nazev: 'Vstupní odpor naprázdno', latex: 'R_{vst} = R_1 + R_2', vyraz: 'R1 + R2', jednotka: 'Ω' },
    ],
    charakteristiky: [{ id: 'zatez', nazev: 'Zatěžovací charakteristika U₂ = f(R_z)', druh: 'dc_zatez', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '100', do: '1Meg', bodu: 50, log: true, buzeni: '10', osaY: 'U₂ [V] při U₁ = 10 V' }],
    provedeni: { dily: [{ ref: 'R1', dil: 'r-0207-1pct' }, { ref: 'R2', dil: 'r-0207-1pct' }], poznamka: 'Pro přesný dělič použij rezistory 0,1 % se stejným TK.' },
  };
  const testy: TestBloku[] = [
    { id: 't-prenos', vzorec: 'prenos', mereni: { typ: 'prenos_dc', vstup: 'IN', vystup: 'OUT', zem: 'GND' }, sady: [{}, { R1: '1k', R2: '9k' }, { R1: '4k7', R2: '1Meg' }] },
    { id: 't-rvyst', vzorec: 'rvyst', mereni: { typ: 'r_vystup', vstup: 'IN', vystup: 'OUT', zem: 'GND' }, sady: [{}, { R1: '1k', R2: '9k' }] },
    { id: 't-rvst', vzorec: 'rvst', mereni: { typ: 'r_vstup', vstup: 'IN', vystup: 'OUT', zem: 'GND' }, sady: [{}, { R1: '100', R2: '2k2' }] },
  ];
  const poznamky = `# Dělič napětí

**Kdy použít:** zmenšení napětí pro měření (vstup ADC, voltmetr s větším rozsahem), nastavení pracovního bodu.

**Výhody:** jednoduchý, levný, přesnost dána jen poměrem odporů.

**Nevýhody:** výstup je „měkký“ – výstupní odpor R₁ ∥ R₂. Zátěž R_z přenos zmenší:
U₂ = U₁ · (R₂ ∥ R_z) / (R₁ + R₂ ∥ R_z). Proto dva děliče za sebou se navzájem zatěžují.

**Pravidlo:** zátěž by měla být aspoň 10× (lépe 100×) větší než R_výst.
`;
  return { blok, testy, poznamky };
}

function blokRC(): BalikBloku {
  const k = new Kresba();
  port(k, 'IN', 0, 0);
  k.s('R1', 'rezistor', 4, 0, { hodnota: '{R}' });
  k.s('C1', 'kondenzator', 10, 4, { hodnota: '{C}' }, 90);
  port(k, 'OUT', 14, 0, 'vystup');
  port(k, 'GND', 10, 10, 'zem');
  k.w({ x: 0, y: 0 }, { x: 1, y: 0 }).w(['R1', 1], { x: 14, y: 0 }).w({ x: 10, y: 0 }, ['C1', 0]).w(['C1', 1], { x: 10, y: 10 });
  const v = k.vysledek({ R1: ['IN', 'OUT'], C1: ['OUT', 'GND'] });
  return {
    blok: {
      schema: 'nics-blok/1',
      id: 'rc-dolni-propust',
      nazev: 'RC dolní propust',
      popis: 'Integrační článek – filtr 1. řádu.',
      predmet: 'EP',
      kapitola: 'Kmitočtové filtry',
      autor: 'Jakub',
      verze: 'koncept',
      porty: [
        { id: 'IN', smer: 'vstup', typ: 'analog' },
        { id: 'OUT', smer: 'vystup', typ: 'analog' },
        { id: 'GND', smer: 'zem', typ: 'analog' },
      ],
      parametry: [
        { id: 'R', jednotka: 'Ω', vychozi: '1k' },
        { id: 'C', jednotka: 'F', vychozi: '100n' },
        { id: 'tau', jednotka: 's', vychozi: '', vyraz: 'R * C', popis: 'časová konstanta' },
      ],
      vnitrek: v,
      vzorce: [
        { id: 'fm', nazev: 'Mezní kmitočet', latex: 'f_m = \\frac{1}{2 \\pi R C}', vyraz: '1 / (2 * pi * R * C)', jednotka: 'Hz' },
        { id: 'tau', nazev: 'Časová konstanta', latex: '\\tau = R C', vyraz: 'R * C', jednotka: 's' },
        { id: 'prenos_fm', nazev: 'Přenos na mezním kmitočtu', latex: '|H(f_m)| = \\frac{1}{\\sqrt{2}}', vyraz: '1 / sqrt(2)' },
      ],
      charakteristiky: [
        { id: 'bode', nazev: 'Frekvenční charakteristika', druh: 'ac', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '10', do: '1Meg', bodu: 200 },
        { id: 'odezva', nazev: 'Odezva na skok', druh: 'tran', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '0', do: '1m', buzeni: '1' },
      ],
      provedeni: { dily: [{ ref: 'R1', dil: 'r-0805-1pct' }, { ref: 'C1', dil: 'c-0805-x7r' }] },
    },
    testy: [
      { id: 't-fm', vzorec: 'fm', mereni: { typ: 'f_3db', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '1', do: '100Meg' }, sady: [{}, { R: '10k', C: '1n' }], tolerance: 2e-3 },
      { id: 't-prenos-fm', vzorec: 'prenos_fm', mereni: { typ: 'prenos_ac', vstup: 'IN', vystup: 'OUT', zem: 'GND', frekvence: '1.5915494309k' }, sady: [{}], tolerance: 1e-4 },
    ],
    poznamky: '# RC dolní propust\n\nNad mezním kmitočtem klesá přenos o 20 dB na dekádu, fáze jde k −90°.\nNa mezním kmitočtu je přenos 1/√2 (−3 dB) a fáze −45°.\n',
  };
}

function blokKompenzovany(): BalikBloku {
  const k = new Kresba();
  port(k, 'IN', 0, 0);
  k.s('R1', 'rezistor', 6, 4, { hodnota: '{R1}' }, 90);
  k.s('C1', 'kondenzator', 12, 4, { hodnota: '{C1}' }, 90);
  k.s('R2', 'rezistor', 6, 14, { hodnota: '{R2}' }, 90);
  k.s('C2', 'kondenzator', 12, 14, { hodnota: '{C2}' }, 90);
  port(k, 'OUT', 18, 9, 'vystup');
  port(k, 'GND', 9, 20, 'zem');
  k.w({ x: 0, y: 0 }, { x: 12, y: 0 }, ['C1', 0]).w({ x: 6, y: 0 }, ['R1', 0]);
  k.w(['R1', 1], ['R2', 0]).w(['C1', 1], ['C2', 0]).w({ x: 6, y: 9 }, { x: 12, y: 9 }).w({ x: 12, y: 9 }, { x: 18, y: 9 });
  k.w(['R2', 1], { x: 6, y: 20 }, { x: 12, y: 20 }, ['C2', 1]);
  const v = k.vysledek({ R1: ['IN', 'OUT'], C1: ['IN', 'OUT'], R2: ['OUT', 'GND'], C2: ['OUT', 'GND'] });
  return {
    blok: {
      schema: 'nics-blok/1',
      id: 'kompenzovany-delic',
      nazev: 'Kompenzovaný dělič',
      popis: 'Dělič s kapacitami – sonda osciloskopu 10 : 1 a vstup osciloskopu.',
      predmet: 'EMB',
      kapitola: 'Osciloskop, sondy',
      autor: 'Jakub',
      verze: 'koncept',
      porty: [
        { id: 'IN', smer: 'vstup', typ: 'analog', popis: 'hrot sondy' },
        { id: 'OUT', smer: 'vystup', typ: 'analog', popis: 'vstup osciloskopu' },
        { id: 'GND', smer: 'zem', typ: 'analog' },
      ],
      parametry: [
        { id: 'R1', jednotka: 'Ω', vychozi: '9Meg', popis: 'odpor sondy' },
        { id: 'C1', jednotka: 'F', vychozi: '2.222p', popis: 'kompenzační kapacita sondy' },
        { id: 'R2', jednotka: 'Ω', vychozi: '1Meg', popis: 'vstupní odpor osciloskopu' },
        { id: 'C2', jednotka: 'F', vychozi: '20p', popis: 'vstupní kapacita osciloskopu + kabel' },
      ],
      vnitrek: v,
      vzorce: [
        { id: 'prenos', nazev: 'Přenos (stejnosměrný)', latex: 'K = \\frac{R_2}{R_1 + R_2}', vyraz: 'R2 / (R1 + R2)' },
        { id: 'prenos_vf', nazev: 'Přenos na vysokých kmitočtech', latex: 'K_\\infty = \\frac{C_1}{C_1 + C_2}', vyraz: 'C1 / (C1 + C2)' },
        { id: 'c1_komp', nazev: 'Podmínka kompenzace', latex: 'R_1 C_1 = R_2 C_2 \\Rightarrow C_1 = \\frac{R_2 C_2}{R_1}', vyraz: 'R2 * C2 / R1', jednotka: 'F' },
      ],
      charakteristiky: [
        { id: 'bode', nazev: 'Frekvenční charakteristika', druh: 'ac', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '10', do: '100Meg', bodu: 200 },
        { id: 'obdelnik', nazev: 'Odezva na obdélník', druh: 'tran', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '0', do: '200u', buzeni: '1' },
      ],
    },
    testy: [
      { id: 't-prenos', vzorec: 'prenos', mereni: { typ: 'prenos_dc', vstup: 'IN', vystup: 'OUT', zem: 'GND' }, sady: [{}, { R1: '1Meg', R2: '1Meg' }] },
      { id: 't-vf', vzorec: 'prenos_vf', mereni: { typ: 'prenos_ac', vstup: 'IN', vystup: 'OUT', zem: 'GND', frekvence: '100Meg' }, sady: [{}, { C1: '5p' }, { C1: '1p' }], tolerance: 1e-3 },
    ],
    poznamky: '# Kompenzovaný dělič\n\nPři R₁C₁ = R₂C₂ je přenos stejný na všech kmitočtech a obdélník projde bez zkreslení.\nPodkompenzovaná sonda (C₁ malé) zaobluje hrany, překompenzovaná (C₁ velké) dělá překmity.\n\nVyzkoušej rozmítání C₁ = 1 / 2,22 / 5 pF.\n',
  };
}

function blokNeinvertujici(): BalikBloku {
  const k = new Kresba();
  port(k, 'IN', 0, 2);
  k.s('U1', 'oz', 8, 0, {}, 0);
  k.s('R2', 'rezistor', 8, -7, { hodnota: '{R2}' });
  k.s('R1', 'rezistor', -2, -5, { hodnota: '{R1}' }, 90);
  port(k, 'OUT', 16, 0, 'vystup');
  port(k, 'VCC', 8, -3, 'napajeni');
  port(k, 'VEE', 8, 3, 'napajeni');
  port(k, 'GND', -2, -10, 'zem');
  // + vstup (pin 0 na 4,2), − vstup (pin 1 na 4,−2), výstup (12,0)
  k.w({ x: 0, y: 2 }, ['U1', 0]).w(['U1', 1], { x: 3, y: -2 }, { x: 3, y: -7 }, ['R2', 0]).w(['R2', 1], { x: 12, y: -7 }, ['U1', 2]).w(['U1', 2], { x: 16, y: 0 });
  k.w({ x: 3, y: -2 }, ['R1', 1]).w(['R1', 0], { x: -2, y: -10 });
  const v = k.vysledek({ U1: ['IN', 'N_R1_2', 'OUT', 'VCC', 'VEE'] });
  return {
    blok: {
      schema: 'nics-blok/1',
      id: 'neinvertujici-zesilovac',
      nazev: 'Neinvertující zesilovač',
      popis: 'Zesilovač s OZ, zesílení 1 + R₂/R₁, velký vstupní odpor.',
      predmet: 'EP',
      kapitola: 'Operační zesilovače',
      autor: 'Jakub',
      verze: 'koncept',
      porty: [
        { id: 'IN', smer: 'vstup', typ: 'analog' },
        { id: 'OUT', smer: 'vystup', typ: 'analog' },
        { id: 'VCC', smer: 'napajeni', typ: 'analog' },
        { id: 'VEE', smer: 'napajeni', typ: 'analog' },
        { id: 'GND', smer: 'zem', typ: 'analog' },
      ],
      parametry: [
        { id: 'R1', jednotka: 'Ω', vychozi: '1k' },
        { id: 'R2', jednotka: 'Ω', vychozi: '9k' },
      ],
      vnitrek: v,
      vzorce: [{ id: 'zesileni', nazev: 'Napěťové zesílení', latex: 'A_u = 1 + \\frac{R_2}{R_1}', vyraz: '1 + R2 / R1' }],
      charakteristiky: [{ id: 'bode', nazev: 'Frekvenční charakteristika', druh: 'ac', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '10', do: '10Meg', bodu: 150 }],
    },
    testy: [{ id: 't-a', vzorec: 'zesileni', mereni: { typ: 'prenos_dc', vstup: 'IN', vystup: 'OUT', zem: 'GND' }, sady: [{}, { R1: '10k', R2: '10k' }, { R1: '1k', R2: '99k' }], tolerance: 1e-4 }],
    poznamky: '# Neinvertující zesilovač\n\nIdeální OZ: zesílení 1 + R₂/R₁, vstupní odpor ∞. Reálný OZ: šířka pásma ≈ GBW / A_u.\n',
  };
}

/** Vnořený blok: dělič napětí v1 + sledovač s ideálním OZ. Je v konceptu, aby šly ukázat návrhy od Clauda. */
function blokDelicSeSledovacem(delic: Blok): BalikBloku {
  const k = new Kresba(() => delic);
  port(k, 'IN', 0, 0);
  k.b('D1', delic, 8, 0);
  k.s('U1', 'oz', 22, 4, {});
  port(k, 'OUT', 30, 4, 'vystup');
  port(k, 'GND', 8, 8, 'zem');
  // piny bloku D1: IN (−6, 0) → (2,0); OUT (6,0) → (14,0); GND (0,4) → (8,4)
  k.w({ x: 0, y: 0 }, ['D1', 0]).w(['D1', 1], { x: 16, y: 0 }, { x: 16, y: 6 }, ['U1', 0]);
  k.w(['U1', 1], { x: 18, y: 2 }, { x: 18, y: -2 }, { x: 27, y: -2 }, { x: 27, y: 4 }).w(['U1', 2], { x: 30, y: 4 });
  k.w(['D1', 2], { x: 8, y: 8 }).nav('DELIC', ['D1', 1]);
  const v = k.vysledek({ U1: ['DELIC', 'OUT', 'OUT', '', ''], D1: ['IN', 'DELIC', 'GND'] });
  return {
    blok: {
      schema: 'nics-blok/1',
      id: 'delic-se-sledovacem',
      nazev: 'Dělič se sledovačem',
      popis: 'Dělič napětí oddělený sledovačem s OZ – výstup se nezatěžuje.',
      predmet: 'EMB',
      kapitola: 'Měření napětí',
      autor: 'Jakub',
      verze: 'koncept',
      porty: [
        { id: 'IN', smer: 'vstup', typ: 'analog' },
        { id: 'OUT', smer: 'vystup', typ: 'analog' },
        { id: 'GND', smer: 'zem', typ: 'analog' },
      ],
      parametry: [
        { id: 'R1', jednotka: 'Ω', vychozi: '10k' },
        { id: 'R2', jednotka: 'Ω', vychozi: '10k' },
      ],
      vnitrek: { ...v, bloky: v.bloky.map((b) => ({ ...b, parametry: { R1: '{R1}', R2: '{R2}' } })) },
      vzorce: [{ id: 'prenos', nazev: 'Přenos', latex: '\\frac{U_2}{U_1} = \\frac{R_2}{R_1 + R_2}', vyraz: 'R2 / (R1 + R2)' }],
      charakteristiky: [],
    },
    testy: [{ id: 't-prenos', vzorec: 'prenos', mereni: { typ: 'prenos_dc', vstup: 'IN', vystup: 'OUT', zem: 'GND', zatez: '100' }, sady: [{}, { R1: '1k', R2: '3k' }], tolerance: 1e-4 }],
    poznamky: '',
  };
}

// ------------------------------------------------------------------ obvody

function obvodDvaDelice(delic: Blok): Obvod {
  const k = new Kresba(() => delic);
  k.s('V1', 'zdroj_napeti', 0, 8, { dc: '10' });
  k.b('D1', delic, 16, 0);
  k.b('D2', delic, 40, 0);
  k.s('VM1', 'voltmetr', 56, 8);
  k.s('GND1', 'zem', 28, 16);
  // V1 piny: (0,5) a (0,11); D1: IN (7,0) OUT (25,0) GND (16,6); D2: IN (31,0) OUT (49,0) GND (40,6)
  k.w(['V1', 0], { x: 0, y: 0 }, ['D1', 0]).w(['D1', 1], ['D2', 0]).w(['D2', 1], { x: 56, y: 0 }, ['VM1', 0]);
  k.w(['V1', 1], { x: 0, y: 16 }, { x: 56, y: 16 }, ['VM1', 1]).w(['D1', 2], { x: 16, y: 16 }).w(['D2', 2], { x: 40, y: 16 });
  k.nav('IN', { x: 2, y: 0 }).nav('A', { x: 28, y: 0 }).nav('OUT', { x: 52, y: 0 });
  const v = k.vysledek({ V1: ['IN', '0'], D1: ['IN', 'A', '0'], D2: ['A', 'OUT', '0'], VM1: ['OUT', '0'] });
  v.bloky[0].parametry = { R1: '10k', R2: '10k' };
  return {
    schema: 'nics-obvod/1',
    id: 'dva-delice',
    nazev: 'Dva děliče za sebou',
    popis: 'Ukázka vzájemného zatěžování bloků: D1 je zatížen blokem D2.',
    predmet: 'EMB',
    ...v,
    analyzy: [{ typ: 'op' }],
    simulace: { uroven: 'idealni' },
    pristroje: [],
  };
}

function obvodSonda(komp: Blok): Obvod {
  const k = new Kresba(() => komp);
  k.s('G1', 'generator', 0, 6, { tvar: 'obdelnik', frekvence: '10k', amplituda: '0.5', offset: '0.5', hrana: '10n' });
  k.b('S1', komp, 16, 0, {});
  k.s('GND1', 'zem', 16, 12);
  k.s('CH1', 'sonda_osc', 34, 6, { kanal: '1' });
  k.w(['G1', 0], { x: 0, y: 0 }, ['S1', 0]).w(['S1', 1], { x: 34, y: 0 }, ['CH1', 0]).w(['G1', 1], { x: 0, y: 12 }, { x: 16, y: 12 }).w({ x: 16, y: 12 }, { x: 34, y: 12 }, ['CH1', 1]).w(['S1', 2], { x: 16, y: 12 });
  k.nav('HROT', { x: 1, y: 0 }).nav('OSC', { x: 27, y: 0 });
  const v = k.vysledek({ S1: ['HROT', 'OSC', '0'] });
  return {
    schema: 'nics-obvod/1',
    id: 'kompenzace-sondy',
    nazev: 'Kompenzace sondy osciloskopu',
    popis: 'Obdélník 10 kHz přes sondu 10 : 1. Zkus rozmítat C1 bloku S1: 1 / 2,22 / 5 pF.',
    predmet: 'EMB',
    ...v,
    analyzy: [{ typ: 'tran', krok: '0.1u', konec: '300u', maxKrok: '0.2u' }, { typ: 'ac', rozmitani: 'dec', bodu: 50, od: '10', do: '100Meg' }],
    simulace: { uroven: 'idealni', rozmitani: { ref: 'S1', parametr: 'C1', hodnoty: ['1p', '2.222p', '5p'] } },
    pristroje: [{ id: 'osc1', typ: 'osciloskop', nastaveni: { casNaDilek: 20e-6, kanaly: [{ voltNaDilek: 0.02 }] } }],
  };
}

function obvodSchmittLed(): Obvod {
  const k = new Kresba();
  k.s('V1', 'zdroj_napeti', 0, 6, { dc: '0', prubeh: 'pulse', v1: '0', v2: '5', zpozdeni: '0.5m', nabeh: '1u', sestup: '1u', sirka: '5m', perioda: '10m' });
  k.s('R1', 'rezistor', 6, 0, { hodnota: '10k' });
  k.s('C1', 'kondenzator', 12, 6, { hodnota: '220n' }, 90);
  k.s('U1', 'schmitt_invertor', 18, 0, {}, 0, { dil: '74hc14' });
  k.s('R2', 'rezistor', 26, 0, { hodnota: '330' });
  k.s('D1', 'led', 32, 6, { barva: 'červená' }, 90, { dil: 'led-cervena-5mm' });
  k.s('GND1', 'zem', 12, 12);
  k.w(['V1', 0], { x: 0, y: 0 }, ['R1', 0]).w(['R1', 1], ['U1', 0]).w({ x: 12, y: 0 }, ['C1', 0]).w(['U1', 1], ['R2', 0]).w(['R2', 1], { x: 32, y: 0 }, ['D1', 0]);
  k.w(['V1', 1], { x: 0, y: 12 }, { x: 32, y: 12 }, ['D1', 1]).w(['C1', 1], { x: 12, y: 12 });
  k.nav('IN', { x: 0, y: 0 }).nav('A', { x: 12, y: 0 }).nav('Y', { x: 22, y: 0 });
  k.nav('LED', ['D1', 0]);
  const v = k.vysledek({ R1: ['IN', 'A'], U1: ['A', 'Y'], D1: ['LED', '0'] });
  return {
    schema: 'nics-obvod/1',
    id: 'schmitt-led',
    nazev: 'RC článek + 74HC14 + LED',
    popis: 'Přechodový děj: RC článek zpožďuje hranu, Schmittův invertor ji ostří, LED svítí při L na vstupu.',
    predmet: 'EP',
    ...v,
    analyzy: [{ typ: 'tran', krok: '10u', konec: '20m', maxKrok: '20u' }],
    simulace: { uroven: 'realna' },
    pristroje: [],
  };
}

function obvodZesilovac(): Obvod {
  const k = new Kresba();
  k.s('V1', 'zdroj_napeti', -6, 8, { dc: '0', ac: '1', prubeh: 'sin', amplituda: '0.1', frekvence: '1k' });
  k.s('R1', 'rezistor', 2, 0, { hodnota: '1k' });
  k.s('R2', 'rezistor', 12, -6, { hodnota: '10k' });
  k.s('U1', 'oz', 12, 2, {}, 0, { dil: 'lm358' });
  k.s('VCC', 'zdroj_napeti', 24, 6, { dc: '15' });
  k.s('VEE', 'zdroj_napeti', 30, 6, { dc: '15' }, 180);
  k.s('RL', 'rezistor', 20, 8, { hodnota: '10k' }, 90);
  k.s('GND1', 'zem', 8, 14);
  // U1: + (8,4) − (8,0) OUT (16,2) VCC (12,−1) VEE (12,5)
  k.w(['V1', 0], { x: -6, y: 0 }, ['R1', 0]).w(['R1', 1], ['U1', 1]).w({ x: 8, y: 0 }, { x: 8, y: -6 }, ['R2', 0]).w(['R2', 1], { x: 16, y: -6 }, ['U1', 2]);
  k.w(['U1', 2], { x: 20, y: 2 }, ['RL', 0]).w(['U1', 0], { x: 6, y: 4 }, { x: 6, y: 14 });
  k.w(['V1', 1], { x: -6, y: 14 }, { x: 30, y: 14 }).w(['RL', 1], { x: 20, y: 14 }).w(['VCC', 1], { x: 24, y: 14 });
  k.nav('VP', ['VCC', 0]).nav('VP', ['U1', 3]).nav('VN', ['VEE', 1]).nav('VN', ['U1', 4]).w(['VEE', 0], { x: 30, y: 14 });
  k.nav('IN', { x: -6, y: 0 }).nav('OUT', { x: 20, y: 2 });
  const v = k.vysledek({ U1: ['0', 'N_R1_2', 'OUT', 'VP', 'VN'], VEE: ['0', 'VN'], VCC: ['VP', '0'] });
  return {
    schema: 'nics-obvod/1',
    id: 'invertujici-zesilovac',
    nazev: 'Invertující zesilovač s LM358',
    popis: 'Porovnej ideální a reálný OZ: zesílení −10, šířka pásma ≈ GBW / 11.',
    predmet: 'EP',
    ...v,
    analyzy: [{ typ: 'ac', rozmitani: 'dec', bodu: 50, od: '10', do: '10Meg' }, { typ: 'tran', krok: '2u', konec: '3m' }],
    simulace: { uroven: 'idealni' },
    pristroje: [],
  };
}

// ------------------------------------------------------------------ zápis a ověření

await fs.rm(cil, { recursive: true, force: true });
const p = new PracovniProstor(new DiskoveSoubory(cil));
await p.inicializuj();
const ng = new Ngspice();
const sim = { simuluj: async (n: string) => ng.simuluj(n) };

async function vydej(b: BalikBloku, zmeny: string, vydat = true) {
  await p.novyBlok(b.blok.id, b.blok.nazev);
  await p.ulozKoncept(b, 'ukázkový blok');
  const kn = await p.nactiKnihovnu();
  const v = await testujBlok(b, sim, { bloky: kn.blok });
  const spatne = v.filter((x) => !x.ok);
  if (spatne.length) throw new Error(`Blok ${b.blok.id}: neprošly testy ${JSON.stringify(spatne, null, 1)}`);
  await p.ulozOvereni(b.blok.id, v);
  console.log(`✓ ${b.blok.id}: ${v.length} testů`);
  if (vydat) return (await p.vydejVerzi(b.blok.id, zmeny, v)).blok;
  return b.blok;
}

const delic = await vydej(blokDelic(), 'První verze podle přednášky EMB.');
const rc = await vydej(blokRC(), 'První verze.');
const komp = await vydej(blokKompenzovany(), 'První verze, parametry sondy 10 : 1.');
await vydej(blokNeinvertujici(), 'První verze s ideálním OZ.');
await vydej(blokDelicSeSledovacem(delic), '', false);
void rc;

// ukázka spolupráce s Claudem na konceptu
p.autor = 'Claude';
await p.pridejNavrh('delic-se-sledovacem', {
  cesta: '/blok/vzorce/-',
  operace: 'pridat',
  hodnota: { id: 'rvyst', nazev: 'Výstupní odpor', latex: 'R_{výst} \\approx \\frac{R_{out}}{1 + A} \\approx 0', vyraz: '0', jednotka: 'Ω' },
  autor: 'Claude',
  zduvodneni: 'Sledovač má díky zpětné vazbě téměř nulový výstupní odpor – to je důvod, proč se dělič nezatěžuje.',
  overeni: { stav: 'ok', detail: 'ngspice .tf: R_výst = 1,0 · 10⁻⁵ Ω s ideálním OZ (A = 10⁹)' },
});
await p.pridejNavrh('delic-se-sledovacem', {
  cesta: '/poznamky',
  operace: 'nahradit',
  hodnota: '# Dělič se sledovačem\n\n**Kdy použít:** když dělič musí napájet zátěž s malým odporem (vstup ADC se vzorkovacím kondenzátorem, další dělič).\n\n**Pozor:** reálný OZ potřebuje napájení a jeho výstup nedojde až k napájecím napětím (kromě rail-to-rail typů).\n',
  autor: 'Claude',
  zduvodneni: 'Doplnění poznámek – blok je zatím bez nich (úplnost 6/8).',
  overeni: { stav: 'neovereno', detail: 'text, nelze ověřit simulací' },
});
p.autor = 'Jakub';
await p.pridejPozadavek('delic-se-sledovacem', 'Doplň výstupní odpor a poznámky, kdy blok použít.', 'doplnit');

for (const o of [obvodDvaDelice(delic), obvodSonda(komp), obvodSchmittLed(), obvodZesilovac()]) {
  await p.ulozObvod(o);
  console.log(`✓ obvod ${o.id}`);
}
console.log(`Ukázkový prostor: ${cil}`);
