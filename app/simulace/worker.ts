/**
 * Simulační proces: běží odděleně od rozhraní. Přijímá netlisty, vrací výsledky.
 * Při pádu ngspice se proces ukončí a klient ho spustí znovu.
 */
import { Ngspice } from './ngspice';

type Zprava = { id: number; typ: 'simuluj'; netlist: string } | { id: number; typ: 'info' } | { id: number; typ: 'pad' };

let ng: Ngspice | undefined;
let chybaInit: string | undefined;
try {
  ng = new Ngspice(process.env.NICS_RESOURCES);
} catch (e) {
  chybaInit = (e as Error).message;
}

function odpoved(z: unknown) {
  process.send?.(z);
}

process.on('message', (z: Zprava) => {
  if (!ng) {
    odpoved({ id: z.id, ok: false, chyba: chybaInit ?? 'ngspice není k dispozici.' });
    return;
  }
  try {
    if (z.typ === 'info') {
      odpoved({ id: z.id, ok: true, data: { verze: ng.verze, cesta: ng.cesta, pid: process.pid } });
    } else if (z.typ === 'pad') {
      // jen pro testy odolnosti: simuluje pád simulátoru
      process.exit(3);
    } else {
      const v = ng.simuluj(z.netlist);
      odpoved({ id: z.id, ok: true, data: v });
      if (ng.ukoncen) setTimeout(() => process.exit(2), 10);
    }
  } catch (e) {
    odpoved({ id: z.id, ok: false, chyba: (e as Error).message });
  }
});

odpoved({ typ: 'pripraven', ok: !!ng, chyba: chybaInit });
