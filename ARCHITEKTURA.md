# NotImportant Circuit Studio – architektura

> Stav: **návrh (plánovací fáze)** · verze dokumentu 0.3 · 2026-12-01
> Název programu: **NotImportant Circuit Studio** (rozhodnuto 2026-12-01)

---

## 1. Cíl a principy

Plnohodnotný a spolehlivý simulátor elektrických obvodů pro Windows. Během studia na FEL (EP, EMB a další předměty) se do něj postupně přidávají **bloky**, tedy obvody probrané ve výuce (dělič napětí, převodník Z→U, filtr, zesilovač…). Z bloků se pak skládají větší obvody, simulují se a nakonec se převedou do KiCadu na DPS.

**Principy:**

1. **Od ideálu k realitě.** Každý obvod se nejdřív postaví z ideálních součástek, tak jak se probírá ve výuce. Potom se přepne na reálné modely a nakonec na konkrétní součástky z obchodu. Program umí obě verze vedle sebe porovnat.
2. **Blok = znalost.** Blok není jen kus schématu. Nese i vzorce, parametry, charakteristiky, poznámky a ověření, že simulace odpovídá teorii.
3. **Hierarchie bez ztráty detailu.** Každý blok jde kdykoli rozbalit na skutečné součástky a zase sbalit.
4. **Spolehlivost před efekty.** Výsledkům se musí dát věřit. Proto je knihovna automaticky testovaná, chyby se hlásí srozumitelně a pád simulátoru neztratí práci.
5. **Jeden engine: ngspice.** Průmyslový standard SPICE, ověřené modely od výrobců a všechny potřebné analýzy (DC, AC, transientní, šum…).
6. **Česky a podle norem.** Rozhraní je v češtině a značky podle IEC/ČSN (rezistor jako obdélník), tak jak se učí na FEL.

**Mimo rozsah první verze (ale architektura s nimi počítá):** výběr a porovnání bloků podle požadavků a simulace mikrokontrolérů (ESP32) s firmwarem.

---

## 2. Základní pojmy

| Pojem | Význam |
|---|---|
| **Součástka** | Základní prvek: R, C, L, zdroj, dioda, tranzistor, OZ, logické hradlo… Má typ, piny a hodnoty. |
| **Model** | Matematický popis chování součástky pro simulaci. Jedna součástka má víc modelů (ideální, reálný, konkrétní díl). |
| **Konkrétní díl** | Skutečná součástka z katalogu: model od výrobce, pouzdro, footprint pro KiCad, objednací kód v GME, cena. |
| **Blok** | Pojmenovaný obvod s porty, parametry, vzorci a charakteristikami. Uvnitř obsahuje součástky nebo další bloky. |
| **Port** | Vývod bloku: vstup, výstup, napájení, zem. Typ je analogový nebo digitální. |
| **Projekt (obvod)** | To, co uživatel kreslí: propojené součástky a bloky + nastavení analýz. |
| **Analýza** | Druh výpočtu: pracovní bod, DC sweep, AC (frekvenční), transientní, šum… |
| **Charakteristika** | Graf, který blok umí sám vykreslit, např. U₂ = f(R_z) nebo Bodeho diagram. Je definovaný v bloku. |
| **Přístroj** | Virtuální měřicí přístroj na plátně: multimetr, osciloskop, Bodeho plotter, logický analyzátor. |

---

## 3. Úrovně modelů: od ideálu k realitě

Tohle je hlavní myšlenka celého programu. Každý typ součástky má modely rozdělené do **tří úrovní**:

| Úroveň | Co to je | Příklad: rezistor | Příklad: operační zesilovač | Příklad: dioda |
|---|---|---|---|---|
| **1 · Ideální** | Jak se to učí v teorii | čistý odpor R | A → ∞, R_in → ∞, R_out = 0, bez saturace | ideální spínač, nebo prahový model U_F = 0,7 V |
| **2 · Reálná (obecná)** | Ideál + nastavitelné neideálnosti | tolerance, teplotní koeficient, max. výkon, parazitní L a C | konečné A₀, GBW, R_in, R_out, offset, saturace u napájení, slew rate | Shockleyho rovnice, R_s, kapacita přechodu, průrazné napětí |
| **3 · Konkrétní díl** | Skutečná součástka z katalogu | 10 kΩ, 1 %, 0,25 W, THT, kód z GME | LM358, TL072, MCP6002 (SPICE model výrobce) | 1N4148, BAT54 |

**Jak se úroveň volí:**

- **Globálně v projektu:** přepínač *Ideální / Reálné / Konkrétní díly*.
- **U jednotlivé součástky:** volba na úrovni součástky přepíše tu globální, takže jde zreálnit třeba jen OZ.
- **Porovnání:** stejná analýza proběhne ve dvou úrovních a grafy se překryjí. Hned je vidět, kde se teorie a realita rozcházejí.

**Ideální neznamená numericky nekonečný.** SPICE neumí přesně ∞ ani 0, takže ideální modely používají číselně „téměř ideální“ hodnoty, např. A = 10⁹, R_on = 1 µΩ a pomocné vodivosti proti plovoucím uzlům. Program to schová a ve výsledcích se to prakticky neprojeví.

**Bloky se tím nemění.** Blok popisuje zapojení. Úroveň modelu jeho součástek je nastavení simulace, takže jeden dělič napětí funguje ve všech třech úrovních. Upravené zapojení pro reálný svět (např. dělič doplněný o sledovač s OZ, aby se nezatěžoval) se uloží jako **nová verze bloku nebo nový blok**. Původní ideální verze zůstane pro učení.

---

## 4. Bloky a hierarchie

### 4.1 Co blok obsahuje

| Část | Obsah |
|---|---|
| **Identita** | název, popis, předmět (EP, EMB…), kapitola, autor, verze |
| **Porty** | jméno, směr (vstup/výstup/napájení/zem), typ (analog/digitál), popis |
| **Parametry** | např. R1, R2 s jednotkou, výchozí hodnotou a povoleným rozsahem. Parametr může být i odvozený (vzorcem z jiných). |
| **Vnitřek** | schéma ze součástek a vnořených bloků (s rozmístěním pro zobrazení) |
| **Vzorce** | teorie z výuky: zápis pro zobrazení (LaTeX) + výpočetní výraz, např. přenos, R_výst, mezní kmitočet |
| **Charakteristiky** | definice grafů: jaká analýza, co se mění, co se vykresluje |
| **Ověření** | testy, že simulace odpovídá vzorcům (viz kap. 9) |
| **Poznámky** | výhody, nevýhody, kdy použít, odkazy na přednášky, vlastní poznámky |
| **Konkrétní provedení** | volitelně doporučené díly (GME), cena sady, poznámky k DPS |

### 4.2 Zobrazení a práce s hierarchií

- **Sbaleno:** blok je na plátně jeden symbol (obdélník s porty a názvem). Simulace přesto běží se vším, co je uvnitř.
- **Rozbaleno na místě:** blok se rozvine do svých součástek přímo na plátně a okolí se odsune. Vidíš napětí a proudy v každém vnitřním uzlu a animaci proudu skrz součástky. Opětovným sbalením se vrátí symbol.
- **Vstoupit do bloku:** samostatný pohled na vnitřek s navigací nahoře (Projekt › Převodník › Dělič).
- **Úpravy vnitřku:** buď se upraví definice v knihovně (změní se všude, vytvoří se nová verze), nebo se z bloku udělá *místní kopie* jen pro tento projekt.
- **Vnořování:** blok může obsahovat další bloky do libovolné hloubky.

### 4.3 Karta bloku

Po rozkliknutí bloku se zobrazí karta s parametry (editovatelnými), vzorci, vypočtenými hodnotami (přenos, R_vst, R_výst, f_m…) a charakteristikami. Hodnoty se **počítají dvakrát: ze vzorce i simulací.** Když se liší, karta to ukáže. To je samo o sobě dobrá kontrola porozumění: proč se liší? Například zátěž dalším blokem.

Vstupní a výstupní odpor bloku umí ngspice spočítat přímo (analýza `.tf`), takže karta je zná i u bloků, pro které vzorec nemáš.

### 4.4 Skládání bloků

- Porty se spojují vodiči stejně jako piny součástek.
- **Kontrola návaznosti (později):** program upozorní, když výstupní odpor předchozího bloku není zanedbatelný vůči vstupnímu odporu dalšího (dva děliče za sebou se navzájem zatěžují), nebo když rozsah výstupu nesedí s rozsahem vstupu.
- Ze složeného obvodu jde vytvořit **nový blok**: označíš část schématu a dáš „Vytvořit blok“.

---

## 5. Simulační jádro (ngspice)

### 5.1 Napojení

- ngspice jako sdílená knihovna (`ngspice.dll`, stejný způsob používá KiCad), dodávaná s programem v pevně dané verzi.
- Běží v **odděleném procesu**. Když ngspice spadne nebo se zasekne, proces se restartuje a editor i data zůstanou nedotčené.
- Komunikace: program pošle netlist a příkazy, ngspice vrátí vektory výsledků a průběžný stav (procenta, chyby).

### 5.2 Generátor netlistu

Z projektu se automaticky vytváří SPICE netlist:

1. **Rozbalení hierarchie:** každý blok → `.subckt` s parametry (bloky se nezplošťují, ngspice hierarchii podporuje).
2. **Dosazení modelů** podle zvolené úrovně (ideální / reálná / konkrétní díl): `.model`, `.include` knihoven výrobců.
3. **Pojmenování uzlů:** stabilní jména, aby šly výsledky přiřadit zpět vodičům na plátně.
4. **Přístroje** se převedou na příkazy pro uložení vektorů (`.save`) a na analýzy.
5. **Digitální části:** hradla → modely XSPICE (`d_and`, `d_dff`…). Na rozhraní analog/digitál program sám vloží převodníky `adc_bridge` / `dac_bridge` s úrovněmi podle logické rodiny.

Netlist jde vždy zobrazit a uložit. Je vidět, co se přesně simuluje, a hodí se i k učení SPICE.

### 5.3 Analýzy

| Analýza | SPICE | K čemu |
|---|---|---|
| Pracovní bod | `.op` | napětí v uzlech, proudy, výkony; podklad pro animaci proudu |
| DC sweep | `.dc` | převodní a zatěžovací charakteristiky, VA charakteristiky |
| AC (frekvenční) | `.ac` | Bodeho diagram (modul + fáze), přenos filtrů a zesilovačů |
| Transientní | `.tran` | časové průběhy, osciloskop |
| Přenosová funkce | `.tf` | zesílení, R_vst, R_výst bloku |
| Fourier / THD | `.four` | zkreslení, spektrum |
| Šum | `.noise` | šumové napětí, SNR |
| Citlivost | `.sens` | který prvek nejvíc ovlivňuje výsledek |
| Póly a nuly | `.pz` | stabilita, rozbor filtrů |
| Parametrický sweep | smyčka v řídicím skriptu | stejný graf pro více hodnot součástky |
| Teplota | `.temp` + sweep | teplotní závislosti |
| Monte Carlo | smyčka + náhodné hodnoty v toleranci | vliv tolerancí součástek, výtěžnost |

### 5.4 Živý režim

- Při změně hodnoty (posuvník, kolečko myši na součástce) se analýza **přepočítá znovu**. Malé obvody ngspice spočítá za milisekundy, takže to působí živě.
- U změn jen hodnot se nepřegenerovává celý netlist. Použije se příkaz `alter` a analýza se spustí znovu.
- Výpočty běží na pozadí a nová změna starý výpočet zruší, takže rozhraní nikdy nezamrzne.
- U delších transientních simulací se výsledek vykresluje průběžně.

### 5.5 Kontroly a chyby

**Před simulací (ERC, kontrola elektrických pravidel):**
- chybějící zem, plovoucí uzel (uzel bez cesty k zemi)
- smyčka ideálních zdrojů napětí, ideální zdroj proudu do rozpojeného obvodu
- nepřipojené porty a piny, zkrat zdroje
- digitální výstupy spojené proti sobě

**Během a po simulaci:**
- chyby ngspice se **přeloží do češtiny s návrhem řešení** (např. „Timestep too small“ → nejspíš skok bez setrvačnosti, zkus přidat malou kapacitu nebo zmenšit krok)
- upozornění na **překročení mezních hodnot** u reálných dílů: výkon rezistoru, proud diodou, napětí kondenzátoru, výstupní proud OZ

---

## 6. Zobrazení výsledků

- **Napětí:** barva vodičů podle potenciálu (stupnice), hodnota po najetí myší.
- **Animace proudu:** tečky běžící po vodičích, rychlost úměrná velikosti proudu, směr podle znaménka. Ze stejnosměrného pracovního bodu běží animace stále. U transientní analýzy se přehrává v čase s posuvníkem (zpomalení, krokování).
- **Sondy:** klik na vodič = napětí, na součástku = proud a výkon. Rozdílová sonda mezi dvěma body.
- **Grafy:** více průběhů, kurzory s odečtem (Δt, Δf, −3 dB), logaritmické osy, export do PNG, CSV a pro protokoly.
- **Přístroje na plátně:**
  - multimetr (DC, AC RMS, odpor, s volitelnou vnitřní impedancí pro EMB)
  - funkční generátor (sinus, obdélník, pulz, rozmítání)
  - osciloskop (2–4 kanály, trigger, časová základna)
  - Bodeho plotter
  - wattmetr
  - logický analyzátor (digitální signály)

---

## 7. Softwarová architektura

### 7.1 Vrstvy a procesy

```
┌─────────────────────────────── Aplikace (Electron) ───────────────────────────────┐
│                                                                                     │
│  ┌──────────── Rozhraní (renderer, React) ────────────┐   ┌─ Hlavní proces ────┐  │
│  │ Editor schématu · Karta bloku · Knihovna          │   │ okna, menu,        │  │
│  │ Grafy · Přístroje · Nastavení analýz              │◄─►│ soubory, autosave, │  │
│  └──────────────────────┬──────────────────────────────┘   │ aktualizace        │  │
│                         │ volá                              └────────────────────┘  │
│  ┌──────────────────────▼──────────── Jádro (čistý TypeScript, bez UI) ─────────┐   │
│  │ datový model obvodu · hierarchie bloků · jednotky a předpony (4k7, 100n)     │   │
│  │ ERC kontroly · generátor netlistu · výpočet vzorců · zpracování výsledků     │   │
│  └──────────────────────┬────────────────────────────────────────────────────────┘   │
│                         │ zprávy (IPC)                                              │
│  ┌──────────────────────▼──── Simulační proces (oddělený) ────┐                     │
│  │ ngspice.dll · fronta úloh · zrušení výpočtu · restart při pádu │                  │
│  └──────────────────────────────────────────────────────────────┘                    │
└─────────────────────────────────────────────────────────────────────────────────────┘
          │ čte/zapisuje
┌─────────▼─────────── Data na disku ───────────┐
│ knihovna/ (součástky, modely, bloky)          │
│ projekty/ (obvody)                            │
└───────────────────────────────────────────────┘
```

**Hlavní pravidlo:** *Jádro* nezávisí na rozhraní ani na ngspice. Dá se kompletně testovat samo o sobě a jednou se může použít i jinde (třeba ve webové verzi nebo v příkazové řádce pro hromadné testy knihovny).

### 7.2 Technologie

| Oblast | Volba | Proč |
|---|---|---|
| Aplikace pro Windows | **Electron** + instalátor (electron-builder) | moderní rozhraní, snadný vývoj, jeden kód |
| Jazyk | **TypeScript** | typová kontrola = méně chyb v jádru |
| Rozhraní | **React** + správa stavu (Zustand) | komponenty pro panely, karty, dialogy |
| Plátno schématu | vlastní vykreslování (Canvas/SVG) | plná kontrola nad bloky, rozbalováním a animací proudu |
| Simulace | **ngspice** (sdílená DLL) přes FFI (koffi) | ověřený engine, modely výrobců |
| Grafy | **uPlot** | velmi rychlý i pro statisíce bodů |
| Vzorce | **KaTeX** (zobrazení) + **math.js** (výpočet) | LaTeX zápis jako ve skriptech |
| Testy | **Vitest** | jednotkové a regresní testy jádra a knihovny |
| Verze | **git** | historie kódu, knihovny i projektů |

Alternativa (Python + Qt + PySpice) by byla jednodušší na numeriku, ale horší na moderní interaktivní rozhraní. Proto Electron.

### 7.3 Motivy vzhledu

- Rozhraní i schéma se kreslí **jen přes pojmenované barvy a písma (tokeny)**: pozadí, panely, čáry, text, akcent, plátno, mřížka, inkoust schématu, napětí (záporné / 0 V / kladné), proud, stavy, písmo rozhraní a hodnot. Žádná barva není zadaná napevno v komponentě.
- Motiv = soubor JSON s hodnotami tokenů v `knihovna/motivy/`. Vestavěné motivy: Laboratorní papír (výchozí), Osciloskop, Blueprint, Grafit. Vlastní motiv jde načíst, upravit v Předvolbách a exportovat, podobně jako motivy ve VS Code.
- Předvolby (`Ctrl ,`) se ukládají do uživatelského nastavení, odděleně od projektů. Projekt jde otevřít v libovolném motivu.
- Detail vzhledu a obrazovek: [DESIGN.md](DESIGN.md).

---

## 8. Data a soubory

### 8.1 Struktura složek

Program (kód) a **pracovní prostor** (tvoje data) jsou oddělené. Pracovní prostor je obyčejná složka, verzovaná gitem:

```
E:\ČVUT\Simulator\                 vývoj programu
├─ ARCHITEKTURA.md, DESIGN.md
├─ design\                         makety rozhraní
└─ app\                            zdrojový kód
   ├─ jadro\                       datový model, netlist, ERC, jednotky (bez UI)
   ├─ simulace\                    proces s ngspice
   ├─ rozhrani\                    React UI
   ├─ mcp\                         MCP server pro Claude Code (kap. 13)
   └─ testy\

<pracovní prostor>\                např. E:\ČVUT\Obvody
├─ CLAUDE.md                       návod pro Clauda: formát bloků, pravidla, nástroje
├─ obvody\                         PROJEKTY OBVODŮ
│  └─ dva-delice\
│     ├─ obvod.json                schéma, rozmístění, analýzy, přístroje
│     ├─ zavislosti.json           které bloky v jaké verzi používá (zámek)
│     └─ vysledky\                 mezipaměť výsledků simulace (dá se smazat)
├─ bloky\                          PROJEKTY BLOKŮ (knihovna), jedna složka = jeden blok
│  └─ delic-napeti\
│     ├─ koncept\                  rozpracovaná podoba (editor bloku)
│     │  ├─ blok.json              porty, parametry, vnitřek, vzorce, charakteristiky
│     │  ├─ testy.json
│     │  └─ poznamky.md
│     ├─ navrhy.json               návrhy od Clauda, čekají na přijetí
│     ├─ historie.json             kdo co kdy změnil
│     └─ verze\
│        └─ v1\                    vydaná verze, už se nemění
├─ dily\                           katalog: oblíbené a použité díly, mezipaměť z TME
├─ modely\                         SPICE knihovny výrobců (.lib, .mod)
└─ motivy\                         motivy vzhledu (JSON)
```

Součástky (R, C, L, zdroje, OZ…) a vestavěné motivy jsou součástí programu. Pracovní prostor obsahuje jen tvoje věci.

Všechno jsou **čitelné textové soubory** (JSON, Markdown). Dají se verzovat v gitu, porovnávat a v nouzi upravit ručně.

### 8.2 Příklad: blok Dělič napětí (zkráceně)

```json
{
  "id": "delic-napeti",
  "nazev": "Dělič napětí",
  "predmet": "EMB",
  "verze": 1,
  "porty": [
    { "id": "IN",  "smer": "vstup",  "typ": "analog" },
    { "id": "OUT", "smer": "vystup", "typ": "analog" },
    { "id": "GND", "smer": "zem",    "typ": "analog" }
  ],
  "parametry": [
    { "id": "R1", "jednotka": "Ω", "vychozi": "10k", "rozsah": ["1", "10Meg"] },
    { "id": "R2", "jednotka": "Ω", "vychozi": "10k", "rozsah": ["1", "10Meg"] }
  ],
  "vnitrek": {
    "soucastky": [
      { "ref": "R1", "typ": "rezistor", "hodnota": "{R1}", "piny": ["IN", "OUT"] },
      { "ref": "R2", "typ": "rezistor", "hodnota": "{R2}", "piny": ["OUT", "GND"] }
    ],
    "rozmisteni": "…souřadnice pro rozbalené zobrazení…"
  },
  "vzorce": [
    { "id": "prenos", "nazev": "Přenos naprázdno",
      "latex": "\\frac{U_2}{U_1} = \\frac{R_2}{R_1 + R_2}", "vyraz": "R2 / (R1 + R2)" },
    { "id": "rvyst", "nazev": "Výstupní odpor",
      "latex": "R_{výst} = R_1 \\parallel R_2", "vyraz": "R1 * R2 / (R1 + R2)" }
  ],
  "charakteristiky": [
    { "nazev": "Zatěžovací charakteristika", "analyza": "dc",
      "zatez": { "port": "OUT", "R": { "od": "100", "do": "1Meg", "log": true } },
      "osa_y": "V(OUT)" }
  ]
}
```

### 8.3 Projekt

Projekt obsahuje rozmístění součástek a bloků, vodiče, odkazy na bloky **včetně verze** (pozdější úprava bloku nerozbije starý projekt), nastavení analýz, umístění přístrojů a zvolenou úroveň modelů.

---

## 9. Spolehlivost

1. **Ověření knihovny proti teorii.** Každý vzorec bloku je zároveň automatický test. Program obvod odsimuluje pro několik sad parametrů a porovná výsledek se vzorcem v toleranci. Spouští se při uložení bloku a hromadně pro celou knihovnu. Teorie z výuky tak kontroluje simulátor a simulátor kontroluje tvé pochopení.
2. **Referenční obvody.** Sada obvodů se známým výsledkem (z výuky, ručně spočtených), na kterých se ověřuje každá nová verze programu (regresní testy).
3. **Testy jádra.** Generátor netlistu, jednotky, ERC i hierarchie mají vlastní jednotkové testy.
4. **Izolace simulace.** ngspice běží v odděleném procesu. Pád nebo zaseknutí neshodí program.
5. **Ochrana práce.** Automatické ukládání, neomezené zpět/vpřed, záloha před každou změnou knihovny.
6. **Verzování bloků.** Bloky mají verze a projekty odkazují na konkrétní verzi.
7. **Jednotky všude.** Hodnoty se zadávají a zobrazují se SI předponami (4k7, 100n, 2u2). Žádné „0.0000001“.
8. **Pevná verze ngspice** dodávaná s programem. Výsledky se nemění podle toho, co je nainstalované v systému.

---

## 10. Export

| Výstup | Obsah |
|---|---|
| **SPICE netlist** | přesně to, co se simulovalo |
| **Seznam součástek (BOM)** | CSV: označení, hodnota, pouzdro, kód GME, cena, množství |
| **KiCad** | 1. fáze: netlist + přiřazené footprinty a symboly → import do KiCadu. 2. fáze: generování schématu `.kicad_sch` se zachovanou hierarchií (bloky → hierarchické listy). |
| **Obrázky a data** | schéma (SVG/PNG), grafy (PNG/SVG), data (CSV), třeba pro protokoly |

---

## 11. Rozšíření do budoucna

Architektura s nimi počítá, ale řeší se až později:

- **Výběr a porovnání bloků podle požadavků.** Bloky už nesou parametry, rozsahy a vzorce, takže je jde filtrovat (např. „měřit Z v rozsahu 0–10 kΩ, výstup 0–3,3 V“) a porovnávat simulací.
- **Mikrokontroléry (ESP32).** Postupně ve třech krocích:
  1. ESP32 jako blok s modely pinů: GPIO výstup se zdrojem a vnitřním odporem, ADC vstup s rozsahy podle útlumu a rozlišením, PWM, napájení.
  2. „Firmware“ jako skript, který během transientní simulace čte vstupy a nastavuje výstupy.
  3. Skutečný firmware v emulátoru (QEMU od Espressifu / Wokwi) propojený se simulací výměnou stavů pinů po krocích.

  Mimo možnosti: WiFi/BT, přesné časování v ns, přesná spotřeba čipu.
- **Další logické rodiny a obvody:** čítače, převodníky AD/DA, paměti.
- **Teplotní a spolehlivostní analýzy, tolerance a výtěžnost** ve větším měřítku.

---

## 12. Etapy vývoje

| # | Etapa | Výsledek |
|---|---|---|
| 0 | **Kostra** | Electron aplikace, ngspice v odděleném procesu, ručně zadaný netlist → výsledky. Ověření celého řetězce. |
| 1 | **Editor a základ simulace** | plátno, vodiče, R, zdroje U a I, zem, pracovní bod, sondy, barvy napětí, animace proudu, ERC, ukládání, zpět/vpřed |
| 2 | **Bloky** | definice bloku, karta, vzorce, rozbalení/sbalení, vnoření, vytvoření bloku z výběru, testy vzorců. **První blok: dělič napětí.** |
| 3 | **Analýzy a přístroje** | C, L, DC sweep, AC (Bode), transient, grafy s kurzory, multimetr, generátor, osciloskop, Bodeho plotter, živý režim |
| 4 | **Úrovně modelů** | ideální / reálné / konkrétní díly, porovnání s překrytím grafů, kontrola mezních hodnot, katalog dílů (GME) |
| 5 | **Polovodiče** | dioda, BJT, MOSFET, OZ (ve všech třech úrovních), modely výrobců |
| 6 | **Digitální obvody** | hradla a klopné obvody (XSPICE), smíšené obvody, logický analyzátor |
| 7 | **Export** | BOM, netlist pro KiCad, později schéma s hierarchií |
| 8+ | **Rozšíření** | výběr bloků podle požadavků, Monte Carlo, ESP32 |

Od etapy 2 se paralelně plní knihovna bloky podle toho, co se zrovna probírá ve výuce.

---

## 13. Projekty: obvody a bloky

Existují **dva druhy projektů**, oba rovnocenné a oba na domovské obrazovce:

| | Projekt obvodu | Projekt bloku |
|---|---|---|
| Co to je | něco, co stavíš a simuluješ | něco, co ses naučil, jako znovupoužitelný díl |
| Obsah | schéma, analýzy, přístroje, výsledky | zapojení, porty, parametry, vzorce, charakteristiky, testy, poznámky, díly |
| Životní cyklus | volný, ukládá se průběžně | **koncept → vydaná verze v1, v2…** (vydaná verze se nemění) |
| Vztah | **používá** bloky v konkrétní verzi | **používá** součástky a případně jiné bloky |

- **Blok není podprojekt obvodu.** Obvod si blok „půjčí“ z knihovny v konkrétní verzi (zaznamenáno v `zavislosti.json`), podobně jako program používá knihovnu. Když vyjde nová verze bloku, obvod ji nepřevezme sám. Program nabídne aktualizaci, ukáže rozdíly a znovu spustí analýzy.
- **Z obvodu jde vytvořit blok:** označíš část schématu → „Nový blok z výběru“ → vznikne nový projekt bloku (koncept) a v obvodu se výběr nahradí tímto blokem.
- **Blok jde vyzkoušet:** „Vyzkoušet v obvodu“ vytvoří dočasný testovací obvod (zdroj, blok, zátěž, přístroje), aniž by se blok vydal.
- **Vnořené bloky:** blok může používat jiný blok (taky v konkrétní verzi). Cyklické závislosti program nedovolí.
- **Vydání verze:** jen když projdou všechny testy. Zapíše se, co se změnilo proti minulé verzi.

## 14. Spolupráce s Claudem na blocích

Cíl: blok můžeš stavět sám, Claude ho může doplnit a ty rozhoduješ, co se přijme.

**Princip: soubory + návrhová vrstva + nástroje.**

1. **Všechno je v textových souborech** (kap. 8). Claude (v Claude Code, otevřeném v pracovním prostoru) je umí číst. Soubor `CLAUDE.md` v pracovním prostoru mu popisuje formát bloků a pravidla.
2. **Claude nepíše přímo do bloku, ale do `navrhy.json`.** Každý návrh má: co mění (cestu v bloku), novou hodnotu, autora, zdůvodnění a výsledek ověření. Program sleduje soubory a návrhy hned ukáže v editoru bloku (fialově, „Návrh · Claude“): Přijmout / Upravit / Zamítnout, po jednom nebo všechny.
3. **Claude si umí věci ověřit.** Program má **MCP server** (nástroje pro Claude Code): načíst blok, sestavit netlist, spustit simulaci a analýzy, spustit testy bloku, vyhledat díl v katalogu. Claude tak vzorec nejen napíše, ale i porovná se simulací, než ho navrhne.
4. **Požadavek z programu:** v editoru bloku je pole „Požádat Clauda“ s rychlými akcemi (Doplň chybějící, Zkontroluj, Navrhni díly). Požadavek se zapíše do bloku a Claude Code ho zpracuje. Funguje to i obráceně: v Claude Code napíšeš „doplň blok dělič napětí“.
5. **Historie** u každé položky ukazuje, kdo ji napsal (Jakub / Claude) a kdy. Při hodnocení vlastní práce je tak vždy jasné, co je tvoje.

Úplnost bloku má 8 částí (zapojení, porty, parametry, vzorce, charakteristiky, testy, poznámky, provedení) a ukazuje se jako ukazatel na domovské obrazovce i v editoru.

Později jde přidat i Clauda přímo do programu (přes API), ale základ je Claude Code. Nic to nestojí navíc a Claude má přístup ke všem souborům.

## 15. Katalog dílů

- **Dvě úrovně dílu:**
  - **Generický díl** („10 kΩ, 1 %, 0805“) stačí pro simulaci a Monte Carlo.
  - **Konkrétní výrobek** (výrobce + výrobní číslo) je potřeba pro nákup a DPS.
- **Identita dílu = výrobce + výrobní číslo (MPN).** Distributoři jsou jen nabídky k dílu: kód, cena, sklad, odkaz.
- **TME jako hlavní zdroj dat:** velký sortiment včetně SMD, parametrické vyhledávání a API. API vyžaduje token z tvého účtu TME, ten si zadáš sám v Předvolbách. Výsledky se ukládají do mezipaměti v `dily\`.
- **GME jako druhý obchod:** veřejné API nemá. Kód a odkaz se doplní ručně, nebo vložením odkazu na produkt.
- **Parametry dílu:** hodnota, tolerance, výkon, napětí, TK, pouzdro (THT / SMD 0402–2512…), teplotní rozsah, datasheet.
- **Pro simulaci:** pasivní díly dostanou model z parametrů (tolerance pro Monte Carlo, max. výkon pro kontrolu). Polovodiče a OZ používají SPICE model výrobce ze složky `modely\`.
- **Pro KiCad:** každý díl nese symbol a footprint z knihoven KiCadu (např. `Device:R`, `Resistor_SMD:R_0805_2012Metric`).
- **Kontrola vůči obvodu:** katalog ví, jaký výkon, napětí a proud má součástka v simulaci, a upozorní na nevyhovující díl.

## 16. Přístroje

Přístroje se chovají jako v laboratoři. Na plátně jsou jako malé symboly se sondami a živým údajem, dvojklik otevře přední panel (dá se ukotvit nebo přesunout na druhý monitor).

| Přístroj | Hlavní funkce | Reálný model (zatěžuje obvod) |
|---|---|---|
| Osciloskop | 4 analogové + 8 logických kanálů (MSO), V/dílek, čas/dílek, trigger (hrana, úroveň, Auto/Normal/Single), vazba DC/AC/GND, sonda 1×/10×, měření (Vpp, Vrms, f, t_r…), kurzory, MATH, FFT | vstup 1 MΩ ∥ 20 pF, šířka pásma, rozlišení 8 bit |
| Multimetr | V⎓, V~, A⎓, A~, Ω, Hz, kapacita, dioda; rozsahy, auto | R_vst 10 MΩ, úbytek na ampérmetru; **přesnost ±(% údaje + digity) a z ní nejistota údaje**, jak se počítá v EMB |
| Funkční generátor | sinus, obdélník, trojúhelník, pulz, šum; f, amplituda, offset, střída; zátěž Hi-Z / 50 Ω | výstupní odpor 50 Ω |
| Laboratorní zdroj | 2 kanály, CV/CC, proudové omezení, sériové/paralelní spojení | přechod do CC při překročení limitu |

Přepínač **Ideální / Reálný** u každého přístroje určuje, jestli se jeho vstupní/výstupní impedance přidá do netlistu. Parametry přístrojů jdou nastavit podle konkrétních přístrojů z labu (přednastavení).

## 17. Přechodový děj a logika

- **Přehrávání:** ngspice spočítá přechodový děj celý najednou. Program pak výsledek **přehrává** v čase (přehrát, pauza, krok, posuvník, rychlost třeba 10 µs za 1 s, smyčka). Napětí na vodičích i animace proudu na plátně odpovídají aktuálnímu času.
- **Panel Průběhy** (jako ve Falstadu): Alt + klik na vodič nebo součástku přidá pás s průběhem napětí/proudu. Všechny pásy sdílejí časovou osu a kurzor jede s přehráváním. Tlačítko „Poslat na osciloskop“ přenese průběhy na kanály osciloskopu.
- **Logické obvody:** hradla a klopné obvody přes XSPICE. Převod analog ↔ logika vkládá program sám s prahy podle logické rodiny (HC, HCT, LVC…).
  - Logické vodiče jsou na plátně tlustší a barevně H / L / Z (vysoká impedance) / X (neurčito).
  - V Průbězích se logika kreslí jako logický signál, sběrnice jako hodnoty (hex).
  - Na logické vodiče jde připojit **digitální sondy osciloskopu (D0–D7)**, jako u MSO v labu.

## 18. Export do KiCadu (náčrt, zatím neřešit)

- Každý blok = **hierarchický list** KiCadu, porty bloku = hierarchické piny.
- Každá součástka s přiřazeným konkrétním dílem nese symbol, footprint, MPN a odkazy na distributory (pole v KiCadu).
- 1. krok: export netlistu + BOM (KiCad je umí načíst do DPS). 2. krok: generování `.kicad_sch` s hierarchií.
- Předpoklad: všechny součástky mají přiřazený konkrétní díl. Program před exportem ukáže, co chybí.

## 19. Otevřené otázky

- Přesný formát souborů bloku (JSON schéma v1) a pravidla verzí.
- Přednastavení přístrojů podle přístrojů z labu (které modely se v EMB používají).
- Studijní režim: procházení bloků podle předmětu a kapitoly.
