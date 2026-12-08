/** Oddělený simulační proces: výsledky, pád ngspice, časový limit, zrušení. */
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import path from 'node:path';
import { SimulacniKlient, ChybaSimulace } from '../../simulace/klient';

const worker = path.resolve('dist/test/worker.mjs');
let k: SimulacniKlient;

beforeAll(async () => {
  await build({ entryPoints: ['simulace/worker.ts'], outfile: worker, bundle: true, platform: 'node', format: 'esm', external: ['koffi'], banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" }, logLevel: 'error' });
  k = new SimulacniKlient({ worker, casovyLimitMs: 1500 });
});
afterAll(() => k.ukonci());

// Výpočet, který běží dlouho, ale nežádá nesmyslný počet výstupních bodů (ngspice 47 by takový
// netlist rovnou odmítl): 10 000 bodů výstupu, ale krok nejvýš 1 ns přes 100 s simulace.
const DLOUHY = '* dlouhy\nV1 a 0 SIN(0 1 1Meg)\nR1 a b 1k\nC1 b 0 1n\n.tran 10m 100 0 1n\n.end';
const DELIC = '* d\nV1 in 0 DC 10\nR1 in out 10k\nR2 out 0 10k\n.op\n.end';

describe('simulační proces', () => {
  it('spustí netlist a vrátí vektory', async () => {
    const r = await k.simuluj(DELIC);
    expect(r.chyba).toBe(false);
    expect(r.analyzy[0].vektory.out.re[0]).toBeCloseTo(5, 9);
    const info = await k.info();
    expect(info.verze).toMatch(/^\d+/);
  });

  it('po pádu procesu se simulátor sám spustí znovu a práce pokračuje', async () => {
    const pid1 = (await k.info()).pid;
    await expect(k.vyvolejPad()).rejects.toBeInstanceOf(ChybaSimulace);
    const r = await k.simuluj(DELIC);
    expect(r.analyzy[0].vektory.out.re[0]).toBeCloseTo(5, 9);
    expect((await k.info()).pid).not.toBe(pid1);
  });

  it('příliš dlouhý výpočet se zastaví časovým limitem, další výpočet proběhne', async () => {
    const dlouhy = DLOUHY;
    const e = await k.simuluj(dlouhy).catch((x) => x);
    expect(e).toBeInstanceOf(ChybaSimulace);
    expect((e as ChybaSimulace).kod).toBe('casovy-limit');
    const r = await k.simuluj(DELIC);
    expect(r.analyzy[0].vektory.out.re[0]).toBeCloseTo(5, 9);
  });

  it('zrušení běžícího výpočtu a zahození čekajících (živý režim)', async () => {
    const dlouhy = DLOUHY;
    const p1 = k.simuluj(dlouhy).catch((x) => x);
    const p2 = k.simuluj(DELIC).catch((x) => x);
    await new Promise((r) => setTimeout(r, 200));
    k.zrus();
    expect(((await p1) as ChybaSimulace).kod).toBe('zruseno');
    expect(((await p2) as ChybaSimulace).kod).toBe('zruseno');
    const r = await k.simuluj(DELIC);
    expect(r.analyzy[0].vektory.out.re[0]).toBeCloseTo(5, 9);
  });

  it('chyba v netlistu se vrátí jako výsledek s chybou, proces běží dál', async () => {
    const r = await k.simuluj('* spatne\nV1 a 0 DC 1\nR1 a\n.op\n.end');
    expect(r.chyba).toBe(true);
    const r2 = await k.simuluj(DELIC);
    expect(r2.chyba).toBe(false);
  });

  it('rychlost pro živý režim: malý obvod pod 20 ms včetně přenosu mezi procesy', async () => {
    const casy: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t = performance.now();
      await k.simuluj(DELIC.replace('10k\nR2', `${10 + i}k\nR2`));
      casy.push(performance.now() - t);
    }
    casy.sort((a, b) => a - b);
    const median = casy[15];
    console.log(`medián přepočtu: ${median.toFixed(2)} ms`);
    expect(median).toBeLessThan(20);
  });
});
