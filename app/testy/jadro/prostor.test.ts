import { describe, expect, it } from 'vitest';
import { PracovniProstor, PametoveSoubory } from '../../jadro/prostor';
import { novyObvod } from '../../jadro/model';
import { delic, testyDelice } from '../pomocne';
import { ChybaFormatu } from '../../jadro/schemata';

async function prostor() {
  const fs = new PametoveSoubory();
  const p = new PracovniProstor(fs);
  await p.inicializuj();
  return { fs, p };
}

describe('pracovní prostor', () => {
  it('inicializace vytvoří složky, CLAUDE.md a JSON schémata', async () => {
    const { fs, p } = await prostor();
    expect(await p.jePracovniProstor()).toBe(true);
    expect(await fs.cti('CLAUDE.md')).toMatch(/navrhy\.json/);
    expect(JSON.parse(await fs.cti('schema/blok.schema.json')).type).toBe('object');
  });

  it('blok: koncept → vydání v1 → koncept dál, vydaná verze se nemění', async () => {
    const { p } = await prostor();
    await p.novyBlok('delic-napeti', 'Dělič napětí');
    await p.ulozKoncept({ blok: { ...delic, verze: 'koncept' }, testy: testyDelice, poznamky: 'x' });
    const ok = testyDelice.map((t) => ({ test: t.id, vzorec: t.vzorec, sada: {}, ok: true }));
    const v1 = await p.vydejVerzi('delic-napeti', 'první verze', ok);
    expect(v1.blok.verze).toBe(1);
    expect(await p.verzeBloku('delic-napeti')).toEqual([1]);
    await expect(p.ulozKoncept({ ...v1 })).rejects.toThrow(/nemění/);
    const v2 = await p.vydejVerzi('delic-napeti', 'druhá', ok);
    expect(v2.blok.verze).toBe(2);
    const seznam = await p.seznamBloku();
    expect(seznam[0]).toMatchObject({ id: 'delic-napeti', verze: [1, 2], maKoncept: true });
    const h = await p.historie('delic-napeti');
    expect(h.map((x) => x.akce)).toContain('vydani');
  });

  it('obvod: uložení, zavislosti.json, kde se blok používá', async () => {
    const { p } = await prostor();
    await p.novyBlok('delic-napeti', 'Dělič');
    await p.ulozKoncept({ blok: { ...delic, verze: 'koncept' }, testy: [], poznamky: '' });
    await p.vydejVerzi('delic-napeti', 'v1', []);
    const o = novyObvod('dva-delice', 'Dva děliče');
    o.bloky.push({ ref: 'D1', blok: { id: 'delic-napeti', verze: 1 }, parametry: {}, piny: ['A', 'B', '0'] });
    await p.ulozObvod(o);
    expect(await p.zavislostiObvodu('dva-delice')).toEqual({ 'delic-napeti': 1 });
    expect((await p.seznamBloku())[0].pouzitoV).toEqual(['dva-delice']);
    expect((await p.nactiObvod('dva-delice')).nazev).toBe('Dva děliče');
    const kn = await p.nactiKnihovnu();
    expect(kn.blok({ id: 'delic-napeti', verze: 1 })?.nazev).toBe('Dělič napětí');
  });

  it('návrhy: přidat (ověří cestu), přijmout, zamítnout, požadavek', async () => {
    const { p } = await prostor();
    await p.novyBlok('delic-napeti', 'Dělič');
    await p.ulozKoncept({ blok: { ...delic, verze: 'koncept' }, testy: [], poznamky: '' });
    p.autor = 'Claude';
    const n = await p.pridejNavrh('delic-napeti', { cesta: '/poznamky', operace: 'nahradit', hodnota: 'Výstup je měkký.', autor: 'Claude', zduvodneni: 'doplnění poznámek', overeni: { stav: 'neovereno' } });
    await expect(p.pridejNavrh('delic-napeti', { cesta: '/blok/xx/0', operace: 'nahradit', hodnota: 1, autor: 'Claude', zduvodneni: 'x' })).rejects.toThrow();
    p.autor = 'Jakub';
    const b = await p.vyridNavrh('delic-napeti', n.id, true);
    expect(b.poznamky).toBe('Výstup je měkký.');
    expect((await p.nactiNavrhy('delic-napeti')).navrhy[0].stav).toBe('prijaty');
    await expect(p.vyridNavrh('delic-napeti', n.id, true)).rejects.toThrow(/vyřízen/);
    await p.pridejPozadavek('delic-napeti', 'Doplň výstupní odpor', 'doplnit');
    expect((await p.nactiNavrhy('delic-napeti')).pozadavky).toHaveLength(1);
    const h = await p.historie('delic-napeti');
    expect(h.some((x) => x.autor === 'Claude' && x.akce === 'navrh')).toBe(true);
  });

  it('poškozený soubor dá srozumitelnou chybu', async () => {
    const { fs, p } = await prostor();
    await fs.zapis('bloky/x/koncept/blok.json', '{"schema":"nics-blok/1","id":"x"}');
    await expect(p.nactiBalik('x', 'koncept')).rejects.toBeInstanceOf(ChybaFormatu);
    await fs.zapis('bloky/y/koncept/blok.json', '{neplatny');
    await expect(p.nactiBalik('y', 'koncept')).rejects.toThrow(/neplatný JSON/);
    const s = await p.seznamBloku();
    expect(s.find((b) => b.id === 'x')?.chyba).toBeTruthy();
  });
});
