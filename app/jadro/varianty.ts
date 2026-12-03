/**
 * Varianty bloku (chyba 53): jedno rozhraní (porty, značka, společné parametry) a víc vnitřků.
 * Základní `blok.vnitrek` je varianta „idealni“, další jsou v `blok.varianty`.
 * V obvodu si instance variantu vybere sama (`InstanceBloku.varianta`), jinak podle globálního
 * přepínače modelů: Ideální → ideální, Reálné → první reálná, Díly → první s díly (nebo reálná).
 */
import type { Blok, Hlaseni, InstanceBloku, Uroven, VariantaBloku } from './model';

export const ID_IDEALNI = 'idealni';

export interface PopisVarianty {
  id: string;
  nazev: string;
  druh: VariantaBloku['druh'];
}

/** Všechny varianty bloku včetně základní ideální. */
export function variantyBloku(blok: Pick<Blok, 'varianty'>): PopisVarianty[] {
  return [{ id: ID_IDEALNI, nazev: 'Ideální', druh: 'idealni' }, ...(blok.varianty ?? []).map((v) => ({ id: v.id, nazev: v.nazev, druh: v.druh }))];
}

/** Která varianta se v obvodu použije. */
export function vyberVariantu(blok: Pick<Blok, 'varianty'>, instance: Pick<InstanceBloku, 'varianta'> | undefined, uroven: Uroven): string {
  const v = blok.varianty ?? [];
  const pevna = instance?.varianta;
  if (pevna && pevna !== 'auto') return pevna === ID_IDEALNI || v.some((x) => x.id === pevna) ? pevna : ID_IDEALNI;
  if (uroven === 'dil') return (v.find((x) => x.druh === 'dil') ?? v.find((x) => x.druh === 'realna'))?.id ?? ID_IDEALNI;
  if (uroven === 'realna') return v.find((x) => x.druh === 'realna')?.id ?? ID_IDEALNI;
  return ID_IDEALNI;
}

/** Blok s vnitřkem a parametry zvolené varianty (rozhraní zůstává). */
export function blokVarianty(blok: Blok, id: string): Blok {
  if (id === ID_IDEALNI) return blok;
  const v = blok.varianty?.find((x) => x.id === id);
  if (!v) return blok;
  const navic = (v.parametry ?? []).filter((p) => !blok.parametry.some((q) => q.id === p.id));
  return { ...blok, vnitrek: v.vnitrek, parametry: [...blok.parametry, ...navic] };
}

/** Krátký štítek varianty na značku (I, R, D). */
export function stitekVarianty(druh: VariantaBloku['druh']): string {
  return druh === 'idealni' ? 'I' : druh === 'realna' ? 'R' : 'D';
}

/** Navrhne id nové varianty podle názvu (malá písmena, číslice, pomlčky), jedinečné v bloku. */
export function idVarianty(blok: Pick<Blok, 'varianty'>, nazev: string): string {
  const zaklad =
    nazev
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'varianta';
  const obsazene = new Set([ID_IDEALNI, ...(blok.varianty ?? []).map((v) => v.id)]);
  let id = zaklad;
  for (let i = 2; obsazene.has(id); i++) id = `${zaklad}-${i}`;
  return id;
}

/** Nová varianta jako kopie existující (Duplikovat variantu). */
export function duplikujVariantu(blok: Blok, zdroj: string, nazev: string, druh: VariantaBloku['druh']): VariantaBloku {
  const z = blokVarianty(blok, zdroj);
  const zv = blok.varianty?.find((x) => x.id === zdroj);
  return { id: idVarianty(blok, nazev), nazev, druh, vnitrek: structuredClone(z.vnitrek), parametry: zv?.parametry ? structuredClone(zv.parametry) : undefined };
}

/** Jména portů, která ve vnitřku dané varianty představují značky „port“. */
function portyVnitrku(v: Blok['vnitrek']): string[] {
  return [...new Set(v.soucastky.filter((s) => s.typ === 'port').map((s) => (s.hodnoty.nazev ?? s.ref).trim().replace(/[^A-Za-z0-9_]/g, '_')))];
}

/**
 * Kontrola rozhraní: každá varianta má přesně porty rozhraní (napájecí vývody smí ve variantě
 * chybět, ideální varianta je nepoužívá).
 */
export function kontrolaVariant(blok: Blok): Hlaseni[] {
  const out: Hlaseni[] = [];
  const rozhrani = blok.porty.map((p) => p.id);
  const napajeci = new Set(blok.porty.filter((p) => p.smer === 'napajeni').map((p) => p.id));
  for (const v of blok.varianty ?? []) {
    const ve = portyVnitrku(v.vnitrek);
    const chybi = rozhrani.filter((p) => !ve.includes(p) && !napajeci.has(p));
    const navic = ve.filter((p) => !rozhrani.includes(p));
    if (chybi.length) out.push({ uroven: 'chyba', kod: 'varianta-chybi-port', zprava: `Varianta „${v.nazev}“ nemá port ${chybi.join(', ')} z rozhraní bloku.`, reseni: 'Přidej do zapojení varianty značku Port se stejným jménem.', ref: [] });
    if (navic.length) out.push({ uroven: 'chyba', kod: 'varianta-port-navic', zprava: `Varianta „${v.nazev}“ má port ${navic.join(', ')}, který rozhraní bloku nemá.`, reseni: 'Porty patří do rozhraní: přidej je do ideální varianty, nebo je ve variantě přejmenuj či smaž.', ref: [] });
  }
  const ids = (blok.varianty ?? []).map((v) => v.id);
  const dvojite = ids.find((x, i) => ids.indexOf(x) !== i || x === ID_IDEALNI);
  if (dvojite) out.push({ uroven: 'chyba', kod: 'varianta-id', zprava: `Id varianty „${dvojite}“ je použité dvakrát (nebo je vyhrazené pro ideální variantu).`, ref: [] });
  return out;
}

/** Výchozí napětí globální napájecí sítě podle jména (VCC = +15 V, VEE = −15 V, VSS = 0 V). */
export function vychoziNapajeni(sit: string, nastaveni?: Record<string, string>): string {
  const n = nastaveni?.[sit];
  if (n !== undefined) return n;
  if (/^(VEE|VNEG|VN|V_|VMINUS|V_MINUS)$/i.test(sit)) return '-15';
  if (/^VSS$/i.test(sit)) return '0';
  if (/^VDD$/i.test(sit)) return '5';
  return '15';
}
