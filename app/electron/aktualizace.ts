/**
 * Aktualizace aplikace přímo z programu (electron-updater, GitHub Releases).
 *
 * Nainstalovaná verze (NSIS instalátor) si sama zkontroluje nové vydání při spuštění a pak
 * každé 4 hodiny, rozhraní ukáže upozornění vpravo nahoře, tlačítkem se update stáhne
 * a po restartu nainstaluje (bez průvodce instalací). Přenosná verze se sama přepsat neumí,
 * ta jen ukáže, že je nová verze, a odkaz ke stažení.
 *
 * Testovací režim: NICS_AKTUALIZACE_TEST=<verze> předstírá dostupnou verzi a stažení
 * (bez sítě), aby šlo rozhraní otestovat.
 */
import { app, ipcMain, shell, type BrowserWindow } from 'electron';

export type FazeAktualizace = 'nedostupne' | 'necinne' | 'kontroluji' | 'aktualni' | 'dostupna' | 'stahuji' | 'stazeno' | 'chyba';

export interface StavAktualizace {
  faze: FazeAktualizace;
  /** Verze, která právě běží. */
  verze: string;
  /** Nová verze (když je k dispozici). */
  nova?: string;
  /** Co je nového (text z vydání na GitHubu). */
  poznamky?: string;
  datum?: string;
  /** Průběh stahování 0–100. */
  procenta?: number;
  rychlost?: number;
  chyba?: string;
  /** Přenosná verze: update jen odkazem ke stažení. */
  prenosna?: boolean;
  /** Proč aktualizace nejde (vývojové spuštění apod.). */
  duvod?: string;
  zkontrolovano?: number;
}

const REPO = 'ItIsNotImportant-02/notimportant-circuit-studio';
const STRANKA_VYDANI = `https://github.com/${REPO}/releases/latest`;
const INTERVAL = 4 * 60 * 60 * 1000;

/** Porovná verze x.y.z: kladné, když a > b. */
export function porovnejVerze(a: string, b: string): number {
  const c = (v: string) => v.replace(/^v/, '').split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  const [x, y] = [c(a), c(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Poznámky k vydání jako prostý text (GitHub je vrací jako HTML). */
function textPoznamek(p: unknown): string | undefined {
  if (!p) return undefined;
  const s = Array.isArray(p) ? p.map((x: { note?: string | null }) => x.note ?? '').join('\n') : String(p);
  const t = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return t || undefined;
}

export function nastavAktualizace(okno: () => BrowserWindow | undefined, povoleno: () => boolean) {
  const stav: StavAktualizace = { faze: 'necinne', verze: app.getVersion() };
  const posli = () => {
    const o = okno();
    if (o && !o.isDestroyed()) o.webContents.send('nics:aktualizace', { ...stav });
  };
  const nastav = (zmena: Partial<StavAktualizace>) => {
    Object.assign(stav, zmena);
    posli();
  };

  const testovaci = process.env.NICS_AKTUALIZACE_TEST;
  const prenosna = !!process.env.PORTABLE_EXECUTABLE_DIR;
  stav.prenosna = prenosna;

  let zkontroluj: () => Promise<void>;
  let stahni: () => Promise<void>;
  let instaluj: () => void;

  if (testovaci) {
    // předstíraná aktualizace pro testy rozhraní
    zkontroluj = async () => {
      nastav({ faze: 'kontroluji', chyba: undefined });
      await new Promise((r) => setTimeout(r, 200));
      if (porovnejVerze(testovaci, stav.verze) > 0) nastav({ faze: 'dostupna', nova: testovaci, poznamky: 'Testovací vydání.\n• Oprava chyb', datum: new Date().toISOString(), zkontrolovano: Date.now() });
      else nastav({ faze: 'aktualni', zkontrolovano: Date.now() });
    };
    stahni = async () => {
      for (let p = 0; p <= 100; p += 25) {
        nastav({ faze: 'stahuji', procenta: p, rychlost: 1_500_000 });
        await new Promise((r) => setTimeout(r, 150));
      }
      nastav({ faze: 'stazeno', procenta: 100 });
    };
    instaluj = () => nastav({ faze: 'necinne', chyba: 'Testovací režim: instalace se jen předstírá.' });
  } else if (!app.isPackaged) {
    stav.faze = 'nedostupne';
    stav.duvod = 'Aktualizace fungují jen v nainstalované aplikaci (teď běží ze zdrojů).';
    zkontroluj = async () => posli();
    stahni = async () => undefined;
    instaluj = () => undefined;
  } else if (prenosna) {
    // přenosná verze: zjistit nejnovější vydání přes API GitHubu, nabídnout stažení
    zkontroluj = async () => {
      nastav({ faze: 'kontroluji', chyba: undefined });
      try {
        const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
        if (!r.ok) throw new Error(`GitHub odpověděl ${r.status}.`);
        const j = (await r.json()) as { tag_name: string; body?: string; published_at?: string };
        const nova = j.tag_name.replace(/^v/, '');
        if (porovnejVerze(nova, stav.verze) > 0) nastav({ faze: 'dostupna', nova, poznamky: textPoznamek(j.body), datum: j.published_at, zkontrolovano: Date.now() });
        else nastav({ faze: 'aktualni', zkontrolovano: Date.now() });
      } catch (e) {
        nastav({ faze: 'chyba', chyba: `Nepodařilo se zjistit novou verzi: ${(e as Error).message}` });
      }
    };
    stahni = async () => {
      await shell.openExternal(STRANKA_VYDANI);
    };
    instaluj = () => undefined;
  } else {
    // nainstalovaná verze: electron-updater (stáhne rozdíl, nainstaluje potichu a spustí znovu)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.on('checking-for-update', () => nastav({ faze: 'kontroluji', chyba: undefined }));
    autoUpdater.on('update-available', (i) => nastav({ faze: 'dostupna', nova: i.version, poznamky: textPoznamek(i.releaseNotes), datum: i.releaseDate, zkontrolovano: Date.now() }));
    autoUpdater.on('update-not-available', () => nastav({ faze: 'aktualni', zkontrolovano: Date.now() }));
    autoUpdater.on('download-progress', (p) => nastav({ faze: 'stahuji', procenta: Math.round(p.percent), rychlost: p.bytesPerSecond }));
    autoUpdater.on('update-downloaded', (i) => nastav({ faze: 'stazeno', nova: i.version, procenta: 100 }));
    autoUpdater.on('error', (e) => {
      const z = e?.message?.split('\n')[0] ?? String(e);
      const cesky = /No published versions/i.test(z) ? 'Na GitHubu zatím není žádné vydání.' : /net::|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN/.test(z) ? 'Nepodařilo se spojit s GitHubem (jsi připojený k internetu?).' : z;
      nastav({ faze: 'chyba', chyba: cesky });
    });
    let stahovani = false;
    zkontroluj = async () => {
      if (stav.faze === 'stahuji' || stav.faze === 'stazeno') return;
      const r = await autoUpdater.checkForUpdates().catch(() => undefined);
      // updater neaktivní (např. Linux mimo AppImage): nic se nestalo, říct proč
      if (r === null && (stav.faze === 'necinne' || stav.faze === 'kontroluji')) nastav({ faze: 'nedostupne', duvod: 'Tahle instalace se neumí aktualizovat sama (stáhni novou verzi ručně).' });
    };
    stahni = async () => {
      if (stahovani || stav.faze === 'stazeno') return;
      stahovani = true;
      nastav({ faze: 'stahuji', procenta: 0 });
      try {
        await autoUpdater.downloadUpdate();
      } catch {
        /* chybu ohlásí událost 'error' */
      } finally {
        stahovani = false;
      }
    };
    instaluj = () => {
      // potichu (bez průvodce) a po instalaci aplikaci zase spustit
      setImmediate(() => autoUpdater.quitAndInstall(true, true));
    };
  }

  ipcMain.handle('nics:aktualizaceStav', () => ({ ...stav }));
  ipcMain.handle('nics:aktualizaceZkontroluj', async () => {
    await zkontroluj();
    return { ...stav };
  });
  ipcMain.handle('nics:aktualizaceStahni', async () => {
    await stahni();
    return { ...stav };
  });
  ipcMain.handle('nics:aktualizaceInstaluj', () => instaluj());

  // první kontrola chvíli po startu, pak pravidelně
  if (stav.faze !== 'nedostupne') {
    setTimeout(() => {
      if (povoleno()) zkontroluj();
    }, testovaci ? 500 : 8_000);
    setInterval(() => {
      if (povoleno() && (stav.faze === 'necinne' || stav.faze === 'aktualni' || stav.faze === 'chyba')) zkontroluj();
    }, INTERVAL).unref?.();
  }
}
