# NotImportant Circuit Studio – program

Electron + TypeScript + React, simulace přes ngspice (sdílená knihovna, FFI `koffi`) v odděleném procesu.

## Požadavky

- Node.js 22+
- ngspice jako sdílená knihovna:
  - Linux: `apt install libngspice0 ngspice` (ověřeno s ngspice 42; balíček `ngspice` přináší modely XSPICE),
  - Windows: `ngspice.dll` do `resources/ngspice/win32/` nebo cesta v Předvolbách (neověřeno, viz `resources/ngspice/README.md`).

## Příkazy

| Příkaz | Co dělá |
|---|---|
| `npm install` | závislosti |
| `npm start` | sestaví a spustí desktopovou aplikaci |
| `npm run dev:web` | totéž rozhraní v prohlížeči na http://localhost:5180 (`npx vite` pro živé úpravy na :5173) |
| `npm test` | všechny testy Vitest (jádro + simulace + služby) |
| `npm run e2e` | E2E testy rozhraní v Chromiu (Playwright) |
| `npm run e2e:electron` | kouřový test Electronu (Linux přes `xvfb-run`) |
| `npm run typecheck` | kontrola typů |
| `npm run knihovna:test -- <prostor>` | spustí testy všech bloků v pracovním prostoru |
| `npm run mcp` | MCP server pro Clauda (stdio), prostor z `NICS_PROSTOR` |
| `npm run dist:win` | instalátor pro Windows (běžně ho staví CI) |
| `npm run ngspice:over` | ukáže, kterou knihovnu ngspice by aplikace načetla |

## Struktura

| Složka | Obsah |
|---|---|
| `jadro/` | čistý TypeScript bez UI: model, jednotky, geometrie, sítě, netlist, ERC, katalog, schémata souborů v1, export |
| `simulace/` | worker s libngspice a klient, který ho spouští |
| `sluzby/` | API programu (stejné pro Electron IPC, vývojový HTTP server i MCP) |
| `electron/` | hlavní proces a preload |
| `rozhrani/` | React: editor schémat, výsledky, bloky, přístroje, katalog, předvolby |
| `mcp/`, `cli/` | MCP server a příkazová řádka |
| `knihovna/ukazky/` | ukázkový pracovní prostor (generuje `npx tsx skripty/ukazky.ts`) |
| `testy/` | `jadro/`, `simulace/`, `reference/`, `sluzby/` (Vitest), `e2e/` (Playwright) |

## Proměnné prostředí

- `NICS_PROSTOR` – při startu vytvoří/otevře pracovní prostor (s ukázkami, pokud `NICS_UKAZKY` ≠ `0`).
- `NICS_DATA` – složka s předvolbami (místo výchozí složky aplikace).
- `NICS_NGSPICE_LIB` – přesná cesta ke knihovně ngspice.

## Claude ovládá běžící aplikaci (živé MCP)

Aplikace po spuštění poslouchá na `http://127.0.0.1:5181/mcp` (jen tento počítač; vypnout nebo změnit port jde v Předvolbách). V Claude Code:

```
claude mcp add --transport http nics-zivy http://127.0.0.1:5181/mcp
```

Claude pak vidí otevřený obvod (i neuložený), kreslí a mění schéma, spouští simulace, dělá snímek okna a má i všechny nástroje nad soubory prostoru. Jeho úpravy vrátí Ctrl+Z. Samostatný server `npm run mcp` (stdio) zůstává pro práci bez otevřené aplikace.

## Vyzkoušení na Windows

1. Na GitHubu otevři poslední úspěšný běh *Testy a sestavení* (záložka Actions) a stáhni artefakt **NotImportant-Circuit-Studio-Windows** (zip).
2. Uvnitř je `…-x64-instalator.exe` (instaluje do profilu, zástupce na ploše) a `…-x64-prenosna.exe` (spouští se bez instalace). Program není podepsaný, takže SmartScreen ukáže varování: *Další informace → Přesto spustit*.
3. Po spuštění vyber pracovní prostor (např. `E:\ČVUT\Obvody`) s ukázkami, otevři *Dva děliče za sebou* a stiskni F5: uzel A má ukázat 4 V a OUT 2 V.
4. Pro kontrolu Schmittova obvodu (modely XSPICE) otevři *Schmitt + LED* a spusť přechodový děj.

Instalátor (i přenosná verze) je také ve **Vydáních** (Releases) repozitáře: https://github.com/ItIsNotImportant-02/notimportant-circuit-studio/releases/latest

## Aktualizace z aplikace

Každý push na `main` nebo na pracovní větev postaví CI novou verzi `0.2.<číslo běhu>` a vydá ji na GitHubu (instalátor, `.blockmap`, `latest.yml`, poznámky = zpráva commitu). Nainstalovaná aplikace se při spuštění a pak každé 4 hodiny podívá na poslední vydání (electron-updater, repozitář je veřejný, žádný token). Když je novější, vpravo nahoře se ukáže *Nová verze …*: **Stáhnout a nainstalovat** stáhne jen rozdíl, **Restartovat a aktualizovat** aplikaci zavře, potichu nainstaluje a znovu spustí (neuložený obvod se předtím uloží). Odložený update se nainstaluje při příštím zavření.

- Předvolby → *Aktualizace aplikace*: verze, *Sama kontrolovat / Jen ručně*, *Zkontrolovat teď*.
- Přenosná verze se sama přepsat neumí, jen ukáže novou verzi a odkaz ke stažení.
- Test rozhraní bez sítě: `NICS_AKTUALIZACE_TEST=99.0.0` předstírá dostupnou verzi.
