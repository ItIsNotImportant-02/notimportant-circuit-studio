/**
 * Schematické značky podle IEC (ČSN EN 60617). Souřadnice v pixelech, 1 dílek mřížky = G px.
 * Značka se kreslí neotočená; otočení a posun dělá plátno (transform).
 */
import { createContext, useContext, type ReactNode, type SVGProps } from 'react';

export const G = 10;

const s = { strokeWidth: 1.6, fill: 'none' } as const;

/** Orientace kreslené značky (otočení po směru hodinových ručiček, zrcadlení podle svislé osy). */
export interface Orientace {
  rot?: number;
  zrcadlo?: boolean;
}
const OrientaceZnacky = createContext<Orientace>({});

/**
 * Kam se po otočení/zrcadlení značky dostane vodorovný směr (1, 0) – podle toho se volí
 * zarovnání textu, aby text dál vedl „od značky ven“ a nepřekrýval ji.
 */
export function smerPoOrientaci(dx: number, dy: number, o: Orientace): { x: number; y: number } {
  const x0 = o.zrcadlo ? -dx : dx;
  const r = (((o.rot ?? 0) % 360) + 360) % 360;
  const c = Math.round(Math.cos((r * Math.PI) / 180));
  const sn = Math.round(Math.sin((r * Math.PI) / 180));
  return { x: x0 * c - dy * sn + 0, y: x0 * sn + dy * c + 0 }; // +0: bez záporné nuly
}

/**
 * Text uvnitř značky, který zůstane čitelný: posune se s ní, ale neotočí ani nezrcadlí.
 * Zarovnání (start/end) se přepočítá podle toho, kam po otočení míří.
 */
function Txt({ x = 0, y = 0, textAnchor = 'start', fontSize = 11, children, ...zbytek }: Omit<SVGProps<SVGTextElement>, 'x' | 'y' | 'fontSize'> & { x?: number; y?: number; fontSize?: number }) {
  const o = useContext(OrientaceZnacky);
  const vyska = fontSize * 0.35; // přibližně polovina výšky písmen nad účařím
  const py = y - vyska;
  let kotva = textAnchor;
  let posun = { x: 0, y: 0 };
  if (o.rot || o.zrcadlo) {
    if (textAnchor !== 'middle') {
      const d = smerPoOrientaci(textAnchor === 'end' ? -1 : 1, 0, o);
      if (Math.abs(d.x) > 0.5) kotva = d.x > 0 ? 'start' : 'end';
      else {
        // text by vedl svisle: vycentrovat a odsunout o polovinu délky směrem od značky
        kotva = 'middle';
        const delka = String(Array.isArray(children) ? children.join('') : (children ?? '')).length * fontSize * 0.32 + 3;
        posun = { x: 0, y: d.y * delka };
      }
    }
  }
  // zpětná transformace: uvnitř skupiny značky (rotate · scale) vrátí text do vodorovné polohy
  const zpet = o.rot || o.zrcadlo ? `scale(${o.zrcadlo ? -1 : 1},1) rotate(${-(o.rot ?? 0)})` : '';
  return (
    <g transform={`translate(${x},${py}) ${zpet}`}>
      <text x={posun.x} y={posun.y + vyska} textAnchor={kotva} fontSize={fontSize} {...zbytek}>
        {children}
      </text>
    </g>
  );
}

function Hradlo({ znak, neg, vstupu }: { znak: string; neg?: boolean; vstupu: number }) {
  return (
    <g>
      {vstupu === 2 ? <path d="M-30 -10h10M-30 10h10" className="ink" {...s} /> : <path d="M-30 0h10" className="ink" {...s} />}
      <path d={neg ? 'M24 0h6' : 'M20 0h10'} className="ink" {...s} />
      <rect x={-20} y={-16} width={40} height={32} className="sym" strokeWidth={1.6} />
      {neg && <circle cx={22} cy={0} r={2.5} className="sym" strokeWidth={1.4} />}
      <Txt x={0} y={5} textAnchor="middle" className="t" fontSize={13} fontFamily="var(--font-mono)">
        {znak}
      </Txt>
    </g>
  );
}

export function Znacka({ typ, hodnoty, orientace }: { typ: string; hodnoty: Record<string, string>; orientace?: Orientace }): ReactNode {
  if (orientace && (orientace.rot || orientace.zrcadlo)) {
    return (
      <OrientaceZnacky.Provider value={orientace}>
        <ZnackaBezOrientace typ={typ} hodnoty={hodnoty} />
      </OrientaceZnacky.Provider>
    );
  }
  return <ZnackaBezOrientace typ={typ} hodnoty={hodnoty} />;
}

function ZnackaBezOrientace({ typ, hodnoty }: { typ: string; hodnoty: Record<string, string> }): ReactNode {
  switch (typ) {
    case 'rezistor':
      return (
        <g>
          <path d="M-30 0h15M15 0h15" className="ink" {...s} />
          <rect x={-15} y={-6} width={30} height={12} className="sym" strokeWidth={1.6} />
        </g>
      );
    case 'potenciometr':
      return (
        <g>
          <path d="M-30 0h15M15 0h15M0 -20v11" className="ink" {...s} />
          <rect x={-15} y={-6} width={30} height={12} className="sym" strokeWidth={1.6} />
          <path d="M-4 -14l4 5 4-5" className="ink" {...s} />
        </g>
      );
    case 'kondenzator':
      return (
        <g>
          <path d="M-30 0h26M4 0h26" className="ink" {...s} />
          <path d="M-4 -11v22M4 -11v22" className="ink" strokeWidth={2.2} fill="none" />
        </g>
      );
    case 'civka':
      return (
        <g>
          <path d="M-30 0h15M15 0h15" className="ink" {...s} />
          <rect x={-15} y={-5} width={30} height={10} className="ink" style={{ fill: 'var(--ink)' }} strokeWidth={1.2} />
        </g>
      );
    case 'spinac': {
      const zap = (hodnoty.stav ?? 'zapnuto') === 'zapnuto';
      return (
        <g>
          <path d="M-30 0h14M16 0h14" className="ink" {...s} />
          <path d={zap ? 'M-16 0L16 -2' : 'M-16 0L13 -14'} className="ink" {...s} />
          <circle cx={-16} cy={0} r={2} className="sym" strokeWidth={1.2} />
          <circle cx={16} cy={0} r={2} className="sym" strokeWidth={1.2} />
        </g>
      );
    }
    case 'zdroj_napeti':
      return (
        <g>
          <path d="M0 -30v8M0 22v8" className="ink" {...s} />
          <circle r={12} className="sym" strokeWidth={1.6} />
          <path d="M0 -12v24" className="ink" {...s} />
          <path d="M-14 -20h-8M-18 -24v8" className="ink" strokeWidth={1.3} />
          {hodnoty.prubeh === 'sin' && <path d="M-7 4q3.5-7 7 0t7 0" className="ink" strokeWidth={1} fill="none" transform="translate(0,-3)" />}
        </g>
      );
    case 'zdroj_proudu':
      return (
        <g>
          <path d="M0 -30v8M0 22v8" className="ink" {...s} />
          <circle r={12} className="sym" strokeWidth={1.6} />
          <path d="M-12 0h24" className="ink" {...s} />
          <path d="M18 8v-14M15 -2l3-5 3 5" className="ink" strokeWidth={1.3} fill="none" />
        </g>
      );
    case 'zdroj_e':
    case 'zdroj_g':
      return (
        <g>
          <path d="M20 -30v16M20 14v16M-30 -10h10M-30 10h10" className="ink" {...s} />
          <path d="M20 -14l10 14-10 14-10-14z" className="sym" strokeWidth={1.6} />
          {typ === 'zdroj_e' ? <path d="M20 -8v16" className="ink" {...s} /> : <path d="M12 0h16" className="ink" {...s} />}
          <Txt x={-18} y={-13} className="m" fontSize={9} fontFamily="var(--font-mono)">+</Txt>
          <Txt x={-18} y={20} className="m" fontSize={9} fontFamily="var(--font-mono)">−</Txt>
          <path d="M-20 -10v20" className="ink" strokeWidth={0.8} strokeDasharray="2 2" />
        </g>
      );
    case 'zem':
      return <path d="M0 0v7M-10 7h20M-6 11h12M-2 15h4" className="ink" {...s} />;
    case 'port': {
      const smer = hodnoty.smer ?? 'vstup';
      if (smer === 'zem') {
        // vývod nahoře (0,0), pod ním značka země a jméno vpravo
        return (
          <g>
            <path d="M0 0v8M-9 8h18M-5.5 12h11M-2 16h4" className="ink" {...s} />
            <Txt x={12} y={11} className="t" fontSize={11} fontWeight={600} fontFamily="var(--font-mono)">
              {hodnoty.nazev ?? '?'}
            </Txt>
          </g>
        );
      }
      if (smer === 'napajeni') {
        // vývod dole (0,0), nad ním vodorovná čára napájení a jméno nad ní
        return (
          <g>
            <path d="M0 0v-10M-9 -10h18" className="ink" {...s} strokeWidth={1.8} />
            <Txt x={0} y={-16} textAnchor="middle" className="t" fontSize={11} fontWeight={600} fontFamily="var(--font-mono)">
              {hodnoty.nazev ?? '?'}
            </Txt>
          </g>
        );
      }
      return (
        <g>
          <path d={smer === 'obousmerny' ? 'M0 0l-6 -6h-16l-6 6l6 6h16z' : 'M0 0l-6 -6h-22v12h22z'} className="sym" strokeWidth={1.4} transform={smer === 'vystup' ? 'scale(-1,1)' : undefined} />
          <Txt x={smer === 'vystup' ? 10 : -10} y={-9} textAnchor={smer === 'vystup' ? 'start' : 'end'} className="t" fontSize={11} fontWeight={600} fontFamily="var(--font-mono)">
            {hodnoty.nazev ?? '?'}
          </Txt>
        </g>
      );
    }
    case 'dioda':
    case 'zenerova_dioda':
    case 'led':
      return (
        <g>
          <path d="M-30 0h20M10 0h20" className="ink" {...s} />
          <path d="M-10 -10v20L10 0z" className="sym" strokeWidth={1.6} />
          <path d={typ === 'zenerova_dioda' ? 'M6 -14l4 4v20l4 4' : 'M10 -10v20'} className="ink" strokeWidth={1.8} fill="none" />
          {typ === 'led' && <path d="M0 -14l7 -9M5 -14l7 -9M7 -23l-4 1M12 -23l-4 1" className="ink" strokeWidth={1.1} fill="none" />}
          {typ === 'led' && <circle cx={14} cy={-18} r={2.5} style={{ fill: barvaLed(hodnoty.barva) }} />}
        </g>
      );
    case 'bjt_npn':
    case 'bjt_pnp':
      return (
        <g>
          <circle cx={4} r={15} className="sym" strokeWidth={1.4} />
          <path d="M-20 0h14M-6 -10v20M-6 -5l26 -15v-10M-6 5l26 15v10" className="ink" {...s} />
          {typ === 'bjt_npn' ? <path d="M12 12l8 8-11 -1" className="ink" strokeWidth={1.4} fill="none" /> : <path d="M2 9l-8 -4 9 -1" className="ink" strokeWidth={1.4} fill="none" />}
        </g>
      );
    case 'mosfet_n':
    case 'mosfet_p':
      return (
        <g>
          <path d="M-20 0h10M-10 -10v20M-5 -12v6M-5 -3v6M-5 6v6M-5 -9h25v-21M-5 9h25v21M-5 0h25v9" className="ink" {...s} />
          {typ === 'mosfet_n' ? <path d="M3 -4l-7 4 7 4" className="ink" strokeWidth={1.4} fill="none" /> : <path d="M6 -4l7 4 -7 4" className="ink" strokeWidth={1.4} fill="none" />}
        </g>
      );
    case 'oz':
      return (
        <g>
          <path d="M-40 20h12M-40 -20h12M30 0h10M0 -30v15M0 30v-15" className="ink" {...s} />
          <path d="M-28 -30v60L30 0z" className="sym" strokeWidth={1.6} />
          <Txt x={-24} y={24} className="t" fontSize={13} fontFamily="var(--font-mono)">+</Txt>
          <Txt x={-24} y={-14} className="t" fontSize={13} fontFamily="var(--font-mono)">−</Txt>
          <Txt x={-6} y={5} className="m" fontSize={10} fontFamily="var(--font-mono)">▷∞</Txt>
        </g>
      );
    case 'hradlo_not':
      return <Hradlo znak="1" neg vstupu={1} />;
    case 'hradlo_buf':
      return <Hradlo znak="1" vstupu={1} />;
    case 'schmitt_invertor':
      return (
        <g>
          <Hradlo znak="" neg vstupu={1} />
          <path d="M-9 5h8v-10h-4M-5 5v-10h8" className="ink" strokeWidth={1.3} fill="none" />
        </g>
      );
    case 'hradlo_and':
      return <Hradlo znak="&" vstupu={2} />;
    case 'hradlo_nand':
      return <Hradlo znak="&" neg vstupu={2} />;
    case 'hradlo_or':
      return <Hradlo znak="≥1" vstupu={2} />;
    case 'hradlo_nor':
      return <Hradlo znak="≥1" neg vstupu={2} />;
    case 'hradlo_xor':
      return <Hradlo znak="=1" vstupu={2} />;
    case 'hradlo_xnor':
      return <Hradlo znak="=1" neg vstupu={2} />;
    case 'klopny_d':
      return (
        <g>
          <path d="M-40 -10h12M-40 10h12M28 -10h12M28 10h12" className="ink" {...s} />
          <rect x={-28} y={-22} width={56} height={44} className="sym" strokeWidth={1.6} />
          <Txt x={-24} y={-6} className="t" fontSize={10} fontFamily="var(--font-mono)">D</Txt>
          <path d="M-28 6l6 4-6 4" className="ink" strokeWidth={1.2} fill="none" />
          <Txt x={14} y={-6} className="t" fontSize={10} fontFamily="var(--font-mono)">Q</Txt>
          <Txt x={14} y={14} className="t" fontSize={10} fontFamily="var(--font-mono)">Q̄</Txt>
        </g>
      );
    case 'voltmetr':
    case 'ampermetr':
    case 'sonda_osc': {
      const svisle = typ !== 'ampermetr';
      const pismeno = typ === 'voltmetr' ? 'V' : typ === 'ampermetr' ? 'A' : `CH${hodnoty.kanal ?? '1'}`;
      return (
        <g>
          <path d={svisle ? 'M0 -30v16M0 14v16' : 'M-30 0h16M14 0h16'} className="ink" {...s} />
          <circle r={14} className="sym" strokeWidth={1.8} />
          <Txt y={typ === 'sonda_osc' ? 4 : 6} textAnchor="middle" className="t" fontSize={typ === 'sonda_osc' ? 10 : 16} fontWeight={600}>
            {pismeno}
          </Txt>
          {/* polarita: + na vývodu 1, − na vývodu 2; ampérmetr navíc šipkou směr měřeného proudu */}
          {typ === 'voltmetr' && (
            <g data-polarita="">
              <Txt x={6} y={-21} className="t" fontSize={12} fontWeight={700} fontFamily="var(--font-mono)">+</Txt>
              <Txt x={6} y={24} className="t" fontSize={12} fontWeight={700} fontFamily="var(--font-mono)">−</Txt>
            </g>
          )}
          {typ === 'ampermetr' && (
            <g data-polarita="">
              <Txt x={-25} y={-8} className="t" fontSize={12} fontWeight={700} fontFamily="var(--font-mono)">+</Txt>
              <path d="M-8 -20h16" className="ink" strokeWidth={1.3} />
              <path d="M8 -20l-6 -3.5v7z" style={{ fill: 'var(--ink)' }} />
            </g>
          )}
        </g>
      );
    }
    case 'generator':
      return (
        <g>
          <path d="M0 -30v16M0 14v16" className="ink" {...s} />
          <rect x={-16} y={-14} width={32} height={28} className="sym" strokeWidth={1.8} />
          <path d={tvarGeneratoru(hodnoty.tvar)} className="ink" strokeWidth={1.3} fill="none" />
          <Txt x={-14} y={-18} className="m" fontSize={8} fontFamily="var(--font-mono)">+</Txt>
        </g>
      );
    case 'zdroj_lab':
      return (
        <g>
          <path d="M0 -30v16M0 14v16" className="ink" {...s} />
          <rect x={-18} y={-14} width={36} height={28} className="sym" strokeWidth={1.8} />
          <Txt y={-2} textAnchor="middle" className="t" fontSize={8.5} fontFamily="var(--font-mono)">CV/CC</Txt>
          <Txt y={9} textAnchor="middle" className="m" fontSize={8} fontFamily="var(--font-mono)">LAB</Txt>
          <Txt x={-14} y={-18} className="m" fontSize={8} fontFamily="var(--font-mono)">+</Txt>
        </g>
      );
    default:
      return <rect x={-20} y={-14} width={40} height={28} className="sym" strokeWidth={1.4} />;
  }
}

function tvarGeneratoru(t?: string): string {
  switch (t) {
    case 'obdelnik':
      return 'M-11 4h5v-8h6v8h6v-8h5';
    case 'trojuhelnik':
      return 'M-11 4l5.5-8 5.5 8 5.5-8 5.5 8';
    case 'pulz':
      return 'M-11 4h7v-8h3v8h12';
    case 'dc':
      return 'M-11 0h22';
    default:
      return 'M-11 0q2.75-8 5.5 0t5.5 0 5.5 0 5.5 0';
  }
}

export function barvaLed(b?: string): string {
  switch (b) {
    case 'zelená':
      return '#2FA84F';
    case 'žlutá':
      return '#E5B800';
    case 'modrá':
      return '#2E6BE6';
    case 'bílá':
      return '#E8E8E8';
    default:
      return '#E0352B';
  }
}

/** Ikony pro pás nástrojů (16×16). */
export const IKONY: Record<string, ReactNode> = {
  vyber: <path d="M3 2l10 5-4.2 1.4L7.5 13z" />,
  vodic: <path d="M2 12h4V4h8" />,
  navesti: <path d="M2 5h8l4 3-4 3H2z" />,
  text: <path d="M3 3h10M8 3v10" />,
  sonda: <path d="M3 13l5-5M8 8l3-6 3 3-6 3" />,
  otocit: <path d="M12.5 6.5A5 5 0 1 0 13 10M13 2.5v4h-4" />,
  zrcadlit: <path d="M8 2v12M6 4L2 8l4 4M10 4l4 4-4 4" />,
  smazat: <path d="M3 4h10M6 4V2h4v2M4 4l1 10h6l1-10" />,
  zpet: <path d="M5 4L2 7l3 3M2 7h7a4 4 0 0 1 0 8H6" />,
  vpred: <path d="M11 4l3 3-3 3M14 7H7a4 4 0 0 0 0 8h3" />,
  ulozit: <path d="M3 2h8l3 3v9H3zM5 2v4h5V2M5 14v-4h6v4" />,
  spustit: <path d="M4 2.5l9.5 5.5L4 13.5z" fill="currentColor" />,
  blok: <path d="M4 1h10v14H4zM0 5h4M0 11h4M14 8h4M7 5h4" />,
  zvyberu: <path d="M1 1h14v14H1z" strokeDasharray="2 2" />,
  ohraniceni: <path d="M2 2h12v12H2zM0 8h4M12 5h4M12 11h4" strokeDasharray="2.5 1.5" />,
  sipkaU: <path d="M2 14L13 3M8 3h5v5" />,
  sipkaI: (
    <g>
      <path d="M1 8h14" />
      <path d="M6 4.5l5 3.5-5 3.5z" fill="currentColor" />
    </g>
  ),
  voltmetr: (
    <g>
      <circle cx={8} cy={8} r={6.5} />
      <path d="M5.5 5l2.5 6 2.5-6" />
    </g>
  ),
  ampermetr: (
    <g>
      <circle cx={8} cy={8} r={6.5} />
      <path d="M5.5 11l2.5-6 2.5 6M6.4 9h3.2" />
    </g>
  ),
  osciloskop: <path d="M1 2h14v12H1zM3 10l3-5 3 5 3-5 2 3" />,
  generator: <path d="M1 3h14v10H1zM3 8q2-5 4 0t4 0" />,
  zdroj_lab: <path d="M1 3h14v10H1zM5 6v4M3 8h4M10 8h3" />,
};

export function Ikona({ jm, sirka = 16 }: { jm: string; sirka?: number }) {
  return (
    <svg width={sirka} height={16} viewBox={`0 0 ${sirka} 16`} fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      {IKONY[jm]}
    </svg>
  );
}

/** Malá značka součástky pro pás nástrojů (22×14). */
export function MiniZnacka({ typ }: { typ: string }) {
  return (
    <svg width={26} height={16} viewBox="-34 -20 68 40" aria-hidden="true" style={{ overflow: 'visible' }}>
      <g style={{ ['--ink' as string]: 'currentColor', ['--sym' as string]: 'transparent', ['--text' as string]: 'currentColor', ['--muted' as string]: 'currentColor' }} transform={['zdroj_napeti', 'zdroj_proudu', 'voltmetr', 'sonda_osc', 'generator', 'zdroj_lab'].includes(typ) ? 'rotate(90) scale(.8)' : typ === 'oz' || typ === 'klopny_d' ? 'scale(.7)' : typ === 'zem' ? 'translate(0,-8) scale(1.2)' : undefined}>
        <Znacka typ={typ} hodnoty={{}} />
      </g>
    </svg>
  );
}
