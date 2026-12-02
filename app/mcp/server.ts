/**
 * MCP server pro Claude Code: Claude si přes něj načte blok, sestaví netlist, spustí simulaci
 * a testy bloku, vyhledá díl a zapíše NÁVRH změny (do bloku přímo nepíše).
 *
 * Spuštění: node dist/mcp/server.mjs --prostor <složka pracovního prostoru>
 * V Claude Code: claude mcp add nics -- node <cesta>/dist/mcp/server.mjs --prostor <složka>
 */
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Sluzby } from '../sluzby/sluzby';
import { vytvorServer } from './nastroje';

export { vytvorServer };

const tady = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(tady, '..');
const arg = (jm: string) => {
  const i = process.argv.indexOf(jm);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const prostor = arg('--prostor') ?? process.env.NICS_PROSTOR ?? process.cwd();

const jeHlavni = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (jeHlavni) {
  const sluzby = Sluzby.sKlientem({
    souborPredvoleb: path.join(os.tmpdir(), 'nics-mcp-predvolby.json'),
    ukazky: path.join(dist, '..', 'knihovna', 'ukazky'),
    worker: path.join(dist, 'simulace', 'worker.mjs'),
    resourcesDir: path.join(dist, '..', 'resources'),
  });
  sluzby.predvolby.autor = 'Claude';
  await sluzby.otevriProstor(path.resolve(prostor));
  const server = await vytvorServer(sluzby);
  await server.connect(new StdioServerTransport());
}
