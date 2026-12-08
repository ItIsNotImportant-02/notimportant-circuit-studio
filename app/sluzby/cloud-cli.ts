/**
 * Samostatný NICS cloud server (bez okna aplikace):
 *   node dist/cloud/server.mjs --data <složka> [--port 5190] [--uzivatel jmeno --heslo heslo]
 * S --uzivatel/--heslo jen přidá uživatele (nebo změní heslo) a skončí.
 */
import path from 'node:path';
import os from 'node:os';
import { CloudServer } from './cloud-server';

const arg = (jm: string) => {
  const i = process.argv.indexOf(`--${jm}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const slozka = path.resolve(arg('data') ?? path.join(os.homedir(), 'NICS-cloud'));
const srv = new CloudServer(slozka);
const jmeno = arg('uzivatel');
if (jmeno) {
  await srv.nastavUzivatele(jmeno, arg('heslo') ?? null);
  console.log(`Uživatel ${jmeno} ${arg('heslo') ? 'uložen' : 'odebrán'} (${slozka}).`);
  process.exit(0);
}
const port = await srv.spust(Number(arg('port') ?? 5190));
console.log(`NICS cloud běží na portu ${port}, data: ${slozka}, uživatelé: ${(await srv.seznamUzivatelu()).join(', ') || '(žádní – přidej --uzivatel/--heslo)'}`);
