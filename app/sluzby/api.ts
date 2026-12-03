/** Seznam metod služeb, které smí volat rozhraní (přes IPC v Electronu nebo HTTP ve vývojovém režimu). */
import type { Sluzby } from './sluzby';

export const METODY_API = [
  'nactiPredvolby',
  'ulozPredvolby',
  'info',
  'otevriProstor',
  'vytvorProstor',
  'prehled',
  'definiceBloku',
  'nactiObvod',
  'ulozObvod',
  'smazObvod',
  'simuluj',
  'rozmitej',
  'porovnejUrovne',
  'monteCarlo',
  'netlist',
  'nactiBalik',
  'detailBloku',
  'novyBlok',
  'ulozKoncept',
  'testujBlok',
  'testujKnihovnu',
  'vydejVerzi',
  'smazBlok',
  'pripojClauda',
  'prejmenujBlok',
  'duplikujBlok',
  'porovnaniVzorcu',
  'charakteristika',
  'navrhy',
  'vyridNavrh',
  'pridejPozadavek',
  'rozdilVerzi',
  'blokZVyberu',
  'hledejDily',
  'ulozDil',
  'gmeOdkaz',
  'hledejTME',
  'export',
  'cloudoveSlozky',
  'presunDoCloudu',
  'zmenyProstoru',
  'cloudStav',
  'cloudPrihlas',
  'cloudOdhlas',
  'cloudOtevri',
  'cloudSynchronizuj',
  'cloudServerStav',
  'cloudServerNastav',
  'cloudServerUzivatel',
] as const satisfies ReadonlyArray<keyof Sluzby>;

export type MetodaApi = (typeof METODY_API)[number];

type Async<T> = T extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never;

/** Typ API, jak ho vidí rozhraní. */
export type Api = { [K in MetodaApi]: Async<Sluzby[K]> } & {
  /** dialog pro výběr složky (Electron); ve webovém režimu vrací undefined */
  vyberSlozku(titulek: string): Promise<string | undefined>;
  /** uložení souboru (Electron: dialog; web: stažení) */
  ulozSoubor(nazev: string, obsah: string, filtry?: Array<{ name: string; extensions: string[] }>): Promise<string | undefined>;
  /** prostředí: electron nebo web */
  prostredi: 'electron' | 'web';
};

export function jeMetodaApi(x: string): x is MetodaApi {
  return (METODY_API as readonly string[]).includes(x);
}
