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
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { Sluzby } from '../sluzby/sluzby';
import { schemaObvodu } from '../jadro/schemata';
import { generujNetlist } from '../jadro/netlist';
import { testovaciObvod } from '../jadro/bloky';
import { najdiAnalyzu, napetiPracovnihoBodu } from '../jadro/vysledky';
import type { Obvod } from '../jadro/model';

const tady = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(tady, '..');
const arg = (jm: string) => {
  const i = process.argv.indexOf(jm);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const prostor = arg('--prostor') ?? process.env.NICS_PROSTOR ?? process.cwd();

export async function vytvorServer(sluzby: Sluzby): Promise<McpServer> {
  const server = new McpServer({ name: 'nics', version: '0.1.0' }, { instructions: 'Nástroje simulátoru NotImportant Circuit Studio. Bloky neměň přímo: použij navrhni_zmenu. Před návrhem vzorce ho ověř přes spust_testy_bloku nebo simuluj_blok.' });
  const text = (x: unknown) => ({ content: [{ type: 'text' as const, text: typeof x === 'string' ? x : JSON.stringify(x, null, 2) }] });
  const verze = z.union([z.number().int().positive(), z.literal('koncept')]).default('koncept');

  server.registerTool('seznam_bloku', { description: 'Seznam bloků v knihovně: verze, úplnost, ověření, kde se používají, čekající návrhy.', inputSchema: {} }, async () => text((await sluzby.prehled()).bloky));

  server.registerTool('nacti_blok', { description: 'Načte blok (blok.json, testy, poznámky) v zadané verzi nebo konceptu.', inputSchema: { id: z.string(), verze } }, async ({ id, verze: v }) => text(await sluzby.nactiBalik(id, v)));

  server.registerTool('netlist_bloku', { description: 'SPICE netlist testovacího obvodu s blokem (zdroj 1 V na vstupu, volné porty přes 1 TΩ).', inputSchema: { id: z.string(), verze, parametry: z.record(z.string(), z.string()).default({}) } }, async ({ id, verze: v, parametry }) => {
    const b = await sluzby.nactiBalik(id, v);
    const k = await sluzby.kontext();
    const vstup = b.blok.porty.find((p) => p.smer === 'vstup')?.id ?? b.blok.porty[0].id;
    const zem = b.blok.porty.find((p) => p.smer === 'zem')?.id ?? 'GND';
    const o = testovaciObvod(b.blok, { id, verze: v }, parametry, { [vstup]: { dc: '1', ac: '1' } }, zem);
    return text(generujNetlist(o, { bloky: (x) => (x.id === id ? b.blok : k.bloky?.(x)), dil: k.dil }).text);
  });

  server.registerTool(
    'simuluj_blok',
    { description: 'Změří veličinu bloku simulací (pracovní bod, R_vst/R_výst přes .tf, AC přenos, mezní kmitočet) pro zadané parametry. Vhodné k ověření vzorce před návrhem.', inputSchema: { id: z.string(), verze, parametry: z.record(z.string(), z.string()).default({}), vzorec: z.string().describe('id vzorce, jehož test (způsob měření) se použije') } },
    async ({ id, verze: v, parametry, vzorec }) => text(await sluzby.porovnaniVzorcu(id, v, parametry).then((r) => r.filter((x) => x.id === vzorec || !vzorec))),
  );

  server.registerTool('spust_testy_bloku', { description: 'Spustí všechny testy bloku (vzorec vs. ngspice pro všechny sady parametrů).', inputSchema: { id: z.string(), verze } }, async ({ id, verze: v }) => text(await sluzby.testujBlok(id, v)));

  server.registerTool('simuluj_obvod', { description: 'Simuluje obvod z pracovního prostoru (podle id) nebo zadaný jako JSON (nics-obvod/1). Vrací hlášení a napětí uzlů v pracovním bodě.', inputSchema: { id: z.string().optional(), obvod: z.unknown().optional() } }, async ({ id, obvod }) => {
    const o: Obvod = id ? await sluzby.nactiObvod(id) : (schemaObvodu.parse(obvod) as Obvod);
    const v = await sluzby.simuluj(o);
    const op = najdiAnalyzu(v, 'op');
    return text({ ok: v.ok, hlaseni: v.hlaseni, napeti: op && v.mapa ? napetiPracovnihoBodu(op, v.mapa) : undefined, analyzy: v.analyzy.map((a) => ({ plot: a.plot, typ: a.typ, vektory: Object.keys(a.vektory).length })), netlist: v.netlist });
  });

  server.registerTool('vyhledej_dil', { description: 'Vyhledá díl v katalogu (vestavěné + uživatelské díly).', inputSchema: { text: z.string().optional(), typ: z.string().optional() } }, async (f) => text(await sluzby.hledejDily(f)));

  server.registerTool(
    'navrhni_zmenu',
    {
      description: 'Zapíše návrh změny konceptu bloku do navrhy.json. Jakub ho v programu přijme, upraví nebo zamítne. cesta = JSON Pointer do balíku {blok, testy, poznamky}, např. /blok/vzorce/- (přidat na konec), /poznamky, /testy/-.',
      inputSchema: {
        id: z.string(),
        cesta: z.string().startsWith('/'),
        operace: z.enum(['pridat', 'nahradit', 'odebrat']),
        hodnota: z.unknown().optional(),
        zduvodneni: z.string(),
        overeni: z.object({ stav: z.enum(['ok', 'chyba', 'neovereno']), detail: z.string().optional() }).optional(),
      },
    },
    async (n) => text(await sluzby.pridejNavrh(n.id, { cesta: n.cesta, operace: n.operace, hodnota: n.hodnota, zduvodneni: n.zduvodneni, overeni: n.overeni ?? { stav: 'neovereno' }, autor: 'Claude' })),
  );

  server.registerTool('pozadavky', { description: 'Otevřené požadavky od Jakuba ke všem blokům (nebo k jednomu).', inputSchema: { id: z.string().optional() } }, async ({ id }) => {
    const bloky = id ? [id] : (await sluzby.prehled()).bloky.map((b) => b.id);
    const out: Array<{ blok: string; text: string; akce?: string; vytvoreno: string }> = [];
    for (const b of bloky) for (const p of (await sluzby.navrhy(b)).pozadavky.filter((x) => x.stav === 'otevreny')) out.push({ blok: b, text: p.text, akce: p.akce, vytvoreno: p.vytvoreno });
    return text(out);
  });

  return server;
}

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
