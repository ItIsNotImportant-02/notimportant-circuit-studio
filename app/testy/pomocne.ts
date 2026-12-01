import type { Blok, TestBloku } from '../jadro/model';

/** Dělič napětí podle ARCHITEKTURA.md kap. 8.2. */
export const delic: Blok = {
  schema: 'nics-blok/1',
  id: 'delic-napeti',
  nazev: 'Dělič napětí',
  predmet: 'EMB',
  verze: 1,
  porty: [
    { id: 'IN', smer: 'vstup', typ: 'analog' },
    { id: 'OUT', smer: 'vystup', typ: 'analog' },
    { id: 'GND', smer: 'zem', typ: 'analog' },
  ],
  parametry: [
    { id: 'R1', jednotka: 'Ω', vychozi: '10k', rozsah: ['1', '10Meg'] },
    { id: 'R2', jednotka: 'Ω', vychozi: '10k', rozsah: ['1', '10Meg'] },
  ],
  vnitrek: {
    soucastky: [
      { ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '{R1}' }, piny: ['IN', 'OUT'] },
      { ref: 'R2', typ: 'rezistor', hodnoty: { hodnota: '{R2}' }, piny: ['OUT', 'GND'] },
    ],
    bloky: [],
  },
  vzorce: [
    { id: 'prenos', nazev: 'Přenos naprázdno', latex: '\\frac{U_2}{U_1} = \\frac{R_2}{R_1 + R_2}', vyraz: 'R2 / (R1 + R2)' },
    { id: 'rvyst', nazev: 'Výstupní odpor', latex: 'R_{výst} = R_1 \\parallel R_2', vyraz: 'par(R1, R2)', jednotka: 'Ω' },
    { id: 'rvst', nazev: 'Vstupní odpor naprázdno', latex: 'R_{vst} = R_1 + R_2', vyraz: 'R1 + R2', jednotka: 'Ω' },
  ],
  charakteristiky: [{ id: 'zatez', nazev: 'Zatěžovací charakteristika', druh: 'dc_zatez', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '100', do: '1Meg', log: true, buzeni: '10' }],
};

export const testyDelice: TestBloku[] = [
  { id: 't-prenos', vzorec: 'prenos', mereni: { typ: 'prenos_dc', vstup: 'IN', vystup: 'OUT', zem: 'GND' }, sady: [{}, { R1: '1k', R2: '9k' }, { R1: '4k7', R2: '1Meg' }] },
  { id: 't-rvyst', vzorec: 'rvyst', mereni: { typ: 'r_vystup', vstup: 'IN', vystup: 'OUT', zem: 'GND' }, sady: [{}, { R1: '1k', R2: '9k' }] },
  { id: 't-rvst', vzorec: 'rvst', mereni: { typ: 'r_vstup', vstup: 'IN', vystup: 'OUT', zem: 'GND' }, sady: [{}] },
];
