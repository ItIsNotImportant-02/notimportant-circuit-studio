// Sestavení Node částí (hlavní proces Electronu, simulační proces, MCP server, CLI, vývojový server).
import { build } from 'esbuild';
import fs from 'node:fs';

const verze = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const spolecne = { bundle: true, platform: 'node', target: 'node20', sourcemap: true, external: ['koffi', 'electron', 'electron-updater'], logLevel: 'warning', define: { 'process.env.NICS_VERZE': JSON.stringify(verze) } };
const esm = { ...spolecne, format: 'esm', banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" } };

await Promise.all([
  build({ ...esm, entryPoints: ['simulace/worker.ts'], outfile: 'dist/simulace/worker.mjs' }),
  build({ ...spolecne, format: 'cjs', entryPoints: ['electron/main.ts'], outfile: 'dist/electron/main.cjs', define: { ...spolecne.define, 'import.meta.url': '__importMetaUrl' }, banner: { js: "const __importMetaUrl = require('url').pathToFileURL(__filename).href;" } }),
  build({ ...spolecne, format: 'cjs', entryPoints: ['electron/preload.ts'], outfile: 'dist/electron/preload.cjs' }),
  build({ ...esm, entryPoints: ['mcp/server.ts'], outfile: 'dist/mcp/server.mjs' }),
  build({ ...esm, entryPoints: ['cli/cli.ts'], outfile: 'dist/cli/cli.mjs' }),
  build({ ...esm, entryPoints: ['simulace/ngspice.ts'], outfile: 'dist/simulace/ngspice-kandidati.mjs' }),
  build({ ...esm, entryPoints: ['sluzby/dev-server.ts'], outfile: 'dist/dev/server.mjs' }),
  build({ ...esm, entryPoints: ['sluzby/cloud-cli.ts'], outfile: 'dist/cloud/server.mjs' }),
]);
console.log('sestaveno: dist/');
