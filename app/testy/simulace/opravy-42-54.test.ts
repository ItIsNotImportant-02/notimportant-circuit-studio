/**
 * Testy k opravám a novým funkcím z CHYBY.md 42–54: mínus zdroje jako zem, parametr z obvodu,
 * varianty bloku, napájecí vývody, místa chyb pro zvýraznění.
 */
import { describe, expect, it } from 'vitest';
import { aktualizujPiny } from '../../jadro/geometrie';
import { aplikujUpravy } from '../../jadro/upravy';
import { kontrolaERC } from '../../jadro/erc';
import { simulujObvod } from '../../jadro/simulace';
import { najdiAnalyzu, napetiPracovnihoBodu } from '../../jadro/vysledky';
import { novyObvod, type Obvod, type Soucastka } from '../../jadro/model';
import { sim } from '../sim';
import { parametrizujHodnotu, vlastnostiKParametrizaci } from '../../jadro/bloky';

const S = (ref: string, typ: string, x: number, y: number, hodnoty: Record<string, string> = {}, rot?: 0 | 90): Soucastka => ({ ref, typ, hodnoty, piny: [], umisteni: { x, y, rot } });

/** Dělič bez značky země: PS1 (0,0), R1 a R2 svisle, voltmetr na R2. */
function delicBezZeme(minusZem?: string): Obvod {
  const o = novyObvod('delic', 'Dělič');
  o.soucastky = [S('PS1', 'zdroj_lab', 0, 0, { napeti: '10', omezeni: '100m', vystup: 'zapnuto', ...(minusZem ? { minusZem } : {}) }), S('R1', 'rezistor', 10, -4, { hodnota: '10k' }, 90), S('R2', 'rezistor', 10, 4, { hodnota: '10k' }, 90), S('VM1', 'voltmetr', 20, 3)];
  o.kresba = {
    vodice: [
      { id: 'w1', body: [{ x: 0, y: -3 }, { x: 0, y: -10 }, { x: 10, y: -10 }, { x: 10, y: -7 }] },
      { id: 'w2', body: [{ x: 10, y: -1 }, { x: 10, y: 1 }] },
      { id: 'w3', body: [{ x: 10, y: 7 }, { x: 10, y: 9 }, { x: 0, y: 9 }] },
      { id: 'w4', body: [{ x: 0, y: 3 }, { x: 0, y: 9 }] },
      { id: 'w5', body: [{ x: 10, y: 0 }, { x: 20, y: 0 }] },
      { id: 'w6', body: [{ x: 20, y: 6 }, { x: 20, y: 9 }, { x: 10, y: 9 }] },
    ],
    navesti: [],
  };
  return o;
}

describe('mínus zdroje = zem (chyba 46)', () => {
  it('se zapnutou volbou je mínus uzel 0, ERC nehlásí chybějící zem a voltmetr měří 5 V', async () => {
    const a = aktualizujPiny(delicBezZeme('ano'), () => undefined);
    expect(a.soucastky.find((s) => s.ref === 'PS1')!.piny[1]).toBe('0');
    expect(kontrolaERC(a).filter((h) => h.kod === 'chybi-zem')).toEqual([]);
    const v = await simulujObvod(a, sim, {}, { analyzy: [{ typ: 'op' }] });
    expect(v.ok).toBe(true);
    const n = napetiPracovnihoBodu(najdiAnalyzu(v, 'op')!, v.mapa!);
    const vm = a.soucastky.find((s) => s.ref === 'VM1')!;
    expect(n[vm.piny[0]]).toBeCloseTo(5, 6);
  });

  it('bez volby chybí zem jako dřív', () => {
    const a = aktualizujPiny(delicBezZeme('ne'), () => undefined);
    expect(kontrolaERC(a).some((h) => h.kod === 'chybi-zem')).toBe(true);
  });

  it('první vložený zdroj má volbu zapnutou, další ne', () => {
    const o = aplikujUpravy(novyObvod('x', 'X'), [
      { op: 'pridej_soucastku', typ: 'zdroj_napeti', x: 0, y: 0 },
      { op: 'pridej_soucastku', typ: 'zdroj_lab', x: 10, y: 0 },
      { op: 'pridej_soucastku', typ: 'rezistor', x: 20, y: 0 },
    ]).obvod;
    expect(o.soucastky.map((s) => s.hodnoty.minusZem)).toEqual(['ano', 'ne', undefined]);
  });
});

describe('parametr z obvodu (chyba 47)', () => {
  it('hodnota R1 se stane parametrem {R1} s výchozí hodnotou 10k, další vlastnost dostane id R1_<vlastnost>', () => {
    const souc = [S('R1', 'rezistor', 0, 0, { hodnota: '10k' }), S('C1', 'kondenzator', 0, 5, {})];
    const par: Array<{ id: string; jednotka: string; vychozi: string; popis?: string }> = [];
    expect(parametrizujHodnotu(souc, par, 'R1')).toBe('R1');
    expect(souc[0].hodnoty.hodnota).toBe('{R1}');
    expect(par[0]).toMatchObject({ id: 'R1', vychozi: '10k', jednotka: 'Ω' });
    // podruhé stejná hodnota: už je parametr
    expect(() => parametrizujHodnotu(souc, par, 'R1')).toThrow(/už je parametr/);
    // kondenzátor bez zadané hodnoty: výchozí z definice
    const id = parametrizujHodnotu(souc, par, 'C1');
    expect(id).toBe('C1');
    expect(par[1].vychozi).toBe(vlastnostiKParametrizaci(S('C', 'kondenzator', 0, 0))[0].hodnota);
    // obsazené id dostane příponu
    const souc2 = [S('R1', 'rezistor', 0, 0, { hodnota: '1k' })];
    expect(parametrizujHodnotu(souc2, par, 'R1')).toBe('R1_2');
    // vlastnost s volbami (text) parametrizovat nejde
    expect(vlastnostiKParametrizaci(S('PS1', 'zdroj_lab', 0, 0)).map((m) => m.id)).not.toContain('vystup');
  });
});
