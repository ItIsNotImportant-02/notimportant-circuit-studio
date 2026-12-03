/**
 * Editor značky bloku (chyby 50–52): v editoru zapojení bloku v pohledu Bloky. Ukazuje značku
 * tak, jak bude vypadat v obvodu, a jde na ni kreslit (čára, obdélník, kruh, text, vzorec,
 * značka součástky), zvolit, co krabička ukáže, a změnit velikost (u bloku z ohraničení se
 * porty posunou s hranou). Každá úprava je jeden krok Zpět (Ctrl+Z).
 */
import { useMemo, useRef, useState } from 'react';
import { useStav } from '../stav';
import { G } from '../symboly';
import { Schema } from './Platno';
import { KresbaSymbolu } from './KresbaSymbolu';
import { symbolBloku } from '../../jadro/geometrie';
import { synchronizujPorty } from '../../jadro/bloky';
import { obnovSymbolRamecku, zmenVelikostRamecku } from '../../jadro/ohraniceni';
import { SOUCASTKY } from '../../jadro/soucastky';
import { VYCHOZI_ZOBRAZENI_SYMBOLU, type BalikBloku, type Blok, type Bod, type InstanceBloku, type PrvekSymbolu, type ZobrazeniSymbolu } from '../../jadro/model';

type Nastroj = 'vyber' | 'cara' | 'obdelnik' | 'kruh' | 'text' | 'vzorec' | 'ikona';

const NASTROJE: Array<[Nastroj, string, string]> = [
  ['vyber', 'Výběr', 'Vybrat a táhnout prvek kresby (Delete smaže)'],
  ['cara', 'Čára', 'Táhni od začátku ke konci'],
  ['obdelnik', 'Obdélník', 'Táhni přes úhlopříčku'],
  ['kruh', 'Kruh', 'Táhni od středu'],
  ['text', 'Text', 'Klikni, kam text patří'],
  ['vzorec', 'Vzorec', 'Klikni, kam vzorec patří (LaTeX nebo vzorec bloku)'],
  ['ikona', 'Značka', 'Klikni, kam patří malá značka součástky'],
];

const pul = (x: number) => Math.round(x * 2) / 2;

/** Blok tak, jak by byl po uložení: porty a polohy vývodů podle zapojení v editoru. */
export function blokZEditoru(balik: BalikBloku, vnitrek: Pick<Blok['vnitrek'], 'soucastky' | 'bloky' | 'kresba'>): Blok {
  const b: Blok = { ...balik.blok, vnitrek: { soucastky: vnitrek.soucastky, bloky: vnitrek.bloky, kresba: vnitrek.kresba } };
  b.porty = synchronizujPorty(b).porty;
  if (b.symbol?.ramecek) b.symbol = obnovSymbolRamecku(b);
  return b;
}

export function EditorSymbolu() {
  const obvod = useStav((s) => s.obvod)!;
  const dokument = useStav((s) => s.dokument);
  const zmen = useStav((s) => s.zmen);
  const defGlobal = useStav((s) => s.defBloku);
  const [nastroj, setNastroj] = useState<Nastroj>('vyber');
  const [vybrany, setVybrany] = useState<string>();
  const [ikona, setIkona] = useState('oz');
  const [kresli, setKresli] = useState<{ a: Bod; b: Bod }>();
  const tah = useRef<{ id: string; start: Bod; puvodni: PrvekSymbolu } | undefined>(undefined);
  const svg = useRef<SVGSVGElement>(null);

  const balik = dokument.druh === 'blok' ? dokument.balik : undefined;
  // varianta má rozhraní z ideální varianty: značka se počítá z ní a velikost se tu nemění
  const varianta = dokument.druh === 'blok' ? dokument.varianta : undefined;
  const blok = useMemo(() => (balik ? blokZEditoru(balik, varianta ? balik.blok.vnitrek : obvod) : undefined), [balik, obvod, varianta]);
  const bezKresby = useMemo(() => (blok ? { ...blok, symbol: { ...blok.symbol, kresba: undefined } } : undefined), [blok]);
  const defBloku = useMemo(() => (b: Pick<InstanceBloku, 'blok'>) => (blok && b.blok.id === blok.id ? bezKresby : defGlobal(b)), [blok, bezKresby, defGlobal]);
  const instance = useMemo(() => ({ soucastky: [], bloky: [{ ref: 'B1', blok: { id: blok?.id ?? '', verze: 'koncept' as const }, parametry: {}, piny: [], umisteni: { x: 0, y: 0 } }], kresba: { vodice: [], navesti: [] } }), [blok?.id]);
  if (!blok || !balik) return null;

  const sym = symbolBloku(blok);
  const kresba = blok.symbol?.kresba ?? [];
  const zob = { ...VYCHOZI_ZOBRAZENI_SYMBOLU, ...(blok.symbol?.zobrazit ?? {}) };
  const okraj = 6;
  const vb = { x: (-sym.sirka / 2 - okraj) * G, y: (-sym.vyska / 2 - okraj) * G, w: (sym.sirka + 2 * okraj) * G, h: (sym.vyska + 2 * okraj) * G };
  const prvek = kresba.find((p) => p.id === vybrany);

  /** úprava symbolu bloku jako jeden krok historie */
  const upravSymbol = (f: (s: NonNullable<Blok['symbol']>) => void, bezHistorie = false) =>
    zmen((o) => o, bezHistorie, (b) => {
      const s = structuredClone(b.blok.symbol ?? {});
      f(s);
      b.blok.symbol = s;
    });
  const upravPrvek = (id: string, f: (p: PrvekSymbolu) => void, bezHistorie = false) =>
    upravSymbol((s) => {
      const p = s.kresba?.find((x) => x.id === id);
      if (p) f(p);
    }, bezHistorie);
  const pridej = (p: PrvekSymbolu) => {
    upravSymbol((s) => (s.kresba = [...(s.kresba ?? []), p]));
    setVybrany(p.id);
    setNastroj('vyber');
  };
  const smaz = (id: string) => {
    upravSymbol((s) => (s.kresba = (s.kresba ?? []).filter((x) => x.id !== id)));
    setVybrany(undefined);
  };
  const velikost = (sirka: number, vyska: number) => {
    if (blok.symbol?.ramecek) {
      // porty zůstanou na hraně, vodiče k nim se prodlouží (chyba 51)
      let soucastky = obvod.soucastky;
      zmen(
        (o) => {
          zmenVelikostRamecku(o, { sirka: sym.sirka, vyska: sym.vyska }, { sirka, vyska });
          soucastky = o.soucastky;
          return o;
        },
        false,
        (b) => {
          const s = Math.max(4, 2 * Math.round(sirka / 2));
          const v = Math.max(4, 2 * Math.round(vyska / 2));
          b.blok.symbol = obnovSymbolRamecku({ ...b.blok, symbol: { ...b.blok.symbol, sirka: s, vyska: v }, vnitrek: { ...b.blok.vnitrek, soucastky } });
        },
      );
    } else upravSymbol((s) => Object.assign(s, { sirka: Math.max(4, 2 * Math.round(sirka / 2)), vyska: Math.max(4, 2 * Math.round(vyska / 2)) }));
  };

  const bodMysi = (e: React.PointerEvent): Bod => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: pul(p.x / G), y: pul(p.y / G) };
  };
  const id = () => `k${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

  const dolu = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const b = bodMysi(e);
    if (nastroj === 'vyber') {
      const cil = (e.target as Element).closest('[data-prvek-symbolu]')?.getAttribute('data-prvek-symbolu');
      setVybrany(cil ?? undefined);
      if (cil) {
        const p = kresba.find((x) => x.id === cil)!;
        tah.current = { id: cil, start: b, puvodni: structuredClone(p) };
        upravSymbol(() => undefined); // jeden krok historie pro celé tažení
        svg.current?.setPointerCapture(e.pointerId);
      }
      return;
    }
    if (nastroj === 'cara' || nastroj === 'obdelnik' || nastroj === 'kruh') {
      setKresli({ a: b, b });
      svg.current?.setPointerCapture(e.pointerId);
      return;
    }
    if (nastroj === 'text') pridej({ id: id(), druh: 'text', bod: b, text: 'Text' });
    else if (nastroj === 'vzorec') pridej(blok.vzorce.length ? { id: id(), druh: 'vzorec', bod: b, vzorec: blok.vzorce[0].id } : { id: id(), druh: 'vzorec', bod: b, latex: 'U_2 = U_1\\frac{R_2}{R_1+R_2}' });
    else if (nastroj === 'ikona') pridej({ id: id(), druh: 'ikona', bod: b, typ: ikona });
  };
  const pohyb = (e: React.PointerEvent) => {
    if (kresli) {
      const b = bodMysi(e);
      if (b.x !== kresli.b.x || b.y !== kresli.b.y) setKresli({ ...kresli, b });
      return;
    }
    const t = tah.current;
    if (!t) return;
    const b = bodMysi(e);
    const dx = b.x - t.start.x;
    const dy = b.y - t.start.y;
    const p = structuredClone(t.puvodni);
    const pos = (q: Bod) => ({ x: q.x + dx, y: q.y + dy });
    if (p.druh === 'cara' || p.druh === 'obdelnik') Object.assign(p, { a: pos(p.a), b: pos(p.b) });
    else if (p.druh === 'kruh') p.stred = pos(p.stred);
    else if (p.druh !== 'sipka') p.bod = pos(p.bod);
    upravPrvek(t.id, (x) => Object.assign(x, p), true);
  };
  const nahoru = () => {
    tah.current = undefined;
    if (!kresli) return;
    const { a, b } = kresli;
    setKresli(undefined);
    if (a.x === b.x && a.y === b.y) return;
    if (nastroj === 'cara') pridej({ id: id(), druh: 'cara', a, b });
    else if (nastroj === 'obdelnik') pridej({ id: id(), druh: 'obdelnik', a, b });
    else if (nastroj === 'kruh') pridej({ id: id(), druh: 'kruh', stred: a, r: Math.max(0.5, pul(Math.hypot(b.x - a.x, b.y - a.y))) });
  };

  const Zaskrt = ({ k, popis }: { k: keyof ZobrazeniSymbolu; popis: string }) => (
    <label className="row" style={{ gap: 6, fontSize: 12 }}>
      <input type="checkbox" checked={zob[k]} onChange={(e) => upravSymbol((s) => (s.zobrazit = { ...(s.zobrazit ?? {}), [k]: e.target.checked }))} data-testid={`symbol-zobrazit-${k}`} />
      {popis}
    </label>
  );

  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex' }} data-testid="editor-symbolu" tabIndex={0} onKeyDown={(e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && vybrany && !(e.target as HTMLElement).closest('input,textarea,select')) smaz(vybrany);
      if (e.key === 'Escape') (setNastroj('vyber'), setVybrany(undefined));
    }}>
      <div className="sloupec" style={{ width: 230, flexShrink: 0, padding: 10, gap: 12, borderRight: '1px solid var(--line2)', background: 'var(--panel)', overflowY: 'auto' }}>
        <div className="sloupec" style={{ gap: 4 }}>
          <div className="lbl">Kreslení na značku</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
            {NASTROJE.map(([n, popis, tip]) => (
              <button key={n} className={`btn mal${nastroj === n ? ' pri' : ''}`} title={tip} onClick={() => setNastroj(n)} data-testid={`symbol-nastroj-${n}`}>
                {popis}
              </button>
            ))}
          </div>
          {nastroj === 'ikona' && (
            <select className="field" value={ikona} onChange={(e) => setIkona(e.target.value)} aria-label="Značka součástky">
              {Object.values(SOUCASTKY).map((d) => (
                <option key={d.typ} value={d.typ}>
                  {d.nazev}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="sloupec" style={{ gap: 4 }}>
          <div className="lbl">Krabička ukazuje</div>
          <Zaskrt k="oznaceni" popis="Označení (B1)" />
          <Zaskrt k="nazev" popis="Název bloku" />
          <Zaskrt k="parametry" popis="Parametry s hodnotami" />
          <Zaskrt k="porty" popis="Jména vývodů" />
          <Zaskrt k="verze" popis="Verze" />
        </div>
        <div className="sloupec" style={{ gap: 4 }}>
          <div className="lbl">Velikost (dílky)</div>
          <div className="row" style={{ gap: 6, fontSize: 12 }}>
            šířka
            <input className="field mono" type="number" step={2} min={4} style={{ width: 56 }} disabled={!!varianta} value={sym.sirka} onChange={(e) => velikost(Number(e.target.value), sym.vyska)} data-testid="symbol-sirka" />
            výška
            <input className="field mono" type="number" step={2} min={4} style={{ width: 56 }} disabled={!!varianta} value={sym.vyska} onChange={(e) => velikost(sym.sirka, Number(e.target.value))} data-testid="symbol-vyska" />
          </div>
          {varianta && <div className="dim" style={{ fontSize: 11 }}>Velikost a vývody patří rozhraní, mění se v ideální variantě.</div>}
          {blok.symbol?.ramecek && <div className="dim" style={{ fontSize: 11 }}>Blok z ohraničení: porty zůstávají na hraně a posunou se s ní. Hranici jde táhnout i v pohledu Součástky.</div>}
        </div>
        {prvek && (
          <div className="sloupec" style={{ gap: 6 }} data-testid="vlastnosti-prvku-symbolu">
            <div className="lbl">Vybraný prvek</div>
            {prvek.druh === 'text' && (
              <>
                <input className="field" value={prvek.text} onChange={(e) => upravPrvek(prvek.id, (p) => p.druh === 'text' && (p.text = e.target.value))} aria-label="Text" data-testid="prvek-text" />
                <label className="row" style={{ gap: 6, fontSize: 12 }}>
                  velikost
                  <input className="field mono" type="number" min={6} max={40} style={{ width: 56 }} value={prvek.velikost ?? 11} onChange={(e) => upravPrvek(prvek.id, (p) => p.druh === 'text' && (p.velikost = Number(e.target.value)))} />
                </label>
              </>
            )}
            {prvek.druh === 'vzorec' && (
              <>
                <select className="field" value={prvek.vzorec ?? ''} onChange={(e) => upravPrvek(prvek.id, (p) => p.druh === 'vzorec' && (p.vzorec = e.target.value || undefined))} aria-label="Vzorec bloku" data-testid="prvek-vzorec">
                  <option value="">— vlastní LaTeX —</option>
                  {blok.vzorce.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nazev}
                    </option>
                  ))}
                </select>
                {!prvek.vzorec && <textarea className="field mono" rows={2} value={prvek.latex ?? ''} onChange={(e) => upravPrvek(prvek.id, (p) => p.druh === 'vzorec' && (p.latex = e.target.value))} aria-label="LaTeX" data-testid="prvek-latex" />}
                <div className="dim" style={{ fontSize: 11 }}>Vzorec bloku se na značce mění s ním (Vzorce v editoru bloku).</div>
              </>
            )}
            {prvek.druh === 'ikona' && (
              <select className="field" value={prvek.typ} onChange={(e) => upravPrvek(prvek.id, (p) => p.druh === 'ikona' && (p.typ = e.target.value))} aria-label="Značka">
                {Object.values(SOUCASTKY).map((d) => (
                  <option key={d.typ} value={d.typ}>
                    {d.nazev}
                  </option>
                ))}
              </select>
            )}
            <button className="btn mal" onClick={() => smaz(prvek.id)} data-testid="prvek-smazat">
              Smazat prvek
            </button>
          </div>
        )}
        <div className="dim" style={{ fontSize: 11, marginTop: 'auto' }}>
          Takhle bude blok vypadat v obvodu (pohled Bloky). Vnitřní zapojení upravíš v pohledu Součástky. Ctrl+S uloží koncept, Ctrl+Z vrátí úpravu.
        </div>
      </div>
      <svg ref={svg} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} className="paper" style={{ flex: 1, minWidth: 0, height: '100%', display: 'block', cursor: nastroj === 'vyber' ? 'default' : 'crosshair', touchAction: 'none' }} onPointerDown={dolu} onPointerMove={pohyb} onPointerUp={nahoru} data-testid="platno-symbolu">
        <defs>
          <pattern id="mrizka-symbolu" width={G} height={G} patternUnits="userSpaceOnUse" x={0} y={0}>
            <circle cx={0} cy={0} r={0.7} style={{ fill: 'var(--line2)' }} />
          </pattern>
        </defs>
        <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="url(#mrizka-symbolu)" />
        <Schema obvod={instance} defBloku={defBloku} animace={false} vnoreny />
        <KresbaSymbolu kresba={kresba} vzorce={blok.vzorce} vybrane={vybrany ? [vybrany] : []} interaktivni={nastroj === 'vyber'} />
        {kresli && nastroj === 'cara' && <path d={`M${kresli.a.x * G} ${kresli.a.y * G}L${kresli.b.x * G} ${kresli.b.y * G}`} style={{ stroke: 'var(--accent)' }} strokeDasharray="4 3" />}
        {kresli && nastroj === 'obdelnik' && <rect x={Math.min(kresli.a.x, kresli.b.x) * G} y={Math.min(kresli.a.y, kresli.b.y) * G} width={Math.abs(kresli.b.x - kresli.a.x) * G} height={Math.abs(kresli.b.y - kresli.a.y) * G} fill="none" style={{ stroke: 'var(--accent)' }} strokeDasharray="4 3" />}
        {kresli && nastroj === 'kruh' && <circle cx={kresli.a.x * G} cy={kresli.a.y * G} r={Math.hypot(kresli.b.x - kresli.a.x, kresli.b.y - kresli.a.y) * G} fill="none" style={{ stroke: 'var(--accent)' }} strokeDasharray="4 3" />}
      </svg>
    </div>
  );
}
