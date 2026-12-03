import { describe, expect, it } from 'vitest';
import { odvodSite, transformuj, polohyPinuSoucastky, symbolBloku, aktualizujPiny } from '../../jadro/geometrie';
import type { Soucastka } from '../../jadro/model';
import { delic } from '../pomocne';

describe('geometrie', () => {
  it('otočení po směru hodinových ručiček', () => {
    expect(transformuj({ x: 3, y: 0 }, { rot: 90 })).toEqual({ x: 0, y: 3 });
    expect(transformuj({ x: 3, y: 0 }, { rot: 180 })).toEqual({ x: -3, y: 0 });
    expect(transformuj({ x: 3, y: 0 }, { rot: 270 })).toEqual({ x: 0, y: -3 });
    expect(transformuj({ x: 3, y: 1 }, { zrcadlo: true })).toEqual({ x: -3, y: 1 });
  });

  it('dělič nakreslený vodiči: uzly, zem, návěští, odbočka T', () => {
    // V1 svisle na x=0 (piny 0,-3 a 0,3), R1 vodorovně y=-3 od 3..9 (střed 6), R2 svisle x=12 od -3..3
    const s: Soucastka[] = [
      { ref: 'V1', typ: 'zdroj_napeti', hodnoty: {}, piny: [], umisteni: { x: 0, y: 0 } },
      { ref: 'R1', typ: 'rezistor', hodnoty: {}, piny: [], umisteni: { x: 6, y: -3 } },
      { ref: 'R2', typ: 'rezistor', hodnoty: {}, piny: [], umisteni: { x: 12, y: 0, rot: 90 } },
      { ref: 'GND1', typ: 'zem', hodnoty: {}, piny: [], umisteni: { x: 6, y: 3 } },
    ];
    expect(polohyPinuSoucastky(s[2])).toEqual([
      { x: 12, y: -3 },
      { x: 12, y: 3 },
    ]);
    const kresba = {
      vodice: [
        { id: 'w1', body: [{ x: 0, y: -3 }, { x: 3, y: -3 }] },
        { id: 'w2', body: [{ x: 9, y: -3 }, { x: 12, y: -3 }] },
        { id: 'w3', body: [{ x: 0, y: 3 }, { x: 12, y: 3 }] },
      ],
      navesti: [{ id: 'n1', nazev: 'OUT', bod: { x: 12, y: -3 } }],
    };
    const site = odvodSite(s, [], kresba, () => undefined);
    expect(site.pinySoucastek.V1).toEqual(['N_R1_1', '0']);
    expect(site.pinySoucastek.R1).toEqual(['N_R1_1', 'OUT']);
    expect(site.pinySoucastek.R2).toEqual(['OUT', '0']);
    expect(site.vodice.w3).toBe('0');
    // zem leží uprostřed vodiče w3 → odbočka
    expect(site.spoje).toContainEqual({ x: 6, y: 3 });
  });

  it('nepřipojený pin zůstane prázdný, křížení bez bodu se nespojí', () => {
    const s: Soucastka[] = [
      { ref: 'R1', typ: 'rezistor', hodnoty: {}, piny: [], umisteni: { x: 0, y: 0 } },
      { ref: 'R2', typ: 'rezistor', hodnoty: {}, piny: [], umisteni: { x: 0, y: 10, rot: 90 } },
    ];
    const kresba = { vodice: [{ id: 'w1', body: [{ x: 3, y: 0 }, { x: 3, y: 20 }] }, { id: 'w2', body: [{ x: -10, y: 5 }, { x: 10, y: 5 }] }], navesti: [] };
    const site = odvodSite(s, [], kresba, () => undefined);
    expect(site.pinySoucastek.R1[0]).toBe('');
    expect(site.vodice.w1).not.toBe(site.vodice.w2);
  });

  it('stejná návěští spojí oddělené části', () => {
    const s: Soucastka[] = [
      { ref: 'R1', typ: 'rezistor', hodnoty: {}, piny: [], umisteni: { x: 0, y: 0 } },
      { ref: 'R2', typ: 'rezistor', hodnoty: {}, piny: [], umisteni: { x: 0, y: 20 } },
    ];
    const kresba = { vodice: [], navesti: [ { id: 'a', nazev: 'VCC', bod: { x: 3, y: 0 } }, { id: 'b', nazev: 'VCC', bod: { x: -3, y: 20 } } ] };
    const site = odvodSite(s, [], kresba, () => undefined);
    expect(site.pinySoucastek.R1[1]).toBe('VCC');
    expect(site.pinySoucastek.R2[0]).toBe('VCC');
  });

  it('symbol bloku a piny instance', () => {
    const sym = symbolBloku(delic);
    expect(sym.porty.find((p) => p.port.id === 'IN')!.strana).toBe('vlevo');
    expect(sym.porty.find((p) => p.port.id === 'OUT')!.strana).toBe('vpravo');
    expect(sym.porty.find((p) => p.port.id === 'GND')!.strana).toBe('dole');
    const o = aktualizujPiny(
      {
        soucastky: [{ ref: 'GND1', typ: 'zem', hodnoty: {}, piny: [], umisteni: { x: 0, y: -1 + sym.vyska / 2 + 2 } }],
        bloky: [{ ref: 'D1', blok: { id: 'delic-napeti', verze: 1 }, parametry: {}, piny: [], umisteni: { x: 0, y: -1 } }],
        kresba: { vodice: [], navesti: [] },
      },
      () => delic,
    );
    expect(o.bloky[0].piny[2]).toBe('0');
  });
});
