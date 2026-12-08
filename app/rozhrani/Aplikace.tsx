/**
 * Kostra aplikace: titulek s nabídkou, motiv vzhledu, přepínání obrazovek, hlášky.
 */
import { useEffect, useState } from 'react';
import { useStav } from './stav';
import { api, priMenu } from './api';
import { Editor } from './komponenty/Editor';
import { Domov } from './komponenty/Domov';
import { KartaBloku } from './komponenty/KartaBloku';
import { EditorBloku } from './komponenty/EditorBloku';
import { Katalog } from './komponenty/Katalog';
import { Pristroje } from './komponenty/Pristroje';
import { PredvolbyObrazovka } from './komponenty/Predvolby';
import { Dialog } from './komponenty/Dialog';
import { UpozorneniAktualizace } from './komponenty/Aktualizace';
import { IndikatorCloudu, HlidaniZmen } from './komponenty/Cloud';
import { SouborDialogy } from './komponenty/SouborDialogy';

export const NAZEV = 'NotImportant Circuit Studio';

function Logo() {
  return (
    <svg width={18} height={18} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x={1} y={1} width={16} height={16} rx={2} style={{ stroke: 'var(--ink)' }} />
      <path d="M3 11h3l1.5-5 3 8 1.5-3H15" style={{ stroke: 'var(--accent)' }} strokeWidth={1.6} />
    </svg>
  );
}

type Polozka = { popis: string; zkratka?: string; akce: () => void; zakazano?: boolean } | 'cara';

async function exportuj(druh: 'bom' | 'kicad' | 'netlist') {
  const st = useStav.getState();
  if (!st.obvod) return st.hlaska('Nejdřív otevři obvod.', 'chyba');
  try {
    const r = await api.export(st.obvod, druh);
    const nazev = `${st.obvod.id}.${r.pripona}`;
    const filtry = druh === 'bom' ? [{ name: 'CSV', extensions: ['csv'] }] : druh === 'kicad' ? [{ name: 'KiCad netlist', extensions: ['net'] }] : [{ name: 'SPICE netlist', extensions: ['cir'] }];
    const cesta = await api.ulozSoubor(nazev, r.text, filtry);
    if (cesta) st.hlaska(`Uloženo: ${cesta}${r.chybi?.length ? ` · bez dílu: ${r.chybi.join(', ')}` : ''}`, 'ok');
  } catch (e) {
    st.hlaska((e as Error).message, 'chyba');
  }
}

function Nabidka() {
  const st = useStav();
  const [otevreno, setOtevreno] = useState('');
  const [oProgramu, setOProgramu] = useState(false);
  useEffect(() => {
    const zavri = () => setOtevreno('');
    window.addEventListener('pointerdown', zavri);
    return () => window.removeEventListener('pointerdown', zavri);
  }, []);
  const vEditoru = st.obrazovka.typ === 'editor' && !!st.obvod;
  const menu: Record<string, Polozka[]> = {
    Soubor: [
      { popis: 'Nový obvod…', zkratka: 'Ctrl N', akce: () => st.set({ souborDialog: 'novyObvod' }), zakazano: !st.prehled },
      { popis: 'Nový blok…', akce: () => st.set({ souborDialog: 'novyBlok' }), zakazano: !st.prehled },
      { popis: 'Otevřít…', zkratka: 'Ctrl O', akce: () => st.set({ souborDialog: 'otevrit' }), zakazano: !st.prehled },
      'cara',
      { popis: 'Uložit', zkratka: 'Ctrl S', akce: () => st.uloz(), zakazano: !vEditoru },
      { popis: 'Uložit jako…', zkratka: 'Ctrl Shift S', akce: () => st.set({ souborDialog: 'ulozitJako' }), zakazano: !vEditoru || st.dokument.druh !== 'obvod' },
      'cara',
      { popis: 'Pracovní prostor…', akce: () => st.set({ souborDialog: 'prostor' }) },
      { popis: 'Domů (přehled prostoru)', zkratka: 'Ctrl H', akce: () => st.navigace({ typ: 'domov' }) },
      'cara',
      { popis: 'Export BOM (CSV)…', akce: () => exportuj('bom'), zakazano: !st.obvod },
      { popis: 'Export netlistu pro KiCad…', akce: () => exportuj('kicad'), zakazano: !st.obvod },
      { popis: 'Export SPICE netlistu…', akce: () => exportuj('netlist'), zakazano: !st.obvod },
    ],
    Úpravy: [
      { popis: 'Zpět', zkratka: 'Ctrl Z', akce: () => st.zpet(), zakazano: !st.minule.length },
      { popis: 'Vpřed', zkratka: 'Ctrl Y', akce: () => st.vpred(), zakazano: !st.budouci.length },
    ],
    Zobrazit: [
      { popis: 'Editor obvodu', akce: () => st.navigace({ typ: 'editor' }), zakazano: !st.obvod },
      { popis: 'Panel výsledků', zkratka: 'F8', akce: () => st.set({ panelVysledku: !st.panelVysledku }) },
      { popis: st.predvolby?.rozlozeni?.levySbalen ? 'Rozbalit levý panel' : 'Sbalit levý panel', akce: () => st.ulozPredvolby({ rozlozeni: { ...(st.predvolby?.rozlozeni ?? {}), levySbalen: !st.predvolby?.rozlozeni?.levySbalen } }) },
      { popis: st.predvolby?.rozlozeni?.pravySbalen ? 'Rozbalit panel Vlastnosti' : 'Sbalit panel Vlastnosti', akce: () => st.ulozPredvolby({ rozlozeni: { ...(st.predvolby?.rozlozeni ?? {}), pravySbalen: !st.predvolby?.rozlozeni?.pravySbalen } }) },
      { popis: 'Výchozí rozložení panelů', akce: () => st.ulozPredvolby({ rozlozeni: {} }) },
      { popis: 'Pohled Bloky', akce: () => st.set({ pohled: 'bloky' }) },
      { popis: 'Pohled Součástky', akce: () => st.set({ pohled: 'soucastky' }) },
      { popis: 'Přizpůsobit plátno', akce: () => window.dispatchEvent(new Event('nics:prizpusob')) },
    ],
    Simulace: [
      { popis: 'Spustit', zkratka: 'F5', akce: () => st.simuluj(), zakazano: !vEditoru },
      { popis: 'Přístroje', akce: () => st.navigace({ typ: 'pristroje' }), zakazano: !st.obvod },
      { popis: st.zivy ? 'Vypnout živý režim' : 'Zapnout živý režim', akce: () => st.set({ zivy: !st.zivy }) },
    ],
    Knihovna: [
      { popis: 'Bloky a obvody', akce: () => st.navigace({ typ: 'domov' }) },
      { popis: 'Katalog dílů', akce: () => st.navigace({ typ: 'katalog' }) },
      {
        popis: 'Spustit testy všech bloků',
        akce: async () => {
          st.hlaska('Testuji knihovnu…');
          try {
            const r = await api.testujKnihovnu();
            const spatne = r.filter((b) => b.vysledky.some((v) => !v.ok));
            st.hlaska(spatne.length ? `Neprošly: ${spatne.map((b) => `${b.id} ${b.verze}`).join(', ')}` : `Všech ${r.length} bloků prošlo testy.`, spatne.length ? 'chyba' : 'ok');
            await st.obnovPrehled();
          } catch (e) {
            st.hlaska((e as Error).message, 'chyba');
          }
        },
        zakazano: !st.prehled,
      },
    ],
    Předvolby: [{ popis: 'Předvolby a motivy…', zkratka: 'Ctrl ,', akce: () => st.navigace({ typ: 'predvolby' }) }],
    Nápověda: [{ popis: `O programu ${NAZEV}`, akce: () => setOProgramu(true) }],
  };
  return (
    <>
      <nav className="menu" aria-label="Hlavní nabídka" onPointerDown={(e) => e.stopPropagation()} style={{ position: 'relative' }}>
        {Object.entries(menu).map(([nazev, polozky]) => (
          <div key={nazev} style={{ position: 'relative' }}>
            <button className={otevreno === nazev ? 'on' : ''} onClick={() => setOtevreno(otevreno === nazev ? '' : nazev)} onMouseEnter={() => otevreno && setOtevreno(nazev)} aria-haspopup="menu" aria-expanded={otevreno === nazev}>
              {nazev}
            </button>
            {otevreno === nazev && (
              <div className="rozbal" role="menu" style={{ top: 28, left: 0 }}>
                {polozky.map((p, i) =>
                  p === 'cara' ? (
                    <hr key={i} />
                  ) : (
                    <button
                      key={p.popis}
                      role="menuitem"
                      disabled={p.zakazano}
                      style={p.zakazano ? { opacity: 0.45 } : undefined}
                      onClick={() => {
                        setOtevreno('');
                        p.akce();
                      }}
                    >
                      <span>{p.popis}</span>
                      {p.zkratka && <span className="mono">{p.zkratka}</span>}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
      </nav>
      {oProgramu && (
        <Dialog titulek={NAZEV} pole={[]} onOk={() => setOProgramu(false)} onZrusit={() => setOProgramu(false)}>
          <div style={{ lineHeight: 1.6 }}>
            <p style={{ margin: 0 }}>Simulátor elektrických obvodů s knihovnou bloků z výuky (EMB, EP).</p>
            <p className="mono muted" style={{ margin: 0, fontSize: 12 }}>
              verze {st.info?.verze ?? '0.1.0'} · ngspice {(st.info?.ngspice as { verze?: string } | undefined)?.verze ?? '?'} · {st.info?.platforma}
            </p>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              Výpočty dělá ngspice (BSD licence). Pracovní prostor: {st.predvolby?.pracovniProstor ?? '—'}
            </p>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** Indikace, že Claude ovládá aplikaci přes MCP. Svítí 30 minut od posledního požadavku, po 2 minutách klidu zešedne. */
function ClaudeAktivni() {
  const [posledni, setPosledni] = useState(0);
  const [, setTik] = useState(0);
  useEffect(() => {
    window.nics?.priMcpAktivite?.(() => setPosledni(Date.now()));
    const t = setInterval(() => setTik((x) => x + 1), 10_000);
    return () => clearInterval(t);
  }, []);
  const ticho = Date.now() - posledni;
  if (!posledni || ticho > 30 * 60_000) return null;
  const cas = new Date(posledni).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
  return (
    <span className="stitek claude" style={{ marginLeft: 10, opacity: ticho > 120_000 ? 0.55 : 1 }} title={`Claude ovládá aplikaci přes MCP (poslední požadavek v ${cas}). Jeho úpravy vrátíš Ctrl+Z.`} data-testid="claude-aktivni">
      Claude připojen
    </span>
  );
}

/** Krok zoomu rozhraní: +1 větší, −1 menší, 0 = 100 %. Uloží se do předvoleb. */
function zmenZoomRozhrani(smer: -1 | 0 | 1) {
  const s = useStav.getState();
  const z = s.predvolby?.zoomRozhrani ?? 1;
  const kroky = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2];
  let i = kroky.findIndex((k) => Math.abs(k - z) < 0.01);
  if (i < 0) i = 2;
  const novy = smer === 0 ? 1 : kroky[Math.max(0, Math.min(kroky.length - 1, i + smer))];
  s.ulozPredvolby({ zoomRozhrani: novy }).catch(() => undefined);
}

export function Aplikace() {
  const st = useStav();
  const [chyba, setChyba] = useState<string>();
  useEffect(() => {
    st.start().catch((e) => setChyba((e as Error).message));
    priMenu((akce) => {
      const s = useStav.getState();
      if (akce === 'domov') s.navigace({ typ: 'domov' });
      else if (akce === 'ulozit') s.uloz();
      else if (akce === 'zpet') (s.obrazovka.typ === 'editorBloku' ? window.dispatchEvent(new Event('nics-zpet-bloku')) : s.zpet());
      else if (akce === 'vpred') s.vpred();
      else if (akce === 'spustit') s.simuluj();
      else if (akce === 'vysledky') s.set({ panelVysledku: !s.panelVysledku });
      else if (akce === 'predvolby') s.navigace({ typ: 'predvolby' });
      else if (akce === 'zoom+') zmenZoomRozhrani(1);
      else if (akce === 'zoom-') zmenZoomRozhrani(-1);
      else if (akce === 'zoom0') zmenZoomRozhrani(0);
      else if (akce.startsWith('export-')) exportuj(akce.slice(7) as 'bom' | 'kicad' | 'netlist');
    });
    const klavesa = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      // Ctrl + / Ctrl − / Ctrl 0: zoom celého rozhraní (v Electronu to obslouží nabídka Zobrazit)
      if (ctrl && !e.altKey && !window.nics && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0') && !(e.target as HTMLElement)?.closest?.('input,textarea,select')) {
        e.preventDefault();
        zmenZoomRozhrani(e.key === '0' ? 0 : e.key === '-' ? -1 : 1);
        return;
      }
      if (ctrl && e.key === ',') {
        e.preventDefault();
        useStav.getState().navigace({ typ: 'predvolby' });
      } else if (ctrl && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        useStav.getState().navigace({ typ: 'domov' });
      } else if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'n' && useStav.getState().prehled) {
        e.preventDefault();
        useStav.getState().set({ souborDialog: 'novyObvod' });
      } else if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'o' && useStav.getState().prehled) {
        e.preventDefault();
        useStav.getState().set({ souborDialog: 'otevrit' });
      } else if (ctrl && e.shiftKey && e.key.toLowerCase() === 's') {
        const s = useStav.getState();
        if (s.obvod && s.dokument.druh === 'obvod') {
          e.preventDefault();
          e.stopImmediatePropagation();
          s.set({ souborDialog: 'ulozitJako' });
        }
      }
    };
    window.addEventListener('keydown', klavesa);
    const pred = (e: BeforeUnloadEvent) => {
      if (useStav.getState().neulozeno) e.preventDefault();
    };
    window.addEventListener('beforeunload', pred);
    // po návratu do okna obnovit přehled prostoru (soubory se mohly změnit mimo aplikaci)
    const fokus = () => {
      const s = useStav.getState();
      if (s.prehled) s.obnovPrehled().catch(() => undefined);
    };
    window.addEventListener('focus', fokus);
    return () => {
      window.removeEventListener('focus', fokus);
      window.removeEventListener('keydown', klavesa);
      window.removeEventListener('beforeunload', pred);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const p = st.predvolby;
  const vlastni = p?.vlastniMotivy.find((m) => m.id === p.motiv);
  const motiv = vlastni ? 'papir' : (p?.motiv ?? 'papir');
  const styl = { ...(vlastni ? Object.fromEntries(Object.entries(vlastni.tokeny).map(([k, v]) => [k.startsWith('--') ? k : `--${k}`, v])) : {}), ['--pismo' as string]: `${p?.pismo ?? 13}px`, fontSize: p?.pismo ?? 13 } as React.CSSProperties;
  useEffect(() => {
    document.body.className = `t-${motiv}`;
  }, [motiv]);
  // zoom celého rozhraní: v Electronu jako zoom okna, v prohlížeči přes CSS zoom
  const zoomRozhrani = p?.zoomRozhrani ?? 1;
  useEffect(() => {
    if (window.nics?.nastavZoom) {
      window.nics.nastavZoom(zoomRozhrani).catch(() => undefined);
      document.documentElement.style.removeProperty('zoom');
    } else if (zoomRozhrani === 1) document.documentElement.style.removeProperty('zoom');
    else document.documentElement.style.setProperty('zoom', String(zoomRozhrani));
  }, [zoomRozhrani]);

  const o = st.obrazovka;
  const titulekDok = o.typ === 'editor' && st.obvod ? `${st.dokument.druh === 'blok' ? 'blok ' : ''}${st.obvod.id}${st.neulozeno ? ' • neuloženo' : st.obvod.upraveno ? ` · uloženo ${new Date(st.obvod.upraveno).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}` : ''}` : '';
  return (
    <div className={`app t-${motiv} hustota-${p?.hustota ?? 'normalni'} ikony-${p?.velikostIkon ?? 'stredni'} ${p?.animaceProudu === false ? 'bez-animace' : ''}`} style={styl}>
      <div style={{ height: 30, display: 'flex', alignItems: 'center', gap: 12, padding: '0 10px', background: 'var(--chrome)', borderBottom: '1px solid var(--line)', flexShrink: 0 }}>
        <button style={{ display: 'flex', alignItems: 'center', gap: 7, border: 0, background: 'transparent', color: 'var(--text)', cursor: 'pointer', padding: 0 }} onClick={() => st.navigace({ typ: 'domov' })} title="Domů">
          <Logo />
          <span className="mono" style={{ fontWeight: 600, fontSize: 12, letterSpacing: '.08em' }}>
            NOTIMPORTANT CIRCUIT STUDIO
          </span>
        </button>
        <Nabidka />
        <div className="mono" style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--muted)' }} data-testid="stav-dokumentu">
          {titulekDok}
        </div>
        <ClaudeAktivni />
        <HlidaniZmen />
        <IndikatorCloudu />
        <UpozorneniAktualizace />
      </div>
      {chyba && (
        <div className="box-err" style={{ margin: 20 }}>
          Program se nepodařilo spustit: {chyba}
        </div>
      )}
      {!st.predvolby && !chyba && <div style={{ padding: 20 }} className="muted">Načítám…</div>}
      {st.predvolby && (
        <>
          {o.typ === 'domov' && <Domov />}
          {o.typ === 'editor' && (st.obvod ? <Editor /> : <Domov />)}
          {o.typ === 'karta' && <KartaBloku id={o.id} verze={o.verze} />}
          {o.typ === 'editorBloku' && <EditorBloku id={o.id} />}
          {o.typ === 'katalog' && <Katalog />}
          <SouborDialogy />
          {o.typ === 'pristroje' && <Pristroje />}
          {o.typ === 'predvolby' && <PredvolbyObrazovka />}
        </>
      )}
      <div style={{ position: 'fixed', bottom: 32, left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', gap: 6, zIndex: 60, pointerEvents: 'none' }} aria-live="polite">
        {st.hlasky.map((h) => (
          <div key={h.id} className={h.druh === 'chyba' ? 'box-err' : 'karta'} style={{ padding: '8px 14px', boxShadow: '0 6px 20px rgba(0,0,0,.2)', borderColor: h.druh === 'ok' ? 'var(--ok)' : undefined, maxWidth: 640, pointerEvents: 'auto' }} data-testid="hlaska">
            {h.text}
          </div>
        ))}
      </div>
    </div>
  );
}
