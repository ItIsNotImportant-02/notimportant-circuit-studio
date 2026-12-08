/**
 * Uživatelské grafy obvodu (bod 68): přidání veličiny ze schématu (pravý klik), úpravy panelů.
 * Ukládá se do `obvod.grafy.panely` bez zásahu do historie Zpět a bez nové simulace.
 */
import { useStav } from './stav';
import type { KrivkaGrafu, Obvod, PanelGrafu } from '../jadro/model';

export const noveIdGrafu = () => `g${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

/** Grafy, které panel výsledků právě ukazuje (i výchozí, dokud si uživatel žádné neuložil). */
let zobrazene: PanelGrafu[] = [];
export function nastavZobrazenePanely(p: PanelGrafu[]): void {
  zobrazene = p;
}

export function panelyObvodu(o: Pick<Obvod, 'grafy'> | undefined): PanelGrafu[] {
  return o?.grafy?.panely ?? zobrazene;
}

export function ulozPanely(panely: PanelGrafu[]): void {
  const o = useStav.getState().obvod;
  if (!o) return;
  useStav.setState({ obvod: { ...o, grafy: { ...o.grafy, panely } }, neulozeno: true });
}

export function upravPanel(id: string, f: (p: PanelGrafu) => PanelGrafu, vsechny: PanelGrafu[]): void {
  ulozPanely(vsechny.map((p) => (p.id === id ? f(p) : p)));
}

/**
 * Přidá veličinu do grafu: na osu Y jako novou křivku, nebo na osu X.
 * `panel` = id existujícího grafu, 'novy' = nový graf; bez něj poslední graf (nebo nový).
 */
export function pridejDoGrafu(velicina: string, osa: 'x' | 'y', panel?: string): string {
  const panely = panelyObvodu(useStav.getState().obvod);
  let cil = panel === 'novy' ? undefined : panely.find((p) => p.id === panel) ?? (panel ? undefined : panely[panely.length - 1]);
  let nove = panely;
  if (!cil) {
    cil = { id: noveIdGrafu(), nazev: `Graf ${panely.length + 1}`, rady: [] };
    nove = [...panely, cil];
  }
  const id = cil.id;
  nove = nove.map((p) => {
    if (p.id !== id) return p;
    if (osa === 'x') return { ...p, x: velicina, rady: p.rady.filter((r) => r.id !== velicina) };
    if (p.rady.some((r) => r.id === velicina)) return { ...p, rady: p.rady.map((r) => (r.id === velicina ? { ...r, skryta: false } : r)) };
    return { ...p, rady: [...p.rady, { id: velicina } satisfies KrivkaGrafu] };
  });
  ulozPanely(nove);
  useStav.setState({ panelVysledku: true, zalozka: 'grafy' });
  return id;
}
