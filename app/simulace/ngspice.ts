/**
 * Napojení na sdílenou knihovnu ngspice (ngspice.dll / libngspice.so) přes FFI (koffi).
 *
 * Tento modul běží v odděleném simulačním procesu (worker.ts). Když ngspice spadne
 * nebo se zasekne, proces se ukončí a klient (klient.ts) ho spustí znovu.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type { TypAnalyzy, VysledekAnalyzy, Vektor } from '../jadro/model';

const require = createRequire(import.meta.url);

export interface VysledekBehu {
  analyzy: VysledekAnalyzy[];
  vystup: string[];
  /** ngspice ohlásil chybu při načtení nebo výpočtu */
  chyba: boolean;
  trvaniMs: number;
}

/** Kde hledat knihovnu ngspice (v tomto pořadí). */
export function kandidatiKnihovny(resourcesDir?: string): string[] {
  const k: string[] = [];
  if (process.env.NICS_NGSPICE_LIB) k.push(process.env.NICS_NGSPICE_LIB);
  const zaklady = [resourcesDir, path.resolve(process.cwd(), 'resources')].filter(Boolean) as string[];
  for (const z of zaklady) {
    if (process.platform === 'win32') k.push(path.join(z, 'ngspice', 'win32', 'ngspice.dll'));
    else if (process.platform === 'darwin') k.push(path.join(z, 'ngspice', 'darwin', 'libngspice.dylib'));
    else k.push(path.join(z, 'ngspice', 'linux', 'libngspice.so'));
  }
  if (process.platform === 'win32') k.push('ngspice.dll');
  else if (process.platform === 'darwin') k.push('/opt/homebrew/lib/libngspice.dylib', '/usr/local/lib/libngspice.dylib', 'libngspice.dylib');
  else k.push('libngspice.so.0', 'libngspice.so', '/usr/lib/x86_64-linux-gnu/libngspice.so.0', '/usr/local/lib/libngspice.so');
  return k;
}

/**
 * Windows: ngspice.dll potřebuje vedle sebe sndfile.dll, samplerate.dll a libomp140.x86_64.dll.
 * Zavaděč Windows je ale hledá u .exe, ne u DLL – proto složku přidáme do PATH a závislosti
 * načteme předem plnou cestou (načtený modul se pak najde podle jména).
 */
function pripravZavislostiWindows(koffi: typeof import('koffi'), slozka: string) {
  const cesty = (process.env.PATH ?? '').split(';');
  if (!cesty.some((c) => c.toLowerCase() === slozka.toLowerCase())) process.env.PATH = `${slozka};${process.env.PATH ?? ''}`;
  for (const dll of ['libomp140.x86_64.dll', 'sndfile.dll', 'samplerate.dll']) {
    const c = path.join(slozka, dll);
    if (fs.existsSync(c)) {
      try {
        koffi.load(c);
      } catch {
        /* chybu ohlásí až načtení ngspice.dll */
      }
    }
  }
}

/** Složky s modely kódu XSPICE (*.cm), pokud je ngspice nenačte sám ze spinit. */
function slozkyCodeModelu(cestaKnihovny: string): string[] {
  const d = path.dirname(cestaKnihovny);
  return [
    path.join(d, 'ngspice'),
    path.join(d, '..', 'lib', 'ngspice'),
    path.join(d, 'lib', 'ngspice'),
    '/usr/lib/x86_64-linux-gnu/ngspice',
    '/usr/lib/ngspice',
    '/usr/local/lib/ngspice',
    '/opt/homebrew/lib/ngspice',
  ];
}

const TYPY_PLOTU: Array<[RegExp, TypAnalyzy]> = [
  [/^op/, 'op'],
  [/^dc/, 'dc'],
  [/^ac/, 'ac'],
  [/^tran/, 'tran'],
  [/^tf/, 'tf'],
  [/^noise/, 'noise'],
  [/^sens/, 'sens'],
  [/^pz/, 'pz'],
];

export class Ngspice {
  private koffi: typeof import('koffi');
  private lib: ReturnType<typeof import('koffi').load>;
  private f: Record<string, (...a: unknown[]) => unknown> = {};
  private vystup: string[] = [];
  private callbacks: unknown[] = [];
  private infoStruct: unknown;
  private komplex: unknown;
  /** ngspice ohlásil ukončení – knihovnu už nelze použít */
  ukoncen = false;
  readonly cesta: string;
  verze = '';

  constructor(resourcesDir?: string) {
    this.koffi = require('koffi');
    let posledni: unknown;
    let nalezeno: { lib: ReturnType<typeof import('koffi').load>; cesta: string } | undefined;
    for (const c of kandidatiKnihovny(resourcesDir)) {
      if (path.isAbsolute(c) && !fs.existsSync(c)) continue;
      try {
        if (process.platform === 'win32' && path.isAbsolute(c)) pripravZavislostiWindows(this.koffi, path.dirname(c));
        nalezeno = { lib: this.koffi.load(c), cesta: c };
        break;
      } catch (e) {
        posledni = e;
      }
    }
    if (!nalezeno) {
      throw new Error(`Knihovnu ngspice se nepodařilo načíst. Nastav cestu v Předvolbách nebo proměnnou NICS_NGSPICE_LIB. (${String(posledni)})`);
    }
    this.lib = nalezeno.lib;
    this.cesta = nalezeno.cesta;
    this.inicializuj();
  }

  private inicializuj() {
    const k = this.koffi;
    const SendChar = k.proto('int NicsSendChar(const char*, int, void*)');
    const SendStat = k.proto('int NicsSendStat(const char*, int, void*)');
    const ControlledExit = k.proto('int NicsControlledExit(int, bool, bool, int, void*)');
    const SendData = k.proto('int NicsSendData(void*, int, int, void*)');
    const SendInitData = k.proto('int NicsSendInitData(void*, int, void*)');
    const BGThreadRunning = k.proto('int NicsBGThreadRunning(bool, int, void*)');
    this.infoStruct = k.struct('NicsVectorInfo', { v_name: 'char*', v_type: 'int', v_flags: 'short', v_realdata: 'void*', v_compdata: 'void*', v_length: 'int' });
    this.komplex = k.struct('NicsComplex', { re: 'double', im: 'double' });
    this.f.init = this.lib.func('int ngSpice_Init(NicsSendChar*, NicsSendStat*, NicsControlledExit*, NicsSendData*, NicsSendInitData*, NicsBGThreadRunning*, void*)');
    this.f.circ = this.lib.func('int ngSpice_Circ(char**)');
    this.f.cmd = this.lib.func('int ngSpice_Command(const char*)');
    this.f.vec = this.lib.func('void* ngGet_Vec_Info(const char*)');
    this.f.curplot = this.lib.func('const char* ngSpice_CurPlot()');
    this.f.allplots = this.lib.func('char** ngSpice_AllPlots()');
    this.f.allvecs = this.lib.func('char** ngSpice_AllVecs(const char*)');
    this.f.running = this.lib.func('bool ngSpice_running()');

    const cbChar = k.register((s: string) => {
      if (s) this.vystup.push(s);
      return 0;
    }, k.pointer(SendChar));
    const cbStat = k.register(() => 0, k.pointer(SendStat));
    const cbExit = k.register((stav: number) => {
      this.ukoncen = true;
      this.vystup.push(`stderr ngspice se ukončil (stav ${stav})`);
      return 0;
    }, k.pointer(ControlledExit));
    this.callbacks.push(cbChar, cbStat, cbExit);
    const r = this.f.init(cbChar, cbStat, cbExit, null, null, null, null) as number;
    if (r !== 0) throw new Error(`ngSpice_Init vrátil ${r}.`);
    const v = this.vystup.find((x) => /ngspice-\d+/.test(x));
    this.verze = v ? (/ngspice-(\d+)/.exec(v)?.[1] ?? '') : '';
    this.nactiCodeModely();
  }

  /** Ověří, že jsou k dispozici modely XSPICE; když ne, načte je ručně. */
  private nactiCodeModely() {
    // zkusíme netlist s hradlem; když selže, načteme .cm ze známých složek
    const zkouska = ['* test xspice', 'A1 [a] [b] nics_test_adc', '.model nics_test_adc adc_bridge', 'V1 a 0 1', '.end'];
    this.vystup = [];
    this.f.circ([...zkouska, null]);
    const chybi = this.vystup.some((x) => /unknown|could not find|not found|error/i.test(x));
    this.prikaz('remcirc');
    if (!chybi) return;
    for (const slozka of slozkyCodeModelu(this.cesta)) {
      if (!fs.existsSync(slozka)) continue;
      const cm = fs.readdirSync(slozka).filter((x) => x.endsWith('.cm'));
      for (const soubor of cm) this.prikaz(`codemodel ${path.join(slozka, soubor).replace(/\\/g, '/')}`);
      if (cm.length) break;
    }
  }

  prikaz(p: string): number {
    return this.f.cmd(p) as number;
  }

  private seznam(ptr: unknown): string[] {
    if (!ptr) return [];
    const k = this.koffi;
    const vysl: string[] = [];
    for (let i = 0; i < 100000; i++) {
      const p = k.decode(ptr, i * 8, 'char*') as string | null;
      if (!p) break;
      vysl.push(p);
    }
    return vysl;
  }

  private ctiVektor(plot: string, jmeno: string): Vektor | undefined {
    const k = this.koffi;
    const ptr = this.f.vec(`${plot}.${jmeno}`);
    if (!ptr) return undefined;
    const info = k.decode(ptr, this.infoStruct as never) as { v_name: string; v_type: number; v_realdata: unknown; v_compdata: unknown; v_length: number };
    const n = info.v_length;
    if (n <= 0) return { nazev: jmeno, re: [] };
    if (info.v_realdata) {
      const data = k.decode(info.v_realdata, 'double', n) as Float64Array | number[];
      return { nazev: jmeno, re: Array.from(data), jednotka: jednotkaTypu(info.v_type) };
    }
    if (info.v_compdata) {
      const data = k.decode(info.v_compdata, 'double', 2 * n) as Float64Array | number[];
      const re = new Array<number>(n);
      const im = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        re[i] = data[2 * i];
        im[i] = data[2 * i + 1];
      }
      return { nazev: jmeno, re, im, jednotka: jednotkaTypu(info.v_type) };
    }
    return { nazev: jmeno, re: [] };
  }

  /** Načte netlist, spustí všechny analýzy a vrátí výsledky. */
  simuluj(netlist: string): VysledekBehu {
    if (this.ukoncen) throw new Error('ngspice byl ukončen, je potřeba restart procesu.');
    const start = performance.now();
    this.prikaz('destroy all');
    this.prikaz('remcirc');
    this.vystup = [];
    const radky = netlist.split(/\r?\n/);
    const rc = this.f.circ([...radky, null]) as number;
    const poNacteni = [...this.vystup];
    const chybaNacteni = rc !== 0 || poNacteni.some((x) => /^stderr\s+(error|.*\berror\b)/i.test(x) || /circuit not parsed|not a valid .* line|ignored!/i.test(x));
    if (chybaNacteni) {
      return { analyzy: [], vystup: this.vystup, chyba: true, trvaniMs: performance.now() - start };
    }
    const predtim = new Set(this.seznam(this.f.allplots()));
    const rcRun = this.f.cmd('run') as number;
    const plots = this.seznam(this.f.allplots()).filter((p) => !predtim.has(p) && p !== 'const');
    const analyzy: VysledekAnalyzy[] = [];
    for (const plot of plots.reverse()) {
      const vektory: Record<string, Vektor> = {};
      for (const v of this.seznam(this.f.allvecs(plot))) {
        const data = this.ctiVektor(plot, v);
        if (data) vektory[v.toLowerCase()] = data;
      }
      const typ = TYPY_PLOTU.find(([re]) => re.test(plot))?.[1] ?? 'neznama';
      analyzy.push({ plot, typ, osa: osaPlotu(typ, vektory), vektory });
    }
    const chyba = rcRun !== 0 || this.ukoncen || this.vystup.some((x) => /^stderr\s+.*(error|aborted|timestep too small|singular matrix)/i.test(x));
    return { analyzy, vystup: this.vystup, chyba, trvaniMs: performance.now() - start };
  }
}

function jednotkaTypu(t: number): string | undefined {
  // typy vektorů ngspice: 1 time, 2 frequency, 3 voltage, 4 current
  switch (t) {
    case 1:
      return 's';
    case 2:
      return 'Hz';
    case 3:
      return 'V';
    case 4:
      return 'A';
    default:
      return undefined;
  }
}

function osaPlotu(typ: TypAnalyzy | 'neznama', v: Record<string, Vektor>): string | undefined {
  if (typ === 'tran' && v.time) return 'time';
  if ((typ === 'ac' || typ === 'noise') && v.frequency) return 'frequency';
  if (typ === 'dc') {
    const kandidat = Object.keys(v).find((k) => /-sweep$/.test(k) || k === 'temp-sweep' || k === 'res-sweep');
    return kandidat;
  }
  return undefined;
}
