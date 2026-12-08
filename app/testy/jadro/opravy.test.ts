/**
 * Testy k opravám nahlášených chyb (CHYBY.md 1–8): porty bloku ze schématu, úpravy schématu
 * pro živé MCP, orientace textů ve značkách.
 */
import { describe, expect, it } from 'vitest';
import { synchronizujPorty, kontrolaBloku, novyBalik } from '../../jadro/bloky';
import { aplikujUpravy, souhrnObvodu } from '../../jadro/upravy';
import { aktualizujPiny } from '../../jadro/geometrie';
import { novyObvod, type Blok, type Soucastka } from '../../jadro/model';
import { smerPoOrientaci } from '../../rozhrani/symboly';

const port = (ref: string, nazev: string, x: number, y: number, smer?: string): Soucastka => ({ ref, typ: 'port', hodnoty: { nazev, ...(smer ? { smer } : {}) }, piny: [], umisteni: { x, y } });

function blokSPorty(porty: Blok['porty'], soucastky: Soucastka[]): Blok {
  const b = novyBalik('test', 'Test').blok;
  b.porty = porty;
  b.vnitrek = { soucastky, bloky: [], kresba: { vodice: [], navesti: [] } };
  return b;
}

describe('porty bloku se berou ze schématu (chyby 4 a 7)', () => {
  it('přejmenovaný port nahradí starý na stejném místě, fantomový P1 zmizí', () => {
    // Jakubův případ: rozhraní má jen P1, ve schématu jsou porty Vin, Out a GND
    const b = blokSPorty([{ id: 'P1', smer: 'vstup', typ: 'analog', popis: 'vstup děliče' }], [port('P1', 'Vin', 0, 0), port('P2', 'Out', 10, 0, 'vystup'), port('P3', 'GND', 5, 5)]);
    const { porty, zmeneno } = synchronizujPorty(b);
    expect(zmeneno).toBe(true);
    expect(porty.map((p) => p.id)).toEqual(['Vin', 'Out', 'GND']);
    expect(porty[0].popis).toBe('vstup děliče'); // popis zůstal u přejmenovaného portu
    expect(porty[1].smer).toBe('vystup');
    expect(porty[2].smer).toBe('zem'); // GND bez výslovného směru = zem
  });

  it('pořadí existujících portů zůstane, smazaný port zmizí', () => {
    const b = blokSPorty(
      [
        { id: 'IN', smer: 'vstup', typ: 'analog' },
        { id: 'OUT', smer: 'vystup', typ: 'analog' },
        { id: 'GND', smer: 'zem', typ: 'analog' },
      ],
      [port('P3', 'GND', 0, 5), port('P1', 'IN', 0, 0)],
    );
    expect(synchronizujPorty(b).porty.map((p) => p.id)).toEqual(['IN', 'GND']);
  });

  it('blok bez značek portů (starší formát) se nemění', () => {
    const b = blokSPorty([{ id: 'A', smer: 'vstup', typ: 'analog' }], []);
    expect(synchronizujPorty(b)).toEqual({ porty: b.porty, zmeneno: false });
  });

  it('kontrola bloku nehlásí port, který ve schématu není', () => {
    const b = blokSPorty([{ id: 'P1', smer: 'vstup', typ: 'analog' }], [port('P1', 'Vin', 0, 0)]);
    const h = kontrolaBloku(b);
    expect(h.map((x) => x.zprava).join(' ')).not.toContain('P1');
  });
});

describe('úpravy schématu pro živé MCP (chyba 5)', () => {
  it('nakreslí dělič: součástky, vodiče a návěští dají správné uzly', () => {
    const o = novyObvod('t', 'T');
    const { obvod, zmeny } = aplikujUpravy(o, [
      { op: 'pridej_soucastku', typ: 'zdroj_napeti', x: 0, y: 6, rot: 90, hodnoty: { dc: '10' } },
      { op: 'pridej_soucastku', typ: 'rezistor', x: 6, y: 0, hodnoty: { hodnota: '10k' } },
      { op: 'pridej_soucastku', typ: 'rezistor', ref: 'R2', x: 12, y: 6, rot: 90 },
      { op: 'pridej_soucastku', typ: 'zem', x: 6, y: 12 },
      { op: 'pridej_vodic', body: [{ x: 0, y: 3 }, { x: 0, y: 0 }, { x: 3, y: 0 }] },
      { op: 'pridej_vodic', body: [{ x: 9, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 3 }] },
      { op: 'pridej_vodic', body: [{ x: 0, y: 9 }, { x: 0, y: 12 }, { x: 12, y: 12 }, { x: 12, y: 9 }] },
      { op: 'pridej_navesti', nazev: 'OUT', x: 12, y: 0 },
    ]);
    expect(zmeny).toHaveLength(8);
    expect(obvod.soucastky.map((s) => s.ref)).toEqual(['V1', 'R1', 'R2', 'GND1']);
    const a = aktualizujPiny(obvod, () => undefined);
    const r2 = souhrnObvodu(a).soucastky.find((s) => s.ref === 'R2')!;
    expect(r2.uzly).toContain('OUT');
    expect(r2.uzly).toContain('0');
  });

  it('chybná úprava nic nezmění a řekne proč', () => {
    const o = novyObvod('t', 'T');
    expect(() => aplikujUpravy(o, [{ op: 'pridej_soucastku', typ: 'rezistor', x: 0, y: 0 }, { op: 'nastav', ref: 'R1', parametr: 'neexistuje', hodnota: '1' }])).toThrow(/nemá parametr/);
    expect(() => aplikujUpravy(o, [{ op: 'pridej_vodic', body: [{ x: 0, y: 0 }, { x: 3, y: 4 }] }])).toThrow(/šikmo/);
    expect(o.soucastky).toHaveLength(0);
  });

  it('přejmenování portu mění i jeho jméno', () => {
    const o = novyObvod('t', 'T');
    const { obvod } = aplikujUpravy(o, [{ op: 'pridej_soucastku', typ: 'port', x: 0, y: 0 }, { op: 'prejmenuj', ref: 'P1', novy: 'Vin' }]);
    expect(obvod.soucastky[0]).toMatchObject({ ref: 'Vin', hodnoty: { nazev: 'Vin' } });
  });
});

describe('texty ve značkách zůstávají čitelné (chyba 1)', () => {
  it('směr textu po otočení a zrcadlení', () => {
    expect(smerPoOrientaci(1, 0, {})).toEqual({ x: 1, y: 0 });
    expect(smerPoOrientaci(1, 0, { rot: 180 })).toEqual({ x: -1, y: 0 });
    expect(smerPoOrientaci(1, 0, { zrcadlo: true })).toEqual({ x: -1, y: 0 });
    expect(smerPoOrientaci(1, 0, { rot: 90 })).toEqual({ x: 0, y: 1 });
    expect(smerPoOrientaci(1, 0, { rot: 180, zrcadlo: true })).toEqual({ x: 1, y: 0 });
  });
});
