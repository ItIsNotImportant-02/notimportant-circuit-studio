/**
 * Čitelná jména uzlů pro rozhraní. Pro SPICE se dál používají interní jména (0, N_PS1_p…),
 * uživatel ale vidí: GND místo 0, svá jména (A, VOUT) beze změny a automatické uzly
 * pojmenované podle připojených součástek – „PS1+“ u vývodu zdroje, „R1–R2“ mezi rezistory.
 */
import type { InstanceBloku, Soucastka } from './model';
import { definice } from './soucastky';

const ZDROJE = new Set(['zdroj_lab', 'zdroj_napeti', 'zdroj_proudu', 'generator', 'zdroj_e', 'zdroj_g']);

/** Je jméno uzlu automatické (odvozené ze schématu, ne zadané uživatelem)? */
export function jeAutomatickyUzel(u: string): boolean {
  return /^N_/.test(u);
}

export function jmenaUzlu(soucastky: Soucastka[], bloky: InstanceBloku[] = []): Record<string, string> {
  const pripojeni = new Map<string, Array<{ ref: string; pin: string; zdroj: boolean; polarita: boolean }>>();
  const pridej = (u: string, x: { ref: string; pin: string; zdroj: boolean; polarita: boolean }) => {
    if (!u) return;
    pripojeni.set(u, [...(pripojeni.get(u) ?? []), x]);
  };
  for (const s of soucastky) {
    if (s.typ === 'zem' || s.typ === 'port') continue;
    let piny: Array<{ id: string; nazev: string }> = [];
    try {
      piny = definice(s.typ).piny;
    } catch {
      continue;
    }
    s.piny.forEach((u, i) => {
      const nazev = piny[i]?.nazev ?? String(i + 1);
      const polarita = nazev === '+' || nazev === '−' || nazev === '-';
      pridej(u, { ref: s.ref, pin: polarita ? (nazev === '+' ? '+' : '−') : `:${nazev}`, zdroj: ZDROJE.has(s.typ), polarita });
    });
  }
  for (const b of bloky) b.piny.forEach((u) => pridej(u, { ref: b.ref, pin: '', zdroj: false, polarita: false }));

  const out: Record<string, string> = { '0': 'GND' };
  const pouzite = new Set<string>(['GND']);
  const vsechny = new Set<string>([...pripojeni.keys()]);
  // nejdřív uživatelská jména, ať je automatická nepřekryjí
  for (const u of vsechny) {
    if (u === '0' || jeAutomatickyUzel(u)) continue;
    out[u] = u;
    pouzite.add(u);
  }
  const razeni = (a: { ref: string }, b: { ref: string }) => a.ref.localeCompare(b.ref, 'cs', { numeric: true });
  for (const u of [...vsechny].sort()) {
    if (u === '0' || !jeAutomatickyUzel(u)) continue;
    const seznam = [...(pripojeni.get(u) ?? [])].sort(razeni);
    const s_polaritou = [...seznam.filter((x) => x.polarita && x.zdroj), ...seznam.filter((x) => x.polarita && !x.zdroj)];
    let jm: string;
    if (s_polaritou.length) jm = `${s_polaritou[0].ref}${s_polaritou[0].pin}`;
    else {
      const refy = [...new Set(seznam.map((x) => x.ref))];
      jm = refy.length >= 2 ? `${refy[0]}–${refy[1]}` : refy.length === 1 ? `${refy[0]}${seznam[0].pin}` : u;
    }
    let k = jm;
    for (let i = 2; pouzite.has(k); i++) k = `${jm} (${i})`;
    pouzite.add(k);
    out[u] = k;
  }
  return out;
}

/** Jméno uzlu pro zobrazení (bez mapy aspoň GND za 0). */
export function zobrazUzel(u: string | undefined, mapa?: Record<string, string>): string {
  if (u === undefined || u === '') return '—';
  return mapa?.[u] ?? (u === '0' ? 'GND' : u);
}
