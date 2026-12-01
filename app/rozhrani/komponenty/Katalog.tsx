/**
 * Katalog dílů: generický díl vs. konkrétní výrobek, filtry, tabulka, detail (model, pouzdro,
 * KiCad footprint, nabídky TME/GME) a kontrola vůči otevřenému obvodu.
 */
import { useEffect, useMemo, useState } from 'react';
import { useStav } from '../stav';
import { api } from '../api';
import { SOUCASTKY, definice } from '../../jadro/soucastky';
import type { Dil, FiltrKatalogu } from '../../jadro/katalog';
import { Dialog } from './Dialog';
import { idZNazvu } from '../../jadro/bloky';

export function Katalog() {
  const st = useStav();
  const [filtr, setFiltr] = useState<FiltrKatalogu>({});
  const [dily, setDily] = useState<Dil[]>([]);
  const [vybrany, setVybrany] = useState<string>();
  const [gme, setGme] = useState(false);
  const [novy, setNovy] = useState(false);
  const [tme, setTme] = useState<string>();
  const nacti = () => api.hledejDily(filtr).then(setDily, (e: Error) => st.hlaska(e.message, 'chyba'));
  useEffect(() => {
    nacti();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(filtr)]);
  const d = dily.find((x) => x.id === vybrany) ?? dily[0];
  const typy = useMemo(() => [...new Set(Object.values(SOUCASTKY).map((x) => x.typ))], []);
  const vObvodu = st.obvod?.soucastky.filter((s) => s.dil === d?.id) ?? [];
  const prekroceni = st.vysledek?.hlaseni.filter((h) => h.kod?.startsWith('prekrocen') && vObvodu.some((s) => h.zprava.includes(s.ref))) ?? [];

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
      <aside style={{ width: 230, flexShrink: 0, background: 'var(--panel)', borderRight: '1px solid var(--line2)', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Filtry">
        <span className="lbl">Filtry</span>
        <input className="field" style={{ fontFamily: 'var(--font-ui)', height: 28 }} placeholder="Hledat (název, MPN, hodnota)" value={filtr.text ?? ''} onChange={(e) => setFiltr({ ...filtr, text: e.target.value || undefined })} data-testid="hledat-dil" />
        <label className="sloupec" style={{ gap: 2 }}>
          <span className="lbl">Typ součástky</span>
          <select className="field" value={filtr.typ ?? ''} onChange={(e) => setFiltr({ ...filtr, typ: e.target.value || undefined })}>
            <option value="">vše</option>
            {typy.map((t) => (
              <option key={t} value={t}>
                {definice(t).nazev}
              </option>
            ))}
          </select>
        </label>
        <div className="sloupec" style={{ gap: 2 }}>
          <span className="lbl">Druh</span>
          <div className="seg">
            {[
              [undefined, 'Vše'],
              ['genericky', 'Generický'],
              ['vyrobek', 'Výrobek'],
            ].map(([h, n]) => (
              <button key={n} className={filtr.druh === h ? 'on' : ''} onClick={() => setFiltr({ ...filtr, druh: h as Dil['druh'] | undefined })}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="sloupec" style={{ gap: 2 }}>
          <span className="lbl">Montáž</span>
          <div className="seg">
            {[
              [undefined, 'Vše'],
              ['THT', 'THT'],
              ['SMD', 'SMD'],
            ].map(([h, n]) => (
              <button key={n} className={filtr.montaz === h ? 'on' : ''} onClick={() => setFiltr({ ...filtr, montaz: h as 'THT' | undefined })}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <label className="radek" style={{ fontSize: 12.5 }}>
          <input type="checkbox" checked={!!filtr.sModelem} onChange={(e) => setFiltr({ ...filtr, sModelem: e.target.checked || undefined })} /> se SPICE modelem
        </label>
        <label className="radek" style={{ fontSize: 12.5 }}>
          <input type="checkbox" checked={!!filtr.sFootprintem} onChange={(e) => setFiltr({ ...filtr, sFootprintem: e.target.checked || undefined })} /> s KiCad footprintem
        </label>
        <div style={{ marginTop: 'auto' }} className="sloupec">
          <button className="btn" onClick={() => setNovy(true)}>
            Přidat vlastní díl…
          </button>
          <button
            className="btn"
            onClick={async () => {
              try {
                const r = await api.hledejTME(filtr.text ?? '');
                setTme(JSON.stringify(r, null, 2).slice(0, 4000));
              } catch (e) {
                setTme((e as Error).message);
              }
            }}
          >
            Hledat v TME
          </button>
        </div>
      </aside>
      <div className="scroll" style={{ flex: 1, minWidth: 0 }}>
        <table style={{ width: '100%', fontSize: 12.5, tableLayout: 'fixed' }} data-testid="katalog">
          <colgroup><col style={{ width: '30%' }} /><col style={{ width: '11%' }} /><col style={{ width: '8%' }} /><col style={{ width: '12%' }} /><col style={{ width: '11%' }} /><col style={{ width: '18%' }} /><col style={{ width: '10%' }} /></colgroup>
          <thead>
            <tr>
              <th>Díl</th>
              <th>Typ</th>
              <th>Hodnota</th>
              <th>Pouzdro</th>
              <th>Model</th>
              <th>Footprint</th>
              <th>Obchody</th>
            </tr>
          </thead>
          <tbody>
            {dily.map((x) => (
              <tr key={x.id} onClick={() => setVybrany(x.id)} style={{ cursor: 'pointer', background: d?.id === x.id ? 'var(--accent-soft)' : undefined }}>
                <td>
                  <b style={{ fontWeight: 600 }}>{x.nazev}</b>
                  <div className="mono dim" style={{ fontSize: 10.5 }}>
                    {x.id} · {x.druh === 'genericky' ? 'generický' : 'výrobek'}
                    {x.puvod === 'uzivatel' ? ' · vlastní' : ''}
                  </div>
                </td>
                <td>{definice(x.typ).nazev}</td>
                <td className="mono">{x.hodnota ?? '—'}</td>
                <td className="mono">
                  {x.pouzdro ?? '—'} {x.montaz && <span className="stitek">{x.montaz}</span>}
                </td>
                <td>{x.model ? <span className="stitek ok">{x.model.jmeno}</span> : <span className="dim">—</span>}</td>
                <td className="mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={x.kicad?.footprint}>
                  {x.kicad?.footprint?.split(':').pop() ?? '—'}
                </td>
                <td>
                  {x.nabidky.map((n) => (
                    <span key={n.obchod} className="stitek">
                      {n.obchod}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {dily.length === 0 && <div className="dim" style={{ padding: 16 }}>Nic neodpovídá filtru.</div>}
      </div>
      {d && (
        <aside style={{ width: 340, flexShrink: 0, background: 'var(--panel)', borderLeft: '1px solid var(--line2)', padding: 12, display: 'flex', flexDirection: 'column', gap: 12, overflow: 'auto' }} aria-label="Detail dílu">
          <div>
            <div className="mono muted" style={{ fontSize: 11 }}>
              {d.id} · {definice(d.typ).nazev}
            </div>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{d.nazev}</div>
            <div className="muted" style={{ fontSize: 12 }}>
              {[d.vyrobce, d.mpn].filter(Boolean).join(' · ')}
            </div>
            {d.popis && <div style={{ fontSize: 12.5, marginTop: 4 }}>{d.popis}</div>}
          </div>
          <div className="sloupec">
            <span className="lbl">Parametry pro simulaci a kontrolu</span>
            <table style={{ fontSize: 12 }}>
              <tbody>
                {Object.entries(d.parametry).map(([k, v]) => (
                  <tr key={k}>
                    <td className="mono">{k}</td>
                    <td className="mono">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sloupec">
            <span className="lbl">SPICE model</span>
            {d.model ? (
              <>
                <div className="mono" style={{ fontSize: 12 }}>
                  {d.model.jmeno} {d.model.soubor ? `· ${d.model.soubor}` : ''}
                </div>
                {d.model.definice && <pre className="mono" style={{ fontSize: 10.5, whiteSpace: 'pre-wrap', margin: 0, color: 'var(--muted)' }}>{d.model.definice}</pre>}
                {d.model.zdroj && <div className="dim" style={{ fontSize: 11.5 }}>{d.model.zdroj}</div>}
              </>
            ) : (
              <div className="dim">Bez modelu – v simulaci se použije reálný model typu s parametry výše.</div>
            )}
          </div>
          <div className="sloupec">
            <span className="lbl">KiCad</span>
            <div className="mono" style={{ fontSize: 12 }}>
              {d.kicad?.symbol ?? '—'}
              <br />
              <span style={{ wordBreak: 'break-all' }}>{d.kicad?.footprint ?? '—'}</span>
            </div>
          </div>
          <div className="sloupec">
            <span className="lbl">Nabídky</span>
            {d.nabidky.length === 0 && <div className="dim">Žádné. Ceny a kódy obchodů se nevymýšlejí – přidej odkaz z GME nebo hledej v TME.</div>}
            {d.nabidky.map((n, i) => (
              <div key={i} style={{ fontSize: 12.5 }}>
                <b>{n.obchod}</b> {n.kod && <span className="mono">{n.kod}</span>} {n.cena !== undefined && `· ${n.cena} ${n.mena ?? 'Kč'}`} {n.odkaz && <span className="mono dim" style={{ fontSize: 11, wordBreak: 'break-all' }}>{n.odkaz}</span>}
              </div>
            ))}
            <button className="btn mal" style={{ alignSelf: 'flex-start' }} onClick={() => setGme(true)}>
              Přidat odkaz GME…
            </button>
          </div>
          {st.obvod && (
            <div className="sloupec">
              <span className="lbl">Kontrola vůči obvodu {st.obvod.nazev}</span>
              {vObvodu.length === 0 ? (
                <div className="dim">V obvodu se nepoužívá.</div>
              ) : (
                <>
                  <div style={{ fontSize: 12.5 }}>Použit u: {vObvodu.map((s) => s.ref).join(', ')}</div>
                  {prekroceni.length ? prekroceni.map((h, i) => <div key={i} className="box-err">{h.zprava}</div>) : <div className="ok" style={{ fontSize: 12.5 }}>Mezní hodnoty v posledním výpočtu nepřekročeny.</div>}
                </>
              )}
            </div>
          )}
        </aside>
      )}
      {gme && d && (
        <Dialog
          titulek={`Odkaz GME pro ${d.nazev}`}
          pole={[{ id: 'odkaz', popis: 'Adresa stránky produktu na gme.cz', vychozi: 'https://www.gme.cz/' }]}
          onZrusit={() => setGme(false)}
          onOk={async (h) => {
            setGme(false);
            try {
              await api.gmeOdkaz(d.id, h.odkaz);
              await nacti();
              st.hlaska('Odkaz uložen do katalogu pracovního prostoru.', 'ok');
            } catch (e) {
              st.hlaska((e as Error).message, 'chyba');
            }
          }}
        />
      )}
      {novy && (
        <Dialog
          titulek="Vlastní díl"
          pole={[
            { id: 'nazev', popis: 'Název', vychozi: '' },
            { id: 'typ', popis: 'Typ součástky', vychozi: 'rezistor', volby: typy.map((t) => ({ hodnota: t, popis: definice(t).nazev })) },
            { id: 'hodnota', popis: 'Hodnota (u pasivních)', vychozi: '' },
            { id: 'pouzdro', popis: 'Pouzdro', vychozi: '' },
            { id: 'montaz', popis: 'Montáž', vychozi: 'THT', volby: [{ hodnota: 'THT', popis: 'THT' }, { hodnota: 'SMD', popis: 'SMD' }] },
            { id: 'footprint', popis: 'KiCad footprint', vychozi: '' },
          ]}
          onZrusit={() => setNovy(false)}
          onOk={async (h) => {
            setNovy(false);
            if (!h.nazev.trim()) return;
            try {
              await api.ulozDil({ id: idZNazvu(h.nazev), typ: h.typ, druh: 'vyrobek', nazev: h.nazev.trim(), hodnota: h.hodnota || undefined, pouzdro: h.pouzdro || undefined, montaz: h.montaz as 'THT', parametry: {}, kicad: h.footprint ? { footprint: h.footprint } : undefined, nabidky: [], puvod: 'uzivatel' });
              await nacti();
            } catch (e) {
              st.hlaska((e as Error).message, 'chyba');
            }
          }}
        />
      )}
      {tme !== undefined && (
        <Dialog titulek="TME" pole={[]} onOk={() => setTme(undefined)} onZrusit={() => setTme(undefined)}>
          <pre className="mono" style={{ fontSize: 11, whiteSpace: 'pre-wrap', margin: 0, maxHeight: 400, overflow: 'auto' }}>
            {tme}
          </pre>
        </Dialog>
      )}
    </div>
  );
}
