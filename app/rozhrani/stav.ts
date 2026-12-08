/**
 * Stav rozhraní (zustand): obrazovka, předvolby, otevřený obvod s historií úprav, výběr, výsledky.
 */
import { create } from 'zustand';
import { useMemo } from 'react';
import { jmenaUzlu } from '../jadro/uzly';
import { api } from './api';
import { aktualizujPiny, type OdvozeneSite } from '../jadro/geometrie';
import type { ZobrazeniAC, Hlaseni, Analyza, BalikBloku, Blok, InstanceBloku, Obvod, OdkazNaBlok, Uroven, Rozmitani } from '../jadro/model';
import type { Predvolby } from '../sluzby/sluzby';
import type { VysledekObvodu } from '../jadro/simulace';
import type { PolozkaBloku, PolozkaObvodu } from '../jadro/prostor';

export type Obrazovka =
  | { typ: 'domov' }
  | { typ: 'editor' }
  | { typ: 'karta'; id: string; verze: OdkazNaBlok['verze'] }
  | { typ: 'editorBloku'; id: string }
  | { typ: 'katalog' }
  | { typ: 'pristroje' }
  | { typ: 'predvolby' };

export type Nastroj = { typ: 'vyber' } | { typ: 'vodic' } | { typ: 'navesti' } | { typ: 'text' } | { typ: 'sonda' } | { typ: 'sipkaU' } | { typ: 'sipkaI' } | { typ: 'ohraniceni' } | { typ: 'vlozit'; soucastka: string } | { typ: 'blok'; odkaz: OdkazNaBlok };

export interface Prehled {
  obvody: PolozkaObvodu[];
  bloky: PolozkaBloku[];
  prostor?: string;
  posledniObvod?: string;
  posledniBlok?: string;
}

export interface Hlaska {
  id: number;
  text: string;
  druh: 'info' | 'ok' | 'chyba';
}

/** Co se v editoru upravuje: obvod, nebo vnitřek bloku (koncept). */
export type Dokument = { druh: 'obvod' } | { druh: 'blok'; balik: BalikBloku; /** upravovaná varianta vnitřku (nic = ideální) */ varianta?: string };

type BezSiti = Obvod;

interface Stav {
  obrazovka: Obrazovka;
  predvolby?: Predvolby;
  info?: Awaited<ReturnType<typeof api.info>>;
  prehled?: Prehled;
  bloky: Map<string, Blok>;
  hlasky: Hlaska[];

  // editor
  dokument: Dokument;
  obvod?: Obvod;
  site?: OdvozeneSite;
  minule: Obvod[];
  budouci: Obvod[];
  /** dokument (balík bloku se symbolem a parametry) ke každému kroku historie */
  minuleDok: Dokument[];
  budouciDok: Dokument[];
  neulozeno: boolean;
  vyber: string[];
  nastroj: Nastroj;
  uroven: Uroven;
  pohled: 'bloky' | 'soucastky';
  rozbalene: string[];
  analyza: number;
  zivy: boolean;
  vysledek?: VysledekObvodu;
  rozmitani?: { r: Rozmitani; vysledky: Array<{ hodnota: string; vysledek: VysledekObvodu }> };
  pocitam: boolean;
  cas?: number;
  panelVysledku: boolean;
  zalozka: 'op' | 'grafy' | 'prubehy' | 'netlist' | 'zpravy';
  /** otevřený dialog z nabídky Soubor */
  souborDialog: '' | 'novyObvod' | 'novyBlok' | 'otevrit' | 'ulozitJako' | 'prostor';
  zoom: number;
  posun: { x: number; y: number };
  /** místo chyby vyznačené v obvodu (klik na hlášení); zmizí při dalším kliku nebo úpravě */
  zvyrazneni?: { refy: string[]; uzly: string[]; piny: Array<{ ref: string; pin: number }>; id: number };
  /** jak ukazovat střídavé veličiny na šipkách a panelech */
  zobrazeniAC: ZobrazeniAC;
  /** auto = fázor při AC analýze, okamžitá hodnota při přechodovém ději, jinak stejnosměrná */
  rezimSipek: 'auto' | 'okamzita' | 'fazor';
  /** frekvence, na které se čtou fázory z AC analýzy [Hz] */
  frekvenceAC: number;
  /** nakreslené ohraničení budoucího bloku (otevře dialog vytvoření bloku) */
  ohraniceni?: { x1: number; y1: number; x2: number; y2: number };

  navigace(o: Obrazovka): void;
  hlaska(text: string, druh?: Hlaska['druh']): void;
  start(): Promise<void>;
  obnovPrehled(): Promise<void>;
  obnovBloky(): Promise<void>;
  ulozPredvolby(z: Partial<Predvolby>): Promise<void>;
  otevriObvod(id: string): Promise<void>;
  novyObvod(id: string, nazev: string, predmet?: string): Promise<void>;
  otevriVnitrekBloku(balik: BalikBloku, varianta?: string): void;
  /** z editoru zapojení bloku zpět do editoru bloku (neuložené zapojení se nejdřív uloží) */
  zpetNaBlok(): Promise<void>;
  zmen(f: (o: Obvod) => Obvod, bezHistorie?: boolean, zmenaBloku?: (b: BalikBloku) => void): void;
  /** vyznačí místo hlášení v obvodu (a otevře Zprávy, když hlášení místo nemá) */
  ukazHlaseni(h: Hlaseni): void;
  zpet(): void;
  vpred(): void;
  uloz(): Promise<void>;
  simuluj(moznosti?: { analyzy?: Analyza[]; tichy?: boolean }): Promise<void>;
  rozmitej(r: Rozmitani): Promise<void>;
  defBloku(b: Pick<InstanceBloku, 'blok'>): Blok | undefined;
  set: (c: Partial<Stav>) => void;
}

let citacHlasek = 0;
let casovacZiveho: ReturnType<typeof setTimeout> | undefined;
let cisloBehu = 0;

const klic = (o: OdkazNaBlok) => `${o.id}@${o.verze}`;

function bezSiti(o: Obvod & { site?: unknown }): BezSiti {
  const { site: _s, ...zbytek } = o;
  void _s;
  return zbytek;
}

function ngspiceBezi(info: Stav['info']): boolean {
  return !!(info?.ngspice && !(info.ngspice as { chyba?: string }).chyba);
}

/**
 * Stav ngspice pro stavový řádek. Simulační proces startuje souběžně s oknem (a v režimu na pozadí
 * i později), takže první dotaz může selhat: zkoušet znovu, dokud ngspice neodpoví.
 */
async function nactiInfo(set: (z: Partial<Stav>) => void, pokusu = 8): Promise<void> {
  for (let i = 0; i < pokusu; i++) {
    try {
      const info = await api.info();
      set({ info });
      if (ngspiceBezi(info)) return;
    } catch {
      /* IPC ještě není připravené */
    }
    if (i + 1 < pokusu) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
}

export const useStav = create<Stav>((set, get) => ({
  obrazovka: { typ: 'domov' },
  bloky: new Map(),
  hlasky: [],
  dokument: { druh: 'obvod' },
  minule: [],
  budouci: [],
  minuleDok: [],
  budouciDok: [],
  neulozeno: false,
  vyber: [],
  nastroj: { typ: 'vyber' },
  uroven: 'idealni',
  pohled: 'bloky',
  rozbalene: [],
  analyza: 0,
  zivy: true,
  pocitam: false,
  panelVysledku: true,
  zalozka: 'op',
  souborDialog: '',
  zoom: 1,
  posun: { x: 0, y: 0 },
  zobrazeniAC: 'amp_faze',
  rezimSipek: 'auto',
  frekvenceAC: 1000,
  set: (c) => set(c),

  navigace(o) {
    set({ obrazovka: o });
  },

  hlaska(text, druh = 'info') {
    const id = ++citacHlasek;
    set({ hlasky: [...get().hlasky, { id, text, druh }] });
    setTimeout(() => set({ hlasky: get().hlasky.filter((h) => h.id !== id) }), druh === 'chyba' ? 9000 : 3500);
  },

  async start() {
    const predvolby = await api.nactiPredvolby();
    set({ predvolby });
    void nactiInfo(set);
    if (predvolby.pracovniProstor) {
      try {
        await get().obnovPrehled();
        await get().obnovBloky();
      } catch {
        set({ prehled: undefined });
      }
    }
  },

  async obnovPrehled() {
    set({ prehled: await api.prehled() });
  },

  async obnovBloky() {
    const defs = await api.definiceBloku();
    set({ bloky: new Map(defs.map((b) => [klic(b as OdkazNaBlok), b])) });
  },

  defBloku(b) {
    return get().bloky.get(klic(b.blok));
  },

  async ulozPredvolby(z) {
    // hned ukázat (zaškrtávátka, přepínače), uložení na disk doběhne na pozadí
    const p = get().predvolby;
    if (p) set({ predvolby: { ...p, ...z } });
    set({ predvolby: await api.ulozPredvolby(z) });
  },

  async otevriObvod(id) {
    const o = await api.nactiObvod(id);
    const a = aktualizujPiny(o, (b) => get().defBloku(b));
    set({ obvod: bezSiti(a), site: a.site, dokument: { druh: 'obvod' }, minule: [], budouci: [], minuleDok: [], budouciDok: [], neulozeno: false, vyber: [], vysledek: undefined, rozmitani: undefined, uroven: o.simulace.uroven, analyza: 0, cas: undefined, obrazovka: { typ: 'editor' }, rozbalene: o.bloky.filter((b) => b.rozbaleno).map((b) => b.ref) });
    get().ulozPredvolby({ posledniObvod: id }).catch(() => undefined);
    if (get().zivy) get().simuluj({ tichy: true });
  },

  async novyObvod(id, nazev, predmet) {
    const o: Obvod = { schema: 'nics-obvod/1', id, nazev, predmet, soucastky: [], bloky: [], kresba: { vodice: [], navesti: [] }, analyzy: [{ typ: 'op' }], simulace: { uroven: 'idealni' }, pristroje: [] };
    await api.ulozObvod(o);
    await get().obnovPrehled();
    await get().otevriObvod(id);
  },

  ukazHlaseni(h) {
    const refy = h.ref ?? [];
    const uzly = h.uzly ?? [];
    const piny = h.piny ?? [];
    if (!refy.length && !uzly.length && !piny.length) {
      // chyba bez místa: jen otevřít zprávy
      set({ panelVysledku: true, zalozka: 'zpravy', zvyrazneni: undefined });
      return;
    }
    set({ zvyrazneni: { refy, uzly, piny, id: Date.now() }, obrazovka: get().obrazovka.typ === 'editor' ? get().obrazovka : { typ: 'editor' } });
  },

  async zpetNaBlok() {
    const d = get().dokument;
    if (d.druh !== 'blok') return;
    if (get().neulozeno) await get().uloz();
    if (get().neulozeno) return; // uložení selhalo, zůstat
    get().navigace({ typ: 'editorBloku', id: d.balik.blok.id });
  },

  otevriVnitrekBloku(balik, varianta) {
    const vv = varianta && varianta !== 'idealni' ? balik.blok.varianty?.find((x) => x.id === varianta) : undefined;
    const v = vv?.vnitrek ?? balik.blok.vnitrek;
    const o: Obvod = { schema: 'nics-obvod/1', id: `blok-${balik.blok.id}`, nazev: `${balik.blok.nazev} – ${vv ? `varianta ${vv.nazev}` : 'vnitřek'}`, soucastky: v.soucastky, bloky: v.bloky, kresba: v.kresba ?? { vodice: [], navesti: [] }, analyzy: [{ typ: 'op' }], simulace: { uroven: 'idealni' } };
    const a = aktualizujPiny(o, (b) => get().defBloku(b));
    set({ obvod: bezSiti(a), site: a.site, dokument: { druh: 'blok', balik, varianta: vv?.id }, minule: [], budouci: [], minuleDok: [], budouciDok: [], neulozeno: false, vyber: [], vysledek: undefined, obrazovka: { typ: 'editor' }, pohled: 'soucastky' });
  },

  zmen(f, bezHistorie, zmenaBloku) {
    const o = get().obvod;
    if (!o) return;
    const n = f(structuredClone(o));
    const a = aktualizujPiny(n, (b) => get().defBloku(b));
    const dok = get().dokument;
    let novyDok = dok;
    if (zmenaBloku && dok.druh === 'blok') {
      const b = structuredClone(dok.balik);
      zmenaBloku(b);
      novyDok = { druh: 'blok', balik: b };
    }
    set({
      obvod: bezSiti(a),
      site: a.site,
      dokument: novyDok,
      minule: bezHistorie ? get().minule : [...get().minule.slice(-199), o],
      minuleDok: bezHistorie ? get().minuleDok : [...get().minuleDok.slice(-199), dok],
      budouci: bezHistorie ? get().budouci : [],
      budouciDok: bezHistorie ? get().budouciDok : [],
      neulozeno: true,
      zvyrazneni: bezHistorie ? get().zvyrazneni : undefined,
    });
    naplanujZivy(get);
  },

  zpet() {
    const { minule, obvod, budouci, minuleDok, budouciDok, dokument } = get();
    if (!minule.length || !obvod) return;
    const p = minule[minule.length - 1];
    const a = aktualizujPiny(p, (b) => get().defBloku(b));
    const d = minuleDok.length === minule.length ? minuleDok[minuleDok.length - 1] : dokument;
    set({ obvod: bezSiti(a), site: a.site, dokument: d, minule: minule.slice(0, -1), minuleDok: minuleDok.slice(0, -1), budouci: [obvod, ...budouci], budouciDok: [dokument, ...budouciDok], neulozeno: true, vyber: [] });
    naplanujZivy(get);
  },

  vpred() {
    const { minule, obvod, budouci, minuleDok, budouciDok, dokument } = get();
    if (!budouci.length || !obvod) return;
    const a = aktualizujPiny(budouci[0], (b) => get().defBloku(b));
    const d = budouciDok.length === budouci.length ? budouciDok[0] : dokument;
    set({ obvod: bezSiti(a), site: a.site, dokument: d, minule: [...minule, obvod], minuleDok: [...minuleDok, dokument], budouci: budouci.slice(1), budouciDok: budouciDok.slice(1), neulozeno: true, vyber: [] });
    naplanujZivy(get);
  },

  async uloz() {
    const { obvod, dokument } = get();
    if (!obvod) return;
    try {
      if (dokument.druh === 'blok') {
        const b = structuredClone(dokument.balik);
        const vnitrek = { soucastky: obvod.soucastky, bloky: obvod.bloky, kresba: obvod.kresba };
        const vv = dokument.varianta ? b.blok.varianty?.find((x) => x.id === dokument.varianta) : undefined;
        if (vv) vv.vnitrek = vnitrek;
        else b.blok.vnitrek = vnitrek;
        const r = await api.ulozKoncept(b, vv ? `úprava zapojení varianty ${vv.nazev}` : 'úprava zapojení');
        b.blok.porty = r.porty;
        set({ dokument: { druh: 'blok', balik: b, varianta: dokument.varianta }, neulozeno: false });
        const chyby = r.hlaseni.filter((h) => h.uroven === 'chyba');
        get().hlaska(chyby.length ? `Koncept uložen, ale má chyby: ${chyby.map((h) => h.zprava).join(' ')}` : 'Zapojení bloku uloženo do konceptu.', chyby.length ? 'chyba' : 'ok');
        await get().obnovBloky();
      } else {
        const ulozeny = await api.ulozObvod({ ...obvod, simulace: { ...obvod.simulace, uroven: get().uroven }, bloky: obvod.bloky.map((b) => ({ ...b, rozbaleno: get().rozbalene.includes(b.ref) || undefined })) });
        set({ obvod: { ...obvod, upraveno: ulozeny.upraveno }, neulozeno: false });
        if (ulozeny.konflikt) get().hlaska(`Obvod uložen. Mezitím ho změnil i jiný počítač, jeho verze je schovaná v ${ulozeny.konflikt}.`, 'chyba');
        else get().hlaska('Obvod uložen.', 'ok');
      }
      await get().obnovPrehled();
    } catch (e) {
      get().hlaska(`Uložení se nepovedlo: ${(e as Error).message}`, 'chyba');
    }
  },

  async simuluj(m = {}) {
    const { obvod, uroven, dokument, analyza } = get();
    if (!obvod || dokument.druh === 'blok') return;
    const beh = ++cisloBehu;
    set({ pocitam: true });
    try {
      const analyzy = m.analyzy ?? (obvod.analyzy.length ? (analyza < 0 ? obvod.analyzy : [obvod.analyzy[Math.min(analyza, obvod.analyzy.length - 1)]]) : [{ typ: 'op' as const }]);
      // pracovní bod vždy (napětí na plátně), pokud ho uživatel nevybral sám
      const sOp = analyzy.some((a) => a.typ === 'op') ? analyzy : [{ typ: 'op' as const }, ...analyzy];
      const v = await api.simuluj(obvod, { analyzy: sOp, uroven });
      if (beh !== cisloBehu) return;
      const tran = v.analyzy.find((a) => a.typ === 'tran');
      set({ vysledek: v, cas: tran ? undefined : get().cas });
      // simulace prošla → ngspice běží; stav ve stavovém řádku mohl zůstat z neúspěšného startu (chyba 67)
      if (v.ok && !ngspiceBezi(get().info)) void nactiInfo(set, 1);
      if (!v.ok && !m.tichy) get().hlaska(v.hlaseni.find((h) => h.uroven === 'chyba')?.zprava ?? 'Simulace selhala.', 'chyba');
      if (!v.ok && v.hlaseni.length) set({ zalozka: 'zpravy' });
    } catch (e) {
      if (beh === cisloBehu && !m.tichy) get().hlaska((e as Error).message, 'chyba');
    } finally {
      if (beh === cisloBehu) set({ pocitam: false });
    }
  },

  async rozmitej(r) {
    const { obvod, uroven, analyza } = get();
    if (!obvod) return;
    set({ pocitam: true });
    try {
      const an = obvod.analyzy.length ? [obvod.analyzy[Math.max(0, Math.min(analyza, obvod.analyzy.length - 1))]] : undefined;
      const vysledky = await api.rozmitej({ ...obvod, simulace: { ...obvod.simulace, uroven } }, r, an);
      set({ rozmitani: { r, vysledky }, zalozka: 'grafy' });
    } catch (e) {
      get().hlaska((e as Error).message, 'chyba');
    } finally {
      set({ pocitam: false });
    }
  },
}));

function naplanujZivy(get: () => Stav) {
  if (!get().zivy || get().dokument.druh === 'blok') return;
  if (casovacZiveho) clearTimeout(casovacZiveho);
  casovacZiveho = setTimeout(() => get().simuluj({ tichy: true }), 120);
}

/** Čitelná jména uzlů otevřeného obvodu (GND, A, PS1+, R1–R2). */
export function useNazvyUzlu(): Record<string, string> {
  const obvod = useStav((s) => s.obvod);
  return useMemo(() => (obvod ? jmenaUzlu(obvod.soucastky, obvod.bloky) : { '0': 'GND' }), [obvod]);
}
