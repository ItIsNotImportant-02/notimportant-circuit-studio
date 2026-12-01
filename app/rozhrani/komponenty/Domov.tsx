/**
 * Domovská obrazovka: pokračovat, obvody, knihovna bloků. Bez pracovního prostoru nabídne jeho vytvoření.
 */
import { useEffect, useState } from 'react';
import { useStav } from '../stav';
import { api } from '../api';
import { Dialog } from './Dialog';
import { idZNazvu } from '../../jadro/bloky';

function Uplnost({ hotovo, celkem }: { hotovo: number; celkem: number }) {
  return (
    <span className="radek" style={{ gap: 2 }} title={`úplnost ${hotovo}/${celkem}`}>
      {Array.from({ length: celkem }, (_, i) => (
        <span key={i} style={{ width: 7, height: 10, background: i < hotovo ? 'var(--accent)' : 'var(--line)', display: 'inline-block' }} />
      ))}
      <span className="mono dim" style={{ fontSize: 11, marginLeft: 4 }}>
        {hotovo}/{celkem}
      </span>
    </span>
  );
}

function NastaveniProstoru() {
  const st = useStav();
  const [cesta, setCesta] = useState(st.predvolby?.pracovniProstor ?? '');
  const [prace, setPrace] = useState(false);
  const [chyba, setChyba] = useState<string>();
  const proved = async (novy: boolean) => {
    setPrace(true);
    setChyba(undefined);
    try {
      if (novy) await api.vytvorProstor(cesta, true);
      else await api.otevriProstor(cesta);
      await st.start();
    } catch (e) {
      setChyba((e as Error).message);
    } finally {
      setPrace(false);
    }
  };
  return (
    <div style={{ maxWidth: 640, margin: '60px auto', padding: 20 }} className="karta">
      <h1 style={{ fontSize: 20, margin: '0 0 6px' }}>Pracovní prostor</h1>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
        Složka, kde budou tvoje obvody, bloky, katalog dílů a modely. Je to obyčejná složka s JSON soubory – jde verzovat gitem a otevřít v Claude Code. Doporučení: <span className="mono">E:\ČVUT\Obvody</span> nebo <span className="mono">Dokumenty\Obvody</span>.
      </p>
      <div className="radek">
        <input className="field" style={{ flex: 1, height: 30 }} value={cesta} onChange={(e) => setCesta(e.target.value)} placeholder="Cesta ke složce" aria-label="Cesta k pracovnímu prostoru" data-testid="cesta-prostoru" />
        {api.prostredi === 'electron' && (
          <button
            className="btn"
            onClick={async () => {
              const c = await api.vyberSlozku('Vyber složku pracovního prostoru');
              if (c) setCesta(c);
            }}
          >
            Vybrat…
          </button>
        )}
      </div>
      <div className="radek" style={{ marginTop: 12 }}>
        <button className="btn pri" disabled={!cesta || prace} onClick={() => proved(true)} data-testid="vytvorit-prostor">
          Vytvořit s ukázkami z výuky
        </button>
        <button className="btn" disabled={!cesta || prace} onClick={() => proved(false)}>
          Otevřít existující
        </button>
      </div>
      {chyba && (
        <div className="box-err" style={{ marginTop: 12 }}>
          {chyba}
        </div>
      )}
    </div>
  );
}

export function Domov() {
  const st = useStav();
  const [novy, setNovy] = useState<'' | 'obvod' | 'blok'>('');
  const [filtr, setFiltr] = useState('');
  useEffect(() => {
    const h = () => setNovy('blok');
    window.addEventListener('nics:novy-blok', h);
    return () => window.removeEventListener('nics:novy-blok', h);
  }, []);
  useEffect(() => {
    if (st.predvolby?.pracovniProstor) st.obnovPrehled().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const p = st.prehled;
  if (!st.predvolby?.pracovniProstor || !p) return <NastaveniProstoru />;
  const posledni = p.obvody.find((o) => o.id === p.posledniObvod) ?? p.obvody[0];
  const posledniBlok = p.bloky.find((b) => b.id === p.posledniBlok);
  const bloky = p.bloky.filter((b) => !filtr || b.predmet === filtr);
  const predmety = [...new Set(p.bloky.map((b) => b.predmet).filter(Boolean))] as string[];

  return (
    <div className="scroll" style={{ flex: 1 }}>
      <div style={{ maxWidth: 1180, margin: '0 auto', padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div className="radek" style={{ justifyContent: 'space-between' }}>
          <div>
            <div className="lbl">Pracovní prostor</div>
            <div className="mono" style={{ fontSize: 12 }}>
              {p.prostor}
            </div>
          </div>
          <div className="radek">
            <button className="btn" onClick={() => st.navigace({ typ: 'katalog' })}>
              Katalog dílů
            </button>
            <button className="btn" onClick={() => st.navigace({ typ: 'predvolby' })}>
              Předvolby
            </button>
            <button className="btn" onClick={() => setNovy('blok')} data-testid="novy-blok">
              Nový blok
            </button>
            <button className="btn pri" onClick={() => setNovy('obvod')} data-testid="novy-obvod">
              Nový obvod
            </button>
          </div>
        </div>

        {(posledni || posledniBlok) && (
          <section>
            <div className="lbl" style={{ marginBottom: 6 }}>
              Pokračovat
            </div>
            <div className="radek" style={{ gap: 12, flexWrap: 'wrap' }}>
              {posledni && (
                <button className="karta" style={{ padding: 14, textAlign: 'left', cursor: 'pointer', minWidth: 300, color: 'var(--text)', borderColor: 'var(--accent)' }} onClick={() => st.otevriObvod(posledni.id)} data-testid="pokracovat">
                  <div className="mono muted" style={{ fontSize: 11 }}>
                    obvod · {posledni.predmet ?? '—'}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{posledni.nazev}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {posledni.upraveno ? `upraveno ${new Date(posledni.upraveno).toLocaleString('cs-CZ')}` : ''}
                  </div>
                </button>
              )}
              {posledniBlok && (
                <button className="karta" style={{ padding: 14, textAlign: 'left', cursor: 'pointer', minWidth: 260, color: 'var(--text)' }} onClick={() => st.navigace({ typ: 'editorBloku', id: posledniBlok.id })}>
                  <div className="mono muted" style={{ fontSize: 11 }}>
                    blok · koncept
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{posledniBlok.nazev}</div>
                  <Uplnost {...posledniBlok.uplnost} />
                </button>
              )}
            </div>
          </section>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)', gap: 22 }}>
          <section>
            <div className="radek" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="lbl">Obvody · {p.obvody.length}</span>
            </div>
            <div className="karta">
              {p.obvody.length === 0 && <div className="dim" style={{ padding: 12 }}>Zatím žádný obvod.</div>}
              {p.obvody.map((o) => (
                <button key={o.id} className="tr klik" style={{ padding: '8px 12px', borderBottom: '1px solid var(--line)', alignItems: 'flex-start', flexDirection: 'column', gap: 3 }} onClick={() => st.otevriObvod(o.id)} data-testid={`obvod-${o.id}`}>
                  <div className="radek" style={{ width: '100%' }}>
                    <b style={{ fontWeight: 600 }}>{o.nazev}</b>
                    <span className="mono dim" style={{ marginLeft: 'auto', fontSize: 11 }}>
                      {o.predmet ?? ''}
                    </span>
                  </div>
                  <div className="radek" style={{ gap: 4, flexWrap: 'wrap' }}>
                    {o.chyba && <span className="stitek err">{o.chyba}</span>}
                    {[...new Map(o.bloky.map((b) => [`${b.id}@${b.verze}`, b])).values()].map((b) => (
                      <span key={`${b.id}@${b.verze}`} className="stitek">
                        {b.id} {b.verze === 'koncept' ? 'k' : `v${b.verze}`}
                      </span>
                    ))}
                    {!o.bloky.length && <span className="dim" style={{ fontSize: 11 }}>jen součástky</span>}
                  </div>
                </button>
              ))}
            </div>
          </section>
          <section>
            <div className="radek" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="lbl">Bloky · {p.bloky.length}</span>
              <div className="seg">
                <button className={!filtr ? 'on' : ''} onClick={() => setFiltr('')}>
                  Vše
                </button>
                {predmety.map((x) => (
                  <button key={x} className={filtr === x ? 'on' : ''} onClick={() => setFiltr(x)}>
                    {x}
                  </button>
                ))}
              </div>
            </div>
            <div className="karta">
              <table style={{ width: '100%', fontSize: 12.5 }}>
                <thead>
                  <tr>
                    <th>Blok</th>
                    <th>Verze</th>
                    <th>Úplnost</th>
                    <th>Ověření</th>
                    <th>Použit v</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {bloky.map((b) => {
                    const ok = b.overeni && b.overeni.ok === b.overeni.celkem;
                    return (
                      <tr key={b.id} data-testid={`blok-${b.id}`}>
                        <td>
                          <button className="btn mal" style={{ border: 0, background: 'transparent', padding: 0, fontWeight: 600, color: 'var(--text)' }} onClick={() => st.navigace({ typ: 'karta', id: b.id, verze: b.verze.length ? b.verze[b.verze.length - 1] : 'koncept' })}>
                            {b.nazev}
                          </button>
                          <div className="mono dim" style={{ fontSize: 10.5 }}>
                            {b.id} · {b.predmet ?? '—'}
                          </div>
                          {b.chyba && <div className="err" style={{ fontSize: 11 }}>{b.chyba}</div>}
                        </td>
                        <td className="mono">
                          {b.verze.length ? `v${b.verze[b.verze.length - 1]}` : '—'}
                          {b.maKoncept && <span className="dim"> + k</span>}
                        </td>
                        <td>
                          <Uplnost {...b.uplnost} />
                        </td>
                        <td>{b.overeni ? <span className={`stitek ${ok ? 'ok' : 'err'}`}>{b.overeni.ok}/{b.overeni.celkem}</span> : <span className="stitek">neověřeno</span>}</td>
                        <td className="mono" style={{ fontSize: 11 }}>
                          {b.pouzitoV.length ? b.pouzitoV.join(', ') : <span className="dim">—</span>}
                        </td>
                        <td>
                          <div className="radek" style={{ gap: 4 }}>
                            {b.cekajicichNavrhu > 0 && <span className="stitek claude">Claude · {b.cekajicichNavrhu}</span>}
                            <button className="btn mal" onClick={() => st.navigace({ typ: 'editorBloku', id: b.id })}>
                              Upravit
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <section className="karta" style={{ padding: 14 }}>
          <div className="lbl" style={{ marginBottom: 8 }}>
            Jak to drží pohromadě
          </div>
          <svg viewBox="0 0 860 90" width="100%" height={90} role="img" aria-label="Obvod používá bloky, blok se skládá ze součástek, součástka může mít konkrétní díl">
            {[
              ['OBVOD', 'dva-delice', 'analýzy, přístroje'],
              ['BLOK', 'delic-napeti v1', 'vzorce, testy, verze'],
              ['SOUČÁSTKA', 'R1 = {R1}', 'ideální / reálná'],
              ['DÍL', 'r-0207-1pct', 'model, pouzdro, cena'],
            ].map(([t, a, b], i) => (
              <g key={t} transform={`translate(${i * 220},10)`}>
                <rect width={170} height={64} className="blk" strokeWidth={1.2} />
                <text x={10} y={18} className="m" fontFamily="var(--font-mono)" fontSize={10} letterSpacing={1}>
                  {t}
                </text>
                <text x={10} y={38} className="t" fontFamily="var(--font-mono)" fontSize={12} fontWeight={600}>
                  {a}
                </text>
                <text x={10} y={54} className="m" fontSize={11}>
                  {b}
                </text>
                {i < 3 && <path d="M174 32h40m-6 -4l6 4-6 4" className="ink" fill="none" strokeWidth={1.2} />}
              </g>
            ))}
          </svg>
        </section>
      </div>
      {novy === 'obvod' && (
        <Dialog
          titulek="Nový obvod"
          pole={[
            { id: 'nazev', popis: 'Název', vychozi: 'Nový obvod' },
            { id: 'predmet', popis: 'Předmět', vychozi: 'EMB', volby: [{ hodnota: 'EMB', popis: 'EMB – Elektrická měření' }, { hodnota: 'EP', popis: 'EP – Elektronické prvky' }, { hodnota: '', popis: '— jiný —' }] },
          ]}
          ok="Vytvořit"
          onZrusit={() => setNovy('')}
          onOk={async (h) => {
            setNovy('');
            const zaklad = idZNazvu(h.nazev) || 'obvod';
            let id = zaklad;
            for (let i = 2; p.obvody.some((o) => o.id === id); i++) id = `${zaklad}-${i}`;
            try {
              await st.novyObvod(id, h.nazev, h.predmet || undefined);
            } catch (e) {
              st.hlaska((e as Error).message, 'chyba');
            }
          }}
        />
      )}
      {novy === 'blok' && (
        <Dialog
          titulek="Nový blok"
          pole={[{ id: 'nazev', popis: 'Název bloku', vychozi: 'Nový blok' }]}
          ok="Vytvořit"
          onZrusit={() => setNovy('')}
          onOk={async (h) => {
            setNovy('');
            const id = idZNazvu(h.nazev) || 'blok';
            try {
              await api.novyBlok(id, h.nazev);
              await st.obnovPrehled();
              await st.obnovBloky();
              st.navigace({ typ: 'editorBloku', id });
            } catch (e) {
              st.hlaska((e as Error).message, 'chyba');
            }
          }}
        />
      )}
    </div>
  );
}
