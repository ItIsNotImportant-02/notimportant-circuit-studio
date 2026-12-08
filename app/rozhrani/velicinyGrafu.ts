/**
 * Veličiny pro grafy (body 67 a 68): osa analýzy (čas, kmitočet, rozmítané napětí), šipky U a I ze
 * schématu, napětí uzlů a proudy součástek. Každá veličina je vektor přes všechny body analýzy;
 * hodnoty se počítají až na vyžádání (proudy ve vodičích v každém bodě jsou dražší).
 */
import type { Blok, InstanceBloku, Obvod, VysledekAnalyzy } from '../jadro/model';
import type { MapaVysledku } from '../jadro/netlist';
import type { OdvozeneSite } from '../jadro/geometrie';
import { napetiUzlu, proudSoucastky, modul } from '../jadro/vysledky';
import { uzelVBode, indexNapeti, proudSipky } from '../jadro/sipky';
import { jmenaUzlu, zobrazUzel } from '../jadro/uzly';
import { proudyVodicu } from './proudy';

export type SkupinaVeliciny = 'Osa' | 'Šipky' | 'Napětí uzlů' | 'Proudy';

export interface VelicinaGrafu {
  /** osa | s:<id šipky> | u:<uzel> | i:<ref> */
  id: string;
  nazev: string;
  jednotka: string;
  skupina: SkupinaVeliciny;
  /** hodnoty (u AC modul) */
  readonly y: Array<number | null>;
}

/** Starší id osy DC rozmítání (bod 67). */
export const normalizujId = (id: string) => (id === 'sweep' ? 'osa' : id);

function lina(f: () => Array<number | null>): { readonly y: Array<number | null> } {
  let c: Array<number | null> | undefined;
  return {
    get y() {
      return (c ??= f());
    },
  };
}

export function velicinyAnalyzy(
  a: VysledekAnalyzy,
  mapa: MapaVysledku,
  obvod: Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>,
  site: OdvozeneSite | undefined,
  defBloku: (b: InstanceBloku) => Pick<Blok, 'porty' | 'symbol'> | undefined = () => undefined,
): VelicinaGrafu[] {
  const ac = a.typ === 'ac';
  const x = a.vektory[a.osa ?? '']?.re ?? [];
  const n = x.length;
  const out: VelicinaGrafu[] = [];
  const osa = a.typ === 'tran' ? { nazev: 't', jednotka: 's' } : ac ? { nazev: 'f', jednotka: 'Hz' } : { nazev: a.osa && a.osa !== 'v-sweep' ? a.osa : 'U zdroje (rozmítané)', jednotka: 'V' };
  out.push({ id: 'osa', ...osa, skupina: 'Osa', y: x });

  const hodnoty = (v: { re: number[]; im?: number[] } | undefined) => (v ? (ac ? modul(v as never) : v.re) : undefined);
  const nap = (u: string | undefined): { re: number[]; im?: number[] } | undefined => (u === undefined ? undefined : u === '0' ? { re: new Array(n).fill(0), im: ac ? new Array(n).fill(0) : undefined } : napetiUzlu(a, mapa, u));
  const proudy: Record<string, { re: number[]; im?: number[] }> = {};
  for (const ref of Object.keys(mapa.proudy)) {
    const v = proudSoucastky(a, mapa, ref);
    if (v && v.re.length === n) proudy[ref] = v;
  }
  const bod = (i: number, slozka: 're' | 'im' = 're') => Object.fromEntries(Object.entries(proudy).map(([k, v]) => [k, (slozka === 're' ? v.re : (v.im ?? []))[i] ?? 0]));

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
      out.push({
        id: `s:${s.id}`,
        nazev: `U_${index}`,
        jednotka: 'V',
        skupina: 'Šipky',
        ...lina(() => {
          const re = va.re.map((v, i) => v - vb.re[i]);
          if (!ac) return re;
          const im = va.re.map((_, i) => (va.im?.[i] ?? 0) - (vb.im?.[i] ?? 0));
          return re.map((r, i) => Math.hypot(r, im[i]));
        }),
      });
    } else {
      const prvni = proudSipky(obvod, s, bod(0), []);
      // AC: proud ve vodiči by potřeboval komplexní rozložení → jen šipky na součástkách
      if (!prvni.ref && ac) continue;
      out.push({
        id: `s:${s.id}`,
        nazev: `I_${s.popis ?? prvni.ref ?? s.id}`,
        jednotka: 'A',
        skupina: 'Šipky',
        ...lina(() => {
          if (prvni.ref) {
            const v = proudy[prvni.ref];
            if (!v) return new Array(n).fill(null);
            const znamenko = Math.sign(proudSipky(obvod, s, { [prvni.ref]: 1 }, []).i ?? 1);
            return ac ? modul(v as never) : v.re.map((x) => znamenko * x);
          }
          useky ??= Array.from({ length: n }, (_, i) => proudyVodicu(obvod, bod(i)));
          return useky.map((u, i) => proudSipky(obvod, s, bod(i), u).i ?? null);
        }),
      });
    }
  }
  for (const u of Object.keys(mapa.uzly)) {
    if (u === '0') continue;
    const v = nap(u);
    if (v) out.push({ id: `u:${u}`, nazev: `U(${u})`, jednotka: 'V', skupina: 'Napětí uzlů', ...lina(() => hodnoty(v)!) });
  }
  for (const [ref, v] of Object.entries(proudy)) out.push({ id: `i:${ref}`, nazev: `I(${ref})`, jednotka: 'A', skupina: 'Proudy', ...lina(() => hodnoty(v)!) });
  return out;
}

/** Zpětná kompatibilita (bod 67). */
export function velicinyDC(...a: Parameters<typeof velicinyAnalyzy>): VelicinaGrafu[] {
  return velicinyAnalyzy(...a).map((v) => (v.id === 'osa' ? Object.assign(v, { id: 'sweep' }) : v));
}

/** Výchozí osy: X = osa analýzy (u DC šipka U, je-li i šipka I), Y = šipka proudu, jinak vybrané uzly. */
export function vychoziOsyDC(veliciny: VelicinaGrafu[], uzly: string[]): { x: string; y: string[] } {
  const osa = veliciny.find((v) => v.skupina === 'Osa')?.id ?? 'osa';
  const sipkaI = veliciny.find((v) => v.skupina === 'Šipky' && v.jednotka === 'A');
  if (sipkaI) {
    const sipkaU = veliciny.find((v) => v.skupina === 'Šipky' && v.jednotka === 'V');
    return { x: sipkaU?.id ?? osa, y: [sipkaI.id] };
  }
  return { x: osa, y: uzly.map((u) => `u:${u}`).filter((id) => veliciny.some((v) => v.id === id)) };
}
