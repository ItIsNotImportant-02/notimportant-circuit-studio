/**
 * Aktualizace aplikace: upozornění vpravo nahoře a řádek v Předvolbách.
 * Logika běží v hlavním procesu (electron/aktualizace.ts), sem chodí jen stav.
 */
import { useEffect, useState } from 'react';
import type { StavAktualizace } from '../api';
import { useStav } from '../stav';

/** Sdílený stav aktualizace (jedno předplatné z hlavního procesu). */
const posluchaci = new Set<(s: StavAktualizace) => void>();
let posledni: StavAktualizace | undefined;
let prihlaseno = false;

function prihlas() {
  const n = window.nics;
  if (prihlaseno || !n?.priAktualizaci) return;
  prihlaseno = true;
  const rozesli = (s: StavAktualizace) => {
    posledni = s;
    for (const f of posluchaci) f(s);
  };
  n.priAktualizaci(rozesli);
  n.aktualizaceStav?.().then(rozesli, () => undefined);
}

export function useAktualizace(): StavAktualizace | undefined {
  const [s, setS] = useState(posledni);
  useEffect(() => {
    prihlas();
    posluchaci.add(setS);
    if (posledni) setS(posledni);
    return () => {
      posluchaci.delete(setS);
    };
  }, []);
  return s;
}

const mb = (b?: number) => (b ? `${(b / 1_048_576).toFixed(1)} MB/s` : '');

/** Restart s instalací; neuložené změny nejdřív uloží. */
async function restartuj() {
  const st = useStav.getState();
  if (st.neulozeno) await st.uloz();
  await window.nics?.aktualizaceInstaluj?.();
}

/** Tlačítko a rozbalovací okénko v horní liště (jen když je co ukázat). */
export function UpozorneniAktualizace() {
  const s = useAktualizace();
  const neulozeno = useStav((x) => x.neulozeno);
  const [otevreno, setOtevreno] = useState(false);
  const [skryto, setSkryto] = useState<string>();
  useEffect(() => {
    if (!otevreno) return;
    const zavri = () => setOtevreno(false);
    window.addEventListener('pointerdown', zavri);
    return () => window.removeEventListener('pointerdown', zavri);
  }, [otevreno]);
  if (!s || !['dostupna', 'stahuji', 'stazeno'].includes(s.faze) || (s.faze === 'dostupna' && skryto === s.nova)) return null;

  const popisek = s.faze === 'stazeno' ? 'Restartovat a aktualizovat' : s.faze === 'stahuji' ? `Stahuji aktualizaci ${s.procenta ?? 0} %` : `Nová verze ${s.nova}`;
  return (
    <div style={{ position: 'relative', marginLeft: 10 }} onPointerDown={(e) => e.stopPropagation()}>
      <button className={`btn mal ${s.faze === 'stahuji' ? '' : 'pri'}`} style={{ height: 22 }} onClick={() => setOtevreno((x) => !x)} data-testid="aktualizace-upozorneni" title="Aktualizace aplikace">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
          <path d="M6 1.5v6M3.2 4.9 6 7.6l2.8-2.7M2 10.3h8" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
        {popisek}
      </button>
      {otevreno && (
        <div className="rozbal" style={{ top: 28, right: 0, width: 340, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="aktualizace-okno">
          <div style={{ fontWeight: 600 }}>
            {s.faze === 'stazeno' ? `Verze ${s.nova} je stažená` : `K dispozici je verze ${s.nova}`}
          </div>
          <div className="mono muted" style={{ fontSize: 11 }}>
            teď máš {s.verze}
            {s.datum ? ` · vydáno ${new Date(s.datum).toLocaleDateString('cs-CZ')}` : ''}
          </div>
          {s.poznamky && (
            <div style={{ maxHeight: 180, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.45, background: 'var(--panel)', border: '1px solid var(--line)', padding: '6px 8px' }} data-testid="aktualizace-poznamky">
              {s.poznamky}
            </div>
          )}
          {s.faze === 'stahuji' && (
            <div>
              <div style={{ height: 6, background: 'var(--panel)', border: '1px solid var(--line)' }}>
                <div style={{ height: '100%', width: `${s.procenta ?? 0}%`, background: 'var(--accent)', transition: 'width .2s' }} />
              </div>
              <div className="mono muted" style={{ fontSize: 11, marginTop: 4 }}>
                {s.procenta ?? 0} % {mb(s.rychlost)}
              </div>
            </div>
          )}
          {s.faze === 'dostupna' && !s.prenosna && (
            <>
              <div className="muted" style={{ fontSize: 12 }}>
                Stáhne se jen aplikace, nic nemusíš instalovat ručně. Po stažení stačí restart.
              </div>
              <div className="radek" style={{ justifyContent: 'flex-end', gap: 6 }}>
                <button className="btn" onClick={() => (setSkryto(s.nova), setOtevreno(false))}>
                  Později
                </button>
                <button className="btn pri" onClick={() => window.nics?.aktualizaceStahni?.()} data-testid="aktualizace-stahnout">
                  Stáhnout a nainstalovat
                </button>
              </div>
            </>
          )}
          {s.faze === 'dostupna' && s.prenosna && (
            <>
              <div className="muted" style={{ fontSize: 12 }}>
                Přenosná verze se sama přepsat neumí. Stáhni si novou, nebo jednou nainstaluj verzi s instalátorem, ta se pak aktualizuje sama.
              </div>
              <div className="radek" style={{ justifyContent: 'flex-end' }}>
                <button className="btn pri" onClick={() => window.nics?.aktualizaceStahni?.()}>
                  Otevřít stránku ke stažení
                </button>
              </div>
            </>
          )}
          {s.faze === 'stazeno' && (
            <>
              <div className="muted" style={{ fontSize: 12 }}>
                {neulozeno ? 'Neuložené změny se před restartem uloží. ' : ''}Aplikace se zavře, nainstaluje novou verzi a sama se znovu spustí. Když restart odložíš, nainstaluje se při příštím zavření.
              </div>
              {s.chyba && <div className="err" style={{ fontSize: 12 }}>{s.chyba}</div>}
              <div className="radek" style={{ justifyContent: 'flex-end', gap: 6 }}>
                <button className="btn" onClick={() => setOtevreno(false)}>
                  Později
                </button>
                <button className="btn pri" onClick={() => restartuj().catch(() => undefined)} data-testid="aktualizace-restart">
                  Restartovat a aktualizovat
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Řádek v Předvolbách: verze, automatická kontrola, ruční kontrola. */
export function NastaveniAktualizaci({ zapnuto, zmen }: { zapnuto: boolean; zmen: (v: boolean) => void }) {
  const s = useAktualizace();
  const [kontroluji, setKontroluji] = useState(false);
  if (!window.nics?.aktualizaceStav) return <span className="dim">jen v desktopové aplikaci</span>;
  const text = !s
    ? ''
    : s.faze === 'nedostupne'
      ? s.duvod
      : s.faze === 'kontroluji'
        ? 'kontroluji…'
        : s.faze === 'aktualni'
          ? `máš nejnovější verzi${s.zkontrolovano ? ` (zkontrolováno ${new Date(s.zkontrolovano).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })})` : ''}`
          : s.faze === 'dostupna'
            ? `nová verze ${s.nova}, najdeš ji vpravo nahoře`
            : s.faze === 'stahuji'
              ? `stahuji ${s.nova} (${s.procenta ?? 0} %)`
              : s.faze === 'stazeno'
                ? `verze ${s.nova} je stažená, nainstaluje se po restartu`
                : s.faze === 'chyba'
                  ? s.chyba
                  : '';
  return (
    <div className="sloupec" style={{ gap: 6, alignItems: 'flex-end' }} data-testid="nastaveni-aktualizaci">
      <div className="radek">
        <div className="seg">
          <button className={zapnuto ? 'on' : ''} onClick={() => zmen(true)}>
            Sama kontrolovat
          </button>
          <button className={!zapnuto ? 'on' : ''} onClick={() => zmen(false)}>
            Jen ručně
          </button>
        </div>
        <button
          className="btn mal"
          disabled={kontroluji || s?.faze === 'nedostupne'}
          onClick={async () => {
            setKontroluji(true);
            await window.nics?.aktualizaceZkontroluj?.().catch(() => undefined);
            setKontroluji(false);
          }}
          data-testid="aktualizace-zkontrolovat"
        >
          Zkontrolovat teď
        </button>
      </div>
      <span className={`mono ${s?.faze === 'chyba' ? 'err' : ''}`} style={{ fontSize: 11.5, maxWidth: 360, textAlign: 'right' }} data-testid="aktualizace-stav">
        verze {s?.verze ?? '?'}
        {text ? ` · ${text}` : ''}
      </span>
    </div>
  );
}
