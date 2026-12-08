# NotImportant Circuit Studio – stav projektu

> Předávací dokument pro pokračování v jiném chatu nebo v Claude Project. Aktualizováno 2026-12-02.

## Co to je

Vlastní program pro Windows: simulátor elektrických obvodů pro studium na ČVUT FEL (EMB, EP…). Probrané obvody se ukládají jako **bloky** (dělič napětí, převodník Z→U…) a z bloků se skládají **obvody**. Simulační engine je **ngspice**. Cíl: plnohodnotný a spolehlivý simulátor na úrovni VŠ, od ideálních součástek přes reálné modely po konkrétní díly z TME/GME, později export do KiCadu.

## Kde co je

| Co | Kde |
|---|---|
| Architektura (technika, data, simulace, projekty, spolupráce s Claudem, katalog, přístroje) | `E:\ČVUT\Simulator\ARCHITEKTURA.md` |
| Návrh rozhraní (obrazovky, motivy, interakce, co ověřit) | `E:\ČVUT\Simulator\DESIGN.md` |
| Program (zdroj, testy, ukázky) | `app/` |
| Makety – 10 obrazovek, přepínatelné motivy | artefakt https://claude.ai/artifact/3FMv8cVRxNmCtDWHYRMGeN, zdroj `E:\ČVUT\Simulator\design\project\` |

## Fáze

**Etapa 1 naprogramovaná (noc 1.–2. 12. 2026), větev `claude/project-thread-9pjejq`.** Kód je ve složce `app/`, jak spustit viz [app/README.md](app/README.md).

### Hotovo a ověřeno testy (Linux)

| Část | Kde | Ověření |
|---|---|---|
| Jádro: datový model, jednotky, geometrie schématu, sítě, netlist, ERC, katalog, schémata souborů v1, export (BOM, KiCad, SPICE) | `app/jadro/` | 82 jednotkových testů |
| Simulace přes libngspice (FFI koffi) v odděleném procesu: OP, DC, AC, přechodový děj, šum, rozmítání parametru, 3 úrovně modelu | `app/simulace/` | testy proti ručnímu výpočtu (dělič, RC, kompenzovaný dělič, OZ…) |
| Služby (prostor, bloky s verzemi, návrhy od Clauda, testy bloků, přístroje, TME) | `app/sluzby/` | 9 testů služeb |
| MCP server pro Clauda (7 nástrojů) a CLI `test-knihovny` | `app/mcp/`, `app/cli/` | test přes InMemoryTransport + ruční běh |
| Ukázkový prostor: 5 bloků z výuky, 4 obvody | `app/knihovna/ukazky/` | všechny testy bloků projdou |
| Rozhraní: domov, editor schémat (kreslení, živá simulace, napětí barvou, animace proudu, rozbalení bloku), výsledky (tabulka, grafy, průběhy, netlist), karta a editor bloku, přístroje, katalog, předvolby se 4 motivy | `app/rozhrani/` | 10 E2E testů v prohlížeči (Playwright) |
| Desktopová aplikace Electron (IPC, menu, worker) | `app/electron/` | kouřový test Electronu, i zabalené Linux verze |

Celkem: 134 testů Vitest + 11 E2E, vše prochází.

### Neověřeno

- **Windows:** instalátor staví GitHub Actions (`.github/workflows/sestaveni.yml`) na `windows-latest` s oficiálním ngspice 47 (`skripty/stahni-ngspice.mjs`, ověřené SHA-256) a spouští na něm testy i zabalenou aplikaci. Na skutečném PC zatím nevyzkoušeno.
- **TME API:** klient napsaný podle dokumentace, bez tokenu nevyzkoušený.
- Výkon živého režimu na větších obvodech (na ukázkách přepočet ~5–10 ms).

## Rozhodnutí potvrzená Jakubem (2. 12. 2026)

1. **Umístění pracovního prostoru:** volí se v Předvolbách (první spuštění nabídne složku). Doporučení `E:\ČVUT\Obvody`, jinak `Dokumenty\NotImportant Circuit Studio`. Prostor je obyčejná složka `obvody/`, `bloky/`, `dily/`, `modely/`, `motivy/`, `schema/`.
2. **Git v prostoru:** ano, doporučeno, ale program ho nevytváří sám. Prostor dostane `.gitignore` (bez mezipaměti výsledků a tajných údajů), `git init` udělá Jakub. Historie bloků je i bez gitu v `historie.json`.
3. **JSON schéma v1** (`app/jadro/schemata.ts`, kopie v `prostor/schema/*.schema.json`): každý soubor nese `"schema": "nics-blok/1"` apod. Nové nepovinné pole = stejná verze; přejmenování nebo změna významu = nová verze a k ní převod ze staré verze v `schemata.ts`. Blok: `blok.json` (rozhraní, parametry, vnitřek, vzorce), `testy.json`, `navrhy.json`, `historie.json`, verze ve `verze/v1/…` jsou jen pro čtení.

## Hlavní rozhodnutí

- Název: **NotImportant Circuit Studio**.
- Technika: Electron + TypeScript + React. ngspice jako sdílená knihovna v odděleném procesu. Jádro (datový model, netlist, kontroly) je čistý TypeScript bez UI.
- Součástky mají 3 úrovně modelu: **ideální → reálná → konkrétní díl**. Bloky se staví nejdřív z ideálních, porovnání úrovní se překrývá v grafech.
- **Dva druhy projektů:** obvody a bloky. Blok není podprojekt obvodu. Žije v knihovně s verzemi (koncept → v1, v2…), obvod ho používá v konkrétní verzi.
- **Spolupráce s Claudem:** blok = složka textových souborů. Claude zapisuje jen návrhy (`navrhy.json`), Jakub je přijímá nebo zamítá. Ověřuje přes MCP server programu (simulace, testy).
- Rozložení okna: nahoře pás nástrojů (včetně „Vložit blok“ z knihovny), vlevo struktura obvodu, vpravo vlastnosti vybraného, dole výsledky. Pohled Bloky / Součástky pro celý obvod.
- Vzhled: 4 motivy (Laboratorní papír – výchozí, Osciloskop, Blueprint, Grafit) + vlastní motivy jako JSON. Jakub nechce „AI vzhled“.
- Katalog dílů: TME jako hlavní zdroj (API, token zadá Jakub sám), GME ručně / odkazem. Generický díl vs. konkrétní výrobek (MPN).
- Přístroje realisticky jako v labu: osciloskop 4+8 kanálů (MSO), multimetr s nejistotou jako v EMB, generátor, laboratorní zdroj. Přepínač ideální/reálný.
- Přechodový děj se přehrává v čase. Panel Průběhy jako ve Falstadu. Logika jako H/L na vodičích a na logických kanálech osciloskopu.
- ESP32 / mikrokontroléry a výběr bloků podle požadavků: až později. Export do KiCadu: jen náčrt.

## Další kroky

1. Vyzkoušet instalátor z GitHub Actions na Jakubově PC (Windows) – postup v `app/README.md`.
2. Projít a sloučit PR.
3. Vyzkoušet TME API s vlastním tokenem.
4. Další bloky z EMB/EP, mikrokontroléry a výběr bloků podle požadavků (později).

## Jak s Jakubem pracovat

- Odpovídat česky, stručně a srozumitelně. Jakub se elektrotechniku teprve učí, nové pojmy vysvětlit na příkladu (osvědčilo se vysvětlit frekvenční analýzu na kompenzovaném děliči).
- Rozhodnutí o rozsahu a vzhledu dělá Jakub. Claude navrhuje a doporučuje.
