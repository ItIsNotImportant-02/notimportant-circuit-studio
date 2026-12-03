/**
 * Vývojový a testovací server: obsluhuje sestavené rozhraní a API přes HTTP.
 * Umožňuje spustit program v prohlížeči (i bez Electronu) a testovat ho Playwrightem.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Sluzby } from './sluzby';
import { jeMetodaApi } from './api';

const tady = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(tady, '..');
const port = Number(process.env.PORT ?? 5180);
const data = process.env.NICS_DATA ?? path.join(dist, '..', '.nics-dev');

const sluzby = Sluzby.sKlientem({
  souborPredvoleb: path.join(data, 'predvolby.json'),
  ukazky: path.join(dist, '..', 'knihovna', 'ukazky'),
  worker: path.join(dist, 'simulace', 'worker.mjs'),
  resourcesDir: path.join(dist, '..', 'resources'),
});
await sluzby.nactiPredvolby();
await sluzby.startCloudu();
if (process.env.NICS_PROSTOR) {
  await sluzby.vytvorProstor(process.env.NICS_PROSTOR, process.env.NICS_UKAZKY !== '0');
}

const TYPY: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.woff': 'font/woff' };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname.startsWith('/api/') && req.method === 'POST') {
      const metoda = url.pathname.slice(5);
      if (!jeMetodaApi(metoda)) {
        res.writeHead(404).end(JSON.stringify({ chyba: `Neznámá metoda ${metoda}` }));
        return;
      }
      let telo = '';
      for await (const c of req) telo += c;
      const argumenty = telo ? (JSON.parse(telo) as unknown[]) : [];
      try {
        const f = sluzby[metoda] as (...a: unknown[]) => unknown;
        const vysledek = await f.apply(sluzby, argumenty);
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, data: vysledek ?? null }));
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, chyba: (e as Error).message }));
      }
      return;
    }
    const soubor = path.join(dist, 'rozhrani', url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (!soubor.startsWith(path.join(dist, 'rozhrani'))) {
      res.writeHead(403).end();
      return;
    }
    const obsah = await fs.readFile(soubor);
    res.writeHead(200, { 'Content-Type': TYPY[path.extname(soubor)] ?? 'application/octet-stream' }).end(obsah);
  } catch {
    res.writeHead(404).end('Nenalezeno');
  }
});
server.listen(port, () => console.log(`NotImportant Circuit Studio běží na http://localhost:${port}`));
process.on('SIGTERM', () => {
  sluzby.ukonci();
  server.close();
  process.exit(0);
});
