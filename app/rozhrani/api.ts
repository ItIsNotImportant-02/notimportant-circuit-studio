/**
 * Přístup ke službám: v Electronu přes window.nics (IPC), ve webovém režimu přes HTTP (dev-server).
 */
import type { StavAktualizace } from '../electron/aktualizace';
import { METODY_API, type Api, type MetodaApi } from '../sluzby/api';

declare global {
  interface Window {
    nics?: Api & {
      priMenu(cb: (akce: string) => void): void;
      mcpInfo?: () => Promise<InfoMcp>;
      mcpRestart?: () => Promise<InfoMcp>;
      priMcpAktivite?: (f: () => void) => void;
      nastavZoom?: (f: number) => Promise<void>;
      aktualizaceStav?: () => Promise<StavAktualizace>;
      aktualizaceZkontroluj?: () => Promise<StavAktualizace>;
      aktualizaceStahni?: () => Promise<StavAktualizace>;
      aktualizaceInstaluj?: () => Promise<void>;
      priAktualizaci?: (f: (s: StavAktualizace) => void) => void;
      cloudAutostart?: () => Promise<boolean>;
      nastavCloudAutostart?: (zapnout: boolean) => Promise<boolean>;
    };
  }
}

async function volejHttp(metoda: MetodaApi, args: unknown[]): Promise<unknown> {
  const r = await fetch(`./api/${metoda}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const j = (await r.json()) as { ok: boolean; data?: unknown; chyba?: string };
  if (!j.ok) throw new Error(j.chyba ?? 'Neznámá chyba');
  return j.data;
}

function webApi(): Api {
  const a: Record<string, unknown> = {};
  for (const m of METODY_API) a[m] = (...args: unknown[]) => volejHttp(m, args);
  a.vyberSlozku = async () => undefined;
  a.ulozSoubor = async (nazev: string, obsah: string) => {
    const blob = new Blob([obsah], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const el = document.createElement('a');
    el.href = url;
    el.download = nazev;
    el.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return nazev;
  };
  a.prostredi = 'web';
  return a as unknown as Api;
}

/** Stav živého MCP serveru v Electronu (Claude ovládá aplikaci). */
export interface InfoMcp {
  bezi: boolean;
  port?: number;
  chyba?: string;
  posledniPozadavek?: number;
}

export type { StavAktualizace };

export const api: Api = window.nics ?? webApi();

export function priMenu(cb: (akce: string) => void) {
  window.nics?.priMenu(cb);
}
