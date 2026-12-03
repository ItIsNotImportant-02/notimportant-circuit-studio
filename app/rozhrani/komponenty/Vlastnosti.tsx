/**
 * Panel vlastností vybraného prvku (součástka, blok, vodič, návěští) nebo celého obvodu (analýzy).
 */
import { Fragment, useEffect, useState } from 'react';
import { useStav, useNazvyUzlu } from '../stav';
import { api } from '../api';
import { definice, NAZVY_KATEGORII } from '../../jadro/soucastky';
import { formatujHodnotu, zkusParsovat, formatujSpice } from '../../jadro/jednotky';
import { NAZVY_ANALYZ, NAZVY_UROVNI, VYCHOZI_ZOBRAZENI_SOUCASTKY, type Analyza, type Uroven, type Otoceni } from '../../jadro/model';
import type { Dil } from '../../jadro/katalog';
import type { Elektrika } from './Platno';
import { Dialog } from './Dialog';
import { TlacitkoSbalit } from './Rozlozeni';
import { Vzorec } from './Vzorec';
import { vlastnostiKParametrizaci, parametrizujHodnotu } from '../../jadro/bloky';
import { variantyBloku, vyberVariantu, vychoziNapajeni } from '../../jadro/varianty';

const fh = (x: number | undefined, j: string, c = 4) => (x === undefined || !Number.isFinite(x) ? '—' : formatujHodnotu(x, j, { cislic: c }));

/** Pole hodnoty: změna se zapíše po Enter nebo opuštění pole. */
export function PoleHodnoty({ hodnota, onZmena, sirka = 96, popis, volby, test, text }: { hodnota: string; onZmena: (h: string) => void; sirka?: number; popis: string; volby?: string[]; test?: string; text?: boolean }) {
  const [h, setH] = useState(hodnota);
  useEffect(() => setH(hodnota), [hodnota]);
  if (volby)
    return (
      <select className="field" style={{ width: sirka }} value={hodnota} aria-label={popis} onChange={(e) => onZmena(e.target.value)} data-testid={test}>
        {volby.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    );
  const spatne = !text && h.trim() !== '' && !h.includes('{') && zkusParsovat(h) === undefined && !/^[A-Za-z_]\w*$/.test(h.trim());
  return (
    <input
      className={`field ${spatne ? 'chyba' : ''}`}
      style={{ width: sirka }}
      value={h}
      aria-label={popis}
      data-testid={test}
      onChange={(e) => setH(e.target.value)}
      onBlur={() => h !== hodnota && onZmena(h)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') setH(hodnota);
      }}
      title={spatne ? 'Hodnotu se nepodařilo přečíst. Příklady: 4k7, 100n, 10Meg, 2,2u' : undefined}
    />
  );
}

/** Posuvník pro živý režim: logaritmicky ±1 dekáda kolem výchozí hodnoty. */
function Posuvnik({ hodnota, onZmena, onStart }: { hodnota: string; onZmena: (h: string) => void; onStart: () => void }) {
  const x = zkusParsovat(hodnota);
  const [stred, setStred] = useState(x);
  useEffect(() => {
    if (x !== undefined && (stred === undefined || x > stred * 10 || x < stred / 10)) setStred(x);
  }, [x, stred]);
  if (x === undefined || stred === undefined || x <= 0) return <span style={{ flex: 1 }} />;
  const pozice = Math.round(50 + 50 * Math.log10(x / stred));
  return (
    <input
      type="range"
      min={0}
      max={100}
      value={Math.max(0, Math.min(100, pozice))}
      style={{ flex: 1, minWidth: 40, accentColor: 'var(--accent)' }}
      onPointerDown={onStart}
      onChange={(e) => {
        const v = stred * 10 ** ((Number(e.target.value) - 50) / 50);
        onZmena(formatujSpice(Number(v.toPrecision(3))));
      }}
      aria-label="Posuvník hodnoty"
    />
  );
}

/** Zaškrtávací políčko na jednom řádku. */
function Zaskrt({ popis, hodnota, onZmena, test, title }: { popis: string; hodnota: boolean; onZmena: (v: boolean) => void; test?: string; title?: string }) {
  return (
    <label className="radek" style={{ gap: 6, fontSize: 12.5, cursor: 'pointer' }} title={title}>
      <input type="checkbox" checked={hodnota} onChange={(e) => onZmena(e.target.checked)} data-testid={test} />
      {popis}
    </label>
  );
}

const TITULEK_ZAMKU = 'Zamčený popisek nebo anotace nejde omylem odtáhnout ani posunout výběrem (jako zámek v AutoCADu). Ke svému prvku dál patří.';

function SoucastkaPanel({ refId, el }: { refId: string; el?: Elektrika }) {
  const obvod = useStav((s) => s.obvod)!;
  const zmen = useStav((s) => s.zmen);
  const uroven = useStav((s) => s.uroven);
  const set = useStav((s) => s.set);
  const rozmitej = useStav((s) => s.rozmitej);
  const predvolby = useStav((s) => s.predvolby);
  const s = obvod.soucastky.find((x) => x.ref === refId);
  const [dily, setDily] = useState<Dil[]>([]);
  const [dialog, setDialog] = useState(false);
  const dokument = useStav((x) => x.dokument);
  const hlaska = useStav((x) => x.hlaska);
  const [vlParam, setVlParam] = useState<string>('');
  useEffect(() => {
    if (s) api.hledejDily({ typ: s.typ }).then(setDily, () => setDily([]));
  }, [s?.typ]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  let d;
  try {
    d = definice(s.typ);
  } catch {
    return <div className="err">Neznámý typ {s.typ}</div>;
  }
  const u = s.uroven ?? uroven;
  const nastav = (id: string, h: string, bezHistorie = false) => {
    let novyRef: string | undefined;
    zmen((o) => {
      const x = o.soucastky.find((y) => y.ref === refId)!;
      x.hodnoty[id] = h;
      // port má jen jedno jméno: označení se drží stejné jako jméno portu (pokud je volné)
      if (x.typ === 'port' && id === 'nazev') {
        const n = h.trim();
        if (n && n !== x.ref && !o.soucastky.some((y) => y.ref === n) && !o.bloky.some((y) => y.ref === n)) x.ref = novyRef = n;
      }
      return o;
    }, bezHistorie);
    if (novyRef) set({ vyber: [`s:${novyRef}`] });
  };
  const U = (i: number) => (s.piny[i] === '0' ? 0 : el?.napeti[s.piny[i]]);
  const napeti = s.piny.length >= 2 && U(0) !== undefined && U(1) !== undefined ? U(0)! - U(1)! : undefined;
  const proud = el?.proudy[s.ref];
  const parametry = d.parametry.filter((p) => !p.urovne || p.urovne.includes(u) || p.id === d.hlavni);
  return (
    <>
      <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)' }}>
        <div className="mono muted" style={{ fontSize: 11 }}>
          {s.ref} · {NAZVY_KATEGORII[d.kategorie]} · {NAZVY_UROVNI[u]}
        </div>
        <div style={{ fontSize: 16, fontWeight: 600, margin: '2px 0 8px' }}>{d.nazev}</div>
        <div className="radek" style={{ flexWrap: 'wrap', gap: 6 }}>
          <button className="btn mal" onClick={() => zmen((o) => (o.soucastky.find((y) => y.ref === refId)!.umisteni = { ...(s.umisteni ?? { x: 0, y: 0 }), rot: (((s.umisteni?.rot ?? 0) + 90) % 360) as Otoceni }, o))}>
            Otočit R
          </button>
          <button className="btn mal" onClick={() => zmen((o) => (o.soucastky.find((y) => y.ref === refId)!.umisteni = { ...(s.umisteni ?? { x: 0, y: 0 }), zrcadlo: !s.umisteni?.zrcadlo }, o))}>
            Zrcadlit
          </button>
          {d.hlavni && !d.parametry.find((p) => p.id === d.hlavni)?.text && (
            <button className="btn mal" onClick={() => setDialog(true)}>
              Rozmítat…
            </button>
          )}
          {(s.typ === 'voltmetr' || s.typ === 'ampermetr' || s.typ === 'zdroj_lab' || s.typ === 'sonda_osc') && (
            <button
              className="btn mal"
              data-testid="panel-do-schematu"
              title={s.typ === 'sonda_osc' ? 'Vloží do schématu malou obrazovku osciloskopu s průběhy všech sond (přechodový děj). Přesuneš ji tažením.' : s.typ === 'zdroj_lab' ? 'Vloží do schématu panel zdroje s displejem a ovladači napětí a proudu (rozsah nastavíš U max a I max). V režimu „živě“ se simulace hned přepočítá.' : 'Vloží do schématu velký displej přístroje, který ukazuje hodnotu po každé simulaci (živě průběžně). Přesuneš ho tažením.'}
              onClick={() => {
                const ma = obvod.kresba?.panely?.find((p) => p.ref === refId);
                zmen((o) => {
                  o.kresba = o.kresba ?? { vodice: [], navesti: [] };
                  if (ma) o.kresba.panely = (o.kresba.panely ?? []).filter((p) => p.ref !== refId);
                  else (o.kresba.panely = o.kresba.panely ?? []).push({ id: `p${Date.now().toString(36)}`, ref: refId, bod: { x: (s.umisteni?.x ?? 0) + 4, y: (s.umisteni?.y ?? 0) - 3 } });
                  return o;
                });
              }}
            >
              {obvod.kresba?.panely?.some((p) => p.ref === refId) ? 'Odebrat panel' : 'Panel do schématu'}
            </button>
          )}
          <button
            className="btn mal"
            onClick={() => {
              zmen((o) => ({ ...o, soucastky: o.soucastky.filter((y) => y.ref !== refId), kresba: o.kresba && { ...o.kresba, panely: o.kresba.panely?.filter((p) => p.ref !== refId) } }));
              set({ vyber: [] });
            }}
          >
            Smazat
          </button>
        </div>
        {(s.typ === 'voltmetr' || s.typ === 'ampermetr') && (
          <div className="dim" style={{ fontSize: 11.5, marginTop: 6 }}>
            {s.typ === 'voltmetr' ? 'Měří U = V(+) − V(−): + je vývod 1, − vývod 2 (vyznačené u značky). Záporný údaj = vývody jsou obráceně.' : 'Měří proud tekoucí od + (vývod 1) ve směru šipky k vývodu 2. Záporný údaj = proud teče opačně.'}
          </div>
        )}
      </div>
      <div className="scroll" style={{ flex: 1, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="sloupec">
          <div className="lbl">Parametry</div>
          {s.typ !== 'port' && s.typ !== 'zem' && (<div className="radek">
            <label className="mono" style={{ width: 70, fontSize: 12 }}>
              Označení
            </label>
            <PoleHodnoty
              hodnota={s.ref}
              popis="Označení" text
              onZmena={(h) => {
                const n = h.trim();
                if (!n || obvod.soucastky.some((y) => y.ref === n) || obvod.bloky.some((y) => y.ref === n)) return;
                zmen((o) => (o.soucastky.find((y) => y.ref === refId)!.ref = n, o));
                set({ vyber: [`s:${n}`] });
              }}
            />
          </div>)}
          {parametry.map((p) => (
            <div key={p.id} className="radek" title={p.popis}>
              <label className="mono" style={{ width: 70, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.nazev}
              </label>
              {p.id === d.hlavni && !p.text && <Posuvnik hodnota={s.hodnoty[p.id] ?? p.vychozi} onStart={() => zmen((o) => o)} onZmena={(h) => nastav(p.id, h, true)} />}
              {p.id !== d.hlavni && <span style={{ flex: 1 }} />}
              <PoleHodnoty hodnota={s.hodnoty[p.id] ?? p.vychozi} popis={p.nazev} volby={p.volby} text={p.text} onZmena={(h) => nastav(p.id, h)} test={`param-${p.id}`} />
              <span className="mono dim" style={{ width: 18, fontSize: 11 }}>
                {p.jednotka}
              </span>
            </div>
          ))}
        </div>
        {d.urovne.length > 1 && (
          <div className="sloupec">
            <div className="lbl">Úroveň modelu</div>
            <div className="seg" style={{ alignSelf: 'flex-start' }}>
              <button className={!s.uroven ? 'on' : ''} onClick={() => zmen((o) => (delete o.soucastky.find((y) => y.ref === refId)!.uroven, o))}>
                Dle obvodu
              </button>
              {d.urovne.map((x) => (
                <button key={x} className={s.uroven === x ? 'on' : ''} onClick={() => zmen((o) => ((o.soucastky.find((y) => y.ref === refId)!.uroven = x as Uroven), o))}>
                  {NAZVY_UROVNI[x]}
                </button>
              ))}
            </div>
          </div>
        )}
        {dily.length > 0 && (
          <div className="sloupec">
            <div className="lbl">Díl z katalogu</div>
            <select className="field" value={s.dil ?? ''} onChange={(e) => zmen((o) => ((o.soucastky.find((y) => y.ref === refId)!.dil = e.target.value || undefined), o))} aria-label="Díl">
              <option value="">— generický (bez dílu) —</option>
              {dily.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nazev}
                  {x.pouzdro ? ` · ${x.pouzdro}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        {dokument.druh === 'blok' && vlastnostiKParametrizaci(s).length > 0 && (
          <div className="sloupec" data-testid="parametrizovat">
            <div className="lbl">Parametr bloku</div>
            <div className="row" style={{ gap: 6 }}>
              <select className="field" style={{ flex: 1, minWidth: 0 }} value={vlParam} onChange={(e) => setVlParam(e.target.value)} aria-label="Vlastnost k parametrizaci">
                {vlastnostiKParametrizaci(s).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nazev} = {m.hodnota}
                  </option>
                ))}
              </select>
              <button
                className="btn mal"
                data-testid="parametrizovat-hodnotu"
                title="Hodnota se stane parametrem bloku (id podle označení, výchozí = současná hodnota). Jde vrátit Ctrl+Z."
                onClick={() => {
                  if (dokument.druh !== 'blok') return;
                  const parametry = structuredClone(dokument.balik.blok.parametry);
                  const vl = vlastnostiKParametrizaci(s).find((m) => m.id === vlParam)?.id;
                  try {
                    parametrizujHodnotu(structuredClone(obvod.soucastky), structuredClone(parametry), refId, vl);
                  } catch (e) {
                    hlaska((e as Error).message, 'chyba');
                    return;
                  }
                  let nove = '';
                  zmen((o) => ((nove = parametrizujHodnotu(o.soucastky, parametry, refId, vl)), o), false, (b) => (b.blok.parametry = parametry));
                  hlaska(`Hodnota ${refId} je teď parametr bloku {${nove}}. Popis a jednotku upravíš v editoru bloku (Parametry).`, 'ok');
                }}
              >
                Parametrizovat
              </button>
            </div>
          </div>
        )}
        {s.typ !== 'zem' && s.typ !== 'port' && (
          <div className="sloupec" data-testid="zobrazeni-soucastky">
            <div className="lbl">Ve schématu ukazovat</div>
            {(
              [
                ['nazev', 'Označení'],
                ['hodnota', 'Hodnota'],
                ['proud', 'Proud'],
                ['napeti', 'Napětí'],
              ] as const
            ).map(([k, popis]) => (
              <Zaskrt
                key={k}
                popis={popis}
                test={`zobrazit-${k}`}
                hodnota={s.zobrazeni?.[k] ?? { ...VYCHOZI_ZOBRAZENI_SOUCASTKY, ...(predvolby?.zobrazeniSoucastek ?? {}) }[k]}
                onZmena={(v) => zmen((o) => {
                  const x = o.soucastky.find((y) => y.ref === refId)!;
                  x.zobrazeni = { ...(x.zobrazeni ?? {}), [k]: v };
                  return o;
                })}
              />
            ))}
            <Zaskrt
              popis={s.typ === 'voltmetr' || s.typ === 'ampermetr' ? 'Zamknout popisek a údaj' : 'Zamknout popisek'}
              test="zamknout-popisky"
              title={TITULEK_ZAMKU}
              hodnota={!!s.zamcenePopisky}
              onZmena={(v) => zmen((o) => {
                const x = o.soucastky.find((y) => y.ref === refId)!;
                if (v) x.zamcenePopisky = true;
                else delete x.zamcenePopisky;
                return o;
              })}
            />
            <div className="dim" style={{ fontSize: 11 }}>Popisek{s.typ === 'voltmetr' || s.typ === 'ampermetr' ? ' i údaj přístroje' : ''} odtáhneš myší. Výchozí nastavení pro všechny součástky je v Předvolbách.</div>
            {(s.posunPopisku || s.posunUdaje) && (
              <button className="btn mal" style={{ alignSelf: 'flex-start' }} onClick={() => zmen((o) => {
                const x = o.soucastky.find((y) => y.ref === refId)!;
                delete x.posunPopisku;
                delete x.posunUdaje;
                return o;
              })}>
                Vrátit popisky na místo
              </button>
            )}
          </div>
        )}
        <div className="sloupec">
          <div className="lbl">Naměřeno ({el ? 'simulace' : 'nespuštěno'})</div>
          <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', border: '1px solid var(--line2)', fontSize: 11.5 }}>
            <div style={{ padding: '4px 6px', borderRight: '1px solid var(--line)' }}>
              <div className="muted" style={{ fontSize: 10 }}>U</div>
              {fh(napeti, 'V')}
            </div>
            <div style={{ padding: '4px 6px', borderRight: '1px solid var(--line)' }}>
              <div className="muted" style={{ fontSize: 10 }}>I</div>
              {fh(proud, 'A')}
            </div>
            <div style={{ padding: '4px 6px' }}>
              <div className="muted" style={{ fontSize: 10 }}>P</div>
              {fh(napeti !== undefined && proud !== undefined ? napeti * proud : undefined, 'W', 3)}
            </div>
          </div>
          <div className="mono dim" style={{ fontSize: 11 }}>
            Piny: {d.piny.map((p, i) => `${p.nazev}=${s.piny[i] || '—'}`).join(', ')}
          </div>
        </div>
      </div>
      {dialog && (
        <Dialog
          titulek={`Rozmítání ${s.ref}`}
          pole={[
            { id: 'parametr', popis: 'Parametr', vychozi: d.hlavni!, volby: d.parametry.filter((p) => !p.text).map((p) => ({ hodnota: p.id, popis: p.nazev })) },
            { id: 'hodnoty', popis: 'Hodnoty (oddělené mezerou nebo středníkem)', vychozi: `${s.hodnoty[d.hlavni!] ?? ''}`, napoveda: 'Např. 1k 2k2 4k7 10k. Grafy se překryjí.' },
          ]}
          ok="Rozmítat"
          onZrusit={() => setDialog(false)}
          onOk={(h) => {
            setDialog(false);
            const hodnoty = h.hodnoty.split(/[\s;]+/).filter(Boolean);
            if (hodnoty.length) rozmitej({ ref: s.ref, parametr: h.parametr, hodnoty });
          }}
        />
      )}
    </>
  );
}

function BlokPanel({ refId, el }: { refId: string; el?: Elektrika }) {
  const obvod = useStav((s) => s.obvod)!;
  const zmen = useStav((s) => s.zmen);
  const set = useStav((s) => s.set);
  const navigace = useStav((s) => s.navigace);
  const rozbalene = useStav((s) => s.rozbalene);
  const defBloku = useStav((s) => s.defBloku);
  const prehled = useStav((s) => s.prehled);
  const uroven = useStav((s) => s.uroven);
  const b = obvod.bloky.find((x) => x.ref === refId);
  const def = b ? defBloku(b) : undefined;
  const [porovnani, setPorovnani] = useState<Awaited<ReturnType<typeof api.porovnaniVzorcu>>>();
  const parametryKlic = JSON.stringify(b?.parametry);
  useEffect(() => {
    if (!b || !def) return;
    let platne = true;
    const t = setTimeout(() => api.porovnaniVzorcu(b.blok.id, b.blok.verze, b.parametry).then((p) => platne && setPorovnani(p), () => undefined), 250);
    return () => {
      platne = false;
      clearTimeout(t);
    };
  }, [b?.blok.id, b?.blok.verze, parametryKlic]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!b) return null;
  const polozka = prehled?.bloky.find((x) => x.id === b.blok.id);
  const nastav = (id: string, h: string, bezHistorie = false) =>
    zmen((o) => {
      const x = o.bloky.find((y) => y.ref === refId)!;
      if (h === '' || h === def?.parametry.find((p) => p.id === id)?.vychozi) delete x.parametry[id];
      else x.parametry[id] = h;
      return o;
    }, bezHistorie);
  const napetiPortu = (i: number) => (b.piny[i] === '0' ? 0 : el?.napeti[b.piny[i]]);
  // přenos v obvodu: první výstup / první vstup (ss)
  const iVst = def?.porty.findIndex((p) => p.smer === 'vstup') ?? -1;
  const iVyst = def?.porty.findIndex((p) => p.smer === 'vystup') ?? -1;
  const prenosVObvodu = iVst >= 0 && iVyst >= 0 && napetiPortu(iVst) ? napetiPortu(iVyst)! / napetiPortu(iVst)! : undefined;
  return (
    <>
      <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)' }}>
        <div className="mono muted" style={{ fontSize: 11 }}>
          {b.ref} · blok · {def?.predmet ?? '—'} · {b.blok.verze === 'koncept' ? 'koncept' : `v${b.blok.verze}`}
        </div>
        <div style={{ fontSize: 16, fontWeight: 600, margin: '2px 0 8px' }}>{def?.nazev ?? b.blok.id}</div>
        <div className="radek" style={{ flexWrap: 'wrap', gap: 6 }}>
          <button className="btn mal" onClick={() => set({ rozbalene: rozbalene.includes(refId) ? rozbalene.filter((x) => x !== refId) : [...rozbalene, refId] })}>
            {rozbalene.includes(refId) ? 'Sbalit' : 'Rozbalit'}
          </button>
          <button className="btn mal" onClick={() => navigace({ typ: 'karta', id: b.blok.id, verze: b.blok.verze })}>
            Karta bloku
          </button>
          <button className="btn mal" onClick={() => navigace({ typ: 'editorBloku', id: b.blok.id })}>
            Upravit blok
          </button>
          <button
            className="btn mal"
            onClick={() => {
              zmen((o) => ({ ...o, bloky: o.bloky.filter((y) => y.ref !== refId) }));
              set({ vyber: [] });
            }}
          >
            Smazat
          </button>
        </div>
      </div>
      <div className="scroll" style={{ flex: 1, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {def && (def.varianty?.length ?? 0) > 0 && (
          <div className="sloupec" data-testid="varianta-bloku">
            <div className="lbl">Varianta</div>
            <select
              className="field"
              value={b.varianta ?? 'auto'}
              aria-label="Varianta bloku"
              data-testid="vyber-varianty"
              onChange={(e) => zmen((o) => {
                const x = o.bloky.find((y) => y.ref === refId)!;
                if (e.target.value === 'auto') delete x.varianta;
                else x.varianta = e.target.value;
                return o;
              })}
            >
              <option value="auto">auto – podle přepínače Modely (teď {variantyBloku(def).find((v) => v.id === vyberVariantu(def, undefined, uroven))?.nazev})</option>
              {variantyBloku(def).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.nazev} ({v.druh === 'idealni' ? 'ideální' : v.druh === 'realna' ? 'reálná' : 'díly'})
                </option>
              ))}
            </select>
            <div className="dim" style={{ fontSize: 11 }}>Všechny varianty mají stejné vývody, takže dráty zůstanou. Přepínač Modely v pásu nástrojů přepne všechny bloky na „auto“ najednou.</div>
          </div>
        )}
        <div className="sloupec">
          <div className="lbl">Verze</div>
          <select
            className="field"
            value={String(b.blok.verze)}
            aria-label="Verze bloku"
            onChange={(e) => zmen((o) => ((o.bloky.find((y) => y.ref === refId)!.blok.verze = e.target.value === 'koncept' ? 'koncept' : Number(e.target.value)), o))}
          >
            {(polozka?.verze ?? []).map((v) => (
              <option key={v} value={v}>
                v{v}
              </option>
            ))}
            {polozka?.maKoncept && <option value="koncept">koncept (rozpracovaný)</option>}
          </select>
        </div>
        {def && (
          <div className="sloupec">
            <div className="lbl">Parametry</div>
            {def.parametry
              .filter((p) => !p.vyraz)
              .map((p) => (
                <div key={p.id} className="radek" title={p.popis}>
                  <label className="mono" style={{ width: 34, fontSize: 12 }}>
                    {p.id}
                  </label>
                  <Posuvnik hodnota={b.parametry[p.id] ?? p.vychozi} onStart={() => zmen((o) => o)} onZmena={(h) => nastav(p.id, h, true)} />
                  <PoleHodnoty hodnota={b.parametry[p.id] ?? p.vychozi} popis={p.id} sirka={76} onZmena={(h) => nastav(p.id, h)} test={`blokparam-${p.id}`} />
                  <span className="mono dim" style={{ width: 14, fontSize: 11 }}>
                    {p.jednotka}
                  </span>
                </div>
              ))}
          </div>
        )}
        {porovnani && porovnani.length > 0 && (
          <div className="sloupec">
            <div className="lbl">Vzorec vs. ngspice vs. obvod</div>
            <table style={{ fontSize: 12, width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ paddingLeft: 0 }}>Veličina</th>
                  <th className="num">Vzorec</th>
                  <th className="num">ngspice</th>
                  <th className="num">Obvod</th>
                </tr>
              </thead>
              <tbody>
                {porovnani.map((p, i) => {
                  const vObvodu = i === porovnani.findIndex((x) => /prenos|zesileni/i.test(x.id)) ? prenosVObvodu : undefined;
                  const odchylka = vObvodu !== undefined && typeof p.vzorec === 'number' ? Math.abs(vObvodu - p.vzorec) / Math.abs(p.vzorec || 1) : 0;
                  return (
                    <tr key={p.id}>
                      <td style={{ paddingLeft: 0 }}>
                        <Vzorec latex={p.latex.split('=')[0]} />
                      </td>
                      <td className="num">{typeof p.vzorec === 'number' ? fh(p.vzorec, p.jednotka ?? '') : p.vzorec}</td>
                      <td className="num">{p.chyba ? <span className="err" title={p.chyba}>chyba</span> : fh(p.ngspice, p.jednotka ?? '')}</td>
                      <td className="num" style={odchylka > 0.01 ? { color: 'var(--warn)', fontWeight: 600 } : undefined} title={odchylka > 0.01 ? `Blok je v obvodu zatížen: odchylka ${(odchylka * 100).toFixed(0)} %` : undefined}>
                        {vObvodu !== undefined ? fh(vObvodu, '') : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {prenosVObvodu !== undefined && porovnani.some((p, i) => i === porovnani.findIndex((x) => /prenos|zesileni/i.test(x.id)) && typeof p.vzorec === 'number' && Math.abs(prenosVObvodu - p.vzorec) / Math.abs(p.vzorec || 1) > 0.01) && (
              <div className="box-warn" data-testid="zatizeni">
                <span className="mono warn">!</span>
                <div>
                  <b>{b.ref} je v obvodu zatížen.</b> Přenos v obvodu se liší od vzorce naprázdno. Zátěž by měla mít aspoň 10× větší odpor než výstupní odpor bloku.
                </div>
              </div>
            )}
          </div>
        )}
        {def && (
          <div className="sloupec">
            <div className="lbl">Porty</div>
            <div className="mono" style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, def.porty.length)},minmax(0,1fr))`, border: '1px solid var(--line2)', fontSize: 11.5 }}>
              {def.porty.map((p, i) => (
                <div key={p.id} style={{ padding: '4px 6px', borderRight: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
                  <div className="muted" style={{ fontSize: 10 }}>
                    {p.id} · {b.piny[i] || '—'}
                  </div>
                  {fh(napetiPortu(i), 'V')}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

const VYCHOZI_ANALYZY: Record<string, Analyza> = {
  op: { typ: 'op' },
  dc: { typ: 'dc', zdroj: 'V1', od: '0', do: '10', krok: '0.1' },
  ac: { typ: 'ac', rozmitani: 'dec', bodu: 50, od: '10', do: '10Meg' },
  tran: { typ: 'tran', krok: '1u', konec: '1m' },
  tf: { typ: 'tf', vystup: 'OUT', zdroj: 'V1' },
  noise: { typ: 'noise', vystup: 'OUT', zdroj: 'V1', rozmitani: 'dec', bodu: 20, od: '10', do: '1Meg' },
  four: { typ: 'four', frekvence: '1k', vystupy: ['OUT'], konec: '5m', krok: '1u' },
};

const POPISY_POLI: Record<string, string> = { zdroj: 'Zdroj', od: 'Od', do: 'Do', krok: 'Krok', rozmitani: 'Rozmítání', bodu: 'Bodů', konec: 'Konec', maxKrok: 'Max. krok', start: 'Začátek', vystup: 'Výstup (uzel)', frekvence: 'Kmitočet', vystupy: 'Výstupy', parametr: 'Parametr' };

function ObvodPanel() {
  const obvod = useStav((s) => s.obvod)!;
  const zmen = useStav((s) => s.zmen);
  const analyza = useStav((s) => s.analyza);
  const set = useStav((s) => s.set);
  const dokument = useStav((s) => s.dokument);
  const defBloku = useStav((s) => s.defBloku);
  const napajeciSite = [...new Set(obvod.bloky.flatMap((b) => (defBloku(b)?.porty ?? []).map((p, i) => (p.smer === 'napajeni' ? (b.piny[i] || p.id).replace(/[^A-Za-z0-9_]/g, '_') : '')).filter((x) => x && x !== '0')))];
  return (
    <div className="scroll" style={{ flex: 1, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="sloupec">
        <div className="mono muted" style={{ fontSize: 11 }}>
          {dokument.druh === 'blok' ? 'vnitřek bloku (koncept)' : `obvod · ${obvod.id}`}
        </div>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{obvod.nazev}</div>
        {obvod.popis && <div className="muted" style={{ fontSize: 12 }}>{obvod.popis}</div>}
      </div>
      {dokument.druh === 'obvod' && (
        <>
          <div className="mrizka2">
            <span className="lbl">Název</span>
            <PoleHodnoty hodnota={obvod.nazev} popis="Název" sirka={180} text onZmena={(h) => zmen((o) => ((o.nazev = h), o))} />
            <span className="lbl">Předmět</span>
            <PoleHodnoty hodnota={obvod.predmet ?? ''} popis="Předmět" sirka={80} text onZmena={(h) => zmen((o) => ((o.predmet = h || undefined), o))} />
            <span className="lbl">Teplota</span>
            <PoleHodnoty hodnota={String(obvod.simulace.teplota ?? 27)} popis="Teplota" sirka={60} onZmena={(h) => zmen((o) => ((o.simulace.teplota = Number(h.replace(',', '.')) || 27), o))} />
          </div>
          {napajeciSite.length > 0 && (
            <div className="sloupec" data-testid="napajeni-obvodu">
              <div className="lbl">Napájení bloků</div>
              <div className="mrizka2">
                {napajeciSite.map((sit) => (
                  <Fragment key={sit}>
                    <span className="mono">{sit}</span>
                    <PoleHodnoty
                      hodnota={obvod.simulace.napajeni?.[sit] ?? vychoziNapajeni(sit)}
                      popis={`Napětí ${sit}`}
                      sirka={70}
                      test={`napajeni-${sit}`}
                      onZmena={(h) => zmen((o) => ((o.simulace.napajeni = { ...(o.simulace.napajeni ?? {}), [sit]: h.trim() || vychoziNapajeni(sit) }), o))}
                    />
                  </Fragment>
                ))}
              </div>
              <div className="dim" style={{ fontSize: 11 }}>Nezapojené napájecí vývody bloků (VCC, VEE…) jsou spojené se sítí stejného jména. Když ji nic nebudí, simulace použije toto napětí proti zemi. Vlastní zdroj připojíš názvem uzlu se stejným jménem.</div>
            </div>
          )}
          <div className="sloupec">
            <div className="radek" style={{ justifyContent: 'space-between' }}>
              <span className="lbl">Analýzy</span>
              <select
                className="field"
                value=""
                aria-label="Přidat analýzu"
                onChange={(e) => {
                  const a = VYCHOZI_ANALYZY[e.target.value];
                  if (a) {
                    zmen((o) => ((o.analyzy = [...o.analyzy, structuredClone(a)]), o));
                    set({ analyza: obvod.analyzy.length });
                  }
                }}
              >
                <option value="">+ přidat…</option>
                {Object.keys(VYCHOZI_ANALYZY).map((k) => (
                  <option key={k} value={k}>
                    {NAZVY_ANALYZ[k as Analyza['typ']]}
                  </option>
                ))}
              </select>
            </div>
            {obvod.analyzy.map((a, i) => (
              <div key={i} className="karta" style={{ padding: 8, borderColor: i === analyza ? 'var(--accent)' : undefined }}>
                <div className="radek" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                  <button className="btn mal" style={{ border: 0, background: 'transparent', padding: 0, fontWeight: 600 }} onClick={() => set({ analyza: i })}>
                    {i === analyza ? '● ' : '○ '}
                    {NAZVY_ANALYZ[a.typ]}
                  </button>
                  <button className="btn mal" onClick={() => zmen((o) => ((o.analyzy = o.analyzy.filter((_, j) => j !== i)), o))} aria-label="Odebrat analýzu">
                    ×
                  </button>
                </div>
                <div className="mrizka2">
                  {Object.entries(a)
                    .filter(([k]) => k !== 'typ' && k !== 'uic')
                    .map(([k, v]) => (
                      <PoleAnalyzy key={k} k={k} v={v} onZmena={(h) => zmen((o) => ((o.analyzy[i] = { ...o.analyzy[i], [k]: h } as Analyza), o))} />
                    ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {dokument.druh === 'blok' && (
        <div className="box-warn">
          <span className="mono warn">i</span>
          <div>
            Upravuješ zapojení bloku <b>{dokument.balik.blok.nazev}</b>. Porty bloku jsou součástky „port“. Uložením (Ctrl S) se zapojení zapíše do konceptu; simulaci a testy spustíš v editoru bloku.
          </div>
        </div>
      )}
    </div>
  );
}

function PoleAnalyzy({ k, v, onZmena }: { k: string; v: unknown; onZmena: (h: unknown) => void }) {
  return (
    <>
      <span className="lbl">{POPISY_POLI[k] ?? k}</span>
      {k === 'rozmitani' ? (
        <PoleHodnoty hodnota={String(v)} popis={k} volby={['dec', 'oct', 'lin']} onZmena={onZmena} sirka={90} />
      ) : k === 'bodu' ? (
        <PoleHodnoty hodnota={String(v)} popis={k} onZmena={(h) => onZmena(Math.max(1, Math.round(Number(h)) || 10))} sirka={90} />
      ) : Array.isArray(v) ? (
        <PoleHodnoty hodnota={v.join(' ')} popis={k} onZmena={(h) => onZmena(h.split(/[\s,;]+/).filter(Boolean))} sirka={140} />
      ) : (
        <PoleHodnoty hodnota={String(v ?? '')} popis={k} onZmena={onZmena} sirka={90} />
      )}
    </>
  );
}

export function Vlastnosti({ el, sirka = 310, onSbal }: { el?: Elektrika; sirka?: number; onSbal?: () => void }) {
  const vyber = useStav((s) => s.vyber);
  const obvod = useStav((s) => s.obvod)!;
  const site = useStav((s) => s.site);
  const zmen = useStav((s) => s.zmen);
  const set = useStav((s) => s.set);
  const jeden = vyber.length === 1 ? vyber[0] : undefined;
  let obsah;
  if (jeden?.startsWith('s:')) obsah = <SoucastkaPanel refId={jeden.slice(2)} el={el} />;
  else if (jeden?.startsWith('b:')) obsah = <BlokPanel refId={jeden.slice(2)} el={el} />;
  else if (jeden?.startsWith('w:')) {
    const uzel = site?.vodice[jeden.slice(2)];
    const v = uzel === '0' ? 0 : uzel ? el?.napeti[uzel] : undefined;
    obsah = (
      <div style={{ padding: '10px 12px' }} className="sloupec">
        <div className="mono muted" style={{ fontSize: 11 }}>vodič</div>
        <div style={{ fontSize: 16, fontWeight: 600 }}>Uzel {uzel === '0' ? 'GND' : uzel}</div>
        <div className="mono">{fh(v, 'V', 5)}</div>
        <button
          className="btn mal"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            zmen((o) => ((o.kresba!.vodice = o.kresba!.vodice.filter((w) => `w:${w.id}` !== jeden)), o));
            set({ vyber: [] });
          }}
        >
          Smazat vodič
        </button>
      </div>
    );
  } else if (jeden?.startsWith('a:')) {
    obsah = <SipkaPanel id={jeden.slice(2)} />;
  } else if (jeden?.startsWith('p:')) {
    const p = obvod.kresba?.panely?.find((x) => `p:${x.id}` === jeden);
    obsah = p && (
      <div style={{ padding: '10px 12px' }} className="sloupec">
        <div className="mono muted" style={{ fontSize: 11 }}>panel přístroje {p.ref}</div>
        <div className="dim" style={{ fontSize: 11.5 }}>Ukazuje hodnotu z poslední simulace, v režimu „živě“ průběžně. Přesuneš ho tažením, Delete ho odebere (přístroj zůstane).</div>
        <Zaskrt popis="Zamknout panel" test="zamknout-panel" title={TITULEK_ZAMKU} hodnota={!!p.zamceno} onZmena={(v) => zmen((o) => {
          const x = o.kresba!.panely!.find((y) => y.id === p.id)!;
          if (v) x.zamceno = true;
          else delete x.zamceno;
          return o;
        })} />
        <button className="btn mal" onClick={() => useStav.getState().set({ vyber: [`s:${p.ref}`] })}>
          Vybrat přístroj {p.ref}
        </button>
      </div>
    );
  } else if (jeden?.startsWith('n:')) {
    const n = obvod.kresba?.navesti.find((x) => `n:${x.id}` === jeden);
    obsah = n && (
      <div style={{ padding: '10px 12px' }} className="sloupec">
        <div className="mono muted" style={{ fontSize: 11 }}>název uzlu</div>
        <PoleHodnoty hodnota={n.nazev} popis="Jméno uzlu" sirka={160} text onZmena={(h) => h.trim() && zmen((o) => ((o.kresba!.navesti.find((x) => x.id === n.id)!.nazev = h.trim()), o))} />
        <div className="dim" style={{ fontSize: 11.5 }}>Místa se stejným názvem jsou spojená. GND = zem. Popisek odtáhneš myší, bod připojení (tečka) zůstane.</div>
        <NavestiNastaveni id={n.id} />
      </div>
    );
  } else if (vyber.length > 1) {
    obsah = (
      <div style={{ padding: '10px 12px' }} className="sloupec">
        <div style={{ fontSize: 14, fontWeight: 600 }}>Vybráno {vyber.length} prvků</div>
        <div className="dim" style={{ fontSize: 12 }}>Tažením přesuneš, R otočí, Delete smaže. „Z výběru“ v pásu nástrojů z nich udělá blok.</div>
      </div>
    );
  } else obsah = <ObvodPanel />;
  return (
    <aside style={{ width: sirka, flexShrink: 0, background: 'var(--panel)', borderLeft: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', minHeight: 0 }} aria-label="Vlastnosti" data-testid="pravy-panel">
      <div className="hlava">
        <span className="lbl">Vlastnosti</span>
        {onSbal && <TlacitkoSbalit strana="vpravo" onSbal={onSbal} test="sbalit-pravy" />}
      </div>
      {obsah}
    </aside>
  );
}

function SipkaPanel({ id }: { id: string }) {
  const obvod = useStav((s) => s.obvod)!;
  const zmen = useStav((s) => s.zmen);
  const set = useStav((s) => s.set);
  const jeBlok = useStav((x) => x.dokument.druh === 'blok');
  const s = obvod.kresba?.sipky?.find((x) => x.id === id);
  if (!s) return null;
  const uprav = (f: (x: NonNullable<typeof s>) => void) => zmen((o) => (f(o.kresba!.sipky!.find((x) => x.id === id)!), o));
  return (
    <div style={{ padding: '10px 12px' }} className="sloupec">
      <div className="mono muted" style={{ fontSize: 11 }}>{s.druh === 'napeti' ? 'šipka napětí' : 'šipka proudu'}</div>
      <div className="dim" style={{ fontSize: 11.5 }}>
        {s.druh === 'napeti' ? 'Ukazuje U = V(začátek) − V(hrot). Informativní, nic neměří ani nezatěžuje.' : 'Ukazuje proud ve směru šipky na vodiči nebo součástce, na které leží.'} Šipku i její popisek odtáhneš myší, body na uzlech zůstanou (vidíš je u vybrané šipky).
      </div>
      {s.druh === 'napeti' && jeBlok && <Zaskrt popis="Zobrazit i na značce bloku (mezi vývody)" test="sipka-na-znacce" title="Když šipka vede mezi dvěma porty, ukáže se s živou hodnotou i na značce bloku v obvodu." hodnota={!!s.naZnacce} onZmena={(v) => uprav((x) => (v ? (x.naZnacce = true) : delete x.naZnacce))} />}
      <Zaskrt popis="Zamknout šipku" test="zamknout-sipku" title={TITULEK_ZAMKU} hodnota={!!s.zamceno} onZmena={(v) => uprav((x) => (v ? (x.zamceno = true) : delete x.zamceno))} />
      <div className="radek">
        <label className="mono" style={{ width: 70, fontSize: 12 }}>Označení</label>
        <PoleHodnoty hodnota={s.popis ?? ''} popis="Označení (prázdné = podle uzlů)" text sirka={120} onZmena={(h) => uprav((x) => (h.trim() ? (x.popis = h.trim()) : delete x.popis))} />
      </div>
      <div className="radek">
        <label className="mono" style={{ width: 70, fontSize: 12 }}>AC</label>
        <select className="field" value={s.zobrazeni ?? 'auto'} onChange={(e) => uprav((x) => (x.zobrazeni = e.target.value as typeof x.zobrazeni))} aria-label="Zobrazení AC">
          <option value="auto">jako ostatní</option>
          <option value="amp_faze">amplituda ∠ fáze</option>
          <option value="re_im">Re + j·Im</option>
          <option value="ef">efektivní hodnota</option>
        </select>
      </div>
      <div className="radek">
        <label className="mono" style={{ width: 70, fontSize: 12 }}>Režim</label>
        <select className="field" value={s.rezim ?? 'auto'} onChange={(e) => uprav((x) => (x.rezim = e.target.value as typeof x.rezim))} aria-label="Režim šipky">
          <option value="auto">jako ostatní</option>
          <option value="okamzita">okamžitá / DC</option>
          <option value="fazor">fázor z AC analýzy</option>
        </select>
      </div>
      <div className="radek">
        <button className="btn mal" onClick={() => uprav((x) => Object.assign(x, { a: x.b, b: x.a }))}>Obrátit směr</button>
        {(s.posun || s.posunPopisku) && (
          <button className="btn mal" onClick={() => uprav((x) => (delete x.posun, delete x.posunPopisku))}>
            Vrátit na místo
          </button>
        )}
        <button
          className="btn mal"
          onClick={() => {
            zmen((o) => ((o.kresba!.sipky = o.kresba!.sipky!.filter((x) => x.id !== id)), o));
            set({ vyber: [] });
          }}
        >
          Smazat
        </button>
      </div>
    </div>
  );
}

/** Nastavení popisku uzlu: co ukazuje, spojnice k bodu, zámek. */
function NavestiNastaveni({ id }: { id: string }) {
  const obvod = useStav((s) => s.obvod)!;
  const zmen = useStav((s) => s.zmen);
  const predvolby = useStav((s) => s.predvolby);
  const nazvy = useNazvyUzlu();
  const n = obvod.kresba?.navesti.find((x) => x.id === id);
  if (!n) return null;
  const uprav = (f: (x: NonNullable<typeof n>) => void) => zmen((o) => (f(o.kresba!.navesti.find((x) => x.id === id)!), o));
  const z = n.zobrazeni ?? { druh: 'proti_gnd' as const };
  const uzly = Object.keys(nazvy).filter((u) => u !== '0');
  return (
    <>
      <div className="radek">
        <label className="mono" style={{ width: 70, fontSize: 12 }}>Ukazovat</label>
        <select className="field" value={z.druh} data-testid="navesti-druh" aria-label="Co popisek ukazuje" onChange={(e) => uprav((x) => (x.zobrazeni = { ...z, druh: e.target.value as typeof z.druh }))}>
          <option value="jmeno">jen jméno</option>
          <option value="proti_gnd">jméno a napětí proti GND</option>
          <option value="proti_uzlu">jméno a napětí proti uzlu…</option>
        </select>
      </div>
      {z.druh === 'proti_uzlu' && (
        <div className="radek">
          <label className="mono" style={{ width: 70, fontSize: 12 }}>Proti uzlu</label>
          <select className="field" value={z.uzel ?? ''} data-testid="navesti-uzel" aria-label="Druhý uzel" onChange={(e) => uprav((x) => (x.zobrazeni = { ...z, uzel: e.target.value || undefined }))}>
            <option value="">— vyber —</option>
            <option value="0">GND</option>
            {uzly.map((u) => (
              <option key={u} value={u}>
                {nazvy[u]}
              </option>
            ))}
          </select>
        </div>
      )}
      {z.druh !== 'jmeno' && (
        <div className="radek">
          <label className="mono" style={{ width: 70, fontSize: 12 }}>AC</label>
          <select className="field" value={z.zobrazeniAC ?? 'auto'} aria-label="Zobrazení AC popisku" onChange={(e) => uprav((x) => (x.zobrazeni = { ...z, zobrazeniAC: e.target.value as 'auto' }))}>
            <option value="auto">jako ostatní</option>
            <option value="amp_faze">amplituda ∠ fáze</option>
            <option value="re_im">Re + j·Im</option>
            <option value="ef">efektivní hodnota</option>
          </select>
        </div>
      )}
      <div className="radek">
        <label className="mono" style={{ width: 70, fontSize: 12 }}>Spojnice</label>
        <select className="field" value={n.spojnice ?? ''} data-testid="navesti-spojnice" aria-label="Spojnice popisku" onChange={(e) => uprav((x) => (e.target.value ? (x.spojnice = e.target.value as 'vzdy') : delete x.spojnice))}>
          <option value="">podle předvoleb ({{ vzdy: 'vždy', vyber: 'při výběru', nikdy: 'nikdy' }[predvolby?.spojniceNavesti ?? 'vyber']})</option>
          <option value="vzdy">vždy</option>
          <option value="vyber">jen při výběru</option>
          <option value="nikdy">nikdy</option>
        </select>
      </div>
      <Zaskrt popis="Zamknout popisek" test="zamknout-navesti" title={TITULEK_ZAMKU} hodnota={!!n.zamceno} onZmena={(v) => uprav((x) => (v ? (x.zamceno = true) : delete x.zamceno))} />
      {n.posun && (
        <button className="btn mal" style={{ alignSelf: 'flex-start' }} onClick={() => uprav((x) => delete x.posun)}>
          Vrátit popisek k bodu
        </button>
      )}
    </>
  );
}
