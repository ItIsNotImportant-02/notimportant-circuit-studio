import { describe, it, expect } from 'vitest';
import { vyhodnotVeliciny, stavVeliciny } from '../../jadro/veliciny';

describe('živé veličiny bloku (bod 56)', () => {
  const def = {
    porty: [{ id: 'V_IN' }, { id: 'V_OUT' }, { id: 'GND' }] as never,
    parametry: [{ id: 'R1', jednotka: 'Ω', vychozi: '10k' }, { id: 'R2', jednotka: 'Ω', vychozi: '10k' }] as never,
    vzorce: [],
    veliciny: [
      { id: 'U_OUT', vyraz: 'V(V_OUT, GND)', jednotka: 'V' },
      { id: 'eta', vyraz: '100 * -P(V_OUT) / P(V_IN)', jednotka: '%', prahy: [{ kdyz: 'pod' as const, mez: 10, barva: 'warn' as const }] },
      { id: 'U0', vyraz: 'V(V_IN) * R2 / (R1 + R2)' },
      { id: 'spatne', vyraz: 'V(NEEXISTUJE)' },
    ],
  };
  it('počítá napětí, účinnost a parametry', () => {
    const napeti: Record<string, number> = { V_IN: 10, V_OUT: 4, GND: 0 };
    const proud: Record<string, number> = { V_IN: 1e-3, V_OUT: -0.2e-3, GND: -0.8e-3 };
    const r = vyhodnotVeliciny(def, { napeti: (p) => napeti[p], proud: (p) => proud[p] });
    expect(r.U_OUT.hodnota).toBeCloseTo(4);
    expect(r.eta.hodnota).toBeCloseTo(8);
    expect(r.eta.text).toBe('8,0 %');
    expect(r.eta.stav).toBe('warn');
    expect(r.U0.hodnota).toBeCloseTo(5);
    expect(r.spatne.chyba).toBeTruthy();
  });
  it('bez výsledků simulace ukáže pomlčku', () => {
    const r = vyhodnotVeliciny(def, { napeti: () => undefined, proud: () => undefined });
    expect(r.U_OUT.text).toBe('—');
    expect(r.U_OUT.chyba).toBeUndefined();
    expect(stavVeliciny(50, def.veliciny[1].prahy)).toBeUndefined();
  });
});
