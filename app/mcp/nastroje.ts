/**
 * Nástroje MCP nad pracovním prostorem (soubory, bloky, simulace). Používá je samostatný
 * server (mcp/server.ts, stdio) i server uvnitř běžící aplikace (mcp/zivy.ts).
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Sluzby } from '../sluzby/sluzby';
import { schemaObvodu } from '../jadro/schemata';
import { generujNetlist } from '../jadro/netlist';
import { testovaciObvod } from '../jadro/bloky';
import { najdiAnalyzu, napetiPracovnihoBodu } from '../jadro/vysledky';
import type { Obvod, VariantaBloku } from '../jadro/model';
import { variantyBloku, blokVarianty, kontrolaVariant, duplikujVariantu } from '../jadro/varianty';

export const INSTRUKCE_SOUBORY = 'Nástroje simulátoru NotImportant Circuit Studio. Bloky neměň přímo: použij navrhni_zmenu. Před návrhem vzorce ho ověř přes spust_testy_bloku nebo simuluj_blok.';

export async function vytvorServer(sluzby: Sluzby, server = new McpServer({ name: 'nics', version: '0.1.0' }, { instructions: INSTRUKCE_SOUBORY })): Promise<McpServer> {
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

  server.registerTool(
    'varianty_bloku',
    { description: 'Varianty vnitřku bloku (ideální, reálné, s díly): id, druh, součástky, parametry navíc a kontrola, že mají stejné porty jako rozhraní. Ideální varianta je blok.vnitrek, další jsou v blok.varianty.', inputSchema: { id: z.string(), verze } },
    async ({ id, verze: v }) => {
      const b = await sluzby.nactiBalik(id, v);
      return text({
        rozhrani: b.blok.porty,
        varianty: variantyBloku(b.blok).map((x) => {
          const vb = blokVarianty(b.blok, x.id);
          return { ...x, soucastky: vb.vnitrek.soucastky.map((s) => ({ ref: s.ref, typ: s.typ, hodnoty: s.hodnoty, dil: s.dil })), parametryNavic: b.blok.varianty?.find((y) => y.id === x.id)?.parametry ?? [] };
        }),
        kontrola: kontrolaVariant(b.blok),
        pouziti: 'V obvodu: instance.varianta = id, nebo nic = podle přepínače Modely (Ideální → ideální, Reálné → první reálná, Díly → první s díly).',
      });
    },
  );

  server.registerTool(
    'navrhni_variantu',
    {
      description: 'Navrhne novou nebo upravenou variantu bloku (Jakub ji schválí v editoru bloku). Bez vnitrku vznikne kopie varianty `zdroj` (výchozí ideální), kterou pak upravíš dalším návrhem. Vnitřek = { soucastky, bloky, kresba } ve stejných souřadnicích jako ideální varianta; porty (značky „port“) musí odpovídat rozhraní, napájecí smí chybět.',
      inputSchema: {
        id: z.string(),
        varianta: z.object({ id: z.string().optional(), nazev: z.string(), druh: z.enum(['idealni', 'realna', 'dil']), vnitrek: z.unknown().optional(), parametry: z.array(z.object({ id: z.string(), jednotka: z.string(), vychozi: z.string(), popis: z.string().optional() })).optional(), popis: z.string().optional() }),
        zdroj: z.string().optional(),
        zduvodneni: z.string(),
      },
    },
    async ({ id, varianta, zdroj, zduvodneni }) => {
      const b = await sluzby.nactiBalik(id, 'koncept');
      const zaklad = duplikujVariantu(b.blok, zdroj ?? 'idealni', varianta.nazev, varianta.druh);
      const nova: VariantaBloku = { ...zaklad, id: varianta.id ?? zaklad.id, popis: varianta.popis, parametry: varianta.parametry ?? zaklad.parametry, vnitrek: varianta.vnitrek ? (varianta.vnitrek as VariantaBloku['vnitrek']) : zaklad.vnitrek };
      const i = b.blok.varianty?.findIndex((x) => x.id === nova.id) ?? -1;
      const kontrola = kontrolaVariant({ ...b.blok, varianty: [...(b.blok.varianty ?? []).filter((x) => x.id !== nova.id), nova] });
      const cesta = !b.blok.varianty ? '/blok/varianty' : i >= 0 ? `/blok/varianty/${i}` : '/blok/varianty/-';
      const hodnota = !b.blok.varianty ? [nova] : nova;
      const n = await sluzby.pridejNavrh(id, { cesta, operace: i >= 0 ? 'nahradit' : 'pridat', hodnota, zduvodneni, overeni: kontrola.length ? { stav: 'chyba', detail: kontrola.map((h) => h.zprava).join(' ') } : { stav: 'neovereno' }, autor: 'Claude' });
      return text({ navrh: n, kontrola });
    },
  );

  server.registerTool('pozadavky', { description: 'Otevřené požadavky od Jakuba ke všem blokům (nebo k jednomu).', inputSchema: { id: z.string().optional() } }, async ({ id }) => {
    const bloky = id ? [id] : (await sluzby.prehled()).bloky.map((b) => b.id);
    const out: Array<{ blok: string; text: string; akce?: string; vytvoreno: string }> = [];
    for (const b of bloky) for (const p of (await sluzby.navrhy(b)).pozadavky.filter((x) => x.stav === 'otevreny')) out.push({ blok: b, text: p.text, akce: p.akce, vytvoreno: p.vytvoreno });
    return text(out);
  });

  return server;
}

