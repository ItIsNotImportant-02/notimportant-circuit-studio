/**
 * Šipky napětí a proudu a panely přístrojů ve schématu. Čtou poslední výsledek simulace
 * (pracovní bod, okamžitý stav přechodového děje nebo fázory z AC analýzy).
 */
import { useMemo } from 'react';
import { G } from '../symboly';
import { proudyVodicu } from '../proudy';
import { jmenaUzlu, zobrazUzel } from '../../jadro/uzly';
import { uzelVBode, indexNapeti, proudSipky, textHodnoty, rozdilFazoru, modulFazoru, type Fazor, type UsekProudu } from '../../jadro/sipky';
import { formatujHodnotu, zkusParsovat, formatujSpice } from '../../jadro/jednotky';
import { useStav } from '../stav';
import { najdiAnalyzu, napetiUzlu } from '../../jadro/vysledky';
import { obrazOsciloskopu, autoset, VYCHOZI_OSCILOSKOP } from '../../jadro/pristroje';
import type { Blok, Bod, InstanceBloku, Obvod, Sipka, ZobrazeniAC } from '../../jadro/model';
import { polohyPinuBloku, type OdvozeneSite } from '../../jadro/geometrie';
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

/**
 * Napětí mezi dvěma uzly jako text (sdílí šipky napětí i popisky uzlů):
 * stejnosměrně / okamžitě, nebo jako fázor podle nastavení.
 */
export function napetiMeziUzly(
  ua: string | undefined,
  ub: string | undefined,
  elektrika: Elektrika | undefined,
  nastaveni: NastaveniVelicin,
  volby: { zobrazeni?: 'auto' | ZobrazeniAC; rezim?: 'auto' | 'okamzita' | 'fazor' } = {},
): { text: string; cislo?: number; fazor?: Fazor } {
  const fazor = chceFazor({ rezim: volby.rezim }, nastaveni);
  const zobrazeni = volby.zobrazeni && volby.zobrazeni !== 'auto' ? volby.zobrazeni : nastaveni.zobrazeni;
  if (!elektrika) return { text: 'spusť simulaci' };
  if (!ua || !ub) return { text: 'konec šipky není na uzlu' };
  if (fazor) {
    const f = rozdilFazoru(ua === '0' ? { re: 0, im: 0 } : elektrika.ac?.napeti[ua], ub === '0' ? { re: 0, im: 0 } : elektrika.ac?.napeti[ub]);
    if (!f || !elektrika.ac) return { text: 'spusť AC analýzu' };
    return { text: textHodnoty({ fazor: f }, 'V', zobrazeni), fazor: f };
  }
  const v = (u: string) => (u === '0' ? 0 : elektrika.napeti[u]);
  const cislo = (v(ua) ?? NaN) - (v(ub) ?? NaN);
  return { text: textHodnoty({ cislo }, 'V', zobrazeni), cislo };
}

/** Spočítá a popíše hodnotu šipky. */
export function useHodnotySipek({ obvod, site, elektrika, nastaveni, defBloku }: Kontext): Record<string, HodnotaVeliciny> {
  const nazvy = useMemo(() => jmenaUzlu(obvod.soucastky, obvod.bloky), [obvod.soucastky, obvod.bloky]);
  const sipky = obvod.kresba?.sipky ?? [];
  const potrebaProudu = sipky.some((s) => s.druh === 'proud');
  const useky = useMemo<{ dc: UsekProudu[]; re?: UsekProudu[]; im?: UsekProudu[] }>(() => {
    if (!elektrika || !potrebaProudu) return { dc: [] };
    // vývody bloků: proud do portů ze simulace (jinak je ostrov s blokem neznámý)
    const piny = obvod.bloky.flatMap((b) => {
      const d = defBloku(b);
      return d ? polohyPinuBloku(b, d).map((bod, i) => ({ bod, i: elektrika.portyBloku?.[b.ref]?.[i] })) : [];
    });
    const dc = proudyVodicu(obvod, elektrika.proudy, piny);
    if (!elektrika.ac) return { dc };
    const bezProudu = piny.map((p) => ({ bod: p.bod }));
    const re = Object.fromEntries(Object.entries(elektrika.ac.proudy).map(([k, f]) => [k, f.re]));
    const im = Object.fromEntries(Object.entries(elektrika.ac.proudy).map(([k, f]) => [k, f.im]));
    return { dc, re: proudyVodicu(obvod, re, bezProudu), im: proudyVodicu(obvod, im, bezProudu) };
  }, [obvod, elektrika, potrebaProudu, defBloku]);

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
        out[s.id] = { znacka: 'U', index, ...napetiMeziUzly(ua, ub, elektrika, nastaveni, s) };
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

/** Malý zámek u zamčeného prvku (x, y = levý dolní roh). */
export function Zamek({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x},${y})`} data-zamek="" pointerEvents="none">
      <path d="M1.5 -5.5v-2a2.5 2.5 0 0 1 5 0v2" fill="none" style={{ stroke: 'var(--muted)' }} strokeWidth={1.1} />
      <rect x={0} y={-5.5} width={8} height={5.5} rx={1} style={{ fill: 'var(--muted)' }} />
    </g>
  );
}

/**
 * Šipka napětí: čára vedle spojnice bodů s otevřeným hrotem. Šipka proudu: na vodiči, plný trojúhelník.
 * Čáru i popisek jde odtáhnout zvlášť (posun, posunPopisku); body a spojnice jsou vidět jen u vybrané šipky.
 */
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
  const px = (s.posun?.x ?? 0) * G;
  const py = (s.posun?.y ?? 0) * G;
  const z = { x: a.x + d.x * zkrat + n.x * odsaz + px, y: a.y + d.y * zkrat + n.y * odsaz + py };
  const k = { x: b.x - d.x * zkrat + n.x * odsaz + px, y: b.y - d.y * zkrat + n.y * odsaz + py };
  const hrot = (p: Bod, delka: number, sirka: number) => [
    { x: p.x - d.x * delka + n.x * sirka, y: p.y - d.y * delka + n.y * sirka },
    { x: p.x - d.x * delka - n.x * sirka, y: p.y - d.y * delka - n.y * sirka },
  ];
  const m = { x: (z.x + k.x) / 2, y: (z.y + k.y) / 2 };
  const stit = { x: m.x + n.x * (napeti ? 12 : 13) + (s.posunPopisku?.x ?? 0) * G, y: m.y + n.y * (napeti ? 12 : 13) + (s.posunPopisku?.y ?? 0) * G };
  const kotva = s.posunPopisku ? 'start' : n.x > 0.5 ? 'start' : n.x < -0.5 ? 'end' : 'middle';
  const [h1, h2] = hrot(napeti ? k : { x: m.x + d.x * 6, y: m.y + d.y * 6 }, napeti ? 9 : 11, napeti ? 4.5 : 5);
  const hrotProudu = { x: m.x + d.x * 6, y: m.y + d.y * 6 };
  const tah = s.zamceno ? undefined : 'move';
  return (
    <g data-sipka={s.id} className="prvek" data-testid={`sipka-${s.id}`} data-zamceno={s.zamceno ? '' : undefined}>
      <path d={`M${z.x} ${z.y}L${k.x} ${k.y}`} stroke="transparent" strokeWidth={12} className="zasah" data-tah="cara" style={{ cursor: tah }} />
      {vybrana && <path d={`M${z.x} ${z.y}L${k.x} ${k.y}`} style={{ stroke: 'var(--accent)' }} strokeOpacity={0.3} strokeWidth={8} pointerEvents="none" />}
      {vybrana && (
        // body, ke kterým šipka patří, a spojnice k nim: jen u vybrané šipky
        <g data-testid={`body-sipky-${s.id}`} pointerEvents="none">
          <circle cx={a.x} cy={a.y} r={2.4} style={{ fill: barva }} />
          <circle cx={b.x} cy={b.y} r={2.4} style={{ fill: barva }} />
          <path d={`M${a.x} ${a.y}L${z.x} ${z.y}M${b.x} ${b.y}L${k.x} ${k.y}`} style={{ stroke: barva }} strokeWidth={0.8} strokeDasharray="2 2" />
        </g>
      )}
      {napeti && (
        <>
          <path d={`M${z.x} ${z.y}L${k.x} ${k.y}`} style={{ stroke: barva }} strokeWidth={1.5} pointerEvents="none" />
          {/* otevřený hrot: dvě krátké čárky */}
          <path d={`M${h1.x} ${h1.y}L${k.x} ${k.y}L${h2.x} ${h2.y}`} style={{ stroke: barva }} strokeWidth={1.5} fill="none" strokeLinecap="round" strokeLinejoin="round" data-hrot="otevreny" pointerEvents="none" />
        </>
      )}
      {!napeti && (
        <>
          <path d={`M${z.x} ${z.y}L${k.x} ${k.y}`} style={{ stroke: barva }} strokeWidth={1.2} strokeOpacity={0.6} pointerEvents="none" />
          {/* zavřený plný trojúhelník */}
          <path d={`M${h1.x} ${h1.y}L${hrotProudu.x} ${hrotProudu.y}L${h2.x} ${h2.y}z`} style={{ fill: barva, stroke: barva }} strokeWidth={1} strokeLinejoin="round" data-hrot="plny" pointerEvents="none" />
        </>
      )}
      {vybrana && s.posunPopisku && <path d={`M${m.x} ${m.y}L${stit.x} ${stit.y}`} style={{ stroke: barva }} strokeWidth={0.7} strokeDasharray="2 2" pointerEvents="none" />}
      <text x={stit.x} y={stit.y + 4} textAnchor={kotva} fontFamily="var(--font-mono)" fontSize={11} data-tah="stitek" data-testid={`stitek-sipky-${s.id}`} style={{ cursor: tah }}>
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
      {s.zamceno && vybrana && <Zamek x={k.x + 4} y={k.y - 4} />}
    </g>
  );
}

/** Hodnota z posuvníku na 3 platné číslice v zápisu pro SPICE (5,12 → „5.12“, 0,1 → „100m“). */
export function hodnotaZPosuvniku(x: number): string {
  if (!Number.isFinite(x) || x <= 0) return '0';
  return formatujSpice(Number(x.toPrecision(3)));
}

/** Ovladač (posuvník) na panelu laboratorního zdroje: mění hodnotu živě, celý tah = jeden krok Zpět. */
function Ovladac({ popis, jednotka, hodnota, max, onZmena, onStart, test, y, sirka }: { popis: string; jednotka: string; hodnota: number; max: number; onZmena: (x: number) => void; onStart: () => void; test: string; y: number; sirka: number }) {
  const krok = max / 1000;
  return (
    <foreignObject x={6} y={y} width={sirka - 12} height={22}>
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 6, height: 22, fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--muted)' }}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <span style={{ width: 12 }}>{popis}</span>
        <input
          type="range"
          min={0}
          max={max}
          step={krok}
          value={Math.min(max, Math.max(0, hodnota))}
          data-testid={test}
          aria-label={`${popis} (0 až ${formatujHodnotu(max, jednotka, { cislic: 3 })})`}
          style={{ flex: 1, accentColor: 'var(--accent)', margin: 0 }}
          onPointerDown={onStart}
          onKeyDown={onStart}
          onChange={(e) => onZmena(Number(e.target.value))}
        />
        <span style={{ width: 52, textAlign: 'right', whiteSpace: 'nowrap', color: 'var(--text)' }} title={`rozsah 0 až ${formatujHodnotu(max, jednotka, { cislic: 3 })}`}>
          {formatujHodnotu(hodnota, jednotka, { cislic: 3 })}
        </span>
      </div>
    </foreignObject>
  );
}

const BARVY_KANALU = ['#F5D90A', '#22D3EE', '#FF5FD2', '#4ADE80'];

/** Malá obrazovka osciloskopu ve schématu: kanály podle sond, nastavení automaticky (autoset). */
function PanelOsciloskopu({ id, refSoucastky, obvod, vybrany, zamceno, x, y }: { id: string; refSoucastky: string; obvod: Pick<Obvod, 'soucastky'>; vybrany: boolean; zamceno?: boolean; x: number; y: number }) {
  const v = useStav((s) => s.vysledek);
  const tran = v?.ok ? najdiAnalyzu(v, 'tran') : undefined;
  const sondy = obvod.soucastky.filter((s) => s.typ === 'sonda_osc');
  const W = 260;
  const H = 160;
  const klicSond = sondy.map((s) => `${s.ref}:${s.hodnoty.kanal}:${s.piny.join(',')}`).join('|');
  const obraz = useMemo(() => {
    if (!tran || !v?.mapa) return undefined;
    const t = tran.vektory.time?.re ?? [];
    const prubehy: Array<{ t: number[]; v: number[] } | undefined> = [undefined, undefined, undefined, undefined];
    for (const s of sondy) {
      const k = Number(s.hodnoty.kanal ?? '1') - 1;
      const u = s.piny[0];
      if (k < 0 || k > 3 || !u || prubehy[k]) continue;
      const hrot = u === '0' ? t.map(() => 0) : napetiUzlu(tran, v.mapa, u)?.re;
      const zem = !s.piny[1] || s.piny[1] === '0' ? undefined : napetiUzlu(tran, v.mapa, s.piny[1])?.re;
      if (hrot) prubehy[k] = { t, v: zem ? hrot.map((x, i) => x - (zem[i] ?? 0)) : hrot };
    }
    const n = structuredClone(VYCHOZI_OSCILOSKOP);
    const prvni = prubehy.findIndex(Boolean);
    if (prvni < 0) return { stopy: [], n, spusteno: false };
    const a = autoset(prubehy[prvni]!.t, prubehy[prvni]!.v);
    n.casNaDilek = a.casNaDilek;
    n.trigger = { ...n.trigger, zdroj: prvni, uroven: a.uroven };
    prubehy.forEach((p, i) => {
      n.kanaly[i].zapnuto = !!p;
      if (p?.v.length) n.kanaly[i].voltNaDilek = autoset(p.t, p.v).voltNaDilek;
    });
    return { ...obrazOsciloskopu(prubehy, n, 260), n };
  }, [tran, v, klicSond]); // eslint-disable-line react-hooks/exhaustive-deps
  const sx = (q: number) => 6 + ((q + 5) * (W - 12)) / 10;
  const sy = (q: number) => 22 + ((4 - q) * (H - 44)) / 8;
  return (
    <g data-panel={id} className="prvek" transform={`translate(${x},${y})`} data-testid={`panel-${refSoucastky}`}>
      <rect width={W} height={H} rx={4} className="blk" style={{ stroke: vybrany ? 'var(--accent)' : 'var(--ink)', cursor: zamceno ? undefined : 'move' }} strokeWidth={vybrany ? 2 : 1.3} />
      <text x={8} y={14} className="m" fontFamily="var(--font-mono)" fontSize={9.5} letterSpacing={0.6}>
        OSCILOSKOP · {sondy.map((s) => `CH${s.hodnoty.kanal ?? '1'}`).join(' ')}
      </text>
      <rect x={6} y={20} width={W - 12} height={H - 40} rx={2} fill="#0B0E0C" />
      {Array.from({ length: 11 }, (_, i) => (
        <path key={`x${i}`} d={`M${sx(i - 5)} ${sy(4)}V${sy(-4)}`} stroke="#1D2A21" strokeWidth={i === 5 ? 1.2 : 0.8} />
      ))}
      {Array.from({ length: 9 }, (_, i) => (
        <path key={`y${i}`} d={`M${sx(-5)} ${sy(i - 4)}H${sx(5)}`} stroke="#1D2A21" strokeWidth={i === 4 ? 1.2 : 0.8} />
      ))}
      {obraz?.stopy.map((st) => (
        <polyline key={st.kanal} data-stopa={st.kanal + 1} fill="none" stroke={BARVY_KANALU[st.kanal]} strokeWidth={1.4} points={st.body.map(([a, b]) => `${sx(a)},${sy(b)}`).join(' ')} />
      ))}
      {!obraz && (
        <text x={W / 2} y={H / 2} textAnchor="middle" fill="#9FB3A5" fontFamily="var(--font-mono)" fontSize={10.5}>
          {tran ? 'žádná sonda' : 'spusť přechodový děj'}
        </text>
      )}
      <text x={8} y={H - 8} className="m" fontFamily="var(--font-mono)" fontSize={9.5} data-testid={`osc-meritko-${refSoucastky}`}>
        {obraz ? `${formatujHodnotu(obraz.n.casNaDilek, 's/d', { cislic: 3 })} · ${obraz.n.kanaly.map((k, i) => (k.zapnuto ? `CH${i + 1} ${formatujHodnotu(k.voltNaDilek, 'V/d', { cislic: 2 })}` : '')).filter(Boolean).join(' · ')}` : '—'}
      </text>
      {zamceno && <Zamek x={W - 12} y={-3} />}
    </g>
  );
}

/** Panel přístroje ve schématu: živý displej voltmetru, ampérmetru nebo laboratorního zdroje. */
export function PanelSchematu({ id, refSoucastky, bod, obvod, elektrika, nastaveni, vybrany, zamceno, interaktivni }: { id: string; refSoucastky: string; bod: Bod; obvod: Pick<Obvod, 'soucastky'>; elektrika?: Elektrika; nastaveni: NastaveniVelicin; vybrany: boolean; zamceno?: boolean; interaktivni?: boolean }) {
  const s = obvod.soucastky.find((x) => x.ref === refSoucastky);
  const x = bod.x * G;
  const y = bod.y * G;
  const sirka = 176;
  const st = useStav.getState;
  const jeZdroj = s?.typ === 'zdroj_lab';
  const vyska = jeZdroj ? (interaktivni ? 134 : 84) : 66;
  if (s?.typ === 'sonda_osc') return <PanelOsciloskopu id={id} refSoucastky={refSoucastky} obvod={obvod} vybrany={vybrany} zamceno={zamceno} x={bod.x * G} y={bod.y * G} />;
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
      <rect width={sirka} height={vyska} rx={4} className="blk" style={{ stroke: vybrany ? 'var(--accent)' : 'var(--ink)', cursor: zamceno ? undefined : 'move' }} strokeWidth={vybrany ? 2 : 1.3} />
      {zamceno && <Zamek x={sirka - 12} y={-3} />}
      {jeZdroj && interaktivni && s && (() => {
        const umax = zkusParsovat(s.hodnoty.umax ?? '30') ?? 30;
        const imax = zkusParsovat(s.hodnoty.imax ?? '1') ?? 1;
        const nastavZdroj = (param: string, x: number) =>
          st().zmen((o) => {
            const z = o.soucastky.find((y) => y.ref === refSoucastky);
            if (z) z.hodnoty[param] = hodnotaZPosuvniku(x);
            return o;
          }, true);
        const start = () => st().zmen((o) => o);
        return (
          <>
            <Ovladac popis="U" jednotka="V" hodnota={zkusParsovat(s.hodnoty.napeti ?? '0') ?? 0} max={umax} onZmena={(x) => nastavZdroj('napeti', x)} onStart={start} test={`ovladac-${refSoucastky}-napeti`} y={84} sirka={sirka} />
            <Ovladac popis="I" jednotka="A" hodnota={zkusParsovat(s.hodnoty.omezeni ?? '0') ?? 0} max={imax} onZmena={(x) => nastavZdroj('omezeni', x)} onStart={start} test={`ovladac-${refSoucastky}-omezeni`} y={108} sirka={sirka} />
          </>
        );
      })()}
      <text x={8} y={14} className="m" fontFamily="var(--font-mono)" fontSize={9.5} letterSpacing={0.6}>
        {refSoucastky} · {nazev.toUpperCase()}
      </text>
      <text x={sirka - 8} y={14} textAnchor="end" fontFamily="var(--font-mono)" fontSize={9.5} fontWeight={700} style={{ fill: rezim === 'CC' ? 'var(--warn)' : 'var(--ok)' }}>
        {rezim}
      </text>
      <rect x={6} y={20} width={sirka - 12} height={(jeZdroj ? 84 : vyska) - 26} rx={2} style={{ fill: 'var(--chrome)', stroke: 'var(--line2)' }} />
      {radky.map((r, i) => (
        <text key={i} x={sirka - 12} y={44 + i * 24} textAnchor="end" className="t" fontFamily="var(--font-mono)" fontSize={radky.length > 1 ? 17 : r.length > 14 ? 13 : 19} fontWeight={600} data-testid={`panel-udaj-${refSoucastky}-${i}`}>
          {s ? r : 'součástka chybí'}
        </text>
      ))}
    </g>
  );
}
