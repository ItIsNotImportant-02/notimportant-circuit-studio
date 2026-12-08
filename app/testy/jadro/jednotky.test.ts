import { describe, expect, it } from 'vitest';
import { parsujHodnotu, formatujHodnotu, formatujSpice, hodnotaProSpice, nejblizsiE, ChybaHodnoty } from '../../jadro/jednotky';

describe('parsujHodnotu', () => {
  it.each([
    ['4k7', 4700],
    ['100n', 100e-9],
    ['2u2', 2.2e-6],
    ['10Meg', 10e6],
    ['1M', 1e6],
    ['1m', 1e-3],
    ['1,5k', 1500],
    ['1.5 kΩ', 1500],
    ['47 µF', 47e-6],
    ['10mA', 10e-3],
    ['-3.3', -3.3],
    ['1e-6', 1e-6],
    ['0', 0],
    ['330', 330],
    ['5V', 5],
    ['1kHz', 1000],
    ['10%', 10],
    ['2p2', 2.2e-12],
    ['1G', 1e9],
    ['−5', -5],
    ['.5', 0.5],
    ['1T', 1e12],
  ])('%s → %d', (vstup, cislo) => {
    expect(parsujHodnotu(vstup)).toBeCloseTo(cislo, 15);
    expect(Math.abs(parsujHodnotu(vstup) - cislo)).toBeLessThanOrEqual(Math.abs(cislo) * 1e-12);
  });

  it.each(['', 'abc', 'k', '1x', '4.7k7', '1..2'])('odmítne „%s“', (v) => {
    expect(() => parsujHodnotu(v)).toThrow(ChybaHodnoty);
  });
});

describe('formátování', () => {
  it.each([
    [4700, 'Ω', '4,7 kΩ'],
    [1e-7, 'F', '100 nF'],
    [0.5, 'V', '500 mV'],
    [1e6, 'Ω', '1 MΩ'],
    [0, 'V', '0 V'],
    [-0.00123, 'A', '−1,23 mA'],
    [999.96, 'Ω', '1 kΩ'],
    [2.2e-6, 'F', '2,2 µF'],
  ])('%d %s → %s', (x, j, t) => {
    expect(formatujHodnotu(x, j)).toBe(t);
  });

  it('pro SPICE používá Meg a tečku', () => {
    expect(formatujSpice(1e6)).toBe('1Meg');
    expect(formatujSpice(4700)).toBe('4.7k');
    expect(formatujSpice(1e-3)).toBe('1m');
    expect(formatujSpice(2.2e-6)).toBe('2.2u');
    expect(hodnotaProSpice('10M')).toBe('10Meg');
    expect(hodnotaProSpice('{R1*2}')).toBe('{R1*2}');
    expect(hodnotaProSpice('R1')).toBe('{R1}');
  });

  it('zpětný převod SPICE → číslo je přesný', () => {
    for (const x of [1, 4.7e3, 1.234567e-9, 3.3e6, 0.1, 12345.678]) expect(parsujHodnotu(formatujSpice(x))).toBeCloseTo(x, 9);
  });

  it('řada E24', () => {
    expect(nejblizsiE(4800)).toBe(4700);
    expect(nejblizsiE(9.7)).toBe(10);
    expect(nejblizsiE(0.00051, 'E12')).toBeCloseTo(0.00047, 12);
    expect(nejblizsiE(0.00053, 'E12')).toBeCloseTo(0.00056, 12);
  });
});
