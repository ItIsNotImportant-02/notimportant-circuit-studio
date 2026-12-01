import { contextBridge, ipcRenderer } from 'electron';
import { METODY_API } from '../sluzby/api';

const api: Record<string, unknown> = { prostredi: 'electron' };
for (const m of METODY_API) api[m] = (...a: unknown[]) => ipcRenderer.invoke('nics:api', m, a);
api.vyberSlozku = (titulek: string) => ipcRenderer.invoke('nics:vyberSlozku', titulek);
api.ulozSoubor = (nazev: string, obsah: string, filtry?: unknown) => ipcRenderer.invoke('nics:ulozSoubor', nazev, obsah, filtry);
api.priMenu = (f: (akce: string) => void) => ipcRenderer.on('nics:menu', (_e, akce: string) => f(akce));

contextBridge.exposeInMainWorld('nics', api);
