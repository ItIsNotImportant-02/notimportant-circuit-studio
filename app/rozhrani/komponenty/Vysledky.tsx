/**
 * Panel výsledků: pracovní bod, grafy (DC, AC – Bode, přechodový děj, rozmítání), průběhy
 * s přehráváním, netlist a zprávy (česká hlášení s návrhem řešení).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStav } from '../stav';
import { Graf, type Rada } from './Graf';
import { najdiAnalyzu, napetiUzlu, modulDb, fazeStupne, napetiPracovnihoBodu, proudyPracovnihoBodu, zmerPrubeh, logickyStav } from '../../jadro/vysledky';
import { formatujHodnotu } from '../../jadro/jednotky';
import { definice } from '../../jadro/soucastky';
import type { VysledekObvodu } from '../../jadro/simulace';
import type { NastaveniOsGrafu, Obvod, VysledekAnalyzy } from '../../jadro/model';
import type { MapaVysledku } from '../../jadro/netlist';
import { velicinyDC, vychoziOsyDC, type VelicinaGrafu } from '../velicinyGrafu';
import { api } from '../api';

const fh = (x: number | undefined, j: string, c = 4) => (x === undefined || !Number.isFinite(x) ? '—' : formatujHodnotu(x, j, { cislic: c }));

/** Uzly k zobrazení: pojmenované (návěští, porty) a vybrané sondou; automatické až nakonec. */
export function uzlyObvodu(v: VysledekObvodu | undefined): string[] {
  if (!v?.mapa) return [];
  const u = Object.keys(v.mapa.uzly).filter((x) => x !== '0');
  return [...u.filter((x) => !x.startsWith('N_')), ...u.filter((x) => x.startsWith('N_'))];
}

function TabulkaOp({ v, obvod }: { v: VysledekObvodu; obvod: Obvod }) {
  const op = najdiAnalyzu(v, 'op');
  if (!op || !v.mapa) return <div className="dim">Pracovní bod není k dispozici.</div>;
  const nap = napetiPracovnihoBodu(op, v.mapa);
  const pr = proudyPracovnihoBodu(op, v.mapa);
  const U = (u: string | undefined) => (u === undefined || u === '' ? undefined : u === '0' ? 0 : nap[u]);
  const radky: Array<{ ref: string; typ: string; u?: number; i?: number; p?: number }> = obvod.soucastky
    .filter((s) => s.typ !== 'zem' && s.typ !== 'port')
    .map((s) => {
      const u = s.piny.length >= 2 ? (U(s.piny[0]) ?? NaN) - (U(s.piny[1]) ?? NaN) : undefined;
      const i = pr[s.ref];
      return { ref: s.ref, typ: s.typ, u, i, p: u !== undefined && i !== undefined ? u * i : undefined };
    });
  // součástky uvnitř bloků (D1›R1): napětí z vnitřních uzlů, proud z vektoru
  const defBloku = useStav.getState().defBloku;
  for (const b of obvod.bloky) {
    const mb = v.mapa.bloky[b.ref];
    const def = defBloku(b);
    if (!mb || !def) continue;
    const Ub = (uzel: string) => {
      const vec = mb.uzly[uzel];
      if (vec === undefined) return undefined;
      return vec === '0' ? 0 : op.vektory[vec.toLowerCase()]?.re[0];
    };
    for (const s of def.vnitrek.soucastky.filter((x) => x.typ !== 'port' && x.typ !== 'zem')) {
      const u = s.piny.length >= 2 ? (Ub(s.piny[0]) ?? NaN) - (Ub(s.piny[1]) ?? NaN) : undefined;
      let jm = mb.proudy[s.ref];
      let i: number | undefined;
      if (jm) {
        const otoc = jm.startsWith('-');
        if (otoc) jm = jm.slice(1);
        const vec = op.vektory[jm.toLowerCase()] ?? op.vektory[jm.toLowerCase().replace(/^i\((.*)\)$/, '$1#branch')];
        if (vec?.re.length) i = otoc ? -vec.re[0] : vec.re[0];
      }
      radky.push({ ref: `${b.ref}›${s.ref}`, typ: s.typ, u, i, p: u !== undefined && i !== undefined ? u * i : undefined });
    }
  }
  return (
    <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <table style={{ fontSize: 12 }} data-testid="tabulka-op">
        <thead>
          <tr>
            <th>Prvek</th>
            <th className="num">U</th>
            <th className="num">I</th>
            <th className="num">P</th>
          </tr>
        </thead>
        <tbody>
          {radky.map((r) => (
            <tr key={r.ref}>
              <td className="mono">
                {r.ref} <span className="dim">{definiceNazev(r.typ)}</span>
              </td>
              <td className="num">{fh(r.u, 'V')}</td>
              <td className="num">{fh(r.i, 'A')}</td>
              <td className="num">{fh(r.p, 'W', 3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table style={{ fontSize: 12 }}>
        <thead>
          <tr>
            <th>Uzel</th>
            <th className="num">Napětí</th>
          </tr>
        </thead>
        <tbody>
          {uzlyObvodu(v).map((u) => (
            <tr key={u}>
              <td className="mono">{u}</td>
              <td className="num">{fh(nap[u], 'V', 5)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Upozorneni v={v} />
    </div>
  );
}

function definiceNazev(typ: string) {
  try {
    return definice(typ).nazev;
  } catch {
    return typ;
  }
}

function Upozorneni({ v }: { v: VysledekObvodu }) {
  const u = v.hlaseni.filter((h) => h.uroven !== 'info');
  if (!u.length) return null;
  return (
    <div className="sloupec" style={{ flex: 1, minWidth: 280 }}>
      {u.slice(0, 4).map((h, i) => (
        <div key={i} className={h.uroven === 'chyba' ? 'box-err' : 'box-warn'}>
          <span className="mono" style={{ color: h.uroven === 'chyba' ? 'var(--err)' : 'var(--warn)', fontWeight: 600 }}>
            !
          </span>
          <div>
            <b style={{ fontWeight: 600 }}>{h.zprava}</b>
            {h.reseni && <div className="muted">{h.reseni}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

function VyberUzlu({ uzly, vybrane, onZmena }: { uzly: string[]; vybrane: string[]; onZmena: (u: string[]) => void }) {
  return (
    <div className="sloupec" style={{ width: 170, flexShrink: 0, gap: 2, fontSize: 12 }}>
      <span className="lbl">Signály</span>
      {uzly.map((u) => (
        <label key={u} className="radek" style={{ gap: 6 }}>
          <input type="checkbox" checked={vybrane.includes(u)} onChange={(e) => onZmena(e.target.checked ? [...vybrane, u] : vybrane.filter((x) => x !== u))} style={{ accentColor: 'var(--accent)' }} />
          <span className="mono">{u}</span>
        </label>
      ))}
    </div>
  );
}

function Grafy({ v }: { v: VysledekObvodu }) {
  const rozmitani = useStav((s) => s.rozmitani);
  const uzly = uzlyObvodu(v);
  const [vybrane, setVybrane] = useState<string[]>([]);
  useEffect(() => {
    setVybrane((p) => (p.length && p.every((x) => uzly.includes(x)) ? p : uzly.filter((u) => !u.startsWith('N_')).slice(0, 3).concat(uzly.filter((u) => !u.startsWith('N_')).length ? [] : uzly.slice(0, 2))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uzly.join(',')]);
  const tran = najdiAnalyzu(v, 'tran');
  const ac = najdiAnalyzu(v, 'ac');
  const dc = najdiAnalyzu(v, 'dc');
  const noise = najdiAnalyzu(v, 'noise');
  const mapa = v.mapa!;

  const acData = useMemo(() => {
    if (!ac) return undefined;
    const f = ac.vektory.frequency?.re ?? [];
    const mag: Rada[] = vybrane.map((u) => ({ nazev: `|${u}|`, y: napetiUzlu(ac, mapa, u) ? modulDb(napetiUzlu(ac, mapa, u)!) : [], jednotka: 'dB' }));
    const faz: Rada[] = vybrane.map((u) => ({ nazev: `φ ${u}`, y: napetiUzlu(ac, mapa, u) ? fazeStupne(napetiUzlu(ac, mapa, u)!) : [], jednotka: '°' }));
    return { f, mag, faz };
  }, [ac, mapa, vybrane]);

  const sweep = useMemo(() => {
    if (!rozmitani) return undefined;
    const u = vybrane[vybrane.length - 1] ?? uzly[0];
    const prvni = rozmitani.vysledky.find((r) => r.vysledek.ok)?.vysledek;
    if (!prvni || !u) return undefined;
    const typ = najdiAnalyzu(prvni, 'ac') ? 'ac' : najdiAnalyzu(prvni, 'tran') ? 'tran' : najdiAnalyzu(prvni, 'dc') ? 'dc' : undefined;
    if (!typ) return { typ: 'op' as const, u, radky: rozmitani.vysledky.map((r) => ({ h: r.hodnota, v: r.vysledek.mapa ? napetiUzlu(najdiAnalyzu(r.vysledek, 'op')!, r.vysledek.mapa, u)?.re[0] : undefined })) };
    const a0 = najdiAnalyzu(prvni, typ)!;
    const x = a0.vektory[a0.osa!]?.re ?? [];
    const rady: Rada[] = rozmitani.vysledky.map((r) => {
      const a = najdiAnalyzu(r.vysledek, typ);
      const vec = a && r.vysledek.mapa ? napetiUzlu(a, r.vysledek.mapa, u) : undefined;
      const y = vec ? (typ === 'ac' ? modulDb(vec) : vec.re) : [];
      // různé délky (adaptivní krok) → převzorkovat na osu prvního běhu
      const xa = a?.vektory[a.osa!]?.re ?? [];
      const yy = xa.length === x.length ? y : x.map((xi) => interpolujBezpecne(xa, y, xi));
      return { nazev: `${rozmitani.r.ref}.${rozmitani.r.parametr} = ${r.hodnota}`, y: yy, jednotka: typ === 'ac' ? 'dB' : 'V' };
    });
    return { typ, u, x, rady };
  }, [rozmitani, vybrane, uzly]);

  return (
    <div style={{ display: 'flex', gap: 12, minHeight: 0 }}>
      <VyberUzlu uzly={uzly} vybrane={vybrane} onZmena={setVybrane} />
      <div className="sloupec" style={{ flex: 1, minWidth: 0, gap: 12 }}>
        {sweep && sweep.typ !== 'op' && (
          <div>
            <div className="lbl">
              Rozmítání {rozmitani!.r.ref}.{rozmitani!.r.parametr} · uzel {sweep.u}
            </div>
            <Graf x={sweep.x!} rady={sweep.rady!} osaX={sweep.typ === 'ac' ? 'f' : sweep.typ === 'tran' ? 't' : 'x'} jednotkaX={sweep.typ === 'ac' ? 'Hz' : sweep.typ === 'tran' ? 's' : ''} logX={sweep.typ === 'ac'} vyska={200} />
          </div>
        )}
        {sweep && sweep.typ === 'op' && (
          <table style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th>{rozmitani!.r.ref}.{rozmitani!.r.parametr}</th>
                <th className="num">U({sweep.u})</th>
              </tr>
            </thead>
            <tbody>
              {sweep.radky!.map((r) => (
                <tr key={r.h}>
                  <td className="mono">{r.h}</td>
                  <td className="num">{fh(r.v, 'V')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {acData && vybrane.length > 0 && (
          <div data-testid="graf-ac">
            <div className="lbl">Frekvenční charakteristika – modul</div>
            <Graf x={acData.f} rady={acData.mag} osaX="f" jednotkaX="Hz" logX vyska={170} />
            <div className="lbl">Fáze</div>
            <Graf x={acData.f} rady={acData.faz} osaX="f" jednotkaX="Hz" logX vyska={140} />
          </div>
        )}
        {tran && vybrane.length > 0 && (
          <div data-testid="graf-tran">
            <div className="lbl">Přechodový děj</div>
            <Graf x={tran.vektory.time?.re ?? []} rady={vybrane.map((u) => ({ nazev: u, y: napetiUzlu(tran, mapa, u)?.re ?? [], jednotka: 'V' }))} osaX="t" jednotkaX="s" vyska={200} />
            <MereniPrubehu t={tran.vektory.time?.re ?? []} uzly={vybrane} v={(u) => napetiUzlu(tran, mapa, u)?.re} />
          </div>
        )}
        {dc && <GrafDC dc={dc} mapa={mapa} uzly={vybrane} />}
        {noise && (
          <div>
            <div className="lbl">Šum – spektrální hustota na výstupu</div>
            <Graf x={noise.vektory.frequency?.re ?? []} rady={Object.keys(noise.vektory).filter((k) => /onoise_spectrum|inoise_spectrum/.test(k)).map((k) => ({ nazev: k, y: noise.vektory[k].re, jednotka: 'V/√Hz' }))} osaX="f" jednotkaX="Hz" logX vyska={180} />
          </div>
        )}
        {!acData && !tran && !dc && !noise && !sweep && <div className="dim">Grafy jsou pro analýzy DC, AC a přechodový děj. Vyber analýzu v pásu nástrojů a spusť simulaci (F5).</div>}
      </div>
    </div>
  );
}

/** Graf DC rozmítání s volbou veličin na osách (chyba 67): šipky U a I, uzly, proudy součástek. */
function GrafDC({ dc, mapa, uzly }: { dc: VysledekAnalyzy; mapa: MapaVysledku; uzly: string[] }) {
  const obvod = useStav((s) => s.obvod);
  const site = useStav((s) => s.site);
  const defBloku = useStav((s) => s.defBloku);
  const veliciny = useMemo(() => (obvod ? velicinyDC(dc, mapa, obvod, site, defBloku) : []), [dc, mapa, obvod?.soucastky, obvod?.bloky, obvod?.kresba, site, defBloku]); // eslint-disable-line react-hooks/exhaustive-deps
  const ulozene = obvod?.grafy?.dc;
  const platne = (id: string) => veliciny.some((v) => v.id === id);
  const vychozi = vychoziOsyDC(veliciny, uzly);
  const osy = ulozene && platne(ulozene.x) && ulozene.y.some(platne) ? { ...ulozene, y: ulozene.y.filter(platne) } : { ...vychozi, logY: false };
  const nastav = (z: Partial<NastaveniOsGrafu>) => {
    const o = useStav.getState().obvod;
    if (!o) return;
    useStav.setState({ obvod: { ...o, grafy: { ...o.grafy, dc: { ...osy, ...z } } }, neulozeno: true });
  };
  const vx = veliciny.find((v) => v.id === osy.x) ?? veliciny[0];
  const vy = osy.y.map((id) => veliciny.find((v) => v.id === id)!).filter(Boolean);
  const data = useMemo(() => {
    if (!vx) return undefined;
    // osa X musí růst: body seřadit podle X (U_AK, proud…)
    const poradi = vx.y.map((_, i) => i).filter((i) => vx.y[i] != null && Number.isFinite(vx.y[i]!));
    poradi.sort((a, b) => (vx.y[a] as number) - (vx.y[b] as number));
    const jednotkaY = vy[0]?.jednotka;
    return {
      x: poradi.map((i) => vx.y[i] as number),
      rady: vy.map((v) => ({ nazev: v.nazev, y: poradi.map((i) => v.y[i]), jednotka: v.jednotka, osa: v.jednotka === jednotkaY ? ('y' as const) : ('y2' as const) })),
    };
  }, [vx, vy.map((v) => v.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!vx) return null;
  const skupiny = [...new Set(veliciny.map((v) => v.skupina))];
  const popisOsy = (v: VelicinaGrafu) => `${v.nazev} [${v.jednotka}]`;
  const y1 = vy.filter((v) => v.jednotka === vy[0]?.jednotka);
  const y2 = vy.filter((v) => v.jednotka !== vy[0]?.jednotka);
  return (
    <div data-testid="graf-dc">
      <div className="radek" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
        <span className="lbl">DC rozmítání</span>
        <label className="radek" style={{ gap: 4, fontSize: 12 }}>
          Osa X
          <select className="field" value={vx.id} onChange={(e) => nastav({ x: e.target.value })} aria-label="Osa X" data-testid="osa-x">
            {skupiny.map((g) => (
              <optgroup key={g} label={g}>
                {veliciny.filter((v) => v.skupina === g).map((v) => (
                  <option key={v.id} value={v.id}>{popisOsy(v)}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <details className="vyber-osy" data-testid="osa-y" style={{ position: 'relative' }}>
          <summary style={{ fontSize: 12, cursor: 'pointer' }}>Osa Y: {vy.map((v) => v.nazev).join(', ') || '—'}</summary>
          <div className="sloupec" style={{ gap: 2, fontSize: 12, padding: 6, maxHeight: 220, overflow: 'auto', background: 'var(--panel)', border: '1px solid var(--line)', position: 'absolute', top: '100%', left: 0, zIndex: 20, minWidth: 200, boxShadow: '0 4px 12px rgba(0,0,0,.15)' }}>
            {skupiny.filter((g) => g !== 'Rozmítání').map((g) => (
              <div key={g} className="sloupec" style={{ gap: 2 }}>
                <span className="lbl">{g}</span>
                {veliciny.filter((v) => v.skupina === g).map((v) => (
                  <label key={v.id} className="radek" style={{ gap: 6 }}>
                    <input type="checkbox" checked={osy.y.includes(v.id)} onChange={(e) => nastav({ y: e.target.checked ? [...osy.y, v.id] : osy.y.filter((x) => x !== v.id) })} style={{ accentColor: 'var(--accent)' }} />
                    <span className="mono">{popisOsy(v)}</span>
                  </label>
                ))}
              </div>
            ))}
          </div>
        </details>
        <label className="radek" style={{ gap: 4, fontSize: 12 }}>
          <input type="checkbox" checked={!!osy.logY} onChange={(e) => nastav({ logY: e.target.checked })} data-testid="log-y" />
          log Y
        </label>
      </div>
      {data && vy.length > 0 ? (
        <Graf
          x={data.x}
          rady={data.rady}
          osaX={popisOsy(vx)}
          jednotkaX={vx.jednotka}
          osaY={y1.length ? `${y1.map((v) => v.nazev).join(', ')} [${y1[0].jednotka}]` : undefined}
          osaY2={y2.length ? `${y2.map((v) => v.nazev).join(', ')} [${y2[0].jednotka}]` : undefined}
          logY={!!osy.logY}
          vyska={220}
        />
      ) : (
        <div className="dim">Vyber veličinu pro osu Y.</div>
      )}
    </div>
  );
}

function interpolujBezpecne(x: number[], y: number[], xi: number): number | null {
  if (!x.length) return null;
  if (xi <= x[0]) return y[0];
  if (xi >= x[x.length - 1]) return y[y.length - 1];
  let lo = 0;
  let hi = x.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (x[m] <= xi) lo = m;
    else hi = m;
  }
  const t = (xi - x[lo]) / (x[hi] - x[lo] || 1);
  return y[lo] + t * (y[hi] - y[lo]);
}

function MereniPrubehu({ t, uzly, v }: { t: number[]; uzly: string[]; v: (u: string) => number[] | undefined }) {
  return (
    <table style={{ fontSize: 11.5, marginTop: 6 }}>
      <thead>
        <tr>
          <th>Signál</th>
          <th className="num">U_pp</th>
          <th className="num">U_ef</th>
          <th className="num">U_stř</th>
          <th className="num">f</th>
          <th className="num">t_r</th>
          <th className="num">t_f</th>
        </tr>
      </thead>
      <tbody>
        {uzly.map((u) => {
          const y = v(u);
          if (!y) return null;
          const m = zmerPrubeh(t, y, t[t.length - 1] * 0.2);
          return (
            <tr key={u}>
              <td className="mono">{u}</td>
              <td className="num">{fh(m.vpp, 'V')}</td>
              <td className="num">{fh(m.vrms, 'V')}</td>
              <td className="num">{fh(m.vstr, 'V')}</td>
              <td className="num">{fh(m.f, 'Hz')}</td>
              <td className="num">{fh(m.tr, 's', 3)}</td>
              <td className="num">{fh(m.tf, 's', 3)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Průběhy přechodového děje jako pásy pod sebou se společným kurzorem; logické uzly jako H/L. */
function Prubehy({ v, obvod }: { v: VysledekObvodu; obvod: Obvod }) {
  const tran = najdiAnalyzu(v, 'tran');
  const cas = useStav((s) => s.cas);
  const set = useStav((s) => s.set);
  const [hraje, setHraje] = useState(false);
  const raf = useRef<number>(0);
  const uzly = uzlyObvodu(v).slice(0, 8);
  const t = tran?.vektory.time?.re ?? [];
  const konec = t[t.length - 1] ?? 0;
  const logicke = useMemo(() => {
    const s = new Set<string>();
    for (const x of obvod.soucastky) {
      try {
        const d = definice(x.typ);
        if (d.logicka) x.piny.forEach((p, i) => d.piny[i]?.logika && p && s.add(p));
      } catch {
        /* neznámý typ */
      }
    }
    return s;
  }, [obvod]);

  useEffect(() => {
    if (!hraje) return;
    let posl = performance.now();
    const krok = (ted: number) => {
      const dt = (ted - posl) / 1000;
      posl = ted;
      const c = useStav.getState().cas ?? 0;
      // celé okno za 8 s
      const dalsi = c + (dt * konec) / 8;
      set({ cas: dalsi > konec ? 0 : dalsi });
      raf.current = requestAnimationFrame(krok);
    };
    raf.current = requestAnimationFrame(krok);
    return () => cancelAnimationFrame(raf.current);
  }, [hraje, konec, set]);

  if (!tran || !v.mapa) return <div className="dim">Průběhy jsou pro přechodový děj. Přidej analýzu „Přechodový děj“ a spusť simulaci.</div>;
  const mapa = v.mapa;
  return (
    <div className="sloupec" style={{ gap: 8 }}>
      <div className="radek">
        <button className="btn" onClick={() => setHraje(!hraje)} data-testid="prehrat">
          {hraje ? '❚❚ Pauza' : '▶ Přehrát'}
        </button>
        <input type="range" min={0} max={konec} step={konec / 1000} value={cas ?? 0} onChange={(e) => set({ cas: Number(e.target.value) })} style={{ flex: 1, accentColor: 'var(--accent)' }} aria-label="Čas" />
        <span className="mono" style={{ width: 90, textAlign: 'right' }}>
          {fh(cas ?? 0, 's', 4)}
        </span>
        <button className="btn mal" onClick={() => set({ cas: undefined })} title="Zpět na pracovní bod">
          .op
        </button>
      </div>
      {uzly.map((u) => {
        const y = napetiUzlu(tran, mapa, u)?.re ?? [];
        const log = logicke.has(u);
        return (
          <div key={u} style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', borderTop: '1px solid var(--line)' }}>
            <div className="mono" style={{ fontSize: 11.5 }}>
              {u}
              <div className="dim" style={{ fontSize: 10.5 }}>
                {cas !== undefined ? (log ? logickyStav(interp(t, y, cas), 1.5, 3.5) : fh(interp(t, y, cas), 'V')) : log ? 'logika' : 'analog'}
              </div>
            </div>
            <Graf x={t} rady={[{ nazev: u, y, jednotka: 'V', schody: log }]} osaX="t" jednotkaX="s" vyska={log ? 70 : 100} kurzor={cas} onKurzor={(x) => !hraje && set({ cas: x })} />
          </div>
        );
      })}
      {Object.keys(mapa.proudy).length > 0 && <div className="dim" style={{ fontSize: 11.5 }}>Proudy součástek v čase kurzoru jsou vidět na plátně (tečky na vodičích).</div>}
    </div>
  );
}

function interp(t: number[], y: number[], c: number): number {
  return interpolujBezpecne(t, y, c) ?? NaN;
}

function Netlist({ v }: { v?: VysledekObvodu }) {
  const obvod = useStav((s) => s.obvod);
  const uroven = useStav((s) => s.uroven);
  const [text, setText] = useState(v?.netlist ?? '');
  useEffect(() => {
    if (v?.netlist) setText(v.netlist);
    else if (obvod) api.netlist(obvod, uroven).then(setText, (e: Error) => setText(`* ${e.message}`));
  }, [v, obvod, uroven]);
  return (
    <pre className="mono" style={{ margin: 0, fontSize: 11.5, lineHeight: 1.5, whiteSpace: 'pre', userSelect: 'text' }} data-testid="netlist">
      {text}
    </pre>
  );
}

function Zpravy({ v }: { v?: VysledekObvodu }) {
  const ukazHlaseni = useStav((s) => s.ukazHlaseni);
  if (!v) return <div className="dim">Zatím žádná simulace.</div>;
  return (
    <div className="sloupec" style={{ gap: 6 }}>
      {v.hlaseni.length === 0 && <div className="ok">Bez chyb a upozornění. Simulace trvala {Math.round(v.trvaniMs)} ms.</div>}
      {v.hlaseni.map((h, i) => (
        <div
          key={i}
          className={`${h.uroven === 'chyba' ? 'box-err' : 'box-warn'}${h.ref?.length || h.uzly?.length || h.piny?.length ? ' zprava-klik' : ''}`}
          data-testid="zprava"
          title={h.ref?.length || h.uzly?.length || h.piny?.length ? 'Klikni: ukáže místo v obvodu' : undefined}
          onClick={() => ukazHlaseni(h)}
        >
          <span className="stitek" style={{ borderColor: h.uroven === 'chyba' ? 'var(--err)' : 'var(--warn)', color: h.uroven === 'chyba' ? 'var(--err)' : 'var(--warn)' }}>
            {h.uroven === 'chyba' ? 'chyba' : 'upozornění'}
          </span>
          <div>
            <b style={{ fontWeight: 600 }}>{h.zprava}</b>
            {h.reseni && <div className="muted">{h.reseni}</div>}
            {h.puvodni && <div className="mono dim" style={{ fontSize: 11 }}>ngspice: {h.puvodni}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Vysledky() {
  const zalozka = useStav((s) => s.zalozka);
  const v = useStav((s) => s.vysledek);
  const obvod = useStav((s) => s.obvod)!;
  const set = useStav((s) => s.set);
  const pocet = v?.hlaseni.length ?? 0;
  const zalozky: Array<[typeof zalozka, string]> = [
    ['op', 'Pracovní bod'],
    ['grafy', 'Grafy'],
    ['prubehy', 'Průběhy'],
    ['netlist', 'Netlist'],
    ['zpravy', `Zprávy${pocet ? ` · ${pocet}` : ''}`],
  ];
  return (
    <section style={{ height: '100%', background: 'var(--panel)', display: 'flex', flexDirection: 'column', minHeight: 0 }} aria-label="Výsledky">
      <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--line)', flexShrink: 0 }} role="tablist">
        {zalozky.map(([id, n]) => (
          <button key={id} className={`tab ${zalozka === id ? 'on' : ''}`} role="tab" aria-selected={zalozka === id} onClick={() => set({ zalozka: id })}>
            {n}
          </button>
        ))}
        <span style={{ marginLeft: 'auto', padding: '0 10px' }} className="mono dim">
          {v ? `${Math.round(v.trvaniMs)} ms` : ''}
        </span>
      </div>
      <div className="scroll" style={{ flex: 1, padding: '8px 12px' }}>
        {zalozka === 'op' && (v?.ok ? <TabulkaOp v={v} obvod={obvod} /> : <Zpravy v={v} />)}
        {zalozka === 'grafy' && (v?.ok ? <Grafy v={v} /> : <Zpravy v={v} />)}
        {zalozka === 'prubehy' && (v?.ok ? <Prubehy v={v} obvod={obvod} /> : <Zpravy v={v} />)}
        {zalozka === 'netlist' && <Netlist v={v} />}
        {zalozka === 'zpravy' && <Zpravy v={v} />}
      </div>
    </section>
  );
}
