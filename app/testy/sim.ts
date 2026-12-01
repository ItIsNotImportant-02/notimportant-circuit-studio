import { Ngspice } from '../simulace/ngspice';
import type { Simulator } from '../jadro/simulace';

let ng: Ngspice | undefined;
/** ngspice načtený přímo v procesu testů (rychlé). Oddělený proces testuje klient.test.ts. */
export const sim: Simulator = {
  async simuluj(netlist: string) {
    ng ??= new Ngspice();
    return ng.simuluj(netlist);
  },
};
