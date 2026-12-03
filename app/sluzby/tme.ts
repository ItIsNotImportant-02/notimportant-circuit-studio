/**
 * Klient TME API (vyhledání dílů). Token a tajný klíč aplikace si uživatel vytvoří ve svém účtu TME
 * a zadá v Předvolbách. Výsledky se ukládají do katalogu v pracovním prostoru (dily/).
 *
 * NEOVĚŘENO proti skutečnému API (bez tokenu). Podpis podle dokumentace TME:
 * ApiSignature = Base64(HMAC-SHA1(tajný klíč, "POST&" + urlencode(URL) + "&" + urlencode(seřazené parametry))).
 */
import crypto from 'node:crypto';
import type { Dil } from '../jadro/katalog';

const URL_HLEDANI = 'https://api.tme.eu/Products/Search.json';

function enc(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function podpisTME(url: string, parametry: Record<string, string>, tajemstvi: string): string {
  const serazene = Object.keys(parametry)
    .sort()
    .map((k) => `${enc(k)}=${enc(parametry[k])}`)
    .join('&');
  const zaklad = `POST&${enc(url)}&${enc(serazene)}`;
  return crypto.createHmac('sha1', tajemstvi).update(zaklad).digest('base64');
}

interface ProduktTME {
  Symbol: string;
  OriginalSymbol?: string;
  Producer?: string;
  Description?: string;
  Category?: string;
  Photo?: string;
  ProductInformationPage?: string;
}

export async function hledejTME(text: string, prihlaseni: { token: string; tajemstvi: string }, zeme = 'CZ', jazyk = 'CS'): Promise<Dil[]> {
  const parametry: Record<string, string> = { Country: zeme, Language: jazyk, SearchPlain: text, Token: prihlaseni.token };
  parametry.ApiSignature = podpisTME(URL_HLEDANI, parametry, prihlaseni.tajemstvi);
  const r = await fetch(URL_HLEDANI, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(parametry).toString() });
  if (!r.ok) throw new Error(`TME API odpovědělo ${r.status}. Zkontroluj token a tajný klíč.`);
  const data = (await r.json()) as { Status?: string; Data?: { ProductList?: ProduktTME[] } };
  if (data.Status !== 'OK') throw new Error(`TME API: ${data.Status ?? 'neznámá chyba'}`);
  return (data.Data?.ProductList ?? []).map((p) => ({
    id: `tme-${p.Symbol.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    typ: 'rezistor',
    druh: 'vyrobek' as const,
    nazev: p.Description ?? p.Symbol,
    vyrobce: p.Producer,
    mpn: p.OriginalSymbol ?? p.Symbol,
    parametry: {},
    nabidky: [{ obchod: 'TME', kod: p.Symbol, odkaz: p.ProductInformationPage, aktualizovano: new Date().toISOString().slice(0, 10) }],
    puvod: 'tme' as const,
  }));
}
