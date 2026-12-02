/**
 * Přední panely přístrojů jako v labu: osciloskop (4 kanály), multimetr s nejistotou údaje,
 * generátor (zátěž Hi-Z / 50 Ω) a laboratorní zdroj CV/CC. Čtou výsledky simulace otevřeného obvodu.
 */
import { useEffect, useMemo, useState } from 'react';
import { useStav } from '../stav';
import { najdiAnalyzu, napetiUzlu, proudSoucastky } from '../../jadro/vysledky';
import { PREDVOLBY_MULTIMETRU, udajMultimetru, acRms, obrazOsciloskopu, autoset, rada125, VYCHOZI_OSCILOSKOP, type NastaveniOsciloskopu, type FunkceMultimetru } from '../../jadro/pristroje';
import { formatujHodnotu, zkusParsovat } from '../../jadro/jednotky';
import { PoleHodnoty } from './Vlastnosti';
import { definice } from '../../jadro/soucastky';
import type { Uroven } from '../../jadro/model';

const BARVY_KANALU = ['var(--vpos)', 'var(--vneg)', 'var(--ok)', 'var(--current)'];
const fh = (x: number | undefined, j: string, c = 4) => (x === undefined || !Number.isFinite(x) ? '—' : formatujHodnotu(x, j, { cislic: c }));

function Panel({ titulek, podtitulek, children, sirka }: { titulek: string; podtitulek?: string; children: React.ReactNode; sirka?: number }) {
  return (
    <section className="karta" style={{ padding: 12, width: sirka, display: 'flex', flexDirection: 'column', gap: 8, boxShadow: 'inset 0 0 0 3px var(--panel)' }}>
      <div className="radek" style={{ justifyContent: 'space-between' }}>
        <b style={{ fontWeight: 600, letterSpacing: '.04em' }}>{titulek}</b>
        {podtitulek && <span className="mono dim" style={{ fontSize: 11 }}>{podtitulek}</span>}
      </div>
      {children}
    </section>
  );
}

function Osciloskop() {
  const obvod = useStav((s) => s.obvod)!;
  const v = useStav((s) => s.vysledek);
  const tran = v?.ok ? najdiAnalyzu(v, 'tran') : undefined;
  const sondy = obvod.soucastky.filter((s) => s.typ === 'sonda_osc');
  const uzly = Object.keys(v?.mapa?.uzly ?? {}).filter((u) => u !== '0');
  const [n, setN] = useState<NastaveniOsciloskopu>(() => structuredClone(VYCHOZI_OSCILOSKOP));
  const [zdroje, setZdroje] = useState<string[]>(['', '', '', '']);
  useEffect(() => {
    // kanály podle sond na schématu, jinak pojmenované uzly
    const z = ['', '', '', ''];
    for (const s of sondy) {
      const k = Number(s.hodnoty.kanal ?? '1') - 1;
      if (k >= 0 && k < 4 && s.piny[0]) z[k] = s.piny[0];
    }
    const pojmenovane = uzly.filter((u) => !u.startsWith('N_'));
    for (let i = 0; i < 4; i++) if (!z[i]) z[i] = pojmenovane.filter((u) => !z.includes(u))[0] ?? '';
    setZdroje(z);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  const t = tran?.vektory.time?.re ?? [];
  const prubehy = zdroje.map((u) => (tran && u && v?.mapa ? { t, v: napetiUzlu(tran, v.mapa, u)?.re ?? [] } : undefined));
  const obraz = useMemo(() => obrazOsciloskopu(prubehy, n, 600), [tran, zdroje, n]); // eslint-disable-line react-hooks/exhaustive-deps

  const nastav = (f: (x: NastaveniOsciloskopu) => void) => {
    const k = structuredClone(n);
    f(k);
    setN(k);
  };
  const W = 500;
  const H = 400;
  return (
    <Panel titulek="OSCILOSKOP" podtitulek={`4 kanály · ${n.realny ? `reálný (8 bit, ${formatujHodnotu(n.sirkaPasma, 'Hz', { cislic: 3 })})` : 'ideální'}`}>
      {!tran && <div className="box-warn">Osciloskop potřebuje přechodový děj. Přidej analýzu „Přechodový děj“ ve vlastnostech obvodu a spusť simulaci.</div>}
      <div className="radek" style={{ alignItems: 'flex-start', gap: 12 }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ background: '#0B0E0C', borderRadius: 4, flexShrink: 0 }} role="img" aria-label="Obrazovka osciloskopu" data-testid="osciloskop">
          {Array.from({ length: 11 }, (_, i) => (
            <path key={`x${i}`} d={`M${(i * W) / 10} 0V${H}`} stroke="#1D2A21" strokeWidth={i === 5 ? 1.5 : 1} />
          ))}
          {Array.from({ length: 9 }, (_, i) => (
            <path key={`y${i}`} d={`M0 ${(i * H) / 8}H${W}`} stroke="#1D2A21" strokeWidth={i === 4 ? 1.5 : 1} />
          ))}
          {obraz.stopy.map((s) => (
            <polyline key={s.kanal} data-stopa={s.kanal + 1} fill="none" stroke={['#F5D90A', '#22D3EE', '#FF5FD2', '#4ADE80'][s.kanal]} strokeWidth={1.6} points={s.body.map(([x, y]) => `${((x + 5) * W) / 10},${((4 - y) * H) / 8}`).join(' ')} />
          ))}
          <text x={6} y={14} fill="#9FB3A5" fontFamily="var(--font-mono)" fontSize={11}>
            {obraz.spusteno ? 'TRIG’D' : 'AUTO'} · {formatujHodnotu(n.casNaDilek, 's/d', { cislic: 3 })}
          </text>
          {n.kanaly.map((k, i) =>
            k.zapnuto ? (
              <text key={i} x={6 + i * 120} y={H - 6} fill={['#F5D90A', '#22D3EE', '#FF5FD2', '#4ADE80'][i]} fontFamily="var(--font-mono)" fontSize={11}>
                CH{i + 1} {formatujHodnotu(k.voltNaDilek, 'V/d', { cislic: 3 })} {k.vazba}
              </text>
            ) : null,
          )}
        </svg>
        <div className="sloupec" style={{ gap: 8, minWidth: 260 }}>
          <div className="radek">
            <span className="lbl" style={{ width: 70 }}>Čas/d</span>
            <select className="field" value={n.casNaDilek} onChange={(e) => nastav((x) => (x.casNaDilek = Number(e.target.value)))} aria-label="Čas na dílek">
              {rada125(1e-9, 1).map((c) => (
                <option key={c} value={c}>
                  {formatujHodnotu(c, 's', { cislic: 3 })}
                </option>
              ))}
            </select>
            <button
              className="btn"
              data-testid="autoset"
              onClick={() => {
                const p = prubehy[n.trigger.zdroj] ?? prubehy.find(Boolean);
                if (!p || !p.v.length) return;
                const a = autoset(p.t, p.v);
                nastav((x) => {
                  x.casNaDilek = a.casNaDilek;
                  x.trigger.uroven = a.uroven;
                  x.kanaly.forEach((k, i) => {
                    const q = prubehy[i];
                    if (q?.v.length) k.voltNaDilek = autoset(q.t, q.v).voltNaDilek;
                  });
                });
              }}
            >
              Autoset
            </button>
          </div>
          <div className="radek">
            <span className="lbl" style={{ width: 70 }}>Trigger</span>
            <select className="field" value={n.trigger.zdroj} onChange={(e) => nastav((x) => (x.trigger.zdroj = Number(e.target.value)))} aria-label="Zdroj triggeru">
              {[0, 1, 2, 3].map((i) => (
                <option key={i} value={i}>
                  CH{i + 1}
                </option>
              ))}
            </select>
            <PoleHodnoty hodnota={String(n.trigger.uroven)} popis="Úroveň triggeru" sirka={70} onZmena={(h) => nastav((x) => (x.trigger.uroven = zkusParsovat(h) ?? 0))} />
            <select className="field" value={n.trigger.hrana} onChange={(e) => nastav((x) => (x.trigger.hrana = e.target.value as 'vzestupna'))} aria-label="Hrana">
              <option value="vzestupna">↗</option>
              <option value="sestupna">↘</option>
            </select>
          </div>
          <label className="radek" style={{ fontSize: 12 }}>
            <input type="checkbox" checked={n.realny} onChange={(e) => nastav((x) => (x.realny = e.target.checked))} style={{ accentColor: 'var(--accent)' }} />
            reálný přístroj (šířka pásma, 8bitový převodník)
          </label>
          {n.kanaly.map((k, i) => (
            <div key={i} className="karta" style={{ padding: 6, borderLeft: `3px solid ${BARVY_KANALU[i]}` }}>
              <div className="radek" style={{ gap: 6 }}>
                <label className="radek" style={{ gap: 4 }}>
                  <input type="checkbox" checked={k.zapnuto} onChange={(e) => nastav((x) => (x.kanaly[i].zapnuto = e.target.checked))} />
                  <b className="mono">CH{i + 1}</b>
                </label>
                <select className="field" style={{ width: 90 }} value={zdroje[i]} onChange={(e) => setZdroje(zdroje.map((z, j) => (j === i ? e.target.value : z)))} aria-label={`Uzel kanálu ${i + 1}`}>
                  <option value="">—</option>
                  {uzly.map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
                <select className="field" value={k.voltNaDilek} onChange={(e) => nastav((x) => (x.kanaly[i].voltNaDilek = Number(e.target.value)))} aria-label={`V/d kanálu ${i + 1}`}>
                  {rada125(1e-3, 50).map((c) => (
                    <option key={c} value={c}>
                      {formatujHodnotu(c, 'V', { cislic: 3 })}
                    </option>
                  ))}
                </select>
                <select className="field" value={k.vazba} onChange={(e) => nastav((x) => (x.kanaly[i].vazba = e.target.value as 'DC'))} aria-label="Vazba">
                  <option>DC</option>
                  <option>AC</option>
                  <option>GND</option>
                </select>
              </div>
              {obraz.stopy.find((s) => s.kanal === i) && (
                <div className="mono muted" style={{ fontSize: 11, marginTop: 3 }}>
                  {(() => {
                    const m = obraz.stopy.find((s) => s.kanal === i)!.mereni;
                    return `Upp ${fh(m.vpp, 'V', 3)} · Uef ${fh(m.vrms, 'V', 3)} · f ${fh(m.f, 'Hz', 3)}`;
                  })()}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function Multimetr() {
  const obvod = useStav((s) => s.obvod)!;
  const v = useStav((s) => s.vysledek);
  const [predvolba, setPredvolba] = useState(PREDVOLBY_MULTIMETRU[0].id);
  const [ac, setAc] = useState(false);
  const p = PREDVOLBY_MULTIMETRU.find((x) => x.id === predvolba)!;
  const merici = obvod.soucastky.filter((s) => s.typ === 'voltmetr' || s.typ === 'ampermetr');
  const op = v?.ok ? najdiAnalyzu(v, 'op') : undefined;
  const tran = v?.ok ? najdiAnalyzu(v, 'tran') : undefined;
  return (
    <Panel titulek="MULTIMETR" podtitulek={p.poznamka ?? `R_vst ${formatujHodnotu(p.rvst, 'Ω', { cislic: 3 })}`}>
      <div className="radek">
        <select className="field" value={predvolba} onChange={(e) => setPredvolba(e.target.value)} aria-label="Přístroj">
          {PREDVOLBY_MULTIMETRU.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nazev}
            </option>
          ))}
        </select>
        <div className="seg">
          <button className={!ac ? 'on' : ''} onClick={() => setAc(false)}>
            DC
          </button>
          <button className={ac ? 'on' : ''} onClick={() => setAc(true)} disabled={!tran}>
            AC (ef.)
          </button>
        </div>
      </div>
      {merici.length === 0 && <div className="dim">Na schématu není voltmetr ani ampérmetr. Vlož ho z pásu nástrojů (Přístroje).</div>}
      {merici.map((s) => {
        const volt = s.typ === 'voltmetr';
        const funkce = ((volt ? 'V' : 'A') === 'V' ? (ac ? 'ACV' : 'DCV') : ac ? 'ACA' : 'DCA') as FunkceMultimetru;
        let x: number | undefined;
        if (v?.mapa) {
          const a = ac ? tran : op;
          if (a) {
            const prubeh = volt
              ? (() => {
                  const ua = napetiUzlu(a, v.mapa!, s.piny[0])?.re;
                  const ub = napetiUzlu(a, v.mapa!, s.piny[1])?.re;
                  return ua && ub ? ua.map((q, i) => q - ub[i]) : undefined;
                })()
              : proudSoucastky(a, v.mapa, s.ref)?.re;
            if (prubeh?.length) x = ac ? acRms(tran!.vektory.time.re, prubeh, tran!.vektory.time.re.at(-1)! * 0.2) : prubeh[0];
          }
        }
        let udaj;
        try {
          udaj = x !== undefined ? udajMultimetru(x, funkce, p) : undefined;
        } catch {
          udaj = undefined;
        }
        return (
          <div key={s.ref} className="karta" style={{ padding: 10, background: 'var(--panel)' }}>
            <div className="radek" style={{ justifyContent: 'space-between' }}>
              <span className="mono muted">
                {s.ref} · {funkce}
              </span>
              <span className="mono dim">{udaj ? `rozsah ${formatujHodnotu(udaj.rozsah.rozsah, volt ? 'V' : 'A', { cislic: 3 })}` : ''}</span>
            </div>
            <div className="mono" style={{ fontSize: 32, fontWeight: 600, background: '#C9D3B8', color: '#111', padding: '4px 10px', borderRadius: 3, textAlign: 'right', letterSpacing: '.05em' }} data-testid={`multimetr-${s.ref}`}>
              {udaj?.displej ?? '----'} <span style={{ fontSize: 16 }}>{udaj ? (volt ? 'V' : 'A') : ''}</span>
            </div>
            {udaj && (
              <div className="mono" style={{ fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>
                Δ = {udaj.rozsah.procenta} % · |X| + {udaj.rozsah.digity} D = {formatujHodnotu(udaj.maxChyba, volt ? 'V' : 'A', { cislic: 3 })}
                <br />u = Δ / √3 = {formatujHodnotu(udaj.nejistota, volt ? 'V' : 'A', { cislic: 2 })} ({udaj.relativni.toPrecision(2).replace('.', ',')} %)
                <br />
                <b>{udaj.zapis}</b>
              </div>
            )}
          </div>
        );
      })}
    </Panel>
  );
}

function ParametryPristroje({ refId, ids }: { refId: string; ids: string[] }) {
  const obvod = useStav((s) => s.obvod)!;
  const zmen = useStav((s) => s.zmen);
  const s = obvod.soucastky.find((x) => x.ref === refId)!;
  const d = definice(s.typ);
  return (
    <div className="mrizka2">
      {d.parametry
        .filter((p) => ids.includes(p.id))
        .map((p) => (
          <div key={p.id} style={{ display: 'contents' }}>
            <span className="lbl">{p.nazev}</span>
            <div className="radek">
              <PoleHodnoty hodnota={s.hodnoty[p.id] ?? p.vychozi} popis={p.nazev} volby={p.volby} text={p.text} sirka={110} onZmena={(h) => zmen((o) => ((o.soucastky.find((x) => x.ref === refId)!.hodnoty[p.id] = h), o))} />
              <span className="mono dim">{p.jednotka}</span>
            </div>
          </div>
        ))}
    </div>
  );
}

function Generatory() {
  const obvod = useStav((s) => s.obvod)!;
  const gen = obvod.soucastky.filter((s) => s.typ === 'generator');
  if (!gen.length) return null;
  return (
    <>
      {gen.map((g) => (
        <Panel key={g.ref} titulek="GENERÁTOR" podtitulek={`${g.ref} · R_out 50 Ω · zátěž ${g.hodnoty.zatez === '50' ? '50 Ω' : 'Hi-Z'}`} sirka={330}>
          <div className="mono" style={{ fontSize: 22, background: '#0B0E0C', color: '#4ADE80', padding: '6px 10px', borderRadius: 3 }}>
            {formatujHodnotu(zkusParsovat(g.hodnoty.frekvence ?? '1k') ?? 0, 'Hz', { cislic: 5 })}
            <div style={{ fontSize: 13, color: '#9FB3A5' }}>
              {g.hodnoty.tvar ?? 'sinus'} · {g.hodnoty.amplituda ?? '1'} V špička · offset {g.hodnoty.offset ?? '0'} V
            </div>
          </div>
          <ParametryPristroje refId={g.ref} ids={['tvar', 'frekvence', 'amplituda', 'offset', 'strida', 'zatez']} />
          <div className="dim" style={{ fontSize: 11.5 }}>
            Údaj na displeji platí pro nastavenou zátěž. Při „50 Ω“ generátor uvnitř nastaví dvojnásobné EMN, na 50 Ω zátěži je pak nastavená amplituda.
          </div>
        </Panel>
      ))}
    </>
  );
}

function Zdroje() {
  const obvod = useStav((s) => s.obvod)!;
  const v = useStav((s) => s.vysledek);
  const zdroje = obvod.soucastky.filter((s) => s.typ === 'zdroj_lab');
  if (!zdroje.length) return null;
  const op = v?.ok ? najdiAnalyzu(v, 'op') : undefined;
  return (
    <>
      {zdroje.map((z) => {
        const u = op && v?.mapa ? (napetiUzlu(op, v.mapa, z.piny[0])?.re[0] ?? NaN) - (napetiUzlu(op, v.mapa, z.piny[1])?.re[0] ?? NaN) : undefined;
        const i = op && v?.mapa ? proudSoucastky(op, v.mapa, z.ref)?.re[0] : undefined;
        const lim = zkusParsovat(z.hodnoty.omezeni ?? '100m') ?? Infinity;
        const cc = i !== undefined && Math.abs(i) >= lim * 0.98;
        return (
          <Panel key={z.ref} titulek="LABORATORNÍ ZDROJ" podtitulek={z.ref} sirka={330}>
            <div className="radek" style={{ gap: 8 }}>
              <div className="mono" style={{ flex: 1, fontSize: 22, background: '#0B0E0C', color: '#F5D90A', padding: '6px 10px', borderRadius: 3 }}>
                {fh(u, 'V', 4)}
                <div style={{ fontSize: 16, color: '#22D3EE' }}>{fh(i === undefined ? undefined : Math.abs(i), 'A', 4)}</div>
              </div>
              <div className="sloupec" style={{ gap: 4 }}>
                <span className={`stitek ${!cc ? 'ok' : ''}`}>CV</span>
                <span className={`stitek ${cc ? 'err' : ''}`}>CC</span>
              </div>
            </div>
            <ParametryPristroje refId={z.ref} ids={['napeti', 'omezeni', 'vystup']} />
          </Panel>
        );
      })}
    </>
  );
}

export function Pristroje() {
  const obvod = useStav((s) => s.obvod);
  const uroven = useStav((s) => s.uroven);
  const set = useStav((s) => s.set);
  const simuluj = useStav((s) => s.simuluj);
  const pocitam = useStav((s) => s.pocitam);
  const navigace = useStav((s) => s.navigace);
  useEffect(() => {
    // Esc = zpět do schématu (když není rozepsané pole)
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest('input,textarea,select')) navigace({ typ: obvod ? 'editor' : 'domov' });
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [navigace, obvod]);
  if (!obvod) return <div style={{ padding: 20 }}>Nejdřív otevři obvod.</div>;
  return (
    <div className="scroll" style={{ flex: 1 }}>
      <div style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="radek" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div className="radek">
            <button className="btn pri" onClick={() => navigace({ typ: 'editor' })} data-testid="zpet-do-schematu" title="Zpět do schématu (Esc)">
              ← Zpět do schématu
            </button>
          <div>
            <div className="lbl">Přístroje · {obvod.nazev}</div>
            <div className="muted" style={{ fontSize: 12 }}>
              Přístroje čtou poslední simulaci. Všechny analýzy obvodu se spustí tlačítkem vpravo. Esc = zpět.
            </div>
          </div>
          </div>
          <div className="radek">
            <div className="seg">
              {(['idealni', 'realna'] as Uroven[]).map((u) => (
                <button key={u} className={uroven === u ? 'on' : ''} onClick={() => set({ uroven: u })}>
                  {u === 'idealni' ? 'Ideální' : 'Reálné'}
                </button>
              ))}
            </div>
            <button className="btn pri" onClick={() => simuluj({ analyzy: obvod.analyzy.length ? obvod.analyzy : undefined })} data-testid="merit">
              {pocitam ? 'Počítám…' : 'Měřit (spustit simulaci)'}
            </button>
          </div>
        </div>
        <div className="radek" style={{ alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
          <Osciloskop />
          <div className="sloupec" style={{ gap: 14, width: 360 }}>
            <Multimetr />
          </div>
          <Generatory />
          <Zdroje />
        </div>
      </div>
    </div>
  );
}
