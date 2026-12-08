/**
 * Graf (uPlot) v barvách motivu. Každá řada má jinou barvu i styl čáry, aby šly rozlišit i bez barev.
 */
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import { formatujHodnotu } from '../../jadro/jednotky';

export interface Rada {
  nazev: string;
  y: Array<number | null>;
  jednotka?: string;
  /** krokový průběh (logika) */
  schody?: boolean;
  osa?: 'y' | 'y2';
}

const BARVY = ['--vpos', '--vneg', '--ok', '--current', '--accent', '--claude', '--warn', '--ink'];
const CARKY: number[][] = [[], [6, 4], [2, 3], [10, 3, 2, 3], [], [6, 4], [2, 3], [10, 3, 2, 3]];

function token(jm: string): string {
  return getComputedStyle(document.querySelector('.app') ?? document.documentElement).getPropertyValue(jm).trim() || '#888';
}

/** Dekády (případně 1-2-5) v rozsahu logaritmické osy, jen kladné hodnoty (chyba 62: popisky „−∞“). */
export function dekadyLog(min: number, max: number): number[] {
  if (!(max > 0)) return [];
  const lo = Math.floor(Math.log10(Math.max(min, max * 1e-15)) + 1e-9);
  const hi = Math.ceil(Math.log10(max) - 1e-9);
  const out: number[] = [];
  const nasobky = hi - lo < 2 ? [1, 2, 5] : [1];
  for (let e = lo; e <= hi; e++) for (const m of nasobky) {
    const v = m * 10 ** e;
    if (v >= min * (1 - 1e-9) && v <= max * (1 + 1e-9)) out.push(Number(v.toPrecision(12)));
  }
  return out;
}

export function Graf({ x, rady, osaX, osaY, jednotkaX = '', logX = false, vyska = 220, kurzor, onKurzor, titulek, osaY2, napoveda, logY = false }: { x: number[]; rady: Rada[]; osaX: string; osaY?: string; jednotkaX?: string; logX?: boolean; vyska?: number; kurzor?: number; onKurzor?: (x: number) => void; titulek?: string; osaY2?: string; napoveda?: boolean; logY?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot>(undefined);
  const zpetna = useRef(onKurzor);
  zpetna.current = onKurzor;

  useEffect(() => {
    if (!el.current || !x.length) return;
    const text = token('--muted');
    const mrizka = token('--line');
    const mrizkaX = logX ? token('--grid') : mrizka;
    const sirka = el.current.clientWidth || 600;
    const fx = (v: number) => formatujHodnotu(v, jednotkaX, { cislic: 3 });
    // log osa: jen kladná data, popisky jen v dekádách
    const xd = logX ? x.map((v) => (v > 0 ? v : null)) : x;
    const opts: uPlot.Options = {
      width: sirka,
      height: vyska,
      title: titulek,
      scales: { x: { time: false, distr: logX ? 3 : 1 }, y: { auto: true, distr: logY ? 3 : 1 }, y2: { auto: true } },
      axes: [
        {
          stroke: text,
          grid: { stroke: mrizkaX, width: 1 },
          ticks: { stroke: mrizka },
          ...(logX ? { splits: (_u: uPlot, _i: number, min: number, max: number) => dekadyLog(min, max) } : {}),
          values: (_u, v) => v.map((x) => (x == null || !Number.isFinite(x) || (logX && x <= 0) ? '' : fx(x))),
          label: osaX,
          labelSize: 18,
          font: '11px IBM Plex Mono',
          labelFont: '11px IBM Plex Mono',
        },
        { stroke: text, grid: { stroke: mrizka, width: 1 }, ticks: { stroke: mrizka }, ...(logY ? { splits: (_u: uPlot, _i: number, min: number, max: number) => dekadyLog(min, max) } : {}), values: (_u, v) => v.map((y) => (y == null || !Number.isFinite(y) || (logY && y <= 0) ? '' : formatujHodnotu(y, rady.find((r) => r.osa !== 'y2')?.jednotka ?? '', { cislic: 4 }))), size: 76, font: '11px IBM Plex Mono', ...(osaY ? { label: osaY, labelSize: 18, labelFont: '11px IBM Plex Mono' } : {}) },
        ...(rady.some((r) => r.osa === 'y2') ? [{ scale: 'y2', side: 1, stroke: text, grid: { show: false }, values: (_u: uPlot, v: number[]) => v.map((y) => formatujHodnotu(y, rady.find((r) => r.osa === 'y2')?.jednotka ?? '', { cislic: 3 })), size: 70, font: '11px IBM Plex Mono', label: osaY2 } as uPlot.Axis] : []),
      ],
      legend: { show: true, live: true },
      cursor: { drag: { x: true, y: false }, points: { size: 6 } },
      series: [
        { label: osaX, value: (_u, v) => (v == null ? '—' : fx(v)) },
        ...rady.map((r, i) => ({
          label: r.nazev,
          scale: r.osa ?? 'y',
          stroke: token(BARVY[i % BARVY.length]),
          width: 1.8,
          dash: CARKY[i % CARKY.length],
          paths: r.schody ? uPlot.paths.stepped!({ align: 1 }) : undefined,
          value: (_u: uPlot, v: number | null) => (v == null ? '—' : formatujHodnotu(v, r.jednotka ?? '', { cislic: 4 })),
        })),
      ],
      hooks: {
        setCursor: [
          (u) => {
            const i = u.cursor.idx;
            // bez kurzoru je v odečtu jen „—“: skrýt a napsat nápovědu
            if (napoveda) el.current?.toggleAttribute('data-bez-kurzoru', i == null || (u.cursor.left ?? -1) < 0);
            if (i != null && zpetna.current && u.cursor.left != null && u.cursor.left >= 0) zpetna.current(u.data[0][i] as number);
          },
        ],
      },
    };
    const p = new uPlot(opts, [xd, ...rady.map((r) => (logY && r.osa !== 'y2' ? r.y.map((v) => (v != null && v > 0 ? v : null)) : r.y))] as uPlot.AlignedData, el.current);
    if (napoveda) el.current.setAttribute('data-bez-kurzoru', '');
    plot.current = p;
    const ro = new ResizeObserver(() => {
      if (el.current) p.setSize({ width: el.current.clientWidth, height: vyska });
    });
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      p.destroy();
    };
  }, [x, rady, osaX, osaY, jednotkaX, logX, logY, vyska, titulek, osaY2, napoveda]);

  useEffect(() => {
    const p = plot.current;
    if (!p || kurzor === undefined) return;
    const left = p.valToPos(kurzor, 'x');
    if (Number.isFinite(left)) p.setCursor({ left, top: p.cursor.top ?? 10 }, false);
  }, [kurzor]);

  return <div ref={el} className={napoveda ? 'graf-napoveda' : undefined} style={{ width: '100%', minWidth: 0 }} />;
}
