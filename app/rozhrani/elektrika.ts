import { najdiAnalyzu, napetiPracovnihoBodu, proudyPracovnihoBodu, stavVCase, interpoluj, napetiUzlu, proudSoucastky } from '../jadro/vysledky';
import type { Fazor } from '../jadro/sipky';
import type { VysledekObvodu } from '../jadro/simulace';
import type { Elektrika } from './komponenty/Platno';
import type { Blok, InstanceBloku } from '../jadro/model';
import type { MapaVysledku } from '../jadro/netlist';
import { vnitrekSeZemniSiti } from '../jadro/zemBloku';
import { blokVarianty } from '../jadro/varianty';

/**
 * Proudy tekoucí do portů bloku: součet proudů vnitřních dvoupólů připojených k uzlu portu.
 * Když je k portu připojený prvek s neznámým proudem (OZ, vnořený blok), port zůstane neznámý.
 */
function proudVnitrni(mb: MapaVysledku['bloky'][string], hodnota: (vec: string) => number | undefined, ref: string): number | undefined {
  let jm = mb.proudy[ref];
  if (!jm) return undefined;
  const otoc = jm.startsWith('-');
  if (otoc) jm = jm.slice(1);
  const x = hodnota(jm.toLowerCase()) ?? hodnota(jm.toLowerCase().replace(/^i\((.*)\)$/, '$1#branch'));
  return x === undefined ? undefined : otoc ? -x : x;
}

/** Proudy součástek uvnitř bloku (pro animaci rozbaleného bloku). */
function proudyVnitrku(def: Blok, mb: MapaVysledku['bloky'][string], hodnota: (vec: string) => number | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of def.vnitrek.soucastky) {
    const i = proudVnitrni(mb, hodnota, s.ref);
    if (i !== undefined && Number.isFinite(i)) out[s.ref] = i;
  }
  return out;
}

function proudyPortu(def: Blok, mb: MapaVysledku['bloky'][string], hodnota: (vec: string) => number | undefined): Array<number | undefined> {
  // zemní porty: uvnitř je zem (uzel 0) síť prvního zemního portu; další zemní porty jsou s ní
  // spojené zdrojem 0 V (V_zem_<port> port lokalni), jehož proud teče z portu do zemní sítě
  const vnitrek = vnitrekSeZemniSiti(def);
  const spojky = vnitrek.zemniPorty.slice(1).map((id) => ({ id, i: proudVnitrni(mb, hodnota, `__zem_${id}`) }));
  return def.porty.map((port) => {
    let soucet = 0;
    const spojka = spojky.find((x) => x.id === port.id);
    if (spojka) {
      if (spojka.i === undefined || !Number.isFinite(spojka.i)) return undefined;
      soucet += spojka.i;
    }
    if (port.id === vnitrek.lokalni) {
      for (const x of spojky) {
        if (x.i === undefined || !Number.isFinite(x.i)) return undefined;
        soucet -= x.i;
      }
    }
    for (const s of vnitrek.soucastky) {
      if (s.typ === 'port') continue;
      const idx = s.piny.map((p, i) => (p === port.id ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) continue;
      if (s.piny.length !== 2) return undefined;
      const i = proudVnitrni(mb, hodnota, s.ref);
      if (i === undefined || !Number.isFinite(i)) return undefined;
      for (const k of idx) soucet += k === 0 ? i : -i;
    }
    if (def.vnitrek.bloky.some((b) => b.piny.includes(port.id))) return undefined;
    return soucet;
  });
}

function portyVsech(bloky: InstanceBloku[], defBloku: (b: InstanceBloku) => Blok | undefined, mapa: MapaVysledku, hodnota: (vec: string) => number | undefined) {
  const portyBloku: Record<string, Array<number | undefined>> = {};
  const proudyBloku: Record<string, Record<string, number>> = {};
  for (const b of bloky) {
    const d0 = defBloku(b);
    const mb = mapa.bloky[b.ref];
    const d = d0 && mb?.varianta ? blokVarianty(d0, mb.varianta) : d0;
    if (d && mb) {
      portyBloku[b.ref] = proudyPortu(d, mb, hodnota);
      proudyBloku[b.ref] = proudyVnitrku(d, mb, hodnota);
    }
  }
  return { portyBloku, proudyBloku };
}


/** Fázory napětí uzlů a proudů součástek z AC analýzy na frekvenci nejbližší `f` (výchozí 1 kHz). */
export function fazoryAC(v: VysledekObvodu | undefined, f = 1000): Elektrika['ac'] {
  const a = najdiAnalyzu(v, 'ac');
  if (!a || !v?.mapa) return undefined;
  const osa = a.vektory[a.osa ?? 'frequency']?.re ?? [];
  if (!osa.length) return undefined;
  let k = 0;
  for (let i = 1; i < osa.length; i++) if (Math.abs(Math.log(osa[i] / f)) < Math.abs(Math.log(osa[k] / f))) k = i;
  const napeti: Record<string, Fazor> = {};
  for (const u of Object.keys(v.mapa.uzly)) {
    const x = napetiUzlu(a, v.mapa, u);
    if (x) napeti[u] = { re: x.re[k] ?? 0, im: x.im?.[k] ?? 0 };
  }
  napeti['0'] = { re: 0, im: 0 };
  const proudy: Record<string, Fazor> = {};
  for (const ref of Object.keys(v.mapa.proudy)) {
    const x = proudSoucastky(a, v.mapa, ref);
    if (x) proudy[ref] = { re: x.re[k] ?? 0, im: x.im?.[k] ?? 0 };
  }
  return { f: osa[k], napeti, proudy };
}

/** Napětí a proudy pro plátno: pracovní bod, nebo stav přechodového děje v čase `cas`. */
export function elektrikaZVysledku(v: VysledekObvodu | undefined, cas?: number, instanceBloku: InstanceBloku[] = [], defBloku: (b: InstanceBloku) => Blok | undefined = () => undefined, fAC?: number): Elektrika | undefined {
  const e = elektrikaBezAC(v, cas, instanceBloku, defBloku);
  if (!e) return e;
  const ac = fazoryAC(v, fAC);
  return ac ? { ...e, ac } : e;
}

function elektrikaBezAC(v: VysledekObvodu | undefined, cas: number | undefined, instanceBloku: InstanceBloku[], defBloku: (b: InstanceBloku) => Blok | undefined): Elektrika | undefined {
  if (!v?.mapa || !v.ok) return undefined;
  const mapa = v.mapa;
  const bloky_ = () => instanceBloku;
  const tran = najdiAnalyzu(v, 'tran');
  if (tran && cas !== undefined) {
    const s = stavVCase(tran, mapa, cas);
    const t = tran.vektory[tran.osa ?? 'time']?.re ?? [];
    const bloky: Record<string, Record<string, number>> = {};
    for (const [ref, b] of Object.entries(mapa.bloky)) {
      bloky[ref] = {};
      for (const [u, vec] of Object.entries(b.uzly)) {
        const x = vec === '0' ? undefined : tran.vektory[vec.toLowerCase()];
        bloky[ref][u] = vec === '0' ? 0 : x ? interpoluj(t, x.re, cas) : NaN;
      }
    }
    const hodnota = (vec: string) => {
      const x = tran.vektory[vec];
      return x ? interpoluj(t, x.re, cas) : undefined;
    };
    return { napeti: s.napeti, proudy: s.proudy, bloky, ...portyVsech(bloky_(), defBloku, mapa, hodnota), logika: Object.keys(mapa.vektory).length > 0, okamzite: true };
  }
  const op = najdiAnalyzu(v, 'op');
  if (!op) return undefined;
  const bloky: Record<string, Record<string, number>> = {};
  for (const [ref, b] of Object.entries(mapa.bloky)) {
    bloky[ref] = {};
    for (const [u, vec] of Object.entries(b.uzly)) bloky[ref][u] = vec === '0' ? 0 : (op.vektory[vec.toLowerCase()]?.re[0] ?? NaN);
  }
  return { napeti: napetiPracovnihoBodu(op, mapa), proudy: proudyPracovnihoBodu(op, mapa), bloky, ...portyVsech(bloky_(), defBloku, mapa, (vec) => op.vektory[vec]?.re[0]) };
}
