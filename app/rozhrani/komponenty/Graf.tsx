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

export function Graf({ x, rady, osaX, jednotkaX = '', logX = false, vyska = 220, kurzor, onKurzor, titulek, osaY2 }: { x: number[]; rady: Rada[]; osaX: string; jednotkaX?: string; logX?: boolean; vyska?: number; kurzor?: number; onKurzor?: (x: number) => void; titulek?: string; osaY2?: string }) {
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
    const opts: uPlot.Options = {
      width: sirka,
      height: vyska,
      title: titulek,
      scales: { x: { time: false, distr: logX ? 3 : 1 }, y: { auto: true }, y2: { auto: true } },
      axes: [
        { stroke: text, grid: { stroke: mrizkaX, width: 1 }, ticks: { stroke: mrizka }, values: (_u, v) => v.map((x) => (logX && Math.abs(Math.log10(x) - Math.round(Math.log10(x))) > 1e-9 ? '' : fx(x))), label: osaX, labelSize: 18, font: '11px IBM Plex Mono', labelFont: '11px IBM Plex Mono' },
        { stroke: text, grid: { stroke: mrizka, width: 1 }, ticks: { stroke: mrizka }, values: (_u, v) => v.map((y) => formatujHodnotu(y, rady.find((r) => r.osa !== 'y2')?.jednotka ?? '', { cislic: 4 })), size: 76, font: '11px IBM Plex Mono' },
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
            if (i != null && zpetna.current && u.cursor.left != null && u.cursor.left >= 0) zpetna.current(u.data[0][i] as number);
          },
        ],
      },
    };
    const p = new uPlot(opts, [x, ...rady.map((r) => r.y)] as uPlot.AlignedData, el.current);
    plot.current = p;
    const ro = new ResizeObserver(() => {
      if (el.current) p.setSize({ width: el.current.clientWidth, height: vyska });
    });
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      p.destroy();
    };
  }, [x, rady, osaX, jednotkaX, logX, vyska, titulek, osaY2]);

  useEffect(() => {
    const p = plot.current;
    if (!p || kurzor === undefined) return;
    const left = p.valToPos(kurzor, 'x');
    if (Number.isFinite(left)) p.setCursor({ left, top: p.cursor.top ?? 10 }, false);
  }, [kurzor]);

  return <div ref={el} style={{ width: '100%', minWidth: 0 }} />;
}
