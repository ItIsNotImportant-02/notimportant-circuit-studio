import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
