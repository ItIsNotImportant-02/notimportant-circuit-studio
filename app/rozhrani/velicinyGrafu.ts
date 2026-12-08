/**
 * Veličiny pro osy grafu DC rozmítání (chyba 67): rozmítané napětí, šipky U a I ze schématu,
 * napětí uzlů a proudy součástek. Každá veličina je vektor přes všechny body rozmítání.
 */
import type { Blok, InstanceBloku, Obvod, VysledekAnalyzy } from '../jadro/model';
import type { MapaVysledku } from '../jadro/netlist';

import type { OdvozeneSite } from '../jadro/geometrie';
import { napetiUzlu, proudSoucastky } from '../jadro/vysledky';
import { uzelVBode, indexNapeti, proudSipky } from '../jadro/sipky';
import { jmenaUzlu, zobrazUzel } from '../jadro/uzly';
import { proudyVodicu } from './proudy';

export interface VelicinaGrafu {
  /** sweep | s:<id šipky> | u:<uzel> | i:<ref> */
  id: string;
  nazev: string;
  jednotka: 'V' | 'A';
  skupina: 'Rozmítání' | 'Šipky' | 'Napětí uzlů' | 'Proudy';
  y: Array<number | null>;
}

export function velicinyDC(
  dc: VysledekAnalyzy,
  mapa: MapaVysledku,
  obvod: Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>,
  site: OdvozeneSite | undefined,
  defBloku: (b: InstanceBloku) => Pick<Blok, 'porty' | 'symbol'> | undefined = () => undefined,
): VelicinaGrafu[] {
  const x = dc.vektory[dc.osa ?? '']?.re ?? [];
  const n = x.length;
  const out: VelicinaGrafu[] = [];
  const zdroj = dc.osa === 'v-sweep' || !dc.osa ? 'U zdroje' : dc.osa;
  out.push({ id: 'sweep', nazev: `${zdroj} (rozmítané)`, jednotka: 'V', skupina: 'Rozmítání', y: x });

  const nap = (u: string | undefined): number[] | undefined => (u === undefined ? undefined : u === '0' ? new Array(n).fill(0) : napetiUzlu(dc, mapa, u)?.re);
  const proudy: Record<string, number[]> = {};
  for (const ref of Object.keys(mapa.proudy)) {
    const v = proudSoucastky(dc, mapa, ref);
    if (v && v.re.length === n) proudy[ref] = v.re;
  }

  // šipky ze schématu
  const nazvy = jmenaUzlu(obvod.soucastky, obvod.bloky);
  let useky: Array<ReturnType<typeof proudyVodicu>> | undefined;
  for (const s of obvod.kresba?.sipky ?? []) {
    if (s.druh === 'napeti') {
      const ua = uzelVBode(obvod, site, s.a, defBloku);
      const ub = uzelVBode(obvod, site, s.b, defBloku);
      const va = nap(ua);
      const vb = nap(ub);
      if (!va || !vb) continue;
      const index = s.popis ?? indexNapeti(zobrazUzel(ua!, nazvy), zobrazUzel(ub!, nazvy));
      out.push({ id: `s:${s.id}`, nazev: `U_${index}`, jednotka: 'V', skupina: 'Šipky', y: va.map((v, i) => v - vb[i]) });
    } else {
      // na součástce stačí její proud; na vodiči rozložení proudů v každém bodě rozmítání
      const bod = (i: number) => Object.fromEntries(Object.entries(proudy).map(([k, v]) => [k, v[i]]));
      const prvni = proudSipky(obvod, s, bod(0), []);
      let y: Array<number | null>;
      let ref = prvni.ref;
      if (prvni.ref) y = Array.from({ length: n }, (_, i) => proudSipky(obvod, s, bod(i), []).i ?? null);
      else {
        useky ??= Array.from({ length: n }, (_, i) => proudyVodicu(obvod, bod(i)));
        y = useky.map((u, i) => proudSipky(obvod, s, bod(i), u).i ?? null);
        ref = undefined;
      }
      if (y.every((v) => v === null)) continue;
      out.push({ id: `s:${s.id}`, nazev: `I_${s.popis ?? ref ?? s.id}`, jednotka: 'A', skupina: 'Šipky', y });
    }
  }
  for (const u of Object.keys(mapa.uzly)) {
    if (u === '0') continue;
    const v = nap(u);
    if (v) out.push({ id: `u:${u}`, nazev: `U(${u})`, jednotka: 'V', skupina: 'Napětí uzlů', y: v });
  }
  for (const [ref, v] of Object.entries(proudy)) out.push({ id: `i:${ref}`, nazev: `I(${ref})`, jednotka: 'A', skupina: 'Proudy', y: v });
  return out;
}

/** Výchozí osy: X = rozmítání, Y = první šipka proudu, jinak vybrané uzly. */
export function vychoziOsyDC(veliciny: VelicinaGrafu[], uzly: string[]): { x: string; y: string[] } {
  const sipkaI = veliciny.find((v) => v.skupina === 'Šipky' && v.jednotka === 'A');
  if (sipkaI) {
    const sipkaU = veliciny.find((v) => v.skupina === 'Šipky' && v.jednotka === 'V');
    return { x: sipkaU?.id ?? 'sweep', y: [sipkaI.id] };
  }
  return { x: 'sweep', y: uzly.map((u) => `u:${u}`).filter((id) => veliciny.some((v) => v.id === id)) };
}
