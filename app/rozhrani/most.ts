/**
 * Most pro živé ovládání aplikace Claudem (MCP v hlavním procesu Electronu → IPC → sem).
 * Vše jde přes stejný stav (zustand) jako kliknutí uživatele: změny jsou v historii Zpět,
 * živá simulace se přepočítá a uživatel vidí, co Claude dělá.
 */
import { useStav, type Obrazovka } from './stav';
import { aplikujUpravy, souhrnObvodu, type Uprava } from '../jadro/upravy';
import { najdiAnalyzu, napetiPracovnihoBodu } from '../jadro/vysledky';
import { elektrikaZVysledku } from './elektrika';
import { blokZOhraniceni } from '../jadro/ohraniceni';
import { api } from './api';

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
      // přehled prostoru čerstvě z disku (složky mohly zmizet nebo přibýt mimo aplikaci)
      await s.obnovPrehled().catch(() => undefined);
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
      const neprazdne = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '';
      if (neprazdne(a.obrazovka) && !neprazdne(a.obvod) && !neprazdne(a.blok)) {
        const cil = { typ: a.obrazovka } as Obrazovka;
        s.navigace(cil);
        // počkat na překreslení; kdyby obrazovku něco přepsalo zpět, nastavit znovu
        await pockej(150);
        if (useStav.getState().obrazovka.typ !== cil.typ) {
          useStav.getState().navigace(cil);
          await pockej(150);
        }
        return stavAplikace();
      }
      if (neprazdne(a.obvod)) {
        await s.otevriObvod(a.obvod);
        return stavAplikace();
      }
      if (neprazdne(a.blok)) {
        s.navigace({ typ: 'editorBloku', id: a.blok });
        await pockej(300);
        return stavAplikace();
      }
      throw new Error('Zadej obvod, blok nebo obrazovku.');
    }
    case 'blok_z_ohraniceni': {
      if (!s.obvod || s.dokument.druh !== 'obvod') throw new Error('Blok z ohraničení jde vytvořit jen v otevřeném obvodu.');
      const r = { x1: Number(a.x1), y1: Number(a.y1), x2: Number(a.x2), y2: Number(a.y2) };
      const id = String(a.id ?? '');
      const nazev = String(a.nazev ?? id);
      const v = blokZOhraniceni(s.obvod, s.site, r, id, nazev, (b) => s.defBloku(b), Array.isArray(a.porty) ? (a.porty as string[]) : undefined);
      await api.novyBlok(id, nazev);
      await api.ulozKoncept(v.balik, 'vytvořen z ohraničení (Claude)');
      await s.obnovBloky();
      await s.obnovPrehled();
      useStav.getState().zmen(() => v.obvod);
      useStav.getState().set({ vyber: [`b:${v.ref}`] });
      s.hlaska(`Claude: blok „${nazev}“ vytvořen jako ${v.ref}`, 'info');
      return { ref: v.ref, porty: v.balik.blok.porty, symbol: v.balik.blok.symbol, obvod: souhrnObvodu(useStav.getState().obvod!) };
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
    // správa bloků (chyba 59): stejné služby jako tlačítka na kartě bloku
    case 'blok_vydej': {
      const id = String(a.id);
      const d = s.dokument;
      // otevřené neuložené zapojení bloku nejdřív do konceptu
      if (d.druh === 'blok' && d.balik.blok.id === id && s.neulozeno) await s.uloz();
      const r = await api.vydejVerzi(id, String(a.poznamka ?? 'vydáno Claudem'));
      await s.obnovPrehled().catch(() => undefined);
      if (r.chyba) throw new Error(r.chyba);
      s.hlaska(`Claude vydal blok ${id} v${r.balik?.blok.verze}.`, 'ok');
      return { verze: r.balik?.blok.verze, testy: r.vysledky.map((v) => ({ test: v.test, ok: v.ok })) };
    }
    case 'blok_smaz': {
      const id = String(a.id);
      if (!window.confirm(`Claude chce smazat blok „${id}“ (přesune se do koše prostoru). Povolit?`)) throw new Error('Uživatel smazání nepovolil.');
      const r = await api.smazBlok(id);
      await s.obnovPrehled().catch(() => undefined);
      s.hlaska(`Blok ${id} přesunut do ${r.kos}.`, 'ok');
      return r;
    }
    case 'blok_prejmenuj': {
      const r = await api.prejmenujBlok(String(a.id), String(a.nazev));
      await s.obnovPrehled().catch(() => undefined);
      return { id: r.blok.id, nazev: r.blok.nazev };
    }
    case 'blok_duplikuj': {
      const r = await api.duplikujBlok(String(a.id), String(a.noveId), a.nazev ? String(a.nazev) : undefined);
      await s.obnovPrehled().catch(() => undefined);
      return { id: r.blok.id, nazev: r.blok.nazev };
    }
    case 'blok_navrhy': {
      const id = String(a.id);
      if (a.navrh) {
        await api.vyridNavrh(id, String(a.navrh), a.akce === 'prijmi');
        await s.obnovPrehled().catch(() => undefined);
      }
      return (await api.navrhy(id)).navrhy.map((n) => ({ id: n.id, stav: n.stav, cesta: n.cesta, operace: n.operace, hodnota: n.hodnota, zduvodneni: n.zduvodneni }));
    }
    case 'blok_testuj': {
      const id = String(a.id);
      const verze = (a.verze as number | 'koncept' | undefined) ?? 'koncept';
      const r = await api.testujBlok(id, verze);
      await s.obnovPrehled().catch(() => undefined);
      const ok = r.filter((v) => v.ok).length;
      s.hlaska(`Testy bloku ${id}: ${ok} / ${r.length} v pořádku.`, ok === r.length ? 'ok' : 'chyba');
      return r;
    }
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
