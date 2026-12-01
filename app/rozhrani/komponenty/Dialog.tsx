import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface PoleDialogu {
  id: string;
  popis: string;
  vychozi: string;
  volby?: Array<{ hodnota: string; popis: string }>;
  viceRadku?: boolean;
  napoveda?: string;
}

/** Jednoduchý modální dialog s poli (Electron nepodporuje window.prompt). */
export function Dialog({ titulek, pole, onOk, onZrusit, ok = 'OK', children }: { titulek: string; pole: PoleDialogu[]; onOk: (h: Record<string, string>) => void; onZrusit: () => void; ok?: string; children?: ReactNode }) {
  const [h, setH] = useState<Record<string, string>>(Object.fromEntries(pole.map((p) => [p.id, p.vychozi])));
  const prvni = useRef<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>(null);
  useEffect(() => {
    prvni.current?.focus();
    prvni.current?.select?.();
  }, []);
  return (
    <div className="modal-pozadi" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && onZrusit()}>
      <form
        className="modal"
        role="dialog"
        aria-label={titulek}
        onSubmit={(e) => {
          e.preventDefault();
          onOk(h);
        }}
      >
        <div className="hlava" style={{ height: 34 }}>
          <b style={{ fontWeight: 600 }}>{titulek}</b>
        </div>
        <div className="obsah">
          {pole.map((p, i) => (
            <label key={p.id} className="sloupec" style={{ gap: 4 }}>
              <span className="lbl">{p.popis}</span>
              {p.volby ? (
                <select ref={i === 0 ? prvni : undefined} className="field" value={h[p.id]} onChange={(e) => setH({ ...h, [p.id]: e.target.value })}>
                  {p.volby.map((v) => (
                    <option key={v.hodnota} value={v.hodnota}>
                      {v.popis}
                    </option>
                  ))}
                </select>
              ) : p.viceRadku ? (
                <textarea ref={i === 0 ? prvni : undefined} className="field" rows={5} value={h[p.id]} onChange={(e) => setH({ ...h, [p.id]: e.target.value })} />
              ) : (
                <input ref={i === 0 ? prvni : undefined} className="field" style={{ height: 28 }} value={h[p.id]} onChange={(e) => setH({ ...h, [p.id]: e.target.value })} />
              )}
              {p.napoveda && <span className="dim" style={{ fontSize: 11.5 }}>{p.napoveda}</span>}
            </label>
          ))}
          {children}
        </div>
        <div className="tlacitka">
          <button type="button" className="btn" onClick={onZrusit}>
            Zrušit
          </button>
          <button type="submit" className="btn pri">
            {ok}
          </button>
        </div>
      </form>
    </div>
  );
}
