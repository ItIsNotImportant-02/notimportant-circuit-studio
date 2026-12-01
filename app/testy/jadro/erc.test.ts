import { describe, expect, it } from 'vitest';
import { kontrolaERC, vodivostBloku } from '../../jadro/erc';
import type { Soucastka } from '../../jadro/model';
import { delic } from '../pomocne';

const kody = (s: Soucastka[], bloky = []) => kontrolaERC({ soucastky: s, bloky }).map((h) => h.kod);
const V = (ref: string, a: string, b: string): Soucastka => ({ ref, typ: 'zdroj_napeti', hodnoty: {}, piny: [a, b] });
const R = (ref: string, a: string, b: string): Soucastka => ({ ref, typ: 'rezistor', hodnoty: {}, piny: [a, b] });
const C = (ref: string, a: string, b: string): Soucastka => ({ ref, typ: 'kondenzator', hodnoty: {}, piny: [a, b] });
const I = (ref: string, a: string, b: string): Soucastka => ({ ref, typ: 'zdroj_proudu', hodnoty: {}, piny: [a, b] });

describe('ERC', () => {
  it('správný obvod je bez chyb', () => {
    expect(kody([V('V1', 'A', '0'), R('R1', 'A', 'B'), R('R2', 'B', '0')])).toEqual([]);
  });
  it('chybějící zem', () => {
    expect(kody([V('V1', 'A', 'B'), R('R1', 'A', 'B')])).toContain('chybi-zem');
  });
  it('plovoucí uzel mezi kondenzátory', () => {
    expect(kody([V('V1', 'A', '0'), C('C1', 'A', 'X'), C('C2', 'X', '0')])).toContain('plovouci-uzel');
  });
  it('smyčka ideálních zdrojů napětí', () => {
    expect(kody([V('V1', 'A', '0'), V('V2', 'A', '0'), R('R1', 'A', '0')])).toContain('smycka-zdroju');
  });
  it('zkratovaný zdroj', () => {
    expect(kody([V('V1', 'A', 'A'), R('R1', 'A', '0')])).toContain('zkrat-zdroje');
  });
  it('zdroj proudu do rozpojeného obvodu', () => {
    expect(kody([I('I1', 'A', '0'), C('C1', 'A', '0')])).toContain('zdroj-proudu-naprazdno');
  });
  it('nepřipojený pin', () => {
    expect(kody([V('V1', 'A', '0'), R('R1', 'A', '')])).toContain('nepripojeny-pin');
  });
  it('volný konec vodiče je upozornění', () => {
    const h = kontrolaERC({ soucastky: [V('V1', 'A', '0'), R('R1', 'A', 'B'), R('R2', 'A', '0')], bloky: [] });
    expect(h.find((x) => x.kod === 'volny-konec')?.uroven).toBe('upozorneni');
  });
  it('logické výstupy proti sobě', () => {
    expect(
      kody([
        V('V1', 'A', '0'),
        { ref: 'U1', typ: 'hradlo_not', hodnoty: {}, piny: ['A', 'Y'] },
        { ref: 'U2', typ: 'hradlo_not', hodnoty: {}, piny: ['A', 'Y'] },
      ]),
    ).toContain('vystupy-proti-sobe');
  });
  it('blok: vodivost portů a chybějící blok', () => {
    const v = vodivostBloku(delic, {});
    expect(v.hrany).toEqual([
      [0, 1],
      [0, 2],
      [1, 2],
    ]);
    const h = kontrolaERC({ soucastky: [V('V1', 'A', '0')], bloky: [{ ref: 'X1', blok: { id: 'nic', verze: 1 }, parametry: {}, piny: ['A', 'B', '0'] }] });
    expect(h.map((x) => x.kod)).toContain('blok-chybi');
    const ok = kontrolaERC({ soucastky: [V('V1', 'A', '0'), R('RZ', 'B', '0')], bloky: [{ ref: 'X1', blok: { id: 'delic-napeti', verze: 1 }, parametry: {}, piny: ['A', 'B', '0'] }] }, { bloky: () => delic });
    expect(ok.filter((x) => x.uroven === 'chyba')).toEqual([]);
  });
  it('prázdný obvod', () => {
    expect(kody([])).toContain('prazdny-obvod');
  });
});
