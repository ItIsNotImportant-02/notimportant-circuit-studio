/**
 * Překlad chybových hlášení ngspice do češtiny s návrhem řešení.
 */
import type { Hlaseni } from './model';

interface Pravidlo {
  vzor: RegExp;
  kod: string;
  uroven: Hlaseni['uroven'];
  zprava: (m: RegExpExecArray) => string;
  reseni?: string;
}

const PRAVIDLA: Pravidlo[] = [
  {
    vzor: /timestep too small/i,
    kod: 'krok-prilis-maly',
    uroven: 'chyba',
    zprava: () => 'Simulace se zasekla: časový krok je příliš malý (Timestep too small).',
    reseni: 'Nejspíš skok bez setrvačnosti – ideální spínání nebo zdroj se strmou hranou na kondenzátoru. Zkus přidat malou kapacitu nebo odpor, prodloužit náběh zdroje, nebo zmenšit maximální krok.',
  },
  {
    vzor: /singular matrix(?::\s*check node\s+(\S+))?/i,
    kod: 'singularni-matice',
    uroven: 'chyba',
    zprava: (m) => `Soustava rovnic nemá jednoznačné řešení (singulární matice)${m[1] ? ` – problém u uzlu ${m[1]}` : ''}.`,
    reseni: 'Typicky plovoucí uzel, smyčka ideálních zdrojů napětí nebo cívek, nebo zdroj proudu v sérii s kondenzátorem. Spusť kontrolu zapojení (ERC).',
  },
  {
    vzor: /gmin stepping failed|source stepping failed|no convergence in dc|dc solution failed|iteration limit reached/i,
    kod: 'nekonvergence',
    uroven: 'chyba',
    zprava: () => 'Nepodařilo se najít stejnosměrný pracovní bod (výpočet nekonverguje).',
    reseni: 'Zkontroluj, jestli obvod dává fyzikálně smysl (např. dioda nebo tranzistor bez omezení proudu). Pomůže zadat počáteční podmínky nebo přidat odpory k ideálním prvkům.',
  },
  {
    vzor: /could not find a valid modelname|unable to find definition of model\s+(\S+)|model\s+(\S+)\s+not found/i,
    kod: 'chybi-model',
    uroven: 'chyba',
    zprava: (m) => `Chybí SPICE model${m[1] || m[2] ? ` „${m[1] ?? m[2]}“` : ''}.`,
    reseni: 'U konkrétního dílu zkontroluj, že je soubor s modelem výrobce ve složce modely/ pracovního prostoru.',
  },
  {
    vzor: /unknown subckt:?\s*(\S+)?/i,
    kod: 'chybi-podobvod',
    uroven: 'chyba',
    zprava: (m) => `Chybí podobvod${m[1] ? ` „${m[1]}“` : ''}.`,
    reseni: 'Blok nebo model výrobce nebyl nalezen. Zkontroluj verzi bloku a soubory modelů.',
  },
  {
    vzor: /no such vector\s+(\S+)?/i,
    kod: 'chybi-vektor',
    uroven: 'chyba',
    zprava: (m) => `Výsledek „${m[1] ?? ''}“ neexistuje.`,
    reseni: 'Uzel nebo součástka v obvodu není, nebo analýza nebyla spuštěna.',
  },
  {
    vzor: /can't find init file|spinit/i,
    kod: 'ngspice-init',
    uroven: 'upozorneni',
    zprava: () => 'ngspice nenašel inicializační soubor spinit.',
    reseni: 'Logické součástky (XSPICE) nemusí fungovat. Zkontroluj instalaci ngspice.',
  },
  {
    vzor: /too few nodes|too many nodes|unknown parameter\s+(\S+)?|syntax error|error on line\s+(\d+)?/i,
    kod: 'syntaxe',
    uroven: 'chyba',
    zprava: (m) => `ngspice nerozumí řádku netlistu${m[2] ? ` ${m[2]}` : ''}${m[1] ? ` (neznámý parametr „${m[1]}“)` : ''}.`,
    reseni: 'Pokud jsi netlist neupravoval ručně, jde o chybu programu – nahlas ji prosím i s netlistem.',
  },
  {
    vzor: /'([^']*)' is not a valid (\w+) instance line/i,
    kod: 'syntaxe',
    uroven: 'chyba',
    zprava: (m) => `ngspice nerozumí řádku „${m[1]}“ (${m[2]}).`,
    reseni: 'Pokud jsi netlist neupravoval ručně, jde o chybu programu – nahlas ji prosím i s netlistem.',
  },
  {
    vzor: /undefined parameter\s*\[?(\S+?)\]?\s|parameter\s+(\S+)\s+not defined/i,
    kod: 'neznamy-parametr',
    uroven: 'chyba',
    zprava: (m) => `Parametr „${m[1] ?? m[2]}“ není definovaný.`,
    reseni: 'Zkontroluj jména parametrů bloku a výrazy v hodnotách součástek ({R1}).',
  },
  {
    vzor: /simulation interrupted|aborted/i,
    kod: 'preruseno',
    uroven: 'chyba',
    zprava: () => 'Simulace byla přerušena.',
  },
  {
    vzor: /warning:\s*(.*)/i,
    kod: 'ngspice-upozorneni',
    uroven: 'upozorneni',
    zprava: (m) => `ngspice upozorňuje: ${m[1]}`,
  },
];

/** Řádky výstupu ngspice, které nejsou chyby, i když obsahují slovo error. */
const IGNOROVAT = [/^\s*$/, /Using SPARSE/i, /No\. of Data Rows/i, /Doing analysis at TEMP/i, /Note: No compatibility mode/i, /Reference value/i, /Circuit:/i, /binary raw file/i, /Total analysis time/i, /option savecurrents/i, /warning: can't find the initialization file spinit/i];

/** Přeloží výstup ngspice (řádky stdout/stderr) na česká hlášení. */
export function prelozVystup(radky: string[]): Hlaseni[] {
  const vysledek: Hlaseni[] = [];
  const videne = new Set<string>();
  for (const r of radky) {
    const text = r.replace(/^(stdout|stderr)\s?/, '');
    if (IGNOROVAT.some((v) => v.test(text))) continue;
    const jeChyba = /error|fail|singular|too small|abort|unknown|not found|can't find|no such|undefined|not a valid/i.test(text);
    const jeUpozorneni = /^warning/i.test(text.trim());
    if (!jeChyba && !jeUpozorneni) continue;
    for (const p of PRAVIDLA) {
      const m = p.vzor.exec(text);
      if (m) {
        const klic = `${p.kod}:${p.zprava(m)}`;
        if (!videne.has(klic)) {
          videne.add(klic);
          vysledek.push({ uroven: p.uroven, kod: p.kod, zprava: p.zprava(m), reseni: p.reseni, puvodni: text.trim() });
        }
        break;
      }
    }
    if (jeChyba && !PRAVIDLA.some((p) => p.vzor.test(text))) {
      const klic = `obecna:${text}`;
      if (!videne.has(klic)) {
        videne.add(klic);
        vysledek.push({ uroven: 'chyba', kod: 'ngspice', zprava: `ngspice hlásí chybu: ${text.trim()}`, puvodni: text.trim() });
      }
    }
  }
  return vysledek;
}
