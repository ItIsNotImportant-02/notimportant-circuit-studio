/**
 * Šipky napětí a proudu a panely přístrojů ve schématu. Čtou poslední výsledek simulace
 * (pracovní bod, okamžitý stav přechodového děje nebo fázory z AC analýzy).
 */
import { useMemo } from 'react';
import { G } from '../symboly';
import { proudyVodicu } from '../proudy';
import { jmenaUzlu, zobrazUzel } from '../../jadro/uzly';
import { uzelVBode, indexNapeti, proudSipky, textHodnoty, rozdilFazoru, modulFazoru, type Fazor, type UsekProudu } from '../../jadro/sipky';
import { formatujHodnotu, zkusParsovat } from '../../jadro/jednotky';
import type { Blok, Bod, InstanceBloku, Obvod, Sipka, ZobrazeniAC } from '../../jadro/model';
import type { OdvozeneSite } from '../../jadro/geometrie';
import type { Elektrika } from './Platno';

export interface NastaveniVelicin {
  zobrazeni: ZobrazeniAC;
  rezim: 'auto' | 'okamzita' | 'fazor';
  /** je vybraná AC analýza (režim auto pak ukazuje fázory) */
  acAnalyza: boolean;
}

export const VYCHOZI_NASTAVENI: NastaveniVelicin = { zobrazeni: 'amp_faze', rezim: 'auto', acAnalyza: false };

interface Kontext {
  obvod: Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>;
  site?: OdvozeneSite;
  elektrika?: Elektrika;
  nastaveni: NastaveniVelicin;
  defBloku: (b: Pick<InstanceBloku, 'blok'>) => Blok | undefined;
}

export interface HodnotaVeliciny {
  znacka: string;
  index: string;
  text: string;
  cislo?: number;
  fazor?: Fazor;
}

function chceFazor(s: Pick<Sipka, 'rezim'> | undefined, n: NastaveniVelicin): boolean {
  const r = s?.rezim && s.rezim !== 'auto' ? s.rezim : n.rezim;
  return r === 'fazor' || (r === 'auto' && n.acAnalyza);
}

/** Spočítá a popíše hodnotu šipky. */
export function useHodnotySipek({ obvod, site, elektrika, nastaveni, defBloku }: Kontext): Record<string, HodnotaVeliciny> {
  const nazvy = useMemo(() => jmenaUzlu(obvod.soucastky, obvod.bloky), [obvod.soucastky, obvod.bloky]);
  const sipky = obvod.kresba?.sipky ?? [];
  const potrebaProudu = sipky.some((s) => s.druh === 'proud');
  const useky = useMemo<{ dc: UsekProudu[]; re?: UsekProudu[]; im?: UsekProudu[] }>(() => {
    if (!elektrika || !potrebaProudu) return { dc: [] };
    const dc = proudyVodicu(obvod, elektrika.proudy);
    if (!elektrika.ac) return { dc };
    const re = Object.fromEntries(Object.entries(elektrika.ac.proudy).map(([k, f]) => [k, f.re]));
    const im = Object.fromEntries(Object.entries(elektrika.ac.proudy).map(([k, f]) => [k, f.im]));
    return { dc, re: proudyVodicu(obvod, re), im: proudyVodicu(obvod, im) };
  }, [obvod, elektrika, potrebaProudu]);

  return useMemo(() => {
    const out: Record<string, HodnotaVeliciny> = {};
    const blokDef = (b: InstanceBloku) => defBloku(b);
    for (const s of sipky) {
      const fazor = chceFazor(s, nastaveni);
      const zobrazeni = s.zobrazeni && s.zobrazeni !== 'auto' ? s.zobrazeni : nastaveni.zobrazeni;
      if (s.druh === 'napeti') {
        const ua = uzelVBode(obvod, site, s.a, blokDef);
        const ub = uzelVBode(obvod, site, s.b, blokDef);
        const index = s.popis ?? indexNapeti(zobrazUzel(ua, nazvy), zobrazUzel(ub, nazvy));
        let h: { cislo?: number; fazor?: Fazor } = {};
        if (ua && ub && elektrika) {
          if (fazor) h = { fazor: rozdilFazoru(elektrika.ac?.napeti[ua], elektrika.ac?.napeti[ub]) };
          else {
            const v = (u: string) => (u === '0' ? 0 : elektrika.napeti[u]);
            h = { cislo: (v(ua) ?? NaN) - (v(ub) ?? NaN) };
          }
        }
        const text = !elektrika ? 'spusť simulaci' : !ua || !ub ? 'konec šipky není na uzlu' : fazor && !h.fazor ? 'spusť AC analýzu' : textHodnoty(h, 'V', zobrazeni);
        out[s.id] = { znacka: 'U', index, text, ...h };
      } else {
        let h: { cislo?: number; fazor?: Fazor } = {};
        let ref: string | undefined;
        if (elektrika) {
          if (fazor && elektrika.ac && useky.re && useky.im) {
            const re = Object.fromEntries(Object.entries(elektrika.ac.proudy).map(([k, f]) => [k, f.re]));
            const im = Object.fromEntries(Object.entries(elektrika.ac.proudy).map(([k, f]) => [k, f.im]));
            const a = proudSipky(obvod, s, re, useky.re);
            const b = proudSipky(obvod, s, im, useky.im);
            ref = a.ref;
            if (a.i !== undefined && b.i !== undefined) h = { fazor: { re: a.i, im: b.i } };
          } else if (!fazor) {
            const a = proudSipky(obvod, s, elektrika.proudy, useky.dc);
            ref = a.ref;
            if (a.i !== undefined) h = { cislo: a.i };
          }
        }
        const index = s.popis ?? ref ?? '';
        const text = !elektrika ? 'spusť simulaci' : fazor && !elektrika.ac ? 'spusť AC analýzu' : h.cislo === undefined && !h.fazor ? 'proud tu nejde určit' : textHodnoty(h, 'A', zobrazeni);
        out[s.id] = { znacka: 'I', index, text, ...h };
      }
    }
    return out;
  }, [sipky, obvod, site, elektrika, nastaveni, nazvy, useky, defBloku]);
}

/** Šipka napětí: čára vedle spojnice bodů s otevřeným hrotem. Šipka proudu: na vodiči, plný trojúhelník. */
export function SipkaSchematu({ s, h, vybrana }: { s: Sipka; h?: HodnotaVeliciny; vybrana: boolean }) {
  const a = { x: s.a.x * G, y: s.a.y * G };
  const b = { x: s.b.x * G, y: s.b.y * G };
  const dl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const d = { x: (b.x - a.x) / dl, y: (b.y - a.y) / dl };
  // kolmý směr: vpravo od svislé šipky, nad vodorovnou
  const n = { x: d.y + 0, y: -d.x + 0 };
  const napeti = s.druh === 'napeti';
  const barva = napeti ? 'var(--accent)' : 'var(--current)';
  const odsaz = napeti ? 16 : 0;
  const zkrat = napeti ? Math.min(7, dl / 4) : 0;
  const z = { x: a.x + d.x * zkrat + n.x * odsaz, y: a.y + d.y * zkrat + n.y * odsaz };
  const k = { x: b.x - d.x * zkrat + n.x * odsaz, y: b.y - d.y * zkrat + n.y * odsaz };
  const hrot = (p: Bod, delka: number, sirka: number) => [
    { x: p.x - d.x * delka + n.x * sirka, y: p.y - d.y * delka + n.y * sirka },
    { x: p.x - d.x * delka - n.x * sirka, y: p.y - d.y * delka - n.y * sirka },
  ];
  const m = { x: (z.x + k.x) / 2, y: (z.y + k.y) / 2 };
  const stit = { x: m.x + n.x * (napeti ? 12 : 13), y: m.y + n.y * (napeti ? 12 : 13) };
  const kotva = n.x > 0.5 ? 'start' : n.x < -0.5 ? 'end' : 'middle';
  const [h1, h2] = hrot(napeti ? k : { x: m.x + d.x * 6, y: m.y + d.y * 6 }, napeti ? 9 : 11, napeti ? 4.5 : 5);
  const hrotProudu = { x: m.x + d.x * 6, y: m.y + d.y * 6 };
  return (
    <g data-sipka={s.id} className="prvek" data-testid={`sipka-${s.id}`}>
      <path d={`M${z.x} ${z.y}L${k.x} ${k.y}`} stroke="transparent" strokeWidth={12} className="zasah" />
      {vybrana && <path d={`M${z.x} ${z.y}L${k.x} ${k.y}`} style={{ stroke: 'var(--accent)' }} strokeOpacity={0.3} strokeWidth={8} />}
      {napeti && (
        <>
          <circle cx={a.x} cy={a.y} r={2.2} style={{ fill: barva }} />
          <circle cx={b.x} cy={b.y} r={2.2} style={{ fill: barva }} />
          <path d={`M${a.x} ${a.y}L${z.x} ${z.y}M${b.x} ${b.y}L${k.x} ${k.y}`} style={{ stroke: barva }} strokeWidth={0.8} strokeDasharray="2 2" />
          <path d={`M${z.x} ${z.y}L${k.x} ${k.y}`} style={{ stroke: barva }} strokeWidth={1.5} />
          {/* otevřený hrot: dvě krátké čárky */}
          <path d={`M${h1.x} ${h1.y}L${k.x} ${k.y}L${h2.x} ${h2.y}`} style={{ stroke: barva }} strokeWidth={1.5} fill="none" strokeLinecap="round" strokeLinejoin="round" data-hrot="otevreny" />
        </>
      )}
      {!napeti && (
        <>
          <path d={`M${z.x} ${z.y}L${k.x} ${k.y}`} style={{ stroke: barva }} strokeWidth={1.2} strokeOpacity={0.6} />
          {/* zavřený plný trojúhelník */}
          <path d={`M${h1.x} ${h1.y}L${hrotProudu.x} ${hrotProudu.y}L${h2.x} ${h2.y}z`} style={{ fill: barva, stroke: barva }} strokeWidth={1} strokeLinejoin="round" data-hrot="plny" />
        </>
      )}
      <text x={stit.x} y={stit.y + 4} textAnchor={kotva} fontFamily="var(--font-mono)" fontSize={11}>
        <tspan style={{ fill: barva }} fontWeight={700} fontStyle="italic">
          {h?.znacka ?? (napeti ? 'U' : 'I')}
        </tspan>
        {h?.index && (
          <tspan style={{ fill: barva }} fontSize={8.5} dy={3}>
            {h.index}
          </tspan>
        )}
        <tspan className="t" dy={h?.index ? -3 : 0} data-testid={`hodnota-sipky-${s.id}`}>
          {' '}
          = {h?.text ?? '—'}
        </tspan>
      </text>
    </g>
  );
}

/** Panel přístroje ve schématu: živý displej voltmetru, ampérmetru nebo laboratorního zdroje. */
export function PanelSchematu({ id, refSoucastky, bod, obvod, elektrika, nastaveni, vybrany }: { id: string; refSoucastky: string; bod: Bod; obvod: Pick<Obvod, 'soucastky'>; elektrika?: Elektrika; nastaveni: NastaveniVelicin; vybrany: boolean }) {
  const s = obvod.soucastky.find((x) => x.ref === refSoucastky);
  const x = bod.x * G;
  const y = bod.y * G;
  const sirka = 176;
  const vyska = s?.typ === 'zdroj_lab' ? 84 : 66;
  const fazor = chceFazor(undefined, nastaveni) && !!elektrika?.ac;
  const nap = (u: string | undefined) => (u === undefined || u === '' ? undefined : u === '0' ? 0 : elektrika?.napeti[u]);
  const napF = (u: string | undefined) => (u === undefined || u === '' ? undefined : elektrika?.ac?.napeti[u]);
  let radky: string[] = ['—'];
  let rezim = '';
  let nazev = '';
  if (s && elektrika) {
    if (s.typ === 'voltmetr') {
      nazev = 'voltmetr';
      radky = [fazor ? textHodnoty({ fazor: rozdilFazoru(napF(s.piny[0]), napF(s.piny[1])) }, 'V', nastaveni.zobrazeni) : textHodnoty({ cislo: (nap(s.piny[0]) ?? NaN) - (nap(s.piny[1]) ?? NaN) }, 'V')];
      rezim = fazor ? `AC ${formatujHodnotu(elektrika.ac!.f, 'Hz', { cislic: 3 })}` : elektrika.okamzite ? 'okamžitá' : 'DC';
    } else if (s.typ === 'ampermetr') {
      nazev = 'ampérmetr';
      radky = [fazor ? textHodnoty({ fazor: elektrika.ac!.proudy[s.ref] }, 'A', nastaveni.zobrazeni) : textHodnoty({ cislo: elektrika.proudy[s.ref] }, 'A')];
      rezim = fazor ? `AC ${formatujHodnotu(elektrika.ac!.f, 'Hz', { cislic: 3 })}` : elektrika.okamzite ? 'okamžitá' : 'DC';
    } else if (s.typ === 'zdroj_lab') {
      nazev = 'laboratorní zdroj';
      const u = (nap(s.piny[0]) ?? NaN) - (nap(s.piny[1]) ?? NaN);
      // proud ven z kladné svorky (proud součástky teče do vývodu +, u dodávajícího zdroje je záporný)
      const i = -(elektrika.proudy[s.ref] ?? NaN);
      const lim = zkusParsovat(s.hodnoty.omezeni ?? '') ?? Infinity;
      rezim = s.hodnoty.vystup === 'vypnuto' ? 'OFF' : Math.abs(i) >= lim * 0.995 ? 'CC' : 'CV';
      radky = [formatujHodnotu(u, 'V', { cislic: 4 }), formatujHodnotu(i, 'A', { cislic: 4 })];
    } else {
      nazev = s.typ;
    }
  }
  if (s && !elektrika) nazev = s.typ === 'voltmetr' ? 'voltmetr' : s.typ === 'ampermetr' ? 'ampérmetr' : s.typ === 'zdroj_lab' ? 'laboratorní zdroj' : s.typ;
  void modulFazoru;
  return (
    <g data-panel={id} className="prvek" transform={`translate(${x},${y})`} data-testid={`panel-${refSoucastky}`}>
      <rect width={sirka} height={vyska} rx={4} className="blk" style={{ stroke: vybrany ? 'var(--accent)' : 'var(--ink)', cursor: 'move' }} strokeWidth={vybrany ? 2 : 1.3} />
      <text x={8} y={14} className="m" fontFamily="var(--font-mono)" fontSize={9.5} letterSpacing={0.6}>
        {refSoucastky} · {nazev.toUpperCase()}
      </text>
      <text x={sirka - 8} y={14} textAnchor="end" fontFamily="var(--font-mono)" fontSize={9.5} fontWeight={700} style={{ fill: rezim === 'CC' ? 'var(--warn)' : 'var(--ok)' }}>
        {rezim}
      </text>
      <rect x={6} y={20} width={sirka - 12} height={vyska - 26} rx={2} style={{ fill: 'var(--chrome)', stroke: 'var(--line2)' }} />
      {radky.map((r, i) => (
        <text key={i} x={sirka - 12} y={44 + i * 24} textAnchor="end" className="t" fontFamily="var(--font-mono)" fontSize={radky.length > 1 ? 17 : r.length > 14 ? 13 : 19} fontWeight={600} data-testid={`panel-udaj-${refSoucastky}-${i}`}>
          {s ? r : 'součástka chybí'}
        </text>
      ))}
    </g>
  );
}
