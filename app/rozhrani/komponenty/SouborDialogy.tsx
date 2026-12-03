/**
 * Dialogy nabídky Soubor: nový obvod / blok, otevřít, uložit jako, pracovní prostor.
 *
 * Model: pracovní prostor = složka (jako projekt) s obvody a bloky. Obvod = schéma, které
 * se simuluje. Blok = znovupoužitelné zapojení s verzemi, vkládá se do obvodů.
 */
import { useState } from 'react';
import { useStav } from '../stav';
import { api } from '../api';
import { Dialog } from './Dialog';
import { PrihlaseniCloudu, SlozkaVCloudu } from './Cloud';
import { idZNazvu } from '../../jadro/bloky';

export const VYSVETLENI_PROSTORU =
  'Pracovní prostor je složka na disku (obdoba projektu): jsou v ní všechny tvoje obvody, bloky, katalog dílů a modely. Obvod je schéma, které kreslíš a simuluješ. Blok je znovupoužitelné zapojení s verzemi (dělič, filtr…), vkládá se do obvodů.';

function volneId(zaklad: string, obsazene: string[]): string {
  let id = zaklad;
  for (let i = 2; obsazene.includes(id); i++) id = `${zaklad}-${i}`;
  return id;
}

export function SouborDialogy() {
  const st = useStav();
  const d = st.souborDialog;
  const zavri = () => st.set({ souborDialog: '' });
  const p = st.prehled;
  if (!d) return null;
  if (d === 'novyObvod')
    return (
      <Dialog
        titulek="Nový obvod"
        pole={[
          { id: 'nazev', popis: 'Název', vychozi: 'Nový obvod', napoveda: 'Obvod se uloží do pracovního prostoru jako složka obvody/<název>.' },
          { id: 'predmet', popis: 'Předmět', vychozi: 'EMB', volby: [{ hodnota: 'EMB', popis: 'EMB – Elektrická měření' }, { hodnota: 'EP', popis: 'EP – Elektronické prvky' }, { hodnota: '', popis: '— jiný —' }] },
        ]}
        ok="Vytvořit"
        onZrusit={zavri}
        onOk={async (h) => {
          zavri();
          const id = volneId(idZNazvu(h.nazev) || 'obvod', p?.obvody.map((o) => o.id) ?? []);
          try {
            await st.novyObvod(id, h.nazev, h.predmet || undefined);
          } catch (e) {
            st.hlaska((e as Error).message, 'chyba');
          }
        }}
      />
    );
  if (d === 'novyBlok')
    return (
      <Dialog
        titulek="Nový blok"
        pole={[{ id: 'nazev', popis: 'Název bloku', vychozi: 'Nový blok', napoveda: 'Blok začne jako koncept. Zapojení nakresli v editoru, porty jsou značky „Port“ ve schématu.' }]}
        ok="Vytvořit"
        onZrusit={zavri}
        onOk={async (h) => {
          zavri();
          const id = volneId(idZNazvu(h.nazev) || 'blok', p?.bloky.map((b) => b.id) ?? []);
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
    );
  if (d === 'otevrit') return <DialogOtevrit onZavrit={zavri} />;
  if (d === 'ulozitJako') {
    const o = st.obvod;
    if (!o || st.dokument.druh !== 'obvod') {
      zavri();
      return null;
    }
    return (
      <Dialog
        titulek="Uložit obvod jako"
        pole={[{ id: 'nazev', popis: 'Nový název', vychozi: `${o.nazev} (kopie)`, napoveda: 'Vytvoří kopii obvodu v pracovním prostoru a otevře ji. Původní obvod zůstane beze změny.' }]}
        ok="Uložit"
        onZrusit={zavri}
        onOk={async (h) => {
          zavri();
          const id = volneId(idZNazvu(h.nazev) || 'obvod', p?.obvody.map((x) => x.id) ?? []);
          try {
            await api.ulozObvod({ ...structuredClone(o), id, nazev: h.nazev.trim() || id, upraveno: undefined });
            await st.otevriObvod(id);
            await st.obnovPrehled();
            st.hlaska(`Uloženo jako „${h.nazev}“.`, 'ok');
          } catch (e) {
            st.hlaska((e as Error).message, 'chyba');
          }
        }}
      />
    );
  }
  if (d === 'prostor') return <DialogProstoru onZavrit={zavri} />;
  return null;
}

function DialogOtevrit({ onZavrit }: { onZavrit: () => void }) {
  const st = useStav();
  const [hledat, setHledat] = useState('');
  const p = st.prehled;
  const h = hledat.toLowerCase();
  const obvody = (p?.obvody ?? []).filter((o) => !h || `${o.nazev} ${o.id}`.toLowerCase().includes(h));
  const bloky = (p?.bloky ?? []).filter((b) => !h || `${b.nazev} ${b.id}`.toLowerCase().includes(h));
  return (
    <div className="modal-pozadi" onPointerDown={(e) => e.target === e.currentTarget && onZavrit()} onKeyDown={(e) => e.key === 'Escape' && onZavrit()}>
      <div className="modal" role="dialog" aria-label="Otevřít" style={{ width: 560, maxHeight: '80vh', display: 'flex', flexDirection: 'column', padding: 16 }} data-testid="dialog-otevrit">
        <div style={{ fontWeight: 600, marginBottom: 8 }}>Otevřít z pracovního prostoru</div>
        <div className="mono dim" style={{ fontSize: 11, marginBottom: 8 }}>
          {p?.prostor}
        </div>
        <input autoFocus className="field" placeholder="Hledat obvod nebo blok" value={hledat} onChange={(e) => setHledat(e.target.value)} style={{ height: 28, marginBottom: 10 }} />
        <div className="scroll" style={{ flex: 1, minHeight: 0 }}>
          <div className="lbl">Obvody</div>
          {obvody.map((o) => (
            <button key={o.id} className="radek-volby" onClick={() => (onZavrit(), st.otevriObvod(o.id))} data-testid={`otevrit-obvod-${o.id}`}>
              <span>{o.nazev}</span>
              <span className="mono dim">{o.id}</span>
            </button>
          ))}
          {!obvody.length && <div className="dim">žádný</div>}
          <div className="lbl" style={{ marginTop: 10 }}>
            Bloky
          </div>
          {bloky.map((b) => (
            <button key={b.id} className="radek-volby" onClick={() => (onZavrit(), st.navigace({ typ: 'editorBloku', id: b.id }))}>
              <span>{b.nazev}</span>
              <span className="mono dim">{b.id}</span>
            </button>
          ))}
          {!bloky.length && <div className="dim">žádný</div>}
        </div>
        <div className="radek" style={{ justifyContent: 'space-between', marginTop: 10 }}>
          <button className="btn" onClick={() => st.set({ souborDialog: 'prostor' })}>
            Jiný pracovní prostor…
          </button>
          <button className="btn" onClick={onZavrit}>
            Zavřít
          </button>
        </div>
      </div>
    </div>
  );
}

export function DialogProstoru({ onZavrit }: { onZavrit?: () => void }) {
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
      st.navigace({ typ: 'domov' });
      onZavrit?.();
    } catch (e) {
      setChyba((e as Error).message);
    } finally {
      setPrace(false);
    }
  };
  const obsah = (
    <>
      <h1 style={{ fontSize: 20, margin: '0 0 6px' }}>Pracovní prostor</h1>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
        {VYSVETLENI_PROSTORU} Je to obyčejná složka s JSON soubory – jde verzovat gitem a otevřít v Claude Code. Doporučení: <span className="mono">E:\ČVUT\Obvody</span>.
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
          Nový prostor s ukázkami
        </button>
        <button className="btn" disabled={!cesta || prace} onClick={() => proved(false)} data-testid="otevrit-prostor">
          Otevřít existující
        </button>
        {onZavrit && (
          <button className="btn" onClick={onZavrit} style={{ marginLeft: 'auto' }}>
            Zrušit
          </button>
        )}
      </div>
      {chyba && (
        <div className="box-err" style={{ marginTop: 12 }}>
          {chyba}
        </div>
      )}
      <h2 style={{ fontSize: 15, margin: '22px 0 4px' }}>Nebo projekty na Google Disku</h2>
      <p className="muted" style={{ marginTop: 0, fontSize: 12.5, lineHeight: 1.5 }}>
        Stejné obvody a bloky na každém počítači, synchronizaci dělá Google Disk pro počítače.
      </p>
      <SlozkaVCloudu onHotovo={onZavrit} />
      <details style={{ marginTop: 12 }}>
        <summary className="muted" style={{ cursor: 'pointer', fontSize: 12 }}>
          Přihlásit k vlastnímu serveru
        </summary>
        <div style={{ marginTop: 8 }}>
          <PrihlaseniCloudu onHotovo={onZavrit} />
        </div>
      </details>
    </>
  );
  if (!onZavrit)
    return (
      <div style={{ maxWidth: 640, margin: '60px auto', padding: 20 }} className="karta">
        {obsah}
      </div>
    );
  return (
    <div className="modal-pozadi" onKeyDown={(e) => e.key === 'Escape' && onZavrit()}>
      <div className="modal" role="dialog" aria-label="Pracovní prostor" style={{ width: 640, padding: 16 }}>
        {obsah}
      </div>
    </div>
  );
}
