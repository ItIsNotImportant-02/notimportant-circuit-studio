# NotImportant Circuit Studio – stav projektu

> Předávací dokument pro pokračování v jiném chatu nebo v Claude Project. Aktualizováno 2026-12-01.

## Co to je

Vlastní program pro Windows: simulátor elektrických obvodů pro studium na ČVUT FEL (EMB, EP…). Probrané obvody se ukládají jako **bloky** (dělič napětí, převodník Z→U…) a z bloků se skládají **obvody**. Simulační engine je **ngspice**. Cíl: plnohodnotný a spolehlivý simulátor na úrovni VŠ, od ideálních součástek přes reálné modely po konkrétní díly z TME/GME, později export do KiCadu.

## Kde co je

| Co | Kde |
|---|---|
| Architektura (technika, data, simulace, projekty, spolupráce s Claudem, katalog, přístroje) | `E:\ČVUT\Simulator\ARCHITEKTURA.md` |
| Návrh rozhraní (obrazovky, motivy, interakce, co ověřit) | `E:\ČVUT\Simulator\DESIGN.md` |
| Makety – 10 obrazovek, přepínatelné motivy | artefakt https://claude.ai/artifact/3FMv8cVRxNmCtDWHYRMGeN, zdroj `E:\ČVUT\Simulator\design\project\` |

## Fáze

**Plánování a návrh je hotový (v0.3). Kód zatím neexistuje.** Nic se neprogramuje, dokud to Jakub neřekne.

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

1. Ověřit technické předpoklady (DESIGN.md kap. 8), hlavně **prototyp etapy 0**: ngspice.dll v Electronu na Windows, rychlost přepočtu pro živý režim.
2. Rozhodnout umístění pracovního prostoru (složka s obvody a bloky) a git ano/ne.
3. Navrhnout JSON schéma bloku v1 a vyzkoušet celý cyklus na bloku Dělič napětí.
4. Přepsat v maketách nápis „SIMULÁTOR“ na nový název.

## Jak s Jakubem pracovat

- Odpovídat česky, stručně a srozumitelně. Jakub se elektrotechniku teprve učí, nové pojmy vysvětlit na příkladu (osvědčilo se vysvětlit frekvenční analýzu na kompenzovaném děliči).
- Rozhodnutí o rozsahu a vzhledu dělá Jakub. Claude navrhuje a doporučuje.
