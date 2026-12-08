import { describe, expect, it } from 'vitest';
import { testujBlok, vypoctiVzorce, uplnost, aplikujZmenu, prijmiNavrh, vydejVerzi, rozdilBloku, blokZVyberu, kontrolaBloku, zavislostiBloku, hodnotyParametru, zkontrolujVyraz, type Navrh } from '../../jadro/bloky';
import { simulujObvod } from '../../jadro/simulace';
import { najdiAnalyzu, napetiUzlu } from '../../jadro/vysledky';
import type { BalikBloku, Obvod } from '../../jadro/model';
import { delic, testyDelice } from '../pomocne';
import { sim } from '../sim';

const koncept = (): BalikBloku => ({ blok: { ...structuredClone(delic), verze: 'koncept' }, testy: structuredClone(testyDelice), poznamky: 'Pozor na zatížení.' });

describe('vzorce bloku', () => {
  it('výpočet podle parametrů, par()', () => {
    expect(vypoctiVzorce(delic)).toEqual({ prenos: 0.5, rvyst: 5000, rvst: 20000 });
    expect(vypoctiVzorce(delic, { R1: '1k', R2: '9k' }).prenos).toBeCloseTo(0.9, 12);
  });
  it('odvozený parametr', () => {
    const b = { ...delic, parametry: [...delic.parametry, { id: 'K', jednotka: '', vychozi: '', vyraz: 'R2/(R1+R2)' }] };
    expect(hodnotyParametru(b).K).toBe(0.5);
  });
  it('kontrola výrazu', () => {
    expect(zkontrolujVyraz('R1 * R2 / (R1 + R2)', ['R1', 'R2'])).toBeUndefined();
    expect(zkontrolujVyraz('R1 + R3', ['R1', 'R2'])).toMatch(/R3/);
    expect(zkontrolujVyraz('sqrt(R1) * pi', ['R1'])).toBeUndefined();
    expect(kontrolaBloku({ ...delic, vzorce: [{ id: 'x', nazev: 'X', latex: '', vyraz: 'R9' }] }).map((h) => h.kod)).toContain('vzorec');
  });
});

describe('testy bloku proti simulaci', () => {
  it('dělič: všechny vzorce souhlasí s ngspice', async () => {
    const v = await testujBlok(koncept(), sim, {});
    expect(v.length).toBe(6);
    for (const t of v) expect(t.ok, `${t.test} ${JSON.stringify(t)}`).toBe(true);
  });
  it('špatný vzorec test odhalí', async () => {
    const b = koncept();
    b.blok.vzorce[0].vyraz = 'R1 / (R1 + R2)';
    b.testy[0].sady = [{ R1: '1k', R2: '9k' }];
    const v = await testujBlok(b, sim, {});
    const t = v.find((x) => x.test === 't-prenos')!;
    expect(t.ok).toBe(false);
    expect(t.ocekavano).toBeCloseTo(0.1, 9);
    expect(t.zmereno).toBeCloseTo(0.9, 6);
  });
  it('mezní kmitočet RC článku jako blok', async () => {
    const rc: BalikBloku = {
      blok: {
        schema: 'nics-blok/1', id: 'rc-dolni-propust', nazev: 'RC dolní propust', verze: 'koncept',
        porty: [{ id: 'IN', smer: 'vstup', typ: 'analog' }, { id: 'OUT', smer: 'vystup', typ: 'analog' }, { id: 'GND', smer: 'zem', typ: 'analog' }],
        parametry: [{ id: 'R', jednotka: 'Ω', vychozi: '1k' }, { id: 'C', jednotka: 'F', vychozi: '100n' }],
        vnitrek: { soucastky: [{ ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '{R}' }, piny: ['IN', 'OUT'] }, { ref: 'C1', typ: 'kondenzator', hodnoty: { hodnota: '{C}' }, piny: ['OUT', 'GND'] }], bloky: [] },
        vzorce: [{ id: 'fm', nazev: 'Mezní kmitočet', latex: 'f_m = \\frac{1}{2\\pi RC}', vyraz: '1 / (2 * pi * R * C)', jednotka: 'Hz' }],
        charakteristiky: [],
      },
      testy: [{ id: 't-fm', vzorec: 'fm', mereni: { typ: 'f_3db', vstup: 'IN', vystup: 'OUT', zem: 'GND', od: '1', do: '100Meg' }, sady: [{}, { R: '10k', C: '1n' }], tolerance: 2e-3 }],
      poznamky: '',
    };
    const v = await testujBlok(rc, sim, {});
    expect(v.every((t) => t.ok)).toBe(true);
  });
});

describe('návrhy od Clauda', () => {
  const navrh = (cesta: string, operace: Navrh['operace'], hodnota?: unknown): Navrh => ({ id: 'n1', cesta, operace, hodnota, autor: 'Claude', zduvodneni: 'test', vytvoreno: '', stav: 'cekajici' });
  it('přidání vzorce na konec, nahrazení poznámek, odebrání testu', () => {
    let b = koncept();
    b = prijmiNavrh(b, navrh('/blok/vzorce/-', 'pridat', { id: 'p', nazev: 'Výkon', latex: 'P', vyraz: '1' }));
    expect(b.blok.vzorce.at(-1)!.id).toBe('p');
    b = prijmiNavrh(b, navrh('/poznamky', 'nahradit', 'nové'));
    expect(b.poznamky).toBe('nové');
    b = prijmiNavrh(b, navrh('/testy/0', 'odebrat'));
    expect(b.testy.length).toBe(2);
  });
  it('upravená hodnota má přednost, neplatná cesta je chyba, vydaná verze se nemění', () => {
    const b = prijmiNavrh(koncept(), navrh('/blok/parametry/0/vychozi', 'nahradit', '22k'), '47k');
    expect(b.blok.parametry[0].vychozi).toBe('47k');
    expect(() => aplikujZmenu(koncept(), '/blok/neco/0', 'nahradit', 1)).toThrow();
    expect(() => aplikujZmenu(koncept(), 'blok', 'nahradit', 1)).toThrow(/lomítkem/);
    expect(() => prijmiNavrh({ ...koncept(), blok: delic }, navrh('/poznamky', 'nahradit', 'x'))).toThrow(/koncept/);
  });
});

describe('verze bloku', () => {
  it('vydat lze jen se zelenými testy a popisem změn', async () => {
    const k = koncept();
    const v = await testujBlok(k, sim, {});
    expect(() => vydejVerzi(k, 1, '', v)).toThrow(/změnilo/);
    expect(() => vydejVerzi(k, 1, 'x', [{ ...v[0], ok: false }])).toThrow(/neprošlo/);
    const vydany = vydejVerzi(k, 1, 'první verze', v);
    expect(vydany.blok.verze).toBe(1);
    expect(k.blok.verze).toBe('koncept');
  });
  it('rozdíly mezi verzemi', () => {
    const b = structuredClone(delic);
    b.parametry[0].vychozi = '22k';
    b.vzorce.push({ id: 'n', nazev: 'Nový', latex: '', vyraz: '1' });
    b.vnitrek.soucastky.push({ ref: 'C1', typ: 'kondenzator', hodnoty: {}, piny: ['OUT', 'GND'] });
    const r = rozdilBloku(delic, b).map((x) => `${x.oblast}: ${x.popis}`);
    expect(r).toContain('parametry: změněno: R1 (22k Ω)');
    expect(r).toContain('vzorce: přidáno: Nový');
    expect(r).toContain('zapojeni: přidáno: C1 (kondenzator)');
  });
  it('závislosti: dvě verze stejného bloku v obvodu jsou chyba', () => {
    expect(() =>
      zavislostiBloku({ bloky: [{ ref: 'A', blok: { id: 'x', verze: 1 }, parametry: {}, piny: [] }, { ref: 'B', blok: { id: 'x', verze: 2 }, parametry: {}, piny: [] }] }, () => undefined),
    ).toThrow(/dvou verzích/);
  });
});

describe('blok z výběru', () => {
  it('dělič z obvodu: porty podle uzlů vedoucích ven, výsledek simulace se nezmění', async () => {
    const obvod: Obvod = {
      schema: 'nics-obvod/1', id: 'o', nazev: 'o',
      soucastky: [
        { ref: 'V1', typ: 'zdroj_napeti', hodnoty: { dc: '10' }, piny: ['IN', '0'] },
        { ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '1k' }, piny: ['IN', 'MID'] },
        { ref: 'R2', typ: 'rezistor', hodnoty: { hodnota: '3k' }, piny: ['MID', '0'] },
        { ref: 'RL', typ: 'rezistor', hodnoty: { hodnota: '3k' }, piny: ['MID', '0'] },
        { ref: 'G', typ: 'zem', hodnoty: {}, piny: ['0'] },
      ],
      bloky: [], analyzy: [{ typ: 'op' }], simulace: { uroven: 'idealni' },
    };
    const { balik, obvod: novy } = blokZVyberu(obvod, ['R1', 'R2'], 'muj-delic', 'Můj dělič');
    expect(balik.blok.porty.map((p) => p.id)).toEqual(['IN', 'MID', 'GND']);
    expect(novy.soucastky.map((s) => s.ref)).toEqual(['V1', 'RL', 'G']);
    const v = await simulujObvod(novy, sim, { bloky: () => balik.blok });
    expect(v.ok).toBe(true);
    expect(napetiUzlu(najdiAnalyzu(v, 'op')!, v.mapa!, 'MID')!.re[0]).toBeCloseTo(10 * 1.5 / 2.5, 9);
  });
});

describe('úplnost', () => {
  it('počítá 8 částí', () => {
    const u = uplnost(koncept());
    expect(u.celkem).toBe(8);
    expect(u.casti.provedeni).toBe(false);
    expect(u.hotovo).toBe(7);
  });
});
