import { describe, it, expect, beforeAll } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Sluzby } from '../../sluzby/sluzby';
import { vytvorServer } from '../../mcp/nastroje';
import { najdiAnalyzu, napetiPracovnihoBodu, napetiUzlu, modul, mezniKmitocet } from '../../jadro/vysledky';
import { sim } from '../sim';

const tady = path.dirname(fileURLToPath(import.meta.url));
const ukazky = path.resolve(tady, '..', '..', 'knihovna', 'ukazky');

let s: Sluzby;
let dir: string;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nics-sluzby-'));
  s = new Sluzby({ souborPredvoleb: path.join(dir, 'predvolby.json'), ukazky, simulator: sim });
  await s.nactiPredvolby();
  await s.vytvorProstor(path.join(dir, 'prostor'), true);
});

describe('ukázkový pracovní prostor', () => {
  it('všechny bloky projdou testy', async () => {
    const v = await s.testujKnihovnu();
    expect(v.length).toBeGreaterThanOrEqual(5);
    for (const b of v) {
      expect(b.vysledky.length, b.id).toBeGreaterThan(0);
      for (const t of b.vysledky) expect(t.ok, `${b.id} ${JSON.stringify(t)}`).toBe(true);
    }
  });

  it('přehled ukazuje obvody, bloky a kde se bloky používají', async () => {
    const p = await s.prehled();
    expect(p.obvody.map((o) => o.id).sort()).toEqual(['dva-delice', 'invertujici-zesilovac', 'kompenzace-sondy', 'schmitt-led']);
    const delic = p.bloky.find((b) => b.id === 'delic-napeti')!;
    expect(delic.verze).toContain(1);
  });

  it('dva děliče za sebou: zatížení prvního děliče (A = 4 V, OUT = 2 V)', async () => {
    const o = await s.nactiObvod('dva-delice');
    const r = await s.simuluj(o);
    expect(r.ok, JSON.stringify(r.hlaseni)).toBe(true);
    const op = napetiPracovnihoBodu(najdiAnalyzu(r, 'op')!, r.mapa!);
    expect(op.A).toBeCloseTo(4, 6);
    expect(op.OUT).toBeCloseTo(2, 6);
  });

  it('kompenzace sondy: AC přenos je plochý 0,1 při C1 = 2,222 pF', async () => {
    const o = await s.nactiObvod('kompenzace-sondy');
    const r = await s.simuluj(o);
    expect(r.ok, JSON.stringify(r.hlaseni)).toBe(true);
    const ac = najdiAnalyzu(r, 'ac')!;
    const m = modul(napetiUzlu(ac, r.mapa!, 'OSC')!);
    const vin = modul(napetiUzlu(ac, r.mapa!, 'HROT')!);
    const k = m.map((x, i) => x / vin[i]);
    expect(Math.min(...k)).toBeGreaterThan(0.0995);
    expect(Math.max(...k)).toBeLessThan(0.1005);
  });

  it('Schmitt + LED: výstup hradla přepíná a LED proud je kladný', async () => {
    const o = await s.nactiObvod('schmitt-led');
    const r = await s.simuluj(o);
    expect(r.ok, JSON.stringify(r.hlaseni)).toBe(true);
    const tr = najdiAnalyzu(r, 'tran')!;
    const y = napetiUzlu(tr, r.mapa!, 'Y')!.re;
    expect(Math.max(...y)).toBeGreaterThan(4.5);
    expect(Math.min(...y)).toBeLessThan(0.5);
  });

  it('invertující zesilovač: ideální −10, reálný LM358 má f₋₃dB ≈ GBW/11', async () => {
    const o = await s.nactiObvod('invertujici-zesilovac');
    const id = await s.simuluj(o, { analyzy: [{ typ: 'ac', rozmitani: 'dec', bodu: 50, od: '10', do: '10Meg' }] });
    expect(id.ok, JSON.stringify(id.hlaseni)).toBe(true);
    const ac = najdiAnalyzu(id, 'ac')!;
    expect(modul(napetiUzlu(ac, id.mapa!, 'OUT')!)[0]).toBeCloseTo(10, 3);
    const re = await s.simuluj(o, { uroven: 'realna', analyzy: [{ typ: 'ac', rozmitani: 'dec', bodu: 50, od: '10', do: '10Meg' }] });
    expect(re.ok, JSON.stringify(re.hlaseni)).toBe(true);
    const ac2 = najdiAnalyzu(re, 'ac')!;
    const f = ac2.vektory.frequency.re;
    const fm = mezniKmitocet(f, modul(napetiUzlu(ac2, re.mapa!, 'OUT')!));
    expect(fm).toBeGreaterThan(50e3);
    expect(fm).toBeLessThan(150e3);
  });

  it('přijetí návrhu Clauda změní koncept a zapíše se do historie', async () => {
    const n = await s.navrhy('delic-se-sledovacem');
    const cekajici = n.navrhy.filter((x) => x.stav === 'cekajici');
    expect(cekajici.length).toBe(2);
    const b = await s.vyridNavrh('delic-se-sledovacem', cekajici[0].id, true);
    expect(b.blok.vzorce.some((v) => v.id === 'rvyst')).toBe(true);
    const n2 = await s.navrhy('delic-se-sledovacem');
    expect(n2.navrhy.find((x) => x.id === cekajici[0].id)!.stav).toBe('prijaty');
  });

  it('export BOM a KiCad netlistu ukázkového obvodu', async () => {
    const o = await s.nactiObvod('schmitt-led');
    const bom = (await s.export(o, 'bom')) as { text: string };
    expect(bom.text).toContain('74HC14');
    const kicad = (await s.export(o, 'kicad')) as { text: string };
    expect(kicad.text).toContain('(export (version "E")');
  });
});

describe('MCP server pro Claude Code', () => {
  it('nástroje: seznam, testy, simulace, návrh', async () => {
    const server = await vytvorServer(s);
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(b);
    const nastroje = (await c.listTools()).tools.map((t) => t.name);
    expect(nastroje).toEqual(expect.arrayContaining(['seznam_bloku', 'nacti_blok', 'netlist_bloku', 'simuluj_blok', 'spust_testy_bloku', 'simuluj_obvod', 'vyhledej_dil', 'navrhni_zmenu', 'pozadavky']));
    const txt = async (name: string, args: Record<string, unknown>) => {
      const r = (await c.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      return r.content[0].text;
    };
    expect(await txt('seznam_bloku', {})).toContain('delic-napeti');
    expect(await txt('netlist_bloku', { id: 'rc-dolni-propust' })).toMatch(/\.subckt/i);
    expect(await txt('spust_testy_bloku', { id: 'delic-napeti', verze: 1 })).toContain('"ok": true');
    expect(await txt('simuluj_blok', { id: 'delic-napeti', verze: 1, parametry: { R1: '1k', R2: '9k' }, vzorec: 'prenos' })).toMatch(/0[.,]9/);
    expect(await txt('vyhledej_dil', { text: '74HC' })).toContain('74hc14');
    expect(await txt('pozadavky', {})).toContain('delic-se-sledovacem');
    await txt('navrhni_zmenu', { id: 'rc-dolni-propust', cesta: '/poznamky', operace: 'nahradit', hodnota: 'nové poznámky', zduvodneni: 'test' });
    const n = await s.navrhy('rc-dolni-propust');
    expect(n.navrhy.some((x) => x.autor === 'Claude' && x.stav === 'cekajici')).toBe(true);
    await c.close();
  });
});
