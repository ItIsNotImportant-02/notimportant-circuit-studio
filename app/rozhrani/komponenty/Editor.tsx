/**
 * Hlavní okno editoru: pás nástrojů, struktura obvodu, plátno, výsledky, vlastnosti a stavový řádek.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStav, useNazvyUzlu } from '../stav';
import { normalizujRamecek, pruchodyHranici, blokZOhraniceni } from '../../jadro/ohraniceni';
import { jmenaUzlu } from '../../jadro/uzly';
import { idZNazvu } from '../../jadro/bloky';
import { symbolBloku } from '../../jadro/geometrie';
import { EditorSymbolu } from './EditorSymbolu';
import { zobrazUzel } from '../../jadro/uzly';
import { api } from '../api';
import { Ikona, MiniZnacka } from '../symboly';
import { SOUCASTKY, NAZVY_KATEGORII, definice, type Kategorie } from '../../jadro/soucastky';
import { formatujHodnotu, zkusParsovat } from '../../jadro/jednotky';
import { NAZVY_ANALYZ, NAZVY_UROVNI, type Uroven, type OdkazNaBlok } from '../../jadro/model';
import { Platno, barvaNapeti, obrys } from './Platno';
import { Vysledky } from './Vysledky';
import { Vlastnosti } from './Vlastnosti';
import { Dialog } from './Dialog';
import { poradiPasu, soucastkyPasu } from '../pas';
import { useRozlozeni, Tahlo, SbalenyPanel, TlacitkoSbalit, MEZE, VYCHOZI_ROZLOZENI } from './Rozlozeni';
import { elektrikaZVysledku } from '../elektrika';
import { aktualizujPiny } from '../../jadro/geometrie';

function Tb({ ikona, popis, on, onClick, children, test, title, disabled }: { ikona?: string; popis: string; on?: boolean; onClick: () => void; children?: React.ReactNode; test?: string; title?: string; disabled?: boolean }) {
  return (
    <button className={`tb ${on ? 'on' : ''}`} onClick={onClick} data-testid={test} title={title ?? popis} aria-pressed={on} disabled={disabled}>
      {children ?? (ikona && <Ikona jm={ikona} />)}
      {popis}
    </button>
  );
}

/** Krátké popisky součástek v pásu nástrojů (ostatní: předpona označení). */
const ZKRATKY: Record<string, string> = { rezistor: 'R', kondenzator: 'C', civka: 'L', zdroj_napeti: 'U', zdroj_proudu: 'I', zem: 'Zem', dioda: 'D', oz: 'OZ', port: 'Port', spinac: 'Spínač' };

function NabidkaBloku({ onZavrit }: { onZavrit: () => void }) {
  const prehled = useStav((s) => s.prehled);
  const bloky = useStav((s) => s.bloky);
  const set = useStav((s) => s.set);
  const navigace = useStav((s) => s.navigace);
  const [hledat, setHledat] = useState('');
  const [predmet, setPredmet] = useState('');
  const predmety = [...new Set((prehled?.bloky ?? []).map((b) => b.predmet).filter(Boolean))] as string[];
  const seznam = (prehled?.bloky ?? []).filter((b) => (!predmet || b.predmet === predmet) && (!hledat || `${b.nazev} ${b.id} ${b.predmet} ${b.popis}`.toLowerCase().includes(hledat.toLowerCase())));
  const vloz = (id: string, verze: OdkazNaBlok['verze']) => {
    set({ nastroj: { typ: 'blok', odkaz: { id, verze } } });
    onZavrit();
  };
  return (
    <div className="rozbal" role="dialog" aria-label="Vložit blok z knihovny" style={{ width: 380, top: 96, left: 380, padding: 0 }} onPointerDown={(e) => e.stopPropagation()}>
      <div style={{ padding: 8, borderBottom: '1px solid var(--line)' }}>
        <input autoFocus className="field" style={{ width: '100%', height: 28, fontFamily: 'var(--font-ui)', borderColor: 'var(--accent)' }} placeholder="Hledat blok (název, předmět, vzorec)" value={hledat} onChange={(e) => setHledat(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onZavrit()} />
        <div className="seg" style={{ marginTop: 8 }}>
          <button className={!predmet ? 'on' : ''} onClick={() => setPredmet('')}>
            Vše
          </button>
          {predmety.map((p) => (
            <button key={p} className={predmet === p ? 'on' : ''} onClick={() => setPredmet(p)}>
              {p}
            </button>
          ))}
        </div>
      </div>
      <div className="scroll" style={{ maxHeight: 380, padding: '6px 0' }}>
        {seznam.length === 0 && <div className="dim" style={{ padding: '8px 12px' }}>Žádný blok neodpovídá.</div>}
        {seznam.map((b) => {
          const posledni = b.verze.length ? b.verze[b.verze.length - 1] : 'koncept';
          const def = bloky.get(`${b.id}@${posledni}`);
          return (
            <button key={b.id} className="tr klik" style={{ padding: '8px 12px', alignItems: 'flex-start', gap: 10, height: 'auto' }} onClick={() => vloz(b.id, posledni)} data-testid={`vlozit-blok-${b.id}`}>
              <svg width={40} height={34} viewBox="0 0 40 34" fill="none" aria-hidden="true">
                <rect x={8} y={1} width={24} height={32} className="blk" strokeWidth={1.2} />
                <path d="M0 9h8M32 17h8M20 5v24" className="ink" strokeWidth={1} opacity={0.5} />
              </svg>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <b style={{ fontWeight: 600 }}>{b.nazev}</b>
                  <span className="mono muted" style={{ fontSize: 11 }}>
                    {posledni === 'koncept' ? 'koncept' : `v${posledni}`}
                  </span>
                </div>
                <div className="mono muted" style={{ fontSize: 11 }}>
                  {def?.vzorce[0]?.vyraz ?? b.popis ?? ''} · {def?.porty.length ?? '?'} porty
                </div>
                <div style={{ fontSize: 11, color: b.overeni && b.overeni.ok === b.overeni.celkem ? 'var(--ok)' : 'var(--warn)' }}>{b.overeni ? `ověřeno ${b.overeni.ok}/${b.overeni.celkem}` : 'neověřeno'}</div>
              </div>
            </button>
          );
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: 8, borderTop: '1px solid var(--line)' }}>
        <button className="btn" onClick={() => navigace({ typ: 'domov' })}>
          Spravovat knihovnu…
        </button>
        <button className="btn" onClick={() => (onZavrit(), window.dispatchEvent(new CustomEvent('nics:novy-blok')))}>
          Nový blok…
        </button>
      </div>
    </div>
  );
}

function NabidkaSoucastek({ onZavrit }: { onZavrit: () => void }) {
  const set = useStav((s) => s.set);
  const kategorie = Object.keys(NAZVY_KATEGORII) as Kategorie[];
  return (
    <div className="rozbal" style={{ top: 96, left: 160, display: 'grid', gridTemplateColumns: 'repeat(3, auto)', gap: 0, padding: 6 }} onPointerDown={(e) => e.stopPropagation()}>
      {kategorie.map((k) => (
        <div key={k} className="sloupec" style={{ gap: 0, padding: 4 }}>
          <div className="lbl" style={{ padding: '4px 8px' }}>
            {NAZVY_KATEGORII[k]}
          </div>
          {Object.values(SOUCASTKY)
            .filter((d) => d.kategorie === k)
            .map((d) => (
              <button
                key={d.typ}
                className="tr klik"
                style={{ height: 26 }}
                onClick={() => {
                  set({ nastroj: { typ: 'vlozit', soucastka: d.typ } });
                  onZavrit();
                }}
                data-testid={`soucastka-${d.typ}`}
              >
                <MiniZnacka typ={d.typ} />
                {d.nazev}
              </button>
            ))}
        </div>
      ))}
    </div>
  );
}

function RychleVlozeni({ onZavrit }: { onZavrit: () => void }) {
  const set = useStav((s) => s.set);
  const prehled = useStav((s) => s.prehled);
  const [t, setT] = useState('');
  const polozky = useMemo(
    () => [
      ...Object.values(SOUCASTKY).map((d) => ({ nazev: d.nazev, klic: `${d.nazev} ${d.typ} ${d.predpona}`, akce: () => set({ nastroj: { typ: 'vlozit', soucastka: d.typ } }) })),
      ...(prehled?.bloky ?? []).map((b) => ({ nazev: `Blok: ${b.nazev}`, klic: `${b.nazev} ${b.id} blok`, akce: () => set({ nastroj: { typ: 'blok', odkaz: { id: b.id, verze: b.verze.length ? b.verze[b.verze.length - 1] : 'koncept' } } }) })),
    ],
    [prehled, set],
  );
  const shoda = polozky.filter((p) => p.klic.toLowerCase().includes(t.toLowerCase())).slice(0, 12);
  return (
    <div className="modal-pozadi" onPointerDown={onZavrit}>
      <div className="modal" style={{ width: 420, alignSelf: 'flex-start', marginTop: 120 }} onPointerDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          className="field"
          style={{ height: 34, margin: 10, fontFamily: 'var(--font-ui)', fontSize: 14 }}
          placeholder="Vložit součástku nebo blok…"
          value={t}
          onChange={(e) => setT(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onZavrit();
            if (e.key === 'Enter' && shoda[0]) {
              shoda[0].akce();
              onZavrit();
            }
          }}
        />
        <div style={{ paddingBottom: 6 }}>
          {shoda.map((p, i) => (
            <button key={p.klic} className={`tr klik ${i === 0 ? 'sel' : ''}`} onClick={() => (p.akce(), onZavrit())}>
              {p.nazev}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Struktura({ el, sirka = 240, onSbal }: { el?: ReturnType<typeof elektrikaZVysledku>; sirka?: number; onSbal?: () => void }) {
  const obvod = useStav((s) => s.obvod)!;
  const vyber = useStav((s) => s.vyber);
  const set = useStav((s) => s.set);
  const rozbalene = useStav((s) => s.rozbalene);
  const defBloku = useStav((s) => s.defBloku);
  const vysledek = useStav((s) => s.vysledek);
  const analyza = useStav((s) => s.analyza);
  const [otevreneStromy, setOtevrene] = useState<string[]>([]);
  const nazvy = useNazvyUzlu();
  const napeti = el?.napeti ?? {};
  const vmax = Math.max(1e-12, ...Object.values(napeti).filter(Number.isFinite).map(Math.abs));
  const uzly = Object.keys(napeti).filter((u) => u !== '0').sort((a, b) => Number(a.startsWith('N_')) - Number(b.startsWith('N_')) || a.localeCompare(b));
  const hodnota = (typ: string, h: Record<string, string>) => {
    try {
      const d = definice(typ);
      const p = d.parametry.find((x) => x.id === d.hlavni);
      const v = d.hlavni ? h[d.hlavni] : undefined;
      if (!p || v === undefined) return '';
      const x = p.text ? undefined : zkusParsovat(v);
      return x === undefined ? v : formatujHodnotu(x, p.jednotka, { cislic: 3 });
    } catch {
      return '';
    }
  };
  return (
    <aside style={{ width: sirka, flexShrink: 0, background: 'var(--panel)', borderRight: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', minHeight: 0 }} aria-label="Struktura obvodu" data-testid="levy-panel">
      <div className="hlava">
        <span className="lbl">Struktura obvodu</span>
        <span className="radek" style={{ gap: 6 }}>
          <span className="mono dim" style={{ fontSize: 11 }}>
            {obvod.soucastky.length + obvod.bloky.length} prvků
          </span>
          {onSbal && <TlacitkoSbalit strana="vlevo" onSbal={onSbal} test="sbalit-levy" />}
        </span>
      </div>
      <div className="scroll" style={{ flex: 1 }}>
        <div style={{ padding: '6px 0', display: 'flex', flexDirection: 'column' }}>
          <div className="tr" style={{ fontWeight: 600 }}>
            ▾ {obvod.nazev}
          </div>
          {obvod.bloky.map((b) => {
            const d = defBloku(b);
            const otevren = otevreneStromy.includes(b.ref);
            return (
              <div key={b.ref}>
                <button className={`tr klik ${vyber.includes(`b:${b.ref}`) ? 'sel' : ''}`} style={{ paddingLeft: 14 }} onClick={() => set({ vyber: [`b:${b.ref}`] })} onDoubleClick={() => set({ rozbalene: rozbalene.includes(b.ref) ? rozbalene.filter((x) => x !== b.ref) : [...rozbalene, b.ref] })}>
                  <span
                    role="button"
                    aria-label="Rozbalit strom"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOtevrene(otevren ? otevreneStromy.filter((x) => x !== b.ref) : [...otevreneStromy, b.ref]);
                    }}
                    style={{ width: 10 }}
                  >
                    {otevren ? '▾' : '▸'}
                  </span>
                  <span className="k" style={{ color: vyber.includes(`b:${b.ref}`) ? 'var(--accent)' : undefined }}>
                    {b.ref}
                  </span>
                  {d?.nazev ?? b.blok.id}
                  <span className="v">{b.blok.verze === 'koncept' ? 'k' : `v${b.blok.verze}`}</span>
                </button>
                {otevren &&
                  d?.vnitrek.soucastky
                    .filter((s) => s.typ !== 'port')
                    .map((s) => (
                      <div key={s.ref} className="tr" style={{ paddingLeft: 44, color: 'var(--muted)' }}>
                        <span className="k">{s.ref}</span>
                        {definice(s.typ).nazev.toLowerCase()}
                        <span className="v">{hodnota(s.typ, Object.fromEntries(Object.entries(s.hodnoty).map(([k, v]) => [k, v.replace(/^\{(\w+)\}$/, (_m, p: string) => b.parametry[p] ?? d.parametry.find((x) => x.id === p)?.vychozi ?? v)])))}</span>
                      </div>
                    ))}
              </div>
            );
          })}
          {obvod.soucastky
            .filter((s) => s.typ !== 'zem')
            .map((s) => (
              <button key={s.ref} className={`tr klik ${vyber.includes(`s:${s.ref}`) ? 'sel' : ''}`} style={{ paddingLeft: 24 }} onClick={() => set({ vyber: [`s:${s.ref}`] })}>
                <span className="k">{s.ref}</span>
                {definice(s.typ).nazev.toLowerCase()}
                <span className="v">{hodnota(s.typ, s.hodnoty)}</span>
              </button>
            ))}
        </div>
        <div className="hlava" style={{ borderTop: '1px solid var(--line)' }}>
          <span className="lbl">Uzly</span>
        </div>
        <div style={{ padding: '6px 0' }}>
          {uzly.length === 0 && <div className="tr dim">spusť simulaci (F5)</div>}
          {uzly.length > 0 && (
            <div className="tr" data-testid="uzel-0" title="Zem obvodu (uzel 0), vztažný bod všech napětí">
              <svg width={10} height={10} aria-hidden="true">
                <rect width={10} height={10} style={{ fill: 'var(--wire0)' }} />
              </svg>
              <span className="mono" style={{ fontSize: 12 }}>GND</span>
              <span className="v">0 V</span>
            </div>
          )}
          {uzly.map((u) => (
            <div key={u} className="tr" data-testid={`uzel-${u}`} title={nazvy[u] && nazvy[u] !== u ? `interní jméno pro SPICE: ${u}` : undefined}>
              <svg width={10} height={10} aria-hidden="true">
                <rect width={10} height={10} style={{ fill: barvaNapeti(napeti[u], vmax) }} />
              </svg>
              <span className="mono" style={{ fontSize: 12 }}>
                {zobrazUzel(u, nazvy)}
              </span>
              <span className="v">{formatujHodnotu(napeti[u], 'V', { cislic: 4 })}</span>
            </div>
          ))}
        </div>
        <div className="hlava" style={{ borderTop: '1px solid var(--line)' }}>
          <span className="lbl">Analýzy</span>
        </div>
        <div style={{ padding: '6px 0' }}>
          {obvod.analyzy.map((a, i) => (
            <button key={i} className={`tr klik ${i === analyza ? 'sel' : ''}`} onClick={() => set({ analyza: i, vyber: [] })}>
              <span style={{ color: vysledek?.analyzy.some((x) => x.typ === a.typ) ? 'var(--ok)' : 'var(--dim)' }}>{vysledek?.analyzy.some((x) => x.typ === a.typ) ? '●' : '○'}</span>
              {NAZVY_ANALYZ[a.typ]}
              <span className="v">{i === analyza && vysledek ? `${Math.round(vysledek.trvaniMs)} ms` : ''}</span>
            </button>
          ))}
          <button className="tr klik dim" onClick={() => set({ vyber: [] })}>
            ○ + přidat analýzu (ve vlastnostech obvodu)
          </button>
        </div>
      </div>
    </aside>
  );
}

export function Editor() {
  const s = useStav();
  const { obvod, nastroj, set, uroven, pohled, zivy, pocitam, vysledek, dokument, analyza, cas } = s;
  const [nabidka, setNabidka] = useState<'' | 'bloky' | 'soucastky'>('');
  const [rychle, setRychle] = useState(false);
  const [zVyberu, setZVyberu] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const rozl = useRozlozeni();
  const { r } = rozl;
  // spodní panel: sbalení se pamatuje (F8, nabídka Zobrazit i tlačítko)
  const prvniRozlozeni = useRef(true);
  useEffect(() => {
    if (prvniRozlozeni.current) {
      prvniRozlozeni.current = false;
      if (s.predvolby?.rozlozeni?.spodniSbalen) set({ panelVysledku: false });
      return;
    }
    if (!!s.predvolby?.rozlozeni?.spodniSbalen !== !s.panelVysledku) rozl.uloz({ spodniSbalen: !s.panelVysledku });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.panelVysledku]);
  const prepniSpodni = (otevrit: boolean) => set({ panelVysledku: otevrit });
  const el = useMemo(() => elektrikaZVysledku(vysledek, cas, obvod?.bloky ?? [], s.defBloku, s.frekvenceAC), [vysledek, cas, obvod?.bloky, s.defBloku, s.frekvenceAC]);

  useEffect(() => {
    const klavesa = (e: KeyboardEvent) => {
      const st = useStav.getState();
      if (st.obrazovka.typ !== 'editor') return;
      const vPoli = !!(e.target as HTMLElement)?.closest('input,textarea,select');
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'F5') {
        e.preventDefault();
        st.simuluj();
      } else if (e.key === 'F8') {
        e.preventDefault();
        prepniSpodni(!st.panelVysledku);
      } else if (ctrl && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        st.uloz();
      } else if (vPoli) return;
      else if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        st.zpet();
      } else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        st.vpred();
      } else if (ctrl && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setRychle(true);
      } else if (ctrl && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const o = st.obvod!;
        st.set({ vyber: [...o.soucastky.map((x) => `s:${x.ref}`), ...o.bloky.map((x) => `b:${x.ref}`), ...(o.kresba?.vodice ?? []).map((w) => `w:${w.id}`), ...(o.kresba?.navesti ?? []).map((n) => `n:${n.id}`), ...(o.kresba?.sipky ?? []).map((x) => `a:${x.id}`), ...(o.kresba?.panely ?? []).map((x) => `p:${x.id}`)] });
      } else if (e.key === 'Delete' || (e.key === 'Backspace' && st.nastroj.typ === 'vyber')) {
        smazVyber();
      } else if (!ctrl && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') st.set({ nastroj: { typ: 'vyber' } });
        else if (k === 'w') st.set({ nastroj: { typ: 'vodic' } });
        else if (k === 'l') st.set({ nastroj: { typ: 'navesti' } });
        else if (k === 't') st.set({ nastroj: { typ: 'text' } });
        else if (k === 'p') st.set({ nastroj: { typ: 'sonda' } });
        else if (k === 'u') st.set({ nastroj: { typ: 'sipkaU' } });
        else if (k === 'i') st.set({ nastroj: { typ: 'sipkaI' } });
      }
    };
    window.addEventListener('keydown', klavesa);
    const zavri = () => setNabidka('');
    window.addEventListener('pointerdown', zavri);
    return () => {
      window.removeEventListener('keydown', klavesa);
      window.removeEventListener('pointerdown', zavri);
    };
  }, []);

  function smazVyber() {
    const st = useStav.getState();
    const v = st.vyber;
    if (!v.length) return;
    st.zmen((o) => {
      o.soucastky = o.soucastky.filter((x) => !v.includes(`s:${x.ref}`));
      o.bloky = o.bloky.filter((x) => !v.includes(`b:${x.ref}`));
      if (o.kresba) {
        o.kresba.vodice = o.kresba.vodice.filter((w) => !v.includes(`w:${w.id}`));
        o.kresba.navesti = o.kresba.navesti.filter((n) => !v.includes(`n:${n.id}`));
        o.kresba.texty = (o.kresba.texty ?? []).filter((t) => !v.includes(`t:${t.id}`));
        if (o.kresba.sipky) o.kresba.sipky = o.kresba.sipky.filter((x) => !v.includes(`a:${x.id}`));
        if (o.kresba.panely) o.kresba.panely = o.kresba.panely.filter((x) => !v.includes(`p:${x.id}`) && !v.includes(`s:${x.ref}`));
      }
      return o;
    });
    st.set({ vyber: [] });
  }

  if (!obvod) return null;
  const chyb = vysledek?.hlaseni.filter((h) => h.uroven === 'chyba').length ?? 0;
  const upozorneni = vysledek?.hlaseni.filter((h) => h.uroven === 'upozorneni').length ?? 0;
  const ngspiceOk = !!(s.info?.ngspice && !(s.info.ngspice as { chyba?: string }).chyba);
  const jeBlok = dokument.druh === 'blok';
  const vyberSoucastek = s.vyber.filter((x) => x.startsWith('s:') || x.startsWith('b:')).map((x) => x.slice(2));

  const soucastkyNaPasu = soucastkyPasu(s.predvolby?.soucastkyPasu, (t) => !!SOUCASTKY[t]);
  const skupiny: Record<string, React.ReactNode> = {
        kresleni: (
<div className="grp" role="group" aria-label="Kreslení">
          <div className="grp-row">
            <Tb ikona="vyber" popis="Výběr" on={nastroj.typ === 'vyber'} onClick={() => set({ nastroj: { typ: 'vyber' } })} title="Výběr (V)" />
            <Tb ikona="vodic" popis="Vodič" on={nastroj.typ === 'vodic'} onClick={() => set({ nastroj: { typ: 'vodic' } })} test="nastroj-vodic" title="Vodič (W): klikej body, ukonči na pinu nebo dvojklikem" />
            <Tb ikona="navesti" popis="Název uzlu" on={nastroj.typ === 'navesti'} onClick={() => set({ nastroj: { typ: 'navesti' } })} title="Název uzlu (L): klikni na vodič nebo vývod a pojmenuj ho (A, VOUT…). Stejný název spojí místa i bez vodiče. Popisek jde odtáhnout." test="nastroj-nazev-uzlu" />
            <Tb ikona="text" popis="Text" on={nastroj.typ === 'text'} onClick={() => set({ nastroj: { typ: 'text' } })} title="Poznámka (T)" />
            <Tb ikona="sonda" popis="Sonda" on={nastroj.typ === 'sonda'} onClick={() => set({ nastroj: { typ: 'sonda' } })} title="Sonda (P): klik na vodič = napětí, na součástku = U, I, P" />
            <Tb ikona="otocit" popis="Otočit" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }))} disabled={!s.vyber.length && nastroj.typ !== 'vlozit' && nastroj.typ !== 'blok'} title="Otočit (R)" />
          </div>
          <div className="grp-t">Kreslení</div>
        </div>
        ),
        soucastky: (
<div className="grp" role="group" aria-label="Součástky">
          <div className="grp-row">
            {soucastkyNaPasu.map((typ) => (
              <Tb key={typ} popis={ZKRATKY[typ] ?? definice(typ).predpona ?? typ} on={nastroj.typ === 'vlozit' && nastroj.soucastka === typ} onClick={() => set({ nastroj: { typ: 'vlozit', soucastka: typ } })} test={`vlozit-${typ}`} title={definice(typ).nazev}>
                <MiniZnacka typ={typ} />
              </Tb>
            ))}
            <Tb popis="Další ▾" on={nabidka === 'soucastky'} onClick={() => setNabidka(nabidka === 'soucastky' ? '' : 'soucastky')} test="dalsi-soucastky">
              <svg width={16} height={12} viewBox="0 0 16 12" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                <path d="M4 4l4 4 4-4" />
              </svg>
            </Tb>
          </div>
          <div className="grp-t">Součástky</div>
        </div>
        ),
        bloky: (
<div className="grp" role="group" aria-label="Bloky">
          <div className="grp-row">
            <Tb ikona="blok" popis="Vložit blok ▾" on={nabidka === 'bloky' || nastroj.typ === 'blok'} onClick={() => setNabidka(nabidka === 'bloky' ? '' : 'bloky')} test="vlozit-blok" />
            <Tb ikona="ohraniceni" popis="Ohraničení" on={nastroj.typ === 'ohraniceni'} onClick={() => set({ nastroj: { typ: 'ohraniceni' } })} disabled={jeBlok} test="nastroj-ohraniceni" title="Nový blok: táhni čárkovaný rámeček kolem části schématu. Vodiče, které rámeček protnou, budou vstupy a výstupy (porty) bloku." />
            <Tb ikona="zvyberu" popis="Z výběru" onClick={() => setZVyberu(true)} disabled={!vyberSoucastek.length || jeBlok} test="z-vyberu" title="Nový blok z vybraných součástek (rámeček se nakreslí kolem nich)" />
          </div>
          <div className="grp-t">Bloky</div>
        </div>
        ),
        pristroje: (
<div className="grp" role="group" aria-label="Přístroje">
          <div className="grp-row">
            <Tb ikona="voltmetr" popis="Voltm." on={nastroj.typ === 'vlozit' && nastroj.soucastka === 'voltmetr'} onClick={() => set({ nastroj: { typ: 'vlozit', soucastka: 'voltmetr' } })} />
            <Tb ikona="ampermetr" popis="Ampérm." on={nastroj.typ === 'vlozit' && nastroj.soucastka === 'ampermetr'} onClick={() => set({ nastroj: { typ: 'vlozit', soucastka: 'ampermetr' } })} />
            <Tb ikona="osciloskop" popis="Osc." on={nastroj.typ === 'vlozit' && nastroj.soucastka === 'sonda_osc'} onClick={() => set({ nastroj: { typ: 'vlozit', soucastka: 'sonda_osc' } })} />
            <Tb ikona="generator" popis="Gen." on={nastroj.typ === 'vlozit' && nastroj.soucastka === 'generator'} onClick={() => set({ nastroj: { typ: 'vlozit', soucastka: 'generator' } })} />
            <Tb ikona="zdroj_lab" popis="Zdroj" on={nastroj.typ === 'vlozit' && nastroj.soucastka === 'zdroj_lab'} onClick={() => set({ nastroj: { typ: 'vlozit', soucastka: 'zdroj_lab' } })} />
            <Tb ikona="osciloskop" popis="Panely" onClick={() => s.navigace({ typ: 'pristroje' })} title="Přední panely přístrojů" test="panely-pristroju" />
          </div>
          <div className="grp-t">Přístroje</div>
        </div>
        ),
        veliciny: (
<div className="grp" role="group" aria-label="Veličiny">
          <div className="grp-row">
            <Tb ikona="sipkaU" popis="Šipka U" on={nastroj.typ === 'sipkaU'} onClick={() => set({ nastroj: { typ: 'sipkaU' } })} test="nastroj-sipka-u" title="Šipka napětí (U): klikni na uzel A a pak na uzel B (nebo GND). Ukáže U_AB = V(A) − V(B)." />
            <Tb ikona="sipkaI" popis="Šipka I" on={nastroj.typ === 'sipkaI'} onClick={() => set({ nastroj: { typ: 'sipkaI' } })} test="nastroj-sipka-i" title="Šipka proudu (I): klikni na vodič nebo součástku a pak o kus dál ve směru proudu." />
            <div className="sloupec" style={{ gap: 2, justifyContent: 'center' }}>
              <select aria-label="Zobrazení střídavých veličin" className="field" style={{ width: 118, height: 20, fontSize: 11 }} value={s.zobrazeniAC} onChange={(e) => set({ zobrazeniAC: e.target.value as typeof s.zobrazeniAC })} title="Jak ukazovat fázory z AC analýzy" data-testid="zobrazeni-ac">
                <option value="amp_faze">amplituda ∠ fáze</option>
                <option value="re_im">Re + j·Im</option>
                <option value="ef">efektivní hodnota</option>
              </select>
              <select aria-label="Režim hodnot" className="field" style={{ width: 118, height: 20, fontSize: 11 }} value={s.rezimSipek} onChange={(e) => set({ rezimSipek: e.target.value as typeof s.rezimSipek })} title="auto: fázor při AC analýze, okamžitá hodnota při přechodovém ději" data-testid="rezim-sipek">
                <option value="auto">auto</option>
                <option value="okamzita">okamžitá / DC</option>
                <option value="fazor">fázor (AC)</option>
              </select>
            </div>
          </div>
          <div className="grp-t">Veličiny</div>
        </div>
        ),
        simulace: (
<div className="grp" role="group" aria-label="Simulace">
          <div className="grp-row" style={{ gap: 6 }}>
            <select aria-label="Analýza" className="field" style={{ width: 128 }} value={analyza} onChange={(e) => set({ analyza: Number(e.target.value) })} disabled={jeBlok}>
              {obvod.analyzy.map((a, i) => (
                <option key={i} value={i}>
                  {NAZVY_ANALYZ[a.typ]}
                </option>
              ))}
              {obvod.analyzy.length > 1 && <option value={-1}>Všechny analýzy</option>}
            </select>
            <button className="btn pri" onClick={() => s.simuluj()} disabled={jeBlok} data-testid="spustit">
              <Ikona jm="spustit" />
              {pocitam ? 'Počítám…' : 'Spustit'}
              <span className="mono" style={{ fontSize: 10, opacity: 0.8 }}>
                F5
              </span>
            </button>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: 'var(--muted)' }}>
              <input type="checkbox" checked={zivy} onChange={(e) => set({ zivy: e.target.checked })} style={{ accentColor: 'var(--accent)' }} />
              živě
            </label>
          </div>
          <div className="grp-t">Simulace</div>
        </div>
        ),
        modely: (
<div className="grp" role="group" aria-label="Modely a zobrazení" style={{ borderRight: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, justifyContent: 'center', flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="lbl" style={{ width: 54 }}>
                Modely
              </span>
              <div className="seg" role="radiogroup" aria-label="Úroveň modelů">
                {(['idealni', 'realna', 'dil'] as Uroven[]).map((u) => (
                  <button
                    key={u}
                    className={uroven === u ? 'on' : ''}
                    onClick={() => {
                      set({ uroven: u });
                      if (zivy) setTimeout(() => useStav.getState().simuluj({ tichy: true }), 0);
                    }}
                    data-testid={`uroven-${u}`}
                  >
                    {{ idealni: 'Ideální', realna: 'Reálné', dil: 'Díly' }[u]}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="lbl" style={{ width: 54 }}>
                Pohled
              </span>
              <div className="seg">
                <button className={pohled === 'bloky' ? 'on' : ''} onClick={() => set({ pohled: 'bloky' })} data-testid="pohled-bloky" title={jeBlok ? 'Vnější vzhled bloku: značka, jak bude vypadat v obvodu (kreslení, velikost, co ukazuje)' : 'Bloky jako značky'}>
                  Bloky
                </button>
                <button className={pohled === 'soucastky' ? 'on' : ''} onClick={() => set({ pohled: 'soucastky' })} data-testid="pohled-soucastky" title={jeBlok ? 'Vnitřní zapojení bloku' : 'Bloky rozbalené na součástky'}>
                  Součástky
                </button>
              </div>
            </div>
          </div>
          <div className="grp-t">Modely · pohled</div>
        </div>
        ),
  };
  const poradiSkupin = poradiPasu(s.predvolby?.pasNastroju);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {jeBlok && dokument.druh === 'blok' && (
        <div className="row" style={{ gap: 8, padding: '5px 10px', background: 'var(--accent-soft)', borderBottom: '1px solid var(--line2)', fontSize: 12.5, flexShrink: 0 }} data-testid="drobecky-bloku">
          <button className="btn mal" onClick={() => s.zpetNaBlok()} title="Uloží zapojení a vrátí se do editoru bloku (Parametry, Vzorce, Testy). Také Esc." data-testid="zpet-na-blok">
            ← Zpět na blok {dokument.balik.blok.nazev}
          </button>
          <span className="muted">
            <a href="#" onClick={(e) => (e.preventDefault(), s.navigace({ typ: 'domov' }))}>Bloky</a>
            {' › '}
            <a href="#" onClick={(e) => (e.preventDefault(), s.zpetNaBlok())}>{dokument.balik.blok.nazev}</a>
            {' › '}
            <b>Zapojení{dokument.varianta ? ` · varianta ${dokument.balik.blok.varianty?.find((v) => v.id === dokument.varianta)?.nazev ?? dokument.varianta}` : ''}</b>
          </span>
          <span className="dim" style={{ marginLeft: 'auto', fontSize: 11.5 }}>Upravuješ vnitřek bloku. Ctrl+S uloží koncept, Esc tě vrátí do editoru bloku.</span>
        </div>
      )}
      {/* pás nástrojů */}
      <div style={{ display: 'flex', alignItems: 'stretch', background: 'var(--panel)', borderBottom: '1px solid var(--line2)', flexShrink: 0, flexWrap: 'nowrap', overflowX: 'auto', overflowY: 'hidden' }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => { e.preventDefault(); s.navigace({ typ: 'predvolby' }); setTimeout(() => document.getElementById('predvolby-pas')?.scrollIntoView(), 50); }} title="Pravým tlačítkem upravíš pás nástrojů (Předvolby)" data-testid="pas-nastroju">
                {poradiSkupin.map((id) => (
          <div key={id} style={{ display: 'contents' }} data-skupina={id}>
            {skupiny[id]}
          </div>
        ))}
      </div>
      {nabidka === 'bloky' && <NabidkaBloku onZavrit={() => setNabidka('')} />}
      {nabidka === 'soucastky' && <NabidkaSoucastek onZavrit={() => setNabidka('')} />}
      {rychle && <RychleVlozeni onZavrit={() => setRychle(false)} />}
      {(zVyberu || s.ohraniceni) && <DialogBlokuZOhraniceni zVyberu={zVyberu} onKonec={() => (setZVyberu(false), set({ ohraniceni: undefined }))} />}
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {r.levySbalen ? (
          <SbalenyPanel strana="vlevo" popis="Struktura obvodu" onRozbal={() => rozl.uloz({ levySbalen: false })} test="rozbalit-levy" />
        ) : (
          <>
            <Struktura el={el} sirka={r.levy} onSbal={() => rozl.uloz({ levySbalen: true })} />
            <Tahlo smer="x" hodnota={r.levy} meze={MEZE.levy} znamenko={1} popis="Šířka levého panelu" test="tahlo-levy" onZmena={(v) => rozl.nastav({ levy: v })} onKonec={(v) => rozl.uloz({ levy: Number.isNaN(v) ? VYCHOZI_ROZLOZENI.levy : v })} />
          </>
        )}
        <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            {jeBlok && pohled === 'bloky' ? <EditorSymbolu /> : <Platno elektrika={el} />}
            <div className="mono" style={{ position: 'absolute', right: 10, bottom: 10, display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,auto))', border: '1px solid var(--ink)', background: 'var(--panel2)', fontSize: 10, color: 'var(--text)', pointerEvents: 'none' }} data-testid="razitko">
              <div style={{ gridColumn: 'span 3', padding: '3px 8px', borderBottom: '1px solid var(--ink)', fontSize: 11.5, fontWeight: 600 }}>{obvod.nazev.toUpperCase()}</div>
              <div style={{ padding: '3px 8px', borderRight: '1px solid var(--ink)' }}>{obvod.predmet ?? '—'}</div>
              <div style={{ padding: '3px 8px', borderRight: '1px solid var(--ink)' }}>
                {obvod.analyzy[Math.max(0, analyza)] ? `.${obvod.analyzy[Math.max(0, analyza)].typ.toUpperCase()}` : '.OP'} · {NAZVY_UROVNI[uroven].toUpperCase()}
              </div>
              <div style={{ padding: '3px 8px' }}>{new Date(obvod.upraveno ?? Date.now()).toLocaleDateString('cs-CZ')}</div>
            </div>
            {el && (
              <div className="mono" style={{ position: 'absolute', left: 10, bottom: 10, display: 'flex', alignItems: 'center', gap: 8, padding: '4px 8px', border: '1px solid var(--line2)', background: 'var(--panel2)', fontSize: 10.5, color: 'var(--muted)', pointerEvents: 'none' }}>
                <span>0 V</span>
                <span style={{ width: 90, height: 6, background: 'linear-gradient(90deg,var(--wire0),var(--vpos))' }} />
                <span>{formatujHodnotu(Math.max(...Object.values(el.napeti).filter(Number.isFinite).map(Math.abs), 0), 'V', { cislic: 3 })}</span>
                <span style={{ color: 'var(--current)' }}>━ ━ proud</span>
                {cas !== undefined && <span>t = {formatujHodnotu(cas, 's', { cislic: 4 })}</span>}
              </div>
            )}
            <div style={{ position: 'absolute', right: 10, top: 10, display: 'flex', gap: 4 }}>
              <button className="btn mal" onClick={() => set({ zoom: Math.min(5, s.zoom * 1.25) })} aria-label="Přiblížit">
                +
              </button>
              <button className="btn mal" onClick={() => set({ zoom: Math.max(0.2, s.zoom / 1.25) })} aria-label="Oddálit">
                −
              </button>
              <button className="btn mal" onClick={() => window.dispatchEvent(new Event('nics:prizpusob'))}>
                Celé
              </button>
            </div>
          </div>
          {s.panelVysledku && !jeBlok && (
            <div ref={panelRef} style={{ height: r.spodni, flexShrink: 0, borderTop: '1px solid var(--line2)', position: 'relative' }} data-testid="spodni-panel">
              <Tahlo smer="y" hodnota={r.spodni} meze={[MEZE.spodni[0], Math.max(MEZE.spodni[0], Math.min(MEZE.spodni[1], window.innerHeight - 250))]} znamenko={-1} popis="Výška spodního panelu" test="tahlo-spodni" onZmena={(v) => rozl.nastav({ spodni: v })} onKonec={(v) => rozl.uloz({ spodni: Number.isNaN(v) ? VYCHOZI_ROZLOZENI.spodni : v })} />
              <div style={{ position: 'absolute', right: 6, top: 6, zIndex: 2 }}>
                <TlacitkoSbalit strana="dole" onSbal={() => prepniSpodni(false)} test="sbalit-spodni" />
              </div>
              <Vysledky />
            </div>
          )}
          {!s.panelVysledku && !jeBlok && <SbalenyPanel strana="dole" popis="Výsledky: pracovní bod, grafy, průběhy, netlist, zprávy (F8)" onRozbal={() => prepniSpodni(true)} test="rozbalit-spodni" />}
        </main>
        {r.pravySbalen ? (
          <SbalenyPanel strana="vpravo" popis="Vlastnosti" onRozbal={() => rozl.uloz({ pravySbalen: false })} test="rozbalit-pravy" />
        ) : (
          <>
            <Tahlo smer="x" hodnota={r.pravy} meze={MEZE.pravy} znamenko={-1} popis="Šířka pravého panelu" test="tahlo-pravy" onZmena={(v) => rozl.nastav({ pravy: v })} onKonec={(v) => rozl.uloz({ pravy: Number.isNaN(v) ? VYCHOZI_ROZLOZENI.pravy : v })} />
            <Vlastnosti el={el} sirka={r.pravy} onSbal={() => rozl.uloz({ pravySbalen: true })} />
          </>
        )}
      </div>
      <footer className="mono" style={{ height: 22, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 14, padding: '0 10px', background: 'var(--chrome)', borderTop: '1px solid var(--line)', fontSize: 10.5, color: 'var(--muted)' }} data-testid="stavovy-radek">
        <span>
          <span style={{ color: ngspiceOk ? 'var(--ok)' : 'var(--err)' }}>●</span> ngspice{ngspiceOk ? ` ${(s.info!.ngspice as { verze?: string }).verze ?? ''}` : ' nedostupný'}
        </span>
        <span>
          {obvod.analyzy[Math.max(0, analyza)] ? NAZVY_ANALYZ[obvod.analyzy[Math.max(0, analyza)].typ] : ''} · {Object.keys(vysledek?.mapa?.uzly ?? {}).length} uzlů · {obvod.soucastky.length + obvod.bloky.length} prvků
        </span>
        <span
          style={{ cursor: chyb || upozorneni ? 'pointer' : undefined, color: chyb ? 'var(--err)' : undefined }}
          title={chyb || upozorneni ? 'Klikni: ukáže první chybu v obvodu a otevře Zprávy' : undefined}
          data-testid="stav-chyby"
          onClick={() => {
            const h = vysledek?.hlaseni.find((x) => x.uroven === 'chyba') ?? vysledek?.hlaseni.find((x) => x.uroven === 'upozorneni');
            if (!h) return;
            s.set({ panelVysledku: true, zalozka: 'zpravy' });
            s.ukazHlaseni(h);
          }}
        >
          {chyb} chyb · <span style={{ color: upozorneni ? 'var(--warn)' : undefined }}>{upozorneni} upozornění</span>
        </span>
        {pocitam && <span>počítám…</span>}
        <span style={{ marginLeft: 'auto' }}>{nastroj.typ === 'vlozit' ? `vkládání: ${definice(nastroj.soucastka).nazev} (R otočí, Esc konec)` : nastroj.typ === 'vodic' ? 'vodič: klikej body, ukonči na pinu nebo dvojklikem, Esc zruší' : nastroj.typ === 'blok' ? 'vložení bloku: klikni na plátno' : ''}</span>
        <span>zoom {Math.round(s.zoom * 100)} %</span>
        <span>motiv: {s.predvolby?.motiv}</span>
      </footer>
    </div>
  );
}

/**
 * Nový blok z ohraničení (nebo z výběru – rámeček kolem vybraných součástek). Ukáže, kde vodiče
 * protínají hranici, a nechá pojmenovat porty. Obsah rámečku pak nahradí blok se stejným tvarem.
 */
function DialogBlokuZOhraniceni({ zVyberu, onKonec }: { zVyberu: boolean; onKonec: () => void }) {
  const st = useStav();
  const obvod = st.obvod!;
  const defBloku = st.defBloku;
  const ramecek = useMemo(() => {
    if (st.ohraniceni) return normalizujRamecek(st.ohraniceni);
    // z výběru: rámeček kolem vybraných součástek s okrajem jeden dílek
    const vybrane = obvod.soucastky.filter((x) => st.vyber.includes(`s:${x.ref}`));
    const o = vybrane.map(obrys);
    for (const b of obvod.bloky.filter((x) => st.vyber.includes(`b:${x.ref}`))) {
      const d = defBloku(b);
      if (d && b.umisteni) {
        const sym = symbolBloku(d);
        o.push({ x1: b.umisteni.x - sym.sirka / 2 - 2, y1: b.umisteni.y - sym.vyska / 2 - 2, x2: b.umisteni.x + sym.sirka / 2 + 2, y2: b.umisteni.y + sym.vyska / 2 + 2 });
      }
    }
    if (!o.length) return undefined;
    return normalizujRamecek({ x1: Math.floor(Math.min(...o.map((x) => x.x1))) - 1, y1: Math.floor(Math.min(...o.map((x) => x.y1))) - 1, x2: Math.ceil(Math.max(...o.map((x) => x.x2))) + 1, y2: Math.ceil(Math.max(...o.map((x) => x.y2))) + 1 });
  }, [st.ohraniceni, obvod, st.vyber, defBloku]);
  const { pruchody, chyba } = useMemo(() => {
    if (!ramecek) return { pruchody: [], chyba: 'Vyber součástky nebo nakresli ohraničení.' };
    try {
      return { pruchody: pruchodyHranici(obvod, st.site, ramecek, (b) => defBloku(b)), chyba: undefined };
    } catch (e) {
      return { pruchody: [], chyba: (e as Error).message };
    }
  }, [ramecek, obvod, st.site, defBloku]);
  useEffect(() => {
    // ukázat rámeček na plátně i při vytváření z výběru
    if (zVyberu && ramecek && !st.ohraniceni) st.set({ ohraniceni: ramecek });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zVyberu, ramecek]);
  const STRANY = { vlevo: 'vlevo', vpravo: 'vpravo', nahore: 'nahoře', dole: 'dole' } as const;
  return (
    <Dialog
      titulek="Nový blok z ohraničení"
      ok="Vytvořit blok"
      pole={[
        { id: 'nazev', popis: 'Název bloku', vychozi: 'Dělič napětí' },
        { id: 'id', popis: 'Identifikátor (složka)', vychozi: '', napoveda: 'Prázdné = odvodí se z názvu (např. delic-napeti). Malá písmena, číslice a pomlčky.' },
        ...pruchody.map((p, i) => ({ id: `port${i}`, popis: `Port ${STRANY[p.strana]} (${p.uzel === '0' ? 'zem' : jmenaUzlu(obvod.soucastky, obvod.bloky)[p.uzel] ?? p.uzel})`, vychozi: p.navrh })),
      ]}
      onZrusit={onKonec}
      onOk={async (h) => {
        if (!ramecek) return onKonec();
        const nazev = h.nazev.trim() || 'Nový blok';
        const id = h.id.trim() || idZNazvu(nazev);
        try {
          const r = blokZOhraniceni(obvod, st.site, ramecek, id, nazev, (b) => defBloku(b), pruchody.map((_, i) => h[`port${i}`]));
          await api.novyBlok(id, nazev);
          await api.ulozKoncept(r.balik, 'vytvořen z ohraničení v obvodu');
          await st.obnovBloky();
          await st.obnovPrehled();
          st.zmen(() => r.obvod);
          st.set({ vyber: [`b:${r.ref}`], nastroj: { typ: 'vyber' } });
          st.hlaska(`Blok „${nazev}“ vytvořen jako ${r.ref}. Pohled Součástky ukáže jeho vnitřek na místě, dvojklik ho rozbalí.`, 'ok');
          onKonec();
        } catch (e) {
          st.hlaska((e as Error).message, 'chyba');
        }
      }}
    >
      <div className="vysvetleni" style={{ fontSize: 12 }} data-testid="vysvetleni-portu">
        <b>Port bloku</b> je vstup nebo výstup bloku: místo, kde vodič vstupuje do rámečku nebo z něj vystupuje. Na značce bloku z něj bude vývod přesně na tom místě hrany. Jména portů si můžeš upravit.
      </div>
      {chyba && <div className="box-err">{chyba}</div>}
      {!chyba && !pruchody.length && <div className="box-err">Rámeček neprotíná žádný vodič – blok by neměl vývody.</div>}
    </Dialog>
  );
}
