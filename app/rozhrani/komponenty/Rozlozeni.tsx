/**
 * Rozložení okna editoru: šířka levého a pravého panelu, výška spodního, jejich sbalení.
 * Táhne se za okraj panelu, velikosti se pamatují v předvolbách.
 */
import { useEffect, useState } from 'react';
import { useStav } from '../stav';
import type { Predvolby } from '../../sluzby/sluzby';

export type Rozlozeni = Required<NonNullable<Predvolby['rozlozeni']>>;

export const VYCHOZI_ROZLOZENI: Rozlozeni = { levy: 240, pravy: 310, spodni: 230, levySbalen: false, pravySbalen: false, spodniSbalen: false };
export const MEZE = { levy: [160, 520], pravy: [220, 640], spodni: [100, 900] } as const;

/** Rozložení z předvoleb; `nastav` mění hned, `uloz` zapíše do předvoleb (po puštění táhla). */
export function useRozlozeni() {
  const predvolby = useStav((s) => s.predvolby);
  const ulozPredvolby = useStav((s) => s.ulozPredvolby);
  const ulozene = { ...VYCHOZI_ROZLOZENI, ...(predvolby?.rozlozeni ?? {}) };
  const [r, setR] = useState<Rozlozeni>(ulozene);
  const klic = JSON.stringify(predvolby?.rozlozeni ?? {});
  useEffect(() => setR({ ...VYCHOZI_ROZLOZENI, ...(predvolby?.rozlozeni ?? {}) }), [klic]); // eslint-disable-line react-hooks/exhaustive-deps
  const nastav = (z: Partial<Rozlozeni>) => setR((x) => ({ ...x, ...z }));
  const uloz = (z: Partial<Rozlozeni> = {}) => {
    const novy = { ...r, ...z };
    setR(novy);
    ulozPredvolby({ rozlozeni: novy }).catch(() => undefined);
  };
  return { r, nastav, uloz };
}

/** Táhlo na okraji panelu. `smer` x = mění šířku, y = výšku; `znamenko` −1, když panel roste proti pohybu myši. */
export function Tahlo({ smer, hodnota, meze, znamenko, onZmena, onKonec, test, popis }: { smer: 'x' | 'y'; hodnota: number; meze: readonly [number, number]; znamenko: 1 | -1; onZmena: (v: number) => void; onKonec: (v: number) => void; test?: string; popis: string }) {
  const [tazeno, setTazeno] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation={smer === 'x' ? 'vertical' : 'horizontal'}
      aria-label={popis}
      title={`${popis} (táhni, dvojklik = výchozí)`}
      data-testid={test}
      className={`tahlo tahlo-${smer}${tazeno ? ' tazeno' : ''}`}
      style={smer === 'x' ? { width: 6, margin: '0 -3px', cursor: 'col-resize', zIndex: 3, flexShrink: 0, position: 'relative' } : { position: 'absolute', top: -3, left: 0, right: 0, height: 6, cursor: 'row-resize', zIndex: 3 }}
      onPointerDown={(e) => {
        e.preventDefault();
        const z0 = smer === 'x' ? e.clientX : e.clientY;
        const h0 = hodnota;
        let v = h0;
        setTazeno(true);
        const pohyb = (ev: PointerEvent) => {
          const d = (smer === 'x' ? ev.clientX : ev.clientY) - z0;
          v = Math.round(Math.max(meze[0], Math.min(meze[1], h0 + znamenko * d)));
          onZmena(v);
        };
        const konec = () => {
          window.removeEventListener('pointermove', pohyb);
          window.removeEventListener('pointerup', konec);
          setTazeno(false);
          onKonec(v);
        };
        window.addEventListener('pointermove', pohyb);
        window.addEventListener('pointerup', konec);
      }}
      onDoubleClick={() => onKonec(NaN)}
    />
  );
}

/** Sbalený panel: úzký pruh s názvem, klik ho rozbalí. */
export function SbalenyPanel({ strana, popis, onRozbal, test }: { strana: 'vlevo' | 'vpravo' | 'dole'; popis: string; onRozbal: () => void; test?: string }) {
  if (strana === 'dole') {
    return (
      <button className="sbaleny-dole" onClick={onRozbal} data-testid={test} title={`Rozbalit: ${popis}`} style={{ height: 22, flexShrink: 0, border: 0, borderTop: '1px solid var(--line2)', background: 'var(--panel)', color: 'var(--muted)', fontSize: 11, cursor: 'pointer', textAlign: 'left', padding: '0 10px' }}>
        ▴ {popis}
      </button>
    );
  }
  return (
    <button
      onClick={onRozbal}
      data-testid={test}
      title={`Rozbalit: ${popis}`}
      style={{ width: 22, flexShrink: 0, border: 0, [strana === 'vlevo' ? 'borderRight' : 'borderLeft']: '1px solid var(--line2)', background: 'var(--panel)', color: 'var(--muted)', fontSize: 11, cursor: 'pointer', padding: '8px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}
    >
      <span>{strana === 'vlevo' ? '›' : '‹'}</span>
      <span style={{ writingMode: 'vertical-rl', transform: strana === 'vlevo' ? 'rotate(180deg)' : undefined, letterSpacing: 1 }}>{popis}</span>
    </button>
  );
}

/** Tlačítko sbalení v hlavičce panelu. */
export function TlacitkoSbalit({ strana, onSbal, test }: { strana: 'vlevo' | 'vpravo' | 'dole'; onSbal: () => void; test?: string }) {
  return (
    <button className="btn mal" style={{ padding: '0 5px', minWidth: 0, height: 18, lineHeight: '16px' }} onClick={onSbal} data-testid={test} title="Sbalit panel" aria-label="Sbalit panel">
      {strana === 'vlevo' ? '‹' : strana === 'vpravo' ? '›' : '▾'}
    </button>
  );
}
