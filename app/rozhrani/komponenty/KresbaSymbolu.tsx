/**
 * Vlastní kresba na značce bloku (chyba 52): čáry, obdélníky, kruhy, texty, vzorce (LaTeX nebo
 * odkaz na vzorec bloku) a malé značky součástek. Souřadnice jsou v dílcích mřížky vůči středu značky.
 */
import { G, Znacka } from '../symboly';
import { Vzorec } from './Vzorec';
import type { Blok, PrvekSymbolu } from '../../jadro/model';

export function latexPrvku(p: Extract<PrvekSymbolu, { druh: 'vzorec' }>, vzorce: Blok['vzorce']): string {
  if (p.vzorec) return vzorce.find((v) => v.id === p.vzorec)?.latex ?? p.latex ?? '?';
  return p.latex ?? '';
}

export function KresbaSymbolu({ kresba, vzorce, vybrane = [], interaktivni = false }: { kresba: PrvekSymbolu[]; vzorce: Blok['vzorce']; vybrane?: string[]; interaktivni?: boolean }) {
  return (
    <g data-testid="kresba-symbolu">
      {kresba.map((p) => {
        const vybran = vybrane.includes(p.id);
        const tah = interaktivni ? { 'data-prvek-symbolu': p.id, style: { cursor: 'move' } } : { pointerEvents: 'none' as const };
        const obrys = vybran ? { stroke: 'var(--accent)' } : { stroke: 'var(--ink)' };
        switch (p.druh) {
          case 'cara':
            return (
              <g key={p.id} {...tah}>
                {interaktivni && <path d={`M${p.a.x * G} ${p.a.y * G}L${p.b.x * G} ${p.b.y * G}`} stroke="transparent" strokeWidth={9} />}
                <path d={`M${p.a.x * G} ${p.a.y * G}L${p.b.x * G} ${p.b.y * G}`} style={obrys} strokeWidth={1.5} fill="none" />
              </g>
            );
          case 'obdelnik':
            return <rect key={p.id} {...tah} x={Math.min(p.a.x, p.b.x) * G} y={Math.min(p.a.y, p.b.y) * G} width={Math.abs(p.b.x - p.a.x) * G} height={Math.abs(p.b.y - p.a.y) * G} fill={interaktivni ? 'transparent' : 'none'} style={obrys} strokeWidth={1.5} />;
          case 'kruh':
            return <circle key={p.id} {...tah} cx={p.stred.x * G} cy={p.stred.y * G} r={p.r * G} fill={interaktivni ? 'transparent' : 'none'} style={obrys} strokeWidth={1.5} />;
          case 'text':
            return (
              <text key={p.id} {...tah} x={p.bod.x * G} y={p.bod.y * G} textAnchor="middle" dominantBaseline="middle" className="t" fontFamily="var(--font-mono)" fontSize={p.velikost ?? 11} style={{ ...(tah.style ?? {}), fill: vybran ? 'var(--accent)' : undefined }}>
                {p.text}
              </text>
            );
          case 'vzorec': {
            const w = 200;
            const h = 40;
            return (
              <foreignObject key={p.id} {...tah} x={p.bod.x * G - w / 2} y={p.bod.y * G - h / 2} width={w} height={h} style={{ overflow: 'visible', ...(tah.style ?? {}) }}>
                <div style={{ width: w, height: h, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: p.velikost ?? 12, color: 'var(--text)', outline: vybran ? '1px dashed var(--accent)' : undefined }}>
                  <Vzorec latex={latexPrvku(p, vzorce)} />
                </div>
              </foreignObject>
            );
          }
          case 'ikona':
            return (
              <g key={p.id} {...tah} transform={`translate(${p.bod.x * G},${p.bod.y * G}) scale(0.8)`}>
                {interaktivni && <rect x={-30} y={-20} width={60} height={40} fill="transparent" style={{ stroke: vybran ? 'var(--accent)' : 'none' }} strokeDasharray="3 2" />}
                <Znacka typ={p.typ} hodnoty={{}} />
              </g>
            );
        }
      })}
    </g>
  );
}
