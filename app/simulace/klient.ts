/**
 * Klient simulačního procesu: fronta úloh, časový limit, zrušení výpočtu a restart při pádu.
 */
import { fork, type ChildProcess } from 'node:child_process';
import type { VysledekBehu } from './ngspice';

export class ChybaSimulace extends Error {
  constructor(
    zprava: string,
    public readonly kod: 'zruseno' | 'casovy-limit' | 'pad' | 'ngspice' | 'nedostupne',
  ) {
    super(zprava);
    this.name = 'ChybaSimulace';
  }
}

export interface MoznostiKlienta {
  /** cesta ke zkompilovanému worker.mjs */
  worker: string;
  resourcesDir?: string;
  casovyLimitMs?: number;
  /** spustit worker přes konkrétní node (v Electronu se použije vestavěný) */
  execPath?: string;
}

interface Uloha {
  id: number;
  zprava: Record<string, unknown>;
  hotovo: (v: unknown) => void;
  chyba: (e: Error) => void;
  casovac?: NodeJS.Timeout;
}

export class SimulacniKlient {
  private proces?: ChildProcess;
  private pripraven?: Promise<void>;
  private fronta: Uloha[] = [];
  private bezici?: Uloha;
  private dalsiId = 1;
  /** kolikrát byl proces restartován (pro diagnostiku a testy) */
  restartu = 0;
  private ukonceno = false;

  constructor(private readonly m: MoznostiKlienta) {}

  private spust(): Promise<void> {
    if (this.pripraven) return this.pripraven;
    this.pripraven = new Promise((resolve, reject) => {
      const p = fork(this.m.worker, [], {
        serialization: 'advanced',
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        execPath: this.m.execPath,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NICS_RESOURCES: this.m.resourcesDir ?? '' },
      });
      this.proces = p;
      let stderr = '';
      p.stderr?.on('data', (d) => (stderr = (stderr + String(d)).slice(-4000)));
      const prvni = (z: { typ?: string; ok?: boolean; chyba?: string }) => {
        if (z.typ !== 'pripraven') return;
        p.off('message', prvni);
        if (z.ok) resolve();
        else reject(new ChybaSimulace(z.chyba ?? 'ngspice nelze spustit.', 'nedostupne'));
      };
      p.on('message', prvni);
      p.on('message', (z: { id?: number; ok: boolean; data?: unknown; chyba?: string }) => this.prijato(z));
      p.on('exit', (kod) => {
        const bylo = this.bezici;
        this.proces = undefined;
        this.pripraven = undefined;
        if (bylo) {
          clearTimeout(bylo.casovac);
          this.bezici = undefined;
          if (!(bylo as Uloha & { zrusena?: boolean }).zrusena) {
            bylo.chyba(new ChybaSimulace(`Simulátor neočekávaně skončil (kód ${kod}). Práce je v pořádku, simulátor se spustí znovu.${stderr ? ` ${stderr.trim().split('\n').pop()}` : ''}`, 'pad'));
          }
        }
        if (!this.ukonceno) {
          this.restartu++;
          queueMicrotask(() => this.dalsi());
        }
      });
      p.on('error', (e) => reject(new ChybaSimulace(`Simulační proces nelze spustit: ${e.message}`, 'nedostupne')));
    });
    // neúspěšný start nesmí zablokovat další pokusy
    this.pripraven.catch(() => {
      this.pripraven = undefined;
    });
    return this.pripraven;
  }

  private prijato(z: { id?: number; ok: boolean; data?: unknown; chyba?: string }) {
    const u = this.bezici;
    if (!u || z.id !== u.id) return;
    clearTimeout(u.casovac);
    this.bezici = undefined;
    if (z.ok) u.hotovo(z.data);
    else u.chyba(new ChybaSimulace(z.chyba ?? 'Neznámá chyba simulátoru.', 'ngspice'));
    this.dalsi();
  }

  private async dalsi() {
    if (this.bezici || this.fronta.length === 0 || this.ukonceno) return;
    const u = this.fronta.shift()!;
    this.bezici = u;
    try {
      await this.spust();
    } catch (e) {
      this.bezici = undefined;
      u.chyba(e as Error);
      this.dalsi();
      return;
    }
    if (this.bezici !== u) return;
    const limit = this.m.casovyLimitMs ?? 60000;
    u.casovac = setTimeout(() => {
      (u as Uloha & { zrusena?: boolean }).zrusena = true;
      u.chyba(new ChybaSimulace(`Simulace trvala déle než ${Math.round(limit / 1000)} s a byla zastavena.`, 'casovy-limit'));
      this.proces?.kill('SIGKILL');
    }, limit);
    this.proces!.send({ ...u.zprava, id: u.id });
  }

  private zarad<T>(zprava: Record<string, unknown>): Promise<T> {
    return new Promise<T>((hotovo, chyba) => {
      this.fronta.push({ id: this.dalsiId++, zprava, hotovo: hotovo as (v: unknown) => void, chyba });
      this.dalsi();
    });
  }

  simuluj(netlist: string): Promise<VysledekBehu> {
    return this.zarad<VysledekBehu>({ typ: 'simuluj', netlist });
  }

  info(): Promise<{ verze: string; cesta: string; pid: number }> {
    return this.zarad({ typ: 'info' });
  }

  /** Jen pro testy: vyvolá pád simulačního procesu. */
  vyvolejPad(): Promise<unknown> {
    return this.zarad({ typ: 'pad' });
  }

  /** Zahodí čekající úlohy (např. při živém režimu, kdy je důležitá jen poslední změna). */
  zahodCekajici(): number {
    const n = this.fronta.length;
    for (const u of this.fronta.splice(0)) u.chyba(new ChybaSimulace('Výpočet nahrazen novější změnou.', 'zruseno'));
    return n;
  }

  /** Zruší běžící výpočet (ukončí proces, ten se spustí znovu při další úloze). */
  zrus(): void {
    this.zahodCekajici();
    const u = this.bezici;
    if (u) {
      (u as Uloha & { zrusena?: boolean }).zrusena = true;
      clearTimeout(u.casovac);
      u.chyba(new ChybaSimulace('Výpočet byl zrušen.', 'zruseno'));
      this.proces?.kill('SIGKILL');
    }
  }

  /** Ukončí proces; při další úloze se spustí znovu (např. po změně cesty k ngspice). */
  restartuj(): void {
    this.proces?.kill();
  }

  ukonci(): void {
    this.ukonceno = true;
    this.zahodCekajici();
    this.proces?.kill();
  }
}
