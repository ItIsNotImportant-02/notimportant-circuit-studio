import { contextBridge, ipcRenderer } from 'electron';
import { METODY_API } from '../sluzby/api';

const api: Record<string, unknown> = { prostredi: 'electron' };
for (const m of METODY_API) api[m] = (...a: unknown[]) => ipcRenderer.invoke('nics:api', m, a);
api.vyberSlozku = (titulek: string) => ipcRenderer.invoke('nics:vyberSlozku', titulek);
api.ulozSoubor = (nazev: string, obsah: string, filtry?: unknown) => ipcRenderer.invoke('nics:ulozSoubor', nazev, obsah, filtry);
api.priMenu = (f: (akce: string) => void) => ipcRenderer.on('nics:menu', (_e, akce: string) => f(akce));

// živé MCP: hlavní proces posílá akce Clauda, rozhraní je provede a odpoví
api.priMostu = (f: (akce: string, a: Record<string, unknown>) => Promise<unknown>) =>
  ipcRenderer.on('nics:most', async (_e, d: { id: number; akce: string; argumenty: Record<string, unknown> }) => {
    try {
      const vysledek = await f(d.akce, d.argumenty ?? {});
      ipcRenderer.send('nics:most-odpoved', d.id, { ok: true, vysledek: JSON.parse(JSON.stringify(vysledek ?? null)) });
    } catch (e) {
      ipcRenderer.send('nics:most-odpoved', d.id, { ok: false, chyba: (e as Error).message ?? String(e) });
    }
  });
api.mcpInfo = () => ipcRenderer.invoke('nics:mcpInfo');
api.mcpRestart = () => ipcRenderer.invoke('nics:mcpRestart');
api.nastavZoom = (f: number) => ipcRenderer.invoke('nics:zoom', f);
api.priMcpAktivite = (f: () => void) => ipcRenderer.on('nics:mcpAktivita', () => f());

// aktualizace aplikace (electron-updater)
api.aktualizaceStav = () => ipcRenderer.invoke('nics:aktualizaceStav');
api.aktualizaceZkontroluj = () => ipcRenderer.invoke('nics:aktualizaceZkontroluj');
api.aktualizaceStahni = () => ipcRenderer.invoke('nics:aktualizaceStahni');
api.aktualizaceInstaluj = () => ipcRenderer.invoke('nics:aktualizaceInstaluj');
api.priAktualizaci = (f: (s: unknown) => void) => ipcRenderer.on('nics:aktualizace', (_e, s: unknown) => f(s));

api.cloudAutostart = () => ipcRenderer.invoke('nics:cloudAutostart');
api.nastavCloudAutostart = (z: boolean) => ipcRenderer.invoke('nics:nastavCloudAutostart', z);

contextBridge.exposeInMainWorld('nics', api);
