/**
 * Hlavní proces Electronu: okno, menu, IPC na služby, dialogy.
 * Simulace běží v odděleném procesu (simulace/worker), rozhraní v rendereru (React).
 */
import { app, BrowserWindow, ipcMain, dialog, Menu, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { Sluzby } from '../sluzby/sluzby';
import { jeMetodaApi } from '../sluzby/api';

const DIST = path.join(__dirname, '..');
const resources = app.isPackaged ? process.resourcesPath : path.join(DIST, '..', 'resources');

let sluzby: Sluzby;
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
  okno.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function menu() {
  const posli = (akce: string) => () => okno?.webContents.send('nics:menu', akce);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'Soubor', submenu: [{ label: 'Domů', accelerator: 'CmdOrCtrl+H', click: posli('domov') }, { label: 'Uložit', accelerator: 'CmdOrCtrl+S', click: posli('ulozit') }, { type: 'separator' }, { label: 'Exportovat seznam součástek…', click: posli('export-bom') }, { label: 'Exportovat netlist pro KiCad…', click: posli('export-kicad') }, { label: 'Exportovat SPICE netlist…', click: posli('export-netlist') }, { type: 'separator' }, { role: 'quit', label: 'Ukončit' }] },
      { label: 'Úpravy', submenu: [{ label: 'Zpět', accelerator: 'CmdOrCtrl+Z', click: posli('zpet') }, { label: 'Vpřed', accelerator: 'CmdOrCtrl+Y', click: posli('vpred') }, { type: 'separator' }, { role: 'copy', label: 'Kopírovat' }, { role: 'paste', label: 'Vložit' }] },
      { label: 'Zobrazit', submenu: [{ label: 'Panel výsledků', accelerator: 'F8', click: posli('vysledky') }, { role: 'zoomIn', label: 'Zvětšit' }, { role: 'zoomOut', label: 'Zmenšit' }, { role: 'resetZoom', label: 'Původní velikost' }, { role: 'toggleDevTools', label: 'Nástroje pro vývojáře' }] },
      { label: 'Simulace', submenu: [{ label: 'Spustit', accelerator: 'F5', click: posli('spustit') }] },
      { label: 'Předvolby', submenu: [{ label: 'Předvolby…', accelerator: 'CmdOrCtrl+,', click: posli('predvolby') }] },
      { label: 'Nápověda', submenu: [{ label: 'O programu', click: () => dialog.showMessageBox({ title: 'NotImportant Circuit Studio', message: 'NotImportant Circuit Studio 0.1.0', detail: 'Simulátor elektrických obvodů pro studium na ČVUT FEL. Simulační engine: ngspice.' }) }] },
    ]),
  );
}

// Pro testy a přenosné spuštění: vlastní složka dat a prostor.
if (process.env.NICS_DATA) app.setPath('userData', process.env.NICS_DATA);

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
  menu();
  vytvorOkno();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) vytvorOkno();
  });
});

app.on('window-all-closed', () => {
  sluzby?.ukonci();
  if (process.platform !== 'darwin') app.quit();
});
