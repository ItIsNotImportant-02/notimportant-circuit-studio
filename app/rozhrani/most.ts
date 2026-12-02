/**
 * Most pro živé ovládání aplikace Claudem (MCP v hlavním procesu Electronu → IPC → sem).
 * Vše jde přes stejný stav (zustand) jako kliknutí uživatele: změny jsou v historii Zpět,
 * živá simulace se přepočítá a uživatel vidí, co Claude dělá.
 */
import { useStav, type Obrazovka } from './stav';
import { aplikujUpravy, souhrnObvodu, type Uprava } from '../jadro/upravy';
import { najdiAnalyzu, napetiPracovnihoBodu } from '../jadro/vysledky';
import { elektrikaZVysledku } from './elektrika';

type Argumenty = Record<string, unknown>;

function souhrnVysledku() {
  const s = useStav.getState();
  const v = s.vysledek;
  if (!v) return undefined;
  const op = najdiAnalyzu(v, 'op');
  const el = s.obvod ? elektrikaZVysledku(v, s.cas, s.obvod.bloky, (b) => s.defBloku(b)) : undefined;
  return {
    ok: v.ok,
    hlaseni: v.hlaseni,
    napetiUzlu: op && v.mapa ? napetiPracovnihoBodu(op, v.mapa) : undefined,
    proudy: el?.proudy,
    analyzy: v.analyzy.map((a) => ({ typ: a.typ, plot: a.plot, bodu: Object.values(a.vektory)[0]?.re.length ?? 0, vektory: Object.keys(a.vektory).slice(0, 40) })),
    trvaniMs: v.trvaniMs,
  };
}

function stavAplikace() {
  const s = useStav.getState();
  return {
    obrazovka: s.obrazovka,
    pracovniProstor: s.prehled?.prostor,
    dokument: s.dokument.druh === 'blok' ? { druh: 'blok (zapojení)', id: s.dokument.balik.blok.id } : s.obvod ? { druh: 'obvod', id: s.obvod.id, nazev: s.obvod.nazev } : undefined,
    neulozeno: s.neulozeno,
    vyber: s.vyber,
    nastroj: s.nastroj,
    urovenModelu: s.uroven,
    zivySimulace: s.zivy,
    pocitam: s.pocitam,
    zalozkaVysledku: s.zalozka,
    posledniHlasky: s.hlasky.slice(-5).map((h) => `${h.druh}: ${h.text}`),
    obvody: s.prehled?.obvody.map((o) => o.id),
    bloky: s.prehled?.bloky.map((b) => b.id),
  };
}

const pockej = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function provedAkciMostu(akce: string, a: Argumenty): Promise<unknown> {
  const s = useStav.getState();
  switch (akce) {
    case 'stav':
      return stavAplikace();
    case 'obvod': {
      if (!s.obvod) throw new Error('Není otevřený žádný obvod. Otevři ho akcí otevri.');
      return { ...souhrnObvodu(s.obvod), neulozeno: s.neulozeno, vysledek: souhrnVysledku() };
    }
    case 'uprav': {
      if (!s.obvod) throw new Error('Není otevřený žádný obvod.');
      const upravy = a.upravy as Uprava[];
      if (!Array.isArray(upravy) || !upravy.length) throw new Error('Chybí seznam úprav.');
      // nejdřív nanečisto, ať chyba nic nezmění
      const { zmeny } = aplikujUpravy(s.obvod, upravy);
      if (upravy.some((u) => u.op === 'vloz_blok')) await s.obnovBloky();
      s.zmen((o) => aplikujUpravy(o, upravy).obvod);
      s.hlaska(`Claude: ${zmeny.join(', ')}`, 'info');
      const po = useStav.getState().obvod!;
      return { zmeny, obvod: souhrnObvodu(po) };
    }
    case 'simuluj': {
      if (!s.obvod) throw new Error('Není otevřený žádný obvod.');
      if (s.dokument.druh === 'blok') throw new Error('Zapojení bloku se simuluje přes testy bloku (nástroj spust_testy_bloku).');
      await s.simuluj();
      return souhrnVysledku();
    }
    case 'otevri': {
      if (typeof a.obvod === 'string') {
        await s.otevriObvod(a.obvod);
        return stavAplikace();
      }
      if (typeof a.blok === 'string') {
        s.navigace({ typ: 'editorBloku', id: a.blok });
        await pockej(300);
        return stavAplikace();
      }
      if (typeof a.obrazovka === 'string') {
        s.navigace({ typ: a.obrazovka } as Obrazovka);
        return stavAplikace();
      }
      throw new Error('Zadej obvod, blok nebo obrazovku.');
    }
    case 'uloz':
      await s.uloz();
      return stavAplikace();
    case 'zpet':
      s.zpet();
      return stavAplikace();
    case 'vpred':
      s.vpred();
      return stavAplikace();
    case 'vyber':
      s.set({ vyber: (a.ids as string[]) ?? [] });
      return stavAplikace();
    case 'hlaska':
      s.hlaska(`Claude: ${String(a.text ?? '')}`, (a.druh as 'info' | 'ok' | 'chyba') ?? 'info');
      return 'zobrazeno';
    default:
      throw new Error(`Neznámá akce ${akce}.`);
  }
}

/** Připojí most k Electronu (v prohlížeči nic nedělá). */
export function pripojMost() {
  const w = window as unknown as { nics?: { priMostu?: (f: (akce: string, a: Argumenty) => Promise<unknown>) => void; mostPripojen?: (f: (pripojen: boolean) => void) => void } };
  w.nics?.priMostu?.(provedAkciMostu);
}
