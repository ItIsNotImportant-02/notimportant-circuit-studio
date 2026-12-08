import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/**
 * Kouřový test desktopové aplikace: spustí Electron (hlavní proces + worker se simulací),
 * otevře ukázkový obvod a spustí simulaci. Na Linuxu bez displeje pouštět přes xvfb-run.
 */
const maDisplej = process.platform !== 'linux' || !!process.env.DISPLAY;

test.skip(!maDisplej, 'chybí displej (spusť přes xvfb-run)');

test('Electron: otevře obvod a nasimuluje ho přes IPC', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nics-electron-'));
  // NICS_ELECTRON_EXE = cesta k zabalené aplikaci (release/…), jinak se spouští zdrojový adresář.
  const exe = process.env.NICS_ELECTRON_EXE;
  const aplikace = await electron.launch({
    ...(exe ? { executablePath: exe, args: ['--no-sandbox'] } : { args: ['.', '--no-sandbox'] }),
    env: { ...process.env, NICS_DATA: path.join(tmp, 'data'), NICS_PROSTOR: path.join(tmp, 'prostor') },
  });
  try {
    const okno = await aplikace.firstWindow();
    const chyby: string[] = [];
    okno.on('pageerror', (e) => chyby.push(e.message));
    await expect(okno.getByTestId('obvod-dva-delice')).toBeVisible({ timeout: 20_000 });
    expect(await okno.evaluate(() => typeof (window as unknown as { nics?: unknown }).nics)).toBe('object');
    await okno.getByTestId('obvod-dva-delice').click();
    await okno.getByTestId('spustit').click();
    await expect(okno.getByTestId('uzel-A')).toContainText(/4(,0+)?\s*V/, { timeout: 20_000 });
    expect(chyby).toEqual([]);
  } finally {
    await aplikace.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Electron: jedna nabídka (bez nativní lišty) a Claude ovládá aplikaci přes živé MCP', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nics-electron-'));
  const port = 5287;
  const exe = process.env.NICS_ELECTRON_EXE;
  const aplikace = await electron.launch({
    ...(exe ? { executablePath: exe, args: ['--no-sandbox'] } : { args: ['.', '--no-sandbox'] }),
    env: { ...process.env, NICS_DATA: path.join(tmp, 'data'), NICS_PROSTOR: path.join(tmp, 'prostor'), NICS_MCP_PORT: String(port), NICS_ZAVRIT_BEZ_DOTAZU: '1' },
  });
  const klient = new Client({ name: 'test', version: '1.0.0' });
  try {
    const okno = await aplikace.firstWindow();
    await expect(okno.getByTestId('obvod-dva-delice')).toBeVisible({ timeout: 20_000 });
    // chyba 6: na Windows/Linuxu žádná nativní nabídka nad vlastní lištou
    if (process.platform !== 'darwin') expect(await aplikace.evaluate(({ Menu }) => Menu.getApplicationMenu() === null)).toBe(true);

    await klient.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    const nastroje = (await klient.listTools()).tools.map((t) => t.name);
    expect(nastroje).toEqual(expect.arrayContaining(['aplikace_stav', 'aplikace_obvod', 'aplikace_uprav', 'aplikace_simuluj', 'aplikace_snimek', 'seznam_bloku']));
    const volej = async (jm: string, a: Record<string, unknown> = {}) => {
      const r = (await klient.callTool({ name: jm, arguments: a })) as { content: Array<{ type: string; text?: string; data?: string }>; isError?: boolean };
      if (r.isError) throw new Error(r.content.map((c) => c.text).join(' '));
      return r.content[0];
    };
    const json = async (jm: string, a: Record<string, unknown> = {}) => JSON.parse((await volej(jm, a)).text!);

    // Claude otevře obvod – uživatel ho vidí v okně
    await json('aplikace_otevri', { obvod: 'dva-delice' });
    await expect(okno.getByTestId('platno')).toBeVisible();
    expect((await json('aplikace_stav')).dokument.id).toBe('dva-delice');

    // přidá rezistor (bez uložení), objeví se na plátně a v historii Zpět
    const po = await json('aplikace_uprav', { upravy: [{ op: 'pridej_soucastku', typ: 'rezistor', ref: 'RC1', x: 70, y: 0, hodnoty: { hodnota: '1k' } }] });
    expect(po.obvod.soucastky.some((s: { ref: string }) => s.ref === 'RC1')).toBe(true);
    await expect(okno.locator('[data-ref="RC1"]')).toBeAttached();
    expect((await json('aplikace_stav')).neulozeno).toBe(true);
    await expect(okno.getByTestId('claude-aktivni')).toBeVisible();

    // nepřipojený rezistor: simulace vrátí srozumitelnou chybu kontroly zapojení
    const spatne = await json('aplikace_simuluj');
    expect(spatne.ok).toBe(false);
    expect(JSON.stringify(spatne.hlaseni)).toContain('RC1');

    // snímek okna
    const snimek = await volej('aplikace_snimek');
    expect(snimek.type).toBe('image');
    expect(snimek.data!.length).toBeGreaterThan(1000);

    // Zpět vrátí Claudovu úpravu
    await json('aplikace_zpet');
    await expect(okno.locator('[data-ref="RC1"]')).toHaveCount(0);

    // simulace v aplikaci: stejné výsledky jako tlačítko Spustit
    const v = await json('aplikace_simuluj');
    expect(v.napetiUzlu.A).toBeCloseTo(4, 3);
    await expect(okno.getByTestId('uzel-A')).toContainText(/4(,0+)?\s*V/);

    // chybná úprava nic nezmění a vrátí srozumitelnou chybu
    await expect(volej('aplikace_uprav', { upravy: [{ op: 'nastav', ref: 'NENI', parametr: 'hodnota', hodnota: '1' }] })).rejects.toThrow(/neexistuje/);

    // nové prvky přes živé MCP: šipka napětí, čitelná jména uzlů; obrazovka domov se opravdu přepne (chyba 10)
    const s = await json('aplikace_uprav', { upravy: [{ op: 'pridej_sipku', druh: 'napeti', a: { x: 0, y: 0 }, b: { x: 0, y: 5 } }] });
    expect(s.obvod.sipky).toHaveLength(1);
    expect(s.obvod.nazvyUzlu['0']).toBe('GND');
    await expect(okno.locator('[data-sipka]')).toHaveCount(1);
    await json('aplikace_zpet');
    expect((await json('aplikace_otevri', { obrazovka: 'domov' })).obrazovka.typ).toBe('domov');
    await expect(okno.getByTestId('obvod-dva-delice')).toBeVisible();
  } finally {
    await klient.close().catch(() => undefined);
    await aplikace.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Electron: aktualizace z aplikace (předstíraná verze) – upozornění, stažení, restart', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nics-electron-'));
  const exe = process.env.NICS_ELECTRON_EXE;
  const aplikace = await electron.launch({
    ...(exe ? { executablePath: exe, args: ['--no-sandbox'] } : { args: ['.', '--no-sandbox'] }),
    env: { ...process.env, NICS_DATA: path.join(tmp, 'data'), NICS_PROSTOR: path.join(tmp, 'prostor'), NICS_MCP: '0', NICS_AKTUALIZACE_TEST: '99.0.0', NICS_ZAVRIT_BEZ_DOTAZU: '1' },
  });
  try {
    const okno = await aplikace.firstWindow();
    await expect(okno.getByTestId('obvod-dva-delice')).toBeVisible({ timeout: 20_000 });
    const upozorneni = okno.getByTestId('aktualizace-upozorneni');
    await expect(upozorneni).toContainText('Nová verze 99.0.0', { timeout: 10_000 });
    await upozorneni.click();
    await expect(okno.getByTestId('aktualizace-poznamky')).toContainText('Oprava chyb');
    await okno.getByTestId('aktualizace-stahnout').click();
    await expect(upozorneni).toContainText('Restartovat a aktualizovat', { timeout: 10_000 });
    await expect(okno.getByTestId('aktualizace-restart')).toBeVisible();
    // Předvolby: verze a ruční kontrola
    const verze = await aplikace.evaluate(({ app }) => app.getVersion());
    await okno.getByTestId('aktualizace-restart').click();
    await expect(upozorneni).toHaveCount(0);
    await okno.keyboard.press('Control+Comma');
    await expect(okno.getByTestId('aktualizace-stav')).toContainText(`verze ${verze}`, { timeout: 10_000 });
    await okno.getByTestId('aktualizace-zkontrolovat').click();
    await expect(okno.getByTestId('aktualizace-stav')).toContainText('nová verze 99.0.0');
  } finally {
    await aplikace.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
