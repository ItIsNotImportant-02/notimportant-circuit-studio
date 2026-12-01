// Sestavení Node částí (hlavní proces Electronu, simulační proces, MCP server, CLI, vývojový server).
import { build } from 'esbuild';

const spolecne = { bundle: true, platform: 'node', target: 'node20', sourcemap: true, external: ['koffi', 'electron'], logLevel: 'warning' };
const esm = { ...spolecne, format: 'esm', banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" } };

await Promise.all([
  build({ ...esm, entryPoints: ['simulace/worker.ts'], outfile: 'dist/simulace/worker.mjs' }),
  build({ ...spolecne, format: 'cjs', entryPoints: ['electron/main.ts'], outfile: 'dist/electron/main.cjs', define: { 'import.meta.url': '__importMetaUrl' }, banner: { js: "const __importMetaUrl = require('url').pathToFileURL(__filename).href;" } }),
  build({ ...spolecne, format: 'cjs', entryPoints: ['electron/preload.ts'], outfile: 'dist/electron/preload.cjs' }),
  build({ ...esm, entryPoints: ['mcp/server.ts'], outfile: 'dist/mcp/server.mjs' }),
  build({ ...esm, entryPoints: ['cli/cli.ts'], outfile: 'dist/cli/cli.mjs' }),
  build({ ...esm, entryPoints: ['simulace/ngspice.ts'], outfile: 'dist/simulace/ngspice-kandidati.mjs' }),
  build({ ...esm, entryPoints: ['sluzby/dev-server.ts'], outfile: 'dist/dev/server.mjs' }),
]);
console.log('sestaveno: dist/');
