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

## Projekty na Google Disku (doporučeno)

1. Na každý počítač nainstaluj **Google Disk pro počítače** (drive.google.com → Stáhnout) a přihlas se. Objeví se jednotka `G:` se složkou *Můj disk*.
2. V aplikaci: Předvolby → Cloud → **Uložit projekty na Google Disk**. Současné projekty se zkopírují do `G:\Můj disk\NotImportant Circuit Studio` a otevřou se odtud. Původní složka zůstane jako záloha.
3. Na druhém počítači stejné tlačítko ukáže **Otevřít projekty z: Google Disk**.

Synchronizaci dělá Google. Aplikace hlídá složku: změny z jiného počítače se samy ukážou v seznamech a otevřený obvod se načte znovu, když v něm nemáš neuložené změny. Když uložíš obvod, který mezitím uložil jiný počítač, jeho verze se schová vedle jako `obvody/<id>/konflikt-….json`. Vpravo nahoře je štítek ☁ Google Disk. Stejně funguje OneDrive nebo Dropbox, případně *Vybrat složku ručně…*.

## Vlastní server místo Google Disku (pokročilé)

Obvody, bloky, díly a modely můžou být na serveru. Každý počítač si je po přihlášení stáhne do místní kopie (`<data aplikace>/cloud/<jméno>@<server>`), pracuje s ní i offline a změny si se serverem vyměňuje sám: po každém uložení a každých 20 s. Server si drží všechny starší verze souborů (`cloud-server/data/<jméno>/historie`). Když se stejný soubor změní na dvou počítačích zároveň, platí verze ze serveru a místní verze se uloží do `.nics-konflikty/`.

**Server** je tvůj počítač, který je pořád zapnutý:
1. Předvolby → Cloud → *Server na tomto počítači*: **Zapnuto** (port 5190), přidej uživatele (jméno + heslo).
2. Zaškrtni *Spouštět server po přihlášení do Windows na pozadí*: server pak běží i bez otevřeného okna (ikona mraku u hodin, pravým tlačítkem Otevřít / Ukončit).
3. Windows se při prvním zapnutí zeptá na bránu firewall: povol *Soukromé sítě*.

**Přístup odkudkoli:** nainstaluj [Tailscale](https://tailscale.com) na server i na notebook (zdarma, šifrované spojení, nic se nepřesměrovává na routeru). Na notebooku se pak přihlas adresou Tailscale serveru (`100.x.y.z`, port se doplní sám). Doma stačí adresa z Předvoleb (`192.168…:5190`). Holé přesměrování portu na routeru nedoporučuju, spojení není šifrované.

**Klient:** Předvolby → Cloud → *Můj účet* (nebo obrazovka výběru prostoru): adresa serveru, jméno, heslo. Stav je vpravo nahoře (☁ jméno · synchronizováno / offline / chyba), tam je i *Synchronizovat teď*. I na samotném serveru se přihlas (adresa `127.0.0.1`), ať pracuješ se stejnými projekty.

Bez okna jde server spustit i ručně: `node dist/cloud/server.mjs --data <složka> --port 5190` (uživatel: `--uzivatel jakub --heslo …`).

## Aktualizace z aplikace

Každý push na `main` nebo na pracovní větev postaví CI novou verzi `0.2.<číslo běhu>` a vydá ji na GitHubu (instalátor, `.blockmap`, `latest.yml`, poznámky = zpráva commitu). Nainstalovaná aplikace se při spuštění a pak každé 4 hodiny podívá na poslední vydání (electron-updater, repozitář je veřejný, žádný token). Když je novější, vpravo nahoře se ukáže *Nová verze …*: **Stáhnout a nainstalovat** stáhne jen rozdíl, **Restartovat a aktualizovat** aplikaci zavře, potichu nainstaluje a znovu spustí (neuložený obvod se předtím uloží). Odložený update se nainstaluje při příštím zavření.

- Předvolby → *Aktualizace aplikace*: verze, *Sama kontrolovat / Jen ručně*, *Zkontrolovat teď*.
- Přenosná verze se sama přepsat neumí, jen ukáže novou verzi a odkaz ke stažení.
- Test rozhraní bez sítě: `NICS_AKTUALIZACE_TEST=99.0.0` předstírá dostupnou verzi.
