import { describe, expect, it } from 'vitest';
import { udajMultimetru, PREDVOLBY_MULTIMETRU, zapisVysledku, obrazOsciloskopu, VYCHOZI_OSCILOSKOP, najdiTrigger, rada125, autoset, acRms } from '../../jadro/pristroje';
import { zplostiObvod, seznamSoucastek, bomCSV, kicadNetlist, chybejiciProKiCad, datovyCSV } from '../../jadro/export';
import { vytvorKatalog, filtrujKatalog, nabidkaZOdkazuGME } from '../../jadro/katalog';
import { zmerPrubeh, fourierovaAnalyza, mezniKmitocet, fazeStupne } from '../../jadro/vysledky';
import { delic } from '../pomocne';
import type { Obvod } from '../../jadro/model';

const m35 = PREDVOLBY_MULTIMETRU[0];

describe('multimetr a nejistota (EMB)', () => {
  it('3½místný: 5 V na rozsahu 20 V, ±(0,5 % + 2 D)', () => {
    const u = udajMultimetru(5.0, 'DCV', m35);
    expect(u.rozsah.rozsah).toBe(20);
    expect(u.rozliseni).toBeCloseTo(0.01, 12);
    expect(u.displej).toBe('5,00');
    expect(u.maxChyba).toBeCloseTo(0.005 * 5 + 2 * 0.01, 12);
    expect(u.nejistota).toBeCloseTo(0.045 / Math.sqrt(3), 12);
    expect(u.zapis).toBe('(5,000 ± 0,026) V');
  });
  it('automatický rozsah a přetížení na pevném rozsahu', () => {
    expect(udajMultimetru(1.5, 'DCV', m35).rozsah.rozsah).toBe(2);
    expect(udajMultimetru(1.9995, 'DCV', m35).rozsah.rozsah).toBe(20);
    const ol = udajMultimetru(3, 'DCV', m35, 2);
    expect(ol.pretizeni).toBe(true);
    expect(ol.displej).toBe('OL');
  });
  it('zápis výsledku zaokrouhluje nejistotu na 2 platné číslice nahoru', () => {
    expect(zapisVysledku(12.3456, 0.0123, 'V')).toBe('(12,346 ± 0,013) V');
    expect(zapisVysledku(-1.0, 0.31, 'mA')).toBe('(−1,00 ± 0,31) mA');
  });
});

describe('osciloskop', () => {
  const t = Array.from({ length: 2001 }, (_, i) => i * 5e-6);
  const sin = t.map((x) => Math.sin(2 * Math.PI * 1000 * x));
  it('trigger na náběžné hraně a měření', () => {
    expect(najdiTrigger(t, sin, 0, 'vzestupna', 0.5e-3)! * 1000).toBeCloseTo(1, 6);
    const m = zmerPrubeh(t, sin);
    expect(m.f).toBeCloseTo(1000, 1);
    expect(m.vpp).toBeCloseTo(2, 3);
    expect(m.vrms).toBeCloseTo(1 / Math.SQRT2, 3);
    expect(acRms(t, sin.map((x) => x + 3))).toBeCloseTo(1 / Math.SQRT2, 3);
  });
  it('obraz: stopa v dílcích, 1 V/dílek → amplituda 1 dílek, AC vazba odstraní stejnosměrnou složku', () => {
    const n = structuredClone(VYCHOZI_OSCILOSKOP);
    n.casNaDilek = 0.2e-3;
    n.kanaly[0].vazba = 'AC';
    const o = obrazOsciloskopu([{ t, v: sin.map((x) => x + 2) }], n);
    expect(o.spusteno).toBe(true);
    const y = o.stopy[0].body.map((b) => b[1]);
    expect(Math.max(...y)).toBeCloseTo(1, 1);
    expect(Math.min(...y)).toBeCloseTo(-1, 1);
    // trigger je ve středu obrazovky: y(0) ≈ 0 a roste
    const stred = o.stopy[0].body.reduce((a, b) => (Math.abs(b[0]) < Math.abs(a[0]) ? b : a));
    expect(stred[1]).toBeCloseTo(0, 1);
  });
  it('řada 1-2-5 a autoset', () => {
    expect(rada125(1e-3, 1)).toEqual([0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1]);
    const a = autoset(t, sin.map((x) => 3 * x));
    expect(a.voltNaDilek).toBe(1); // amplituda 3 V se musí vejít do ±4 dílků
    expect(a.casNaDilek).toBe(0.5e-3);
  });
});

describe('zpracování výsledků', () => {
  it('Fourier sinusu se třetí harmonickou', () => {
    const t = Array.from({ length: 4001 }, (_, i) => i * 1e-6);
    const v = t.map((x) => Math.sin(2 * Math.PI * 1000 * x) + 0.1 * Math.sin(2 * Math.PI * 3000 * x));
    const f = fourierovaAnalyza(t, v, 1000);
    expect(f.harmonicke[0].amplituda).toBeCloseTo(1, 3);
    expect(f.harmonicke[2].amplituda).toBeCloseTo(0.1, 3);
    expect(f.thd).toBeCloseTo(10, 1);
  });
  it('mezní kmitočet a rozbalení fáze', () => {
    const f = [1, 10, 100, 1000, 10000];
    expect(mezniKmitocet(f, f.map((x) => 1 / Math.sqrt(1 + (x / 100) ** 2)))!).toBeCloseTo(100, -1);
    const faze = fazeStupne({ nazev: 'x', re: [1, -1, -1, 1], im: [0.01, 0.1, -0.1, -0.01] });
    expect(faze[2]).toBeGreaterThan(180);
  });
});

describe('katalog a export', () => {
  const kat = vytvorKatalog();
  it('filtr katalogu', () => {
    expect(filtrujKatalog(kat.vse, { typ: 'oz' }).map((d) => d.mpn)).toEqual(['LM358', 'TL072', 'MCP6002']);
    expect(filtrujKatalog(kat.vse, { text: '0805', typ: 'rezistor' })).toHaveLength(1);
    expect(filtrujKatalog(kat.vse, { montaz: 'SMD', sFootprintem: true }).length).toBeGreaterThan(2);
  });
  it('odkaz na GME', () => {
    expect(nabidkaZOdkazuGME('https://www.gme.cz/v/1491633/metalizovany-rezistor').kod).toBe('1491633');
    expect(() => nabidkaZOdkazuGME('https://example.com/x')).toThrow(/gme/);
  });
  it('zploštění bloků, BOM a KiCad netlist', () => {
    const obvod: Pick<Obvod, 'soucastky' | 'bloky'> = {
      soucastky: [
        { ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '1k' }, piny: ['IN', 'A'], dil: 'r-0805-1pct' },
        { ref: 'V1', typ: 'zdroj_napeti', hodnoty: {}, piny: ['IN', '0'] },
      ],
      bloky: [{ ref: 'D1', blok: { id: 'delic-napeti', verze: 1 }, parametry: { R1: '22k' }, piny: ['A', 'OUT', '0'] }],
    };
    const p = zplostiObvod(obvod, () => delic);
    expect(p.map((x) => `${x.ref}:${x.cesta}:${x.hodnota}:${x.piny.join(',')}`)).toEqual(['R1:R1:1k:IN,A', 'V1:V1:5:IN,0', 'R100:D1/R1:22k:A,D1/OUT', 'R101:D1/R2:10k:D1/OUT,0'].map((s) => s.replace('D1/OUT', 'OUT')));
    const bom = seznamSoucastek(p, kat.najdi);
    expect(bom.map((r) => `${r.oznaceni.join('+')}=${r.hodnota}×${r.mnozstvi}`)).toEqual(['R1=1k×1', 'R100=22k×1', 'R101=10k×1']);
    const csv = bomCSV(bom);
    expect(csv.startsWith('﻿Označení;Hodnota')).toBe(true);
    expect(chybejiciProKiCad(p, kat.najdi)).toEqual(['D1/R1: není přiřazený díl', 'D1/R2: není přiřazený díl']);
    const net = kicadNetlist('test', p, kat.najdi);
    expect(net).toContain('(comp (ref "R1")');
    expect(net).toContain('(footprint "Resistor_SMD:R_0805_2012Metric")');
    expect(net).toContain('(field (name "Blok") "D1/R1")');
    expect(net).toMatch(/\(net \(code "\d+"\) \(name "GND"\)/);
    expect(net.split('(').length).toBe(net.split(')').length);
  });
  it('CSV dat s desetinnou čárkou', () => {
    expect(datovyCSV([{ nazev: 't', data: [0, 0.5] }, { nazev: 'V(out)', data: [1, 2.5] }])).toBe('﻿t;V(out)\r\n0;1\r\n0,5;2,5\r\n');
  });
});
