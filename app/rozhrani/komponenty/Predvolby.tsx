/**
 * Předvolby: motivy vzhledu (4 vestavěné + vlastní JSON), písmo, hustota, animace proudu,
 * podklad plátna, autor, ngspice, TME.
 */
import { useEffect, useState } from 'react';
import { api, type InfoMcp } from '../api';
import { useStav } from '../stav';
import type { Predvolby } from '../../sluzby/sluzby';
import { VYCHOZI_ZOBRAZENI_SOUCASTKY } from '../../jadro/model';
import { SKUPINY_PASU, poradiPasu, soucastkyPasu } from '../pas';
import { SOUCASTKY, definice } from '../../jadro/soucastky';
import { NastaveniAktualizaci } from './Aktualizace';
import { NastaveniCloudu } from './Cloud';

const MOTIVY = [
  { id: 'papir', nazev: 'Laboratorní papír', popis: 'Světlý · milimetrový papír a inkoust' },
  { id: 'osciloskop', nazev: 'Osciloskop', popis: 'Tmavý · barvy stop jako na obrazovce' },
  { id: 'blueprint', nazev: 'Blueprint', popis: 'Modrý technický výkres' },
  { id: 'grafit', nazev: 'Grafit', popis: 'Neutrální tmavý · jantarový akcent' },
];

const TOKENY = ['bg', 'chrome', 'panel', 'panel2', 'line', 'line2', 'text', 'muted', 'dim', 'accent', 'accent-ink', 'accent-soft', 'canvas', 'grid', 'grid-major', 'ink', 'wire0', 'vpos', 'vneg', 'current', 'ok', 'warn', 'warn-bg', 'err', 'sym', 'claude', 'claude-soft', 'font-ui', 'font-mono'];

function NahledMotivu({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 200 110" width="100%" height={110} className={`t-${id}`} aria-hidden="true" style={{ display: 'block' }}>
      <rect width={200} height={110} style={{ fill: 'var(--canvas)' }} />
      {Array.from({ length: 20 }, (_, i) => (
        <path key={i} d={`M${i * 10} 0v110`} style={{ stroke: i % 10 ? 'var(--grid)' : 'var(--grid-major)' }} />
      ))}
      {Array.from({ length: 11 }, (_, i) => (
        <path key={`y${i}`} d={`M0 ${i * 10}h200`} style={{ stroke: i % 10 ? 'var(--grid)' : 'var(--grid-major)' }} />
      ))}
      <rect width={200} height={14} style={{ fill: 'var(--chrome)' }} />
      <path d="M30 80V40h50" style={{ stroke: 'var(--vpos)' }} strokeWidth={2.5} fill="none" />
      <path d="M120 40h50v40" style={{ stroke: 'color-mix(in srgb, var(--vpos) 45%, var(--wire0))' }} strokeWidth={2.5} fill="none" />
      <path d="M30 80v15h140v-15" style={{ stroke: 'var(--wire0)' }} strokeWidth={2.5} fill="none" />
      <rect x={80} y={30} width={40} height={20} style={{ fill: 'var(--sym)', stroke: 'var(--ink)' }} strokeWidth={1.6} />
      <circle cx={30} cy={80} r={10} style={{ fill: 'var(--sym)', stroke: 'var(--ink)' }} strokeWidth={1.6} />
      <path d="M40 40h30" style={{ stroke: 'var(--current)' }} strokeWidth={3} strokeDasharray="1.5 8" strokeLinecap="round" />
      <rect x={6} y={3} width={40} height={8} rx={1} style={{ fill: 'var(--accent)' }} />
    </svg>
  );
}

export function PredvolbyObrazovka() {
  const st = useStav();
  const p = st.predvolby!;
  const [vlastni, setVlastni] = useState('');
  const [chyba, setChyba] = useState<string>();
  const zmen = (z: Partial<Predvolby>) => st.ulozPredvolby(z).catch((e) => st.hlaska((e as Error).message, 'chyba'));
  const seg = <K extends keyof Predvolby>(k: K, volby: Array<[Predvolby[K], string]>) => (
    <div className="seg">
      {volby.map(([h, n]) => (
        <button key={String(h)} className={p[k] === h ? 'on' : ''} onClick={() => zmen({ [k]: h } as Partial<Predvolby>)}>
          {n}
        </button>
      ))}
    </div>
  );
  const Radek = ({ nazev, popis, children }: { nazev: string; popis?: string; children: React.ReactNode }) => (
    <div className="radek" style={{ justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
      <div>
        <div style={{ fontWeight: 600 }}>{nazev}</div>
        {popis && <div className="muted" style={{ fontSize: 12 }}>{popis}</div>}
      </div>
      {children}
    </div>
  );
  return (
    <div className="scroll" style={{ flex: 1 }}>
      <div style={{ maxWidth: 980, margin: '0 auto', padding: '18px 24px' }}>
        <div className="radek" style={{ justifyContent: 'space-between' }}>
          <h1 style={{ fontSize: 20, margin: 0 }}>Předvolby</h1>
          <span className="mono dim">Ctrl ,</span>
        </div>
        <h2 className="lbl" style={{ marginTop: 18 }}>
          Vzhled a motivy
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Motiv mění barvy, písmo i vzhled plátna. Vlastní motiv je JSON se stejnými tokeny (barvami), změna se projeví hned.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 12 }}>
          {MOTIVY.map((m) => (
            <button key={m.id} className="karta" style={{ padding: 0, overflow: 'hidden', cursor: 'pointer', textAlign: 'left', borderColor: p.motiv === m.id ? 'var(--accent)' : undefined, boxShadow: p.motiv === m.id ? '0 0 0 2px var(--accent)' : undefined, color: 'var(--text)' }} onClick={() => zmen({ motiv: m.id })} data-testid={`motiv-${m.id}`} aria-pressed={p.motiv === m.id}>
              <NahledMotivu id={m.id} />
              <div style={{ padding: '8px 10px' }}>
                <b style={{ fontWeight: 600 }}>{m.nazev}</b>
                <div className="muted" style={{ fontSize: 11.5 }}>
                  {m.popis}
                </div>
              </div>
            </button>
          ))}
        </div>
        {p.vlastniMotivy.length > 0 && (
          <div className="radek" style={{ marginTop: 10, flexWrap: 'wrap' }}>
            <span className="lbl">Vlastní</span>
            {p.vlastniMotivy.map((m) => (
              <span key={m.id} className="radek" style={{ gap: 2 }}>
                <button className={`btn ${p.motiv === m.id ? 'pri' : ''}`} onClick={() => zmen({ motiv: m.id })}>
                  {m.nazev}
                </button>
                <button className="btn mal" aria-label={`Smazat ${m.nazev}`} onClick={() => zmen({ vlastniMotivy: p.vlastniMotivy.filter((x) => x.id !== m.id), motiv: p.motiv === m.id ? 'papir' : p.motiv })}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer' }}>Vlastní motiv (JSON)</summary>
          <p className="muted" style={{ fontSize: 12 }}>
            Tokeny: <span className="mono">{TOKENY.join(', ')}</span>. Chybějící se vezmou z Laboratorního papíru.
          </p>
          <textarea className="field" rows={6} style={{ width: '100%' }} value={vlastni} onChange={(e) => setVlastni(e.target.value)} placeholder={'{ "nazev": "Můj motiv", "tokeny": { "bg": "#ffffff", "accent": "#aa0000" } }'} aria-label="Vlastní motiv JSON" />
          {chyba && <div className="err">{chyba}</div>}
          <button
            className="btn"
            style={{ marginTop: 6 }}
            onClick={() => {
              try {
                const j = JSON.parse(vlastni) as { nazev?: string; tokeny?: Record<string, string> };
                if (!j.tokeny || typeof j.tokeny !== 'object') throw new Error('Chybí objekt „tokeny“.');
                const nezname = Object.keys(j.tokeny).filter((k) => !TOKENY.includes(k.replace(/^--/, '')));
                if (nezname.length) throw new Error(`Neznámé tokeny: ${nezname.join(', ')}`);
                const id = `vlastni-${Date.now().toString(36)}`;
                zmen({ vlastniMotivy: [...p.vlastniMotivy, { id, nazev: j.nazev ?? 'Vlastní motiv', tokeny: j.tokeny }], motiv: id });
                setChyba(undefined);
                setVlastni('');
              } catch (e) {
                setChyba((e as Error).message);
              }
            }}
          >
            Načíst motiv
          </button>
        </details>

        <h2 className="lbl" style={{ marginTop: 22 }}>
          Úpravy nad motivem
        </h2>
        <Radek nazev="Velikost písma" popis="Hodnoty a jednotky jsou vždy neproporcionálním písmem.">
          {seg('pismo', [
            [12, 'Malé'],
            [13, 'Střední'],
            [14.5, 'Velké'],
            [16, 'Největší'],
          ])}
        </Radek>
        <Radek nazev="Zoom rozhraní" popis="Zvětší celé okno: texty, ikony, panely i plátno. Zkratky Ctrl + a Ctrl −, Ctrl 0 vrátí 100 %.">
          <div className="seg" data-testid="zoom-rozhrani">
            {[0.9, 1, 1.1, 1.2, 1.3, 1.5].map((z) => (
              <button key={z} className={Math.abs((p.zoomRozhrani ?? 1) - z) < 0.01 ? 'on' : ''} onClick={() => zmen({ zoomRozhrani: z })}>
                {Math.round(z * 100)} %
              </button>
            ))}
          </div>
        </Radek>
        <Radek nazev="Velikost ikon" popis="Ikony a popisky v horním pásu nástrojů.">
          {seg('velikostIkon', [
            ['male', 'Malé'],
            ['stredni', 'Střední'],
            ['velke', 'Velké'],
          ])}
        </Radek>
        <Radek nazev="Hustota rozhraní" popis="Kompaktní = víc místa pro plátno.">
          {seg('hustota', [
            ['kompaktni', 'Kompaktní'],
            ['normalni', 'Normální'],
          ])}
        </Radek>
        <Radek nazev="Animace proudu" popis="Tečky na vodičích, rychlost ∝ velikost proudu.">
          {seg('animaceProudu', [
            [true, 'Zapnuto'],
            [false, 'Vypnuto'],
          ])}
        </Radek>
        <Radek nazev="Plátno" popis="Podklad pod schématem.">
          {seg('podklad', [
            ['milimetrovy', 'Milimetrový papír'],
            ['tecky', 'Tečky'],
            ['prazdny', 'Čisté'],
          ])}
        </Radek>

        <EditorPasu p={p} zmen={zmen} />

        <h2 className="lbl" style={{ marginTop: 22 }}>
          Popisky ve schématu
        </h2>
        <Radek nazev="U součástek ukazovat" popis="Výchozí pro všechny součástky. U jednotlivé součástky to změníš ve Vlastnostech.">
          <div className="radek" style={{ gap: 12 }} data-testid="predvolby-popisky">
            {(
              [
                ['nazev', 'Označení'],
                ['hodnota', 'Hodnota'],
                ['proud', 'Proud'],
                ['napeti', 'Napětí'],
              ] as const
            ).map(([k, n]) => {
              const akt = { ...VYCHOZI_ZOBRAZENI_SOUCASTKY, ...(p.zobrazeniSoucastek ?? {}) };
              return (
                <label key={k} className="radek" style={{ gap: 4, cursor: 'pointer' }}>
                  <input type="checkbox" checked={akt[k]} onChange={(e) => zmen({ zobrazeniSoucastek: { ...akt, [k]: e.target.checked } })} data-testid={`predvolba-zobrazit-${k}`} />
                  {n}
                </label>
              );
            })}
          </div>
        </Radek>
        <Radek nazev="Spojnice popisku uzlu" popis="Čára od tečky uzlu k odtaženému popisku. U jednotlivého popisku jde změnit.">
          {seg('spojniceNavesti', [
            ['vzdy', 'Vždy'],
            ['vyber', 'Při výběru'],
            ['nikdy', 'Nikdy'],
          ])}
        </Radek>

        <h2 className="lbl" style={{ marginTop: 22 }}>
          Knihovna, simulace a obchody
        </h2>
        <Radek nazev="Pracovní prostor" popis="Složka s obvody, bloky a katalogem.">
          <div className="radek">
            <span className="mono" style={{ fontSize: 12 }}>
              {p.pracovniProstor ?? '—'}
            </span>
            <button className="btn" onClick={() => st.ulozPredvolby({ pracovniProstor: undefined }).then(() => st.set({ prehled: undefined, obvod: undefined, obrazovka: { typ: 'domov' } }))}>
              Změnit…
            </button>
          </div>
        </Radek>
        <Radek nazev="Autor" popis="Zapisuje se do historie bloků (vedle návrhů od Clauda).">
          <input className="field" defaultValue={p.autor} onBlur={(e) => e.target.value.trim() && zmen({ autor: e.target.value.trim() })} aria-label="Autor" />
        </Radek>
        <Radek nazev="Knihovna ngspice" popis={`Prázdné = přibalená nebo systémová. Načteno: ${(st.info?.ngspice as { cesta?: string } | undefined)?.cesta ?? '?'}`}>
          <input className="field" style={{ width: 320 }} defaultValue={p.ngspiceCesta ?? ''} placeholder="např. C:\\ngspice\\bin\\ngspice.dll" onBlur={(e) => zmen({ ngspiceCesta: e.target.value.trim() || undefined })} aria-label="Cesta k ngspice" />
        </Radek>
        <ClaudeMcp p={p} zmen={zmen} />
        <NastaveniCloudu />
        <Radek nazev="Aktualizace aplikace" popis="Nová verze se stáhne a nainstaluje přímo z programu, bez ručního stahování instalátoru. Když vyjde, ukáže se vpravo nahoře.">
          <NastaveniAktualizaci zapnuto={p.aktualizaceAuto !== false} zmen={(v) => zmen({ aktualizaceAuto: v })} />
        </Radek>
        <Radek nazev="TME API" popis="Token a tajemství z účtu TME (Můj účet → API). Ukládá se jen lokálně. Neověřeno proti skutečnému API.">
          <div className="radek">
            <input className="field" placeholder="token" defaultValue={(p as Predvolby & { maTmeToken?: boolean }).maTmeToken ? '••••••' : ''} onBlur={(e) => e.target.value && e.target.value !== '••••••' && zmen({ tmeToken: e.target.value })} aria-label="TME token" />
            <input className="field" placeholder="tajemství" type="password" onBlur={(e) => e.target.value && zmen({ tmeTajemstvi: e.target.value })} aria-label="TME tajemství" />
          </div>
        </Radek>
        <div className="radek" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => zmen({ motiv: 'papir', pismo: 13, hustota: 'normalni', animaceProudu: true, podklad: 'milimetrovy', zoomRozhrani: 1, velikostIkon: 'stredni', rozlozeni: {}, pasNastroju: [] })}>
            Obnovit výchozí vzhled
          </button>
          <button className="btn pri" onClick={() => st.navigace(st.obvod ? { typ: 'editor' } : { typ: 'domov' })}>
            Hotovo
          </button>
        </div>
      </div>
    </div>
  );
}

function Radek({ nazev, popis, children }: { nazev: string; popis?: string; children: React.ReactNode }) {
  return (
    <div className="radek" style={{ justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--line)', gap: 16 }}>
      <div style={{ maxWidth: 520 }}>
        <div style={{ fontWeight: 600 }}>{nazev}</div>
        {popis && <div className="muted" style={{ fontSize: 12 }}>{popis}</div>}
      </div>
      {children}
    </div>
  );
}

/** Živé ovládání aplikace Claudem: zapnutí, port, stav a příkaz pro Claude Code. */
function ClaudeMcp({ p, zmen }: { p: Predvolby; zmen: (z: Partial<Predvolby>) => void | Promise<void> }) {
  const [info, setInfo] = useState<InfoMcp>();
  const nics = window.nics;
  useEffect(() => {
    nics?.mcpInfo?.().then(setInfo, () => undefined);
  }, [nics]);
  if (!nics?.mcpInfo) {
    return (
      <Radek nazev="Claude (živé ovládání)" popis="Jen v desktopové aplikaci.">
        <span className="dim">—</span>
      </Radek>
    );
  }
  const port = info?.port ?? p.mcpPort ?? 5181;
  const prikaz = `claude mcp add --transport http nics-zivy http://127.0.0.1:${port}/mcp`;
  const restart = async (z: Partial<Predvolby>) => {
    await zmen(z);
    setInfo(await nics.mcpRestart?.());
  };
  return (
    <Radek
      nazev="Claude (živé ovládání)"
      popis="Claude přes MCP vidí, co máš otevřené (i neuložené), kreslí do schématu, mění hodnoty, spouští simulace a dělá snímky okna. Jeho úpravy jdou vrátit Ctrl+Z. Server poslouchá jen na tomto počítači (127.0.0.1)."
    >
      <div className="sloupec" style={{ gap: 6, alignItems: 'flex-end' }} data-testid="mcp-zivy">
        <div className="radek">
          <div className="seg">
            <button className={p.mcpZivy !== false ? 'on' : ''} onClick={() => restart({ mcpZivy: true })}>
              Zapnuto
            </button>
            <button className={p.mcpZivy === false ? 'on' : ''} onClick={() => restart({ mcpZivy: false })}>
              Vypnuto
            </button>
          </div>
          <input className="field mono" style={{ width: 70 }} defaultValue={String(p.mcpPort ?? 5181)} aria-label="Port MCP" onBlur={(e) => Number(e.target.value) > 0 && Number(e.target.value) !== p.mcpPort && restart({ mcpPort: Number(e.target.value) })} />
        </div>
        <span className="mono" style={{ fontSize: 11.5 }}>
          {info?.bezi ? `běží · http://127.0.0.1:${port}/mcp` : info?.chyba ? `nespuštěno: ${info.chyba}` : 'vypnuto'}
        </span>
        {info?.bezi && (
          <div className="radek">
            <code className="mono" style={{ fontSize: 11, background: 'var(--panel2)', padding: '2px 6px', userSelect: 'all' }}>
              {prikaz}
            </code>
            <button className="btn mal" onClick={() => navigator.clipboard?.writeText(prikaz)}>
              Kopírovat
            </button>
          </div>
        )}
        {info?.bezi && <PripojitClauda port={port} />}
      </div>
    </Radek>
  );
}

/** Chyba 64: Claude na jiném počítači – `.mcp.json` v prostoru a krátký návod. */
function PripojitClauda({ port }: { port: number }) {
  const [stav, setStav] = useState<string>();
  return (
    <div className="sloupec" style={{ gap: 4, alignItems: 'flex-end', maxWidth: 460 }} data-testid="pripojit-clauda">
      <button
        className="btn mal pri"
        onClick={async () => {
          try {
            const r = await api.pripojClauda(port);
            await navigator.clipboard?.writeText(r.prikaz).catch(() => undefined);
            setStav(`Zapsáno ${r.soubor}, příkaz je ve schránce.`);
          } catch (e) {
            setStav((e as Error).message);
          }
        }}
      >
        Připojit Clauda na tomto počítači
      </button>
      {stav && <span className="mono" style={{ fontSize: 11 }} data-testid="pripojit-clauda-stav">{stav}</span>}
      <span className="dim" style={{ fontSize: 11.5, textAlign: 'right' }}>
        Na každém počítači musí běžet tahle aplikace. Tlačítko zapíše do pracovního prostoru soubor .mcp.json (s Google Diskem se dostane i na ostatní počítače): Claude Code spuštěný ve složce prostoru se pak připojí sám. Jinde stačí vložit zkopírovaný příkaz do terminálu. Server zůstává jen na 127.0.0.1, do sítě se nevystavuje.
      </span>
    </div>
  );
}

/** Úprava pásu nástrojů: pořadí a viditelnost skupin, součástky ve skupině Součástky. */
function EditorPasu({ p, zmen }: { p: Predvolby; zmen: (z: Partial<Predvolby>) => void | Promise<void> }) {
  const poradi = poradiPasu(p.pasNastroju);
  const vsechny = [...poradi, ...SKUPINY_PASU.map((x) => x.id).filter((id) => !poradi.includes(id))];
  const souc = soucastkyPasu(p.soucastkyPasu, (t) => !!SOUCASTKY[t]);
  const [pridat, setPridat] = useState('');
  const posun = <T,>(a: T[], i: number, d: number) => {
    const b = [...a];
    const j = i + d;
    if (j < 0 || j >= b.length) return b;
    [b[i], b[j]] = [b[j], b[i]];
    return b;
  };
  return (
    <div id="predvolby-pas" data-testid="editor-pasu">
      <h2 className="lbl" style={{ marginTop: 22 }}>
        Pás nástrojů
      </h2>
      <p className="muted" style={{ marginTop: 0, fontSize: 12 }}>
        Které skupiny jsou v horním pásu editoru a v jakém pořadí, a které součástky jsou ve skupině Součástky. Sem vede i pravý klik na pás.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 18 }}>
        <div className="sloupec" style={{ gap: 2 }}>
          <div className="lbl">Skupiny</div>
          {vsechny.map((id) => {
            const sk = SKUPINY_PASU.find((x) => x.id === id)!;
            const zap = poradi.includes(id);
            const i = poradi.indexOf(id);
            return (
              <div key={id} className="radek" style={{ gap: 6, padding: '3px 0', borderBottom: '1px solid var(--line)' }} data-testid={`pas-skupina-${id}`}>
                <input type="checkbox" checked={zap} disabled={sk.povinna} onChange={(e) => zmen({ pasNastroju: e.target.checked ? [...poradi, id] : poradi.filter((x) => x !== id) })} aria-label={`Zobrazit skupinu ${sk.nazev}`} />
                <span style={{ flex: 1, opacity: zap ? 1 : 0.55 }}>{sk.nazev}</span>
                <button className="btn mal" disabled={!zap || i <= 0} onClick={() => zmen({ pasNastroju: posun(poradi, i, -1) })} aria-label="Posunout doleva">
                  ↑
                </button>
                <button className="btn mal" disabled={!zap || i >= poradi.length - 1} onClick={() => zmen({ pasNastroju: posun(poradi, i, 1) })} aria-label="Posunout doprava">
                  ↓
                </button>
              </div>
            );
          })}
        </div>
        <div className="sloupec" style={{ gap: 2 }}>
          <div className="lbl">Součástky v pásu</div>
          {souc.map((t, i) => (
            <div key={t} className="radek" style={{ gap: 6, padding: '3px 0', borderBottom: '1px solid var(--line)' }} data-testid={`pas-soucastka-${t}`}>
              <span style={{ flex: 1 }}>{definice(t).nazev}</span>
              <button className="btn mal" disabled={i === 0} onClick={() => zmen({ soucastkyPasu: posun(souc, i, -1) })} aria-label="Posunout doleva">
                ↑
              </button>
              <button className="btn mal" disabled={i === souc.length - 1} onClick={() => zmen({ soucastkyPasu: posun(souc, i, 1) })} aria-label="Posunout doprava">
                ↓
              </button>
              <button className="btn mal" onClick={() => zmen({ soucastkyPasu: souc.filter((x) => x !== t) })} aria-label={`Odebrat ${definice(t).nazev}`}>
                ×
              </button>
            </div>
          ))}
          <div className="radek" style={{ gap: 6, marginTop: 4 }}>
            <select className="field" value={pridat} onChange={(e) => setPridat(e.target.value)} aria-label="Přidat součástku do pásu" data-testid="pas-pridat-vyber">
              <option value="">— přidat součástku —</option>
              {Object.values(SOUCASTKY)
                .filter((d) => !souc.includes(d.typ))
                .map((d) => (
                  <option key={d.typ} value={d.typ}>
                    {d.nazev}
                  </option>
                ))}
            </select>
            <button className="btn" disabled={!pridat} onClick={() => (zmen({ soucastkyPasu: [...souc, pridat] }), setPridat(''))} data-testid="pas-pridat">
              Přidat
            </button>
            <button className="btn" onClick={() => zmen({ pasNastroju: [], soucastkyPasu: [] })}>
              Výchozí
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
