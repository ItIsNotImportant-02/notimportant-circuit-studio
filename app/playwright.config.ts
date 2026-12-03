import { defineConfig } from '@playwright/test';
import fs from 'node:fs';

/**
 * E2E testy rozhraní proti vývojovému HTTP serveru (stejné služby jako v Electronu,
 * jen přes /api/<metoda>). Prostor i data jsou v dočasné složce, ukázky se kopírují znovu.
 * Prohlížeč: předinstalovaný Chromium (PW_CHROMIUM), jinak ten, který stáhne `npx playwright install`.
 */
const PORT = Number(process.env.E2E_PORT ?? 5199);
const chromium = process.env.PW_CHROMIUM ?? (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const tmp = process.env.E2E_TMP ?? `${process.platform === 'win32' ? process.env.TEMP : '/tmp'}/nics-e2e-${PORT}`;

export default defineConfig({
  testDir: 'testy/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    trace: 'off',
    launchOptions: chromium ? { executablePath: chromium, args: ['--no-sandbox'] } : {},
  },
  webServer: {
    command: `node skripty/smaz.mjs "${tmp}" && node dist/dev/server.mjs`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { PORT: String(PORT), NICS_DATA: `${tmp}/data`, NICS_PROSTOR: `${tmp}/prostor`, NICS_CLOUD_SLOZKA: `${tmp}/Google Drive` },
  },
});
