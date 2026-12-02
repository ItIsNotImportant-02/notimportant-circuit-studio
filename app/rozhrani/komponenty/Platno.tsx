/**
 * Plátno schématu: kreslení součástek, bloků, vodičů a návěští, výběr, přesun, vkládání,
 * kreslení vodičů, barvení napětím a animace proudu.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { G, Znacka } from '../symboly';
import { useStav } from '../stav';
import { polohyPinuSoucastky, polohyPinuBloku, symbolBloku, pravouhlaTrasa, aktualizujPiny, type OdvozeneSite } from '../../jadro/geometrie';
import { definice, vychoziHodnoty, dalsiRef } from '../../jadro/soucastky';
import { formatujHodnotu, zkusParsovat } from '../../jadro/jednotky';
import { proudyVodicu } from '../proudy';
import type { Blok, Bod, InstanceBloku, Obvod, Otoceni, Soucastka, Vodic } from '../../jadro/model';
import { Dialog } from './Dialog';

export interface Elektrika {
  napeti: Record<string, number>;
  proudy: Record<string, number>;
  /** napětí uzlů uvnitř bloků: ref bloku → uzel → napětí */
  bloky?: Record<string, Record<string, number>>;
  /** proud tekoucí do portů bloků (podle pořadí portů); undefined = neznámý */
  portyBloku?: Record<string, Array<number | undefined>>;
  logika?: boolean;
}

const rotace = (r?: Otoceni) => r ?? 0;

export function barvaNapeti(v: number | undefined, vmax: number): string {
  if (v === undefined || !Number.isFinite(v) || vmax <= 0) return 'var(--wire0)';
  const t = Math.min(1, Math.abs(v) / vmax);
  const p = Math.round(Math.sqrt(t) * 100);
  return `color-mix(in srgb, ${v >= 0 ? 'var(--vpos)' : 'var(--vneg)'} ${p}%, var(--wire0))`;
}

function popisek(s: Soucastka): string {
  try {
    const d = definice(s.typ);
    if (!d.hlavni) return '';
    const h = s.hodnoty[d.hlavni] ?? '';
    const par = d.parametry.find((p) => p.id === d.hlavni);
    if (!par || par.text) return h;
    if (s.typ === 'zdroj_napeti' && s.hodnoty.prubeh && s.hodnoty.prubeh !== 'dc') return `${s.hodnoty.prubeh} ${s.hodnoty.amplituda ?? s.hodnoty.v2 ?? ''}`.trim();
    const x = zkusParsovat(h);
    return x === undefined ? h : formatujHodnotu(x, par.jednotka, { cislic: 3 });
  } catch {
    return '';
  }
}

/** Ohraničení součástky (pro výběr rámečkem a umístění popisku) v dílcích. */
function obrys(s: Soucastka): { x1: number; y1: number; x2: number; y2: number } {
  const pp = polohyPinuSoucastky(s);
  const u = s.umisteni ?? { x: 0, y: 0 };
  const xs = [...pp.map((p) => p.x), u.x];
  const ys = [...pp.map((p) => p.y), u.y];
  const okraj = 1.5;
  return { x1: Math.min(...xs) - okraj, y1: Math.min(...ys) - okraj, x2: Math.max(...xs) + okraj, y2: Math.max(...ys) + okraj };
}

function obrysBloku(b: InstanceBloku, def: Blok) {
  const sym = symbolBloku(def);
  const u = b.umisteni ?? { x: 0, y: 0 };
  const r = rotace(u.rot);
  const w = r === 90 || r === 270 ? sym.vyska : sym.sirka;
  const h = r === 90 || r === 270 ? sym.sirka : sym.vyska;
  return { x1: u.x - w / 2, y1: u.y - h / 2, x2: u.x + w / 2, y2: u.y + h / 2 };
}

interface PropsSchema {
  obvod: Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>;
  site?: OdvozeneSite;
  elektrika?: Elektrika;
  vyber?: string[];
  rozbalene?: string[];
  defBloku: (b: Pick<InstanceBloku, 'blok'>) => Blok | undefined;
  animace?: boolean;
  /** vnořená úroveň (vnitřek bloku) – bez popisků napětí */
  vnoreny?: boolean;
}

/** Vykreslení schématu do SVG (bez interakce). Používá ho plátno, karta bloku i náhledy. */
export function Schema({ obvod, site, elektrika, vyber = [], rozbalene = [], defBloku, animace = true, vnoreny }: PropsSchema) {
  const napeti = elektrika?.napeti ?? {};
  const vmax = Math.max(1e-12, ...Object.values(napeti).filter(Number.isFinite).map(Math.abs));
  const uzelVodice = (w: Vodic) => site?.vodice[w.id];
  const nap = (uzel: string | undefined) => (uzel === undefined ? undefined : uzel === '0' ? 0 : napeti[uzel]);
  const pinyBloku = useMemo(() => obvod.bloky.flatMap((b) => {
    const d = defBloku(b);
    return d ? polohyPinuBloku(b, d).map((bod, i) => ({ bod, i: elektrika?.portyBloku?.[b.ref]?.[i] })) : [];
  }), [obvod.bloky, defBloku, elektrika]);
  const toky = useMemo(() => (elektrika && animace ? proudyVodicu(obvod, elektrika.proudy, pinyBloku) : []), [obvod, elektrika, animace, pinyBloku]);
  const imax = Math.max(1e-15, ...toky.map((t) => Math.abs(t.i)));
  const prah = imax * 1e-3;

  return (
    <g>
      {/* vodiče */}
      {(obvod.kresba?.vodice ?? []).map((w) => {
        const u = uzelVodice(w);
        const v = nap(u);
        const vybran = vyber.includes(`w:${w.id}`);
        const logicky = elektrika?.logika && v !== undefined;
        return (
          <g key={w.id} data-vodic={w.id} data-uzel={u}>
            <polyline points={w.body.map((b) => `${b.x * G},${b.y * G}`).join(' ')} fill="none" stroke="transparent" strokeWidth={10} className="zasah" />
            {vybran && <polyline points={w.body.map((b) => `${b.x * G},${b.y * G}`).join(' ')} fill="none" style={{ stroke: 'var(--accent)' }} strokeOpacity={0.35} strokeWidth={8} strokeLinejoin="round" />}
            <polyline points={w.body.map((b) => `${b.x * G},${b.y * G}`).join(' ')} fill="none" style={{ stroke: barvaNapeti(v, vmax) }} strokeWidth={logicky ? 3 : 2.2} strokeLinejoin="round" strokeLinecap="round" />
          </g>
        );
      })}
      {/* animace proudu */}
      {animace &&
        toky
          .filter((t) => Math.abs(t.i) > prah)
          .map((t, i) => {
            const [a, b] = t.i > 0 ? [t.a, t.b] : [t.b, t.a];
            const rel = Math.abs(t.i) / imax;
            return <path key={i} className="flow" d={`M${a.x * G} ${a.y * G}L${b.x * G} ${b.y * G}`} strokeWidth={3.5} style={{ animationDuration: `${(0.5 / Math.max(0.08, rel)).toFixed(2)}s` }} />;
          })}
      {/* spoje */}
      {(site?.spoje ?? []).map((p, i) => (
        <circle key={i} cx={p.x * G} cy={p.y * G} r={3.2} style={{ fill: 'var(--ink)' }} />
      ))}
      {/* součástky */}
      {obvod.soucastky.map((s) => {
        const u = s.umisteni ?? { x: 0, y: 0 };
        const vybran = vyber.includes(`s:${s.ref}`);
        const o = obrys(s);
        const pp = polohyPinuSoucastky(s);
        const svisle = rotace(u.rot) % 180 === 90;
        const vodorovnaZnacka = pp.length === 2 && pp[0].y === pp[1].y;
        const tx = vodorovnaZnacka ? u.x * G : (o.x2 + 0.3) * G;
        const ty = vodorovnaZnacka ? (o.y1 - 0.2) * G : u.y * G - 2;
        const prouds = elektrika?.proudy[s.ref];
        return (
          <g key={s.ref} data-ref={s.ref} className="prvek">
            {vybran && <rect x={o.x1 * G} y={o.y1 * G} width={(o.x2 - o.x1) * G} height={(o.y2 - o.y1) * G} fill="none" style={{ stroke: 'var(--accent)' }} strokeDasharray="4 3" strokeWidth={1.2} rx={2} />}
            <rect x={o.x1 * G} y={o.y1 * G} width={(o.x2 - o.x1) * G} height={(o.y2 - o.y1) * G} fill="transparent" className="zasah" />
            <g transform={`translate(${u.x * G},${u.y * G}) rotate(${rotace(u.rot)}) scale(${u.zrcadlo ? -1 : 1},1)`}>
              <Znacka typ={s.typ} hodnoty={s.hodnoty} orientace={{ rot: rotace(u.rot), zrcadlo: u.zrcadlo }} />
            </g>
            {s.typ !== 'zem' && s.typ !== 'port' && (
              <text x={tx} y={ty} textAnchor={vodorovnaZnacka ? 'middle' : 'start'} fontFamily="var(--font-mono)" fontSize={11}>
                <tspan className="t" fontWeight={600}>
                  {s.ref}
                </tspan>
                {!vodorovnaZnacka && <tspan x={tx} dy={13} className="m">{popisek(s)}</tspan>}
                {vodorovnaZnacka && <tspan className="m"> {popisek(s)}</tspan>}
                {!vnoreny && prouds !== undefined && Number.isFinite(prouds) && Math.abs(prouds) > 1e-15 && (
                  <tspan x={tx} dy={13} style={{ fill: 'var(--current)' }} fontSize={10.5}>
                    {formatujHodnotu(Math.abs(prouds), 'A', { cislic: 3 })}
                  </tspan>
                )}
              </text>
            )}
            {pp.map((p, i) => {
              const uz = s.piny[i];
              const v = uz ? nap(uz) : undefined;
              return <rect key={i} x={p.x * G - 2.5} y={p.y * G - 2.5} width={5} height={5} style={{ fill: v !== undefined ? barvaNapeti(v, vmax) : 'var(--wire0)' }} opacity={uz ? 0.9 : 0.5} />;
            })}
            {(s.typ === 'voltmetr' || s.typ === 'ampermetr') && elektrika && !vnoreny && (() => {
              const hodn = s.typ === 'voltmetr' ? (nap(s.piny[0]) ?? NaN) - (nap(s.piny[1]) ?? NaN) : (prouds ?? NaN);
              return (
                <g transform={`translate(${(o.x2 + 0.5) * G},${u.y * G + 6})`}>
                  <rect width={104} height={38} className="blk" strokeWidth={1} />
                  <text x={8} y={14} className="m" fontFamily="var(--font-mono)" fontSize={9.5}>
                    {s.ref} · DC
                  </text>
                  <text x={8} y={31} className="t" fontFamily="var(--font-mono)" fontSize={15} fontWeight={600} data-testid={`udaj-${s.ref}`}>
                    {Number.isFinite(hodn) ? formatujHodnotu(hodn, s.typ === 'voltmetr' ? 'V' : 'A', { cislic: 4 }) : '—'}
                  </text>
                </g>
              );
            })()}
          </g>
        );
      })}
      {/* bloky */}
      {obvod.bloky.map((b) => (
        <SymbolBloku key={b.ref} b={b} def={defBloku(b)} vybran={vyber.includes(`b:${b.ref}`)} rozbaleny={rozbalene.includes(b.ref)} napeti={napeti} vmax={vmax} vnitrni={elektrika?.bloky?.[b.ref]} defBloku={defBloku} />
      ))}
      {/* návěští */}
      {(obvod.kresba?.navesti ?? []).map((n) => {
        const vybran = vyber.includes(`n:${n.id}`);
        const v = nap(n.nazev === 'GND' || n.nazev === 'gnd' || n.nazev === '0' ? '0' : n.nazev);
        const sirka = n.nazev.length * 7 + 10;
        return (
          <g key={n.id} data-navesti={n.id} className="prvek">
            {/* špička vlaječky leží přesně v bodě uzlu, tečka ukazuje místo připojení */}
            <path d={`M${n.bod.x * G} ${n.bod.y * G}l6 -5h${sirka}v-14h${-sirka}v5z`} style={{ fill: 'var(--panel2)', stroke: vybran ? 'var(--accent)' : barvaNapeti(v, vmax) }} strokeWidth={vybran ? 2 : 1.2} strokeLinejoin="round" className="zasah" />
            <circle cx={n.bod.x * G} cy={n.bod.y * G} r={2.6} style={{ fill: barvaNapeti(v, vmax) }} />
            <text x={n.bod.x * G + 10} y={n.bod.y * G - 8.5} className="t" fontFamily="var(--font-mono)" fontSize={11} fontWeight={600}>
              {n.nazev}
            </text>
            {!vnoreny && v !== undefined && Number.isFinite(v) && (
              <text x={n.bod.x * G + sirka + 12} y={n.bod.y * G - 8.5} className="m" fontFamily="var(--font-mono)" fontSize={10.5}>
                {formatujHodnotu(v, 'V', { cislic: 4 })}
              </text>
            )}
          </g>
        );
      })}
      {/* texty */}
      {(obvod.kresba?.texty ?? []).map((t) => (
        <text key={t.id} data-text={t.id} x={t.bod.x * G} y={t.bod.y * G} className="t prvek" fontSize={12} style={{ outline: vyber.includes(`t:${t.id}`) ? '1px dashed var(--accent)' : undefined }}>
          {t.text}
        </text>
      ))}
    </g>
  );
}

function SymbolBloku({ b, def, vybran, rozbaleny, napeti, vmax, vnitrni, defBloku }: { b: InstanceBloku; def?: Blok; vybran: boolean; rozbaleny: boolean; napeti: Record<string, number>; vmax: number; vnitrni?: Record<string, number>; defBloku: PropsSchema['defBloku'] }) {
  const u = b.umisteni ?? { x: 0, y: 0 };
  if (!def) {
    return (
      <g data-blok={b.ref} className="prvek" transform={`translate(${u.x * G},${u.y * G})`}>
        <rect x={-40} y={-20} width={80} height={40} className="blk" strokeDasharray="4 3" style={{ stroke: 'var(--err)' }} />
        <text y={4} textAnchor="middle" className="t" fontSize={11} fontFamily="var(--font-mono)">
          {b.ref}: chybí {b.blok.id} v{b.blok.verze}
        </text>
      </g>
    );
  }
  const sym = symbolBloku(def);
  const w = sym.sirka * G;
  const h = sym.vyska * G;
  const pp = polohyPinuBloku(b, def);
  const parametry = def.parametry.filter((p) => !p.vyraz).slice(0, 3);
  let vnitrek: ReactNode = null;
  if (rozbaleny) {
    const v = def.vnitrek;
    const vse: Bod[] = [...v.soucastky.flatMap((s) => polohyPinuSoucastky(s)), ...(v.kresba?.vodice ?? []).flatMap((x) => x.body)];
    if (vse.length) {
      const x1 = Math.min(...vse.map((p) => p.x)) - 2;
      const x2 = Math.max(...vse.map((p) => p.x)) + 2;
      const y1 = Math.min(...vse.map((p) => p.y)) - 2;
      const y2 = Math.max(...vse.map((p) => p.y)) + 2;
      const meritko = Math.min((w - 12) / ((x2 - x1) * G), (h - 30) / ((y2 - y1) * G), 1);
      const a = aktualizujPiny(v, defBloku);
      vnitrek = (
        <g transform={`translate(${-w / 2 + 6 + ((w - 12) - (x2 - x1) * G * meritko) / 2},${-h / 2 + 24}) scale(${meritko}) translate(${-x1 * G},${-y1 * G})`} opacity={0.95}>
          <Schema obvod={a} site={a.site} elektrika={vnitrni ? { napeti: vnitrni, proudy: {} } : undefined} defBloku={defBloku} animace={false} vnoreny />
        </g>
      );
    }
  }
  return (
    <g data-blok={b.ref} className="prvek">
      <g transform={`translate(${u.x * G},${u.y * G}) rotate(${rotace(u.rot)})`}>
        {sym.porty.map(({ port, bod, strana }) => {
          const k = { vlevo: [bod.x * G, bod.y * G, -w / 2, bod.y * G], vpravo: [bod.x * G, bod.y * G, w / 2, bod.y * G], nahore: [bod.x * G, bod.y * G, bod.x * G, -h / 2], dole: [bod.x * G, bod.y * G, bod.x * G, h / 2] }[strana];
          return <path key={port.id} d={`M${k[0]} ${k[1]}L${k[2]} ${k[3]}`} className="ink" strokeWidth={1.6} />;
        })}
        <rect x={-w / 2} y={-h / 2} width={w} height={h} className="blk" style={{ stroke: vybran ? 'var(--accent)' : 'var(--ink)' }} strokeWidth={vybran ? 2.5 : 1.5} strokeDasharray={rozbaleny ? '6 4' : undefined} />
        <path d={`M${-w / 2} ${-h / 2 + 18}h${w}`} className="ink" strokeWidth={1} />
        <text x={-w / 2 + 6} y={-h / 2 + 13} fontFamily="var(--font-mono)" fontSize={11}>
          <tspan className="t" fontWeight={600}>
            {b.ref}
          </tspan>
          <tspan className="m" fontSize={9.5} letterSpacing={0.8}>
            {'  '}
            {(() => { const n = Math.max(4, Math.floor((w - 12 - (b.ref.length + 2) * 6.6 - 34) / 6.6)); const t = def.nazev.toUpperCase(); return t.length > n ? t.slice(0, n - 1) + "…" : t; })()}
          </tspan>
        </text>
        {vnitrek}
        {!rozbaleny &&
          parametry.map((p, i) => (
            <text key={p.id} x={0} textAnchor="middle" y={h / 2 - 8 - (parametry.length - 1 - i) * 13 - (sym.porty.some((q) => q.strana === 'dole') ? 10 : 0)} className="m" fontFamily="var(--font-mono)" fontSize={10.5}>
              {p.id} {b.parametry[p.id] ?? p.vychozi}
            </text>
          ))}
        {sym.porty.map(({ port, bod, strana }) => (
          <text key={port.id} x={strana === 'vlevo' ? -w / 2 + 4 : strana === 'vpravo' ? w / 2 - 4 : bod.x * G} y={strana === 'nahore' ? -h / 2 + 30 : strana === 'dole' ? h / 2 - 4 : bod.y * G + 3.5} textAnchor={strana === 'vlevo' ? 'start' : strana === 'vpravo' ? 'end' : 'middle'} className="m" fontFamily="var(--font-mono)" fontSize={9.5}>
            {!rozbaleny || strana === 'vlevo' || strana === 'vpravo' ? port.id : ''}
          </text>
        ))}
        <text x={w / 2 - 6} y={-h / 2 + 13} textAnchor="end" className="m" fontFamily="var(--font-mono)" fontSize={9.5}>
          {b.blok.verze === 'koncept' ? 'koncept' : `v${b.blok.verze}`}
        </text>
      </g>
      {pp.map((p, i) => {
        const uz = b.piny[i];
        const v = uz === '0' ? 0 : uz ? napeti[uz] : undefined;
        return <rect key={i} x={p.x * G - 4} y={p.y * G - 4} width={8} height={8} style={{ fill: barvaNapeti(v, vmax) }} />;
      })}
    </g>
  );
}

// ------------------------------------------------------------------ interaktivní plátno

type Tah =
  | { typ: 'presun'; start: Bod; puvodni: Obvod; posunuto: boolean }
  | { typ: 'posun'; sx: number; sy: number; px: number; py: number }
  | { typ: 'ramecek'; a: Bod; b: Bod };

function vybraneId(e: Element | null): string | undefined {
  const g = e?.closest('[data-ref],[data-blok],[data-vodic],[data-navesti],[data-text]');
  if (!g) return undefined;
  const d = (g as HTMLElement).dataset;
  if (d.ref) return `s:${d.ref}`;
  if (d.blok) return `b:${d.blok}`;
  if (d.vodic) return `w:${d.vodic}`;
  if (d.navesti) return `n:${d.navesti}`;
  if (d.text) return `t:${d.text}`;
  return undefined;
}

/** Posun vybraných prvků o (dx, dy) dílků; konce vodičů připojené k posunutým pinům se natáhnou. */
export function posunVyber(o: Obvod, vyber: string[], dx: number, dy: number, defBloku: (b: InstanceBloku) => Blok | undefined): Obvod {
  const stare = new Set<string>();
  const kb = (b: Bod) => `${b.x},${b.y}`;
  for (const s of o.soucastky) if (vyber.includes(`s:${s.ref}`)) polohyPinuSoucastky(s).forEach((p) => stare.add(kb(p)));
  for (const b of o.bloky) {
    const d = defBloku(b);
    if (d && vyber.includes(`b:${b.ref}`)) polohyPinuBloku(b, d).forEach((p) => stare.add(kb(p)));
  }
  for (const s of o.soucastky) if (vyber.includes(`s:${s.ref}`)) s.umisteni = { ...(s.umisteni ?? { x: 0, y: 0 }), x: (s.umisteni?.x ?? 0) + dx, y: (s.umisteni?.y ?? 0) + dy };
  for (const b of o.bloky) if (vyber.includes(`b:${b.ref}`)) b.umisteni = { ...(b.umisteni ?? { x: 0, y: 0 }), x: (b.umisteni?.x ?? 0) + dx, y: (b.umisteni?.y ?? 0) + dy };
  const k = o.kresba!;
  for (const n of k.navesti) if (vyber.includes(`n:${n.id}`)) n.bod = { x: n.bod.x + dx, y: n.bod.y + dy };
  for (const t of k.texty ?? []) if (vyber.includes(`t:${t.id}`)) t.bod = { x: t.bod.x + dx, y: t.bod.y + dy };
  for (const w of k.vodice) {
    if (vyber.includes(`w:${w.id}`)) {
      w.body = w.body.map((b) => ({ x: b.x + dx, y: b.y + dy }));
      continue;
    }
    // natažení konců
    const n = w.body.length;
    for (const idx of [0, n - 1]) {
      const p = w.body[idx];
      if (!stare.has(kb(p))) continue;
      const novy = { x: p.x + dx, y: p.y + dy };
      const soused = w.body[idx === 0 ? 1 : n - 2];
      const zbytek = idx === 0 ? w.body.slice(1) : w.body.slice(0, -1);
      if (soused && soused.x !== novy.x && soused.y !== novy.y) {
        const roh = soused.x === p.x ? { x: novy.x, y: soused.y } : { x: soused.x, y: novy.y };
        w.body = idx === 0 ? [novy, roh, ...zbytek] : [...zbytek, roh, novy];
      } else {
        w.body = idx === 0 ? [novy, ...zbytek] : [...zbytek, novy];
      }
    }
    w.body = zjednodus(w.body);
  }
  k.vodice = k.vodice.filter((w) => w.body.length >= 2 && !(w.body.length === 2 && w.body[0].x === w.body[1].x && w.body[0].y === w.body[1].y));
  return o;
}

/** Odstraní zdvojené body a body uprostřed přímého úseku. */
export function zjednodus(body: Bod[]): Bod[] {
  const out: Bod[] = [];
  for (const b of body) {
    const p = out[out.length - 1];
    if (p && p.x === b.x && p.y === b.y) continue;
    out.push(b);
    while (out.length >= 3) {
      const [a, m, c] = out.slice(-3);
      if ((a.x === m.x && m.x === c.x) || (a.y === m.y && m.y === c.y)) out.splice(out.length - 2, 1);
      else break;
    }
  }
  return out;
}

export function Platno({ elektrika }: { elektrika?: Elektrika }) {
  const obvod = useStav((s) => s.obvod)!;
  const site = useStav((s) => s.site);
  const vyber = useStav((s) => s.vyber);
  const nastroj = useStav((s) => s.nastroj);
  const zoom = useStav((s) => s.zoom);
  const posun = useStav((s) => s.posun);
  const rozbalene = useStav((s) => s.rozbalene);
  const pohled = useStav((s) => s.pohled);
  const predvolby = useStav((s) => s.predvolby);
  const defBloku = useStav((s) => s.defBloku);
  const set = useStav((s) => s.set);
  const zmen = useStav((s) => s.zmen);
  const ref = useRef<HTMLDivElement>(null);
  const [tah, setTah] = useState<Tah>();
  const [kurzor, setKurzor] = useState<Bod>();
  const [vodic, setVodic] = useState<Bod[]>();
  const [rotDuchu, setRotDuchu] = useState<Otoceni>(0);
  const [dotaz, setDotaz] = useState<{ titulek: string; bod: Bod; druh: 'navesti' | 'text' }>();
  /** dvojklik: přejmenování / úprava hlavní hodnoty prvku (s:ref, n:id, t:id) */
  const [prejmenovat, setPrejmenovat] = useState<string>();
  const stiskVodice = useRef<Bod | undefined>(undefined);
  const [sonda, setSonda] = useState<{ bod: Bod; text: string[] }>();

  const vsechnyRozbalene = pohled === 'soucastky' ? obvod.bloky.map((b) => b.ref) : rozbalene;

  const naMrizku = (clientX: number, clientY: number, presne = false): Bod => {
    const r = ref.current!.getBoundingClientRect();
    const x = (clientX - r.left - posun.x) / zoom / G;
    const y = (clientY - r.top - posun.y) / zoom / G;
    return presne ? { x, y } : { x: Math.round(x), y: Math.round(y) };
  };

  // přizpůsobení pohledu při otevření obvodu
  const prizpusob = () => {
    const el = ref.current;
    if (!el) return;
    const body: Bod[] = [...obvod.soucastky.flatMap((s) => polohyPinuSoucastky(s)), ...(obvod.kresba?.vodice ?? []).flatMap((w) => w.body)];
    for (const b of obvod.bloky) {
      const d = defBloku(b);
      if (d) {
        const o = obrysBloku(b, d);
        body.push({ x: o.x1 - 2, y: o.y1 - 2 }, { x: o.x2 + 2, y: o.y2 + 2 });
      }
    }
    if (!body.length) {
      set({ zoom: 1, posun: { x: el.clientWidth / 2, y: el.clientHeight / 2 } });
      return;
    }
    const x1 = Math.min(...body.map((p) => p.x)) - 4;
    const x2 = Math.max(...body.map((p) => p.x)) + (obvod.soucastky.some((x) => x.typ === 'voltmetr' || x.typ === 'ampermetr') ? 14 : 4);
    const y1 = Math.min(...body.map((p) => p.y)) - 4;
    const y2 = Math.max(...body.map((p) => p.y)) + 6;
    const z = Math.max(0.3, Math.min(2.2, el.clientWidth / ((x2 - x1) * G), el.clientHeight / ((y2 - y1) * G)));
    set({ zoom: z, posun: { x: el.clientWidth / 2 - ((x1 + x2) / 2) * G * z, y: el.clientHeight / 2 - ((y1 + y2) / 2) * G * z } });
  };
  useEffect(() => {
    prizpusob();
    const h = () => prizpusob();
    window.addEventListener('nics:prizpusob', h);
    return () => window.removeEventListener('nics:prizpusob', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obvod.id]);

  useEffect(() => {
    setVodic(undefined);
  }, [nastroj]);

  useEffect(() => {
    const klavesa = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.key === 'Escape') {
        if (vodic) setVodic(undefined);
        else if (nastroj.typ !== 'vyber') set({ nastroj: { typ: 'vyber' } });
        else set({ vyber: [] });
        setSonda(undefined);
      } else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey) {
        if (nastroj.typ === 'vlozit' || nastroj.typ === 'blok') setRotDuchu((r) => (((r + 90) % 360) as Otoceni));
        else otocVyber(1);
      } else if (e.key === 'Enter' && vodic) {
        if (vodic.length >= 2) dokonciVodic(vodic);
        setVodic(undefined);
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && vodic) {
        setVodic(vodic.length > 1 ? vodic.slice(0, -1) : undefined);
      }
    };
    window.addEventListener('keydown', klavesa);
    return () => window.removeEventListener('keydown', klavesa);
  });

  function otocVyber(smer: 1 | -1) {
    const v = useStav.getState().vyber;
    if (!v.length) return;
    zmen((o) => {
      for (const s of o.soucastky) if (v.includes(`s:${s.ref}`)) s.umisteni = { ...(s.umisteni ?? { x: 0, y: 0 }), rot: ((((rotace(s.umisteni?.rot) + 90 * smer) % 360) + 360) % 360) as Otoceni };
      for (const b of o.bloky) if (v.includes(`b:${b.ref}`)) b.umisteni = { ...(b.umisteni ?? { x: 0, y: 0 }), rot: ((((rotace(b.umisteni?.rot) + 90 * smer) % 360) + 360) % 360) as Otoceni };
      return o;
    });
  }

  /** Body, na kterých kreslený vodič končí (piny a vodiče). */
  function jeKoncovyBod(p: Bod): boolean {
    for (const s of obvod.soucastky) if (polohyPinuSoucastky(s).some((q) => q.x === p.x && q.y === p.y)) return true;
    for (const b of obvod.bloky) {
      const d = defBloku(b);
      if (d && polohyPinuBloku(b, d).some((q) => q.x === p.x && q.y === p.y)) return true;
    }
    for (const w of obvod.kresba?.vodice ?? []) {
      for (let i = 0; i + 1 < w.body.length; i++) {
        const a = w.body[i];
        const c = w.body[i + 1];
        if ((a.x === c.x && p.x === a.x && p.y >= Math.min(a.y, c.y) && p.y <= Math.max(a.y, c.y)) || (a.y === c.y && p.y === a.y && p.x >= Math.min(a.x, c.x) && p.x <= Math.max(a.x, c.x))) return true;
      }
    }
    return false;
  }

  /** Vývod součástky nebo bloku blízko přesné polohy kurzoru (do 0,4 dílku). */
  function pinUBodu(p: Bod): Bod | undefined {
    const blizko = (q: Bod) => Math.abs(q.x - p.x) < 0.4 && Math.abs(q.y - p.y) < 0.4;
    for (const s of obvod.soucastky) for (const q of polohyPinuSoucastky(s)) if (blizko(q)) return q;
    for (const b of obvod.bloky) {
      const d = defBloku(b);
      if (d) for (const q of polohyPinuBloku(b, d)) if (blizko(q)) return q;
    }
    return undefined;
  }

  /**
   * Kreslení vodiče: první klik začne, další kliky dělají rohy. Konec: klik na vývod nebo jiný
   * vodič (vznikne spoj), dvojklik nebo druhý klik na stejné místo (konec ve volném bodě), Enter.
   */
  function klikVodice(bod: Bod, dvoj: boolean) {
    if (!vodic) {
      setVodic([bod]);
      return;
    }
    const posl = vodic[vodic.length - 1];
    const stejne = posl.x === bod.x && posl.y === bod.y;
    const nove = [...vodic.slice(0, -1), ...pravouhlaTrasa(posl, bod)];
    if (dvoj || (stejne && vodic.length >= 2) || (!stejne && jeKoncovyBod(bod))) {
      dokonciVodic(nove);
      setVodic(undefined);
    } else setVodic(zjednodus(nove));
  }

  function dokonciVodic(body: Bod[]) {
    const b = zjednodus(body);
    if (b.length < 2) return;
    // úsek celý ležící na už nakresleném vodiči nic nového nespojí – nekreslit ho dvakrát
    const naVodici = (a: Bod, c: Bod) =>
      (obvod.kresba?.vodice ?? []).some((w) =>
        w.body.slice(1).some((q, i) => {
          const p = w.body[i];
          if (p.x === q.x && a.x === p.x && c.x === p.x) return Math.min(a.y, c.y) >= Math.min(p.y, q.y) && Math.max(a.y, c.y) <= Math.max(p.y, q.y);
          if (p.y === q.y && a.y === p.y && c.y === p.y) return Math.min(a.x, c.x) >= Math.min(p.x, q.x) && Math.max(a.x, c.x) <= Math.max(p.x, q.x);
          return false;
        }),
      );
    if (b.slice(1).every((q, i) => naVodici(b[i], q))) return;
    zmen((o) => {
      const id = `w${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
      o.kresba = o.kresba ?? { vodice: [], navesti: [] };
      o.kresba.vodice.push({ id, body: b });
      return o;
    });
  }

  function vloz(bod: Bod) {
    if (nastroj.typ === 'vlozit') {
      const typ = nastroj.soucastka;
      let refNovy = '';
      zmen((o) => {
        refNovy = dalsiRef(typ, [...o.soucastky.map((s) => s.ref), ...o.bloky.map((b) => b.ref)]);
        const hodnoty = vychoziHodnoty(typ);
        if (typ === 'port') hodnoty.nazev = refNovy; // jméno = označení, obojí jedinečné
        o.soucastky.push({ ref: refNovy, typ, hodnoty, piny: [], umisteni: { x: bod.x, y: bod.y, rot: rotDuchu } });
        return o;
      });
      set({ vyber: [`s:${refNovy}`] });
    } else if (nastroj.typ === 'blok') {
      const odkaz = nastroj.odkaz;
      let refNovy = '';
      zmen((o) => {
        const pouzite = new Set([...o.soucastky.map((s) => s.ref), ...o.bloky.map((b) => b.ref)]);
        let i = 1;
        while (pouzite.has(`B${i}`)) i++;
        refNovy = `B${i}`;
        o.bloky.push({ ref: refNovy, blok: { ...odkaz }, parametry: {}, piny: [], umisteni: { x: bod.x, y: bod.y, rot: rotDuchu } });
        return o;
      });
      set({ vyber: [`b:${refNovy}`], nastroj: { typ: 'vyber' } });
    }
  }

  function textSondy(id: string): string[] {
    const st = useStav.getState();
    const el = elektrika;
    if (!el) return ['Nejdřív spusť simulaci (F5).'];
    if (id.startsWith('w:')) {
      const uzel = site?.vodice[id.slice(2)];
      if (!uzel) return [];
      const v = uzel === '0' ? 0 : el.napeti[uzel];
      return [`uzel ${uzel === '0' ? 'GND' : uzel}`, v === undefined ? '—' : formatujHodnotu(v, 'V', { cislic: 5 })];
    }
    if (id.startsWith('s:')) {
      const s = st.obvod?.soucastky.find((x) => `s:${x.ref}` === id);
      if (!s) return [];
      const va = s.piny[0] === '0' ? 0 : el.napeti[s.piny[0]];
      const vb = s.piny[1] === '0' ? 0 : el.napeti[s.piny[1]];
      const out = [s.ref];
      if (va !== undefined && vb !== undefined) out.push(`U = ${formatujHodnotu(va - vb, 'V', { cislic: 4 })}`);
      const i = el.proudy[s.ref];
      if (i !== undefined) out.push(`I = ${formatujHodnotu(i, 'A', { cislic: 4 })}`);
      if (i !== undefined && va !== undefined && vb !== undefined) out.push(`P = ${formatujHodnotu((va - vb) * i, 'W', { cislic: 4 })}`);
      return out;
    }
    return [];
  }

  const mysDolu = (e: React.PointerEvent) => {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      setTah({ typ: 'posun', sx: e.clientX, sy: e.clientY, px: posun.x, py: posun.y });
      (e.target as Element).setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const bod = naMrizku(e.clientX, e.clientY);
    if (nastroj.typ === 'vlozit' || nastroj.typ === 'blok') {
      vloz(bod);
      return;
    }
    if (nastroj.typ === 'vodic' || vodic) {
      klikVodice(bod, e.detail >= 2);
      stiskVodice.current = bod;
      return;
    }
    // ve výběru: stisk přímo na vývodu začne kreslit vodič (tažením nebo dalšími kliky)
    if (nastroj.typ === 'vyber' && !e.shiftKey) {
      const pin = pinUBodu(naMrizku(e.clientX, e.clientY, true));
      if (pin) {
        setVodic([pin]);
        stiskVodice.current = pin;
        return;
      }
    }
    if (nastroj.typ === 'navesti' || nastroj.typ === 'text') {
      setDotaz({ titulek: nastroj.typ === 'navesti' ? 'Jméno uzlu (návěští)' : 'Text poznámky', bod, druh: nastroj.typ });
      return;
    }
    const id = vybraneId(e.target as Element);
    if (nastroj.typ === 'sonda') {
      if (id) setSonda({ bod: naMrizku(e.clientX, e.clientY, true), text: textSondy(id) });
      else setSonda(undefined);
      return;
    }
    if (id) {
      let novy = vyber;
      if (e.shiftKey || e.ctrlKey || e.metaKey) novy = vyber.includes(id) ? vyber.filter((x) => x !== id) : [...vyber, id];
      else if (!vyber.includes(id)) novy = [id];
      set({ vyber: novy });
      setTah({ typ: 'presun', start: bod, puvodni: obvod, posunuto: false });
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    } else {
      if (!e.shiftKey) set({ vyber: [] });
      if (e.shiftKey) setTah({ typ: 'ramecek', a: naMrizku(e.clientX, e.clientY, true), b: naMrizku(e.clientX, e.clientY, true) });
      else setTah({ typ: 'posun', sx: e.clientX, sy: e.clientY, px: posun.x, py: posun.y });
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    }
  };

  const mysPohyb = (e: React.PointerEvent) => {
    const bod = naMrizku(e.clientX, e.clientY);
    if (!kurzor || kurzor.x !== bod.x || kurzor.y !== bod.y) setKurzor(bod);
    if (!tah) return;
    if (tah.typ === 'posun') set({ posun: { x: tah.px + e.clientX - tah.sx, y: tah.py + e.clientY - tah.sy } });
    else if (tah.typ === 'ramecek') setTah({ ...tah, b: naMrizku(e.clientX, e.clientY, true) });
    else if (tah.typ === 'presun') {
      const dx = bod.x - tah.start.x;
      const dy = bod.y - tah.start.y;
      if (!dx && !dy && !tah.posunuto) return;
      const v = useStav.getState().vyber;
      const n = posunVyber(structuredClone(tah.puvodni), v, dx, dy, defBloku);
      const a = aktualizujPiny(n, defBloku);
      const { site: s2, ...bez } = a;
      set({ obvod: bez, site: s2 });
      if (!tah.posunuto) setTah({ ...tah, posunuto: true });
    }
  };

  const mysNahoru = (e: React.PointerEvent) => {
    // tažení při kreslení vodiče: puštění jinde než stisk = další klik (roh nebo konec)
    const stisk = stiskVodice.current;
    stiskVodice.current = undefined;
    if (vodic && stisk && e.button === 0) {
      const bod = naMrizku(e.clientX, e.clientY);
      if (bod.x !== stisk.x || bod.y !== stisk.y) klikVodice(bod, false);
    }
    if (tah?.typ === 'presun' && tah.posunuto) {
      // zápis do historie: vrátit původní a provést změnu přes zmen()
      const konecny = useStav.getState().obvod!;
      set({ obvod: tah.puvodni });
      zmen(() => structuredClone(konecny));
    } else if (tah?.typ === 'ramecek') {
      const x1 = Math.min(tah.a.x, tah.b.x);
      const x2 = Math.max(tah.a.x, tah.b.x);
      const y1 = Math.min(tah.a.y, tah.b.y);
      const y2 = Math.max(tah.a.y, tah.b.y);
      const uvnitr = (p: Bod) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2;
      const ids: string[] = [];
      for (const s of obvod.soucastky) if (uvnitr(s.umisteni ?? { x: 0, y: 0 })) ids.push(`s:${s.ref}`);
      for (const b of obvod.bloky) if (uvnitr(b.umisteni ?? { x: 0, y: 0 })) ids.push(`b:${b.ref}`);
      for (const w of obvod.kresba?.vodice ?? []) if (w.body.every(uvnitr)) ids.push(`w:${w.id}`);
      for (const n of obvod.kresba?.navesti ?? []) if (uvnitr(n.bod)) ids.push(`n:${n.id}`);
      set({ vyber: [...new Set([...vyber, ...ids])] });
    }
    setTah(undefined);
    void e;
  };

  const kolecko = (e: React.WheelEvent) => {
    const r = ref.current!.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey || !e.shiftKey) {
      const f = Math.exp(-e.deltaY * 0.0015);
      const z = Math.max(0.2, Math.min(5, zoom * f));
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      set({ zoom: z, posun: { x: mx - ((mx - posun.x) * z) / zoom, y: my - ((my - posun.y) * z) / zoom } });
    } else set({ posun: { x: posun.x - e.deltaY, y: posun.y } });
  };

  const dvojklik = (e: React.MouseEvent) => {
    // cíl podle polohy: při zachycení ukazatele (tažení) je e.target celé plátno
    const id = vybraneId(document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element));
    if (id?.startsWith('s:') || id?.startsWith('n:') || id?.startsWith('t:')) {
      setPrejmenovat(id);
      return;
    }
    if (id?.startsWith('b:')) {
      const r = id.slice(2);
      set({ rozbalene: rozbalene.includes(r) ? rozbalene.filter((x) => x !== r) : [...rozbalene, r] });
    }
  };

  const podklad = predvolby?.podklad ?? 'milimetrovy';
  const velikost = 10 * zoom;
  const styl: React.CSSProperties =
    podklad === 'milimetrovy'
      ? { backgroundSize: `${velikost * 10}px ${velikost * 10}px,${velikost * 10}px ${velikost * 10}px,${velikost}px ${velikost}px,${velikost}px ${velikost}px`, backgroundPosition: `${posun.x}px ${posun.y}px` }
      : podklad === 'tecky'
        ? { backgroundSize: `${velikost}px ${velikost}px`, backgroundPosition: `${posun.x - velikost / 2}px ${posun.y - velikost / 2}px` }
        : {};

  const duch = (nastroj.typ === 'vlozit' || nastroj.typ === 'blok') && kurzor;
  const defDucha = nastroj.typ === 'blok' ? defBloku({ blok: nastroj.odkaz }) : undefined;

  return (
    <div ref={ref} className={`paper ${podklad} platno ${nastroj.typ}`} style={{ position: 'absolute', inset: 0, overflow: 'hidden', ...styl }} onPointerDown={mysDolu} onPointerMove={mysPohyb} onPointerUp={mysNahoru} onWheel={kolecko} onDoubleClick={dvojklik} onPointerLeave={() => setKurzor(undefined)} data-testid="platno">
      <svg width="100%" height="100%" role="img" aria-label={`Schéma: ${obvod.soucastky.length} součástek, ${obvod.bloky.length} bloků`} style={{ fontFamily: 'var(--font-ui)' }}>
        <g transform={`translate(${posun.x},${posun.y}) scale(${zoom})`}>
          <Schema obvod={obvod} site={site} elektrika={elektrika} vyber={vyber} rozbalene={vsechnyRozbalene} defBloku={defBloku} animace={predvolby?.animaceProudu !== false} />
          {vodic && kurzor && <polyline points={[...vodic, ...pravouhlaTrasa(vodic[vodic.length - 1], kurzor).slice(1)].map((b) => `${b.x * G},${b.y * G}`).join(' ')} fill="none" style={{ stroke: 'var(--accent)' }} strokeWidth={2} strokeDasharray="5 3" />}
          {nastroj.typ === 'vodic' && kurzor && <circle cx={kurzor.x * G} cy={kurzor.y * G} r={4} fill="none" style={{ stroke: 'var(--accent)' }} />}
          {duch && nastroj.typ === 'vlozit' && (
            <g opacity={0.55} transform={`translate(${kurzor.x * G},${kurzor.y * G}) rotate(${rotDuchu})`} pointerEvents="none">
              <Znacka typ={nastroj.soucastka} hodnoty={vychoziHodnoty(nastroj.soucastka)} orientace={{ rot: rotDuchu }} />
            </g>
          )}
          {duch && nastroj.typ === 'blok' && defDucha && (
            <g opacity={0.55} pointerEvents="none">
              <SymbolBloku b={{ ref: '?', blok: nastroj.odkaz, parametry: {}, piny: [], umisteni: { x: kurzor.x, y: kurzor.y, rot: rotDuchu } }} def={defDucha} vybran={false} rozbaleny={false} napeti={{}} vmax={1} defBloku={defBloku} />
            </g>
          )}
          {tah?.typ === 'ramecek' && <rect x={Math.min(tah.a.x, tah.b.x) * G} y={Math.min(tah.a.y, tah.b.y) * G} width={Math.abs(tah.a.x - tah.b.x) * G} height={Math.abs(tah.a.y - tah.b.y) * G} style={{ fill: 'var(--accent-soft)', stroke: 'var(--accent)' }} fillOpacity={0.4} strokeDasharray="4 3" />}
          {sonda && (
            <g transform={`translate(${sonda.bod.x * G + 12},${sonda.bod.y * G - 10})`} pointerEvents="none">
              <rect width={Math.max(...sonda.text.map((t) => t.length)) * 7 + 14} height={sonda.text.length * 15 + 8} rx={2} style={{ fill: 'var(--panel2)', stroke: 'var(--accent)' }} />
              {sonda.text.map((t, i) => (
                <text key={i} x={7} y={16 + i * 15} className="t" fontFamily="var(--font-mono)" fontSize={11.5} fontWeight={i === 0 ? 600 : 400}>
                  {t}
                </text>
              ))}
            </g>
          )}
        </g>
      </svg>
      {dotaz && (
        <Dialog
          titulek={dotaz.titulek}
          pole={[{ id: 'text', popis: dotaz.druh === 'navesti' ? 'Jméno' : 'Text', vychozi: '', napoveda: dotaz.druh === 'navesti' ? 'Návěští pojmenuje uzel, na kterém leží (špička musí být na vodiči nebo vývodu). Všechna místa se stejným jménem jsou spojená, i bez nakresleného vodiče. GND nebo 0 = zem.' : undefined }]}
          onZrusit={() => setDotaz(undefined)}
          onOk={(h) => {
            const t = h.text.trim();
            if (t) {
              zmen((o) => {
                o.kresba = o.kresba ?? { vodice: [], navesti: [] };
                const id = `${dotaz.druh === 'navesti' ? 'n' : 't'}${Date.now().toString(36)}`;
                if (dotaz.druh === 'navesti') o.kresba.navesti.push({ id, nazev: t, bod: dotaz.bod });
                else (o.kresba.texty = o.kresba.texty ?? []).push({ id, text: t, bod: dotaz.bod });
                return o;
              });
            }
            setDotaz(undefined);
          }}
        />
      )}
      {(vodic || nastroj.typ === 'vodic') && (
        <div className="mono" style={{ position: 'absolute', left: '50%', top: 8, transform: 'translateX(-50%)', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 4, padding: '3px 8px', fontSize: 11, color: 'var(--muted)', pointerEvents: 'none' }} data-testid="napoveda-vodice">
          {vodic ? 'klik = roh · klik na vývod nebo vodič = spoj · dvojklik / Enter = konec tady · Esc = zrušit' : 'klikni na začátek vodiče (vývod, vodič nebo volné místo)'}
        </div>
      )}
      {prejmenovat && <DialogPrejmenovani id={prejmenovat} obvod={obvod} onKonec={() => setPrejmenovat(undefined)} />}
    </div>
  );
}

/** Dvojklik na prvek schématu: přejmenování (port, návěští, text) nebo označení a hodnota součástky. */
function DialogPrejmenovani({ id, obvod, onKonec }: { id: string; obvod: Obvod; onKonec: () => void }) {
  const zmen = useStav((s) => s.zmen);
  const set = useStav((s) => s.set);
  const druh = id.slice(0, 2);
  const klic = id.slice(2);
  if (druh === 'n:' || druh === 't:') {
    const navesti = druh === 'n:';
    const prvek = navesti ? obvod.kresba?.navesti.find((n) => n.id === klic) : obvod.kresba?.texty?.find((t) => t.id === klic);
    if (!prvek) return null;
    const puvodni = navesti ? (prvek as { nazev: string }).nazev : (prvek as { text: string }).text;
    return (
      <Dialog
        titulek={navesti ? 'Přejmenovat návěští' : 'Upravit text'}
        pole={[{ id: 't', popis: navesti ? 'Jméno uzlu' : 'Text', vychozi: puvodni }]}
        onZrusit={onKonec}
        onOk={(h) => {
          const t = h.t.trim();
          if (t && t !== puvodni)
            zmen((o) => {
              if (navesti) o.kresba!.navesti.find((n) => n.id === klic)!.nazev = t;
              else o.kresba!.texty!.find((x) => x.id === klic)!.text = t;
              return o;
            });
          onKonec();
        }}
      />
    );
  }
  const s = obvod.soucastky.find((x) => x.ref === klic);
  if (!s) return null;
  const d = definice(s.typ);
  if (s.typ === 'zem') return null;
  const jePort = s.typ === 'port';
  const hlavni = d.hlavni ? d.parametry.find((p) => p.id === d.hlavni) : undefined;
  const pole = jePort
    ? [
        { id: 'nazev', popis: 'Jméno portu', vychozi: s.hodnoty.nazev ?? s.ref },
        { id: 'smer', popis: 'Směr', vychozi: s.hodnoty.smer ?? 'vstup', volby: ['vstup', 'vystup', 'obousmerny', 'napajeni', 'zem'].map((v) => ({ hodnota: v, popis: v })) },
      ]
    : [{ id: 'ref', popis: 'Označení', vychozi: s.ref }, ...(hlavni ? [{ id: 'hodnota', popis: hlavni.nazev, vychozi: s.hodnoty[hlavni.id] ?? hlavni.vychozi }] : [])];
  const obsazene = (n: string) => n !== s.ref && (obvod.soucastky.some((y) => y.ref === n) || obvod.bloky.some((y) => y.ref === n));
  return (
    <Dialog
      titulek={jePort ? 'Port' : `${d.nazev} ${s.ref}`}
      pole={pole}
      onZrusit={onKonec}
      onOk={(h) => {
        let novyRef = s.ref;
        zmen((o) => {
          const x = o.soucastky.find((y) => y.ref === s.ref)!;
          if (jePort) {
            const n = h.nazev.trim();
            if (n) {
              x.hodnoty.nazev = n;
              if (!obsazene(n)) x.ref = novyRef = n;
            }
            x.hodnoty.smer = h.smer;
          } else {
            const n = h.ref.trim();
            if (n && !obsazene(n)) x.ref = novyRef = n;
            if (hlavni && h.hodnota.trim()) x.hodnoty[hlavni.id] = h.hodnota.trim();
          }
          return o;
        });
        set({ vyber: [`s:${novyRef}`] });
        onKonec();
      }}
    />
  );
}
