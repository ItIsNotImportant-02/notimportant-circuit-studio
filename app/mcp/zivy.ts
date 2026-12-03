/**
 * MCP server uvnitř běžící aplikace: Claude vidí a ovládá to, co má Jakub právě otevřené
 * (neuložené změny, výběr, výsledky), kreslí do schématu, spouští simulace a dělá snímky okna.
 *
 * Běží na http://127.0.0.1:<port>/mcp (Streamable HTTP, bez stavu). Jen na tomto počítači:
 * naslouchá na 127.0.0.1 a odmítá požadavky z prohlížeče (hlavička Origin).
 * Připojení v Claude Code:  claude mcp add --transport http nics-zivy http://127.0.0.1:5181/mcp
 */
import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import type { Sluzby } from '../sluzby/sluzby';
import { vytvorServer, INSTRUKCE_SOUBORY } from './nastroje';

export const VYCHOZI_PORT_MCP = 5181;

/** Zavolá akci v rozhraní (renderer) a počká na odpověď. */
export type Most = (akce: string, argumenty: Record<string, unknown>) => Promise<unknown>;

export interface MoznostiZivehoMcp {
  sluzby: Sluzby;
  most: Most;
  /** snímek okna jako PNG (base64), pokud je okno otevřené */
  snimek?: () => Promise<string | undefined>;
  port?: number;
  /** volá se při každém požadavku Clauda (pro indikaci v aplikaci) */
  priPozadavku?: () => void;
}

const INSTRUKCE_ZIVE = `${INSTRUKCE_SOUBORY}
Živé ovládání: nástroje aplikace_* pracují s tím, co má uživatel právě otevřené v okně programu (i neuložené).
Nejdřív zavolej aplikace_stav, pak aplikace_obvod. Souřadnice jsou v dílcích mřížky (osa y dolů), vývody
součástek leží na mřížce; uzly vzniknou z vodičů a návěští (stejné jméno = stejný uzel, GND = zem).
Po úpravě zkontroluj v aplikace_obvod pole "uzly" u součástek a spusť aplikace_simuluj.
Každá aplikace_uprav je jeden krok v historii Zpět. Nic neukládej bez požádání (aplikace_uloz).`;

const text = (x: unknown) => ({ content: [{ type: 'text' as const, text: typeof x === 'string' ? x : JSON.stringify(x, null, 2) }] });

const bod = z.object({ x: z.number(), y: z.number() });
const uprava = z.discriminatedUnion('op', [
  z.object({ op: z.literal('pridej_soucastku'), typ: z.string().describe('typ součástky, např. rezistor, kondenzator, zdroj_napeti, zem, port, oz…'), ref: z.string().optional(), x: z.number(), y: z.number(), rot: z.number().optional(), zrcadlo: z.boolean().optional(), hodnoty: z.record(z.string(), z.string()).optional() }),
  z.object({ op: z.literal('nastav'), ref: z.string(), parametr: z.string(), hodnota: z.string() }),
  z.object({ op: z.literal('prejmenuj'), ref: z.string(), novy: z.string() }),
  z.object({ op: z.literal('presun'), ref: z.string(), x: z.number(), y: z.number(), rot: z.number().optional(), zrcadlo: z.boolean().optional() }),
  z.object({ op: z.literal('smaz'), ref: z.string() }),
  z.object({ op: z.literal('pridej_vodic'), body: z.array(bod).min(2).describe('lomená čára jen vodorovně/svisle') }),
  z.object({ op: z.literal('smaz_vodic'), id: z.string() }),
  z.object({ op: z.literal('pridej_navesti'), nazev: z.string(), x: z.number(), y: z.number() }),
  z.object({ op: z.literal('smaz_navesti'), id: z.string() }),
  z.object({ op: z.literal('vloz_blok'), id: z.string(), verze: z.union([z.number().int().positive(), z.literal('koncept')]).optional(), ref: z.string().optional(), x: z.number(), y: z.number(), rot: z.number().optional(), parametry: z.record(z.string(), z.string()).optional() }),
  z.object({ op: z.literal('nastav_analyzy'), analyzy: z.array(z.record(z.string(), z.unknown())) }),
  z.object({ op: z.literal('nastav_obvod'), nazev: z.string().optional(), popis: z.string().optional(), predmet: z.string().optional() }),
  z.object({ op: z.literal('pridej_sipku'), druh: z.enum(['napeti', 'proud']), a: bod.describe('napětí: uzel A (začátek); proud: bod na vodiči/součástce'), b: bod.describe('napětí: uzel B nebo GND (hrot), U = V(a) − V(b); proud: bod dál ve směru proudu'), popis: z.string().optional() }),
  z.object({ op: z.literal('smaz_sipku'), id: z.string() }),
  z.object({ op: z.literal('pridej_panel'), ref: z.string().describe('voltmetr, ampérmetr nebo laboratorní zdroj'), x: z.number(), y: z.number() }),
  z.object({ op: z.literal('smaz_panel'), ref: z.string() }),
  z.object({ op: z.literal('posun_popisek'), id: z.string().describe('id nebo název návěští (názvu uzlu)'), dx: z.number(), dy: z.number() }),
  z.object({
    op: z.literal('nastav_zobrazeni'),
    id: z.string().describe('ref součástky, id nebo jméno názvu uzlu, id šipky, id panelu nebo ref jeho přístroje'),
    zobrazeni: z.record(z.string(), z.unknown()).optional().describe('součástka: {nazev, hodnota, proud, napeti} true/false; název uzlu: {druh: jmeno|proti_gnd|proti_uzlu, uzel, zobrazeniAC}'),
    posun: bod.nullable().optional().describe('název uzlu: posun popisku od bodu; šipka: posun čáry (null = vrátit)'),
    posunPopisku: bod.nullable().optional().describe('součástka nebo šipka: posun popisku'),
    posunUdaje: bod.nullable().optional().describe('voltmetr/ampérmetr: posun údaje vedle značky'),
    spojnice: z.enum(['vzdy', 'vyber', 'nikdy']).nullable().optional(),
    zamceno: z.boolean().optional().describe('zamknout popisky / anotaci proti odtažení'),
  }),
  z.object({ op: z.literal('nastav_variantu'), ref: z.string().describe('ref instance bloku'), varianta: z.string().describe('id varianty (idealni, realna…) nebo auto = podle přepínače Modely') }),
  z.object({ op: z.literal('nastav_napajeni'), sit: z.string().describe('jméno napájecí sítě, např. VCC'), napeti: z.string().nullable().describe('napětí, např. 12 nebo -12; null = výchozí (VCC 15 V, VEE −15 V)') }),
]);

export async function vytvorZivyServer(m: MoznostiZivehoMcp): Promise<McpServer> {
  const server = new McpServer({ name: 'nics-zivy', version: '0.1.0' }, { instructions: INSTRUKCE_ZIVE });
  await vytvorServer(m.sluzby, server);
  const akce = async (a: string, arg: Record<string, unknown> = {}) => text(await m.most(a, arg));

  server.registerTool('aplikace_stav', { description: 'Co je v aplikaci právě otevřené: obrazovka, obvod/blok, neuložené změny, výběr, nástroj, úroveň modelů, poslední hlášky, seznam obvodů a bloků v prostoru.', inputSchema: {} }, () => akce('stav'));
  server.registerTool('aplikace_obvod', { description: 'Otevřený obvod tak, jak je teď v editoru (i neuložený): součástky s hodnotami, polohou a uzly na vývodech, bloky, vodiče, návěští, analýzy a souhrn posledního výsledku simulace.', inputSchema: {} }, () => akce('obvod'));
  server.registerTool(
    'aplikace_uprav',
    { description: 'Upraví otevřené schéma (jeden krok Zpět): přidá/přesune/smaže součástky a bloky, nastaví hodnoty, kreslí vodiče a názvy uzlů (návěští), šipky napětí a proudu, panely přístrojů, mění analýzy. Úpravy se provedou všechny, nebo žádná. Vrací nový stav obvodu s uzly.', inputSchema: { upravy: z.array(uprava).min(1) } },
    ({ upravy }) => akce('uprav', { upravy }),
  );
  server.registerTool('aplikace_simuluj', { description: 'Spustí simulaci otevřeného obvodu v aplikaci (jako F5) a vrátí hlášení, napětí uzlů, proudy a přehled analýz. Výsledek uvidí i uživatel.', inputSchema: {} }, () => akce('simuluj'));
  server.registerTool(
    'aplikace_otevri',
    { description: 'Otevře v aplikaci obvod (id), editor bloku (id) nebo obrazovku (domov, katalog, pristroje, predvolby, editor).', inputSchema: { obvod: z.string().optional(), blok: z.string().optional(), obrazovka: z.enum(['domov', 'editor', 'katalog', 'pristroje', 'predvolby']).optional() } },
    (a) => akce('otevri', a),
  );
  server.registerTool(
    'aplikace_blok_z_ohraniceni',
    {
      description:
        'Udělá z části otevřeného obvodu nový blok: obdélník (x1, y1, x2, y2 v dílcích) ohraničí součástky, vodiče protínající hranici se stanou porty přesně v místě průsečíku. Obsah se nahradí instancí bloku stejného tvaru. Bez `porty` se jména navrhnou z názvů uzlů (GND u země, IN vlevo, OUT vpravo). Jen když o to uživatel požádá.',
      inputSchema: { x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), id: z.string().describe('id bloku, např. delic-napeti'), nazev: z.string(), porty: z.array(z.string()).optional().describe('jména portů v pořadí: vlevo shora, nahoře zleva, vpravo shora, dole zleva') },
    },
    (a) => akce('blok_z_ohraniceni', a),
  );
  // správa bloků (chyba 59)
  server.registerTool('aplikace_vydej_blok', { description: 'Uloží otevřené zapojení bloku do konceptu, spustí testy a vydá novou verzi. Jen když o to uživatel požádá.', inputSchema: { id: z.string(), poznamka: z.string().describe('co se ve verzi změnilo') } }, (a) => akce('blok_vydej', a));
  server.registerTool('aplikace_smaz_blok', { description: 'Smaže blok (přesune do koše prostoru kos/bloky). Uživatel to musí v aplikaci potvrdit; používaný blok smazat nejde. Jen když o to uživatel požádá.', inputSchema: { id: z.string() } }, (a) => akce('blok_smaz', a));
  server.registerTool('aplikace_prejmenuj_blok', { description: 'Změní zobrazovaný název bloku (v konceptu); id zůstává.', inputSchema: { id: z.string(), nazev: z.string() } }, (a) => akce('blok_prejmenuj', a));
  server.registerTool('aplikace_duplikuj_blok', { description: 'Vytvoří nový blok jako kopii konceptu (nebo poslední verze) jiného bloku.', inputSchema: { id: z.string(), noveId: z.string().describe('id nového bloku, malá písmena a pomlčky'), nazev: z.string().optional() } }, (a) => akce('blok_duplikuj', a));
  server.registerTool('aplikace_navrhy', { description: 'Návrhy změn bloku: bez `navrh` je vypíše, s `navrh` a `akce` jeden přijme nebo odmítne.', inputSchema: { id: z.string(), navrh: z.string().optional(), akce: z.enum(['prijmi', 'odmitni']).optional() } }, (a) => akce('blok_navrhy', a));
  server.registerTool('aplikace_testuj_blok', { description: 'Spustí testy bloku (vzorec vs. ngspice) a výsledek ukáže v aplikaci.', inputSchema: { id: z.string(), verze: z.union([z.number().int().positive(), z.literal('koncept')]).optional() } }, (a) => akce('blok_testuj', a));
  server.registerTool('aplikace_uloz', { description: 'Uloží otevřený obvod (nebo zapojení bloku do konceptu) jako Ctrl+S. Jen když o to uživatel požádá.', inputSchema: {} }, () => akce('uloz'));
  server.registerTool('aplikace_zpet', { description: 'Vrátí poslední úpravu (Ctrl+Z).', inputSchema: {} }, () => akce('zpet'));
  server.registerTool('aplikace_vpred', { description: 'Znovu provede vrácenou úpravu (Ctrl+Y).', inputSchema: {} }, () => akce('vpred'));
  server.registerTool('aplikace_vyber', { description: 'Označí prvky ve schématu (uživatel je uvidí zvýrazněné). id: s:REF součástka, b:REF blok, w:ID vodič, n:ID návěští.', inputSchema: { ids: z.array(z.string()) } }, (a) => akce('vyber', a));
  server.registerTool('aplikace_hlaska', { description: 'Ukáže uživateli krátkou zprávu v aplikaci.', inputSchema: { text: z.string(), druh: z.enum(['info', 'ok', 'chyba']).optional() } }, (a) => akce('hlaska', a));
  server.registerTool('aplikace_snimek', { description: 'Snímek okna aplikace (PNG) – co uživatel právě vidí.', inputSchema: {} }, async () => {
    const png = await m.snimek?.();
    if (!png) return text('Okno aplikace není k dispozici.');
    return { content: [{ type: 'image' as const, data: png, mimeType: 'image/png' }] };
  });
  return server;
}

/** Spustí HTTP server s MCP. Vrátí funkci pro zastavení. */
export async function spustZivyMcp(m: MoznostiZivehoMcp): Promise<{ port: number; zastav: () => Promise<void> }> {
  const port = m.port ?? VYCHOZI_PORT_MCP;
  const srv = http.createServer(async (req, res) => {
    try {
      // ochrana proti stránkám v prohlížeči (DNS rebinding, CSRF): klient MCP Origin neposílá
      if (req.headers.origin) {
        res.writeHead(403).end('Origin není povolen.');
        return;
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/mcp') {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('NotImportant Circuit Studio – MCP je na /mcp');
        return;
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' }).end();
        return;
      }
      m.priPozadavku?.();
      const server = await vytvorZivyServer(m);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(String((e as Error).message ?? e));
    }
  });
  await new Promise<void>((ok, chyba) => {
    srv.once('error', chyba);
    srv.listen(port, '127.0.0.1', () => ok());
  });
  const adresa = srv.address();
  return {
    port: typeof adresa === 'object' && adresa ? adresa.port : port,
    zastav: () => new Promise<void>((ok) => srv.close(() => ok())),
  };
}
