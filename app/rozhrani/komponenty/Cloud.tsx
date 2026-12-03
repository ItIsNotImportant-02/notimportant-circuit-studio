/**
 * NICS cloud v rozhraní: přihlášení, stav synchronizace v horní liště a nastavení serveru.
 * Projekty a bloky jsou na serveru (počítač, který je pořád zapnutý), aplikace pracuje
 * s místní kopií a změny si se serverem vyměňuje sama (jako Fusion 360).
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useStav } from '../stav';
import type { StavCloudu } from '../../sluzby/cloud-klient';

type StavServeru = Awaited<ReturnType<typeof api.cloudServerStav>>;

/** Formulář přihlášení k serveru; po přihlášení se otevře cloudový prostor. */
export function PrihlaseniCloudu({ onHotovo }: { onHotovo?: () => void }) {
  const st = useStav();
  const [server, setServer] = useState(st.predvolby?.cloud?.server ?? '');
  const [jmeno, setJmeno] = useState(st.predvolby?.cloud?.jmeno ?? '');
  const [heslo, setHeslo] = useState('');
  const [prace, setPrace] = useState(false);
  const [chyba, setChyba] = useState<string>();
  const prihlas = async () => {
    setPrace(true);
    setChyba(undefined);
    try {
      await api.cloudPrihlas(server, jmeno, heslo);
      setHeslo('');
      await st.start();
      st.navigace({ typ: 'domov' });
      st.hlaska('Přihlášeno do cloudu, projekty se synchronizují.', 'ok');
      onHotovo?.();
    } catch (e) {
      setChyba((e as Error).message);
    } finally {
      setPrace(false);
    }
  };
  return (
    <form
      className="sloupec"
      style={{ gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!prace) void prihlas();
      }}
      data-testid="prihlaseni-cloudu"
    >
      <input className="field" style={{ height: 30 }} value={server} onChange={(e) => setServer(e.target.value)} placeholder="Server, např. 100.101.102.103 nebo muj-pc:5190" aria-label="Adresa serveru" data-testid="cloud-server" />
      <div className="radek">
        <input className="field" style={{ flex: 1, height: 30 }} value={jmeno} onChange={(e) => setJmeno(e.target.value)} placeholder="Jméno" aria-label="Jméno" autoComplete="username" data-testid="cloud-jmeno" />
        <input className="field" style={{ flex: 1, height: 30 }} type="password" value={heslo} onChange={(e) => setHeslo(e.target.value)} placeholder="Heslo" aria-label="Heslo" autoComplete="current-password" data-testid="cloud-heslo" />
        <button className="btn pri" type="submit" disabled={prace || !server.trim() || !jmeno.trim() || !heslo} data-testid="cloud-prihlasit">
          {prace ? 'Přihlašuji…' : 'Přihlásit'}
        </button>
      </div>
      {chyba && (
        <div className="err" style={{ fontSize: 12 }} data-testid="cloud-chyba">
          {chyba}
        </div>
      )}
    </form>
  );
}

const cas = (t?: number) => (t ? new Date(t).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : '');

/** Sledování stavu synchronizace; po změnách ze serveru znovu načte seznamy. */
function useStavCloudu(aktivni: boolean): [StavCloudu | undefined, () => void] {
  const [s, setS] = useState<StavCloudu>();
  const verze = useRef<number | undefined>(undefined);
  const nacti = () => {
    api
      .cloudStav()
      .then((n) => {
        setS(n);
        if (verze.current !== undefined && n.verzeZmen !== verze.current) {
          const st = useStav.getState();
          if (st.predvolby?.pracovniProstor === n.slozka) {
            st.obnovPrehled().catch(() => undefined);
            st.obnovBloky().catch(() => undefined);
            if (st.obrazovka.typ === 'editor' && st.obvod) st.hlaska('Na jiném počítači přibyly změny. Otevřený obvod si případně otevři znovu.', 'info');
          }
        }
        verze.current = n.verzeZmen;
      })
      .catch(() => undefined);
  };
  useEffect(() => {
    if (!aktivni) {
      setS(undefined);
      return;
    }
    nacti();
    const t = setInterval(nacti, 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aktivni]);
  return [s, nacti];
}

type CloudovaSlozka = Awaited<ReturnType<typeof api.cloudoveSlozky>>[number];

/** Google Disk / OneDrive / Dropbox: najde složku a uloží do ní projekty (bez serveru, synchronizuje sama služba). */
export function SlozkaVCloudu({ onHotovo }: { onHotovo?: () => void }) {
  const st = useStav();
  const [slozky, setSlozky] = useState<CloudovaSlozka[]>();
  const [prace, setPrace] = useState(false);
  const [chyba, setChyba] = useState<string>();
  const [zmeny, setZmeny] = useState<Awaited<ReturnType<typeof api.zmenyProstoru>>>();
  useEffect(() => {
    api.cloudoveSlozky().then(setSlozky, () => setSlozky([]));
    api.zmenyProstoru().then(setZmeny, () => undefined);
  }, [st.predvolby?.pracovniProstor]);
  const uloz = async (cesta: string) => {
    setPrace(true);
    setChyba(undefined);
    try {
      const r = await api.presunDoCloudu(cesta);
      await st.start();
      st.navigace({ typ: 'domov' });
      st.hlaska(r.zkopirovano ? 'Projekty jsou zkopírované do cloudu a otevřené odtud. Původní složka zůstala jako záloha.' : 'Otevřené projekty z cloudu.', 'ok');
      onHotovo?.();
    } catch (e) {
      setChyba((e as Error).message);
    } finally {
      setPrace(false);
    }
  };
  if (!slozky) return <div className="muted">Hledám Google Disk…</div>;
  const vCloudu = zmeny?.sluzba && st.predvolby?.pracovniProstor;
  return (
    <div className="sloupec" style={{ gap: 8 }} data-testid="slozka-v-cloudu">
      {vCloudu && (
        <div className="ok" style={{ fontSize: 12.5 }} data-testid="prostor-v-cloudu">
          ✓ Projekty jsou na {zmeny!.sluzba}: <span className="mono">{zmeny!.prostor}</span>
        </div>
      )}
      {slozky.map((k) => (
        <div key={k.cesta} className="radek" style={{ justifyContent: 'space-between', gap: 10 }}>
          <span>
            <b>{k.sluzba}</b> <span className="mono dim" style={{ fontSize: 11 }}>{k.cesta}</span>
          </span>
          {!(vCloudu && k.prostor === zmeny!.prostor) && (
            <button className="btn pri" disabled={prace} onClick={() => uloz(k.cesta)} data-testid="ulozit-do-cloudu">
              {k.prostor ? `Otevřít projekty z: ${k.sluzba}` : `Uložit projekty na ${k.sluzba}`}
            </button>
          )}
        </div>
      ))}
      {!slozky.length && (
        <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
          Složku Google Disku jsem nenašel. Nainstaluj si <b>Google Disk pro počítače</b> (drive.google.com → Stáhnout) a přihlas se, objeví se jednotka G: se složkou Můj disk. Nebo vyber složku ručně.
        </div>
      )}
      {api.prostredi === 'electron' && (
        <div>
          <button
            className="btn mal"
            disabled={prace}
            onClick={async () => {
              const c = await api.vyberSlozku('Vyber složku Google Disku (např. G:\\Můj disk)');
              if (c) await uloz(c);
            }}
          >
            Vybrat složku ručně…
          </button>
        </div>
      )}
      {chyba && <div className="err" style={{ fontSize: 12 }}>{chyba}</div>}
    </div>
  );
}

/** Změny prostoru z jiného počítače (Google Disk): znovu načíst seznamy a otevřený obvod. */
export function HlidaniZmen() {
  const verze = useRef<number | undefined>(undefined);
  const [sluzba, setSluzba] = useState<string>();
  const prostor = useStav((x) => x.predvolby?.pracovniProstor);
  useEffect(() => {
    if (!prostor) return;
    verze.current = undefined;
    const t = setInterval(async () => {
      let z: Awaited<ReturnType<typeof api.zmenyProstoru>>;
      try {
        z = await api.zmenyProstoru();
      } catch {
        return;
      }
      setSluzba(z.sluzba);
      if (verze.current !== undefined && z.verze !== verze.current) {
        const st = useStav.getState();
        st.obnovPrehled().catch(() => undefined);
        st.obnovBloky().catch(() => undefined);
        const o = st.obvod;
        if (st.obrazovka.typ === 'editor' && o && st.dokument.druh === 'obvod' && z.cesty.some((c) => c === `obvody/${o.id}/obvod.json`)) {
          if (!st.neulozeno) {
            st.otevriObvod(o.id).then(() => st.hlaska('Obvod se změnil na jiném počítači, načetl jsem novou verzi.', 'info'), () => undefined);
          } else st.hlaska('Tenhle obvod se mezitím změnil na jiném počítači. Když ho uložíš, jeho verze se schová vedle jako konflikt.', 'chyba');
        }
      }
      verze.current = z.verze;
    }, 3000);
    return () => clearInterval(t);
  }, [prostor]);
  if (!sluzba) return null;
  return (
    <span className="stitek ok" style={{ marginLeft: 10, gap: 5 }} title={`Projekty jsou na: ${sluzba}. Synchronizuje je aplikace ${sluzba}, změny z jiného počítače se tu ukážou samy.`} data-testid="cloud-sluzba">
      <svg width="13" height="10" viewBox="0 0 13 10" aria-hidden>
        <path d="M3.5 9h6.3a2.6 2.6 0 0 0 .3-5.2A3.6 3.6 0 0 0 3.3 3.3 2.9 2.9 0 0 0 3.5 9Z" fill="none" stroke="currentColor" strokeWidth="1.1" />
      </svg>
      {sluzba}
    </span>
  );
}

/** Ikona cloudu v horní liště (jen když je přihlášení). */
export function IndikatorCloudu() {
  const predvolby = useStav((x) => x.predvolby);
  const [s, nacti] = useStavCloudu(!!predvolby?.cloud);
  const [otevreno, setOtevreno] = useState(false);
  useEffect(() => {
    if (!otevreno) return;
    const zavri = () => setOtevreno(false);
    window.addEventListener('pointerdown', zavri);
    return () => window.removeEventListener('pointerdown', zavri);
  }, [otevreno]);
  if (!s?.prihlasen) return null;
  const vProstoru = predvolby?.pracovniProstor === s.slozka;
  const barva = s.faze === 'ok' ? 'ok' : s.faze === 'chyba' ? 'err' : s.faze === 'offline' ? 'warn' : '';
  const text = s.faze === 'ok' ? (s.cekajici ? `čeká ${s.cekajici}` : 'synchronizováno') : s.faze === 'synchronizuji' ? 'synchronizuji…' : s.faze === 'offline' ? 'offline' : 'chyba';
  return (
    <div style={{ position: 'relative', marginLeft: 10 }} onPointerDown={(e) => e.stopPropagation()}>
      <button className={`stitek ${barva}`} style={{ cursor: 'pointer', background: 'transparent', gap: 5 }} onClick={() => setOtevreno((x) => !x)} title={s.chyba ?? `Cloud: ${s.jmeno} @ ${s.server}`} data-testid="cloud-indikator">
        <svg width="13" height="10" viewBox="0 0 13 10" aria-hidden>
          <path d="M3.5 9h6.3a2.6 2.6 0 0 0 .3-5.2A3.6 3.6 0 0 0 3.3 3.3 2.9 2.9 0 0 0 3.5 9Z" fill="none" stroke="currentColor" strokeWidth="1.1" />
        </svg>
        {s.jmeno} · {text}
      </button>
      {otevreno && (
        <div className="rozbal" style={{ top: 24, right: 0, width: 300, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="cloud-okno">
          <div style={{ fontWeight: 600 }}>NICS cloud</div>
          <div className="mono muted" style={{ fontSize: 11 }}>
            {s.jmeno} @ {s.server}
            <br />
            {s.posledni ? `naposledy ${cas(s.posledni)}` : ''}
          </div>
          {s.chyba && <div className={s.faze === 'offline' ? 'warn' : 'err'} style={{ fontSize: 12 }}>{s.chyba}{s.faze === 'offline' ? ' Pracuješ s místní kopií, změny se nahrají po připojení.' : ''}</div>}
          {!!s.konflikty.length && (
            <div className="warn" style={{ fontSize: 12 }}>
              Souběžně upravené soubory ({s.konflikty.length}): platí verze ze serveru, tvoje je uložená ve složce <span className="mono">.nics-konflikty</span>.
            </div>
          )}
          {!vProstoru && <div className="muted" style={{ fontSize: 12 }}>Teď máš otevřený místní pracovní prostor, ne cloud.</div>}
          <div className="radek" style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' }}>
            {!vProstoru && (
              <button
                className="btn mal"
                onClick={async () => {
                  try {
                    await api.cloudOtevri();
                    await useStav.getState().start();
                    useStav.getState().navigace({ typ: 'domov' });
                  } catch (e) {
                    useStav.getState().hlaska((e as Error).message, 'chyba');
                  }
                }}
              >
                Otevřít cloud
              </button>
            )}
            <button className="btn mal pri" onClick={() => api.cloudSynchronizuj().then(nacti, nacti)} data-testid="cloud-synchronizovat">
              Synchronizovat teď
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Předvolby → Cloud: účet a server na tomto počítači. */
export function NastaveniCloudu() {
  const st = useStav();
  const prihlasen = !!st.predvolby?.cloud;
  const [s, nacti] = useStavCloudu(prihlasen);
  const [srv, setSrv] = useState<StavServeru>();
  const [noveJmeno, setNoveJmeno] = useState('');
  const [noveHeslo, setNoveHeslo] = useState('');
  const [chyba, setChyba] = useState<string>();
  const [autostart, setAutostart] = useState<boolean>();
  const nics = window.nics;
  useEffect(() => {
    api.cloudServerStav().then(setSrv, () => undefined);
    nics?.cloudAutostart?.().then(setAutostart, () => undefined);
  }, [nics]);
  const proved = async (f: () => Promise<StavServeru>) => {
    setChyba(undefined);
    try {
      setSrv(await f());
    } catch (e) {
      setChyba((e as Error).message);
    }
  };
  return (
    <div data-testid="nastaveni-cloudu">
      <h2 className="lbl" style={{ marginTop: 22 }}>
        Cloud (projekty a bloky odkudkoli)
      </h2>
      <div className="muted" style={{ fontSize: 12, lineHeight: 1.5, margin: '4px 0 8px', maxWidth: 720 }}>
        Projekty ulož na Google Disk: na každém počítači s Google Diskem pro počítače pak otevřeš stejné obvody a bloky, synchronizaci dělá Google. Změny z jiného počítače se tu ukážou samy.
      </div>
      <div style={{ maxWidth: 820 }}>
        <SlozkaVCloudu />
      </div>
      <details style={{ marginTop: 14 }} open={prihlasen || !!srv?.zapnuto}>
        <summary className="muted" style={{ cursor: 'pointer', fontSize: 12 }}>
          Pokročilé: vlastní server místo Google Disku
        </summary>
      <div className="radek" style={{ alignItems: 'flex-start', gap: 24, flexWrap: 'wrap', marginTop: 8 }}>
        <div className="sloupec" style={{ gap: 8, flex: '1 1 340px', maxWidth: 520 }}>
          <div style={{ fontWeight: 600 }}>Můj účet</div>
          {prihlasen && s ? (
            <>
              <div className="mono" style={{ fontSize: 12 }} data-testid="cloud-ucet">
                {s.jmeno} @ {s.server} · {s.faze === 'ok' ? `synchronizováno ${cas(s.posledni)}` : s.faze === 'offline' ? 'offline' : s.faze === 'chyba' ? s.chyba : 'synchronizuji…'}
              </div>
              <div className="mono dim" style={{ fontSize: 11 }}>místní kopie: {s.slozka}</div>
              <div className="radek">
                <button className="btn mal" onClick={() => api.cloudSynchronizuj().then(nacti, nacti)}>
                  Synchronizovat teď
                </button>
                <button
                  className="btn mal"
                  onClick={async () => {
                    await api.cloudOdhlas();
                    await st.start();
                    st.navigace({ typ: 'domov' });
                  }}
                  data-testid="cloud-odhlasit"
                >
                  Odhlásit
                </button>
              </div>
              {s.faze === 'chyba' && /přihlas/i.test(s.chyba ?? '') && <PrihlaseniCloudu />}
            </>
          ) : (
            <PrihlaseniCloudu />
          )}
        </div>
        <div className="sloupec" style={{ gap: 8, flex: '1 1 340px', maxWidth: 520 }} data-testid="cloud-server-nastaveni">
          <div style={{ fontWeight: 600 }}>Server na tomto počítači</div>
          <div className="radek">
            <div className="seg">
              <button className={srv?.zapnuto ? 'on' : ''} onClick={() => proved(() => api.cloudServerNastav({ zapnuto: true }))} data-testid="cloud-server-zapnout">
                Zapnuto
              </button>
              <button className={!srv?.zapnuto ? 'on' : ''} onClick={() => proved(() => api.cloudServerNastav({ zapnuto: false }))}>
                Vypnuto
              </button>
            </div>
            <span className="mono" style={{ fontSize: 11.5 }}>port</span>
            <input className="field mono" style={{ width: 70 }} defaultValue={String(srv?.port ?? 5190)} key={srv?.port} aria-label="Port serveru" onBlur={(e) => Number(e.target.value) > 0 && Number(e.target.value) !== srv?.port && proved(() => api.cloudServerNastav({ port: Number(e.target.value) }))} />
          </div>
          <div className="mono" style={{ fontSize: 11.5 }} data-testid="cloud-server-stav">
            {srv?.bezi ? `běží · ${[srv.pocitac, ...srv.adresy].map((a) => `${a}:${srv.port}`).join(' · ')}` : srv?.chyba ? `nespuštěno: ${srv.chyba}` : 'vypnuto'}
          </div>
          {nics?.cloudAutostart && (
            <label className="radek" style={{ fontSize: 12, gap: 6 }}>
              <input
                type="checkbox"
                checked={!!autostart}
                onChange={async (e) => {
                  setAutostart(await nics.nastavCloudAutostart!(e.target.checked));
                }}
              />
              Spouštět server po přihlášení do Windows na pozadí (ikona u hodin) a nechat ho běžet i po zavření okna
            </label>
          )}
          <div className="lbl">Uživatelé</div>
          {(srv?.uzivatele ?? []).map((u) => (
            <div key={u} className="radek" style={{ justifyContent: 'space-between' }}>
              <span className="mono">{u}</span>
              <button className="btn mal" onClick={() => proved(() => api.cloudServerUzivatel(u, null))}>
                Odebrat
              </button>
            </div>
          ))}
          <div className="radek">
            <input className="field" style={{ flex: 1 }} placeholder="jméno" value={noveJmeno} onChange={(e) => setNoveJmeno(e.target.value)} aria-label="Nový uživatel" data-testid="cloud-novy-uzivatel" />
            <input className="field" style={{ flex: 1 }} placeholder="heslo (min. 6 znaků)" type="password" value={noveHeslo} onChange={(e) => setNoveHeslo(e.target.value)} aria-label="Heslo nového uživatele" data-testid="cloud-nove-heslo" />
            <button
              className="btn mal"
              disabled={!noveJmeno.trim() || !noveHeslo}
              onClick={() =>
                proved(async () => {
                  const r = await api.cloudServerUzivatel(noveJmeno, noveHeslo);
                  setNoveJmeno('');
                  setNoveHeslo('');
                  return r;
                })
              }
              data-testid="cloud-pridat-uzivatele"
            >
              Přidat / změnit heslo
            </button>
          </div>
          {chyba && <div className="err" style={{ fontSize: 12 }}>{chyba}</div>}
          <div className="dim" style={{ fontSize: 11.5, lineHeight: 1.5 }}>
            Odkudkoli: nainstaluj na oba počítače Tailscale (zdarma, šifrované) a na druhém počítači se přihlas adresou Tailscale tohoto PC (100.x.y.z). V domácí síti stačí adresa výše. Data serveru: <span className="mono">{srv?.slozka}</span>
          </div>
        </div>
      </div>
      </details>
    </div>
  );
}
