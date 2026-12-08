/**
 * Příkazová řádka: hromadné testy knihovny, simulace obvodu, netlist.
 *   node dist/cli/cli.mjs test-knihovny <prostor>
 *   node dist/cli/cli.mjs simuluj <prostor> <id-obvodu>
 *   node dist/cli/cli.mjs netlist <prostor> <id-obvodu>
 */
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Sluzby } from '../sluzby/sluzby';
import { najdiAnalyzu, napetiPracovnihoBodu } from '../jadro/vysledky';
import { formatujHodnotu } from '../jadro/jednotky';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [prikaz, prostor, id] = process.argv.slice(2);
if (!prikaz || !prostor) {
  console.log('Použití: cli.mjs test-knihovny|simuluj|netlist <pracovní prostor> [id obvodu]');
  process.exit(2);
}
const s = Sluzby.sKlientem({ souborPredvoleb: path.join(os.tmpdir(), 'nics-cli.json'), ukazky: path.join(dist, '..', 'knihovna', 'ukazky'), worker: path.join(dist, 'simulace', 'worker.mjs'), resourcesDir: path.join(dist, '..', 'resources') });
await s.otevriProstor(path.resolve(prostor));
let kod = 0;
try {
  if (prikaz === 'test-knihovny') {
    for (const r of await s.testujKnihovnu()) {
      const ok = r.vysledky.filter((v) => v.ok).length;
      console.log(`${ok === r.vysledky.length ? '✓' : '✗'} ${r.id} ${r.verze === 'koncept' ? 'koncept' : `v${r.verze}`}: ${ok}/${r.vysledky.length}`);
      for (const v of r.vysledky.filter((x) => !x.ok)) console.log(`    ${v.test} ${JSON.stringify(v.sada)}: ${v.chyba ?? `vzorec ${v.ocekavano}, ngspice ${v.zmereno}`}`);
      if (ok !== r.vysledky.length) kod = 1;
    }
  } else if (prikaz === 'simuluj') {
    const o = await s.nactiObvod(id);
    const v = await s.simuluj(o);
    for (const h of v.hlaseni) console.log(`[${h.uroven}] ${h.zprava}`);
    const op = najdiAnalyzu(v, 'op');
    if (op && v.mapa) for (const [u, x] of Object.entries(napetiPracovnihoBodu(op, v.mapa))) console.log(`  ${u} = ${formatujHodnotu(x, 'V')}`);
    kod = v.ok ? 0 : 1;
  } else if (prikaz === 'netlist') {
    console.log(await s.netlist(await s.nactiObvod(id)));
  }
} finally {
  s.ukonci();
}
process.exit(kod);
