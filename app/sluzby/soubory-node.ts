/** Soubory pracovního prostoru na disku (Node / Electron). */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Soubory } from '../jadro/prostor';

export class DiskoveSoubory implements Soubory {
  /** `priZmene` se zavolá po každém zápisu nebo smazání (synchronizace s cloudem). */
  constructor(
    readonly koren: string,
    private readonly priZmene: () => void = () => undefined,
  ) {}

  private cesta(c: string): string {
    const p = path.resolve(this.koren, ...c.split('/').filter(Boolean));
    const rel = path.relative(this.koren, p);
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Cesta ${c} vede mimo pracovní prostor.`);
    return p;
  }

  async cti(c: string) {
    return fs.readFile(this.cesta(c), 'utf8');
  }

  async zapis(c: string, obsah: string) {
    const p = this.cesta(c);
    await fs.mkdir(path.dirname(p), { recursive: true });
    // zápis přes dočasný soubor: při pádu nezůstane rozepsaný soubor
    const tmp = `${p}.${process.pid}.tmp`;
    await fs.writeFile(tmp, obsah, 'utf8');
    try {
      await fs.rename(tmp, p);
    } catch (e) {
      // Windows: přepis souboru jen pro čtení / zamčeného souboru
      await fs.rm(tmp, { force: true });
      throw e;
    }
    this.priZmene();
  }

  async existuje(c: string) {
    try {
      await fs.access(this.cesta(c));
      return true;
    } catch {
      return false;
    }
  }

  async seznam(c: string) {
    try {
      const polozky = await fs.readdir(this.cesta(c), { withFileTypes: true });
      return polozky.filter((p) => !p.name.startsWith('.') || p.name === '.gitignore').map((p) => ({ nazev: p.name, slozka: p.isDirectory() }));
    } catch {
      return [];
    }
  }

  async vytvorSlozku(c: string) {
    await fs.mkdir(this.cesta(c), { recursive: true });
  }

  async smaz(c: string) {
    await fs.rm(this.cesta(c), { recursive: true, force: true });
    this.priZmene();
  }

  async zamkni(c: string) {
    await fs.chmod(this.cesta(c), 0o444);
  }
}
