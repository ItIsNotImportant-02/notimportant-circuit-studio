/**
 * Pás nástrojů editoru: skupiny a jejich pořadí, součástky ve skupině Součástky.
 * Uživatel si je upraví v Předvolbách (pravý klik na pás tam vede), uloží se v předvolbách.
 */
export const SKUPINY_PASU: Array<{ id: string; nazev: string; povinna?: boolean }> = [
  { id: 'kresleni', nazev: 'Kreslení (výběr, vodič, název uzlu, text, sonda, otočit)' },
  { id: 'soucastky', nazev: 'Součástky' },
  { id: 'bloky', nazev: 'Bloky (vložit, ohraničení, z výběru)' },
  { id: 'pristroje', nazev: 'Přístroje' },
  { id: 'veliciny', nazev: 'Veličiny (šipky U a I, zobrazení AC)' },
  { id: 'simulace', nazev: 'Simulace (analýza, Spustit, živě)', povinna: true },
  { id: 'modely', nazev: 'Modely a pohled' },
];

export const VYCHOZI_SOUCASTKY_PASU = ['rezistor', 'kondenzator', 'civka', 'zdroj_napeti', 'zdroj_proudu', 'zem'];

/** Pořadí viditelných skupin; neznámé id se zahodí, povinná skupina se vždy přidá. */
export function poradiPasu(ulozene?: string[]): string[] {
  const zname = new Set(SKUPINY_PASU.map((x) => x.id));
  const out = (ulozene?.length ? ulozene : SKUPINY_PASU.map((x) => x.id)).filter((id, i, a) => zname.has(id) && a.indexOf(id) === i);
  for (const x of SKUPINY_PASU) if (x.povinna && !out.includes(x.id)) out.push(x.id);
  return out;
}

/** Součástky ve skupině Součástky (typy v pořadí). */
export function soucastkyPasu(ulozene: string[] | undefined, existuje: (typ: string) => boolean): string[] {
  const s = ulozene?.length ? ulozene : VYCHOZI_SOUCASTKY_PASU;
  return s.filter((t, i, a) => existuje(t) && a.indexOf(t) === i);
}
