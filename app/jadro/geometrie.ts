/**
 * Geometrie schématu: polohy pinů a odvození uzlů z vodičů.
 *
 * Souřadnice jsou v jednotkách mřížky (1 = 10 px při zvětšení 100 %).
 * Uzly se odvozují takto: body se stejnou souřadnicí jsou spojené, konec vodiče nebo pin
 * ležící na úsečce jiného vodiče se s ní spojí (odbočka „T“), křížení bez bodu se nespojí.
 * Návěští pojmenuje uzel, stejná návěští spojí oddělené části. Zem pojmenuje uzel "0".
 */
import type { Blok, Bod, InstanceBloku, Navesti, Obvod, Otoceni, Port, Schema, Soucastka, Umisteni, Vodic } from './model';
import { definice, ZDROJE_MINUS_ZEM } from './soucastky';

/** Polohy pinů typu součástky při otočení 0° (v pořadí pinů definice). */
const PINY: Record<string, Bod[]> = {
  rezistor: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  kondenzator: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  civka: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  spinac: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  potenciometr: [
    { x: -3, y: 0 },
    { x: 0, y: -2 },
    { x: 3, y: 0 },
  ],
  zdroj_napeti: [
    { x: 0, y: -3 },
    { x: 0, y: 3 },
  ],
  zdroj_proudu: [
    { x: 0, y: -3 },
    { x: 0, y: 3 },
  ],
  zdroj_e: [
    { x: 2, y: -3 },
    { x: 2, y: 3 },
    { x: -3, y: -1 },
    { x: -3, y: 1 },
  ],
  zdroj_g: [
    { x: 2, y: -3 },
    { x: 2, y: 3 },
    { x: -3, y: -1 },
    { x: -3, y: 1 },
  ],
  zem: [{ x: 0, y: 0 }],
  port: [{ x: 0, y: 0 }],
  dioda: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  zenerova_dioda: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  led: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  bjt_npn: [
    { x: 2, y: -3 },
    { x: -2, y: 0 },
    { x: 2, y: 3 },
  ],
  bjt_pnp: [
    { x: 2, y: -3 },
    { x: -2, y: 0 },
    { x: 2, y: 3 },
  ],
  mosfet_n: [
    { x: 2, y: -3 },
    { x: -2, y: 0 },
    { x: 2, y: 3 },
  ],
  mosfet_p: [
    { x: 2, y: -3 },
    { x: -2, y: 0 },
    { x: 2, y: 3 },
  ],
  oz: [
    { x: -4, y: 2 },
    { x: -4, y: -2 },
    { x: 4, y: 0 },
    { x: 0, y: -3 },
    { x: 0, y: 3 },
  ],
  schmitt_invertor: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  hradlo_not: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  hradlo_buf: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  klopny_d: [
    { x: -4, y: -1 },
    { x: -4, y: 1 },
    { x: 4, y: -1 },
    { x: 4, y: 1 },
  ],
  voltmetr: [
    { x: 0, y: -3 },
    { x: 0, y: 3 },
  ],
  ampermetr: [
    { x: -3, y: 0 },
    { x: 3, y: 0 },
  ],
  sonda_osc: [
    { x: 0, y: -3 },
    { x: 0, y: 3 },
  ],
  generator: [
    { x: 0, y: -3 },
    { x: 0, y: 3 },
  ],
  zdroj_lab: [
    { x: 0, y: -3 },
    { x: 0, y: 3 },
  ],
};
for (const g of ['hradlo_and', 'hradlo_nand', 'hradlo_or', 'hradlo_nor', 'hradlo_xor', 'hradlo_xnor']) {
  PINY[g] = [
    { x: -3, y: -1 },
    { x: -3, y: 1 },
    { x: 3, y: 0 },
  ];
}

export function pinyTypu(typ: string): Bod[] {
  const p = PINY[typ];
  if (!p) throw new Error(`Typ ${typ} nemá definované polohy pinů.`);
  return p;
}

/** Otočení (po směru hodinových ručiček na obrazovce, osa y dolů) a zrcadlení. */
export function transformuj(b: Bod, u: { rot?: Otoceni; zrcadlo?: boolean }): Bod {
  let x = u.zrcadlo ? -b.x : b.x;
  let y = b.y;
  switch (u.rot ?? 0) {
    case 90:
      [x, y] = [-y, x];
      break;
    case 180:
      [x, y] = [-x, -y];
      break;
    case 270:
      [x, y] = [y, -x];
      break;
  }
  return { x: x + 0, y: y + 0 };
}

export function polohyPinuSoucastky(s: Soucastka): Bod[] {
  const u: Umisteni = s.umisteni ?? { x: 0, y: 0 };
  return pinyTypu(s.typ).map((p) => {
    const t = transformuj(p, u);
    return { x: u.x + t.x, y: u.y + t.y };
  });
}

/** Rozměr a polohy portů symbolu bloku. */
export function symbolBloku(blok: Pick<Blok, 'porty' | 'symbol'>): { sirka: number; vyska: number; porty: Array<{ port: Port; bod: Bod; strana: 'vlevo' | 'vpravo' | 'nahore' | 'dole' }> } {
  const strany: Record<'vlevo' | 'vpravo' | 'nahore' | 'dole', Port[]> = { vlevo: [], vpravo: [], nahore: [], dole: [] };
  for (const p of blok.porty) {
    const s = blok.symbol?.porty?.[p.id] ?? (p.smer === 'vystup' ? 'vpravo' : p.smer === 'zem' ? 'dole' : p.smer === 'napajeni' ? 'nahore' : 'vlevo');
    strany[s].push(p);
  }
  if (blok.symbol?.polohy) {
    // blok z ohraničení: vývody přesně tam, kde vodiče protnuly rámeček
    const s = blok.symbol.sirka ?? 14;
    const v = blok.symbol.vyska ?? 8;
    const out: Array<{ port: Port; bod: Bod; strana: 'vlevo' | 'vpravo' | 'nahore' | 'dole' }> = [];
    for (const p of blok.porty) {
      const bod = blok.symbol.polohy[p.id];
      if (!bod) continue;
      const strana = blok.symbol.porty?.[p.id] ?? stranaRamecku(bod, s, v);
      out.push({ port: p, bod, strana });
    }
    // port bez polohy (přidaný později) dostane místo na levé straně
    const bez = blok.porty.filter((p) => !blok.symbol!.polohy![p.id]);
    bez.forEach((p, i) => out.push({ port: p, bod: { x: -s / 2, y: -v / 2 + 2 + i * 2 }, strana: 'vlevo' }));
    return { sirka: s, vyska: v, porty: out };
  }
  const svisle = Math.max(strany.vlevo.length, strany.vpravo.length);
  const vodorovne = Math.max(strany.nahore.length, strany.dole.length);
  const vyska = blok.symbol?.vyska ?? Math.max(8, 2 * svisle + 4);
  const sirka = blok.symbol?.sirka ?? Math.max(14, 2 * vodorovne + 6);
  // vyska a sirka sudé, aby piny ležely na mřížce
  const v = vyska % 2 ? vyska + 1 : vyska;
  const s = sirka % 2 ? sirka + 1 : sirka;
  const out: Array<{ port: Port; bod: Bod; strana: 'vlevo' | 'vpravo' | 'nahore' | 'dole' }> = [];
  const rozloz = (n: number, delka: number) => Array.from({ length: n }, (_, i) => -delka / 2 + Math.round(((i + 1) * delka) / (n + 1)));
  rozloz(strany.vlevo.length, v).forEach((y, i) => out.push({ port: strany.vlevo[i], bod: { x: -s / 2 - 2, y }, strana: 'vlevo' }));
  rozloz(strany.vpravo.length, v).forEach((y, i) => out.push({ port: strany.vpravo[i], bod: { x: s / 2 + 2, y }, strana: 'vpravo' }));
  rozloz(strany.nahore.length, s).forEach((x, i) => out.push({ port: strany.nahore[i], bod: { x, y: -v / 2 - 2 }, strana: 'nahore' }));
  rozloz(strany.dole.length, s).forEach((x, i) => out.push({ port: strany.dole[i], bod: { x, y: v / 2 + 2 }, strana: 'dole' }));
  return { sirka: s, vyska: v, porty: out };
}

/** Na které straně rámečku (šířka s, výška v, střed 0,0) leží bod. */
export function stranaRamecku(b: Bod, s: number, v: number): 'vlevo' | 'vpravo' | 'nahore' | 'dole' {
  const vz = [
    ['vlevo', Math.abs(b.x + s / 2)],
    ['vpravo', Math.abs(b.x - s / 2)],
    ['nahore', Math.abs(b.y + v / 2)],
    ['dole', Math.abs(b.y - v / 2)],
  ] as const;
  return [...vz].sort((a, c) => a[1] - c[1])[0][0];
}

export function polohyPinuBloku(b: InstanceBloku, blok: Pick<Blok, 'porty' | 'symbol'>): Bod[] {
  const sym = symbolBloku(blok);
  const u = b.umisteni ?? { x: 0, y: 0 };
  return blok.porty.map((p) => {
    const bod = sym.porty.find((x) => x.port.id === p.id)!.bod;
    const t = transformuj(bod, u);
    return { x: u.x + t.x, y: u.y + t.y };
  });
}

const klic = (b: Bod) => `${b.x},${b.y}`;

function naUsecce(p: Bod, a: Bod, b: Bod): boolean {
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  if (Math.abs(cross) > 1e-9) return false;
  return p.x >= Math.min(a.x, b.x) - 1e-9 && p.x <= Math.max(a.x, b.x) + 1e-9 && p.y >= Math.min(a.y, b.y) - 1e-9 && p.y <= Math.max(a.y, b.y) + 1e-9;
}

class UF {
  r = new Map<string, string>();
  f(x: string): string {
    if (!this.r.has(x)) this.r.set(x, x);
    let y = x;
    while (this.r.get(y) !== y) y = this.r.get(y)!;
    this.r.set(x, y);
    return y;
  }
  u(a: string, b: string) {
    this.r.set(this.f(a), this.f(b));
  }
}

export interface OdvozeneSite {
  /** jména uzlů pro piny součástek (podle ref) */
  pinySoucastek: Record<string, string[]>;
  pinyBloku: Record<string, string[]>;
  /** uzel každého vodiče (pro barvení napětím) */
  vodice: Record<string, string>;
  /** body, kde se stýkají 3 a více konců (tečky spojů) */
  spoje: Bod[];
  /** návěští, která se navzájem zkratovala s jiným jménem (konflikt) */
  konflikty: string[];
}

function sanitizuj(s: string): string {
  return s.replace(/[^A-Za-z0-9_]/g, '_');
}

/** Odvodí uzly ze schématu (vodiče, návěští, zem, porty). */
export function odvodSite(
  soucastky: Soucastka[],
  bloky: InstanceBloku[],
  kresba: Schema | undefined,
  blokDef: (b: InstanceBloku) => Pick<Blok, 'porty' | 'symbol'> | undefined,
): OdvozeneSite {
  const uf = new UF();
  const vodice: Vodic[] = kresba?.vodice ?? [];
  const navesti: Navesti[] = kresba?.navesti ?? [];
  const usecky: Array<[Bod, Bod, string]> = [];
  const pocetKoncu = new Map<string, number>();
  const pridejKonec = (b: Bod) => pocetKoncu.set(klic(b), (pocetKoncu.get(klic(b)) ?? 0) + 1);

  for (const v of vodice) {
    for (let i = 1; i < v.body.length; i++) {
      uf.u(klic(v.body[i - 1]), klic(v.body[i]));
      usecky.push([v.body[i - 1], v.body[i], v.id]);
    }
    for (const b of v.body) uf.f(klic(b));
    pridejKonec(v.body[0]);
    pridejKonec(v.body[v.body.length - 1]);
    for (let i = 1; i < v.body.length - 1; i++) {
      pocetKoncu.set(klic(v.body[i]), (pocetKoncu.get(klic(v.body[i])) ?? 0) + 2);
    }
  }

  const polohySoucastek = new Map<string, Bod[]>();
  for (const s of soucastky) {
    if (!s.umisteni) continue;
    const p = polohyPinuSoucastky(s);
    polohySoucastek.set(s.ref, p);
    for (const b of p) {
      uf.f(klic(b));
      pridejKonec(b);
    }
  }
  const polohyBloku = new Map<string, Bod[]>();
  for (const b of bloky) {
    const def = blokDef(b);
    if (!def || !b.umisteni) continue;
    const p = polohyPinuBloku(b, def);
    polohyBloku.set(b.ref, p);
    for (const x of p) {
      uf.f(klic(x));
      pridejKonec(x);
    }
  }
  for (const n of navesti) {
    uf.f(klic(n.bod));
    pridejKonec(n.bod);
  }

  // odbočky: bod (konec vodiče, pin, návěští) ležící na úsečce jiného vodiče
  const body = [...uf.r.keys()].map((k) => {
    const [x, y] = k.split(',').map(Number);
    return { x, y };
  });
  for (const p of body) {
    for (const [a, b] of usecky) {
      if (naUsecce(p, a, b)) {
        uf.u(klic(p), klic(a));
        if (klic(p) !== klic(a) && klic(p) !== klic(b)) pocetKoncu.set(klic(p), (pocetKoncu.get(klic(p)) ?? 0) + 2);
      }
    }
  }

  // návěští se stejným jménem spojí oddělené části obvodu
  const jmenoNavesti = (n: Navesti) => (['0', 'GND', 'gnd'].includes(n.nazev) ? '0' : sanitizuj(n.nazev));
  const podleJmena = new Map<string, string>();
  for (const n of navesti) {
    const jm = jmenoNavesti(n);
    const jiny = podleJmena.get(jm);
    if (jiny) uf.u(klic(n.bod), jiny);
    else podleJmena.set(jm, klic(n.bod));
  }
  // jména uzlů: zem (3) > port (2) > návěští (1) > automatické
  const kandidati = new Map<string, Array<{ jmeno: string; p: number }>>();
  const kandidat = (b: Bod, jmeno: string, p: number) => {
    const k = uf.f(klic(b));
    kandidati.set(k, [...(kandidati.get(k) ?? []), { jmeno, p }]);
  };
  for (const s of soucastky) {
    const p = polohySoucastek.get(s.ref);
    if (!p) continue;
    if (s.typ === 'zem') kandidat(p[0], '0', 3);
    // zdroj s volbou „mínus = zem“: záporný vývod je uzel 0
    if (ZDROJE_MINUS_ZEM.has(s.typ) && s.hodnoty.minusZem === 'ano' && p[1]) kandidat(p[1], '0', 3);
    if (s.typ === 'port') {
      // port zemi (GND) uvnitř bloku = zem, ne další jméno téhož uzlu
      const jm = s.hodnoty.nazev ?? s.ref;
      if (/^(0|gnd)$/i.test(jm)) kandidat(p[0], '0', 3);
      else kandidat(p[0], sanitizuj(jm), 2);
    }
  }
  for (const n of navesti) kandidat(n.bod, jmenoNavesti(n), jmenoNavesti(n) === '0' ? 3 : 1);
  const finalni = new Map<string, { jmeno: string; p: number }>();
  const konflikty: string[] = [];
  for (const [k, seznam] of kandidati) {
    const serazene = [...seznam].sort((a, b) => b.p - a.p);
    finalni.set(k, serazene[0]);
    const ruzne = [...new Set(seznam.filter((x) => x.p < 3).map((x) => x.jmeno))];
    if (ruzne.length > 1 || (ruzne.length === 1 && serazene[0].jmeno === '0' && seznam.some((x) => x.p === 2))) konflikty.push(ruzne.concat(serazene[0].jmeno === '0' ? ['0'] : []).join(' × '));
  }

  const automaticke = new Map<string, string>();
  const jmenoUzlu = (koren: string, navrh: string) => {
    const f = finalni.get(koren);
    if (f) return f.jmeno;
    if (!automaticke.has(koren)) automaticke.set(koren, navrh);
    return automaticke.get(koren)!;
  };

  const pinySoucastek: Record<string, string[]> = {};
  // seřadit podle ref, aby automatická jména byla stabilní
  const serazene = [...soucastky].sort((a, b) => a.ref.localeCompare(b.ref, 'cs', { numeric: true }));
  for (const s of serazene) {
    const p = polohySoucastek.get(s.ref);
    if (!p) {
      pinySoucastek[s.ref] = s.piny;
      continue;
    }
    const def = definice(s.typ);
    pinySoucastek[s.ref] = p.map((b, i) => {
      const koren = uf.f(klic(b));
      // pin bez jakéhokoli spojení = nepřipojený
      const pripojeno = finalni.has(koren) || jeSpojeny(koren, b);
      if (!pripojeno && s.typ !== 'zem' && s.typ !== 'port') return '';
      return jmenoUzlu(koren, `N_${sanitizuj(s.ref)}_${sanitizuj(def.piny[i].id === '+' ? 'p' : def.piny[i].id === '-' ? 'n' : def.piny[i].id)}`);
    });
  }
  const pinyBloku: Record<string, string[]> = {};
  for (const b of [...bloky].sort((a, c) => a.ref.localeCompare(c.ref, 'cs', { numeric: true }))) {
    const p = polohyBloku.get(b.ref);
    if (!p) {
      pinyBloku[b.ref] = b.piny;
      continue;
    }
    const def = blokDef(b)!;
    pinyBloku[b.ref] = p.map((x, i) => {
      const koren = uf.f(klic(x));
      // nezapojený napájecí vývod se sám připojí na globální síť stejného jména (VCC, VEE…)
      if (!finalni.has(koren) && !jeSpojeny(koren, x)) return def.porty[i].smer === 'napajeni' ? sanitizuj(def.porty[i].id) : '';
      return jmenoUzlu(koren, `N_${sanitizuj(b.ref)}_${sanitizuj(def.porty[i].id)}`);
    });
  }
  const vodiceSite: Record<string, string> = {};
  for (const v of vodice) {
    const koren = uf.f(klic(v.body[0]));
    vodiceSite[v.id] = jmenoUzlu(koren, `N_${v.id}`);
  }

  function jeSpojeny(koren: string, b: Bod): boolean {
    // spojený = ve stejné množině je ještě jiný bod (vodič nebo jiný pin)
    let n = 0;
    for (const k of uf.r.keys()) {
      if (uf.f(k) === koren) {
        n++;
        if (n > 1) return true;
      }
    }
    return (pocetKoncu.get(klic(b)) ?? 0) > 1;
  }

  const spoje: Bod[] = [];
  for (const [k, n] of pocetKoncu) {
    if (n >= 3) {
      const [x, y] = k.split(',').map(Number);
      spoje.push({ x, y });
    }
  }
  return { pinySoucastek, pinyBloku, vodice: vodiceSite, spoje, konflikty };
}

/** Vrátí obvod s piny odvozenými z kresby. Součástky bez umístění si nechají své piny. */
export function aktualizujPiny<T extends Pick<Obvod, 'soucastky' | 'bloky' | 'kresba'>>(o: T, blokDef: (b: InstanceBloku) => Pick<Blok, 'porty' | 'symbol'> | undefined): T & { site: OdvozeneSite } {
  const site = odvodSite(o.soucastky, o.bloky, o.kresba, blokDef);
  return {
    ...o,
    soucastky: o.soucastky.map((s) => ({ ...s, piny: site.pinySoucastek[s.ref] ?? s.piny })),
    bloky: o.bloky.map((b) => ({ ...b, piny: site.pinyBloku[b.ref] ?? b.piny })),
    site,
  };
}

/** Pravoúhlá trasa vodiče mezi dvěma body (nejdřív vodorovně, pak svisle). */
export function pravouhlaTrasa(a: Bod, b: Bod, nejdrivSvisle = false): Bod[] {
  if (a.x === b.x || a.y === b.y) return [a, b];
  const roh = nejdrivSvisle ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
  return [a, roh, b];
}
