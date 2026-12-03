/**
 * Editor bloku: 8 sekcí s úplností, návrhy od Clauda (Přijmout / Upravit / Zamítnout),
 * panel Spolupráce (požadavek, čekající návrhy, historie), testy a vydání verze.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStav } from '../stav';
import { api } from '../api';
import { Vzorec } from './Vzorec';
import { Markdown, NahledBloku } from './KartaBloku';
import { Dialog } from './Dialog';
import { CASTI_BLOKU, NAZVY_CASTI, uplnost, vypoctiVzorce, zkontrolujVyraz, hodnotyParametru, vlastnostiKParametrizaci, parametrizujHodnotu, type CastBloku, type Navrh, type VysledekTestu } from '../../jadro/bloky';
import { formatujHodnotu } from '../../jadro/jednotky';
import type { BalikBloku, Mereni, Port, TestBloku, Charakteristika, VariantaBloku } from '../../jadro/model';
import { ID_IDEALNI, variantyBloku, blokVarianty, duplikujVariantu, kontrolaVariant, stitekVarianty } from '../../jadro/varianty';

type Detail = Awaited<ReturnType<typeof api.detailBloku>>;

const fh = (x: number | string | undefined, j = '') => (typeof x === 'string' ? x : x === undefined || !Number.isFinite(x) ? '—' : formatujHodnotu(x, j, { cislic: 4 }));

function Pole({ hodnota, onZmena, sirka, mono = true, placeholder, test }: { hodnota: string; onZmena: (h: string) => void; sirka?: number | string; mono?: boolean; placeholder?: string; test?: string }) {
  return <input className="field" style={{ width: sirka ?? '100%', fontFamily: mono ? 'var(--font-mono)' : 'var(--font-ui)' }} value={hodnota} placeholder={placeholder} onChange={(e) => onZmena(e.target.value)} data-testid={test} aria-label={placeholder} />;
}

function Sekce({ id, hotovo, children, akce }: { id: CastBloku; hotovo: boolean; children: React.ReactNode; akce?: React.ReactNode }) {
  return (
    <section className="karta" id={`sekce-${id}`}>
      <div className="hlava" style={{ height: 34 }}>
        <span className="radek" style={{ gap: 8 }}>
          <span style={{ color: hotovo ? 'var(--ok)' : 'var(--dim)' }}>{hotovo ? '●' : '○'}</span>
          <b style={{ fontWeight: 600 }}>{NAZVY_CASTI[id]}</b>
        </span>
        {akce}
      </div>
      <div style={{ padding: 12 }}>{children}</div>
    </section>
  );
}

function hodnotaNavrhu(n: Navrh) {
  const h = n.hodnota as Record<string, unknown> | string | undefined;
  if (typeof h === 'string') return <Markdown text={h} />;
  if (h && typeof h === 'object' && typeof h.latex === 'string')
    return (
      <div className="sloupec" style={{ gap: 2 }}>
        <div className="muted" style={{ fontSize: 12 }}>
          {String(h.nazev ?? '')}
        </div>
        <Vzorec latex={h.latex} />
        {typeof h.vyraz === 'string' && <div className="mono dim" style={{ fontSize: 11 }}>{h.vyraz}</div>}
      </div>
    );
  return <pre className="mono" style={{ margin: 0, fontSize: 11, whiteSpace: 'pre-wrap' }}>{JSON.stringify(h, null, 2)}</pre>;
}

function KartaNavrhu({ n, onVyrid }: { n: Navrh; onVyrid: (prijmout: boolean, upravena?: unknown) => void }) {
  const [upravit, setUpravit] = useState(false);
  return (
    <div className="box-claude" style={{ padding: 10 }} data-testid="navrh">
      <div className="radek" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <span className="stitek claude">
          {n.autor} · {n.operace} · {n.cesta}
        </span>
        <span className={`stitek ${n.overeni?.stav === 'ok' ? 'ok' : n.overeni?.stav === 'chyba' ? 'err' : ''}`}>{n.overeni?.stav === 'ok' ? 'ověřeno' : n.overeni?.stav === 'chyba' ? 'chyba' : 'neověřeno'}</span>
      </div>
      {hodnotaNavrhu(n)}
      <div style={{ fontSize: 12, marginTop: 6 }}>{n.zduvodneni}</div>
      {n.overeni?.detail && <div className="mono muted" style={{ fontSize: 11 }}>{n.overeni.detail}</div>}
      <div className="radek" style={{ marginTop: 8 }}>
        <button className="btn mal pri" onClick={() => onVyrid(true)} data-testid="prijmout">
          Přijmout
        </button>
        <button className="btn mal" onClick={() => setUpravit(true)}>
          Upravit
        </button>
        <button className="btn mal" onClick={() => onVyrid(false)} data-testid="zamitnout">
          Zamítnout
        </button>
      </div>
      {upravit && (
        <Dialog
          titulek="Upravit návrh před přijetím"
          pole={[{ id: 'h', popis: typeof n.hodnota === 'string' ? 'Text' : 'Hodnota (JSON)', vychozi: typeof n.hodnota === 'string' ? n.hodnota : JSON.stringify(n.hodnota, null, 2), viceRadku: true }]}
          ok="Přijmout upravené"
          onZrusit={() => setUpravit(false)}
          onOk={(h) => {
            setUpravit(false);
            try {
              onVyrid(true, typeof n.hodnota === 'string' ? h.h : JSON.parse(h.h));
            } catch (e) {
              alert(`Neplatný JSON: ${(e as Error).message}`);
            }
          }}
        />
      )}
    </div>
  );
}

export function EditorBloku({ id }: { id: string }) {
  const st = useStav();
  const [b, setB] = useState<BalikBloku>();
  const [detail, setDetail] = useState<Detail>();
  const [zmeneno, setZmeneno] = useState(false);
  const [testy, setTesty] = useState<VysledekTestu[]>();
  const [prace, setPrace] = useState('');
  const [pozadavek, setPozadavek] = useState('');
  const [akcePoz, setAkcePoz] = useState<'doplnit' | 'zkontrolovat' | 'navrhnout-dily' | 'jine'>('doplnit');
  const [vydat, setVydat] = useState(false);
  const [chyba, setChyba] = useState<string>();
  /** kroky zpět (předchozí stavy konceptu v editoru) */
  const [minule, setMinule] = useState<BalikBloku[]>([]);
  const [zObvodu, setZObvodu] = useState<{ ref: string; vlastnost: string; id: string }>();
  const [varianta, setVarianta] = useState<string>(ID_IDEALNI);
  const [novaVarianta, setNovaVarianta] = useState<{ nazev: string; druh: VariantaBloku['druh'] }>();

  const nacti = async () => {
    try {
      const [bal, d] = await Promise.all([api.nactiBalik(id, 'koncept'), api.detailBloku(id)]);
      setB(bal);
      setDetail(d);
      setZmeneno(false);
      st.ulozPredvolby({ posledniBlok: id }).catch(() => undefined);
    } catch (e) {
      setChyba((e as Error).message);
    }
  };
  useEffect(() => {
    nacti();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const upl = useMemo(() => (b ? uplnost(b) : undefined), [b]);
  const hodnoty = useMemo(() => {
    if (!b) return {};
    try {
      return vypoctiVzorce(b.blok, {});
    } catch {
      return {};
    }
  }, [b]);
  const promenne = useMemo(() => {
    if (!b) return [];
    try {
      return Object.keys(hodnotyParametru(b.blok, {}));
    } catch {
      return b.blok.parametry.map((p) => p.id);
    }
  }, [b]);

  // Ctrl+Z mimo textová pole vrátí poslední úpravu konceptu
  const zpetRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'))) {
        e.preventDefault();
        zpetRef.current();
      }
    };
    const m = () => zpetRef.current();
    window.addEventListener('keydown', k);
    window.addEventListener('nics-zpet-bloku', m);
    return () => {
      window.removeEventListener('keydown', k);
      window.removeEventListener('nics-zpet-bloku', m);
    };
  }, []);

  if (chyba) return <div className="box-err" style={{ margin: 20 }}>{chyba}</div>;
  if (!b || !upl || !detail) return <div className="muted" style={{ padding: 20 }}>Načítám blok…</div>;

  const uprav = (f: (x: BalikBloku) => void) => {
    const n = structuredClone(b);
    f(n);
    setMinule((m) => [...m.slice(-49), b]);
    setB(n);
    setZmeneno(true);
  };
  const zpet = () => {
    const p = minule[minule.length - 1];
    if (!p) return;
    setMinule(minule.slice(0, -1));
    setB(p);
    setZmeneno(true);
  };
  zpetRef.current = zpet;
  const vybranaVarianta = varianta !== ID_IDEALNI ? b.blok.varianty?.find((v) => v.id === varianta) : undefined;
  if (varianta !== ID_IDEALNI && !vybranaVarianta) setTimeout(() => setVarianta(ID_IDEALNI));
  const kParametrizaci = b.blok.vnitrek.soucastky.filter((s) => vlastnostiKParametrizaci(s).length > 0);
  const vlastnostiVybrane = zObvodu ? vlastnostiKParametrizaci(b.blok.vnitrek.soucastky.find((s) => s.ref === zObvodu.ref)!) : [];
  const navrhId = (ref: string, vl: string) => {
    const s = b.blok.vnitrek.soucastky.find((x) => x.ref === ref);
    const h = s ? vlastnostiKParametrizaci(s).find((m) => m.id === vl) : undefined;
    return h?.hlavni ? ref : `${ref}_${vl}`;
  };
  const uloz = async (tichy = false) => {
    setPrace('ukládám');
    try {
      const r = await api.ulozKoncept(b, 'úprava v editoru bloku');
      setZmeneno(false);
      await st.obnovBloky();
      await st.obnovPrehled();
      const chyby = r.hlaseni.filter((h) => h.uroven === 'chyba');
      if (!tichy) st.hlaska(chyby.length ? `Uloženo s chybami: ${chyby.map((h) => h.zprava).join(' ')}` : 'Koncept uložen.', chyby.length ? 'chyba' : 'ok');
      setDetail(await api.detailBloku(id));
    } catch (e) {
      st.hlaska((e as Error).message, 'chyba');
    } finally {
      setPrace('');
    }
  };
  const spustTesty = async () => {
    if (zmeneno) await uloz(true);
    setPrace('testuji');
    try {
      setTesty(await api.testujBlok(id, 'koncept'));
      setDetail(await api.detailBloku(id));
      await st.obnovPrehled();
    } catch (e) {
      st.hlaska((e as Error).message, 'chyba');
    } finally {
      setPrace('');
    }
  };
  const vyrid = async (n: Navrh, prijmout: boolean, upravena?: unknown) => {
    try {
      if (zmeneno) await uloz(true);
      const nb = await api.vyridNavrh(id, n.id, prijmout, upravena);
      setB(nb);
      setDetail(await api.detailBloku(id));
      await st.obnovBloky();
      await st.obnovPrehled();
      st.hlaska(prijmout ? 'Návrh přijat do konceptu.' : 'Návrh zamítnut.', 'ok');
    } catch (e) {
      st.hlaska((e as Error).message, 'chyba');
    }
  };

  const cekajici = detail.navrhy.navrhy.filter((n) => n.stav === 'cekajici');
  const navrhyPro = (prefix: string) => cekajici.filter((n) => n.cesta.startsWith(prefix));
  const pozadavky = detail.navrhy.pozadavky.filter((p) => p.stav === 'otevreny');
  const vysledkyTestu = testy ?? detail.overeniKoncept?.vysledky;
  const porty = b.blok.porty.map((p) => p.id);

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
      {/* navigace sekcí */}
      <aside style={{ width: 210, flexShrink: 0, background: 'var(--panel)', borderRight: '1px solid var(--line2)', display: 'flex', flexDirection: 'column' }}>
        <div className="hlava">
          <span className="lbl">Úplnost</span>
          <span className="mono" data-testid="uplnost">
            {upl.hotovo}/{upl.celkem}
          </span>
        </div>
        {CASTI_BLOKU.map((c) => (
          <a key={c} href={`#sekce-${c}`} className="tr klik" style={{ textDecoration: 'none' }} onClick={(e) => (e.preventDefault(), document.getElementById(`sekce-${c}`)?.scrollIntoView({ behavior: 'smooth' }))}>
            <span style={{ color: upl.casti[c] ? 'var(--ok)' : 'var(--dim)' }}>{upl.casti[c] ? '●' : '○'}</span>
            {NAZVY_CASTI[c]}
            {navrhyPro(c === 'poznamky' ? '/poznamky' : c === 'testy' ? '/testy' : `/blok/${c === 'zapojeni' ? 'vnitrek' : c}`).length > 0 && <span className="stitek claude" style={{ marginLeft: 'auto' }}>návrh</span>}
          </a>
        ))}
        <div style={{ marginTop: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button className="btn pri" onClick={() => uloz()} disabled={!!prace} data-testid="ulozit-koncept">
            {zmeneno ? 'Uložit koncept •' : 'Uložit koncept'}
          </button>
          <button className="btn" onClick={spustTesty} disabled={!!prace} data-testid="spustit-testy">
            {prace === 'testuji' ? 'Testuji…' : 'Spustit testy'}
          </button>
          <button className="btn" onClick={() => setVydat(true)} disabled={!!prace}>
            Vydat verzi…
          </button>
          <button className="btn" onClick={() => st.navigace({ typ: 'karta', id, verze: detail.verze.length ? detail.verze[detail.verze.length - 1] : 'koncept' })}>
            Karta bloku
          </button>
        </div>
      </aside>

      {/* sekce */}
      <div className="scroll" style={{ flex: 1 }}>
        <div style={{ maxWidth: 900, margin: '0 auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="karta" style={{ padding: 12 }}>
            <div className="lbl">
              Blok · rozpracovaný koncept{detail.verze.length ? ` · vydané verze ${detail.verze.map((v) => `v${v}`).join(', ')}` : ' · zatím bez vydané verze'}
            </div>
            <div style={{ marginTop: 4 }} data-testid="stav-verze-bloku">
              {detail.verze.length ? (
                detail.konceptShodny && !zmeneno ? (
                  <span className="stitek ok">koncept = v{detail.verze.at(-1)} (beze změn od vydání)</span>
                ) : (
                  <span className="stitek warn">koncept (vydáno: v{detail.verze.at(-1)}) · změny ještě nejsou vydané</span>
                )
              ) : (
                <span className="stitek">koncept · zatím nevydáno</span>
              )}
            </div>
            <input className="field" style={{ fontSize: 18, fontWeight: 600, height: 34, width: '100%', fontFamily: 'var(--font-ui)', marginTop: 4 }} value={b.blok.nazev} onChange={(e) => uprav((x) => (x.blok.nazev = e.target.value))} aria-label="Název bloku" />
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 8, marginTop: 8 }}>
              <Pole hodnota={b.blok.popis ?? ''} mono={false} placeholder="Popis" onZmena={(h) => uprav((x) => (x.blok.popis = h))} />
              <Pole hodnota={b.blok.predmet ?? ''} placeholder="Předmět (EMB, EP…)" onZmena={(h) => uprav((x) => (x.blok.predmet = h || undefined))} />
              <Pole hodnota={b.blok.kapitola ?? ''} mono={false} placeholder="Kapitola" onZmena={(h) => uprav((x) => (x.blok.kapitola = h || undefined))} />
            </div>
          </div>

          <Sekce
            id="zapojeni"
            hotovo={upl.casti.zapojeni}
            akce={
              <button
                className="btn mal"
                onClick={async () => {
                  if (zmeneno) await uloz(true);
                  st.otevriVnitrekBloku(b, varianta);
                }}
                data-testid="upravit-zapojeni"
              >
                Upravit zapojení{varianta !== ID_IDEALNI ? ` varianty ${variantyBloku(b.blok).find((v) => v.id === varianta)?.nazev ?? ''}` : ''} v editoru
              </button>
            }
          >
            {/* varianty vnitřku (chyba 53): stejné rozhraní, jiné zapojení */}
            <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginBottom: 8 }} data-testid="varianty-bloku">
              <span className="lbl" style={{ marginRight: 4 }}>Varianty</span>
              {variantyBloku(b.blok).map((v) => (
                <button key={v.id} className={`btn mal${varianta === v.id ? ' pri' : ''}`} onClick={() => setVarianta(v.id)} data-testid={`varianta-${v.id}`} title={v.druh === 'idealni' ? 'Ideální součástky (základní zapojení, určuje porty a značku)' : v.druh === 'realna' ? 'Reálné chování (parazitní prvky, tolerance, OZ s konečným zesílením)' : 'Konkrétní díly z katalogu'}>
                  {v.nazev}
                  <span className="dim" style={{ marginLeft: 4, fontSize: 10 }}>{stitekVarianty(v.druh)}</span>
                </button>
              ))}
              <button className="btn mal" onClick={() => setNovaVarianta({ nazev: 'Reálná', druh: 'realna' })} data-testid="nova-varianta" title="Nová varianta jako kopie právě vybrané">
                + varianta
              </button>
            </div>
            {novaVarianta && (
              <div className="karta" style={{ padding: 10, marginBottom: 10, display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }} data-testid="nova-varianta-panel">
                <label className="sloupec" style={{ gap: 2, fontSize: 11.5 }}>
                  Název
                  <input className="field" value={novaVarianta.nazev} onChange={(e) => setNovaVarianta({ ...novaVarianta, nazev: e.target.value })} data-testid="nova-varianta-nazev" />
                </label>
                <label className="sloupec" style={{ gap: 2, fontSize: 11.5 }}>
                  Druh
                  <select className="field" value={novaVarianta.druh} onChange={(e) => setNovaVarianta({ ...novaVarianta, druh: e.target.value as VariantaBloku['druh'] })}>
                    <option value="realna">reálná</option>
                    <option value="dil">s díly z katalogu</option>
                    <option value="idealni">ideální (jiné zapojení)</option>
                  </select>
                </label>
                <span className="dim" style={{ fontSize: 11.5 }}>kopie varianty „{variantyBloku(b.blok).find((v) => v.id === varianta)?.nazev}“</span>
                <button
                  className="btn pri mal"
                  disabled={!novaVarianta.nazev.trim()}
                  onClick={() => {
                    const nova = duplikujVariantu(b.blok, varianta, novaVarianta.nazev.trim(), novaVarianta.druh);
                    uprav((x) => (x.blok.varianty = [...(x.blok.varianty ?? []), nova]));
                    setVarianta(nova.id);
                    setNovaVarianta(undefined);
                  }}
                  data-testid="nova-varianta-ok"
                >
                  Vytvořit
                </button>
                <button className="btn mal" onClick={() => setNovaVarianta(undefined)}>
                  Zrušit
                </button>
              </div>
            )}
            {vybranaVarianta && (
              <div className="karta" style={{ padding: 10, marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="nastaveni-varianty">
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
                  <label className="sloupec" style={{ gap: 2, fontSize: 11.5 }}>
                    Název varianty
                    <Pole hodnota={vybranaVarianta.nazev} mono={false} sirka={160} onZmena={(h) => uprav((x) => (x.blok.varianty!.find((v) => v.id === varianta)!.nazev = h || vybranaVarianta.nazev))} />
                  </label>
                  <label className="sloupec" style={{ gap: 2, fontSize: 11.5 }}>
                    Druh
                    <select className="field" value={vybranaVarianta.druh} onChange={(e) => uprav((x) => (x.blok.varianty!.find((v) => v.id === varianta)!.druh = e.target.value as VariantaBloku['druh']))}>
                      <option value="idealni">ideální</option>
                      <option value="realna">reálná</option>
                      <option value="dil">s díly</option>
                    </select>
                  </label>
                  <label className="sloupec" style={{ gap: 2, fontSize: 11.5, flex: 1, minWidth: 160 }}>
                    Popis
                    <Pole hodnota={vybranaVarianta.popis ?? ''} mono={false} onZmena={(h) => uprav((x) => (x.blok.varianty!.find((v) => v.id === varianta)!.popis = h || undefined))} />
                  </label>
                  <button
                    className="btn mal"
                    onClick={() => {
                      uprav((x) => (x.blok.varianty = (x.blok.varianty ?? []).filter((v) => v.id !== varianta)));
                      setVarianta(ID_IDEALNI);
                    }}
                    data-testid="smazat-variantu"
                  >
                    Smazat variantu
                  </button>
                </div>
                <div className="sloupec" style={{ gap: 4 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="lbl">Parametry jen této varianty</span>
                    <button className="btn mal" onClick={() => uprav((x) => { const v = x.blok.varianty!.find((y) => y.id === varianta)!; v.parametry = [...(v.parametry ?? []), { id: `P${(v.parametry?.length ?? 0) + 1}`, jednotka: '', vychozi: '1' }]; })} data-testid="parametr-varianty">
                      + parametr varianty
                    </button>
                  </div>
                  {(vybranaVarianta.parametry ?? []).map((p, i) => (
                    <div key={i} className="row" style={{ gap: 6 }}>
                      <Pole hodnota={p.id} sirka={70} onZmena={(h) => uprav((x) => (x.blok.varianty!.find((v) => v.id === varianta)!.parametry![i].id = h))} />
                      <Pole hodnota={p.vychozi} sirka={80} onZmena={(h) => uprav((x) => (x.blok.varianty!.find((v) => v.id === varianta)!.parametry![i].vychozi = h))} />
                      <Pole hodnota={p.jednotka} sirka={50} onZmena={(h) => uprav((x) => (x.blok.varianty!.find((v) => v.id === varianta)!.parametry![i].jednotka = h))} />
                      <Pole hodnota={p.popis ?? ''} mono={false} placeholder="Popis (např. ESR kondenzátoru)" onZmena={(h) => uprav((x) => (x.blok.varianty!.find((v) => v.id === varianta)!.parametry![i].popis = h || undefined))} />
                      <button className="btn mal" onClick={() => uprav((x) => x.blok.varianty!.find((v) => v.id === varianta)!.parametry!.splice(i, 1))} aria-label="Odebrat parametr varianty">
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                {kontrolaVariant(b.blok).filter((h) => h.zprava.includes(`„${vybranaVarianta.nazev}“`)).map((h, i) => (
                  <div key={i} className="box-err" style={{ fontSize: 12 }}>
                    {h.zprava} {h.reseni}
                  </div>
                ))}
              </div>
            )}
            <NahledBloku blok={blokVarianty(b.blok, varianta)} vyska={260} />
            <div className="dim" style={{ fontSize: 11.5, marginTop: 6 }}>
              Všechny varianty mají stejné porty, rámeček i značku (rozhraní určuje ideální varianta), takže v obvodu jde mezi nimi přepínat bez změny drátů: u bloku ve Vlastnostech (Varianta), nebo pro celý obvod přepínačem Modely (Ideální / Reálné / Díly).
            </div>
          </Sekce>

          <Sekce id="porty" hotovo={upl.casti.porty}>
            <table style={{ width: '100%', fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Směr</th>
                  <th>Typ</th>
                  <th>Popis</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {b.blok.porty.map((p, i) => (
                  <tr key={i}>
                    <td>
                      <Pole
                        hodnota={p.id}
                        sirka={70}
                        onZmena={(h) =>
                          uprav((x) => {
                            // přejmenování portu = přejmenování součástky „port“ ve schématu
                            const nove = h.trim().replace(/[^A-Za-z0-9_]/g, '_');
                            if (!nove || x.blok.porty.some((q, j) => j !== i && q.id === nove)) return;
                            for (const s of x.blok.vnitrek.soucastky) if (s.typ === 'port' && (s.hodnoty.nazev ?? s.ref) === x.blok.porty[i].id) s.hodnoty.nazev = nove;
                            x.blok.porty[i].id = nove;
                          })
                        }
                      />
                    </td>
                    <td>
                      <select
                        className="field"
                        value={p.smer}
                        onChange={(e) =>
                          uprav((x) => {
                            x.blok.porty[i].smer = e.target.value as Port['smer'];
                            for (const s of x.blok.vnitrek.soucastky) if (s.typ === 'port' && (s.hodnoty.nazev ?? s.ref) === x.blok.porty[i].id) s.hodnoty.smer = e.target.value;
                          })
                        }
                      >
                        {['vstup', 'vystup', 'obousmerny', 'napajeni', 'zem'].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select className="field" value={p.typ} onChange={(e) => uprav((x) => (x.blok.porty[i].typ = e.target.value as Port['typ']))}>
                        <option>analog</option>
                        <option>digital</option>
                      </select>
                    </td>
                    <td>
                      <Pole hodnota={p.popis ?? ''} mono={false} onZmena={(h) => uprav((x) => (x.blok.porty[i].popis = h || undefined))} />
                    </td>
                    <td>
                      <button
                        className="btn mal"
                        title="Odebere port i jeho značku ze schématu"
                        onClick={() =>
                          uprav((x) => {
                            const id = x.blok.porty[i].id;
                            x.blok.vnitrek.soucastky = x.blok.vnitrek.soucastky.filter((s) => !(s.typ === 'port' && (s.hodnoty.nazev ?? s.ref) === id));
                            x.blok.porty.splice(i, 1);
                          })
                        }
                        aria-label="Odebrat port"
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="dim" style={{ fontSize: 11.5, marginTop: 6 }}>
              Porty se berou ze zapojení: každá značka „Port“ ve schématu je jeden port bloku. Nový port přidáš nástrojem Port v editoru zapojení, smazáním značky port zmizí. Jméno a směr můžeš měnit tady i ve schématu (dvojklik na port).
            </div>
          </Sekce>

          <Sekce
            id="parametry"
            hotovo={upl.casti.parametry}
            akce={
              <div className="row" style={{ gap: 6 }}>
                {minule.length > 0 && (
                  <button className="btn mal" onClick={zpet} title="Vrátit poslední úpravu konceptu (Ctrl+Z)" data-testid="blok-zpet">
                    ↶ Zpět
                  </button>
                )}
                <button
                  className="btn mal"
                  disabled={!kParametrizaci.length}
                  title={kParametrizaci.length ? 'Udělá z hodnoty součástky parametr bloku jedním krokem' : 'V zapojení není součástka s hodnotou'}
                  onClick={() => {
                    const s = kParametrizaci[0];
                    const vl = vlastnostiKParametrizaci(s)[0].id;
                    setZObvodu({ ref: s.ref, vlastnost: vl, id: navrhId(s.ref, vl) });
                  }}
                  data-testid="parametr-z-obvodu"
                >
                  + parametr z obvodu
                </button>
                <button className="btn mal" onClick={() => uprav((x) => x.blok.parametry.push({ id: `P${x.blok.parametry.length + 1}`, jednotka: '', vychozi: '1' }))}>
                  + parametr
                </button>
              </div>
            }
          >
            {zObvodu && (
              <div className="karta" style={{ padding: 10, marginBottom: 10, display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }} data-testid="parametr-z-obvodu-panel">
                <label className="sloupec" style={{ gap: 2, fontSize: 11.5 }}>
                  Součástka
                  <select
                    className="field"
                    value={zObvodu.ref}
                    onChange={(e) => {
                      const s = kParametrizaci.find((x) => x.ref === e.target.value)!;
                      const vl = vlastnostiKParametrizaci(s)[0].id;
                      setZObvodu({ ref: s.ref, vlastnost: vl, id: navrhId(s.ref, vl) });
                    }}
                    data-testid="pzo-soucastka"
                  >
                    {kParametrizaci.map((s) => (
                      <option key={s.ref} value={s.ref}>
                        {s.ref} ({vlastnostiKParametrizaci(s)[0].hodnota})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sloupec" style={{ gap: 2, fontSize: 11.5 }}>
                  Vlastnost
                  <select className="field" value={zObvodu.vlastnost} onChange={(e) => setZObvodu({ ...zObvodu, vlastnost: e.target.value, id: navrhId(zObvodu.ref, e.target.value) })} data-testid="pzo-vlastnost">
                    {vlastnostiVybrane.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nazev} = {m.hodnota}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sloupec" style={{ gap: 2, fontSize: 11.5 }}>
                  ID parametru
                  <input className="field mono" style={{ width: 90 }} value={zObvodu.id} onChange={(e) => setZObvodu({ ...zObvodu, id: e.target.value })} data-testid="pzo-id" />
                </label>
                <button
                  className="btn pri mal"
                  onClick={() => {
                    try {
                      let nove = '';
                      uprav((x) => (nove = parametrizujHodnotu(x.blok.vnitrek.soucastky, x.blok.parametry, zObvodu.ref, zObvodu.vlastnost, zObvodu.id)));
                      st.hlaska(`Hodnota ${zObvodu.ref} je teď parametr {${nove}}.`, 'ok');
                      setZObvodu(undefined);
                    } catch (e) {
                      st.hlaska((e as Error).message, 'chyba');
                    }
                  }}
                  data-testid="pzo-ok"
                >
                  Parametrizovat
                </button>
                <button className="btn mal" onClick={() => setZObvodu(undefined)}>
                  Zrušit
                </button>
              </div>
            )}
            <table style={{ width: '100%', fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Výchozí</th>
                  <th>Jednotka</th>
                  <th>Odvozený výraz</th>
                  <th>Popis</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {b.blok.parametry.map((p, i) => (
                  <tr key={i}>
                    <td>
                      <Pole hodnota={p.id} sirka={60} onZmena={(h) => uprav((x) => (x.blok.parametry[i].id = h))} />
                    </td>
                    <td>
                      <Pole hodnota={p.vychozi} sirka={80} onZmena={(h) => uprav((x) => (x.blok.parametry[i].vychozi = h))} />
                    </td>
                    <td>
                      <Pole hodnota={p.jednotka} sirka={50} onZmena={(h) => uprav((x) => (x.blok.parametry[i].jednotka = h))} />
                    </td>
                    <td>
                      <Pole hodnota={p.vyraz ?? ''} sirka={110} placeholder="—" onZmena={(h) => uprav((x) => (x.blok.parametry[i].vyraz = h || undefined))} />
                    </td>
                    <td>
                      <Pole hodnota={p.popis ?? ''} mono={false} onZmena={(h) => uprav((x) => (x.blok.parametry[i].popis = h || undefined))} />
                    </td>
                    <td>
                      <button className="btn mal" onClick={() => uprav((x) => x.blok.parametry.splice(i, 1))} aria-label="Odebrat parametr">
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="dim" style={{ fontSize: 11.5, marginTop: 6 }}>
              V zapojení se parametr použije jako hodnota <span className="mono">{'{R1}'}</span>.
            </div>
          </Sekce>

          <Sekce id="vzorce" hotovo={upl.casti.vzorce} akce={<button className="btn mal" onClick={() => uprav((x) => x.blok.vzorce.push({ id: `v${x.blok.vzorce.length + 1}`, nazev: 'Nový vzorec', latex: 'x = 1', vyraz: '1' }))}>+ vzorec</button>}>
            <div className="sloupec" style={{ gap: 10 }}>
              {b.blok.vzorce.map((v, i) => {
                const chybaVyrazu = zkontrolujVyraz(v.vyraz, promenne);
                return (
                  <div key={i} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 10 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr 70px auto', gap: 6, alignItems: 'center' }}>
                      <Pole hodnota={v.id} onZmena={(h) => uprav((x) => (x.blok.vzorce[i].id = h))} placeholder="id" />
                      <Pole hodnota={v.nazev} mono={false} onZmena={(h) => uprav((x) => (x.blok.vzorce[i].nazev = h))} placeholder="název" />
                      <Pole hodnota={v.jednotka ?? ''} onZmena={(h) => uprav((x) => (x.blok.vzorce[i].jednotka = h || undefined))} placeholder="jedn." />
                      <button className="btn mal" onClick={() => uprav((x) => x.blok.vzorce.splice(i, 1))} aria-label="Odebrat vzorec">
                        ×
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
                      <div className="sloupec" style={{ gap: 2 }}>
                        <span className="lbl">LaTeX</span>
                        <Pole hodnota={v.latex} onZmena={(h) => uprav((x) => (x.blok.vzorce[i].latex = h))} />
                        <div style={{ padding: '4px 0' }}>
                          <Vzorec latex={v.latex} />
                        </div>
                      </div>
                      <div className="sloupec" style={{ gap: 2 }}>
                        <span className="lbl">Výpočet (math.js)</span>
                        <input className={`field ${chybaVyrazu ? 'chyba' : ''}`} value={v.vyraz} onChange={(e) => uprav((x) => (x.blok.vzorce[i].vyraz = e.target.value))} aria-label="Výraz" />
                        <span className={chybaVyrazu ? 'err' : 'mono muted'} style={{ fontSize: 11.5 }}>
                          {chybaVyrazu ?? `= ${fh(hodnoty[v.id], v.jednotka)} (výchozí parametry)`}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
              {navrhyPro('/blok/vzorce').map((n) => (
                <KartaNavrhu key={n.id} n={n} onVyrid={(p, u) => vyrid(n, p, u)} />
              ))}
            </div>
          </Sekce>

          <section className="karta" id="sekce-veliciny" data-testid="sekce-veliciny">
            <div className="hlava" style={{ height: 34 }}>
              <b style={{ fontWeight: 600 }}>Živé veličiny</b>
              <button className="btn mal" data-testid="pridat-velicinu" onClick={() => uprav((x) => (x.blok.veliciny ??= []).push({ id: `q${(x.blok.veliciny?.length ?? 0) + 1}`, nazev: '', vyraz: `V(${x.blok.porty[0]?.id ?? 'A'})`, jednotka: 'V' }))}>
                + veličina
              </button>
            </div>
            <div style={{ padding: 12 }} className="sloupec">
              <div className="dim" style={{ fontSize: 11.5 }}>
                Ukazují se živě na značce bloku v obvodu. Výraz: V(port), V(a, b), I(port) = proud do bloku, P(port) = V·I, parametry, vzorce a dřívější veličiny (math.js). Např. U_OUT = V(V_OUT, GND), účinnost 100 * -P(V_OUT) / P(V_IN) s jednotkou %. Barva: oranžově / červeně pod nebo nad mezí.
              </div>
              {(b.blok.veliciny ?? []).map((v, i) => {
                const pr = (barva: 'warn' | 'err') => v.prahy?.find((q) => q.barva === barva);
                const nastavPrah = (barva: 'warn' | 'err', kdyz: 'pod' | 'nad' | '', mez: string) =>
                  uprav((x) => {
                    const q = x.blok.veliciny![i];
                    const ost = (q.prahy ?? []).filter((r) => r.barva !== barva);
                    const m = Number(mez.replace(',', '.'));
                    q.prahy = kdyz && mez.trim() && Number.isFinite(m) ? [...ost, { kdyz, mez: m, barva }] : ost;
                    if (!q.prahy.length) delete q.prahy;
                  });
                return (
                  <div key={i} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }} data-testid={`velicina-${i}`}>
                    <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr 60px auto', gap: 6, alignItems: 'center' }}>
                      <Pole hodnota={v.id} onZmena={(h) => uprav((x) => (x.blok.veliciny![i].id = h.replace(/[^A-Za-z0-9_]/g, '_')))} placeholder="id" />
                      <Pole hodnota={v.nazev ?? ''} onZmena={(h) => uprav((x) => (x.blok.veliciny![i].nazev = h || undefined))} placeholder="popisek na značce" />
                      <Pole hodnota={v.jednotka ?? ''} onZmena={(h) => uprav((x) => (x.blok.veliciny![i].jednotka = h || undefined))} placeholder="jedn." />
                      <button className="btn mal" onClick={() => uprav((x) => x.blok.veliciny!.splice(i, 1))} aria-label="Odebrat veličinu">
                        ×
                      </button>
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <Pole hodnota={v.vyraz} onZmena={(h) => uprav((x) => (x.blok.veliciny![i].vyraz = h))} placeholder="výraz" test={`vyraz-veliciny-${i}`} />
                    </div>
                    <div className="radek" style={{ marginTop: 6, gap: 6, flexWrap: 'wrap', fontSize: 11.5 }}>
                      {(['warn', 'err'] as const).map((barva) => (
                        <span key={barva} className="radek" style={{ gap: 4 }}>
                          <span className={barva}>{barva === 'warn' ? 'oranžově' : 'červeně'}</span>
                          <select className="field" value={pr(barva)?.kdyz ?? ''} onChange={(e) => nastavPrah(barva, e.target.value as 'pod' | 'nad' | '', String(pr(barva)?.mez ?? 0))} aria-label={`Práh ${barva}`}>
                            <option value="">nikdy</option>
                            <option value="pod">pod</option>
                            <option value="nad">nad</option>
                          </select>
                          {pr(barva) && <input className="field mono" style={{ width: 60 }} defaultValue={String(pr(barva)!.mez)} onBlur={(e) => nastavPrah(barva, pr(barva)!.kdyz, e.target.value)} aria-label={`Mez ${barva}`} />}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <Sekce
            id="charakteristiky"
            hotovo={upl.casti.charakteristiky}
            akce={
              <button className="btn mal" onClick={() => uprav((x) => x.blok.charakteristiky.push({ id: `ch${x.blok.charakteristiky.length + 1}`, nazev: 'Frekvenční charakteristika', druh: 'ac', vstup: porty[0], vystup: porty[1] ?? porty[0], zem: b.blok.porty.find((p) => p.smer === 'zem')?.id, od: '10', do: '1Meg', bodu: 100 }))}>
                + charakteristika
              </button>
            }
          >
            <table style={{ width: '100%', fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>Název</th>
                  <th>Druh</th>
                  <th>Vstup</th>
                  <th>Výstup</th>
                  <th>Od</th>
                  <th>Do</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {b.blok.charakteristiky.map((c, i) => (
                  <tr key={i}>
                    <td>
                      <Pole hodnota={c.nazev} mono={false} onZmena={(h) => uprav((x) => (x.blok.charakteristiky[i].nazev = h))} />
                    </td>
                    <td>
                      <select className="field" value={c.druh} onChange={(e) => uprav((x) => (x.blok.charakteristiky[i].druh = e.target.value as Charakteristika['druh']))}>
                        <option value="ac">AC</option>
                        <option value="tran">přechodová</option>
                        <option value="dc_zatez">zatěžovací</option>
                        <option value="dc_prevod">převodní</option>
                      </select>
                    </td>
                    <td>
                      <select className="field" value={c.vstup ?? ''} onChange={(e) => uprav((x) => (x.blok.charakteristiky[i].vstup = e.target.value))}>
                        {porty.map((p) => (
                          <option key={p}>{p}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select className="field" value={c.vystup} onChange={(e) => uprav((x) => (x.blok.charakteristiky[i].vystup = e.target.value))}>
                        {porty.map((p) => (
                          <option key={p}>{p}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Pole hodnota={c.od} sirka={60} onZmena={(h) => uprav((x) => (x.blok.charakteristiky[i].od = h))} />
                    </td>
                    <td>
                      <Pole hodnota={c.do} sirka={60} onZmena={(h) => uprav((x) => (x.blok.charakteristiky[i].do = h))} />
                    </td>
                    <td>
                      <button className="btn mal" onClick={() => uprav((x) => x.blok.charakteristiky.splice(i, 1))} aria-label="Odebrat">
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Sekce>

          <Sekce
            id="testy"
            hotovo={upl.casti.testy}
            akce={
              <button
                className="btn mal"
                onClick={() =>
                  uprav((x) =>
                    x.testy.push({ id: `t${x.testy.length + 1}`, vzorec: x.blok.vzorce[0]?.id ?? '', mereni: { typ: 'prenos_dc', vstup: porty[0], vystup: porty[1] ?? porty[0], zem: b.blok.porty.find((p) => p.smer === 'zem')?.id ?? 'GND' }, sady: [{}] }),
                  )
                }
              >
                + test
              </button>
            }
          >
            <div className="sloupec" style={{ gap: 8 }}>
              {b.testy.map((t, i) => (
                <TestRadek key={i} t={t} porty={porty} vzorce={b.blok.vzorce.map((v) => v.id)} vysledky={vysledkyTestu?.filter((v) => v.test === t.id)} onZmena={(nt) => uprav((x) => (x.testy[i] = nt))} onSmazat={() => uprav((x) => x.testy.splice(i, 1))} />
              ))}
              {navrhyPro('/testy').map((n) => (
                <KartaNavrhu key={n.id} n={n} onVyrid={(p, u) => vyrid(n, p, u)} />
              ))}
              {vysledkyTestu && (
                <div className={vysledkyTestu.every((v) => v.ok) ? 'ok' : 'err'} data-testid="vysledek-testu">
                  {vysledkyTestu.filter((v) => v.ok).length} / {vysledkyTestu.length} testů prošlo
                </div>
              )}
            </div>
          </Sekce>

          <Sekce id="poznamky" hotovo={upl.casti.poznamky}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <textarea className="field" rows={8} value={b.poznamky} onChange={(e) => uprav((x) => (x.poznamky = e.target.value))} aria-label="Poznámky (Markdown)" />
              <div className="karta" style={{ padding: 8, background: 'var(--panel)' }}>
                <Markdown text={b.poznamky || '_prázdné_'} />
              </div>
            </div>
            {navrhyPro('/poznamky').map((n) => (
              <div key={n.id} style={{ marginTop: 8 }}>
                <KartaNavrhu n={n} onVyrid={(p, u) => vyrid(n, p, u)} />
              </div>
            ))}
          </Sekce>

          <Sekce id="provedeni" hotovo={upl.casti.provedeni}>
            <table style={{ width: '100%', fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th>Součástka</th>
                  <th>Díl z katalogu</th>
                </tr>
              </thead>
              <tbody>
                {b.blok.vnitrek.soucastky
                  .filter((s) => s.typ !== 'port' && s.typ !== 'zem')
                  .map((s) => {
                    const dil = b.blok.provedeni?.dily.find((d) => d.ref === s.ref)?.dil ?? '';
                    return (
                      <tr key={s.ref}>
                        <td className="mono">
                          {s.ref} <span className="dim">{s.typ}</span>
                        </td>
                        <td>
                          <Pole
                            hodnota={dil}
                            placeholder="id dílu, např. r-0207-1pct"
                            onZmena={(h) =>
                              uprav((x) => {
                                const p = (x.blok.provedeni = x.blok.provedeni ?? { dily: [] });
                                p.dily = p.dily.filter((d) => d.ref !== s.ref);
                                if (h) p.dily.push({ ref: s.ref, dil: h });
                              })
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
            <div style={{ marginTop: 8 }}>
              <Pole hodnota={b.blok.provedeni?.poznamka ?? ''} mono={false} placeholder="Poznámka k provedení" onZmena={(h) => uprav((x) => ((x.blok.provedeni = x.blok.provedeni ?? { dily: [] }).poznamka = h || undefined))} />
            </div>
          </Sekce>
        </div>
      </div>

      {/* spolupráce */}
      <aside style={{ width: 340, flexShrink: 0, background: 'var(--panel)', borderLeft: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', minHeight: 0 }} aria-label="Spolupráce s Claudem">
        <div className="hlava">
          <span className="lbl">Spolupráce · Claude</span>
          <span className="stitek claude">{cekajici.length} návrhů</span>
        </div>
        <div className="scroll" style={{ flex: 1, padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="sloupec">
            <span className="lbl">Požadavek pro Clauda</span>
            <textarea className="field" rows={3} value={pozadavek} onChange={(e) => setPozadavek(e.target.value)} placeholder="Např. doplň vzorec pro výstupní odpor a ověř ho simulací." data-testid="pozadavek" />
            <div className="radek">
              <select className="field" value={akcePoz} onChange={(e) => setAkcePoz(e.target.value as typeof akcePoz)} aria-label="Druh požadavku">
                <option value="doplnit">doplnit</option>
                <option value="zkontrolovat">zkontrolovat</option>
                <option value="navrhnout-dily">navrhnout díly</option>
                <option value="jine">jiné</option>
              </select>
              <button
                className="btn claude"
                disabled={!pozadavek.trim()}
                onClick={async () => {
                  await api.pridejPozadavek(id, pozadavek.trim(), akcePoz);
                  setPozadavek('');
                  setDetail(await api.detailBloku(id));
                  st.hlaska('Požadavek uložen. Claude ho uvidí přes MCP nástroj „pozadavky“.', 'ok');
                }}
              >
                Odeslat
              </button>
            </div>
            <div className="dim" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
              Claude Code pracuje se stejnou složkou. Připojení: <span className="mono">claude mcp add nics -- node dist/mcp/server.mjs --prostor &lt;složka&gt;</span>
            </div>
          </div>
          {pozadavky.length > 0 && (
            <div className="sloupec">
              <span className="lbl">Otevřené požadavky</span>
              {pozadavky.map((p) => (
                <div key={p.id} className="karta" style={{ padding: 8, fontSize: 12.5 }}>
                  {p.text}
                  <div className="dim" style={{ fontSize: 11 }}>
                    {p.akce} · {new Date(p.vytvoreno).toLocaleString('cs-CZ')}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="sloupec">
            <span className="lbl">Čekající návrhy</span>
            {cekajici.length === 0 && <div className="dim">Žádné.</div>}
            {cekajici.map((n) => (
              <KartaNavrhu key={n.id} n={n} onVyrid={(p, u) => vyrid(n, p, u)} />
            ))}
          </div>
          <div className="sloupec">
            <span className="lbl">Historie</span>
            {[...detail.historie]
              .reverse()
              .slice(0, 20)
              .map((h, i) => (
                <div key={i} style={{ fontSize: 12 }}>
                  <span className={h.autor === 'Claude' ? 'stitek claude' : 'stitek'}>{h.autor}</span> {h.akce} {h.cesta && <span className="mono dim">{h.cesta}</span>} {h.popis && <span className="muted">– {h.popis}</span>}
                  <div className="dim" style={{ fontSize: 10.5 }}>
                    {new Date(h.cas).toLocaleString('cs-CZ')}
                  </div>
                </div>
              ))}
          </div>
        </div>
      </aside>

      {vydat && (
        <Dialog
          titulek="Vydat novou verzi"
          pole={[{ id: 'zmeny', popis: 'Co se změnilo (povinné)', vychozi: '', viceRadku: true, napoveda: 'Před vydáním se spustí všechny testy. Vydaná verze je jen pro čtení, obvody si drží svou verzi.' }]}
          ok="Vydat"
          onZrusit={() => setVydat(false)}
          onOk={async (h) => {
            setVydat(false);
            if (zmeneno) await uloz(true);
            setPrace('testuji');
            try {
              const r = await api.vydejVerzi(id, h.zmeny.trim());
              setTesty(r.vysledky);
              if (r.chyba) st.hlaska(r.chyba, 'chyba');
              else st.hlaska(`Vydána verze v${r.balik!.blok.verze}.`, 'ok');
              await st.obnovBloky();
              await st.obnovPrehled();
              await nacti();
            } finally {
              setPrace('');
            }
          }}
        />
      )}
    </div>
  );
}

const TYPY_MERENI: Record<Mereni['typ'], string> = {
  prenos_dc: 'přenos DC',
  r_vystup: 'výstupní odpor',
  r_vstup: 'vstupní odpor',
  prenos_ac: 'přenos AC',
  faze_ac: 'fáze AC',
  f_3db: 'mezní kmitočet',
  napeti_op: 'napětí uzlu',
};

function TestRadek({ t, porty, vzorce, vysledky, onZmena, onSmazat }: { t: TestBloku; porty: string[]; vzorce: string[]; vysledky?: VysledekTestu[]; onZmena: (t: TestBloku) => void; onSmazat: () => void }) {
  const [sady, setSady] = useState(JSON.stringify(t.sady));
  const [chyba, setChyba] = useState(false);
  useEffect(() => setSady(JSON.stringify(t.sady)), [t.sady]);
  const m = t.mereni as Extract<Mereni, { vstup: string }>;
  const ok = vysledky?.length ? vysledky.every((v) => v.ok) : undefined;
  return (
    <div style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
      <div className="radek" style={{ flexWrap: 'wrap' }}>
        <span className={ok === undefined ? 'dim' : ok ? 'ok' : 'err'}>{ok === undefined ? '○' : ok ? '✓' : '✗'}</span>
        <Pole hodnota={t.id} sirka={70} onZmena={(h) => onZmena({ ...t, id: h })} />
        <span className="dim">ověřuje</span>
        <select className="field" value={t.vzorec} onChange={(e) => onZmena({ ...t, vzorec: e.target.value })} aria-label="Vzorec">
          {vzorce.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <span className="dim">měřením</span>
        <select className="field" value={t.mereni.typ} onChange={(e) => onZmena({ ...t, mereni: { ...(t.mereni as object), typ: e.target.value } as Mereni })} aria-label="Měření">
          {Object.entries(TYPY_MERENI).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {'vstup' in t.mereni && (
          <>
            <select className="field" value={m.vstup} onChange={(e) => onZmena({ ...t, mereni: { ...m, vstup: e.target.value } })} aria-label="Vstup">
              {porty.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            →
            <select className="field" value={m.vystup} onChange={(e) => onZmena({ ...t, mereni: { ...m, vystup: e.target.value } })} aria-label="Výstup">
              {porty.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </>
        )}
        {(t.mereni.typ === 'prenos_ac' || t.mereni.typ === 'faze_ac') && <Pole hodnota={t.mereni.frekvence} sirka={80} placeholder="f" onZmena={(h) => onZmena({ ...t, mereni: { ...(t.mereni as Extract<Mereni, { frekvence: string }>), frekvence: h } })} />}
        <button className="btn mal" onClick={onSmazat} style={{ marginLeft: 'auto' }} aria-label="Odebrat test">
          ×
        </button>
      </div>
      <div className="radek" style={{ marginTop: 4 }}>
        <span className="lbl">Sady</span>
        <input
          className={`field ${chyba ? 'chyba' : ''}`}
          style={{ flex: 1 }}
          value={sady}
          onChange={(e) => {
            setSady(e.target.value);
            try {
              const v = JSON.parse(e.target.value);
              if (!Array.isArray(v)) throw new Error();
              setChyba(false);
              onZmena({ ...t, sady: v });
            } catch {
              setChyba(true);
            }
          }}
          aria-label="Sady parametrů (JSON)"
        />
        <span className="lbl">Tol.</span>
        <Pole hodnota={String(t.tolerance ?? 1e-3)} sirka={60} onZmena={(h) => onZmena({ ...t, tolerance: Number(h) || undefined })} />
      </div>
      {vysledky?.map((v, i) => (
        <div key={i} className="mono" style={{ fontSize: 11, color: v.ok ? 'var(--muted)' : 'var(--err)' }}>
          {Object.entries(v.sada).map(([k, x]) => `${k}=${x}`).join(' ') || 'výchozí'}: vzorec {fh(v.ocekavano)} · ngspice {fh(v.zmereno)}
          {v.chyba ? ` · ${v.chyba}` : ''}
        </div>
      ))}
    </div>
  );
}
