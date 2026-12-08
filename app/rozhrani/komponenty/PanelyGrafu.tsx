/**
 * Uživatelské grafy (bod 68): více grafů pod sebou, v každém osa X a libovolné křivky
 * (šipky U a I ze schématu, napětí uzlů, proudy součástek). U křivky barva, jas, tloušťka,
 * čárkování, body a skrytí; u grafu název, analýza, log osy, popisky a rozsahy os, mřížka a výška.
 * Veličiny jdou přidat i ze schématu pravým klikem („Přidat do grafu“).
 */
import { useMemo, useState } from 'react';
import { useStav } from '../stav';
import { Graf, vychoziBarva } from './Graf';
import { najdiAnalyzu } from '../../jadro/vysledky';
import { zkusParsovat } from '../../jadro/jednotky';
import type { VysledekObvodu } from '../../jadro/simulace';
import type { KrivkaGrafu, PanelGrafu, VysledekAnalyzy } from '../../jadro/model';
import { velicinyAnalyzy, normalizujId, vychoziOsyDC, type VelicinaGrafu } from '../velicinyGrafu';
import { noveIdGrafu, ulozPanely, nastavZobrazenePanely } from '../grafy';

const NAZVY_ANALYZ = { tran: 'Přechodový děj', dc: 'DC rozmítání', ac: 'AC (modul)' } as const;

/** Grafy, které se ukážou, když si uživatel žádné nevytvořil (z dřívějška: DC podle šipek, přechodový děj podle uzlů). */
export function vychoziPanely(v: VysledekObvodu, uzly: string[], ulozeneDC: { x: string; y: string[]; logY?: boolean } | undefined, veliciny: (a: VysledekAnalyzy) => VelicinaGrafu[]): PanelGrafu[] {
  const out: PanelGrafu[] = [];
  const dc = najdiAnalyzu(v, 'dc');
  if (dc) {
    const vel = veliciny(dc);
    const osy = ulozeneDC ? { x: normalizujId(ulozeneDC.x), y: ulozeneDC.y } : vychoziOsyDC(vel, uzly);
    out.push({ id: 'vychozi-dc', nazev: 'DC rozmítání', analyza: 'dc', x: osy.x, logY: ulozeneDC?.logY, rady: osy.y.map((id) => ({ id })) });
  }
  if (najdiAnalyzu(v, 'tran')) out.push({ id: 'vychozi-tran', nazev: 'Přechodový děj', analyza: 'tran', rady: uzly.map((u) => ({ id: `u:${u}` })) });
  return out;
}

export function PanelyGrafu({ v, uzly }: { v: VysledekObvodu; uzly: string[] }) {
  const obvod = useStav((s) => s.obvod);
  const site = useStav((s) => s.site);
  const defBloku = useStav((s) => s.defBloku);
  const analyzy = useMemo(() => (['tran', 'dc', 'ac'] as const).filter((t) => najdiAnalyzu(v, t)), [v]);
  const cache = useMemo(() => new Map<string, VelicinaGrafu[]>(), [v, obvod?.soucastky, obvod?.bloky, obvod?.kresba, site]); // eslint-disable-line react-hooks/exhaustive-deps
  const veliciny = (a: VysledekAnalyzy) => {
    let c = cache.get(a.plot);
    if (!c && obvod && v.mapa) cache.set(a.plot, (c = velicinyAnalyzy(a, v.mapa, obvod, site, defBloku)));
    return c ?? [];
  };
  const ulozene = obvod?.grafy?.panely;
  const panely = ulozene ?? vychoziPanely(v, uzly, obvod?.grafy?.dc, veliciny);
  nastavZobrazenePanely(panely);
  // úprava výchozího grafu ho uloží (od té chvíle jsou grafy uživatele)
  const zmen = (id: string, f: (p: PanelGrafu) => PanelGrafu) => ulozPanely(panely.map((p) => (p.id === id ? f(p) : p)));
  const odeber = (id: string) => ulozPanely(panely.filter((p) => p.id !== id));
  const pridej = () => ulozPanely([...panely, { id: noveIdGrafu(), nazev: `Graf ${panely.length + 1}`, rady: [] }]);

  return (
    <div className="sloupec" style={{ gap: 14 }} data-testid="panely-grafu">
      {panely.map((p, i) => (
        <PanelGrafuUI key={p.id} p={p} index={i} v={v} analyzy={analyzy} veliciny={veliciny} zmen={(f) => zmen(p.id, f)} odeber={() => odeber(p.id)} posun={(d) => {
          const j = i + d;
          if (j < 0 || j >= panely.length) return;
          const n = [...panely];
          [n[i], n[j]] = [n[j], n[i]];
          ulozPanely(n);
        }} />
      ))}
      <div className="radek" style={{ gap: 8 }}>
        <button className="btn mal" onClick={pridej} data-testid="pridat-graf">
          + Přidat graf
        </button>
        <span className="dim" style={{ fontSize: 11.5 }}>
          Veličinu přidáš i ze schématu: pravým tlačítkem na šipku, součástku, vodič nebo název uzlu → Přidat do grafu.
        </span>
      </div>
    </div>
  );
}

function PanelGrafuUI({ p, index, v, analyzy, veliciny, zmen, odeber, posun }: { p: PanelGrafu; index: number; v: VysledekObvodu; analyzy: Array<'tran' | 'dc' | 'ac'>; veliciny: (a: VysledekAnalyzy) => VelicinaGrafu[]; zmen: (f: (p: PanelGrafu) => PanelGrafu) => void; odeber: () => void; posun: (d: number) => void }) {
  const [nastaveni, setNastaveni] = useState(false);
  const typ = p.analyza && analyzy.includes(p.analyza) ? p.analyza : analyzy[0];
  const a = typ ? najdiAnalyzu(v, typ) : undefined;
  const vel = a ? veliciny(a) : [];
  const najdi = (id: string) => vel.find((x) => x.id === normalizujId(id));
  const vx = najdi(p.x ?? 'osa') ?? najdi('osa');
  const krivky = p.rady.map((r, i) => ({ r, i, v: najdi(r.id) }));
  const vidit = krivky.filter((k) => k.v);
  const jednotkaY = vidit.find((k) => !k.r.skryta)?.v?.jednotka ?? vidit[0]?.v?.jednotka;

  const data = useMemo(() => {
    if (!vx) return undefined;
    const x = vx.y;
    const naOse = vx.id !== 'osa';
    // jiná veličina na ose X: body seřadit podle X (uPlot potřebuje rostoucí osu)
    const poradi = x.map((_, i) => i).filter((i) => x[i] != null && Number.isFinite(x[i]!));
    if (naOse) poradi.sort((a, b) => (x[a] as number) - (x[b] as number));
    return {
      x: poradi.map((i) => x[i] as number),
      rady: vidit.map(({ r, i, v: q }) => ({
        nazev: q!.nazev,
        y: poradi.map((j) => q!.y[j]),
        jednotka: q!.jednotka,
        osa: q!.jednotka === jednotkaY ? ('y' as const) : ('y2' as const),
        barva: r.barva ?? vychoziBarva(i),
        jas: r.jas,
        tloustka: r.tloustka,
        skryta: r.skryta,
        body: r.body,
        carkovana: r.carkovana,
      })),
    };
  }, [vx, JSON.stringify(p.rady), jednotkaY, vel]); // eslint-disable-line react-hooks/exhaustive-deps

  const skupiny = [...new Set(vel.map((x) => x.skupina))];
  const moznosti = (bezOsy: boolean) =>
    skupiny
      .filter((g) => !bezOsy || g !== 'Osa')
      .map((g) => (
        <optgroup key={g} label={g}>
          {vel.filter((x) => x.skupina === g).map((x) => (
            <option key={x.id} value={x.id}>
              {x.nazev} [{x.jednotka}]
            </option>
          ))}
        </optgroup>
      ));
  const zmenKrivku = (i: number, z: Partial<KrivkaGrafu>) => zmen((q) => ({ ...q, rady: q.rady.map((r, j) => (j === i ? { ...r, ...z } : r)) }));
  const y1 = vidit.filter((k) => k.v!.jednotka === jednotkaY && !k.r.skryta);
  const y2 = vidit.filter((k) => k.v!.jednotka !== jednotkaY && !k.r.skryta);
  const popis = (ks: typeof vidit) => (ks.length ? `${ks.map((k) => k.v!.nazev).join(', ')} [${ks[0].v!.jednotka}]` : undefined);
  const cislo = (t: string) => (t.trim() === '' ? undefined : zkusParsovat(t));

  return (
    <section className="karta" style={{ padding: 10 }} data-testid="panel-grafu" data-panel-grafu={p.id}>
      <div className="radek" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <input className="field" value={p.nazev ?? `Graf ${index + 1}`} onChange={(e) => zmen((q) => ({ ...q, nazev: e.target.value }))} aria-label="Název grafu" style={{ width: 150, fontWeight: 600 }} />
        {analyzy.length > 1 && (
          <select className="field" value={typ} onChange={(e) => zmen((q) => ({ ...q, analyza: e.target.value as PanelGrafu['analyza'], x: undefined }))} aria-label="Analýza">
            {analyzy.map((t) => (
              <option key={t} value={t}>
                {NAZVY_ANALYZ[t]}
              </option>
            ))}
          </select>
        )}
        <label className="radek" style={{ gap: 4, fontSize: 12 }}>
          Osa X
          <select className="field" value={vx?.id ?? 'osa'} onChange={(e) => zmen((q) => ({ ...q, x: e.target.value }))} aria-label="Osa X" data-testid="osa-x">
            {moznosti(false)}
          </select>
        </label>
        <label className="radek" style={{ gap: 4, fontSize: 12 }}>
          + Osa Y
          <select className="field" value="" onChange={(e) => e.target.value && zmen((q) => ({ ...q, rady: [...q.rady.filter((r) => r.id !== e.target.value), { id: e.target.value }] }))} aria-label="Přidat křivku" data-testid="pridat-krivku">
            <option value="">vyber veličinu…</option>
            {moznosti(true)}
          </select>
        </label>
        <label className="radek" style={{ gap: 3, fontSize: 12 }}>
          <input type="checkbox" checked={p.logX ?? (typ === 'ac' && vx?.id === 'osa')} onChange={(e) => zmen((q) => ({ ...q, logX: e.target.checked }))} /> log X
        </label>
        <label className="radek" style={{ gap: 3, fontSize: 12 }}>
          <input type="checkbox" checked={!!p.logY} onChange={(e) => zmen((q) => ({ ...q, logY: e.target.checked }))} data-testid="log-y" /> log Y
        </label>
        <span style={{ flex: 1 }} />
        <button className={`btn mal ${nastaveni ? 'on' : ''}`} onClick={() => setNastaveni(!nastaveni)} title="Popisky a rozsahy os, mřížka, výška" data-testid="nastaveni-grafu">
          ⚙ Nastavení
        </button>
        <button className="btn mal" onClick={() => posun(-1)} title="Posunout výš" aria-label="Posunout výš">↑</button>
        <button className="btn mal" onClick={() => posun(1)} title="Posunout níž" aria-label="Posunout níž">↓</button>
        <button className="btn mal" onClick={odeber} title="Odebrat graf" aria-label="Odebrat graf" data-testid="odebrat-graf">×</button>
      </div>

      {nastaveni && (
        <div className="radek" style={{ gap: 10, flexWrap: 'wrap', fontSize: 12, marginBottom: 6, padding: 6, background: 'var(--panel2)' }} data-testid="nastaveni-grafu-panel">
          <label className="radek" style={{ gap: 4 }}>
            Popis X <input className="field" style={{ width: 120 }} placeholder={vx ? `${vx.nazev} [${vx.jednotka}]` : ''} value={p.popisX ?? ''} onChange={(e) => zmen((q) => ({ ...q, popisX: e.target.value || undefined }))} />
          </label>
          <label className="radek" style={{ gap: 4 }}>
            Popis Y <input className="field" style={{ width: 120 }} placeholder={popis(y1) ?? ''} value={p.popisY ?? ''} onChange={(e) => zmen((q) => ({ ...q, popisY: e.target.value || undefined }))} />
          </label>
          {(['X', 'Y'] as const).map((o) => {
            const k = o === 'X' ? 'rozsahX' : 'rozsahY';
            const r = p[k] ?? {};
            return (
              <span key={o} className="radek" style={{ gap: 4 }}>
                {o} od
                <input className="field mono" style={{ width: 64 }} placeholder="auto" defaultValue={r.min ?? ''} onBlur={(e) => zmen((q) => ({ ...q, [k]: { ...q[k], min: cislo(e.target.value) } }))} aria-label={`${o} od`} />
                do
                <input className="field mono" style={{ width: 64 }} placeholder="auto" defaultValue={r.max ?? ''} onBlur={(e) => zmen((q) => ({ ...q, [k]: { ...q[k], max: cislo(e.target.value) } }))} aria-label={`${o} do`} />
              </span>
            );
          })}
          <label className="radek" style={{ gap: 3 }}>
            <input type="checkbox" checked={!p.bezMrizky} onChange={(e) => zmen((q) => ({ ...q, bezMrizky: !e.target.checked }))} /> mřížka
          </label>
          <label className="radek" style={{ gap: 4 }}>
            výška
            <input type="range" min={140} max={520} step={20} value={p.vyska ?? 220} onChange={(e) => zmen((q) => ({ ...q, vyska: Number(e.target.value) }))} />
          </label>
        </div>
      )}

      {krivky.length > 0 && (
        <div className="radek" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
          {krivky.map(({ r, i, v: q }) => (
            <span key={r.id} className="radek" style={{ gap: 4, fontSize: 11.5, border: '1px solid var(--line)', borderRadius: 4, padding: '2px 6px', opacity: r.skryta ? 0.5 : 1 }} data-testid="krivka">
              <input type="color" value={r.barva ?? vychoziBarva(i)} onChange={(e) => zmenKrivku(i, { barva: e.target.value })} aria-label={`Barva ${q?.nazev ?? r.id}`} style={{ width: 20, height: 18, padding: 0, border: 0, background: 'none' }} />
              <span className="mono" title={q ? undefined : 'Veličina v této analýze není (spusť simulaci nebo zvol jinou analýzu)'} style={{ textDecoration: q ? undefined : 'line-through' }}>
                {q?.nazev ?? r.id}
              </span>
              <input type="range" min={0.15} max={1} step={0.05} value={r.jas ?? 1} onChange={(e) => zmenKrivku(i, { jas: Number(e.target.value) })} title="Jas" aria-label={`Jas ${q?.nazev ?? r.id}`} style={{ width: 54 }} />
              <select className="field" value={r.tloustka ?? 1.8} onChange={(e) => zmenKrivku(i, { tloustka: Number(e.target.value) })} title="Tloušťka" aria-label="Tloušťka" style={{ padding: '0 2px', fontSize: 11 }}>
                {[1, 1.8, 2.5, 3.5].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <button className={`btn mal ${r.carkovana ? 'on' : ''}`} onClick={() => zmenKrivku(i, { carkovana: !r.carkovana })} title="Čárkovaná">
                ┄
              </button>
              <button className={`btn mal ${r.body ? 'on' : ''}`} onClick={() => zmenKrivku(i, { body: !r.body })} title="Body výpočtu">
                ●
              </button>
              <button className="btn mal" onClick={() => zmenKrivku(i, { skryta: !r.skryta })} title={r.skryta ? 'Zobrazit' : 'Skrýt'} aria-label={r.skryta ? 'Zobrazit' : 'Skrýt'}>
                {r.skryta ? '◌' : '◉'}
              </button>
              <button className="btn mal" onClick={() => zmen((x) => ({ ...x, rady: x.rady.filter((_, j) => j !== i) }))} title="Odebrat" aria-label={`Odebrat ${q?.nazev ?? r.id}`}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {!a ? (
        <div className="dim">Spusť simulaci s přechodovým dějem, DC rozmítáním nebo AC analýzou.</div>
      ) : data && vx && data.rady.length ? (
        <Graf
          x={data.x}
          rady={data.rady}
          osaX={p.popisX ?? `${vx.nazev} [${vx.jednotka}]`}
          jednotkaX={vx.jednotka}
          logX={p.logX ?? (typ === 'ac' && vx.id === 'osa')}
          osaY={p.popisY ?? popis(y1)}
          osaY2={popis(y2)}
          logY={!!p.logY}
          rozsahX={p.rozsahX}
          rozsahY={p.rozsahY}
          bezMrizky={p.bezMrizky}
          vyska={p.vyska ?? 220}
        />
      ) : (
        <div className="dim">Přidej veličinu na osu Y (výběr výše nebo pravým tlačítkem ve schématu).</div>
      )}
    </section>
  );
}
