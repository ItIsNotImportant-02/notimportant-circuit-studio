/**
 * Karta bloku ve stylu katalogového listu: zapojení, porty, verze, parametry, vzorce,
 * vzorec vs. ngspice, charakteristika, ověření, poznámky a provedení.
 */
import { useEffect, useMemo, useState } from 'react';
import { useStav } from '../stav';
import { api } from '../api';
import { Schema } from './Platno';
import { Vzorec } from './Vzorec';
import { Graf } from './Graf';
import { PoleHodnoty } from './Vlastnosti';
import { aktualizujPiny, polohyPinuSoucastky, symbolBloku } from '../../jadro/geometrie';
import { vypoctiVzorce } from '../../jadro/bloky';
import { formatujHodnotu } from '../../jadro/jednotky';
import { G } from '../symboly';
import type { BalikBloku, Blok, InstanceBloku, OdkazNaBlok, Uroven } from '../../jadro/model';

const fh = (x: number | string | undefined, j = '', c = 4) => (typeof x === 'string' ? x : x === undefined || !Number.isFinite(x) ? '—' : formatujHodnotu(x, j, { cislic: c }));

/** Velmi jednoduchý Markdown: nadpisy, tučné, odstavce, odrážky. */
export function Markdown({ text }: { text: string }) {
  const bloky = text.trim().split(/\n{2,}/);
  const inline = (t: string) => t.split(/(\*\*[^*]+\*\*)/).map((c, i) => (c.startsWith('**') ? <b key={i}>{c.slice(2, -2)}</b> : <span key={i}>{c}</span>));
  return (
    <div style={{ lineHeight: 1.55, fontSize: 13 }}>
      {bloky.map((b, i) => {
        if (/^#{1,3} /.test(b)) {
          const urov = b.match(/^#+/)![0].length;
          return (
            <div key={i} style={{ fontWeight: 600, fontSize: urov === 1 ? 15 : 13.5, margin: '6px 0 2px' }}>
              {inline(b.replace(/^#+ /, ''))}
            </div>
          );
        }
        if (/^[-*] /m.test(b))
          return (
            <ul key={i} style={{ margin: '4px 0', paddingLeft: 18 }}>
              {b.split('\n').map((r, j) => (
                <li key={j}>{inline(r.replace(/^[-*] /, ''))}</li>
              ))}
            </ul>
          );
        return (
          <p key={i} style={{ margin: '4px 0' }}>
            {b.split('\n').map((r, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {inline(r)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/** Náhled zapojení bloku (bez interakce). */
export function NahledZapojeni({ blok, vyska = 220 }: { blok: Pick<Blok, 'vnitrek' | 'symbol'>; vyska?: number }) {
  const defBloku = useStav((s) => s.defBloku);
  const a = useMemo(() => aktualizujPiny(blok.vnitrek, defBloku), [blok, defBloku]);
  const ram = blok.symbol?.ramecek ? blok.symbol : undefined;
  const body = [...a.soucastky.flatMap((s) => [...polohyPinuSoucastky(s), s.umisteni ?? { x: 0, y: 0 }]), ...(a.kresba?.vodice ?? []).flatMap((w) => w.body)];
  if (ram?.sirka && ram.vyska) body.push({ x: -ram.sirka / 2, y: -ram.vyska / 2 }, { x: ram.sirka / 2, y: ram.vyska / 2 });
  if (!body.length) return <div className="dim" style={{ padding: 12 }}>Zapojení je prázdné.</div>;
  const x1 = Math.min(...body.map((p) => p.x)) - 4;
  const x2 = Math.max(...body.map((p) => p.x)) + 5;
  const y1 = Math.min(...body.map((p) => p.y)) - 4;
  const y2 = Math.max(...body.map((p) => p.y)) + 4;
  return (
    <svg viewBox={`${x1 * G} ${y1 * G} ${(x2 - x1) * G} ${(y2 - y1) * G}`} width="100%" height={vyska} className="paper" style={{ display: 'block' }} role="img" aria-label="Vnitřní zapojení bloku" data-testid="nahled-vnitrku">
      {ram && <rect x={(-(ram.sirka ?? 0) / 2) * G} y={(-(ram.vyska ?? 0) / 2) * G} width={(ram.sirka ?? 0) * G} height={(ram.vyska ?? 0) * G} fill="none" style={{ stroke: 'var(--muted)' }} strokeWidth={1.2} strokeDasharray="8 5" />}
      <Schema obvod={a} site={a.site} defBloku={defBloku} animace={false} vnoreny ramecek={ram} navestiPortu="skryt" />
    </svg>
  );
}

/** Značka bloku, jak vypadá v obvodu (pohled Bloky). */
export function NahledSymbolu({ blok, vyska = 220, verze = 'koncept' }: { blok: Blok; vyska?: number; verze?: OdkazNaBlok['verze'] }) {
  const defGlobal = useStav((s) => s.defBloku);
  const defBloku = useMemo(() => (b: Pick<InstanceBloku, 'blok'>) => (b.blok.id === blok.id ? blok : defGlobal(b)), [blok, defGlobal]);
  const sym = symbolBloku(blok);
  const obvod = useMemo(() => ({ soucastky: [], bloky: [{ ref: 'B1', blok: { id: blok.id, verze }, parametry: {}, piny: [], umisteni: { x: 0, y: 0 } }], kresba: { vodice: [], navesti: [] } }), [blok.id, verze]);
  const okraj = 3;
  const x1 = -sym.sirka / 2 - okraj;
  const y1 = -sym.vyska / 2 - okraj;
  return (
    <svg viewBox={`${x1 * G} ${y1 * G} ${(sym.sirka + 2 * okraj) * G} ${(sym.vyska + 2 * okraj) * G}`} width="100%" height={vyska} className="paper" style={{ display: 'block' }} role="img" aria-label="Značka bloku v obvodu" data-testid="nahled-symbolu">
      <Schema obvod={obvod} defBloku={defBloku} animace={false} vnoreny />
    </svg>
  );
}

/** Oba pohledy vedle sebe (chyba 49): vlevo značka v obvodu (Bloky), vpravo vnitřek (Součástky). */
export function NahledBloku({ blok, vyska = 200, verze = 'koncept' }: { blok: Blok; vyska?: number; verze?: OdkazNaBlok['verze'] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }} data-testid="nahled-bloku">
      <div>
        <div className="lbl" style={{ marginBottom: 4 }}>V obvodu (pohled Bloky)</div>
        <NahledSymbolu blok={blok} vyska={vyska} verze={verze} />
      </div>
      <div>
        <div className="lbl" style={{ marginBottom: 4 }}>Uvnitř (pohled Součástky)</div>
        <NahledZapojeni blok={blok} vyska={vyska} />
      </div>
    </div>
  );
}

export function KartaBloku({ id, verze }: { id: string; verze: OdkazNaBlok['verze'] }) {
  const st = useStav();
  const [balik, setBalik] = useState<BalikBloku>();
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof api.detailBloku>>>();
  const [chyba, setChyba] = useState<string>();
  const [parametry, setParametry] = useState<Record<string, string>>({});
  const [uroven, setUroven] = useState<Uroven>('idealni');
  const [porovnani, setPorovnani] = useState<Awaited<ReturnType<typeof api.porovnaniVzorcu>>>();
  const [ch, setCh] = useState(0);
  const [graf, setGraf] = useState<Awaited<ReturnType<typeof api.charakteristika>>>();
  const [grafChyba, setGrafChyba] = useState<string>();
  const [overuji, setOveruji] = useState(false);
  /** správa bloku (chyba 59): přejmenovat / duplikovat inline */
  const [sprava, setSprava] = useState<{ druh: 'prejmenuj' | 'duplikuj'; text: string }>();

  useEffect(() => {
    setBalik(undefined);
    Promise.all([api.nactiBalik(id, verze), api.detailBloku(id)]).then(
      ([b, d]) => {
        setBalik(b);
        setDetail(d);
        setParametry(Object.fromEntries(b.blok.parametry.filter((p) => !p.vyraz).map((p) => [p.id, p.vychozi])));
      },
      (e: Error) => setChyba(e.message),
    );
  }, [id, verze]);

  const klic = JSON.stringify(parametry);
  useEffect(() => {
    if (!balik) return;
    let platne = true;
    const t = setTimeout(() => {
      api.porovnaniVzorcu(id, verze, parametry).then((p) => platne && setPorovnani(p), () => undefined);
      const c = balik.blok.charakteristiky[ch];
      if (c) {
        setGrafChyba(undefined);
        api.charakteristika(id, verze, parametry, c, uroven).then(
          (g) => platne && setGraf(g),
          (e: Error) => platne && (setGraf(undefined), setGrafChyba(e.message)),
        );
      } else setGraf(undefined);
    }, 200);
    return () => {
      platne = false;
      clearTimeout(t);
    };
  }, [balik, klic, ch, uroven]); // eslint-disable-line react-hooks/exhaustive-deps

  const hodnotyVzorcu = useMemo(() => {
    if (!balik) return {};
    try {
      return vypoctiVzorce(balik.blok, parametry);
    } catch {
      return {};
    }
  }, [balik, parametry]);

  if (chyba) return <div className="box-err" style={{ margin: 20 }}>{chyba}</div>;
  if (!balik) return <div style={{ padding: 20 }} className="muted">Načítám blok…</div>;
  const b = balik.blok;
  const overeni = verze === 'koncept' ? detail?.overeniKoncept : detail?.overeniVerzi[verze as number];
  const okTestu = overeni?.vysledky.filter((v) => v.ok).length ?? 0;
  const vsechVerzi = detail?.verze ?? [];
  const graff = graf ? { x: graf.x, rady: [{ nazev: graf.osaY, y: graf.y }, ...(graf.faze ? [{ nazev: 'fáze [°]', y: graf.faze, osa: 'y2' as const, jednotka: '°' }] : [])] } : undefined;

  const overit = async () => {
    setOveruji(true);
    try {
      await api.testujBlok(id, verze);
      setDetail(await api.detailBloku(id));
      await st.obnovPrehled();
    } catch (e) {
      st.hlaska((e as Error).message, 'chyba');
    } finally {
      setOveruji(false);
    }
  };

  return (
    <div className="scroll" style={{ flex: 1 }}>
      <div style={{ maxWidth: 1280, margin: '0 auto', padding: '18px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="karta" style={{ display: 'flex', alignItems: 'stretch' }}>
          <div style={{ padding: '12px 16px', flex: 1, borderRight: '1px solid var(--line2)' }}>
            <div className="lbl">
              Blok · {b.predmet ?? '—'}
              {b.kapitola ? ` · ${b.kapitola}` : ''}
            </div>
            <div style={{ fontSize: 22, fontWeight: 600 }} data-testid="karta-nazev">
              {b.nazev}
            </div>
            <div className="muted">{b.popis}</div>
          </div>
          <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'auto auto auto', fontSize: 12 }}>
            <div style={{ padding: '10px 14px', borderRight: '1px solid var(--line)' }}>
              <div className="lbl">ID</div>
              {b.id}
            </div>
            <div style={{ padding: '10px 14px', borderRight: '1px solid var(--line)' }}>
              <div className="lbl">Verze</div>
              <select className="field" value={String(verze)} onChange={(e) => st.navigace({ typ: 'karta', id, verze: e.target.value === 'koncept' ? 'koncept' : Number(e.target.value) })} aria-label="Verze">
                {vsechVerzi.map((v) => (
                  <option key={v} value={v}>
                    v{v}
                  </option>
                ))}
                <option value="koncept">koncept</option>
              </select>
            </div>
            <div style={{ padding: '10px 14px' }}>
              <div className="lbl">Ověřeno</div>
              <span className={overeni ? (okTestu === overeni.vysledky.length ? 'ok' : 'err') : 'dim'} style={{ fontSize: 15, fontWeight: 600 }}>
                {overeni ? `${okTestu} / ${overeni.vysledky.length}` : '—'}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, justifyContent: 'center', borderLeft: '1px solid var(--line2)' }}>
            <button className="btn" onClick={() => st.navigace({ typ: 'editorBloku', id })}>
              Upravit blok
            </button>
            <button
              className="btn pri"
              disabled={!st.obvod || st.dokument.druh !== 'obvod'}
              title={st.obvod ? `Vložit do obvodu ${st.obvod.nazev}` : 'Nejdřív otevři obvod'}
              onClick={() => {
                st.set({ nastroj: { typ: 'blok', odkaz: { id, verze } } });
                st.navigace({ typ: 'editor' });
              }}
            >
              Vložit do obvodu
            </button>
            <div className="radek" style={{ gap: 4 }}>
              <button className="btn mal" data-testid="prejmenuj-blok" onClick={() => setSprava({ druh: 'prejmenuj', text: b.nazev })}>
                Přejmenovat
              </button>
              <button className="btn mal" data-testid="duplikuj-blok" onClick={() => setSprava({ druh: 'duplikuj', text: `${id}-kopie` })}>
                Duplikovat
              </button>
              <button
                className="btn mal"
                data-testid="smaz-blok"
                onClick={async () => {
                  if (!window.confirm(`Smazat blok „${b.nazev}“? Přesune se do koše prostoru (složka kos).`)) return;
                  try {
                    const r = await api.smazBlok(id);
                    st.hlaska(`Blok ${id} přesunut do ${r.kos}.`, 'ok');
                    await st.obnovPrehled();
                    st.navigace({ typ: 'domov' });
                  } catch (e) {
                    st.hlaska((e as Error).message, 'chyba');
                  }
                }}
              >
                Smazat
              </button>
            </div>
            {sprava && (
              <form
                className="radek"
                style={{ gap: 4 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    if (sprava.druh === 'prejmenuj') await api.prejmenujBlok(id, sprava.text);
                    else {
                      const r = await api.duplikujBlok(id, sprava.text.trim());
                      st.navigace({ typ: 'karta', id: r.blok.id, verze: 'koncept' });
                    }
                    setSprava(undefined);
                    await st.obnovPrehled();
                    if (sprava.druh === 'prejmenuj') setBalik(await api.nactiBalik(id, verze));
                  } catch (err) {
                    st.hlaska((err as Error).message, 'chyba');
                  }
                }}
              >
                <input className="field" autoFocus data-testid="sprava-bloku-text" aria-label={sprava.druh === 'prejmenuj' ? 'Nový název' : 'Id kopie'} value={sprava.text} onChange={(e) => setSprava({ ...sprava, text: e.target.value })} style={{ width: 140 }} />
                <button className="btn mal pri" type="submit">OK</button>
                <button className="btn mal" type="button" onClick={() => setSprava(undefined)}>×</button>
              </form>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr)', gap: 16, alignItems: 'start' }}>
          {/* 1. sloupec */}
          <div className="sloupec" style={{ gap: 16 }}>
            <section className="karta">
              <div className="hlava">
                <span className="lbl">Vnitřní zapojení</span>
              </div>
              <NahledBloku blok={b} vyska={180} verze={verze} />
            </section>
            <section className="karta">
              <div className="hlava">
                <span className="lbl">Porty</span>
              </div>
              <table style={{ width: '100%', fontSize: 12.5 }}>
                <thead>
                  <tr>
                    <th>Port</th>
                    <th>Směr</th>
                    <th>Typ</th>
                    <th>Popis</th>
                  </tr>
                </thead>
                <tbody>
                  {b.porty.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{p.id}</td>
                      <td>{p.smer}</td>
                      <td>{p.typ}</td>
                      <td className="muted">{p.popis}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="karta">
              <div className="hlava">
                <span className="lbl">Historie verzí</span>
              </div>
              <div style={{ padding: '6px 10px', fontSize: 12.5 }}>
                {(detail?.historie ?? [])
                  .filter((h) => h.akce === 'vydani-verze' || h.akce.startsWith('verze'))
                  .map((h, i) => (
                    <div key={i} style={{ padding: '3px 0' }}>
                      <span className="mono">{h.cesta ?? ''}</span> {h.popis} <span className="dim">· {new Date(h.cas).toLocaleDateString('cs-CZ')}</span>
                    </div>
                  ))}
                {vsechVerzi.map((v) => (
                  <div key={v} className="radek" style={{ padding: '3px 0' }}>
                    <span className="stitek">v{v}</span>
                    <span className="muted">{detail?.overeniVerzi[v] ? `ověřeno ${detail.overeniVerzi[v]!.vysledky.filter((x) => x.ok).length}/${detail.overeniVerzi[v]!.vysledky.length}` : ''}</span>
                  </div>
                ))}
                <div className="dim" style={{ marginTop: 4 }}>
                  Vydaná verze se už nemění. Úprava se uloží jako nová verze a obvody si verzi bloku drží.
                </div>
              </div>
            </section>
          </div>

          {/* 2. sloupec */}
          <div className="sloupec" style={{ gap: 16 }}>
            <section className="karta" style={{ padding: 12 }}>
              <div className="lbl" style={{ marginBottom: 6 }}>
                Parametry
              </div>
              <div className="sloupec">
                {b.parametry
                  .filter((p) => !p.vyraz)
                  .map((p) => (
                    <div key={p.id} className="radek" title={p.popis}>
                      <span className="mono" style={{ width: 40 }}>
                        {p.id}
                      </span>
                      <PoleHodnoty hodnota={parametry[p.id] ?? p.vychozi} popis={p.id} onZmena={(h) => setParametry({ ...parametry, [p.id]: h })} test={`karta-param-${p.id}`} />
                      <span className="mono dim">{p.jednotka}</span>
                      <span className="muted" style={{ fontSize: 11.5 }}>
                        {p.popis}
                      </span>
                    </div>
                  ))}
                {b.parametry
                  .filter((p) => p.vyraz)
                  .map((p) => (
                    <div key={p.id} className="radek dim" style={{ fontSize: 12 }}>
                      <span className="mono" style={{ width: 40 }}>
                        {p.id}
                      </span>
                      = {p.vyraz}
                    </div>
                  ))}
              </div>
              <div className="radek" style={{ marginTop: 10 }}>
                <span className="lbl">Modely</span>
                <div className="seg">
                  {(['idealni', 'realna', 'dil'] as Uroven[]).map((u) => (
                    <button key={u} className={uroven === u ? 'on' : ''} onClick={() => setUroven(u)}>
                      {{ idealni: 'Ideální', realna: 'Reálné', dil: 'Díly' }[u]}
                    </button>
                  ))}
                </div>
              </div>
            </section>
            <section className="karta" style={{ padding: 12 }}>
              <div className="lbl" style={{ marginBottom: 6 }}>
                Vzorce
              </div>
              {b.vzorce.map((v) => (
                <div key={v.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {v.nazev}
                  </div>
                  <div className="radek" style={{ justifyContent: 'space-between' }}>
                    <Vzorec latex={v.latex} />
                    <span className="mono">{fh(hodnotyVzorcu[v.id], v.jednotka ?? '')}</span>
                  </div>
                </div>
              ))}
              {b.vzorce.length === 0 && <div className="dim">Zatím žádné vzorce.</div>}
            </section>
            <section className="karta" style={{ padding: 12 }}>
              <div className="lbl" style={{ marginBottom: 6 }}>
                Vzorec vs. ngspice
              </div>
              <table style={{ width: '100%', fontSize: 12.5 }} data-testid="vzorec-vs-ngspice">
                <thead>
                  <tr>
                    <th>Veličina</th>
                    <th className="num">Vzorec</th>
                    <th className="num">ngspice</th>
                    <th>Shoda</th>
                  </tr>
                </thead>
                <tbody>
                  {(porovnani ?? []).map((p) => {
                    const shoda = typeof p.vzorec === 'number' && p.ngspice !== undefined ? Math.abs(p.ngspice - p.vzorec) <= 1e-3 * Math.max(Math.abs(p.vzorec), 1e-12) : undefined;
                    return (
                      <tr key={p.id}>
                        <td>{p.nazev}</td>
                        <td className="num">{fh(p.vzorec, p.jednotka)}</td>
                        <td className="num">{p.chyba ? <span className="err" title={p.chyba}>chyba</span> : p.ngspice === undefined ? <span className="dim">bez testu</span> : fh(p.ngspice, p.jednotka)}</td>
                        <td className={shoda === undefined ? 'dim' : shoda ? 'ok' : 'err'}>{shoda === undefined ? '—' : shoda ? '✓' : '✗'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </div>

          {/* 3. sloupec */}
          <div className="sloupec" style={{ gap: 16 }}>
            <section className="karta" style={{ padding: 12 }}>
              <div className="radek" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="lbl">Charakteristika</span>
                {b.charakteristiky.length > 1 && (
                  <div className="seg">
                    {b.charakteristiky.map((c, i) => (
                      <button key={c.id} className={ch === i ? 'on' : ''} onClick={() => setCh(i)}>
                        {c.druh === 'ac' ? 'AC' : c.druh === 'tran' ? 'Odezva' : c.druh === 'dc_zatez' ? 'Zatěžovací' : 'Převodní'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {b.charakteristiky[ch] && (
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }} data-testid="podminka-charakteristiky">
                  {b.charakteristiky[ch].nazev}
                  {graf?.podminka && <span className="dim"> · {graf.podminka}</span>}
                </div>
              )}
              {graff && graf && <Graf x={graff.x} rady={graff.rady} osaX={graf.osaX} osaY={graf.osaY} logX={graf.logX} vyska={240} osaY2={graf.faze ? 'fáze [°]' : undefined} napoveda />}
              {grafChyba && <div className="box-err">{grafChyba}</div>}
              {!b.charakteristiky.length && <div className="dim">Blok nemá charakteristiku.</div>}
            </section>
            <section className="karta" style={{ padding: 12 }}>
              <div className="radek" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="lbl">Ověření proti teorii</span>
                <button className="btn mal" onClick={overit} disabled={overuji} data-testid="overit">
                  {overuji ? 'Ověřuji…' : 'Spustit znovu'}
                </button>
              </div>
              {overeni ? (
                <div style={{ fontSize: 12.5 }}>
                  {overeni.vysledky.map((v, i) => (
                    <div key={i} className="radek" style={{ alignItems: 'flex-start', padding: '2px 0' }}>
                      <span className={v.ok ? 'ok' : 'err'}>{v.ok ? '✓' : '✗'}</span>
                      <span>
                        {v.test} <span className="mono dim">{Object.entries(v.sada).map(([k, x]) => `${k}=${x}`).join(' ') || 'výchozí'}</span>
                        <span className="mono muted">
                          {' '}
                          · {fh(v.ocekavano)} vs. {fh(v.zmereno)}
                          {v.odchylka !== undefined ? ` · ${(v.odchylka * 100).toPrecision(2)} %` : ''}
                        </span>
                        {v.chyba && <div className="err">{v.chyba}</div>}
                      </span>
                    </div>
                  ))}
                  <div className="dim" style={{ marginTop: 4 }}>
                    {new Date(overeni.cas).toLocaleString('cs-CZ')}
                  </div>
                </div>
              ) : (
                <div className="dim">Zatím neověřeno.</div>
              )}
            </section>
            <section className="karta" style={{ padding: 12 }}>
              <div className="lbl" style={{ marginBottom: 6 }}>
                Poznámky
              </div>
              {balik.poznamky.trim() ? <Markdown text={balik.poznamky} /> : <div className="dim">Bez poznámek.</div>}
            </section>
            <section className="karta" style={{ padding: 12 }}>
              <div className="lbl" style={{ marginBottom: 6 }}>
                Konkrétní provedení
              </div>
              {b.provedeni?.dily.length ? (
                <table style={{ width: '100%', fontSize: 12.5 }}>
                  <tbody>
                    {b.provedeni.dily.map((d) => (
                      <tr key={d.ref}>
                        <td className="mono">{d.ref}</td>
                        <td className="mono">{d.dil}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="dim">Bez dílů. Přiřaď je v editoru bloku (sekce Provedení).</div>
              )}
              {b.provedeni?.poznamka && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{b.provedeni.poznamka}</div>}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
