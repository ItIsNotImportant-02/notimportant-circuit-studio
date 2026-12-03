/**
 * Hlavní proces Electronu: okno, menu, IPC na služby, dialogy.
 * Simulace běží v odděleném procesu (simulace/worker), rozhraní v rendereru (React).
 */
import { app, BrowserWindow, ipcMain, dialog, Menu, shell, Tray, nativeImage } from 'electron';
import { ikonaMraku } from './ikona';
import path from 'node:path';
import fs from 'node:fs/promises';
import { Sluzby } from '../sluzby/sluzby';
import { jeMetodaApi } from '../sluzby/api';
import { spustZivyMcp } from '../mcp/zivy';
import { nastavAktualizace } from './aktualizace';

const DIST = path.join(__dirname, '..');
const resources = app.isPackaged ? process.resourcesPath : path.join(DIST, '..', 'resources');

let sluzby: Sluzby;

// ------------------------------------------------------------ živé MCP (Claude ovládá aplikaci)
const cekajici = new Map<number, { ok: (v: unknown) => void; chyba: (e: Error) => void; casovac: NodeJS.Timeout }>();
let dalsiDotaz = 1;
const mcpInfo: { bezi: boolean; port?: number; chyba?: string; posledniPozadavek?: number } = { bezi: false };
let zastavMcp: (() => Promise<void>) | undefined;

/** Pošle akci do rozhraní (renderer) a počká na odpověď. */
function most(akce: string, argumenty: Record<string, unknown>): Promise<unknown> {
  return new Promise((ok, chyba) => {
    if (!okno || okno.isDestroyed()) return chyba(new Error('Okno aplikace není otevřené.'));
    const id = dalsiDotaz++;
    const casovac = setTimeout(() => {
      cekajici.delete(id);
      chyba(new Error(`Aplikace neodpověděla na „${akce}“ do 120 s.`));
    }, 120_000);
    cekajici.set(id, { ok, chyba, casovac });
    okno.webContents.send('nics:most', { id, akce, argumenty });
  });
}

async function nastavZiveMcp() {
  await zastavMcp?.();
  zastavMcp = undefined;
  Object.assign(mcpInfo, { bezi: false, port: undefined, chyba: undefined });
  const p = sluzby.predvolby;
  if (p.mcpZivy === false || process.env.NICS_MCP === '0') return;
  try {
    const r = await spustZivyMcp({
      sluzby,
      most,
      port: Number(process.env.NICS_MCP_PORT ?? p.mcpPort ?? 5181),
      snimek: async () => (okno && !okno.isDestroyed() ? (await okno.webContents.capturePage()).toPNG().toString('base64') : undefined),
      priPozadavku: () => {
        mcpInfo.posledniPozadavek = Date.now();
        okno?.webContents.send('nics:mcpAktivita');
      },
    });
    Object.assign(mcpInfo, { bezi: true, port: r.port });
    zastavMcp = r.zastav;
  } catch (e) {
    mcpInfo.chyba = (e as Error).message;
  }
}
let okno: BrowserWindow | undefined;

function vytvorOkno() {
  okno = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: 'NotImportant Circuit Studio',
    backgroundColor: '#EFEBE2',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  okno.loadFile(path.join(DIST, 'rozhrani', 'index.html'));
  // neuložené změny: rozhraní zavření zablokuje (beforeunload), Electron sám nic neukáže – zeptat se
  okno.webContents.on('will-prevent-unload', (e) => {
    if (process.env.NICS_ZAVRIT_BEZ_DOTAZU === '1') {
      e.preventDefault();
      return;
    }
    const volba = dialog.showMessageBoxSync(okno!, {
      type: 'question',
      buttons: ['Zavřít bez uložení', 'Zrušit'],
      defaultId: 1,
      cancelId: 1,
      title: 'Neuložené změny',
      message: 'Obvod má neuložené změny.',
      detail: 'Když program zavřeš, změny od posledního uložení se ztratí. Uložit můžeš Ctrl+S.',
    });
    if (volba === 0) e.preventDefault();
  });
  // bez nativní nabídky: nástroje pro vývojáře (F12, Ctrl+Shift+I) a zvětšení (Ctrl +/−/0)
  okno.webContents.on('before-input-event', (e, vstup) => {
    if (vstup.type !== 'keyDown' || !okno) return;
    const wc = okno.webContents;
    const ctrl = vstup.control || vstup.meta;
    if (vstup.key === 'F12' || (ctrl && vstup.shift && vstup.key.toLowerCase() === 'i')) {
      wc.toggleDevTools();
      e.preventDefault();
    } else if (ctrl && (vstup.key === '+' || vstup.key === '=')) {
      wc.setZoomLevel(wc.getZoomLevel() + 0.5);
      e.preventDefault();
    } else if (ctrl && vstup.key === '-') {
      wc.setZoomLevel(wc.getZoomLevel() - 0.5);
      e.preventDefault();
    } else if (ctrl && vstup.key === '0') {
      wc.setZoomLevel(0);
      e.preventDefault();
    }
  });
  okno.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function menu() {
  // Windows/Linux: nabídku kreslí samo rozhraní (vlastní lišta v okně). Nativní nabídka by
  // byla druhá stejná lišta nad ní, proto ji vypneme; klávesové zkratky obsluhuje rozhraní.
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  const posli = (akce: string) => () => okno?.webContents.send('nics:menu', akce);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'Soubor', submenu: [{ label: 'Domů', accelerator: 'CmdOrCtrl+H', click: posli('domov') }, { label: 'Uložit', accelerator: 'CmdOrCtrl+S', click: posli('ulozit') }, { type: 'separator' }, { label: 'Exportovat seznam součástek…', click: posli('export-bom') }, { label: 'Exportovat netlist pro KiCad…', click: posli('export-kicad') }, { label: 'Exportovat SPICE netlist…', click: posli('export-netlist') }, { type: 'separator' }, { role: 'quit', label: 'Ukončit' }] },
      { label: 'Úpravy', submenu: [{ label: 'Zpět', accelerator: 'CmdOrCtrl+Z', click: posli('zpet') }, { label: 'Vpřed', accelerator: 'CmdOrCtrl+Y', click: posli('vpred') }, { type: 'separator' }, { role: 'copy', label: 'Kopírovat' }, { role: 'paste', label: 'Vložit' }] },
      { label: 'Zobrazit', submenu: [{ label: 'Panel výsledků', accelerator: 'F8', click: posli('vysledky') }, { label: 'Zvětšit rozhraní', accelerator: 'CmdOrCtrl+Plus', click: posli('zoom+') }, { label: 'Zvětšit rozhraní', accelerator: 'CmdOrCtrl+=', visible: false, click: posli('zoom+') }, { label: 'Zmenšit rozhraní', accelerator: 'CmdOrCtrl+-', click: posli('zoom-') }, { label: 'Původní velikost (100 %)', accelerator: 'CmdOrCtrl+0', click: posli('zoom0') }, { role: 'toggleDevTools', label: 'Nástroje pro vývojáře' }] },
      { label: 'Simulace', submenu: [{ label: 'Spustit', accelerator: 'F5', click: posli('spustit') }] },
      { label: 'Předvolby', submenu: [{ label: 'Předvolby…', accelerator: 'CmdOrCtrl+,', click: posli('predvolby') }] },
      { label: 'Nápověda', submenu: [{ label: 'O programu', click: () => dialog.showMessageBox({ title: 'NotImportant Circuit Studio', message: `NotImportant Circuit Studio ${app.getVersion()}`, detail: 'Simulátor elektrických obvodů pro studium na ČVUT FEL. Simulační engine: ngspice.' }) }] },
    ]),
  );
}

// Pro testy a přenosné spuštění: vlastní složka dat a prostor.
if (process.env.NICS_DATA) app.setPath('userData', process.env.NICS_DATA);

// ------------------------------------------------------------ cloud server na pozadí
// Spuštění s --cloud-server (po přihlášení do Windows): bez okna, jen server a ikona u hodin.
// Další spuštění aplikace jen otevře okno v tomhle procesu (jedna instance).
const ARG_POZADI = '--cloud-server';
const naPozadi = process.argv.includes(ARG_POZADI);
let tray: Tray | undefined;
const jednaInstance = process.env.NICS_DATA ? true : app.requestSingleInstanceLock();
if (!jednaInstance) app.quit();
app.on('second-instance', () => ukazOkno());

function ukazOkno() {
  if (!app.isReady()) return;
  if (!okno || okno.isDestroyed()) vytvorOkno();
  else {
    if (okno.isMinimized()) okno.restore();
    okno.show();
    okno.focus();
  }
}

function autostartZapnuty(): boolean {
  try {
    return app.getLoginItemSettings({ args: [ARG_POZADI] }).openAtLogin;
  } catch {
    return false;
  }
}

/** Běžet dál po zavření okna: server je zapnutý a má se spouštět s Windows. */
function bezetNaPozadi(): boolean {
  return !!sluzby?.predvolby.cloudServer?.zapnuto && autostartZapnuty();
}

function obnovTray() {
  if (!bezetNaPozadi() && !naPozadi) {
    tray?.destroy();
    tray = undefined;
    return;
  }
  if (tray) return;
  tray = new Tray(nativeImage.createFromBuffer(ikonaMraku(32)).resize({ width: 16, height: 16 }));
  tray.setToolTip('NotImportant Circuit Studio – cloud server');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Otevřít NotImportant Circuit Studio', click: () => ukazOkno() },
      { type: 'separator' },
      { label: 'Ukončit (i cloud server)', click: () => app.exit(0) },
    ]),
  );
  tray.on('click', () => ukazOkno());
}

app.whenReady().then(async () => {
  sluzby = Sluzby.sKlientem({
    souborPredvoleb: path.join(app.getPath('userData'), 'predvolby.json'),
    ukazky: app.isPackaged ? path.join(process.resourcesPath, 'ukazky') : path.join(DIST, '..', 'knihovna', 'ukazky'),
    worker: path.join(DIST, 'simulace', 'worker.mjs'),
    resourcesDir: resources,
    execPath: process.execPath,
  });
  await sluzby.nactiPredvolby();
  if (process.env.NICS_PROSTOR) await sluzby.vytvorProstor(process.env.NICS_PROSTOR, process.env.NICS_UKAZKY !== '0');
  ipcMain.handle('nics:api', async (_e, metoda: string, argumenty: unknown[]) => {
    if (!jeMetodaApi(metoda)) throw new Error(`Neznámá metoda ${metoda}.`);
    const f = sluzby[metoda] as (...a: unknown[]) => unknown;
    return f.apply(sluzby, argumenty);
  });
  ipcMain.handle('nics:vyberSlozku', async (_e, titulek: string) => {
    const r = await dialog.showOpenDialog(okno!, { title: titulek, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? undefined : r.filePaths[0];
  });
  ipcMain.handle('nics:ulozSoubor', async (_e, nazev: string, obsah: string, filtry?: Electron.FileFilter[]) => {
    const r = await dialog.showSaveDialog(okno!, { defaultPath: nazev, filters: filtry });
    if (r.canceled || !r.filePath) return undefined;
    await fs.writeFile(r.filePath, obsah, 'utf8');
    return r.filePath;
  });
  ipcMain.on('nics:most-odpoved', (_e, id: number, odp: { ok: boolean; vysledek?: unknown; chyba?: string }) => {
    const c = cekajici.get(id);
    if (!c) return;
    cekajici.delete(id);
    clearTimeout(c.casovac);
    if (odp.ok) c.ok(odp.vysledek);
    else c.chyba(new Error(odp.chyba ?? 'Chyba v aplikaci.'));
  });
  ipcMain.handle('nics:mcpInfo', () => ({ ...mcpInfo }));
  // zoom celého rozhraní (Předvolby → Vzhled); jako zoom prohlížeče, rozložení se přepočítá
  ipcMain.handle('nics:zoom', (e, f: number) => {
    if (Number.isFinite(f) && f >= 0.5 && f <= 3) e.sender.setZoomFactor(f);
  });
  ipcMain.handle('nics:mcpRestart', async () => {
    await nastavZiveMcp();
    return { ...mcpInfo };
  });
  ipcMain.handle('nics:cloudAutostart', () => autostartZapnuty());
  ipcMain.handle('nics:nastavCloudAutostart', (_e, zapnout: boolean) => {
    try {
      app.setLoginItemSettings({ openAtLogin: !!zapnout, args: [ARG_POZADI] });
    } catch {
      /* systém autostart nepodporuje */
    }
    obnovTray();
    return autostartZapnuty();
  });
  await nastavZiveMcp();
  await sluzby.startCloudu();
  menu();
  if (!naPozadi) vytvorOkno();
  obnovTray();
  nastavAktualizace(() => okno, () => sluzby.predvolby.aktualizaceAuto !== false);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) vytvorOkno();
  });
});

app.on('window-all-closed', () => {
  // cloud server běží dál na pozadí (ikona u hodin), když je tak nastavený
  if (bezetNaPozadi() || naPozadi) {
    obnovTray();
    return;
  }
  sluzby?.ukonci();
  if (process.platform !== 'darwin') app.quit();
});
