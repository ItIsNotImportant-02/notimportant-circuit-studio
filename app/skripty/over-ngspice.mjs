// Vypíše kandidáty na knihovnu ngspice a zkusí ji načíst (stejně jako simulační proces).
import path from 'node:path';
import fs from 'node:fs';
const { kandidatiKnihovny } = await import('../dist/simulace/ngspice-kandidati.mjs').catch(() => ({}));
const zaklad = path.resolve('resources');
const k = kandidatiKnihovny ? kandidatiKnihovny(zaklad) : [];
for (const c of k) console.log(`${fs.existsSync(c) ? '✓' : ' '} ${c}`);
const koffi = (await import('koffi')).default;
for (const c of k) {
  try { koffi.load(c); console.log(`\nNačteno: ${c}`); process.exit(0); } catch { /* další */ }
}
console.error('\nngspice se nepodařilo načíst – viz resources/ngspice/README.md');
process.exit(1);
