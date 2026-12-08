/**
 * Testy k opravám a novým funkcím z CHYBY.md 10–28: tvar vodičů, čitelná jména uzlů,
 * šipky napětí a proudu, blok z ohraničení (včetně simulace před a po nahrazení).
 */
import { describe, expect, it } from 'vitest';
import { posunUsek, posunRoh, srovnejSchody, zjednodus, nejblizsiUsek } from '../../jadro/vodice';
import { jmenaUzlu } from '../../jadro/uzly';
import { indexNapeti, proudSipky, textHodnoty, uzelVBode } from '../../jadro/sipky';
import { aplikujUpravy } from '../../jadro/upravy';
import { aktualizujPiny, symbolBloku, polohyPinuBloku } from '../../jadro/geometrie';
import { blokZOhraniceni, pruchodyHranici, obnovSymbolRamecku, normalizujRamecek } from '../../jadro/ohraniceni';
import { simulujObvod } from '../../jadro/simulace';
import { najdiAnalyzu, napetiPracovnihoBodu, proudyPracovnihoBodu } from '../../jadro/vysledky';
import { proudyVodicu } from '../../rozhrani/proudy';
import { novyObvod, type Blok, type Obvod, type Soucastka } from '../../jadro/model';
import { sim } from '../sim';
import { kontrolaBloku } from '../../jadro/bloky';

describe('tvar vodiče (chyba 28)', () => {
  it('posun prostředního úseku srovná schody na jeden roh', () => {
    // doleva, nahoru, doleva, nahoru
    const schody = [
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 5 },
      { x: 2, y: 5 },
      { x: 2, y: 0 },
    ];
    // svislý úsek 1 (x = 6) posunout doleva na x = 2: zbude jeden roh
    expect(posunUsek(schody, 1, -4, 0)).toEqual([
      { x: 10, y: 10 },
      { x: 2, y: 10 },
      { x: 2, y: 0 },
    ]);
  });

  it('krajní úsek: konec vodiče zůstane na vývodu, přibude roh', () => {
    const w = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    expect(posunUsek(w, 0, 0, 3)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 3 },
      { x: 10, y: 3 },
      { x: 10, y: 0 },
    ]);
  });

  it('posun rohu posune oba úseky, konce zůstanou', () => {
    const w = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    const z = posunRoh(w, 1, -4, 3);
    expect(z[0]).toEqual({ x: 0, y: 0 });
    expect(z[z.length - 1]).toEqual({ x: 10, y: 10 });
    expect(z).toContainEqual({ x: 6, y: 3 });
    for (let i = 1; i < z.length; i++) expect(z[i].x === z[i - 1].x || z[i].y === z[i - 1].y).toBe(true);
  });

  it('srovnání schodů: jednosměrný vodič dostane jeden roh, objížďka zůstane', () => {
    const schody = [
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 5 },
      { x: 2, y: 5 },
      { x: 2, y: 0 },
    ];
    expect(srovnejSchody(schody)).toEqual([
      { x: 10, y: 10 },
      { x: 2, y: 10 },
      { x: 2, y: 0 },
    ]);
    const objizdka = [
      { x: 0, y: 0 },
      { x: 0, y: -5 },
      { x: 10, y: -5 },
      { x: 10, y: 0 },
    ];
    expect(srovnejSchody(objizdka)).toEqual(objizdka);
  });

  it('nejbližší úsek k bodu kurzoru', () => {
    const w = zjednodus([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
    expect(nejblizsiUsek(w, { x: 5, y: 0.3 })).toBe(0);
    expect(nejblizsiUsek(w, { x: 9.7, y: 6 })).toBe(1);
    expect(nejblizsiUsek(w, { x: 5, y: 5 })).toBe(-1);
  });
});

describe('čitelná jména uzlů (chyba 23)', () => {
  it('0 = GND, uzel u zdroje PS1+, mezi rezistory R1–R2, vlastní jméno zůstane', () => {
    const S = (ref: string, typ: string, piny: string[]): Soucastka => ({ ref, typ, piny, hodnoty: {} });
    const j = jmenaUzlu([S('PS1', 'zdroj_lab', ['N_PS1_p', '0']), S('R1', 'rezistor', ['N_PS1_p', 'N_R1_2']), S('R2', 'rezistor', ['N_R1_2', 'A']), S('R3', 'rezistor', ['A', '0'])]);
    expect(j['0']).toBe('GND');
    expect(j.N_PS1_p).toBe('PS1+');
    expect(j.N_R1_2).toBe('R1–R2');
    expect(j.A).toBe('A');
  });
});

describe('šipky napětí a proudu (chyby 18 a 25)', () => {
  it('označení podle uzlů: U_A proti GND, U_AB mezi uzly', () => {
    expect(indexNapeti('A', 'GND')).toBe('A');
    expect(indexNapeti('A', 'B')).toBe('AB');
    expect(indexNapeti('PS1+', 'R1–R2')).toBe('PS1+,R1–R2');
  });

  it('text hodnoty: DC, amplituda a fáze, Re/Im, efektivní hodnota', () => {
    expect(textHodnoty({ cislo: 5 }, 'V')).toBe('5 V');
    expect(textHodnoty({ fazor: { re: 0, im: -2 } }, 'V', 'amp_faze')).toBe('2 V ∠ −90,0°');
    expect(textHodnoty({ fazor: { re: 3, im: -4 } }, 'V', 're_im')).toBe('3 − j4 V');
    expect(textHodnoty({ fazor: { re: 1, im: 0 } }, 'A', 'ef')).toMatch(/^707,1 mA ef$/);
  });

  it('šipka proudu na rezistoru bere proud součástky se znaménkem podle směru', () => {
    const R: Soucastka = { ref: 'R1', typ: 'rezistor', piny: ['A', 'B'], hodnoty: {}, umisteni: { x: 0, y: 0 } };
    const o = { soucastky: [R], kresba: { vodice: [], navesti: [] } };
    expect(proudSipky(o, { a: { x: -2, y: 0 }, b: { x: 2, y: 0 } }, { R1: 0.001 }, [])).toEqual({ i: 0.001, ref: 'R1' });
    expect(proudSipky(o, { a: { x: 2, y: 0 }, b: { x: -2, y: 0 } }, { R1: 0.001 }, []).i).toBe(-0.001);
  });
});

describe('úpravy pro živé MCP (chyba 14 a nové prvky)', () => {
  it('přesun hlásí otočení a zrcadlení, šipky a panely jdou přidat', () => {
    const o = novyObvod('t', 'T');
    o.soucastky.push({ ref: 'VM1', typ: 'voltmetr', piny: [], hodnoty: {}, umisteni: { x: 0, y: 0 } });
    const r = aplikujUpravy(o, [
      { op: 'presun', ref: 'VM1', x: 2, y: 3, rot: 90, zrcadlo: true },
      { op: 'pridej_sipku', druh: 'napeti', a: { x: 0, y: -3 }, b: { x: 0, y: 3 } },
      { op: 'pridej_panel', ref: 'VM1', x: 10, y: 0 },
    ]);
    expect(r.zmeny[0]).toBe('VM1 přesunut na (2, 3), otočen o 90°, zrcadlen');
    expect(r.obvod.kresba!.sipky).toHaveLength(1);
    expect(r.obvod.kresba!.panely![0].ref).toBe('VM1');
  });
});

/** Dělič 10 V : 2 × 10 kΩ kreslený ve schématu, výstup pojmenovaný A, voltmetr na výstupu. */
function delic(): Obvod {
  const o = novyObvod('delic', 'Dělič');
  const S = (ref: string, typ: string, x: number, y: number, hodnoty: Record<string, string> = {}, rot?: 0 | 90): Soucastka => ({ ref, typ, hodnoty, piny: [], umisteni: { x, y, rot } });
  o.soucastky = [S('PS1', 'zdroj_lab', 0, 0, { napeti: '10', omezeni: '100m', vystup: 'zapnuto' }), S('R1', 'rezistor', 10, -4, { hodnota: '10k' }, 90), S('R2', 'rezistor', 10, 4, { hodnota: '10k' }, 90), S('GND1', 'zem', 0, 9), S('VM1', 'voltmetr', 20, 3)];
  o.kresba = {
    vodice: [
      { id: 'w1', body: [{ x: 0, y: -3 }, { x: 0, y: -10 }, { x: 10, y: -10 }, { x: 10, y: -7 }] },
      { id: 'w2', body: [{ x: 10, y: -1 }, { x: 10, y: 1 }] },
      { id: 'w3', body: [{ x: 10, y: 7 }, { x: 10, y: 9 }, { x: 0, y: 9 }] },
      { id: 'w4', body: [{ x: 0, y: 3 }, { x: 0, y: 9 }] },
      { id: 'w5', body: [{ x: 10, y: 0 }, { x: 20, y: 0 }] },
      { id: 'w6', body: [{ x: 20, y: 6 }, { x: 20, y: 9 }, { x: 10, y: 9 }] },
    ],
    navesti: [{ id: 'nA', nazev: 'A', bod: { x: 10, y: 0 } }],
  };
  return o;
}

async function napetiVoltmetru(o: Obvod, bloky: (b: { id: string }) => Blok | undefined = () => undefined) {
  const a = aktualizujPiny(o, (b) => bloky(b.blok));
  const v = await simulujObvod(a, sim, { bloky: (x) => bloky(x) }, { analyzy: [{ typ: 'op' }] });
  if (!v.ok) throw new Error(JSON.stringify(v.hlaseni));
  const n = napetiPracovnihoBodu(najdiAnalyzu(v, 'op')!, v.mapa!);
  const vm = a.soucastky.find((s) => s.ref === 'VM1')!;
  const u = (x: string) => (x === '0' ? 0 : n[x]);
  return u(vm.piny[0]) - u(vm.piny[1]);
}

describe('blok z ohraničení (chyby 26 a 27)', () => {
  const ramecek = { x1: 6, y1: -8, x2: 14, y2: 8 };

  it('najde průchody hranicí a pojmenuje porty podle názvů uzlů', () => {
    const o = delic();
    const a = aktualizujPiny(o, () => undefined);
    const p = pruchodyHranici(a, a.site, ramecek, () => undefined);
    expect(p.map((x) => [x.navrh, x.strana, x.bod])).toEqual([
      ['P1', 'nahore', { x: 10, y: -8 }],
      ['A', 'vpravo', { x: 14, y: 0 }],
      ['GND', 'dole', { x: 10, y: 8 }],
    ]);
  });

  it('nahrazení blokem nezmění napětí na výstupu, vývody leží na průchodech', async () => {
    const o = delic();
    const pred = await napetiVoltmetru(o);
    expect(pred).toBeCloseTo(5, 6);
    const a = aktualizujPiny(o, () => undefined);
    const r = blokZOhraniceni(a, a.site, ramecek, 'delic-napeti', 'Dělič napětí', () => undefined, ['VIN', 'VOUT', 'GND']);
    const blok = r.balik.blok;
    expect(blok.id).toBe('delic-napeti');
    expect(blok.porty.map((p) => p.id)).toEqual(['VIN', 'VOUT', 'GND']);
    expect(blok.symbol).toMatchObject({ sirka: 8, vyska: 16, ramecek: true });
    // název uzlu A se přesunul do bloku (nezůstal v obvodu přes značku)
    expect(r.obvod.kresba!.navesti).toHaveLength(0);
    expect(blok.vnitrek.kresba!.navesti.map((n) => n.nazev)).toEqual(['A']);
    // R1 a R2 jsou uvnitř, ve stejných souřadnicích vůči středu rámečku
    expect(blok.vnitrek.soucastky.filter((s) => s.typ === 'rezistor').map((s) => s.umisteni)).toEqual([
      { x: 0, y: -4, rot: 90 },
      { x: 0, y: 4, rot: 90 },
    ]);
    const def = (b: { id: string }) => (b.id === 'delic-napeti' ? blok : undefined);
    const inst = r.obvod.bloky[0];
    expect(polohyPinuBloku(inst, blok)).toEqual([
      { x: 10, y: -8 },
      { x: 14, y: 0 },
      { x: 10, y: 8 },
    ]);
    // všechny vývody instance jsou připojené
    const po = aktualizujPiny(r.obvod, (b) => def(b.blok));
    expect(po.bloky[0].piny.every(Boolean)).toBe(true);
    expect(await napetiVoltmetru(r.obvod, def)).toBeCloseTo(5, 6);
  });

  it('dva zemní porty (GND, GND_2): voltmetr venku jen na GND_2 neplave, simulace projde', async () => {
    const o = delic();
    const a = aktualizujPiny(o, () => undefined);
    const vetsi = { x1: 6, y1: -8, x2: 14, y2: 12 };
    const r = blokZOhraniceni(a, a.site, vetsi, 'delic-napeti', 'Dělič napětí', () => undefined);
    const blok = r.balik.blok;
    expect(blok.porty.filter((p) => p.smer === 'zem').map((p) => p.id)).toEqual(['GND', 'GND_2']);
    const def = (b: { id: string }) => (b.id === 'delic-napeti' ? blok : undefined);
    expect(await napetiVoltmetru(r.obvod, def)).toBeCloseTo(5, 6);
    // uložení konceptu: zemní porty nejsou „nikam nepřipojené“
    expect(kontrolaBloku(blok).filter((h) => h.kod === 'port-bez-zapojeni')).toEqual([]);
  });

  it('součástka na hranici a vodič po hranici dají srozumitelnou chybu', () => {
    const o = delic();
    const a = aktualizujPiny(o, () => undefined);
    expect(() => blokZOhraniceni(a, a.site, { x1: 6, y1: -6, x2: 14, y2: 8 }, 'x', 'X', () => undefined)).toThrow(/R1 leží na hranici/);
    expect(() => blokZOhraniceni(a, a.site, ramecek, 'Špatné id', 'X', () => undefined)).toThrow(/Id bloku/);
  });

  it('symbol bloku: rámeček se sudými rozměry, vývody na hranách; posun portu v editoru bloku se promítne', () => {
    expect(normalizujRamecek({ x1: 5, y1: 1, x2: 0, y2: 8 })).toEqual({ x1: 0, y1: 1, x2: 6, y2: 9 });
    const a = aktualizujPiny(delic(), () => undefined);
    const blok = blokZOhraniceni(a, a.site, ramecek, 'delic', 'Dělič', () => undefined).balik.blok;
    expect(symbolBloku(blok).porty.map((p) => p.strana)).toEqual(['nahore', 'vpravo', 'dole']);
    const port = blok.vnitrek.soucastky.find((s) => s.typ === 'port' && s.hodnoty.nazev === 'A')!;
    port.umisteni = { ...port.umisteni!, y: 2 };
    expect(obnovSymbolRamecku(blok)!.polohy!.A).toEqual({ x: 4, y: 2 });
  });

  it('uzel v bodě: vývod, vodič a název uzlu', () => {
    const a = aktualizujPiny(delic(), () => undefined);
    expect(uzelVBode(a, a.site, { x: 15, y: 0 })).toBe('A');
    expect(uzelVBode(a, a.site, { x: 0, y: 9 })).toBe('0');
    expect(uzelVBode(a, a.site, { x: 30, y: 30 })).toBeUndefined();
  });
});

describe('tečky proudu na zpětné cestě přes zem (chyba 29)', () => {
  it('dělič s voltmetrem na R2: proud teče po každém úseku zemní větve, k voltmetru nulový', async () => {
    const o = delic();
    const a = aktualizujPiny(o, () => undefined);
    const v = await simulujObvod(a, sim, {}, { analyzy: [{ typ: 'op' }] });
    expect(v.ok).toBe(true);
    const proudy = proudyPracovnihoBodu(najdiAnalyzu(v, 'op')!, v.mapa!);
    const useky = proudyVodicu(a, proudy);
    const naVodici = (id: string) => {
      const w = a.kresba!.vodice.find((x) => x.id === id)!;
      return useky.filter((u) =>
        w.body.slice(1).some((q, i) => {
          const p = w.body[i];
          const lezi = (b: { x: number; y: number }) => (p.x === q.x ? b.x === p.x && b.y >= Math.min(p.y, q.y) && b.y <= Math.max(p.y, q.y) : b.y === p.y && b.x >= Math.min(p.x, q.x) && b.x <= Math.max(p.x, q.x));
          return lezi(u.a) && lezi(u.b);
        }),
      );
    };
    // celá smyčka: zdroj → R1 → R2 → zem → zpět do zdroje, všude 0,5 mA
    for (const id of ['w1', 'w2', 'w3', 'w4']) {
      const u = naVodici(id);
      expect(u.length, `úseky vodiče ${id}`).toBeGreaterThan(0);
      for (const x of u) expect(Math.abs(x.i), `vodič ${id} (${x.a.x},${x.a.y})–(${x.b.x},${x.b.y})`).toBeCloseTo(0.5e-3, 7);
    }
    // přívody voltmetru proud nevedou
    for (const id of ['w5', 'w6']) for (const x of naVodici(id).filter((u) => u.a.x >= 11 || u.b.x >= 11)) expect(Math.abs(x.i)).toBeLessThan(1e-12);
  });
});
