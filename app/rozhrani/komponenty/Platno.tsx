/**
 * Plátno schématu: kreslení součástek, bloků, vodičů a návěští, výběr, přesun, vkládání,
 * kreslení vodičů, barvení napětím a animace proudu.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { G, Znacka } from '../symboly';
import { pridejDoGrafu, panelyObvodu } from '../grafy';
import { useStav } from '../stav';
import { polohyPinuSoucastky, polohyPinuBloku, symbolBloku, pravouhlaTrasa, aktualizujPiny, transformuj, type OdvozeneSite } from '../../jadro/geometrie';
import { definice, vychoziHodnoty, dalsiRef, vychoziMinusZem } from '../../jadro/soucastky';
import { formatujHodnotu, zkusParsovat } from '../../jadro/jednotky';
import { proudyVodicu } from '../proudy';
import { VYCHOZI_ZOBRAZENI_SOUCASTKY, VYCHOZI_ZOBRAZENI_SYMBOLU, type Blok, type Bod, type InstanceBloku, type Obvod, type Otoceni, type Soucastka, type Vodic, type ZobrazeniSoucastky } from '../../jadro/model';
import { Dialog } from './Dialog';
import { KresbaSymbolu } from './KresbaSymbolu';
import { dosadParametry } from '../../jadro/bloky';
import { vyhodnotVeliciny, vstupInstance, sipkyNaZnacce, formatujVelicinu } from '../../jadro/veliciny';
import { ID_IDEALNI, blokVarianty, vyberVariantu, variantyBloku, stitekVarianty } from '../../jadro/varianty';
import { jmenaUzlu, zobrazUzel } from '../../jadro/uzly';
import type { Fazor } from '../../jadro/sipky';
import { useHodnotySipek, SipkaSchematu, PanelSchematu, VYCHOZI_NASTAVENI, napetiMeziUzly, Zamek, type NastaveniVelicin } from './Veliciny';
import { uzelVBode } from '../../jadro/sipky';
import { zjednodus, srovnejSchody, posunUsek, posunRoh, nejblizsiUsek, nejblizsiRoh } from '../../jadro/vodice';
import { zmenVelikostRamecku, obnovSymbolRamecku } from '../../jadro/ohraniceni';

export interface Elektrika {
  napeti: Record<string, number>;
  proudy: Record<string, number>;
  /** napětí uzlů uvnitř bloků: ref bloku → uzel → napětí */
  bloky?: Record<string, Record<string, number>>;
  /** proud tekoucí do portů bloků (podle pořadí portů); undefined = neznámý */
  portyBloku?: Record<string, Array<number | undefined>>;
  /** proudy součástek uvnitř bloků: ref bloku → ref vnitřní součástky → proud */
  proudyBloku?: Record<string, Record<string, number>>;
  logika?: boolean;
  /** ustálené fázory z AC analýzy na jedné frekvenci (pro šipky a panely) */
  ac?: { f: number; napeti: Record<string, Fazor>; proudy: Record<string, Fazor> };
  /** hodnoty jsou okamžité (přechodový děj v čase t) */
  okamzite?: boolean;
}

const rotace = (r?: Otoceni) => r ?? 0;

/** Součástky bez textu v těle: tečky proudu jdou přímo přes značku. Ostatní (zdroje, přístroje) je skryjí pod tělem. */
const PRES_TELO = new Set(['rezistor', 'kondenzator', 'civka', 'spinac', 'dioda', 'zenerova_dioda', 'led']);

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

/** Tělo značky, které přesahuje okolí vývodů (v dílcích, neotočené): x1, y1, x2, y2. */
const TELO: Record<string, [number, number, number, number]> = {
  zdroj_lab: [-1.8, -1.4, 1.8, 1.4],
  generator: [-1.6, -1.8, 1.6, 1.4],
  voltmetr: [-1.4, -1.4, 1.4, 1.4],
  ampermetr: [-1.4, -1.4, 1.4, 1.4],
  sonda_osc: [-1.4, -1.4, 1.4, 1.4],
  zdroj_napeti: [-2.2, -2.4, 1.2, 1.2],
  zdroj_proudu: [-1.2, -1.2, 2.1, 1.2],
  oz: [-2.8, -3, 3, 3],
  klopny_d: [-2.8, -2.2, 2.8, 2.2],
  led: [-1, -2.4, 1.7, 1],
};

/** Ohraničení součástky (pro výběr rámečkem a umístění popisku) v dílcích. */
export function obrys(s: Soucastka): { x1: number; y1: number; x2: number; y2: number } {
  const pp = polohyPinuSoucastky(s);
  const u = s.umisteni ?? { x: 0, y: 0 };
  const xs = [...pp.map((p) => p.x), u.x];
  const ys = [...pp.map((p) => p.y), u.y];
  const okraj = 1.5;
  let o = { x1: Math.min(...xs) - okraj, y1: Math.min(...ys) - okraj, x2: Math.max(...xs) + okraj, y2: Math.max(...ys) + okraj };
  const t = TELO[s.typ];
  if (t) {
    const rohy = [transformuj({ x: t[0], y: t[1] }, u), transformuj({ x: t[2], y: t[3] }, u)];
    const m = 0.4;
    o = {
      x1: Math.min(o.x1, u.x + Math.min(rohy[0].x, rohy[1].x) - m),
      y1: Math.min(o.y1, u.y + Math.min(rohy[0].y, rohy[1].y) - m),
      x2: Math.max(o.x2, u.x + Math.max(rohy[0].x, rohy[1].x) + m),
      y2: Math.max(o.y2, u.y + Math.max(rohy[0].y, rohy[1].y) + m),
    };
  }
  return o;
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
  /** jak ukazovat hodnoty šipek a panelů */
  nastaveni?: NastaveniVelicin;
  /** výchozí zobrazení popisků (z předvoleb) */
  zobrazeniPopisku?: ZobrazeniPopisku;
  /** plátno editoru: panely mají ovladače (posuvníky zdroje) */
  interaktivni?: boolean;
  /** rámeček bloku (vnitřek bloku z ohraničení): porty na hraně se kreslí jako vývody IO */
  ramecek?: { sirka?: number; vyska?: number };
  /** návěští na uzlu portu: skrýt (rozbalený blok) nebo ztlumit (editor bloku) */
  navestiPortu?: 'skryt' | 'ztlumit';
  /** další piny se známým proudem do vodiče (porty uvnitř rozbaleného bloku) */
  pinyNavic?: Array<{ bod: Bod; i?: number }>;
}

/** Leží port na hraně rámečku? Vrací stranu, nebo undefined. */
function portNaHrane(b: Bod, r?: { sirka?: number; vyska?: number }): 'vlevo' | 'vpravo' | 'nahore' | 'dole' | undefined {
  if (!r?.sirka || !r?.vyska) return undefined;
  const s = r.sirka / 2;
  const v = r.vyska / 2;
  const e = 0.01;
  if (Math.abs(b.x + s) < e && Math.abs(b.y) <= v + e) return 'vlevo';
  if (Math.abs(b.x - s) < e && Math.abs(b.y) <= v + e) return 'vpravo';
  if (Math.abs(b.y + v) < e && Math.abs(b.x) <= s + e) return 'nahore';
  if (Math.abs(b.y - v) < e && Math.abs(b.x) <= s + e) return 'dole';
  return undefined;
}

/** Port rámečkového bloku: čtvereček na hraně, jméno uvnitř rámečku (jako vývod IO). */
function VyvodRamecku({ x, y, strana, nazev, zem, odsad = 0 }: { x: number; y: number; strana: 'vlevo' | 'vpravo' | 'nahore' | 'dole'; nazev: string; zem: boolean; odsad?: number }) {
  const t = { vlevo: { dx: 8, dy: 3.5 + odsad, a: 'start' }, vpravo: { dx: -8, dy: 3.5 + odsad, a: 'end' }, nahore: { dx: 0, dy: 15, a: 'middle' }, dole: { dx: 0, dy: -8, a: 'middle' } }[strana];
  return (
    <g data-vyvod-ramecku={nazev}>
      <rect x={x - 3.5} y={y - 3.5} width={7} height={7} style={{ fill: 'var(--bg)', stroke: 'var(--ink)' }} strokeWidth={1.4} />
      <text x={x + t.dx} y={y + t.dy} textAnchor={t.a as 'start'} className="t" fontFamily="var(--font-mono)" fontSize={10.5} fontWeight={600}>
        {nazev}
        {zem && <tspan className="m" fontWeight={400}>{' ⏚'}</tspan>}
      </text>
    </g>
  );
}

export interface ZobrazeniPopisku {
  soucastky: Required<ZobrazeniSoucastky>;
  spojnice: 'vzdy' | 'vyber' | 'nikdy';
}

export const VYCHOZI_ZOBRAZENI_POPISKU: ZobrazeniPopisku = { soucastky: VYCHOZI_ZOBRAZENI_SOUCASTKY, spojnice: 'vyber' };

/** Vykreslení schématu do SVG (bez interakce). Používá ho plátno, karta bloku i náhledy. */
export function Schema({ obvod, site, elektrika, vyber = [], rozbalene = [], defBloku, animace = true, vnoreny, nastaveni = VYCHOZI_NASTAVENI, zobrazeniPopisku = VYCHOZI_ZOBRAZENI_POPISKU, interaktivni, ramecek, navestiPortu, pinyNavic }: PropsSchema) {
  const nazvyUzlu = useMemo(() => jmenaUzlu(obvod.soucastky, obvod.bloky), [obvod.soucastky, obvod.bloky]);
  const hodnotySipek = useHodnotySipek({ obvod, site, elektrika, nastaveni, defBloku });
  const sPanelem = new Set((obvod.kresba?.panely ?? []).map((p) => p.ref));
  const napeti = elektrika?.napeti ?? {};
  const vmax = Math.max(1e-12, ...Object.values(napeti).filter(Number.isFinite).map(Math.abs));
  const uzelVodice = (w: Vodic) => site?.vodice[w.id];
  const nap = (uzel: string | undefined) => (uzel === undefined ? undefined : uzel === '0' ? 0 : napeti[uzel]);
  const pinyBloku = useMemo(() => obvod.bloky.flatMap((b): Array<{ bod: Bod; i?: number }> => {
    const d = defBloku(b);
    return d ? polohyPinuBloku(b, d).map((bod, i) => ({ bod, i: elektrika?.portyBloku?.[b.ref]?.[i] })) : [];
  }).concat(pinyNavic ?? []), [obvod.bloky, defBloku, elektrika, pinyNavic]);
  // uzly portů (návěští na nich jen opakují jméno portu)
  const uzlyPortu = useMemo(() => new Set(navestiPortu ? obvod.soucastky.filter((s) => s.typ === 'port').map((s) => s.piny[0]).filter(Boolean) : []), [obvod.soucastky, navestiPortu]);
  const toky = useMemo(() => (elektrika && animace ? proudyVodicu(obvod, elektrika.proudy, pinyBloku) : []), [obvod, elektrika, animace, pinyBloku]);
  // proud skrz dvoupólové součástky: tečky pokračují z vodiče přes součástku dál
  const tokySoucastek = useMemo(() => {
    if (!elektrika || !animace) return [];
    const out: Array<{ a: Bod; b: Bod; i: number; nahore: boolean }> = [];
    for (const s of obvod.soucastky) {
      const i = elektrika.proudy[s.ref];
      if (i === undefined || !Number.isFinite(i) || !s.umisteni) continue;
      let pp: Bod[];
      try {
        pp = polohyPinuSoucastky(s);
      } catch {
        continue;
      }
      if (pp.length !== 2) continue;
      out.push({ a: pp[0], b: pp[1], i, nahore: PRES_TELO.has(s.typ) });
    }
    return out;
  }, [obvod.soucastky, elektrika, animace]);
  const imax = Math.max(1e-15, ...toky.map((t) => Math.abs(t.i)), ...tokySoucastek.map((t) => Math.abs(t.i)));
  const prah = imax * 1e-3;
  const tecky = (seznam: Array<{ a: Bod; b: Bod; i: number }>, klic: string) =>
    seznam
      .filter((t) => Math.abs(t.i) > prah)
      .map((t, i) => {
        const [a, b] = t.i > 0 ? [t.a, t.b] : [t.b, t.a];
        const rel = Math.abs(t.i) / imax;
        return <path key={`${klic}${i}`} className="flow" d={`M${a.x * G} ${a.y * G}L${b.x * G} ${b.y * G}`} strokeWidth={3.5} style={{ animationDuration: `${(0.5 / Math.max(0.08, rel)).toFixed(2)}s` }} />;
      });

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
      {/* animace proudu: vodiče a (pod značkou) součástky s textem v těle – tečky zajdou za tělo a vyjdou na druhé straně */}
      {animace && tecky(toky, 'w')}
      {animace && <g data-testid="tok-pod-znackou">{tecky(tokySoucastek.filter((t) => !t.nahore), 's')}</g>}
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
        const zob = { ...zobrazeniPopisku.soucastky, ...(s.zobrazeni ?? {}) };
        const pxp = (s.posunPopisku?.x ?? 0) * G;
        const pyp = (s.posunPopisku?.y ?? 0) * G;
        const tx = (vodorovnaZnacka ? u.x * G : (o.x2 + 0.3) * G) + pxp;
        const ty = (vodorovnaZnacka ? (o.y1 - 0.2) * G : u.y * G - 2) + pyp;
        const prouds = elektrika?.proudy[s.ref];
        const napetiSouc = pp.length === 2 ? (nap(s.piny[0]) ?? NaN) - (nap(s.piny[1]) ?? NaN) : NaN;
        // řádky popisku podle nastavení součástky (nebo předvoleb)
        const hlavniRadek = [zob.nazev ? s.ref : '', zob.hodnota ? popisek(s) : ''];
        const dalsi: Array<{ text: string; barva?: string; test: string }> = [];
        if (!vnoreny && zob.proud && prouds !== undefined && Number.isFinite(prouds) && Math.abs(prouds) > 1e-15) dalsi.push({ text: formatujHodnotu(Math.abs(prouds), 'A', { cislic: 3 }), barva: 'var(--current)', test: 'proud' });
        if (!vnoreny && zob.napeti && Number.isFinite(napetiSouc)) dalsi.push({ text: `U ${formatujHodnotu(napetiSouc, 'V', { cislic: 3 })}`, barva: 'var(--accent)', test: 'napeti' });
        const maPopisek = hlavniRadek.some(Boolean) || dalsi.length > 0;
        const udajX = (o.x2 + 0.5 + (s.posunUdaje?.x ?? 0)) * G;
        const udajY = u.y * G + 6 + (s.posunUdaje?.y ?? 0) * G;
        const tahPopisku = s.zamcenePopisky ? undefined : 'move';
        return (
          <g key={s.ref} data-ref={s.ref} className="prvek">
            {vybran && <rect x={o.x1 * G} y={o.y1 * G} width={(o.x2 - o.x1) * G} height={(o.y2 - o.y1) * G} fill="none" style={{ stroke: 'var(--accent)' }} strokeDasharray="4 3" strokeWidth={1.2} rx={2} />}
            <rect x={o.x1 * G} y={o.y1 * G} width={(o.x2 - o.x1) * G} height={(o.y2 - o.y1) * G} fill="transparent" className="zasah" />
            {(() => {
              const strana = s.typ === 'port' ? portNaHrane(u, ramecek) : undefined;
              if (strana) {
                // protější vývody ve stejné výšce, jejichž jména by se v úzkém rámečku překryla: vlevo nad, vpravo pod
                const delka = (n: string, zem: boolean) => (n.length + (zem ? 2 : 0)) * 6.6 + 8;
                const naproti = strana === 'vlevo' || strana === 'vpravo' ? obvod.soucastky.find((q) => q !== s && q.typ === 'port' && q.umisteni && q.umisteni.y === u.y && portNaHrane(q.umisteni, ramecek) === (strana === 'vlevo' ? 'vpravo' : 'vlevo')) : undefined;
                const tesno = naproti && delka(s.hodnoty.nazev ?? s.ref, s.hodnoty.smer === 'zem') + delka(naproti.hodnoty.nazev ?? naproti.ref, naproti.hodnoty.smer === 'zem') > (ramecek?.sirka ?? 0) * G;
                return <VyvodRamecku x={u.x * G} y={u.y * G} strana={strana} nazev={s.hodnoty.nazev ?? s.ref} zem={s.hodnoty.smer === 'zem'} odsad={tesno ? (strana === 'vlevo' ? -9 : 9) : 0} />;
              }
              return (
                <g transform={`translate(${u.x * G},${u.y * G}) rotate(${rotace(u.rot)}) scale(${u.zrcadlo ? -1 : 1},1)`}>
                  <Znacka typ={s.typ} hodnoty={s.hodnoty} orientace={{ rot: rotace(u.rot), zrcadlo: u.zrcadlo }} />
                </g>
              );
            })()}
            {s.typ !== 'zem' && s.typ !== 'port' && maPopisek && (
              <text x={tx} y={ty} textAnchor={vodorovnaZnacka ? 'middle' : 'start'} fontFamily="var(--font-mono)" fontSize={11} data-tah="popisek" data-testid={`popisek-${s.ref}`} style={{ cursor: tahPopisku }}>
                {hlavniRadek[0] && (
                  <tspan className="t" fontWeight={600}>
                    {hlavniRadek[0]}
                  </tspan>
                )}
                {hlavniRadek[1] && (!vodorovnaZnacka && hlavniRadek[0] ? <tspan x={tx} dy={13} className="m">{hlavniRadek[1]}</tspan> : <tspan className="m">{hlavniRadek[0] ? ' ' : ''}{hlavniRadek[1]}</tspan>)}
                {dalsi.map((r, i) => (
                  <tspan key={r.test} x={tx} dy={i === 0 && !hlavniRadek.some(Boolean) ? 0 : 13} style={{ fill: r.barva }} fontSize={10.5} data-testid={`popisek-${s.ref}-${r.test}`}>
                    {r.text}
                  </tspan>
                ))}
              </text>
            )}
            {vybran && s.zamcenePopisky && <Zamek x={tx - 12} y={ty - 2} />}
            {s.hodnoty.minusZem === 'ano' && pp[1] && (
              <text x={pp[1].x * G + 5} y={pp[1].y * G + 12} className="m" fontFamily="var(--font-mono)" fontSize={9.5} data-testid={`minus-zem-${s.ref}`}>
                ⏚ GND
              </text>
            )}
            {pp.map((p, i) => {
              const uz = s.piny[i];
              const v = uz ? nap(uz) : undefined;
              return <rect key={i} x={p.x * G - 2.5} y={p.y * G - 2.5} width={5} height={5} style={{ fill: v !== undefined ? barvaNapeti(v, vmax) : 'var(--wire0)' }} opacity={uz ? 0.9 : 0.5} />;
            })}
            {(s.typ === 'voltmetr' || s.typ === 'ampermetr') && elektrika && !vnoreny && !sPanelem.has(s.ref) && (() => {
              const hodn = s.typ === 'voltmetr' ? (nap(s.piny[0]) ?? NaN) - (nap(s.piny[1]) ?? NaN) : (prouds ?? NaN);
              return (
                <g transform={`translate(${udajX},${udajY})`} data-tah="udaj" data-testid={`udaj-box-${s.ref}`} style={{ cursor: tahPopisku }}>
                  {s.posunUdaje && vybran && <path d={`M0 0L${(o.x2 - 0.2) * G - udajX} ${u.y * G - udajY}`} style={{ stroke: 'var(--muted)' }} strokeWidth={0.8} strokeDasharray="2 2" pointerEvents="none" />}
                  <rect width={104} height={38} className="blk" strokeWidth={1} />
                  <text x={8} y={14} className="m" fontFamily="var(--font-mono)" fontSize={9.5}>
                    {s.ref} · DC
                  </text>
                  <text x={8} y={31} className="t" fontFamily="var(--font-mono)" fontSize={15} fontWeight={600} data-testid={`udaj-${s.ref}`}>
                    {Number.isFinite(hodn) ? formatujHodnotu(hodn, s.typ === 'voltmetr' ? 'V' : 'A', { cislic: 4 }) : '—'}
                  </text>
                  {s.zamcenePopisky && <Zamek x={92} y={12} />}
                </g>
              );
            })()}
          </g>
        );
      })}
      {/* proud přímo skrz jednoduché součástky (rezistor, kondenzátor…) – nad značkou */}
      {animace && <g data-testid="tok-skrz">{tecky(tokySoucastek.filter((t) => t.nahore), 'p')}</g>}
      {/* bloky */}
      {obvod.bloky.map((b) => (
        <SymbolBloku key={b.ref} b={b} def={defBloku(b)} vybran={vyber.includes(`b:${b.ref}`)} rozbaleny={rozbalene.includes(b.ref)} napeti={napeti} vmax={vmax} vnitrni={elektrika?.bloky?.[b.ref]} proudyVnitrni={animace ? elektrika?.proudyBloku?.[b.ref] : undefined} proudyPortu={elektrika?.portyBloku?.[b.ref]} defBloku={defBloku} />
      ))}
      {/* návěští */}
      {(obvod.kresba?.navesti ?? []).map((n) => {
        const vybran = vyber.includes(`n:${n.id}`);
        const uzel = uzelVBode(obvod, site, n.bod, defBloku) ?? (/^(0|gnd)$/i.test(n.nazev) ? '0' : n.nazev.replace(/[^A-Za-z0-9_]/g, '_'));
        const naPortu = uzlyPortu.has(uzel);
        if (naPortu && navestiPortu === 'skryt') return null;
        const v = nap(uzel);
        const zobr = n.zobrazeni ?? { druh: 'proti_gnd' as const };
        // hodnota popisku: nic, napětí proti GND, nebo proti zvolenému uzlu (U_AB)
        let hodnota = '';
        if (!vnoreny && elektrika && zobr.druh !== 'jmeno') {
          const druhy = zobr.druh === 'proti_uzlu' ? zobr.uzel : '0';
          if (druhy) {
            const h = napetiMeziUzly(uzel, druhy, elektrika, nastaveni, { zobrazeni: zobr.zobrazeniAC, rezim: zobr.rezim });
            hodnota = h.cislo !== undefined && !Number.isFinite(h.cislo) ? '' : zobr.druh === 'proti_uzlu' ? `U(${zobrazUzel(druhy, nazvyUzlu)}) = ${h.text}` : h.text;
          }
        }
        const sirka = n.nazev.length * 7 + 4;
        // popisek leží kousek vpravo nad bodem uzlu; odtažený popisek je s bodem spojený tenkou čarou
        const px = (n.bod.x + (n.posun?.x ?? 0)) * G + 6;
        const py = (n.bod.y + (n.posun?.y ?? 0)) * G - 6;
        const spojnice = n.spojnice ?? zobrazeniPopisku.spojnice;
        const ukazSpojnici = !n.posun || spojnice === 'vzdy' || (spojnice === 'vyber' && vybran);
        const barva = barvaNapeti(v, vmax);
        return (
          <g key={n.id} data-navesti={n.id} className="prvek" opacity={naPortu ? 0.35 : undefined}>
            {ukazSpojnici && <path data-spojnice="" d={`M${n.bod.x * G} ${n.bod.y * G}L${px} ${py}`} style={{ stroke: barva }} strokeWidth={1} strokeDasharray={n.posun ? '2 2' : undefined} pointerEvents="none" />}
            <circle cx={n.bod.x * G} cy={n.bod.y * G} r={2.8} style={{ fill: barva }} />
            {/* jméno nad krátkou čarou (podtržení), celé jde odtáhnout */}
            <rect data-popisek="" x={px - 2} y={py - 14} width={sirka + 4 + (hodnota ? hodnota.length * 6.4 + 8 : 0)} height={17} fill="transparent" className="zasah" style={{ cursor: n.zamceno ? undefined : 'move', stroke: vybran ? 'var(--accent)' : 'none' }} strokeDasharray="3 2" rx={2} />
            <path data-popisek="" d={`M${px} ${py}h${sirka}`} style={{ stroke: vybran ? 'var(--accent)' : barva }} strokeWidth={vybran ? 2 : 1.4} pointerEvents="none" />
            <text data-popisek="" x={px + 2} y={py - 3.5} className="t" fontFamily="var(--font-mono)" fontSize={11} fontWeight={600} style={{ cursor: n.zamceno ? undefined : 'move' }}>
              {n.nazev}
            </text>
            {hodnota && (
              <text data-popisek="" x={px + sirka + 8} y={py - 3.5} className="m" fontFamily="var(--font-mono)" fontSize={10.5} data-testid={`hodnota-uzlu-${n.id}`}>
                {hodnota}
              </text>
            )}
            {n.zamceno && vybran && <Zamek x={px - 12} y={py - 4} />}
          </g>
        );
      })}
      {/* šipky napětí a proudu */}
      {!vnoreny && (obvod.kresba?.sipky ?? []).map((s) => <SipkaSchematu key={s.id} s={s} h={hodnotySipek[s.id]} vybrana={vyber.includes(`a:${s.id}`)} />)}
      {/* panely přístrojů */}
      {!vnoreny && (obvod.kresba?.panely ?? []).map((p) => <PanelSchematu key={p.id} id={p.id} refSoucastky={p.ref} bod={p.bod} obvod={obvod} elektrika={elektrika} nastaveni={nastaveni} vybrany={vyber.includes(`p:${p.id}`)} zamceno={p.zamceno} interaktivni={interaktivni} />)}
      {/* texty */}
      {(obvod.kresba?.texty ?? []).map((t) => (
        <text key={t.id} data-text={t.id} x={t.bod.x * G} y={t.bod.y * G} className="t prvek" fontSize={12} style={{ outline: vyber.includes(`t:${t.id}`) ? '1px dashed var(--accent)' : undefined }}>
          {t.text}
        </text>
      ))}
    </g>
  );
}

function SymbolBloku({ b, def: defZaklad, vybran, rozbaleny, napeti, vmax, vnitrni, proudyVnitrni, proudyPortu, defBloku }: { b: InstanceBloku; def?: Blok; vybran: boolean; rozbaleny: boolean; napeti: Record<string, number>; vmax: number; vnitrni?: Record<string, number>; proudyVnitrni?: Record<string, number>; proudyPortu?: Array<number | undefined>; defBloku: PropsSchema['defBloku'] }) {
  const uroven = useStav((s) => s.uroven);
  // varianta vnitřku podle instance nebo globálního přepínače (chyba 53)
  const idVarianty = defZaklad ? vyberVariantu(defZaklad, b, uroven) : ID_IDEALNI;
  const def = defZaklad ? blokVarianty(defZaklad, idVarianty) : undefined;
  const popisVarianty = defZaklad?.varianty?.length ? variantyBloku(defZaklad).find((v) => v.id === idVarianty) : undefined;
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
  const zob = { ...VYCHOZI_ZOBRAZENI_SYMBOLU, ...(def.symbol?.zobrazit ?? {}) };
  const parametry = zob.parametry ? def.parametry.filter((p) => !p.vyraz).slice(0, 3) : [];
  const hlavicka = !rozbaleny ? zob.nazev || zob.oznaceni : true;
  let vnitrek: ReactNode = null;
  const naMiste = rozbaleny && !!def.symbol?.ramecek;
  // elektrika vnitřku: napětí uzlů a proudy součástek; porty přivádějí proud zvenku (tečky běží i uvnitř)
  const elVnitrku = vnitrni ? { napeti: vnitrni, proudy: proudyVnitrni ?? {} } : undefined;
  const animVnitrku = !!proudyVnitrni;
  const pinyPortu = (v: Blok['vnitrek']) =>
    proudyVnitrni
      ? def.porty.flatMap((port, i) => {
          const p = v.soucastky.find((s) => s.typ === 'port' && (s.hodnoty.nazev ?? s.ref) === port.id && s.umisteni);
          const ip = proudyPortu?.[i];
          return p ? [{ bod: { x: p.umisteni!.x, y: p.umisteni!.y }, i: ip === undefined ? undefined : -ip }] : [];
        })
      : undefined;
  if (naMiste) {
    // blok z ohraničení: vnitřek ve stejných souřadnicích jako značka (střed = 0,0), měřítko 1:1
    const a = aktualizujPiny(dosadParametry(def.vnitrek, def, b.parametry), defBloku);
    vnitrek = (
      <g data-testid={`vnitrek-${b.ref}`}>
        <Schema obvod={a} site={a.site} elektrika={elVnitrku} defBloku={defBloku} animace={animVnitrku} vnoreny ramecek={def.symbol} navestiPortu="skryt" pinyNavic={pinyPortu(a)} />
      </g>
    );
  } else if (rozbaleny) {
    const v = dosadParametry(def.vnitrek, def, b.parametry);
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
          <Schema obvod={a} site={a.site} elektrika={elVnitrku} defBloku={defBloku} animace={animVnitrku} vnoreny navestiPortu="skryt" pinyNavic={pinyPortu(a)} />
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
        <rect x={-w / 2} y={-h / 2} width={w} height={h} className={naMiste ? 'zasah' : 'blk'} fill={naMiste ? 'transparent' : undefined} style={{ stroke: vybran ? 'var(--accent)' : 'var(--ink)' }} strokeWidth={vybran ? 2.5 : 1.5} strokeDasharray={rozbaleny ? '6 4' : undefined} />
        {!naMiste && hlavicka && <path d={`M${-w / 2} ${-h / 2 + 18}h${w}`} className="ink" strokeWidth={1} />}
        {!rozbaleny && def.symbol?.kresba && <KresbaSymbolu kresba={def.symbol.kresba} vzorce={def.vzorce} />}
        {!rozbaleny && <ZiveVeliciny b={b} def={def} sym={sym} napeti={napeti} proudyPortu={proudyPortu} vnitrni={vnitrni} defBloku={defBloku} />}
        {hlavicka && <text x={-w / 2 + (naMiste ? 0 : 6)} y={naMiste ? -h / 2 - 5 : -h / 2 + 13} fontFamily="var(--font-mono)" fontSize={11}>
          {(rozbaleny || zob.oznaceni) && <tspan className="t" fontWeight={600}>
            {b.ref}
          </tspan>}
          {(rozbaleny || zob.nazev) && <tspan className="m" fontSize={9.5} letterSpacing={0.8}>
            {(rozbaleny || zob.oznaceni) ? '  ' : ''}
            {naMiste ? def.nazev.toUpperCase() : (() => { const n = Math.max(4, Math.floor((w - 12 - (b.ref.length + 2) * 6.6 - 34) / 6.6)); const t = def.nazev.toUpperCase(); return t.length > n ? t.slice(0, n - 1) + "…" : t; })()}
          </tspan>}
          {naMiste && (
            <tspan className="m" fontSize={9.5}>
              {'  '}
              {b.blok.verze === 'koncept' ? 'koncept' : `v${b.blok.verze}`}
            </tspan>
          )}
        </text>}
        {vnitrek}
        {!rozbaleny &&
          rozmistiParametry(parametry.map((p) => `${p.id} ${b.parametry[p.id] ?? p.vychozi}`), sym, w, h, !naMiste && zob.porty, hlavicka).map((r) => (
            <text key={r.text} x={0} textAnchor="middle" y={r.y} className="m" fontFamily="var(--font-mono)" fontSize={10.5}>
              {r.text}
            </text>
          ))}
        {!naMiste && (rozbaleny || zob.porty) && sym.porty.map(({ port, bod, strana }) => {
          // popisek nahoře/dole: celý uvnitř krabičky (chyba 63: „GND_2“ oříznutý u okraje)
          const tw = port.id.length * 5.8;
          const x = strana === 'vlevo' ? -w / 2 + 4 : strana === 'vpravo' ? w / 2 - 4 : Math.max(-w / 2 + 4 + tw / 2, Math.min(w / 2 - 4 - tw / 2, bod.x * G));
          return (
            <text key={port.id} x={x} y={strana === 'nahore' ? -h / 2 + 30 : strana === 'dole' ? h / 2 - 4 : bod.y * G + 3.5} textAnchor={strana === 'vlevo' ? 'start' : strana === 'vpravo' ? 'end' : 'middle'} className="m" fontFamily="var(--font-mono)" fontSize={9.5}>
              <title>{port.popis ? `${port.id}: ${port.popis}` : port.id}</title>
              {!rozbaleny || strana === 'vlevo' || strana === 'vpravo' ? port.id : ''}
            </text>
          );
        })}
        {popisVarianty && (
          <g data-testid={`varianta-${b.ref}`}>
            <title>{`Varianta: ${popisVarianty.nazev}${b.varianta && b.varianta !== 'auto' ? ' (pevná)' : ' (podle přepínače modelů)'}`}</title>
            <rect x={w / 2 - 17} y={h / 2 - 15} width={14} height={12} rx={2} style={{ fill: 'var(--accent-soft)', stroke: 'var(--accent)' }} strokeWidth={0.8} />
            <text x={w / 2 - 10} y={h / 2 - 6} textAnchor="middle" fontFamily="var(--font-mono)" fontSize={8.5} fontWeight={700} style={{ fill: 'var(--accent)' }}>
              {stitekVarianty(popisVarianty.druh)}
            </text>
          </g>
        )}
        {!naMiste && (rozbaleny || (zob.verze && hlavicka)) && (
          <text x={w / 2 - 6} y={-h / 2 + 13} textAnchor="end" className="m" fontFamily="var(--font-mono)" fontSize={9.5}>
            {b.blok.verze === 'koncept' ? 'koncept' : `v${b.blok.verze}`}
          </text>
        )}
      </g>
      {pp.map((p, i) => {
        const uz = b.piny[i];
        const v = uz === '0' ? 0 : uz ? napeti[uz] : undefined;
        return <rect key={i} x={p.x * G - 4} y={p.y * G - 4} width={8} height={8} style={{ fill: barvaNapeti(v, vmax) }} />;
      })}
    </g>
  );
}

/**
 * Řádky parametrů na značce bloku tak, aby se nepřekrývaly s popisky vývodů (chyba 63):
 * zespodu nahoru, řádek, který by kolidoval s popiskem portu, se posune výš; co se nevejde, vynechá.
 */
function rozmistiParametry(texty: string[], sym: ReturnType<typeof symbolBloku>, w: number, h: number, sPopiskyPortu: boolean, hlavicka: boolean): Array<{ text: string; y: number }> {
  const SIRKA = 6.3;
  const prekazky: Array<{ x1: number; x2: number; y: number }> = [];
  if (sPopiskyPortu) {
    for (const { port, bod, strana } of sym.porty) {
      const tw = port.id.length * 5.8;
      if (strana === 'vlevo') prekazky.push({ x1: -w / 2 + 2, x2: -w / 2 + 6 + tw, y: bod.y * G });
      else if (strana === 'vpravo') prekazky.push({ x1: w / 2 - 6 - tw, x2: w / 2 - 2, y: bod.y * G });
      else if (strana === 'dole') prekazky.push({ x1: bod.x * G - tw / 2 - 2, x2: bod.x * G + tw / 2 + 2, y: h / 2 - 7 });
      else prekazky.push({ x1: bod.x * G - tw / 2 - 2, x2: bod.x * G + tw / 2 + 2, y: -h / 2 + 27 });
    }
  }
  const horni = -h / 2 + (hlavicka ? 30 : 12) + (sym.porty.some((q) => q.strana === 'nahore') ? 12 : 0);
  const out: Array<{ text: string; y: number }> = [];
  let y = h / 2 - 8;
  for (const t of [...texty].reverse()) {
    const pul = (t.length * SIRKA) / 2;
    while (y >= horni && prekazky.some((p) => Math.abs(p.y - (y - 3.5)) < 10 && p.x2 > -pul && p.x1 < pul)) y -= 4;
    if (y < horni) break;
    out.unshift({ text: t, y });
    y -= 13;
  }
  return out;
}

/** Živé veličiny bloku a šipky napětí mezi vývody na značce (bod 56). */
function ZiveVeliciny({ b, def, sym, napeti, proudyPortu, vnitrni, defBloku }: { b: InstanceBloku; def: Blok; sym: ReturnType<typeof symbolBloku>; napeti: Record<string, number>; proudyPortu?: Array<number | undefined>; vnitrni?: Record<string, number>; defBloku: PropsSchema['defBloku'] }) {
  const sipky = useMemo(() => sipkyNaZnacce(def, defBloku), [def, defBloku]);
  if (!def.veliciny?.length && !sipky.length) return null;
  const vstup = vstupInstance(b, def, napeti, proudyPortu, vnitrni);
  const hodnoty = vyhodnotVeliciny(def, vstup);
  const barva = (st?: string) => (st ? `var(--${st})` : 'var(--text)');
  const umistene = (def.symbol?.kresba ?? []).filter((p): p is Extract<import('../../jadro/model').PrvekSymbolu, { druh: 'velicina' }> => p.druh === 'velicina');
  const volne = umistene.length ? [] : (def.veliciny ?? []);
  const h = sym.vyska * G;
  const bodPortu = (id: string) => sym.porty.find((q) => q.port.id === id);
  return (
    <g data-testid={`veliciny-${b.ref}`} pointerEvents="none">
      {umistene.map((p) => {
        const v = def.veliciny?.find((x) => x.id === p.velicina);
        const hv = hodnoty[p.velicina];
        return (
          <text key={p.id} x={p.bod.x * G} y={p.bod.y * G} textAnchor="middle" dominantBaseline="middle" fontFamily="var(--font-mono)" fontSize={p.velikost ?? 11} style={{ fill: barva(hv?.stav) }}>
            {p.popisek !== false ? `${v?.nazev || p.velicina} = ` : ''}
            {hv?.text ?? '—'}
          </text>
        );
      })}
      {volne.map((v, i) => (
        <text key={v.id} x={0} y={-h / 2 + 32 + i * 13} textAnchor="middle" fontFamily="var(--font-mono)" fontSize={10.5} data-testid={`velicina-${b.ref}-${v.id}`} style={{ fill: barva(hodnoty[v.id]?.stav) }}>
          <title>{v.popis ?? v.vyraz}</title>
          {v.nazev || v.id} = {hodnoty[v.id]?.text ?? '—'}
        </text>
      ))}
      {sipky.map((s) => {
        const pa = bodPortu(s.a);
        const pb = bodPortu(s.b);
        if (!pa || !pb) return null;
        // šipka uvnitř krabičky, kousek od vývodů směrem ke středu
        const dovnitr = (q: typeof pa) => ({ x: q.bod.x * G + (q.strana === 'vlevo' ? 14 : q.strana === 'vpravo' ? -14 : 0), y: q.bod.y * G + (q.strana === 'nahore' ? 14 : q.strana === 'dole' ? -14 : 0) });
        const a = dovnitr(pa);
        const c = dovnitr(pb);
        const d = Math.hypot(c.x - a.x, c.y - a.y) || 1;
        const ux = (c.x - a.x) / d;
        const uy = (c.y - a.y) / d;
        const ua = vstup.napeti(s.a);
        const ub = vstup.napeti(s.b);
        const u = ua !== undefined && ub !== undefined ? ua - ub : undefined;
        const hrot = `M${c.x} ${c.y}L${c.x - ux * 7 - uy * 3.5} ${c.y - uy * 7 + ux * 3.5}L${c.x - ux * 7 + uy * 3.5} ${c.y - uy * 7 - ux * 3.5}Z`;
        return (
          <g key={s.id} data-testid={`sipka-znacky-${b.ref}-${s.id}`}>
            <path d={`M${a.x} ${a.y}L${c.x - ux * 6} ${c.y - uy * 6}`} style={{ stroke: 'var(--vpos)' }} strokeWidth={1.4} fill="none" />
            <path d={hrot} style={{ fill: 'var(--vpos)' }} />
            <text x={(a.x + c.x) / 2 + (Math.abs(ux) < 0.5 ? -6 : 0)} y={(a.y + c.y) / 2 + (Math.abs(ux) < 0.5 ? 3 : -5)} textAnchor={Math.abs(ux) < 0.5 ? 'end' : 'middle'} fontFamily="var(--font-mono)" fontSize={10} style={{ fill: 'var(--vpos)' }}>
              {s.popis || `U_${s.a}`} = {formatujVelicinu(u, { jednotka: 'V' })}
            </text>
          </g>
        );
      })}
    </g>
  );
}

// ------------------------------------------------------------------ interaktivní plátno

type Tah =
  | { typ: 'presun'; start: Bod; puvodni: Obvod; posunuto: boolean }
  | { typ: 'posun'; sx: number; sy: number; px: number; py: number }
  | { typ: 'ramecek'; a: Bod; b: Bod }
  /** kreslení ohraničení budoucího bloku (v celých dílcích) */
  | { typ: 'ohraniceni'; a: Bod; b: Bod }
  /** tažení úseku (i) nebo rohu (roh) vodiče */
  | { typ: 'usek'; id: string; i: number; roh: boolean; start: Bod; puvodni: Obvod; posunuto: boolean }
  /**
   * tažení popisku nebo anotace bez rodiče: popisek uzlu (n:), popisek a údaj součástky (s:),
   * čára a popisek šipky (a:); bod připojení zůstává
   */
  | { typ: 'popisek'; id: string; cast: 'popisek' | 'udaj' | 'cara' | 'stitek'; start: Bod; puvodni: Obvod; posunuto: boolean }
  /** změna velikosti rámečku bloku v editoru zapojení (hrana n/s/e/w nebo roh) */
  | { typ: 'hranice'; hrana: string; start: Bod; s0: number; v0: number; s: number; v: number };

/** Je popisek nebo anotace zamčená (nejde odtáhnout ani posunout výběrem)? */
export function jeZamceno(o: Pick<Obvod, 'soucastky' | 'kresba'>, id: string): boolean {
  const k = id.slice(2);
  if (id.startsWith('s:')) return !!o.soucastky.find((x) => x.ref === k)?.zamcenePopisky;
  if (id.startsWith('n:')) return !!o.kresba?.navesti.find((x) => x.id === k)?.zamceno;
  if (id.startsWith('a:')) return !!o.kresba?.sipky?.find((x) => x.id === k)?.zamceno;
  if (id.startsWith('p:')) return !!o.kresba?.panely?.find((x) => x.id === k)?.zamceno;
  return false;
}

/** Posun popisku nebo části anotace o (dx, dy) dílků (výsledek tažení). */
export function posunPopisek(o: Obvod, id: string, cast: 'popisek' | 'udaj' | 'cara' | 'stitek', dx: number, dy: number): Obvod {
  const k = id.slice(2);
  const pricti = (p: Bod | undefined): Bod | undefined => {
    const n = { x: (p?.x ?? 0) + dx, y: (p?.y ?? 0) + dy };
    return n.x || n.y ? n : undefined;
  };
  if (id.startsWith('n:')) {
    const n = o.kresba?.navesti.find((x) => x.id === k);
    if (n) {
      n.posun = pricti(n.posun);
      if (!n.posun) delete n.posun;
    }
  } else if (id.startsWith('s:')) {
    const s = o.soucastky.find((x) => x.ref === k);
    if (s && cast === 'udaj') {
      s.posunUdaje = pricti(s.posunUdaje);
      if (!s.posunUdaje) delete s.posunUdaje;
    } else if (s) {
      s.posunPopisku = pricti(s.posunPopisku);
      if (!s.posunPopisku) delete s.posunPopisku;
    }
  } else if (id.startsWith('a:')) {
    const a = o.kresba?.sipky?.find((x) => x.id === k);
    if (a && cast === 'cara') {
      a.posun = pricti(a.posun);
      if (!a.posun) delete a.posun;
    } else if (a) {
      a.posunPopisku = pricti(a.posunPopisku);
      if (!a.posunPopisku) delete a.posunPopisku;
    }
  }
  return o;
}

function vybraneId(e: Element | null): string | undefined {
  const g = e?.closest('[data-ref],[data-blok],[data-vodic],[data-navesti],[data-text],[data-sipka],[data-panel]');
  if (!g) return undefined;
  const d = (g as HTMLElement).dataset;
  if (d.ref) return `s:${d.ref}`;
  if (d.blok) return `b:${d.blok}`;
  if (d.vodic) return `w:${d.vodic}`;
  if (d.navesti) return `n:${d.navesti}`;
  if (d.text) return `t:${d.text}`;
  if (d.sipka) return `a:${d.sipka}`;
  if (d.panel) return `p:${d.panel}`;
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
  for (const n of k.navesti) if (vyber.includes(`n:${n.id}`) && !n.zamceno) n.bod = { x: n.bod.x + dx, y: n.bod.y + dy };
  for (const t of k.texty ?? []) if (vyber.includes(`t:${t.id}`)) t.bod = { x: t.bod.x + dx, y: t.bod.y + dy };
  for (const s of k.sipky ?? []) if (vyber.includes(`a:${s.id}`) && !s.zamceno) Object.assign(s, { a: { x: s.a.x + dx, y: s.a.y + dy }, b: { x: s.b.x + dx, y: s.b.y + dy } });
  for (const p of k.panely ?? []) if (vyber.includes(`p:${p.id}`) && !p.zamceno) p.bod = { x: p.bod.x + dx, y: p.bod.y + dy };
  for (const w of k.vodice) {
    if (vyber.includes(`w:${w.id}`)) {
      w.body = w.body.map((b) => ({ x: b.x + dx, y: b.y + dy }));
      continue;
    }
    // natažení konců
    const n = w.body.length;
    let natazeno = false;
    for (const idx of [0, n - 1]) {
      const p = w.body[idx];
      if (!stare.has(kb(p))) continue;
      natazeno = true;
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
    // natažený vodič, který jde jen jedním směrem, srovnat na jeden roh (žádné schody)
    w.body = natazeno ? srovnejSchody(w.body) : zjednodus(w.body);
  }
  k.vodice = k.vodice.filter((w) => w.body.length >= 2 && !(w.body.length === 2 && w.body[0].x === w.body[1].x && w.body[0].y === w.body[1].y));
  return o;
}

export { zjednodus };

export function Platno({ elektrika }: { elektrika?: Elektrika }) {
  const obvod = useStav((s) => s.obvod)!;
  const site = useStav((s) => s.site);
  const vyber = useStav((s) => s.vyber);
  const nastroj = useStav((s) => s.nastroj);
  const zoom = useStav((s) => s.zoom);
  const posun = useStav((s) => s.posun);
  const zvyrazneni = useStav((s) => s.zvyrazneni);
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
  /**
   * Kterým směrem rozkreslený úsek vodiče vyrazil z posledního bodu: 'h' = nejdřív vodorovně,
   * 'v' = nejdřív svisle. Určí se z prvního pohybu myši, návrat k bodu volbu zruší.
   */
  const osaVodice = useRef<'h' | 'v' | undefined>(undefined);
  const trasa = (a: Bod, b: Bod) => pravouhlaTrasa(a, b, osaVodice.current === 'v');
  const [sonda, setSonda] = useState<{ bod: Bod; text: string[] }>();
  /** pravý klik: přidat veličinu do grafu (bod 68) */
  const [menuGrafu, setMenuGrafu] = useState<{ x: number; y: number; polozky: Array<{ id: string; nazev: string }> }>();
  /** první bod rozkreslené šipky napětí nebo proudu */
  const [startSipky, setStartSipky] = useState<Bod>();
  const ohraniceni = useStav((s) => s.ohraniceni);
  const dokument = useStav((s) => s.dokument);
  const ramecekBloku = dokument.druh === 'blok' && dokument.balik.blok.symbol?.ramecek ? dokument.balik.blok.symbol : undefined;
  const zobrazeniAC = useStav((s) => s.zobrazeniAC);
  const rezimSipek = useStav((s) => s.rezimSipek);
  const vybranaAnalyza = useStav((s) => s.analyza);
  const nastaveniVelicin = useMemo<NastaveniVelicin>(() => ({ zobrazeni: zobrazeniAC, rezim: rezimSipek, acAnalyza: obvod.analyzy[Math.max(0, vybranaAnalyza)]?.typ === 'ac' }), [zobrazeniAC, rezimSipek, obvod.analyzy, vybranaAnalyza]);

  const zobrazeniPopisku = useMemo<ZobrazeniPopisku>(
    () => ({ soucastky: { ...VYCHOZI_ZOBRAZENI_SOUCASTKY, ...(predvolby?.zobrazeniSoucastek ?? {}) }, spojnice: predvolby?.spojniceNavesti ?? 'vyber' }),
    [predvolby?.zobrazeniSoucastek, predvolby?.spojniceNavesti],
  );

  const vsechnyRozbalene = pohled === 'soucastky' ? obvod.bloky.map((b) => b.ref) : rozbalene;

  const naMrizku = (clientX: number, clientY: number, presne = false): Bod => {
    const r = ref.current!.getBoundingClientRect();
    const x = (clientX - r.left - posun.x) / zoom / G;
    const y = (clientY - r.top - posun.y) / zoom / G;
    return presne ? { x, y } : { x: Math.round(x), y: Math.round(y) };
  };

  // přizpůsobení pohledu při otevření obvodu
  // místo chyby (klik na hlášení, chyba 54): obrysy součástek a bloků, vodiče a vývody uzlů, vývody
  const mistoChyby = useMemo(() => {
    if (!zvyrazneni) return undefined;
    const obrysy: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const cary: Bod[][] = [];
    const body: Bod[] = [];
    for (const r of zvyrazneni.refy) {
      const s = obvod.soucastky.find((x) => x.ref === r);
      if (s) obrysy.push(obrys(s));
      const b = obvod.bloky.find((x) => x.ref === r);
      const d = b ? defBloku(b) : undefined;
      if (b && d) obrysy.push(obrysBloku(b, d));
    }
    const uzly = new Set(zvyrazneni.uzly);
    if (uzly.size) {
      for (const w of obvod.kresba?.vodice ?? []) if (site?.vodice[w.id] && uzly.has(site.vodice[w.id])) cary.push(w.body);
      for (const s of obvod.soucastky) polohyPinuSoucastky(s).forEach((p, i) => uzly.has(s.piny[i]) && body.push(p));
      for (const b of obvod.bloky) {
        const d = defBloku(b);
        if (d) polohyPinuBloku(b, d).forEach((p, i) => uzly.has(b.piny[i]) && body.push(p));
      }
    }
    for (const p of zvyrazneni.piny) {
      const s = obvod.soucastky.find((x) => x.ref === p.ref);
      const b = obvod.bloky.find((x) => x.ref === p.ref);
      const d = b ? defBloku(b) : undefined;
      const q = s ? polohyPinuSoucastky(s)[p.pin] : b && d ? polohyPinuBloku(b, d)[p.pin] : undefined;
      if (q) body.push(q);
    }
    const vse = [...obrysy.flatMap((o) => [{ x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }]), ...cary.flat(), ...body];
    return { obrysy, cary, body, vse };
  }, [zvyrazneni, obvod, site, defBloku]);
  // posun pohledu na místo chyby: jen když je mimo obrazovku (nebo moc malé)
  useEffect(() => {
    const el = ref.current;
    if (!mistoChyby?.vse.length || !el) return;
    const x1 = Math.min(...mistoChyby.vse.map((p) => p.x));
    const x2 = Math.max(...mistoChyby.vse.map((p) => p.x));
    const y1 = Math.min(...mistoChyby.vse.map((p) => p.y));
    const y2 = Math.max(...mistoChyby.vse.map((p) => p.y));
    const { zoom: z0, posun: p0 } = useStav.getState();
    const z = z0 < 0.6 ? 1 : z0;
    const vidim = (x: number, y: number) => {
      const sx = p0.x + x * G * z;
      const sy = p0.y + y * G * z;
      return sx > 20 && sy > 20 && sx < el.clientWidth - 20 && sy < el.clientHeight - 20;
    };
    if (z === z0 && vidim(x1, y1) && vidim(x2, y2)) return;
    set({ zoom: z, posun: { x: el.clientWidth / 2 - ((x1 + x2) / 2) * G * z, y: el.clientHeight / 2 - ((y1 + y2) / 2) * G * z } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zvyrazneni?.id]);

  const prizpusob = () => {
    const el = ref.current;
    if (!el) return;
    const body: Bod[] = [...obvod.soucastky.flatMap((s) => polohyPinuSoucastky(s)), ...(obvod.kresba?.vodice ?? []).flatMap((w) => w.body)];
    // popisky uzlů (i odtažené) a panely přístrojů patří do pohledu
    for (const n of obvod.kresba?.navesti ?? []) body.push(n.bod, { x: n.bod.x + (n.posun?.x ?? 0) + n.nazev.length * 0.7 + 2, y: n.bod.y + (n.posun?.y ?? 0) - 2 });
    for (const p of obvod.kresba?.panely ?? []) body.push(p.bod, { x: p.bod.x + 16, y: p.bod.y + 14 });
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
    setStartSipky(undefined);
  }, [nastroj]);

  useEffect(() => {
    const klavesa = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.key === 'Escape') {
        if (vodic) setVodic(undefined);
        else if (startSipky) setStartSipky(undefined);
        else if (nastroj.typ !== 'vyber') set({ nastroj: { typ: 'vyber' } });
        else if (vyber.length) set({ vyber: [] });
        else if (useStav.getState().dokument.druh === 'blok') useStav.getState().zpetNaBlok();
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
      osaVodice.current = undefined;
      setVodic([bod]);
      return;
    }
    const posl = vodic[vodic.length - 1];
    const stejne = posl.x === bod.x && posl.y === bod.y;
    const nove = [...vodic.slice(0, -1), ...trasa(posl, bod)];
    osaVodice.current = undefined;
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
        const mz = vychoziMinusZem(typ, o.soucastky);
        if (mz) hodnoty.minusZem = mz;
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
      return [`uzel ${zobrazUzel(uzel, jmenaUzlu(st.obvod?.soucastky ?? [], st.obvod?.bloky ?? []))}`, v === undefined ? '—' : formatujHodnotu(v, 'V', { cislic: 5 })];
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
    if (useStav.getState().zvyrazneni) set({ zvyrazneni: undefined });
    const bod = naMrizku(e.clientX, e.clientY);
    const hrana = (e.target as Element).closest?.('[data-hranice]')?.getAttribute('data-hranice');
    if (hrana && ramecekBloku && dokument.druh === 'blok' && !dokument.varianta) {
      const s0 = ramecekBloku.sirka ?? 0;
      const v0 = ramecekBloku.vyska ?? 0;
      setTah({ typ: 'hranice', hrana, start: bod, s0, v0, s: s0, v: v0 });
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      return;
    }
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
        osaVodice.current = undefined;
        setVodic([pin]);
        stiskVodice.current = pin;
        return;
      }
    }
    if (nastroj.typ === 'ohraniceni') {
      setTah({ typ: 'ohraniceni', a: bod, b: bod });
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      return;
    }
    if (nastroj.typ === 'sipkaU' || nastroj.typ === 'sipkaI') {
      if (!startSipky) setStartSipky(bod);
      else if (startSipky.x !== bod.x || startSipky.y !== bod.y) {
        const druh = nastroj.typ === 'sipkaU' ? 'napeti' : 'proud';
        const a = startSipky;
        let id = '';
        zmen((o) => {
          o.kresba = o.kresba ?? { vodice: [], navesti: [] };
          id = `a${Date.now().toString(36)}`;
          (o.kresba.sipky = o.kresba.sipky ?? []).push({ id, druh, a, b: bod });
          return o;
        });
        setStartSipky(undefined);
        set({ vyber: [`a:${id}`] });
      }
      return;
    }
    if (nastroj.typ === 'navesti' || nastroj.typ === 'text') {
      setDotaz({ titulek: nastroj.typ === 'navesti' ? 'Název uzlu' : 'Text poznámky', bod, druh: nastroj.typ });
      return;
    }
    const id = vybraneId(e.target as Element);
    if (nastroj.typ === 'sonda') {
      if (id) setSonda({ bod: naMrizku(e.clientX, e.clientY, true), text: textSondy(id) });
      else setSonda(undefined);
      return;
    }
    // tažení popisku (uzlu, součástky), údaje přístroje, čáry nebo popisku šipky: bod připojení zůstává
    const castTahu = (e.target as Element).closest?.('[data-tah],[data-popisek]') as HTMLElement | SVGElement | null;
    if (id && castTahu && !e.shiftKey && !e.ctrlKey && !e.metaKey && (id.startsWith('n:') || id.startsWith('s:') || id.startsWith('a:'))) {
      set({ vyber: [id] });
      if (!jeZamceno(obvod, id)) {
        const cast = (castTahu.dataset.tah ?? 'popisek') as 'popisek' | 'udaj' | 'cara' | 'stitek';
        setTah({ typ: 'popisek', id, cast, start: bod, puvodni: obvod, posunuto: false });
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      }
      return;
    }
    // tažení úseku nebo rohu vodiče (když není vybráno víc prvků najednou)
    if (id?.startsWith('w:') && !e.shiftKey && !e.ctrlKey && !e.metaKey && !(vyber.length > 1 && vyber.includes(id))) {
      const w = obvod.kresba?.vodice.find((x) => x.id === id.slice(2));
      const p = naMrizku(e.clientX, e.clientY, true);
      if (w) {
        const roh = nejblizsiRoh(w.body, p);
        const i = roh >= 0 ? roh : nejblizsiUsek(w.body, p, 0.8);
        if (i >= 0) {
          set({ vyber: [id] });
          setTah({ typ: 'usek', id: w.id, i, roh: roh >= 0, start: bod, puvodni: obvod, posunuto: false });
          (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
          return;
        }
      }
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
    if (vodic) {
      // směr lomení podle toho, kam se myš z posledního bodu vydala
      const posl = vodic[vodic.length - 1];
      const p = naMrizku(e.clientX, e.clientY, true);
      const dx = p.x - posl.x;
      const dy = p.y - posl.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.5) osaVodice.current = undefined;
      else if (!osaVodice.current) osaVodice.current = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
    }
    if (!kurzor || kurzor.x !== bod.x || kurzor.y !== bod.y) setKurzor(bod);
    if (!tah) return;
    if (tah.typ === 'posun') set({ posun: { x: tah.px + e.clientX - tah.sx, y: tah.py + e.clientY - tah.sy } });
    else if (tah.typ === 'hranice') {
      const dx = bod.x - tah.start.x;
      const dy = bod.y - tah.start.y;
      const sude = (x: number) => Math.max(4, 2 * Math.round(x / 2));
      let sN = tah.s0;
      let vN = tah.v0;
      if (tah.hrana.includes('e')) sN = sude(tah.s0 + 2 * dx);
      if (tah.hrana.includes('w')) sN = sude(tah.s0 - 2 * dx);
      if (tah.hrana.includes('s')) vN = sude(tah.v0 + 2 * dy);
      if (tah.hrana.includes('n')) vN = sude(tah.v0 - 2 * dy);
      if (sN !== tah.s || vN !== tah.v) setTah({ ...tah, s: sN, v: vN });
    }
    else if (tah.typ === 'ramecek') setTah({ ...tah, b: naMrizku(e.clientX, e.clientY, true) });
    else if (tah.typ === 'ohraniceni') {
      if (bod.x !== tah.b.x || bod.y !== tah.b.y) setTah({ ...tah, b: bod });
    }
    else if (tah.typ === 'usek' || tah.typ === 'popisek') {
      const dx = bod.x - tah.start.x;
      const dy = bod.y - tah.start.y;
      if (!dx && !dy && !tah.posunuto) return;
      const n = structuredClone(tah.puvodni);
      if (tah.typ === 'usek') {
        const w = n.kresba!.vodice.find((x) => x.id === tah.id)!;
        w.body = tah.roh ? posunRoh(w.body, tah.i, dx, dy) : posunUsek(w.body, tah.i, dx, dy);
      } else posunPopisek(n, tah.id, tah.cast, dx, dy);
      const a = aktualizujPiny(n, defBloku);
      const { site: s2, ...bez } = a;
      set({ obvod: bez, site: s2 });
      if (!tah.posunuto) setTah({ ...tah, posunuto: true });
    }
    else if (tah.typ === 'presun') {
      const dx = bod.x - tah.start.x;
      const dy = bod.y - tah.start.y;
      if (!dx && !dy && !tah.posunuto) return;
      const v = useStav.getState().vyber;
      // port na hraně rámečku bloku jde posunout jen po hraně
      let ddx = dx;
      let ddy = dy;
      if (ramecekBloku && v.length === 1 && v[0].startsWith('s:')) {
        const p = tah.puvodni.soucastky.find((x) => `s:${x.ref}` === v[0]);
        const strana = p?.typ === 'port' && p.umisteni ? portNaHrane(p.umisteni, ramecekBloku) : undefined;
        if (strana && p?.umisteni) {
          const s2 = (ramecekBloku.sirka ?? 0) / 2;
          const v2 = (ramecekBloku.vyska ?? 0) / 2;
          if (strana === 'vlevo' || strana === 'vpravo') {
            ddx = 0;
            ddy = Math.max(-v2 + 1, Math.min(v2 - 1, p.umisteni.y + dy)) - p.umisteni.y;
          } else {
            ddy = 0;
            ddx = Math.max(-s2 + 1, Math.min(s2 - 1, p.umisteni.x + dx)) - p.umisteni.x;
          }
        }
      }
      const n = posunVyber(structuredClone(tah.puvodni), v, ddx, ddy, defBloku);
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
    if ((tah?.typ === 'presun' || tah?.typ === 'usek' || tah?.typ === 'popisek') && tah.posunuto) {
      // zápis do historie: vrátit původní a provést změnu přes zmen()
      const konecny = useStav.getState().obvod!;
      set({ obvod: tah.puvodni });
      zmen(() => structuredClone(konecny));
    } else if (tah?.typ === 'hranice') {
      if (tah.s !== tah.s0 || tah.v !== tah.v0) {
        let soucastky: Soucastka[] = [];
        zmen(
          (o) => {
            zmenVelikostRamecku(o, { sirka: tah.s0, vyska: tah.v0 }, { sirka: tah.s, vyska: tah.v });
            soucastky = o.soucastky;
            return o;
          },
          false,
          (b) => {
            b.blok.symbol = obnovSymbolRamecku({ ...b.blok, symbol: { ...b.blok.symbol, sirka: tah.s, vyska: tah.v }, vnitrek: { ...b.blok.vnitrek, soucastky } });
          },
        );
      }
    } else if (tah?.typ === 'ohraniceni') {
      if (Math.abs(tah.a.x - tah.b.x) >= 2 && Math.abs(tah.a.y - tah.b.y) >= 2) set({ ohraniceni: { x1: tah.a.x, y1: tah.a.y, x2: tah.b.x, y2: tah.b.y } });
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
    <div ref={ref} className={`paper ${podklad} platno ${nastroj.typ}`} style={{ position: 'absolute', inset: 0, overflow: 'hidden', ...styl }} onPointerDown={mysDolu} onPointerMove={mysPohyb} onPointerUp={mysNahoru} onWheel={kolecko} onDoubleClick={dvojklik} onPointerLeave={() => setKurzor(undefined)} onContextMenu={(e) => {
      const id = vybraneId(e.target as Element);
      const polozky = id ? velicinyPrvku(id, obvod, site) : [];
      if (!polozky.length) return;
      e.preventDefault();
      const r = ref.current!.getBoundingClientRect();
      setMenuGrafu({ x: e.clientX - r.left, y: e.clientY - r.top, polozky });
    }} data-testid="platno">
      <svg width="100%" height="100%" role="img" aria-label={`Schéma: ${obvod.soucastky.length} součástek, ${obvod.bloky.length} bloků`} style={{ fontFamily: 'var(--font-ui)' }}>
        <g transform={`translate(${posun.x},${posun.y}) scale(${zoom})`}>
          <Schema obvod={obvod} site={site} elektrika={elektrika} vyber={vyber} rozbalene={vsechnyRozbalene} defBloku={defBloku} animace={predvolby?.animaceProudu !== false} nastaveni={nastaveniVelicin} zobrazeniPopisku={zobrazeniPopisku} interaktivni ramecek={ramecekBloku} navestiPortu={ramecekBloku ? 'ztlumit' : undefined} />
          {startSipky && kurzor && (
            <g pointerEvents="none">
              <path d={`M${startSipky.x * G} ${startSipky.y * G}L${kurzor.x * G} ${kurzor.y * G}`} style={{ stroke: nastroj.typ === 'sipkaU' ? 'var(--accent)' : 'var(--current)' }} strokeWidth={1.5} strokeDasharray="5 3" />
              <circle cx={startSipky.x * G} cy={startSipky.y * G} r={3} style={{ fill: nastroj.typ === 'sipkaU' ? 'var(--accent)' : 'var(--current)' }} />
            </g>
          )}
          {vodic && kurzor && <polyline data-testid="rozkresleny-vodic" points={[...vodic, ...trasa(vodic[vodic.length - 1], kurzor).slice(1)].map((b) => `${b.x * G},${b.y * G}`).join(' ')} fill="none" style={{ stroke: 'var(--accent)' }} strokeWidth={2} strokeDasharray="5 3" />}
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
          {ramecekBloku && (() => {
            const sw = tah?.typ === 'hranice' ? tah.s : ramecekBloku.sirka ?? 0;
            const vh = tah?.typ === 'hranice' ? tah.v : ramecekBloku.vyska ?? 0;
            const x0 = (-sw / 2) * G;
            const y0 = (-vh / 2) * G;
            const tahla: Array<[string, number, number, string]> = [
              ['n', 0, y0, 'ns-resize'], ['s', 0, -y0, 'ns-resize'], ['w', x0, 0, 'ew-resize'], ['e', -x0, 0, 'ew-resize'],
              ['nw', x0, y0, 'nwse-resize'], ['se', -x0, -y0, 'nwse-resize'], ['ne', -x0, y0, 'nesw-resize'], ['sw', x0, -y0, 'nesw-resize'],
            ];
            return (
              <g data-testid="ramecek-bloku">
                <rect x={x0} y={y0} width={sw * G} height={vh * G} fill="none" style={{ stroke: tah?.typ === 'hranice' ? 'var(--accent)' : 'var(--muted)' }} strokeWidth={1.2} strokeDasharray="8 5" pointerEvents="none" />
                <text x={x0} y={y0 - 6} className="m" fontFamily="var(--font-mono)" fontSize={10} pointerEvents="none">
                  {tah?.typ === 'hranice' ? `${sw} × ${vh} dílků` : 'hranice bloku · porty na hraně jsou vývody značky · táhni za čtverečky'}
                </text>
                {!(dokument.druh === 'blok' && dokument.varianta) && tahla.map(([h, x, y, kurzor]) => (
                  <rect key={h} data-hranice={h} data-testid={`hranice-${h}`} x={x - 4} y={y - 4} width={8} height={8} style={{ fill: 'var(--bg)', stroke: 'var(--muted)', cursor: kurzor }} strokeWidth={1.2} />
                ))}
              </g>
            );
          })()}
          {(tah?.typ === 'ohraniceni' || ohraniceni) && (() => {
            const r = tah?.typ === 'ohraniceni' ? { x1: tah.a.x, y1: tah.a.y, x2: tah.b.x, y2: tah.b.y } : ohraniceni!;
            return <rect data-testid="ohraniceni" x={Math.min(r.x1, r.x2) * G} y={Math.min(r.y1, r.y2) * G} width={Math.abs(r.x2 - r.x1) * G} height={Math.abs(r.y2 - r.y1) * G} fill="none" style={{ stroke: 'var(--accent)' }} strokeWidth={1.6} strokeDasharray="8 5" pointerEvents="none" />;
          })()}
          {mistoChyby && (
            <g key={zvyrazneni?.id} className="zvyrazneni-chyby" pointerEvents="none" data-testid="zvyrazneni-chyby">
              {mistoChyby.obrysy.map((o, i) => (
                <rect key={`o${i}`} x={o.x1 * G - 6} y={o.y1 * G - 6} width={(o.x2 - o.x1) * G + 12} height={(o.y2 - o.y1) * G + 12} rx={4} fill="none" style={{ stroke: 'var(--err)' }} strokeWidth={2.5} />
              ))}
              {mistoChyby.cary.map((b, i) => (
                <polyline key={`c${i}`} points={b.map((p) => `${p.x * G},${p.y * G}`).join(' ')} fill="none" style={{ stroke: 'var(--err)' }} strokeWidth={5} strokeOpacity={0.55} strokeLinecap="round" strokeLinejoin="round" />
              ))}
              {mistoChyby.body.map((p, i) => (
                <circle key={`b${i}`} cx={p.x * G} cy={p.y * G} r={7} fill="none" style={{ stroke: 'var(--err)' }} strokeWidth={2.5} />
              ))}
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
          pole={[{ id: 'text', popis: dotaz.druh === 'navesti' ? 'Jméno' : 'Text', vychozi: '', napoveda: dotaz.druh === 'navesti' ? 'Pojmenuje uzel, na kterém leží (tečka musí být na vodiči nebo vývodu), např. A, B nebo VOUT. Místa se stejným názvem jsou spojená i bez vodiče. GND nebo 0 = zem. Popisek pak můžeš odtáhnout, aby nic nepřekrýval.' : undefined }]}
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
      {nastroj.typ === 'ohraniceni' && !ohraniceni && (
        <div className="mono" style={{ position: 'absolute', left: '50%', top: 8, transform: 'translateX(-50%)', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 4, padding: '3px 8px', fontSize: 11, color: 'var(--muted)', pointerEvents: 'none' }} data-testid="napoveda-ohraniceni">
          táhni rámeček kolem části schématu · vodiče, které ho protnou, budou vstupy a výstupy bloku
        </div>
      )}
      {(nastroj.typ === 'sipkaU' || nastroj.typ === 'sipkaI') && (
        <div className="mono" style={{ position: 'absolute', left: '50%', top: 8, transform: 'translateX(-50%)', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 4, padding: '3px 8px', fontSize: 11, color: 'var(--muted)', pointerEvents: 'none' }} data-testid="napoveda-sipky">
          {nastroj.typ === 'sipkaU'
            ? startSipky
              ? 'klikni na druhý bod (uzel B nebo GND) · šipka ukáže U = V(A) − V(B) · Esc zruší'
              : 'šipka napětí: klikni na první bod (uzel A na vodiči nebo vývodu)'
            : startSipky
              ? 'klikni o kus dál ve směru proudu · Esc zruší'
              : 'šipka proudu: klikni na vodič nebo součástku, kde začíná šipka'}
        </div>
      )}
      {(vodic || nastroj.typ === 'vodic') && (
        <div className="mono" style={{ position: 'absolute', left: '50%', top: 8, transform: 'translateX(-50%)', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 4, padding: '3px 8px', fontSize: 11, color: 'var(--muted)', pointerEvents: 'none' }} data-testid="napoveda-vodice">
          {vodic ? 'klik = roh · klik na vývod nebo vodič = spoj · dvojklik / Enter = konec tady · Esc = zrušit' : 'klikni na začátek vodiče (vývod, vodič nebo volné místo)'}
        </div>
      )}
      {prejmenovat && <DialogPrejmenovani id={prejmenovat} obvod={obvod} onKonec={() => setPrejmenovat(undefined)} />}
      {menuGrafu && <MenuGrafu {...menuGrafu} onKonec={() => setMenuGrafu(undefined)} />}
    </div>
  );
}

/** Veličiny, které jde z prvku schématu přidat do grafu (bod 68). */
function velicinyPrvku(id: string, obvod: Obvod, site: OdvozeneSite | undefined): Array<{ id: string; nazev: string }> {
  const druh = id.slice(0, 2);
  const klic = id.slice(2);
  const uzel = (u: string | undefined) => (u && u !== '0' ? [{ id: `u:${u}`, nazev: `U(${u}) proti GND` }] : []);
  if (druh === 'a:') {
    const s = obvod.kresba?.sipky?.find((x) => x.id === klic);
    if (!s) return [];
    return [{ id: `s:${s.id}`, nazev: s.druh === 'napeti' ? `šipka U${s.popis ? `_${s.popis}` : ''}` : `šipka I${s.popis ? `_${s.popis}` : ''}` }];
  }
  if (druh === 's:') {
    const s = obvod.soucastky.find((x) => x.ref === klic);
    if (!s) return [];
    const out = s.typ === 'zem' || s.typ === 'port' || s.typ === 'voltmetr' ? [] : [{ id: `i:${s.ref}`, nazev: `I(${s.ref})` }];
    for (const u of new Set(s.piny)) out.push(...uzel(u));
    return out;
  }
  if (druh === 'w:') return uzel(site?.vodice[klic]);
  if (druh === 'n:') {
    const n = obvod.kresba?.navesti.find((x) => x.id === klic);
    return n && !/^(0|gnd)$/i.test(n.nazev) ? uzel(n.nazev.replace(/[^A-Za-z0-9_]/g, '_')) : [];
  }
  return [];
}

function MenuGrafu({ x, y, polozky, onKonec }: { x: number; y: number; polozky: Array<{ id: string; nazev: string }>; onKonec: () => void }) {
  const panely = panelyObvodu(useStav((s) => s.obvod));
  const [cil, setCil] = useState(panely[panely.length - 1]?.id ?? 'novy');
  const pridej = (v: string, osa: 'x' | 'y') => {
    pridejDoGrafu(v, osa, cil);
    onKonec();
  };
  return (
    <>
      <div style={{ position: 'absolute', inset: 0, zIndex: 40 }} onPointerDown={(e) => { e.stopPropagation(); onKonec(); }} onContextMenu={(e) => { e.preventDefault(); onKonec(); }} />
      <div className="karta" style={{ position: 'absolute', left: x, top: y, zIndex: 41, padding: 6, minWidth: 220, fontSize: 12, boxShadow: '0 6px 18px rgba(0,0,0,.18)' }} onPointerDown={(e) => e.stopPropagation()} data-testid="menu-grafu">
        <div className="radek" style={{ gap: 6, marginBottom: 4 }}>
          <span className="lbl">Přidat do grafu</span>
          <select className="field" value={cil} onChange={(e) => setCil(e.target.value)} aria-label="Do grafu" style={{ fontSize: 11 }}>
            {panely.map((p, i) => (
              <option key={p.id} value={p.id}>
                {p.nazev ?? `Graf ${i + 1}`}
              </option>
            ))}
            <option value="novy">nový graf</option>
          </select>
        </div>
        {polozky.map((v) => (
          <div key={v.id} className="radek" style={{ gap: 4, justifyContent: 'space-between', padding: '2px 0' }}>
            <span className="mono">{v.nazev}</span>
            <span className="radek" style={{ gap: 3 }}>
              <button className="btn mal pri" onClick={() => pridej(v.id, 'y')} data-testid={`do-grafu-y-${v.id}`}>
                na osu Y
              </button>
              <button className="btn mal" onClick={() => pridej(v.id, 'x')} data-testid={`do-grafu-x-${v.id}`}>
                na osu X
              </button>
            </span>
          </div>
        ))}
      </div>
    </>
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
        titulek={navesti ? 'Přejmenovat uzel' : 'Upravit text'}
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
