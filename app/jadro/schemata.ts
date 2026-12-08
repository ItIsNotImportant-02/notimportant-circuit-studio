/**
 * Schémata souborů pracovního prostoru (verze 1). Slouží ke kontrole při načítání
 * a jako JSON Schema pro Clauda a editory (export do schema/*.json).
 *
 * Pravidla verzí formátu: pole "schema" nese název a číslo verze formátu (nics-blok/1).
 * Přidání nepovinného pole verzi nemění. Přejmenování nebo změna významu pole = nová verze
 * formátu a program musí umět starší verzi převést (migrace při načtení).
 */
import { z } from 'zod';

const hodnota = z.string().describe('hodnota se SI předponou, např. 4k7, 100n, 10Meg');
const umisteni = z.object({ x: z.number(), y: z.number(), rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(), zrcadlo: z.boolean().optional() });
const uroven = z.enum(['idealni', 'realna', 'dil']);
const bod = z.object({ x: z.number(), y: z.number() });

export const schemaKresby = z.object({
  vodice: z.array(z.object({ id: z.string(), body: z.array(bod).min(2) })),
  navesti: z.array(
    z.object({
      id: z.string(),
      nazev: z.string(),
      bod,
      posun: bod.optional(),
      zobrazeni: z
        .object({ druh: z.enum(['jmeno', 'proti_gnd', 'proti_uzlu']), uzel: z.string().optional(), zobrazeniAC: z.enum(['auto', 'amp_faze', 're_im', 'ef']).optional(), rezim: z.enum(['auto', 'okamzita', 'fazor']).optional() })
        .optional(),
      spojnice: z.enum(['vzdy', 'vyber', 'nikdy']).optional(),
      zamceno: z.boolean().optional(),
    }),
  ),
  texty: z.array(z.object({ id: z.string(), text: z.string(), bod })).optional(),
  sipky: z
    .array(
      z.object({
        id: z.string(),
        druh: z.enum(['napeti', 'proud']),
        a: bod,
        b: bod,
        popis: z.string().optional(),
        zobrazeni: z.enum(['auto', 'amp_faze', 're_im', 'ef']).optional(),
        rezim: z.enum(['auto', 'okamzita', 'fazor']).optional(),
        posun: bod.optional(),
        posunPopisku: bod.optional(),
        zamceno: z.boolean().optional(),
        naZnacce: z.boolean().optional(),
      }),
    )
    .optional(),
  panely: z.array(z.object({ id: z.string(), ref: z.string(), bod, zamceno: z.boolean().optional() })).optional(),
});

export const schemaSoucastky = z.object({
  ref: z.string().min(1),
  typ: z.string().min(1),
  hodnoty: z.record(z.string(), z.string()),
  piny: z.array(z.string()),
  uroven: uroven.optional(),
  dil: z.string().optional(),
  umisteni: umisteni.optional(),
  popis: z.string().optional(),
  zobrazeni: z.object({ nazev: z.boolean().optional(), hodnota: z.boolean().optional(), proud: z.boolean().optional(), napeti: z.boolean().optional() }).optional(),
  posunPopisku: bod.optional(),
  posunUdaje: bod.optional(),
  zamcenePopisky: z.boolean().optional(),
});

const odkazNaBlok = z.object({ id: z.string(), verze: z.union([z.number().int().positive(), z.literal('koncept')]) });

export const schemaInstance = z.object({
  ref: z.string().min(1),
  blok: odkazNaBlok,
  parametry: z.record(z.string(), z.string()),
  piny: z.array(z.string()),
  umisteni: umisteni.optional(),
  rozbaleno: z.boolean().optional(),
  varianta: z.string().optional(),
});

const rozmitani = z.enum(['dec', 'oct', 'lin']);
export const schemaAnalyzy = z.discriminatedUnion('typ', [
  z.object({ typ: z.literal('op') }),
  z.object({ typ: z.literal('dc'), zdroj: z.string(), od: hodnota, do: hodnota, krok: hodnota, parametr: z.string().optional() }),
  z.object({ typ: z.literal('ac'), rozmitani, bodu: z.number().int().positive(), od: hodnota, do: hodnota }),
  z.object({ typ: z.literal('tran'), krok: hodnota, konec: hodnota, start: hodnota.optional(), maxKrok: hodnota.optional(), uic: z.boolean().optional() }),
  z.object({ typ: z.literal('tf'), vystup: z.string(), zdroj: z.string() }),
  z.object({ typ: z.literal('noise'), vystup: z.string(), reference: z.string().optional(), zdroj: z.string(), rozmitani, bodu: z.number().int().positive(), od: hodnota, do: hodnota }),
  z.object({ typ: z.literal('four'), frekvence: hodnota, vystupy: z.array(z.string()), konec: hodnota, krok: hodnota }),
  z.object({ typ: z.literal('sens'), vystup: z.string() }),
  z.object({ typ: z.literal('pz'), vstup: z.tuple([z.string(), z.string()]), vystup: z.tuple([z.string(), z.string()]), druh: z.enum(['vol', 'cur']).optional() }),
]);

export const schemaObvodu = z.object({
  schema: z.literal('nics-obvod/1'),
  id: z.string(),
  nazev: z.string(),
  popis: z.string().optional(),
  predmet: z.string().optional(),
  soucastky: z.array(schemaSoucastky),
  bloky: z.array(schemaInstance),
  kresba: schemaKresby.optional(),
  analyzy: z.array(schemaAnalyzy),
  simulace: z.object({
    uroven,
    teplota: z.number().optional(),
    rozmitani: z.object({ ref: z.string(), parametr: z.string(), hodnoty: z.array(hodnota) }).optional(),
    monteCarlo: z.object({ behu: z.number().int().positive(), seed: z.number().int().optional() }).optional(),
    napajeni: z.record(z.string(), z.string()).optional(),
  }),
  pristroje: z.array(z.object({ id: z.string(), typ: z.enum(['multimetr', 'osciloskop', 'generator', 'zdroj_lab', 'bode', 'wattmetr', 'logicky_analyzator']), ref: z.string().optional(), nastaveni: z.record(z.string(), z.unknown()) })).optional(),
  grafy: z
    .object({
      dc: z.object({ x: z.string(), y: z.array(z.string()), logY: z.boolean().optional() }).optional(),
      panely: z
        .array(
          z.object({
            id: z.string(),
            nazev: z.string().optional(),
            analyza: z.enum(['tran', 'dc', 'ac']).optional(),
            x: z.string().optional(),
            logX: z.boolean().optional(),
            logY: z.boolean().optional(),
            popisX: z.string().optional(),
            popisY: z.string().optional(),
            rozsahX: z.object({ min: z.number().optional(), max: z.number().optional() }).optional(),
            rozsahY: z.object({ min: z.number().optional(), max: z.number().optional() }).optional(),
            bezMrizky: z.boolean().optional(),
            vyska: z.number().optional(),
            rady: z.array(z.object({ id: z.string(), barva: z.string().optional(), jas: z.number().optional(), tloustka: z.number().optional(), skryta: z.boolean().optional(), body: z.boolean().optional(), carkovana: z.boolean().optional() })),
          }),
        )
        .optional(),
    })
    .optional(),
  upraveno: z.string().optional(),
});

const mereni = z.discriminatedUnion('typ', [
  z.object({ typ: z.literal('prenos_dc'), vstup: z.string(), vystup: z.string(), zem: z.string(), zatez: hodnota.optional() }),
  z.object({ typ: z.literal('r_vystup'), vstup: z.string(), vystup: z.string(), zem: z.string() }),
  z.object({ typ: z.literal('r_vstup'), vstup: z.string(), vystup: z.string(), zem: z.string() }),
  z.object({ typ: z.literal('prenos_ac'), vstup: z.string(), vystup: z.string(), zem: z.string(), frekvence: hodnota, db: z.boolean().optional() }),
  z.object({ typ: z.literal('faze_ac'), vstup: z.string(), vystup: z.string(), zem: z.string(), frekvence: hodnota }),
  z.object({ typ: z.literal('f_3db'), vstup: z.string(), vystup: z.string(), zem: z.string(), od: hodnota.optional(), do: hodnota.optional() }),
  z.object({ typ: z.literal('napeti_op'), buzeni: z.record(z.string(), hodnota), zem: z.string(), uzel: z.string() }),
]);

export const schemaTestu = z.array(
  z.object({
    id: z.string(),
    vzorec: z.string(),
    mereni,
    sady: z.array(z.record(z.string(), hodnota)),
    tolerance: z.number().positive().optional(),
    toleranceAbs: z.number().nonnegative().optional(),
  }),
);

export const schemaBloku = z.object({
  schema: z.literal('nics-blok/1'),
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'id: malá písmena bez diakritiky, číslice a pomlčky'),
  nazev: z.string().min(1),
  popis: z.string().optional(),
  predmet: z.string().optional(),
  kapitola: z.string().optional(),
  autor: z.string().optional(),
  verze: z.union([z.number().int().positive(), z.literal('koncept')]),
  zmeny: z.string().optional(),
  vydano: z.string().optional(),
  porty: z.array(z.object({ id: z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/), smer: z.enum(['vstup', 'vystup', 'obousmerny', 'napajeni', 'zem']), typ: z.enum(['analog', 'digital']), popis: z.string().optional() })),
  parametry: z.array(z.object({ id: z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/), jednotka: z.string(), vychozi: z.string(), rozsah: z.tuple([z.string(), z.string()]).optional(), popis: z.string().optional(), vyraz: z.string().optional() })),
  vnitrek: z.object({ soucastky: z.array(schemaSoucastky), bloky: z.array(schemaInstance), kresba: schemaKresby.optional() }),
  varianty: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
        nazev: z.string().min(1),
        druh: z.enum(['idealni', 'realna', 'dil']),
        vnitrek: z.object({ soucastky: z.array(schemaSoucastky), bloky: z.array(schemaInstance), kresba: schemaKresby.optional() }),
        parametry: z.array(z.object({ id: z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/), jednotka: z.string(), vychozi: z.string(), rozsah: z.tuple([z.string(), z.string()]).optional(), popis: z.string().optional(), vyraz: z.string().optional() })).optional(),
        popis: z.string().optional(),
      }),
    )
    .optional(),
  vzorce: z.array(z.object({ id: z.string(), nazev: z.string(), latex: z.string(), vyraz: z.string(), jednotka: z.string().optional(), popis: z.string().optional() })),
  veliciny: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
        nazev: z.string().optional(),
        jednotka: z.string().optional(),
        vyraz: z.string(),
        popis: z.string().optional(),
        desetin: z.number().int().min(0).max(6).optional(),
        prahy: z.array(z.object({ kdyz: z.enum(['pod', 'nad']), mez: z.number(), barva: z.enum(['ok', 'warn', 'err']) })).optional(),
      }),
    )
    .optional(),
  charakteristiky: z.array(
    z.object({
      id: z.string(),
      nazev: z.string(),
      druh: z.enum(['dc_zatez', 'dc_prevod', 'ac', 'tran']),
      vstup: z.string().optional(),
      vystup: z.string(),
      zem: z.string().optional(),
      od: hodnota,
      do: hodnota,
      bodu: z.number().int().positive().optional(),
      log: z.boolean().optional(),
      buzeni: z.string().optional(),
      osaY: z.string().optional(),
    }),
  ),
  provedeni: z.object({ dily: z.array(z.object({ ref: z.string(), dil: z.string().optional(), poznamka: z.string().optional() })), poznamka: z.string().optional() }).optional(),
  symbol: z
    .object({
      sirka: z.number().optional(),
      vyska: z.number().optional(),
      porty: z.record(z.string(), z.enum(['vlevo', 'vpravo', 'nahore', 'dole'])).optional(),
      polohy: z.record(z.string(), bod).optional(),
      ramecek: z.boolean().optional(),
      kresba: z
        .array(
          z.discriminatedUnion('druh', [
            z.object({ id: z.string(), druh: z.literal('cara'), a: bod, b: bod }),
            z.object({ id: z.string(), druh: z.literal('obdelnik'), a: bod, b: bod }),
            z.object({ id: z.string(), druh: z.literal('kruh'), stred: bod, r: z.number() }),
            z.object({ id: z.string(), druh: z.literal('text'), bod, text: z.string(), velikost: z.number().optional() }),
            z.object({ id: z.string(), druh: z.literal('vzorec'), bod, latex: z.string().optional(), vzorec: z.string().optional(), velikost: z.number().optional() }),
            z.object({ id: z.string(), druh: z.literal('ikona'), bod, typ: z.string() }),
            z.object({ id: z.string(), druh: z.literal('velicina'), bod, velicina: z.string(), popisek: z.boolean().optional(), velikost: z.number().optional() }),
            z.object({ id: z.string(), druh: z.literal('sipka'), a: z.string(), b: z.string(), popis: z.string().optional() }),
          ]),
        )
        .optional(),
      zobrazit: z.object({ oznaceni: z.boolean().optional(), nazev: z.boolean().optional(), parametry: z.boolean().optional(), porty: z.boolean().optional(), verze: z.boolean().optional() }).optional(),
    })
    .optional(),
});

export const schemaNavrhu = z.object({
  schema: z.literal('nics-navrhy/1'),
  pozadavky: z.array(z.object({ id: z.string(), text: z.string(), akce: z.enum(['doplnit', 'zkontrolovat', 'navrhnout-dily', 'jine']).optional(), autor: z.string(), vytvoreno: z.string(), stav: z.enum(['otevreny', 'vyrizeny']) })),
  navrhy: z.array(
    z.object({
      id: z.string(),
      cesta: z.string().startsWith('/'),
      operace: z.enum(['pridat', 'nahradit', 'odebrat']),
      hodnota: z.unknown().optional(),
      autor: z.string(),
      zduvodneni: z.string(),
      overeni: z.object({ stav: z.enum(['ok', 'chyba', 'neovereno']), detail: z.string().optional() }).optional(),
      vytvoreno: z.string(),
      stav: z.enum(['cekajici', 'prijaty', 'zamitnuty']),
      vyrizeno: z.string().optional(),
    }),
  ),
});

export const schemaHistorie = z.array(z.object({ cas: z.string(), autor: z.string(), akce: z.string(), cesta: z.string().optional(), popis: z.string().optional() }));

export const schemaZavislosti = z.object({
  schema: z.literal('nics-zavislosti/1'),
  bloky: z.record(z.string(), z.union([z.number().int().positive(), z.literal('koncept')])),
});

export class ChybaFormatu extends Error {
  constructor(
    public readonly soubor: string,
    public readonly problemy: string[],
  ) {
    super(`Soubor ${soubor} má chybný formát: ${problemy.slice(0, 5).join('; ')}${problemy.length > 5 ? ` (a dalších ${problemy.length - 5})` : ''}`);
    this.name = 'ChybaFormatu';
  }
}

export function over<T>(schema: z.ZodType<T>, data: unknown, soubor: string): T {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new ChybaFormatu(
      soubor,
      r.error.issues.map((i) => `${i.path.join('.') || '(kořen)'}: ${i.message}`),
    );
  }
  return r.data;
}

/** JSON Schema všech formátů (pro Clauda a editory). */
export function jsonSchemata(): Record<string, unknown> {
  return {
    'blok.schema.json': z.toJSONSchema(schemaBloku),
    'testy.schema.json': z.toJSONSchema(schemaTestu),
    'obvod.schema.json': z.toJSONSchema(schemaObvodu),
    'navrhy.schema.json': z.toJSONSchema(schemaNavrhu),
    'zavislosti.schema.json': z.toJSONSchema(schemaZavislosti),
  };
}
