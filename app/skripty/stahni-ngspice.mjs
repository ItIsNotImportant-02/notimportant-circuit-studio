// Stáhne ngspice pro Windows (oficiální sestavení ze SourceForge), ověří SHA-256 a připraví
// resources/ngspice/win32/ pro balení: ngspice.dll + závislosti + modely XSPICE (*.cm).
// Potřebuje příkaz 7z (na Windows: 7-Zip; na runnerech GitHubu je předinstalovaný).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const VERZE = '47';
const ZDROJ = `https://downloads.sourceforge.net/project/ngspice/ng-spice-rework/${VERZE}`;
const ARCHIVY = {
  dll: { soubor: `ngspice-${VERZE}_dll_64.7z`, sha256: '5bf5eec7db989f74849cdb32f7df62693f4f149cceeebcbd222eb35c2bb821eb' },
  konzole: { soubor: `ngspice-${VERZE}_64.7z`, sha256: '59225971bd68cdd1199443649aa4615a9e6d684933f205ab49006a3942518f5a' },
};
const cil = path.resolve(process.argv[2] ?? 'resources/ngspice/win32');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ngspice-'));

async function stahni(a) {
  const c = path.join(tmp, a.soubor);
  for (let pokus = 1; ; pokus++) {
    try {
      const r = await fetch(`${ZDROJ}/${a.soubor}`, { redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = Buffer.from(await r.arrayBuffer());
      const h = crypto.createHash('sha256').update(data).digest('hex');
      if (h !== a.sha256) throw new Error(`nesouhlasí SHA-256 (${h})`);
      fs.writeFileSync(c, data);
      return c;
    } catch (e) {
      if (pokus >= 4) throw new Error(`${a.soubor}: ${e.message}`);
      console.warn(`${a.soubor}: ${e.message}, zkouším znovu…`);
      await new Promise((r) => setTimeout(r, 3000 * pokus));
    }
  }
}

function rozbal(archiv, kam) {
  execFileSync('7z', ['x', '-y', `-o${kam}`, archiv], { stdio: 'ignore' });
}

const dll = await stahni(ARCHIVY.dll);
const kon = await stahni(ARCHIVY.konzole);
rozbal(dll, path.join(tmp, 'dll'));
rozbal(kon, path.join(tmp, 'kon'));

fs.rmSync(cil, { recursive: true, force: true });
fs.mkdirSync(path.join(cil, 'lib', 'ngspice'), { recursive: true });
const kopiruj = (z, na) => fs.copyFileSync(z, na);
const dllSlozka = path.join(tmp, 'dll', 'Spice64_dll', 'dll-vs');
for (const f of ['ngspice.dll', 'libomp140.x86_64.dll']) kopiruj(path.join(dllSlozka, f), path.join(cil, f));
for (const f of ['sndfile.dll', 'samplerate.dll']) kopiruj(path.join(tmp, 'kon', 'Spice64', 'bin', f), path.join(cil, f));
const cm = path.join(tmp, 'dll', 'Spice64_dll', 'lib', 'ngspice');
for (const f of fs.readdirSync(cm).filter((x) => x.endsWith('.cm'))) kopiruj(path.join(cm, f), path.join(cil, 'lib', 'ngspice', f));
const spinit = path.join(tmp, 'dll', 'Spice64_dll', 'share', 'ngspice', 'scripts', 'spinit');
if (fs.existsSync(spinit)) {
  fs.mkdirSync(path.join(cil, 'share', 'ngspice', 'scripts'), { recursive: true });
  kopiruj(spinit, path.join(cil, 'share', 'ngspice', 'scripts', 'spinit'));
}
fs.writeFileSync(path.join(cil, 'VERZE.txt'), `ngspice ${VERZE} (${ZDROJ})\nLicence: BSD a další, viz https://ngspice.sourceforge.io/\n`);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`ngspice ${VERZE} pro Windows připraven v ${cil}:`);
for (const f of fs.readdirSync(cil, { recursive: true })) console.log('  ' + f);
