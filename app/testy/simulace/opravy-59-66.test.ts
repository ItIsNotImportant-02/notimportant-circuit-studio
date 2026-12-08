/**
 * Testy k opravám z CHYBY.md 59–66 (hlavně 66: proudy podle Kirchhoffa ve vykreslení).
 */
import { describe, expect, it } from 'vitest';
import { simulujObvod } from '../../jadro/simulace';
import { novyObvod, type Blok, type Obvod, type Soucastka } from '../../jadro/model';
import { elektrikaZVysledku } from '../../rozhrani/elektrika';
import { proudyVodicu } from '../../rozhrani/proudy';
import { sim } from '../sim';

const P = (nazev: string, smer: string): Soucastka => ({ ref: `P_${nazev}`, typ: 'port', hodnoty: { nazev, smer }, piny: [nazev] });

/** Dělič z ohraničení: dva zemní porty (GND, GND_2), uvnitř R2 na zemní značce (uzel 0). */
function delicDveZeme(): Blok {
  return {
    schema: 'nics-blok/1',
    id: 'delic2',
    nazev: 'Dělič',
    verze: 'koncept',
    porty: [
      { id: 'V_IN', smer: 'vstup', typ: 'analog' },
      { id: 'V_OUT', smer: 'vystup', typ: 'analog' },
      { id: 'GND', smer: 'zem', typ: 'analog' },
      { id: 'GND_2', smer: 'zem', typ: 'analog' },
    ],
    parametry: [],
    vnitrek: {
      soucastky: [P('V_IN', 'vstup'), P('V_OUT', 'vystup'), P('GND', 'zem'), P('GND_2', 'zem'), { ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '10k' }, piny: ['V_IN', 'V_OUT'] }, { ref: 'R2', typ: 'rezistor', hodnoty: { hodnota: '10k' }, piny: ['V_OUT', '0'] }],
      bloky: [],
    },
    vzorce: [],
    charakteristiky: [],
  } as unknown as Blok;
}

/** PS1 10,7 V → B1 (GND na zem zdroje), zátěž 10k z V_OUT na GND_2, voltmetr paralelně se zátěží. */
function obvod(): Obvod {
  const o = novyObvod('kcl', 'KCL');
  o.soucastky = [
    { ref: 'PS1', typ: 'zdroj_napeti', hodnoty: { dc: '10.7' }, piny: ['A', '0'] },
    { ref: 'RZ', typ: 'rezistor', hodnoty: { hodnota: '10k' }, piny: ['OUT', 'G2'] },
    { ref: 'VM1', typ: 'voltmetr', hodnoty: {}, piny: ['OUT', 'G2'] },
  ];
  o.bloky = [{ ref: 'B1', blok: { id: 'delic2', verze: 'koncept' }, parametry: {}, piny: ['A', 'OUT', '0', 'G2'] }];
  o.simulace = { uroven: 'realna' };
  return o;
}

describe('proudy podle Kirchhoffa (chyba 66)', () => {
  it('blok hlásí proud i na druhém zemním portu, voltmetr svůj malý proud', async () => {
    const blok = delicDveZeme();
    const o = obvod();
    const v = await simulujObvod(o, sim, { bloky: () => blok }, { analyzy: [{ typ: 'op' }] });
    expect(v.ok, JSON.stringify(v.hlaseni)).toBe(true);
    const e = elektrikaZVysledku(v, undefined, o.bloky, () => blok)!;
    const [iIn, iOut, iGnd, iGnd2] = e.portyBloku!.B1;
    // do bloku teče ze zdroje ~713 µA, zátěží a zpět do GND_2 ~357 µA
    expect(iIn!).toBeGreaterThan(700e-6);
    expect(iGnd2!).toBeGreaterThan(350e-6);
    expect(iGnd2!).toBeLessThan(360e-6);
    // KCL bloku: součet proudů do všech portů = 0
    expect(Math.abs(iIn! + iOut! + iGnd! + iGnd2!)).toBeLessThan(1e-9);
    // voltmetr: ~0,36 µA ve směru + → COM, ne srovnatelný se zátěží
    expect(e.proudy.VM1).toBeGreaterThan(0.3e-6);
    expect(e.proudy.VM1).toBeLessThan(0.4e-6);
    expect(e.proudy.RZ).toBeGreaterThan(350e-6);
  });

  it('rozložení do vodičů: smyčka zátěž → GND_2 se uzavře, voltmetrovými vodiči skoro nic, KCL v každém bodě', () => {
    // zátěž RZ svisle (x=10, piny y=-3/+3), voltmetr vedle (x=20), dole vodič do pinu bloku GND_2 v (0,10)
    const o = novyObvod('g', 'G');
    o.soucastky = [
      { ref: 'RZ', typ: 'rezistor', hodnoty: { hodnota: '10k' }, piny: [], umisteni: { x: 10, y: 0, rot: 90 } },
      { ref: 'VM1', typ: 'voltmetr', hodnoty: {}, piny: [], umisteni: { x: 20, y: 0 } },
    ];
    o.kresba = {
      vodice: [
        // horní uzel OUT: pin bloku V_OUT (0,-10) → RZ nahoře → voltmetr +
        { id: 'a', body: [{ x: 0, y: -10 }, { x: 10, y: -10 }, { x: 10, y: -3 }] },
        { id: 'b', body: [{ x: 10, y: -10 }, { x: 20, y: -10 }, { x: 20, y: -3 }] },
        // spodní uzel G2: RZ dole → voltmetr COM, a z obou zvlášť do pinu GND_2 (smyčka vodičů)
        { id: 'c', body: [{ x: 10, y: 3 }, { x: 10, y: 10 }, { x: 0, y: 10 }] },
        { id: 'd', body: [{ x: 20, y: 3 }, { x: 20, y: 10 }, { x: 10, y: 10 }] },
      ],
      navesti: [],
    };
    const iz = 357e-6;
    const ivm = 0.36e-6;
    // pin voltmetru: polohy z definice (+ nahoře, COM dole) – zjistit a napojit vodiče na ně
    const useky = proudyVodicu(o, { RZ: iz, VM1: ivm }, [
      { bod: { x: 0, y: -10 }, i: -(iz + ivm) }, // V_OUT: z bloku ven teče proud zátěže i voltmetru
      { bod: { x: 0, y: 10 }, i: iz + ivm }, // GND_2: zpět do bloku
    ]);
    expect(useky.length).toBeGreaterThan(0);
    // úsek dole u pinu GND_2 vede celý proud zpátky do bloku
    const kGnd2 = useky.find((u) => (u.a.x === 0 && u.a.y === 10) || (u.b.x === 0 && u.b.y === 10))!;
    expect(Math.abs(kGnd2.i)).toBeCloseTo(iz + ivm, 9);
    // vodič od COM voltmetru nese jen proud voltmetru
    const kVm = useky.find((u) => u.a.x === 20 && u.a.y === 3)!;
    expect(Math.abs(kVm.i)).toBeCloseTo(ivm, 12);
    // KCL ve všech vnitřních bodech vodičů
    const bilance = new Map<string, number>();
    for (const u of useky) {
      bilance.set(`${u.a.x},${u.a.y}`, (bilance.get(`${u.a.x},${u.a.y}`) ?? 0) - u.i);
      bilance.set(`${u.b.x},${u.b.y}`, (bilance.get(`${u.b.x},${u.b.y}`) ?? 0) + u.i);
    }
    for (const [b, x] of bilance) if (!['0,-10', '0,10', '10,-3', '10,3', '20,-3', '20,3'].includes(b)) expect(Math.abs(x), b).toBeLessThan(1e-12);
  });
});

describe('dosazené parametry v rozbaleném bloku (chyba 65)', () => {
  it('{R1} se nahradí hodnotou instance, výraz se spočítá', async () => {
    const { dosadParametry } = await import('../../jadro/bloky');
    const vnitrek = { soucastky: [{ ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '{R1}' }, piny: [] }, { ref: 'R2', typ: 'rezistor', hodnoty: { hodnota: '{R1*2}' }, piny: [] }, { ref: 'R3', typ: 'rezistor', hodnoty: { hodnota: '1k' }, piny: [] }] as Soucastka[] };
    const blok = { parametry: [{ id: 'R1', jednotka: 'Ω', vychozi: '10k' }] } as unknown as Blok;
    expect(dosadParametry(vnitrek, blok).soucastky.map((s) => s.hodnoty.hodnota)).toEqual(['10k', '20k', '1k']);
    expect(dosadParametry(vnitrek, blok, { R1: '4.7k' }).soucastky[0].hodnoty.hodnota).toBe('4.7k');
  });
});

describe('blok smazaný zvenku (chyba 60)', () => {
  it('prázdná složka bloku se v seznamu neukáže', async () => {
    const { PracovniProstor, PametoveSoubory } = await import('../../jadro/prostor');
    const fs = new PametoveSoubory();
    const p = new PracovniProstor(fs, 'test');
    await p.inicializuj();
    await fs.vytvorSlozku('bloky/zmizely');
    expect((await p.seznamBloku()).map((b) => b.id)).not.toContain('zmizely');
  });
});

describe('správa bloků (chyba 59)', () => {
  it('přejmenuje, zduplikuje a smaže do koše; používaný blok smazat nejde', async () => {
    const { PracovniProstor, PametoveSoubory } = await import('../../jadro/prostor');
    const fs = new PametoveSoubory();
    const p = new PracovniProstor(fs, 'test');
    await p.inicializuj();
    await p.novyBlok('delic', 'Dělič');
    await p.prejmenujBlok('delic', 'Dělič napětí');
    expect((await p.nactiBalik('delic', 'koncept')).blok.nazev).toBe('Dělič napětí');
    const kopie = await p.duplikujBlok('delic', 'delic-2');
    expect(kopie.blok.id).toBe('delic-2');
    expect((await p.nactiBalik('delic-2', 'koncept')).blok.nazev).toBe('Dělič napětí (kopie)');
    await expect(p.duplikujBlok('delic', 'delic-2')).rejects.toThrow(/už existuje/);
    // použití v jiném bloku brání smazání
    const b2 = await p.nactiBalik('delic-2', 'koncept');
    b2.blok.vnitrek.bloky.push({ ref: 'X1', blok: { id: 'delic', verze: 'koncept' }, parametry: {}, piny: [] });
    await p.ulozKoncept(b2);
    await expect(p.smazBlok('delic')).rejects.toThrow(/používá/);
    const r = await p.smazBlok('delic-2');
    expect(r.kos).toMatch(/^kos\/bloky\/delic-2-/);
    expect(await fs.existuje(`${r.kos}/koncept/blok.json`)).toBe(true);
    expect((await p.seznamBloku()).map((b) => b.id)).toEqual(['delic']);
  });
});

describe('osy grafu DC rozmítání (chyba 67)', () => {
  it('VA charakteristika diody: X = šipka U_AK, Y = šipka I', async () => {
    const { velicinyDC, vychoziOsyDC } = await import('../../rozhrani/velicinyGrafu');
    const { polohyPinuSoucastky } = await import('../../jadro/geometrie');
    const { najdiAnalyzu } = await import('../../jadro/vysledky');
    const o = novyObvod('d', 'd');
    o.soucastky = [
      { ref: 'V1', typ: 'zdroj_napeti', hodnoty: { dc: '1' }, piny: ['A', '0'] },
      { ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '10' }, piny: ['A', 'K0'] },
      { ref: 'D1', typ: 'dioda', hodnoty: {}, piny: ['K0', '0'], umisteni: { x: 10, y: 10, rot: 0 } } as Soucastka,
    ];
    o.analyzy = [{ typ: 'dc', zdroj: 'V1', od: '0', do: '2', krok: '0.1' }];
    const pp = polohyPinuSoucastky(o.soucastky[2]);
    o.kresba = { vodice: [], navesti: [], sipky: [
      { id: 'su', druh: 'napeti', a: pp[0], b: pp[1], popis: 'AK' },
      { id: 'si', druh: 'proud', a: pp[0], b: pp[1], popis: 'A' },
    ] } as unknown as Obvod['kresba'];
    const v = await simulujObvod(o, sim, {}, { uroven: 'realna' });
    expect(v.ok).toBe(true);
    const vel = velicinyDC(najdiAnalyzu(v, 'dc')!, v.mapa!, o, undefined);
    const u = vel.find((x) => x.id === 's:su')!;
    const i = vel.find((x) => x.id === 's:si')!;
    expect(u.nazev).toBe('U_AK');
    expect(i.nazev).toBe('I_A');
    // na konci rozmítání vede: U_AK ≈ 0,6–0,9 V, I = (2 V − U_AK) / 10 Ω
    const n = u.y.length - 1;
    expect(u.y[n]!).toBeGreaterThan(0.5);
    expect(u.y[n]!).toBeLessThan(1);
    expect(i.y[n]!).toBeCloseTo((2 - u.y[n]!) / 10, 3);
    expect(vel.some((x) => x.id === 'i:D1')).toBe(true);
    expect(vychoziOsyDC(vel, [])).toEqual({ x: 's:su', y: ['s:si'] });
  });
});
