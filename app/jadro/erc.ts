/**
 * ERC – kontrola elektrických pravidel před simulací.
 *
 * - chybějící zem, plovoucí uzel (bez stejnosměrné cesty k zemi)
 * - smyčka ideálních zdrojů napětí, zkratovaný zdroj
 * - ideální zdroj proudu do rozpojeného obvodu
 * - nepřipojené piny a porty, uzel s jediným připojením
 * - logické výstupy spojené proti sobě
 */
import type { Blok, Hlaseni, InstanceBloku, OdkazNaBlok, Soucastka } from './model';
import { definice } from './soucastky';
import { vnitrekSeZemniSiti } from './zemBloku';

const ZEM = new Set(['0', 'gnd', 'GND', 'zem', 'ZEM']);

class SjednoceniMnozin {
  private rodic = new Map<string, string>();
  najdi(x: string): string {
    if (!this.rodic.has(x)) this.rodic.set(x, x);
    let r = x;
    while (this.rodic.get(r) !== r) r = this.rodic.get(r)!;
    // zkrácení cesty
    let y = x;
    while (this.rodic.get(y) !== r) {
      const n = this.rodic.get(y)!;
      this.rodic.set(y, r);
      y = n;
    }
    return r;
  }
  spoj(a: string, b: string): boolean {
    const ra = this.najdi(a);
    const rb = this.najdi(b);
    if (ra === rb) return false;
    this.rodic.set(ra, rb);
    return true;
  }
}

function normalizuj(u: string, vSubcktu: boolean): string {
  if (u === '0') return '0';
  if (!vSubcktu && ZEM.has(u)) return '0';
  return u;
}

interface Hrana {
  a: string;
  b: string;
  ref: string;
}

interface VodivostBloku {
  /** dvojice portů s vodivou cestou */
  hrany: Array<[number, number]>;
  /** porty s vodivou cestou na globální zem */
  kZemi: number[];
  /** porty, které jsou uvnitř logickým výstupem */
  logickeVystupy: number[];
}

export interface MoznostiERC {
  bloky?: (odkaz: OdkazNaBlok) => Blok | undefined;
  /** uvnitř bloku: porty jsou připojené zvenku, zem není povinná */
  /** porty bloku; `zem` = zemní porty (GND…), uvnitř je jejich síť uzel 0 */
  vBloku?: { porty: string[]; zem?: string[]; napajeni?: string[] };
}

/** Vodivé cesty mezi porty bloku (rekurzivně přes vnořené bloky). */
export function vodivostBloku(blok: Blok, moznosti: MoznostiERC, zasobnik: string[] = []): VodivostBloku {
  const klic = `${blok.id}@${blok.verze}`;
  if (zasobnik.includes(klic)) return { hrany: [], kZemi: [], logickeVystupy: [] };
  const uf = new SjednoceniMnozin();
  const vystupy = new Set<string>();
  const vnitrek = vnitrekSeZemniSiti(blok);
  for (const z of vnitrek.zemniPorty) uf.spoj(normalizuj(z, true), normalizuj(vnitrek.zemniPorty[0], true));
  for (const s of vnitrek.soucastky) {
    const d = definice(s.typ);
    for (const [i, j] of d.vodiveDC) if (s.piny[i] && s.piny[j]) uf.spoj(normalizuj(s.piny[i], true), normalizuj(s.piny[j], true));
    d.piny.forEach((p, i) => {
      if (p.logika === 'vystup' && s.piny[i]) vystupy.add(normalizuj(s.piny[i], true));
    });
  }
  for (const b of vnitrek.bloky) {
    const vb = moznosti.bloky?.(b.blok);
    if (!vb) continue;
    const v = vodivostBloku(vb, moznosti, [...zasobnik, klic]);
    for (const [i, j] of v.hrany) uf.spoj(normalizuj(b.piny[i], true), normalizuj(b.piny[j], true));
    for (const i of v.kZemi) uf.spoj(normalizuj(b.piny[i], true), '0');
    for (const i of v.logickeVystupy) vystupy.add(normalizuj(b.piny[i], true));
  }
  const hrany: Array<[number, number]> = [];
  const kZemi: number[] = [];
  const logickeVystupy: number[] = [];
  blok.porty.forEach((p, i) => {
    if (uf.najdi(p.id) === uf.najdi('0')) kZemi.push(i);
    if (vystupy.has(p.id)) logickeVystupy.push(i);
    blok.porty.forEach((q, j) => {
      if (j > i && uf.najdi(p.id) === uf.najdi(q.id)) hrany.push([i, j]);
    });
  });
  return { hrany, kZemi, logickeVystupy };
}

export function kontrolaERC(
  vstup: { soucastky: Soucastka[]; bloky: InstanceBloku[] },
  moznosti: MoznostiERC = {},
): Hlaseni[] {
  const hlaseni: Hlaseni[] = [];
  const vBloku = !!moznosti.vBloku;
  const norm = (u: string) => normalizuj(u, vBloku);
  const pripojeni = new Map<string, Array<{ ref: string; pin: string }>>();
  const pridejPripojeni = (u: string, ref: string, pin: string) => {
    const n = norm(u);
    if (!pripojeni.has(n)) pripojeni.set(n, []);
    pripojeni.get(n)!.push({ ref, pin });
  };
  const vodive = new SjednoceniMnozin();
  const zdrojeNapeti: Hrana[] = [];
  const zdrojeProudu: Hrana[] = [];
  const logickeVystupy = new Map<string, string[]>();
  let maZem = false;
  const refy = new Map<string, number>();
  // uvnitř bloku jsou porty připojené zvenku: počítají se jako cesta ven
  for (const p of moznosti.vBloku?.porty ?? []) vodive.spoj(p, '0');

  for (const s of vstup.soucastky) {
    refy.set(s.ref, (refy.get(s.ref) ?? 0) + 1);
    let d;
    try {
      d = definice(s.typ);
    } catch {
      hlaseni.push({ uroven: 'chyba', kod: 'neznamy-typ', zprava: `Součástka ${s.ref} má neznámý typ „${s.typ}“.`, ref: [s.ref] });
      continue;
    }
    if (d.typ === 'zem') {
      maZem = true;
      if (s.piny[0]) pridejPripojeni(s.piny[0], s.ref, 'zem');
      vodive.spoj(norm(s.piny[0] ?? '0'), '0');
      continue;
    }
    if (d.typ === 'port') {
      if (s.piny[0]) {
        pridejPripojeni(s.piny[0], s.ref, 'port');
        // port je připojený zvenku – počítá se jako vodivá cesta ven (ke zbytku obvodu)
        vodive.spoj(norm(s.piny[0]), '0');
      }
      continue;
    }
    d.piny.forEach((p, i) => {
      const u = s.piny[i];
      if (!u) {
        if (!p.volitelny) {
          hlaseni.push({ uroven: 'chyba', kod: 'nepripojeny-pin', zprava: `Pin „${p.nazev}“ součástky ${s.ref} není připojený.`, reseni: 'Připoj pin vodičem, nebo součástku odstraň.', ref: [s.ref], piny: [{ ref: s.ref, pin: i }] });
        }
        return;
      }
      pridejPripojeni(u, s.ref, p.id);
      if (norm(u) === '0') maZem = true;
      if (p.logika === 'vystup') {
        const n = norm(u);
        logickeVystupy.set(n, [...(logickeVystupy.get(n) ?? []), s.ref]);
      }
    });
    for (const [i, j] of d.vodiveDC) if (s.piny[i] && s.piny[j]) vodive.spoj(norm(s.piny[i]), norm(s.piny[j]));
    // logické součástky: výstup je buzený zdrojem (dac_bridge) proti zemi
    if (d.logicka) {
      d.piny.forEach((p, i) => {
        if (s.piny[i]) vodive.spoj(norm(s.piny[i]), '0');
      });
    }
    if (d.typ === 'oz' && s.piny[2]) vodive.spoj(norm(s.piny[2]), '0');
    if (d.zdrojNapeti && s.piny[d.zdrojNapeti[0]] && s.piny[d.zdrojNapeti[1]]) {
      zdrojeNapeti.push({ a: norm(s.piny[d.zdrojNapeti[0]]), b: norm(s.piny[d.zdrojNapeti[1]]), ref: s.ref });
    }
    if (d.zdrojProudu && s.piny[d.zdrojProudu[0]] && s.piny[d.zdrojProudu[1]]) {
      zdrojeProudu.push({ a: norm(s.piny[d.zdrojProudu[0]]), b: norm(s.piny[d.zdrojProudu[1]]), ref: s.ref });
    }
  }

  for (const b of vstup.bloky) {
    refy.set(b.ref, (refy.get(b.ref) ?? 0) + 1);
    const blok = moznosti.bloky?.(b.blok);
    if (!blok) {
      hlaseni.push({ uroven: 'chyba', kod: 'blok-chybi', zprava: `Blok ${b.ref} („${b.blok.id}“, verze ${b.blok.verze}) není v knihovně.`, ref: [b.ref] });
      continue;
    }
    blok.porty.forEach((p, i) => {
      const u = b.piny[i];
      if (!u) {
        if (p.smer === 'napajeni') return; // připojí se sám na globální síť stejného jména
        hlaseni.push({ uroven: 'chyba', kod: 'nepripojeny-port', zprava: `Port ${p.id} bloku ${b.ref} není připojený.`, ref: [b.ref], piny: [{ ref: b.ref, pin: i }] });
        return;
      }
      pridejPripojeni(u, b.ref, p.id);
      if (norm(u) === '0') maZem = true;
    });
    const v = vodivostBloku(blok, moznosti);
    for (const [i, j] of v.hrany) if (b.piny[i] && b.piny[j]) vodive.spoj(norm(b.piny[i]), norm(b.piny[j]));
    for (const i of v.kZemi) if (b.piny[i]) vodive.spoj(norm(b.piny[i]), '0');
    for (const i of v.logickeVystupy) {
      const u = b.piny[i];
      if (u) logickeVystupy.set(norm(u), [...(logickeVystupy.get(norm(u)) ?? []), b.ref]);
    }
  }

  for (const [ref, n] of refy) {
    if (n > 1) hlaseni.push({ uroven: 'chyba', kod: 'duplicitni-ref', zprava: `Označení ${ref} je v obvodu ${n}×.`, reseni: 'Každá součástka musí mít jedinečné označení.', ref: [ref] });
  }

  const nicNeni = vstup.soucastky.filter((s) => s.typ !== 'zem').length === 0 && vstup.bloky.length === 0;
  if (nicNeni) {
    hlaseni.push({ uroven: 'chyba', kod: 'prazdny-obvod', zprava: 'Obvod je prázdný.', reseni: 'Vlož součástky nebo bloky z pásu nástrojů.' });
    return hlaseni;
  }

  if (!maZem && !vBloku) {
    hlaseni.push({ uroven: 'chyba', kod: 'chybi-zem', zprava: 'V obvodu chybí zem (uzel 0).', reseni: 'Vlož značku země a připoj ji k zápornému pólu zdroje.' });
  }

  // plovoucí uzly: bez stejnosměrné cesty k zemi
  if (maZem || vBloku) {
    const plovouci: string[] = [];
    for (const u of pripojeni.keys()) {
      if (u === '0') continue;
      if (vodive.najdi(u) !== vodive.najdi('0')) plovouci.push(u);
    }
    if (plovouci.length) {
      const refyPlov = [...new Set(plovouci.flatMap((u) => pripojeni.get(u)!.map((p) => p.ref)))];
      hlaseni.push({
        uroven: 'chyba',
        kod: 'plovouci-uzel',
        zprava: `${plovouci.length > 1 ? 'Uzly' : 'Uzel'} ${plovouci.join(', ')} ${plovouci.length > 1 ? 'nemají' : 'nemá'} stejnosměrnou cestu k zemi (plovoucí uzel).`,
        reseni: 'Typicky uzel mezi dvěma kondenzátory nebo za zdrojem proudu. Přidej vodivou cestu k zemi, např. velký rezistor (1 GΩ).',
        ref: refyPlov,
        uzly: plovouci,
      });
    }
  }

  // uzel s jediným připojením
  for (const [u, p] of pripojeni) {
    if (u === '0' || moznosti.vBloku?.porty.includes(u)) continue;
    if (p.length === 1 && p[0].pin !== 'port') {
      hlaseni.push({ uroven: 'upozorneni', kod: 'volny-konec', zprava: `Uzel ${u} je připojený jen k ${p[0].ref} (pin ${p[0].pin}).`, reseni: 'Zkontroluj, jestli vodič opravdu končí na pinu další součástky.', ref: [p[0].ref], uzly: [u] });
    }
  }

  // zdroje napětí: zkrat a smyčky
  const smycky = new SjednoceniMnozin();
  for (const z of zdrojeNapeti) {
    if (z.a === z.b) {
      hlaseni.push({ uroven: 'chyba', kod: 'zkrat-zdroje', zprava: `Zdroj ${z.ref} je zkratovaný (oba póly ve stejném uzlu).`, reseni: 'Odstraň zkratující vodič.', ref: [z.ref] });
      continue;
    }
    if (!smycky.spoj(z.a, z.b)) {
      const v = zdrojeNapeti.filter((x) => smycky.najdi(x.a) === smycky.najdi(z.a)).map((x) => x.ref);
      hlaseni.push({
        uroven: 'chyba',
        kod: 'smycka-zdroju',
        zprava: `Smyčka ideálních zdrojů napětí (${v.join(', ')}).`,
        reseni: 'Dva ideální zdroje napětí nesmí být paralelně. Přidej mezi ně odpor, nebo jeden odstraň.',
        ref: v,
      });
    }
  }

  // zdroj proudu do rozpojeného obvodu: jeho uzel nemá vodivou cestu jinam
  for (const z of zdrojeProudu) {
    for (const u of [z.a, z.b]) {
      if (u === '0') continue;
      if (vodive.najdi(u) !== vodive.najdi('0')) {
        hlaseni.push({ uroven: 'chyba', kod: 'zdroj-proudu-naprazdno', zprava: `Ideální zdroj proudu ${z.ref} teče do rozpojeného obvodu (uzel ${u}).`, reseni: 'Zdroj proudu potřebuje uzavřenou vodivou cestu. Připoj zátěž.', ref: [z.ref], uzly: [u] });
        break;
      }
    }
  }

  for (const [u, refyVystupu] of logickeVystupy) {
    if (refyVystupu.length > 1) {
      hlaseni.push({ uroven: 'chyba', kod: 'vystupy-proti-sobe', zprava: `Logické výstupy ${refyVystupu.join(', ')} jsou spojené proti sobě v uzlu ${u}.`, reseni: 'Každý logický uzel smí budit jen jeden výstup.', ref: refyVystupu, uzly: [u] });
    }
  }

  if (moznosti.vBloku) {
    for (const p of moznosti.vBloku.porty) {
      const zemni = moznosti.vBloku.zem?.includes(p) && pripojeni.has('0');
      // napájecí vývod smí být uvnitř nezapojený (ideální varianta ho nepoužívá)
      if (moznosti.vBloku.napajeni?.includes(p)) continue;
      if (!zemni && !pripojeni.has(norm(p))) hlaseni.push({ uroven: 'chyba', kod: 'port-bez-zapojeni', zprava: `Port ${p} bloku není uvnitř nikam připojený.`, ref: [] });
    }
  }

  return hlaseni;
}

export function maChyby(h: Hlaseni[]): boolean {
  return h.some((x) => x.uroven === 'chyba');
}
