import { describe, expect, it } from 'vitest';
import { generujNetlist, ChybaNetlistu } from '../../jadro/netlist';
import type { Blok, Soucastka } from '../../jadro/model';
import { delic } from '../pomocne';

const zaklad = (soucastky: Soucastka[]) => ({ nazev: 'test', soucastky, bloky: [], analyzy: [{ typ: 'op' as const }], simulace: { uroven: 'idealni' as const } });

describe('generátor netlistu', () => {
  it('dělič napětí: zem jako 0, hodnoty pro SPICE, analýza', () => {
    const n = generujNetlist(
      zaklad([
        { ref: 'V1', typ: 'zdroj_napeti', hodnoty: { dc: '10' }, piny: ['IN', 'GND'] },
        { ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '4k7' }, piny: ['IN', 'OUT'] },
        { ref: 'R2', typ: 'rezistor', hodnoty: { hodnota: '10M' }, piny: ['OUT', '0'] },
        { ref: 'GND1', typ: 'zem', hodnoty: {}, piny: ['0'] },
      ]),
    );
    expect(n.text).toContain('V1 IN 0 DC 10');
    expect(n.text).toContain('R1 IN OUT 4.7k');
    expect(n.text).toContain('R2 OUT 0 10Meg');
    expect(n.text).toMatch(/\.op\n\.end$/);
    expect(n.mapa.uzly.OUT).toBe('out');
    expect(n.mapa.proudy.R1).toBe('@r1[i]');
  });

  it('nepřipojený pin je chyba s označením součástky', () => {
    expect(() => generujNetlist(zaklad([{ ref: 'R1', typ: 'rezistor', hodnoty: {}, piny: ['A', ''] }]))).toThrow(ChybaNetlistu);
  });

  it('duplicitní označení je chyba', () => {
    expect(() =>
      generujNetlist(
        zaklad([
          { ref: 'R1', typ: 'rezistor', hodnoty: {}, piny: ['A', '0'] },
          { ref: 'R1', typ: 'rezistor', hodnoty: {}, piny: ['A', '0'] },
        ]),
      ),
    ).toThrow(/dvakrát/);
  });

  it('úrovně modelu: reálný rezistor má parazitní prvky, díl bere parametry z katalogu', () => {
    const s: Soucastka = { ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '1k', lpar: '10n', cpar: '1p' }, piny: ['A', '0'] };
    const ideal = generujNetlist(zaklad([s]), { uroven: 'idealni' });
    expect(ideal.text).toContain('R1 A 0 1k');
    expect(ideal.text).not.toContain('L_R1');
    const real = generujNetlist(zaklad([s]), { uroven: 'realna' });
    expect(real.text).toContain('L_R1');
    expect(real.text).toContain('C_R1 A 0 1p');
  });

  it('přepsání úrovně u jedné součástky', () => {
    const n = generujNetlist(
      zaklad([
        { ref: 'U1', typ: 'oz', hodnoty: {}, piny: ['P', 'N', 'O', 'VCC', 'VEE'], uroven: 'realna' },
        { ref: 'D1', typ: 'dioda', hodnoty: {}, piny: ['A', '0'] },
      ]),
      { uroven: 'idealni' },
    );
    expect(n.text).toContain('B_U1_gm');
    expect(n.text).toContain('NICS_DIDEAL');
  });

  it('bloky jako .subckt s parametry, vnořené bloky, žádné zploštění', () => {
    const vnejsi: Blok = { ...delic, id: 'dva-delice', nazev: 'Dva děliče', vnitrek: { soucastky: [], bloky: [
      { ref: 'D1', blok: { id: 'delic-napeti', verze: 1 }, parametry: { R1: '{RA}' }, piny: ['IN', 'MID', 'GND'] },
      { ref: 'D2', blok: { id: 'delic-napeti', verze: 1 }, parametry: {}, piny: ['MID', 'OUT', 'GND'] },
    ] }, parametry: [{ id: 'RA', jednotka: 'Ω', vychozi: '1k' }], verze: 1 };
    const bloky = (o: { id: string; verze: number | 'koncept' }) => (o.id === 'delic-napeti' ? delic : o.id === 'dva-delice' ? vnejsi : undefined);
    const n = generujNetlist({ ...zaklad([{ ref: 'V1', typ: 'zdroj_napeti', hodnoty: { dc: '1' }, piny: ['A', '0'] }]), bloky: [{ ref: 'X1', blok: { id: 'dva-delice', verze: 1 }, parametry: { RA: '2k' }, piny: ['A', 'B', '0'] }] }, { bloky });
    expect(n.text).toContain('.subckt blk_delic_napeti_v1 IN OUT GND params: R1=10k R2=10k');
    expect(n.text).toContain('.subckt blk_dva_delice_v1 IN OUT GND params: RA=1k');
    expect(n.text).toContain('XD1 IN MID GND blk_delic_napeti_v1 R1={RA} R2=10k');
    expect(n.text).toContain('X1 A B 0 blk_dva_delice_v1 RA=2k');
    // podobvod se generuje jen jednou
    expect(n.text.match(/\.subckt blk_delic_napeti_v1/g)?.length).toBe(1);
    expect(n.mapa.bloky.X1.instance).toBe('x1');
  });

  it('cyklická závislost bloků je chyba', () => {
    const a: Blok = { ...delic, id: 'a', verze: 1, vnitrek: { soucastky: [], bloky: [{ ref: 'X', blok: { id: 'b', verze: 1 }, parametry: {}, piny: ['IN', 'OUT', 'GND'] }] } };
    const b: Blok = { ...delic, id: 'b', verze: 1, vnitrek: { soucastky: [], bloky: [{ ref: 'X', blok: { id: 'a', verze: 1 }, parametry: {}, piny: ['IN', 'OUT', 'GND'] }] } };
    const bloky = (o: { id: string }) => (o.id === 'a' ? a : b);
    expect(() => generujNetlist({ ...zaklad([]), bloky: [{ ref: 'X1', blok: { id: 'a', verze: 1 }, parametry: {}, piny: ['1', '2', '0'] }] }, { bloky })).toThrow(/Cyklická/);
  });

  it('analýzy: dc, ac, tran, tf, noise, pz', () => {
    const n = generujNetlist(
      { ...zaklad([
        { ref: 'V1', typ: 'zdroj_napeti', hodnoty: { dc: '1', ac: '1' }, piny: ['IN', '0'] },
        { ref: 'R1', typ: 'rezistor', hodnoty: {}, piny: ['IN', 'OUT'] },
        { ref: 'C1', typ: 'kondenzator', hodnoty: {}, piny: ['OUT', '0'] },
      ]), analyzy: [
        { typ: 'dc', zdroj: 'V1', od: '0', do: '5', krok: '100m' },
        { typ: 'ac', rozmitani: 'dec', bodu: 20, od: '1', do: '1Meg' },
        { typ: 'tran', krok: '1u', konec: '5m' },
        { typ: 'tf', vystup: 'OUT', zdroj: 'V1' },
        { typ: 'noise', vystup: 'OUT', zdroj: 'V1', rozmitani: 'dec', bodu: 10, od: '10', do: '100k' },
        { typ: 'pz', vstup: ['IN', '0'], vystup: ['OUT', '0'] },
      ] },
    );
    expect(n.text).toContain('.dc V1 0 5 100m');
    expect(n.text).toContain('.ac dec 20 1 1Meg');
    expect(n.text).toContain('.tran 1u 5m');
    expect(n.text).toContain('.tf v(OUT) V1');
    expect(n.text).toContain('.noise v(OUT) V1 dec 10 10 100k');
    expect(n.text).toContain('.pz IN 0 OUT 0 vol pz');
  });

  it('logická hradla dostanou převodníky podle rodiny', () => {
    const n = generujNetlist(zaklad([{ ref: 'U1', typ: 'hradlo_nand', hodnoty: { rodina: 'LVC' }, piny: ['A', 'B', 'Y'] }]));
    expect(n.text).toContain('adc_bridge(in_low=800m in_high=2)');
    expect(n.text).toContain('out_high=3.3');
    expect(n.text).toMatch(/A_U1 \[_U1_d0 _U1_d1\] _U1_dy NICS_D_NAND/);
  });

  it('konkrétní díl z katalogu', () => {
    const n = generujNetlist(zaklad([{ ref: 'D1', typ: 'dioda', hodnoty: {}, piny: ['A', '0'], dil: '1n4148' }]), {
      uroven: 'dil',
      dil: (id) => (id === '1n4148' ? { id, typ: 'dioda', druh: 'vyrobek', nazev: '1N4148', parametry: {}, model: { jmeno: 'D1N4148', definice: '.model D1N4148 D(IS=2.682n)' }, nabidky: [], puvod: 'vestaveny' } : undefined),
    });
    expect(n.text).toContain('D1 A 0 D1N4148');
    expect(n.text).toContain('.model D1N4148 D(IS=2.682n)');
  });
});
