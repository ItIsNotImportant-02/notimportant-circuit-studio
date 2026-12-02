/**
 * Referenční obvody se známým výsledkem (ručně spočtené). Ověřují celý řetězec
 * jádro → netlist → ngspice → zpracování výsledků při každé změně programu.
 */
import { describe, expect, it } from 'vitest';
import { simulujObvod, kontrolaMeznichHodnot } from '../../jadro/simulace';
import { najdiAnalyzu, napetiUzlu, proudSoucastky, modul, fazeStupne, mezniKmitocet, interpoluj, zmerPrubeh, fourierovaAnalyza } from '../../jadro/vysledky';
import type { Analyza, Soucastka, Uroven } from '../../jadro/model';
import { vytvorKatalog } from '../../jadro/katalog';
import { sim } from '../sim';

const katalog = vytvorKatalog();
const k = { dil: katalog.najdi };
const obvod = (soucastky: Soucastka[], analyzy: Analyza[], uroven: Uroven = 'idealni') => ({
  nazev: 'ref',
  soucastky: [...soucastky, { ref: 'GND0', typ: 'zem', hodnoty: {}, piny: ['0'] }],
  bloky: [],
  analyzy,
  simulace: { uroven },
});
const S = (ref: string, typ: string, piny: string[], hodnoty: Record<string, string> = {}, extra: Partial<Soucastka> = {}): Soucastka => ({ ref, typ, piny, hodnoty, ...extra });

async function op(soucastky: Soucastka[], uroven: Uroven = 'idealni') {
  const v = await simulujObvod(obvod(soucastky, [{ typ: 'op' }], uroven), sim, k);
  if (!v.ok) throw new Error(JSON.stringify(v.hlaseni));
  const a = najdiAnalyzu(v, 'op')!;
  return { v, a, U: (u: string) => napetiUzlu(a, v.mapa!, u)!.re[0], I: (r: string) => proudSoucastky(a, v.mapa!, r)!.re[0] };
}

describe('referenční obvody', () => {
  it('dělič napětí 10 V, 10k/10k → 5 V, proud 0,5 mA', async () => {
    const { U, I } = await op([S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '10' }), S('R1', 'rezistor', ['IN', 'OUT'], { hodnota: '10k' }), S('R2', 'rezistor', ['OUT', '0'], { hodnota: '10k' })]);
    expect(U('OUT')).toBeCloseTo(5, 9);
    expect(I('R1')).toBeCloseTo(0.5e-3, 12);
    // zdroj dodává výkon → proud do jeho + pinu je záporný
    expect(I('V1')).toBeCloseTo(-0.5e-3, 12);
  });

  it('Wheatstoneův můstek ve vyváženém stavu', async () => {
    const { U } = await op([
      S('V1', 'zdroj_napeti', ['A', '0'], { dc: '12' }),
      S('R1', 'rezistor', ['A', 'B'], { hodnota: '1k' }),
      S('R2', 'rezistor', ['B', '0'], { hodnota: '2k' }),
      S('R3', 'rezistor', ['A', 'C'], { hodnota: '3k' }),
      S('R4', 'rezistor', ['C', '0'], { hodnota: '6k' }),
      S('R5', 'rezistor', ['B', 'C'], { hodnota: '1k' }),
    ]);
    expect(U('B') - U('C')).toBeCloseTo(0, 9);
    expect(U('B')).toBeCloseTo(8, 9);
  });

  it('zdroj proudu do rezistoru: U = I·R a směr proudu', async () => {
    const { U } = await op([S('I1', 'zdroj_proudu', ['A', '0'], { dc: '2m' }), S('R1', 'rezistor', ['A', '0'], { hodnota: '1k' })]);
    expect(U('A')).toBeCloseTo(2, 9);
  });

  it('RC dolní propust: f_m = 1/(2πRC), fáze −45°', async () => {
    const R = 1e3;
    const C = 100e-9;
    const fm = 1 / (2 * Math.PI * R * C);
    const v = await simulujObvod(obvod([S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '0', ac: '1' }), S('R1', 'rezistor', ['IN', 'OUT'], { hodnota: '1k' }), S('C1', 'kondenzator', ['OUT', '0'], { hodnota: '100n' })], [{ typ: 'ac', rozmitani: 'dec', bodu: 100, od: '10', do: '1Meg' }]), sim, k);
    const a = najdiAnalyzu(v, 'ac')!;
    const f = a.vektory.frequency.re;
    const out = napetiUzlu(a, v.mapa!, 'OUT')!;
    expect(mezniKmitocet(f, modul(out))! / fm).toBeCloseTo(1, 3);
    expect(interpoluj(f, fazeStupne(out), fm)).toBeCloseTo(-45, 1);
  });

  it('nabíjení kondenzátoru: po τ je napětí 63,2 %', async () => {
    const v = await simulujObvod(
      obvod(
        [S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '0', prubeh: 'pulse', v1: '0', v2: '1', zpozdeni: '0', nabeh: '1n', sestup: '1n', sirka: '1', perioda: '2' }), S('R1', 'rezistor', ['IN', 'OUT'], { hodnota: '1k' }), S('C1', 'kondenzator', ['OUT', '0'], { hodnota: '1u' })],
        [{ typ: 'tran', krok: '1u', konec: '5m', maxKrok: '5u' }],
      ),
      sim,
      k,
    );
    const a = najdiAnalyzu(v, 'tran')!;
    const t = a.vektory.time.re;
    expect(interpoluj(t, napetiUzlu(a, v.mapa!, 'OUT')!.re, 1e-3)).toBeCloseTo(1 - Math.exp(-1), 3);
  });

  it('sériový RLC: rezonance f₀ = 1/(2π√LC)', async () => {
    const v = await simulujObvod(
      obvod([S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '0', ac: '1' }), S('R1', 'rezistor', ['IN', 'A'], { hodnota: '10' }), S('L1', 'civka', ['A', 'B'], { hodnota: '10m' }), S('C1', 'kondenzator', ['B', '0'], { hodnota: '1u' })], [{ typ: 'ac', rozmitani: 'dec', bodu: 400, od: '100', do: '10k' }]),
      sim,
      k,
    );
    const a = najdiAnalyzu(v, 'ac')!;
    const I = modul(proudSoucastky(a, v.mapa!, 'R1')!);
    const f = a.vektory.frequency.re;
    const fmax = f[I.indexOf(Math.max(...I))];
    expect(fmax / (1 / (2 * Math.PI * Math.sqrt(10e-3 * 1e-6)))).toBeCloseTo(1, 2);
    expect(Math.max(...I)).toBeCloseTo(0.1, 3);
  });

  it('invertující zesilovač s ideálním OZ: A = −R2/R1', async () => {
    const { U } = await op([S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '0.5' }), S('R1', 'rezistor', ['IN', 'N'], { hodnota: '1k' }), S('R2', 'rezistor', ['N', 'OUT'], { hodnota: '10k' }), S('U1', 'oz', ['0', 'N', 'OUT', '', ''])]);
    expect(U('OUT')).toBeCloseTo(-5, 6);
  });

  it('reálný OZ (LM358) saturuje u napájení a ideální ne', async () => {
    const zapojeni = (uroven?: Uroven) => [
      S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '2' }),
      S('VCC', 'zdroj_napeti', ['VP', '0'], { dc: '12' }),
      S('R1', 'rezistor', ['IN', 'N'], { hodnota: '1k' }),
      S('R2', 'rezistor', ['N', 'OUT'], { hodnota: '10k' }),
      S('U1', 'oz', ['0', 'N', 'OUT', 'VP', '0'], {}, { uroven, dil: 'lm358' }),
      S('RL', 'rezistor', ['OUT', '0'], { hodnota: '10k' }),
    ];
    // neinvertující varianta: +2 V → ideálně 22 V, reálně saturace pod 12 V
    const neinv = (uroven: Uroven) => [
      S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '2' }),
      S('VCC', 'zdroj_napeti', ['VP', '0'], { dc: '12' }),
      S('R1', 'rezistor', ['N', '0'], { hodnota: '1k' }),
      S('R2', 'rezistor', ['N', 'OUT'], { hodnota: '10k' }),
      S('U1', 'oz', ['IN', 'N', 'OUT', 'VP', '0'], {}, { dil: 'lm358', uroven }),
      S('RL', 'rezistor', ['OUT', '0'], { hodnota: '10k' }),
    ];
    void zapojeni;
    expect((await op(neinv('idealni'))).U('OUT')).toBeCloseTo(22, 4);
    const real = (await op(neinv('dil'))).U('OUT');
    expect(real).toBeLessThan(10.6);
    expect(real).toBeGreaterThan(10.3);
  });

  it('reálný OZ: GBW omezí šířku pásma zesilovače se zesílením 11 (≈ GBW/11)', async () => {
    const v = await simulujObvod(
      obvod(
        [
          S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '0', ac: '1' }),
          S('VCC', 'zdroj_napeti', ['VP', '0'], { dc: '15' }),
          S('VEE', 'zdroj_napeti', ['VN', '0'], { dc: '-15' }),
          S('R1', 'rezistor', ['N', '0'], { hodnota: '1k' }),
          S('R2', 'rezistor', ['N', 'OUT'], { hodnota: '10k' }),
          S('U1', 'oz', ['IN', 'N', 'OUT', 'VP', 'VN'], { gbw: '1Meg', a0: '100k' }),
        ],
        [{ typ: 'ac', rozmitani: 'dec', bodu: 100, od: '100', do: '10Meg' }],
        'realna',
      ),
      sim,
      k,
    );
    const a = najdiAnalyzu(v, 'ac')!;
    const m = modul(napetiUzlu(a, v.mapa!, 'OUT')!);
    expect(m[0]).toBeCloseTo(11, 1);
    const fm = mezniKmitocet(a.vektory.frequency.re, m)!;
    expect(fm / (1e6 / 11)).toBeGreaterThan(0.95);
    expect(fm / (1e6 / 11)).toBeLessThan(1.05);
  });

  it('dioda: ideální prahový model ≈ 0,7 V, 1N4148 v propustném směru 0,6–0,7 V', async () => {
    const zapoj = (uroven: Uroven, dil?: string) => [S('V1', 'zdroj_napeti', ['A', '0'], { dc: '5' }), S('R1', 'rezistor', ['A', 'D'], { hodnota: '4.3k' }), S('D1', 'dioda', ['D', '0'], {}, { uroven, dil })];
    const ideal = await op(zapoj('idealni'));
    expect(ideal.U('D')).toBeGreaterThan(0.7);
    expect(ideal.U('D')).toBeLessThan(0.75);
    const realny = await op(zapoj('dil', '1n4148'));
    expect(realny.U('D')).toBeGreaterThan(0.6);
    expect(realny.U('D')).toBeLessThan(0.72);
    expect(realny.I('D1')).toBeCloseTo((5 - realny.U('D')) / 4300, 6);
  });

  it('Zenerův stabilizátor drží napětí', async () => {
    for (const vstup of ['9', '12']) {
      const { U } = await op([S('V1', 'zdroj_napeti', ['A', '0'], { dc: vstup }), S('R1', 'rezistor', ['A', 'Z'], { hodnota: '470' }), S('D1', 'zenerova_dioda', ['0', 'Z'], { uz: '5.1' }), S('RL', 'rezistor', ['Z', '0'], { hodnota: '10k' })]);
      expect(U('Z')).toBeGreaterThan(5.1);
      expect(U('Z')).toBeLessThan(5.9);
    }
  });

  it('tranzistor NPN: I_C ≈ β·I_B v aktivním režimu', async () => {
    const { I, U } = await op([S('VCC', 'zdroj_napeti', ['VP', '0'], { dc: '10' }), S('RB', 'rezistor', ['VP', 'B'], { hodnota: '930k' }), S('RC', 'rezistor', ['VP', 'C'], { hodnota: '1k' }), S('Q1', 'bjt_npn', ['C', 'B', '0'], { bf: '100' })]);
    const ib = I('RB');
    expect(I('Q1') / ib).toBeCloseTo(100, 0);
    expect(U('C')).toBeGreaterThan(8.5);
  });

  it('MOSFET: I_D = K_P/2·(U_GS − U_th)²', async () => {
    const { I } = await op([S('VG', 'zdroj_napeti', ['G', '0'], { dc: '3' }), S('VD', 'zdroj_napeti', ['D', '0'], { dc: '10' }), S('M1', 'mosfet_n', ['D', 'G', '0'], { vto: '2', kp: '100m' })]);
    expect(I('M1')).toBeCloseTo((0.1 / 2) * 1, 6);
  });

  it('logika: NAND pravdivostní tabulka (XSPICE, rodina HC)', async () => {
    for (const [a, b, y] of [
      [0, 0, 5],
      [0, 5, 5],
      [5, 0, 5],
      [5, 5, 0],
    ]) {
      const { U } = await op([S('VA', 'zdroj_napeti', ['A', '0'], { dc: String(a) }), S('VB', 'zdroj_napeti', ['B', '0'], { dc: String(b) }), S('U1', 'hradlo_nand', ['A', 'B', 'Y']), S('RL', 'rezistor', ['Y', '0'], { hodnota: '100k' })]);
      expect(U('Y')).toBeCloseTo(y, 3);
    }
  });

  it('Schmittův invertor 74HC14 + RC: překlápění s hysterezí (přechodový děj)', async () => {
    const v = await simulujObvod(
      obvod(
        [
          S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '0', prubeh: 'pulse', v1: '0', v2: '5', zpozdeni: '0', nabeh: '1n', sestup: '1n', sirka: '5m', perioda: '10m' }),
          S('R1', 'rezistor', ['IN', 'A'], { hodnota: '10k' }),
          S('C1', 'kondenzator', ['A', '0'], { hodnota: '100n' }),
          S('U1', 'schmitt_invertor', ['A', 'Y'], { vtp: '2.7', vtn: '1.8' }),
          S('RL', 'rezistor', ['Y', '0'], { hodnota: '100k' }),
        ],
        [{ typ: 'tran', krok: '10u', konec: '10m', maxKrok: '10u' }],
      ),
      sim,
      k,
    );
    expect(v.ok).toBe(true);
    const a = najdiAnalyzu(v, 'tran')!;
    const t = a.vektory.time.re;
    const ua = napetiUzlu(a, v.mapa!, 'A')!.re;
    const uy = napetiUzlu(a, v.mapa!, 'Y')!.re;
    // čas překlopení na náběžné hraně: U_A = 2,7 V → t = −τ·ln(1 − 2,7/5), τ = 1 ms
    const iy = uy.findIndex((x) => x < 2.5);
    expect(t[iy]).toBeCloseTo(-1e-3 * Math.log(1 - 2.7 / 5), 4);
    expect(ua[iy]).toBeGreaterThan(2.6);
    // při vybíjení se vrátí na H až pod U_T− = 1,8 V
    const iy2 = uy.findIndex((x, i) => i > iy && x > 2.5);
    expect(ua[iy2]).toBeLessThan(1.9);
  });

  it('klopný obvod D jako dělička dvěma', async () => {
    const v = await simulujObvod(
      obvod(
        [S('VC', 'zdroj_napeti', ['CLK', '0'], { dc: '0', prubeh: 'pulse', v1: '0', v2: '5', zpozdeni: '0.5u', nabeh: '10n', sestup: '10n', sirka: '0.5u', perioda: '1u' }), S('U1', 'klopny_d', ['NQ', 'CLK', 'Q', 'NQ']), S('RL', 'rezistor', ['Q', '0'], { hodnota: '100k' })],
        [{ typ: 'tran', krok: '10n', konec: '8u', maxKrok: '10n' }],
      ),
      sim,
      k,
    );
    expect(v.ok).toBe(true);
    const a = najdiAnalyzu(v, 'tran')!;
    const m = zmerPrubeh(a.vektory.time.re, napetiUzlu(a, v.mapa!, 'Q')!.re, 1e-6);
    expect(m.f! / 500e3).toBeCloseTo(1, 2);
  });

  it('laboratorní zdroj: CV při malé zátěži, CC při překročení limitu', async () => {
    const cv = await op([S('PS1', 'zdroj_lab', ['P', '0'], { napeti: '5', omezeni: '100m' }), S('RL', 'rezistor', ['P', '0'], { hodnota: '1k' })]);
    expect(cv.U('P')).toBeCloseTo(5, 1);
    // chyba 19: v CV dává přesně nastavené napětí (dřív 10,00667 V na 20 kΩ)
    const deset = await op([S('PS1', 'zdroj_lab', ['P', '0'], { napeti: '10', omezeni: '100m' }), S('RL', 'rezistor', ['P', '0'], { hodnota: '20k' })]);
    expect(Math.abs(deset.U('P') - 10)).toBeLessThan(1e-6);
    expect(Math.abs(cv.U('P') - 5)).toBeLessThan(1e-6);
    const t = await simulujObvod(obvod([S('PS1', 'zdroj_lab', ['P', '0'], { napeti: '10', omezeni: '100m' }), S('R1', 'rezistor', ['P', 'M'], { hodnota: '10k' }), S('R2', 'rezistor', ['M', '0'], { hodnota: '10k' })], [{ typ: 'tran', krok: '10u', konec: '1m' }]), sim, k);
    expect(t.ok).toBe(true);
    const m = napetiUzlu(najdiAnalyzu(t, 'tran')!, t.mapa!, 'M')!.re;
    expect(Math.abs(m[m.length - 1] - 5)).toBeLessThan(1e-6);
    const cc = await op([S('PS1', 'zdroj_lab', ['P', '0'], { napeti: '5', omezeni: '10m' }), S('RL', 'rezistor', ['P', '0'], { hodnota: '100' })]);
    expect(cc.U('P')).toBeCloseTo(1, 3);
  });

  it('generátor s výstupním odporem 50 Ω: při nastavení „50 Ω“ je na 50Ω zátěži nastavená amplituda', async () => {
    const run = async (zatez: string) => {
      const v = await simulujObvod(obvod([S('G1', 'generator', ['OUT', '0'], { tvar: 'sinus', frekvence: '1k', amplituda: '1', zatez }), S('RL', 'rezistor', ['OUT', '0'], { hodnota: '50' })], [{ typ: 'tran', krok: '1u', konec: '3m', maxKrok: '2u' }], 'realna'), sim, k);
      const a = najdiAnalyzu(v, 'tran')!;
      return zmerPrubeh(a.vektory.time.re, napetiUzlu(a, v.mapa!, 'OUT')!.re, 1e-3).vpp / 2;
    };
    expect(await run('HiZ')).toBeCloseTo(0.5, 2);
    expect(await run('50')).toBeCloseTo(1, 2);
  });

  it('kompenzovaná sonda 10:1 zatíží obvod méně než sonda 1:1', async () => {
    const zapoj = (sonda: string) => [S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '0', ac: '1' }), S('R1', 'rezistor', ['IN', 'OUT'], { hodnota: '100k' }), S('CH1', 'sonda_osc', ['OUT', '0'], { sonda })];
    const fm = async (sonda: string) => {
      const v = await simulujObvod(obvod(zapoj(sonda), [{ typ: 'ac', rozmitani: 'dec', bodu: 100, od: '100', do: '100Meg' }], 'realna'), sim, k);
      const a = najdiAnalyzu(v, 'ac')!;
      return mezniKmitocet(a.vektory.frequency.re, modul(napetiUzlu(a, v.mapa!, 'OUT')!))!;
    };
    expect(await fm('10x')).toBeGreaterThan(5 * (await fm('1x')));
  });

  it('Fourier: čistý sinus má THD ≈ 0, obdélník ≈ 48 %', async () => {
    const run = async (tvar: string) => {
      const v = await simulujObvod(obvod([S('G1', 'generator', ['OUT', '0'], { tvar, frekvence: '1k', amplituda: '1', hrana: '1n' }), S('RL', 'rezistor', ['OUT', '0'], { hodnota: '1k' })], [{ typ: 'tran', krok: '1u', konec: '2m', maxKrok: '0.5u' }]), sim, k);
      const a = najdiAnalyzu(v, 'tran')!;
      return fourierovaAnalyza(a.vektory.time.re, napetiUzlu(a, v.mapa!, 'OUT')!.re, 1000, 15);
    };
    expect((await run('sinus')).thd).toBeLessThan(0.1);
    const ob = await run('obdelnik');
    expect(ob.harmonicke[0].amplituda).toBeCloseTo(4 / Math.PI, 2);
    expect(ob.thd).toBeGreaterThan(40);
  });

  it('šum rezistoru: √(4kTR)', async () => {
    const v = await simulujObvod(obvod([S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '0', ac: '1' }), S('R1', 'rezistor', ['IN', 'OUT'], { hodnota: '10k' }), S('R2', 'rezistor', ['OUT', '0'], { hodnota: '1G' })], [{ typ: 'noise', vystup: 'OUT', zdroj: 'V1', rozmitani: 'dec', bodu: 5, od: '100', do: '10k' }]), sim, k);
    const a = v.analyzy.find((x) => x.typ === 'noise' && x.vektory.onoise_spectrum);
    expect(a).toBeDefined();
    const kT = 1.380649e-23 * 300.15;
    expect(a!.vektory.onoise_spectrum.re[0] / Math.sqrt(4 * kT * 10e3)).toBeCloseTo(1, 2);
  });

  it('přenosová funkce .tf: R_vst, R_výst a přenos děliče', async () => {
    const v = await simulujObvod(obvod([S('V1', 'zdroj_napeti', ['IN', '0'], { dc: '1' }), S('R1', 'rezistor', ['IN', 'OUT'], { hodnota: '3k' }), S('R2', 'rezistor', ['OUT', '0'], { hodnota: '6k' })], [{ typ: 'tf', vystup: 'OUT', zdroj: 'V1' }]), sim, k);
    const a = najdiAnalyzu(v, 'tf')!;
    expect(a.vektory.transfer_function.re[0]).toBeCloseTo(2 / 3, 9);
    const rout = Object.entries(a.vektory).find(([n]) => n.startsWith('output_impedance'))![1].re[0];
    expect(rout).toBeCloseTo(2000, 6);
  });

  it('kontrola mezních hodnot: přetížený rezistor 0,25 W', async () => {
    const s = [S('V1', 'zdroj_napeti', ['A', '0'], { dc: '12' }), S('R1', 'rezistor', ['A', '0'], { hodnota: '100', pmax: '0.25' })];
    const v = await simulujObvod(obvod(s, [{ typ: 'op' }], 'realna'), sim, k);
    const h = kontrolaMeznichHodnot({ soucastky: s }, v, katalog.najdi);
    expect(h.map((x) => x.kod)).toContain('prekrocen-vykon');
  });

  it('chyba ngspice se přeloží do češtiny', async () => {
    const v = await simulujObvod(obvod([S('V1', 'zdroj_napeti', ['A', '0'], { dc: '1' }), S('L1', 'civka', ['A', '0'], { hodnota: '1m' })], [{ typ: 'op' }]), sim, k, { bezERC: true });
    expect(v.ok).toBe(false);
    expect(v.hlaseni.some((h) => /singulární|nekonverguje|ngspice/.test(h.zprava))).toBe(true);
  });
});
