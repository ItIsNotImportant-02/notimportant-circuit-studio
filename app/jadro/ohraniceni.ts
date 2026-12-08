/**
 * Blok z ohraničení: uživatel nakreslí kolem části schématu (čárkovaný) obdélník.
 * Co je uvnitř, se stane vnitřkem nového bloku. Každý vodič, který hranici protne, je jeden
 * port bloku přesně v místě průsečíku. Značka bloku má tvar a velikost rámečku a vývody
 * na stejných místech, takže se po nahrazení obvod nerozpojí a blok vypadá jako dřív.
 */
import type { BalikBloku, Blok, Bod, InstanceBloku, Navesti, Obvod, Otoceni, SmerPortu, Soucastka, Vodic } from './model';
import { aktualizujPiny, polohyPinuBloku, polohyPinuSoucastky, stranaRamecku, symbolBloku, type OdvozeneSite } from './geometrie';
import { zjednodus } from './vodice';
import { novyBalik, platneIdBloku } from './bloky';
import { jeAutomatickyUzel } from './uzly';

export interface Ramecek {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PruchodHranici {
  /** bod na hranici, kde vodič rámeček protíná */
  bod: Bod;
  strana: 'vlevo' | 'vpravo' | 'nahore' | 'dole';
  /** uzel obvodu (interní jméno) */
  uzel: string;
  /** navržené jméno portu */
  navrh: string;
  smer: SmerPortu;
  vodic: string;
}

/** Zarovná rámeček na celé dílky se sudou šířkou a výškou (střed pak leží na mřížce). */
export function normalizujRamecek(r: Ramecek): Ramecek {
  let x1 = Math.round(Math.min(r.x1, r.x2));
  let x2 = Math.round(Math.max(r.x1, r.x2));
  let y1 = Math.round(Math.min(r.y1, r.y2));
  let y2 = Math.round(Math.max(r.y1, r.y2));
  if ((x2 - x1) % 2) x2++;
  if ((y2 - y1) % 2) y2++;
  if (x2 - x1 < 4) x2 = x1 + 4;
  if (y2 - y1 < 4) y2 = y1 + 4;
  return { x1, y1, x2, y2 };
}

type Poloha = 'I' | 'B' | 'O';
const poloha = (p: Bod, r: Ramecek): Poloha => {
  if (p.x > r.x1 && p.x < r.x2 && p.y > r.y1 && p.y < r.y2) return 'I';
  if (p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2) return 'B';
  return 'O';
};

/** Vodič rozložený na body po jednom dílku. */
function bodyPoDilku(w: Vodic): Bod[] {
  const out: Bod[] = [w.body[0]];
  for (let i = 1; i < w.body.length; i++) {
    const a = w.body[i - 1];
    const b = w.body[i];
    const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + Math.sign(b.x - a.x) * k, y: a.y + Math.sign(b.y - a.y) * k });
  }
  return out;
}

interface Rozdeleni {
  uvnitr: Soucastka[];
  blokyUvnitr: InstanceBloku[];
  vodiceUvnitr: Bod[][];
  vodiceVenku: Array<{ id: string; body: Bod[] }>;
  navestiUvnitr: Navesti[];
  pruchody: PruchodHranici[];
}

function rozdel(o: Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>, site: OdvozeneSite | undefined, r: Ramecek, blokDef: (b: InstanceBloku) => Blok | undefined): Rozdeleni {
  const uvnitr: Soucastka[] = [];
  for (const s of o.soucastky) {
    if (!s.umisteni) continue;
    const body = [...polohyPinuSoucastky(s), s.umisteni];
    const p = body.map((b) => poloha(b, r));
    if (p.every((x) => x === 'I')) uvnitr.push(s);
    else if (p.some((x) => x === 'I')) throw new Error(`Součástka ${s.ref} leží na hranici ohraničení. Zvětši nebo posuň rámeček, ať je celá uvnitř, nebo celá venku.`);
  }
  const blokyUvnitr: InstanceBloku[] = [];
  for (const b of o.bloky) {
    const d = blokDef(b);
    if (!d || !b.umisteni) continue;
    const body = [...polohyPinuBloku(b, d), b.umisteni];
    const p = body.map((x) => poloha(x, r));
    if (p.every((x) => x === 'I')) blokyUvnitr.push(b);
    else if (p.some((x) => x === 'I')) throw new Error(`Blok ${b.ref} leží na hranici ohraničení. Zvětši nebo posuň rámeček.`);
  }
  const vodiceUvnitr: Bod[][] = [];
  const vodiceVenku: Array<{ id: string; body: Bod[] }> = [];
  const pruchody: PruchodHranici[] = [];
  for (const w of o.kresba?.vodice ?? []) {
    const body = bodyPoDilku(w);
    const pol = body.map((b) => poloha(b, r));
    if (pol.every((x) => x === 'O')) {
      vodiceVenku.push({ id: w.id, body: w.body });
      continue;
    }
    if (pol.every((x) => x !== 'O') && pol.some((x) => x === 'I')) {
      vodiceUvnitr.push(w.body);
      continue;
    }
    // vodič po hranici
    for (let i = 1; i < body.length; i++) {
      if (pol[i] === 'B' && pol[i - 1] === 'B') throw new Error('Vodič vede po hranici ohraničení. Posuň rámeček o dílek, ať ho jen kříží.');
    }
    // rozdělit na kusy uvnitř a venku; hraniční bod patří oběma sousedním kusům
    let kus: Bod[] = [body[0]];
    let druh: 'I' | 'O' = pol[0] === 'I' ? 'I' : pol[0] === 'O' ? 'O' : pol[1] === 'I' ? 'I' : 'O';
    let k = 0;
    const uloz = () => {
      if (kus.length >= 2) {
        const z = zjednodus(kus);
        if (z.length >= 2) {
          if (druh === 'I') vodiceUvnitr.push(z);
          else vodiceVenku.push({ id: `${w.id}${k++ ? `_${k}` : ''}`, body: z });
        }
      }
    };
    const stred = { x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 };
    const pruchod = (b: Bod) => pruchody.push({ bod: b, strana: stranaRamecku({ x: b.x - stred.x, y: b.y - stred.y }, r.x2 - r.x1, r.y2 - r.y1), uzel: site?.vodice[w.id] ?? '', navrh: '', smer: 'vstup', vodic: w.id });
    // konec vodiče přímo na hranici, vodič vede dovnitř (venku na něj navazuje vývod nebo jiný vodič)
    if (pol[0] === 'B' && druh === 'I') pruchod(body[0]);
    if (pol[body.length - 1] === 'B' && pol[body.length - 2] === 'I') pruchod(body[body.length - 1]);
    for (let i = 1; i < body.length; i++) {
      kus.push(body[i]);
      if (pol[i] === 'B' && i + 1 < body.length) {
        const dalsi = pol[i + 1] === 'I' ? 'I' : 'O';
        if (dalsi !== druh) {
          pruchod(body[i]);
          uloz();
          kus = [body[i]];
          druh = dalsi;
        }
      }
    }
    uloz();
  }
  const navestiUvnitr = (o.kresba?.navesti ?? []).filter((n) => poloha(n.bod, r) === 'I');
  return { uvnitr, blokyUvnitr, vodiceUvnitr, vodiceVenku, navestiUvnitr, pruchody };
}

const ciste = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '') || 'P';

/**
 * Najde průchody vodičů hranicí a navrhne jména portů: název uzlu (A, VOUT), u země GND,
 * jinak podle strany (IN vlevo, OUT vpravo, P1…). Pořadí: vlevo, nahoře, vpravo, dole.
 */
export function pruchodyHranici(o: Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>, site: OdvozeneSite | undefined, ramecek: Ramecek, blokDef: (b: InstanceBloku) => Blok | undefined): PruchodHranici[] {
  const r = normalizujRamecek(ramecek);
  const { pruchody } = rozdel(o, site, r, blokDef);
  const poradi = { vlevo: 0, nahore: 1, vpravo: 2, dole: 3 };
  pruchody.sort((a, b) => poradi[a.strana] - poradi[b.strana] || (a.strana === 'vlevo' || a.strana === 'vpravo' ? a.bod.y - b.bod.y : a.bod.x - b.bod.x));
  const vlevo = pruchody.filter((p) => p.strana === 'vlevo' && p.uzel !== '0').length;
  const vpravo = pruchody.filter((p) => p.strana === 'vpravo' && p.uzel !== '0').length;
  const pouzite = new Set<string>();
  let n = 0;
  let iIn = 0;
  let iOut = 0;
  for (const p of pruchody) {
    let jm: string;
    if (p.uzel === '0') {
      jm = 'GND';
      p.smer = 'zem';
    } else if (p.uzel && !jeAutomatickyUzel(p.uzel)) {
      jm = ciste(p.uzel);
      p.smer = p.strana === 'vpravo' ? 'vystup' : p.strana === 'vlevo' ? 'vstup' : 'obousmerny';
    } else if (p.strana === 'vlevo') {
      jm = vlevo > 1 ? `IN${++iIn}` : 'IN';
      p.smer = 'vstup';
    } else if (p.strana === 'vpravo') {
      jm = vpravo > 1 ? `OUT${++iOut}` : 'OUT';
      p.smer = 'vystup';
    } else {
      jm = `P${++n}`;
      p.smer = 'obousmerny';
    }
    let k = jm;
    for (let i = 2; pouzite.has(k); i++) k = `${jm}_${i}`;
    pouzite.add(k);
    p.navrh = k;
  }
  return pruchody;
}

const ROT_PORTU: Record<PruchodHranici['strana'], Otoceni> = { vlevo: 0, vpravo: 0, nahore: 90, dole: 270 };

/**
 * Vytvoří blok z ohraničení. `jmena` přepíší navržená jména portů (podle pořadí průchodů).
 * Vrací koncept bloku a obvod, kde je obsah rámečku nahrazený instancí bloku na stejném místě.
 */
export function blokZOhraniceni(
  o: Obvod,
  site: OdvozeneSite | undefined,
  ramecek: Ramecek,
  id: string,
  nazev: string,
  blokDef: (b: InstanceBloku) => Blok | undefined,
  jmena?: string[],
): { balik: BalikBloku; obvod: Obvod; ref: string } {
  if (!platneIdBloku(id)) throw new Error('Id bloku smí obsahovat jen malá písmena bez diakritiky, číslice a pomlčky (např. delic-napeti).');
  const r = normalizujRamecek(ramecek);
  const roz = rozdel(o, site, r, blokDef);
  if (!roz.uvnitr.filter((s) => s.typ !== 'zem').length && !roz.blokyUvnitr.length) throw new Error('V ohraničení není žádná součástka.');
  const pruchody = pruchodyHranici(o, site, r, blokDef);
  if (!pruchody.length) throw new Error('Rámeček neprotíná žádný vodič, blok by neměl vývody. Nakresli ohraničení tak, aby ho vodiče vstupů a výstupů křížily.');
  pruchody.forEach((p, i) => {
    const j = jmena?.[i]?.trim();
    if (j) p.navrh = ciste(j);
  });
  const ids = pruchody.map((p) => p.navrh);
  const dvojite = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dvojite) throw new Error(`Jméno portu ${dvojite} je použité dvakrát. Každý průchod hranicí musí mít vlastní jméno.`);
  const podleUzlu = new Map<string, string>();
  for (const p of pruchody) {
    if (!p.uzel || p.uzel === '0') continue;
    const jiny = podleUzlu.get(p.uzel);
    if (jiny) throw new Error(`Uzel ${p.uzel} prochází hranicí dvakrát (porty ${jiny} a ${p.navrh}). Nech jen jeden průchod, nebo spoj vodiče venku.`);
    podleUzlu.set(p.uzel, p.navrh);
  }

  const c = { x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 };
  const posun = (b: Bod): Bod => ({ x: b.x - c.x, y: b.y - c.y });
  const sirka = r.x2 - r.x1;
  const vyska = r.y2 - r.y1;
  const balik = novyBalik(id, nazev);
  const blok = balik.blok;
  blok.porty = pruchody.map((p) => ({ id: p.navrh, smer: p.smer, typ: 'analog' as const }));
  blok.symbol = {
    sirka,
    vyska,
    ramecek: true,
    polohy: Object.fromEntries(pruchody.map((p) => [p.navrh, posun(p.bod)])),
    porty: Object.fromEntries(pruchody.map((p) => [p.navrh, p.strana])),
  };
  const portyVe: Soucastka[] = pruchody.map((p) => ({
    ref: p.navrh,
    typ: 'port',
    hodnoty: { nazev: p.navrh, smer: p.smer },
    piny: [],
    umisteni: { x: p.bod.x - c.x, y: p.bod.y - c.y, rot: p.smer === 'zem' ? 0 : ROT_PORTU[p.strana], zrcadlo: undefined },
  }));
  // výstupní port na pravé straně kreslí tělo vpravo (ven z rámečku) sám; vstup vlevo také
  const refyUvnitr = new Set(roz.uvnitr.map((s) => s.ref));
  const kolize = portyVe.find((p) => refyUvnitr.has(p.ref));
  if (kolize) kolize.ref = `${kolize.ref}_port`;
  const vnitrek = {
    soucastky: [...roz.uvnitr.map((s) => ({ ...structuredClone(s), piny: [], umisteni: { ...s.umisteni!, ...posun(s.umisteni!) } })), ...portyVe],
    bloky: roz.blokyUvnitr.map((b) => ({ ...structuredClone(b), piny: [], umisteni: { ...b.umisteni!, ...posun(b.umisteni!) } })),
    kresba: {
      vodice: roz.vodiceUvnitr.map((body, i) => ({ id: `w${i + 1}`, body: body.map(posun) })),
      navesti: roz.navestiUvnitr.map((n) => ({ ...structuredClone(n), bod: posun(n.bod) })),
    },
  };
  // uzly vnitřku z geometrie (netlist podobvodu čte piny součástek)
  const a = aktualizujPiny(vnitrek, blokDef);
  blok.vnitrek = { soucastky: a.soucastky, bloky: a.bloky, kresba: vnitrek.kresba };

  // obvod: obsah rámečku pryč, vodiče jen venku, na místo instance bloku
  const novy = structuredClone(o);
  const ref = (() => {
    for (let i = 1; ; i++) {
      const x = `B${i}`;
      if (![...o.soucastky, ...o.bloky].some((y) => y.ref === x)) return x;
    }
  })();
  novy.soucastky = o.soucastky.filter((s) => !refyUvnitr.has(s.ref)).map((s) => structuredClone(s));
  const blokyPryc = new Set(roz.blokyUvnitr.map((b) => b.ref));
  novy.bloky = [...o.bloky.filter((b) => !blokyPryc.has(b.ref)).map((b) => structuredClone(b)), { ref, blok: { id, verze: 'koncept' }, parametry: {}, piny: [], umisteni: { x: c.x, y: c.y } }];
  const navestiPryc = new Set(roz.navestiUvnitr.map((n) => n.id));
  const uvnitrBodu = (b: Bod) => poloha(b, r) === 'I';
  novy.kresba = {
    ...(novy.kresba ?? { vodice: [], navesti: [] }),
    vodice: roz.vodiceVenku,
    navesti: (o.kresba?.navesti ?? []).filter((n) => !navestiPryc.has(n.id)),
    sipky: (o.kresba?.sipky ?? []).filter((s) => !(uvnitrBodu(s.a) && uvnitrBodu(s.b))),
    panely: (o.kresba?.panely ?? []).filter((p) => !refyUvnitr.has(p.ref)),
    texty: o.kresba?.texty,
  };
  // kontrola: vývody instance leží na průchodech
  const piny = symbolBloku(blok).porty.map((x) => ({ x: x.bod.x + c.x, y: x.bod.y + c.y }));
  for (const p of pruchody) if (!piny.some((q) => q.x === p.bod.x && q.y === p.bod.y)) throw new Error('Vnitřní chyba: vývod bloku neleží na průchodu hranicí.');
  return { balik, obvod: novy, ref };
}

/**
 * Po úpravě vnitřku bloku z ohraničení (v editoru bloku) přepočítá polohy vývodů na značce
 * z poloh součástek „port“ – rámeček zůstává, vývody se posunou s porty.
 */
export function obnovSymbolRamecku(blok: Blok): Blok['symbol'] {
  const sym = blok.symbol;
  if (!sym?.ramecek) return sym;
  const s = sym.sirka ?? 14;
  const v = sym.vyska ?? 8;
  const polohy: Record<string, Bod> = {};
  const strany: Record<string, 'vlevo' | 'vpravo' | 'nahore' | 'dole'> = {};
  for (const p of blok.vnitrek.soucastky) {
    if (p.typ !== 'port' || !p.umisteni) continue;
    const jm = ciste(p.hodnoty.nazev ?? p.ref);
    polohy[jm] = { x: p.umisteni.x, y: p.umisteni.y };
    strany[jm] = stranaRamecku(p.umisteni, s, v);
  }
  return { ...sym, polohy, porty: strany };
}

/**
 * Změna velikosti rámečku bloku (chyba 51). Rámeček zůstává se středem v 0,0, rozměry se zaokrouhlí
 * na sudá čísla (vývody na mřížce). Porty na hraně se posunou s hranou (po hraně se jen
 * přitáhnou dovnitř, když by vypadly z rohu) a vodiče, které k nim vedou, se prodlouží nebo zkrátí.
 * Mění `soucastky` a `vodice` na místě; vrací nové rozměry.
 */
export function zmenVelikostRamecku(
  o: { soucastky: Soucastka[]; kresba?: { vodice: Vodic[] } },
  stara: { sirka: number; vyska: number },
  nova: { sirka: number; vyska: number },
): { sirka: number; vyska: number } {
  const sude = (x: number) => Math.max(4, 2 * Math.round(x / 2));
  const s1 = sude(nova.sirka);
  const v1 = sude(nova.vyska);
  const s0 = stara.sirka;
  const v0 = stara.vyska;
  const e = 0.01;
  const omez = (x: number, m: number) => Math.max(-m + 1, Math.min(m - 1, x));
  for (const p of o.soucastky) {
    if (p.typ !== 'port' || !p.umisteni) continue;
    const u = p.umisteni;
    let nb: Bod | undefined;
    if (Math.abs(u.x + s0 / 2) < e && Math.abs(u.y) <= v0 / 2 + e) nb = { x: -s1 / 2, y: omez(u.y, v1 / 2) };
    else if (Math.abs(u.x - s0 / 2) < e && Math.abs(u.y) <= v0 / 2 + e) nb = { x: s1 / 2, y: omez(u.y, v1 / 2) };
    else if (Math.abs(u.y + v0 / 2) < e && Math.abs(u.x) <= s0 / 2 + e) nb = { x: omez(u.x, s1 / 2), y: -v1 / 2 };
    else if (Math.abs(u.y - v0 / 2) < e && Math.abs(u.x) <= s0 / 2 + e) nb = { x: omez(u.x, s1 / 2), y: v1 / 2 };
    if (!nb || (nb.x === u.x && nb.y === u.y)) continue;
    const stary = { x: u.x, y: u.y };
    p.umisteni = { ...u, x: nb.x, y: nb.y };
    for (const w of o.kresba?.vodice ?? []) {
      const n = w.body.length;
      for (const konec of [0, n - 1]) {
        const k = w.body[konec];
        if (k.x !== stary.x || k.y !== stary.y) continue;
        // vodič k portu: konec přesunout do nového místa, případně přes roh
        const roh = nb.x !== stary.x && nb.y !== stary.y ? [{ x: nb.x, y: stary.y }] : [];
        const body = konec === 0 ? [nb, ...roh, ...w.body] : [...w.body, ...roh.reverse(), nb];
        w.body = zjednodus(body);
        break;
      }
    }
  }
  return { sirka: s1, vyska: v1 };
}
