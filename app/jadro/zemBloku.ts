/**
 * Zemní porty bloku (GND, GND_2… se směrem „zem“). Uvnitř bloku se zem nepřipojuje ke globálnímu
 * uzlu 0, ale k síti prvního zemního portu, a všechny zemní porty tvoří jednu vnitřní síť.
 * Jinak by porty visely naprázdno a co je venku připojené jen na ně, by plavalo
 * (blok z ohraničení se dvěma zemními průchody).
 */
import type { Blok, InstanceBloku, Soucastka } from './model';

export function zemniPortyBloku(blok: Pick<Blok, 'porty'>): string[] {
  return blok.porty.filter((p) => p.id !== '0' && (p.smer === 'zem' || /^gnd(_\d+)?$/i.test(p.id))).map((p) => p.id);
}

export function vnitrekSeZemniSiti(blok: Pick<Blok, 'porty' | 'vnitrek'>): {
  soucastky: Soucastka[];
  bloky: InstanceBloku[];
  lokalni?: string;
  zemniPorty: string[];
} {
  const zemniPorty = zemniPortyBloku(blok);
  if (!zemniPorty.length) return { soucastky: blok.vnitrek.soucastky, bloky: blok.vnitrek.bloky, zemniPorty };
  const lokalni = zemniPorty[0];
  const preved = (u: string) => (u === '0' ? lokalni : u);
  return {
    soucastky: blok.vnitrek.soucastky.map((x) => ({ ...x, piny: x.piny.map(preved) })),
    bloky: blok.vnitrek.bloky.map((x) => ({ ...x, piny: x.piny.map(preved) })),
    lokalni,
    zemniPorty,
  };
}
