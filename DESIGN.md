# NotImportant Circuit Studio – návrh rozhraní

> Stav: **návrh v0.3** · 2026-12-01 · navazuje na [ARCHITEKTURA.md](ARCHITEKTURA.md)
> v0.3 přidává: domovskou obrazovku, editor bloku se spoluprací s Claudem, katalog dílů, přístroje, přechodový děj s průběhy a logikou.
> Makety: artefakt „Simulátor – návrh rozhraní“ (https://claude.ai/artifact/3FMv8cVRxNmCtDWHYRMGeN), zdroj ve složce `design/`
> Změny proti v0.1: nástroje v horním pásu, vlevo struktura obvodu, pohled Součástky pro celý obvod, motivy vzhledu, frekvenční analýza na kompenzovaném děliči.

---

## 1. Rozložení hlavního okna

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ NOTIMPORTANT CIRCUIT STUDIO  Soubor Úpravy Zobrazit Simulace Knihovna Předvolby Nápověda       │
├──────────────────────────────────────────────────────────────────────────────┤
│ KRESLENÍ │ SOUČÁSTKY        │ BLOKY          │ PŘÍSTROJE    │ SIMULACE  │ MODELY · POHLED │
│ výběr    │ R C L U I zem …  │ Vložit blok ▾  │ V A osc Bode │ analýza ▾ │ Ideální/Reálné/Díly │
│ vodič …  │                  │ Z výběru       │              │ Spustit   │ Bloky/Součástky     │
├────────────┬─────────────────────────────────────────────────┬───────────────┤
│ STRUKTURA  │                 PLÁTNO                          │ VLASTNOSTI    │
│ OBVODU     │   milimetrový papír, razítko jako na výkresu    │ vybraného     │
│ strom bloků│                                                 │ bloku nebo    │
│ a součástek├─────────────────────────────────────────────────┤ součástky     │
│ uzly       │ VÝSLEDKY: Pracovní bod · Grafy · Netlist · Zprávy│               │
│ analýzy    │                                                 │               │
├────────────┴─────────────────────────────────────────────────┴───────────────┤
│ stavový řádek: ngspice · analýza · uzly · chyby · motiv                      │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Horní pás nástrojů** obsahuje všechno pro stavbu obvodu, seskupené: Kreslení, Součástky, **Bloky**, Přístroje, Simulace, Modely a pohled.
- **Vložit blok ▾** otevře nabídku tvé knihovny. Má vyhledávání (název, předmět, vzorec), filtr podle předmětu (EMB, EP…) a u každého bloku miniaturu, vzorec, verzi a stav ověření. Dole jsou „Spravovat knihovnu…“ a „Nový blok…“.
- **Vlevo: Struktura obvodu.** Strom toho, co už je v obvodu vložené: bloky, jejich součástky, přístroje. Pod ním seznam uzlů s napětím a seznam analýz.
- **Vpravo: Vlastnosti** toho, co je vybrané (blok, součástka, analýza).
- **Dole: Výsledky.** Panel jde sbalit (F8).

## 2. Bloky vs. součástky (pohled)

Přepínač **Pohled: Bloky / Součástky** v pásu nástrojů platí **pro celý obvod**:

- **Bloky:** každý blok je jeden symbol se jménem, porty a hlavními parametry.
- **Součástky:** celý obvod rozbalený na jednotlivé součástky. **Bloky zůstanou jako tenké čárkované rámečky se jménem**, takže je pořád vidět, co patří ke kterému bloku a kde jsou porty (šipky na hranici rámečku). Dvojklik na rámeček sbalí jen ten jeden blok.
- Jednotlivý blok jde rozbalit i v pohledu Bloky (tlačítko Rozbalit / dvojklik), když chceš detail jen jednoho místa.

## 3. Obrazovky v maketě

| # | Obrazovka | Co ukazuje |
|---|---|---|
| 1 | **Hlavní okno** | Nový pás nástrojů s otevřenou nabídkou *Vložit blok*. Vlevo struktura, vpravo vlastnosti D1. Na plátně dva děliče za sebou s napětím, proudem a razítkem. Upozornění: D1 je zatížen blokem D2. |
| 2 | **Pohled Součástky** | Celý obvod po součástkách, bloky jako rámečky. Proud se dělí v uzlu A (0,4 mA do R2, 0,2 mA dál). Vybraný R1 s vlastnostmi. |
| 3 | **Karta bloku** | Styl katalogového listu: ID, verze, stav ověření. Zapojení, porty, historie verzí, parametry, vzorce, vzorec vs. ngspice, zatěžovací charakteristika, ověření, poznámky, díly. |
| 4 | **Kompenzovaný dělič** | Propojení frekvenční analýzy s bloky. Stejný dělič, jen doplněný o kapacity (sonda 10 : 1 + vstup osciloskopu). Rozmítání C1 = 1 / 2,22 / 5 pF. Vlevo frekvenční charakteristika, vpravo odezva na obdélník. Kontrola teorie: R₁C₁ = R₂C₂. |
| 5 | **Předvolby – motivy** | Interaktivní: klikni na motiv a přepne se celé okno. Dál písmo, hustota, barvy napětí, animace proudu, norma značek, podklad plátna. |
| 6 | **Domovská obrazovka** | Pokračovat (poslední práce), **Obvody** (projekty, které bloky používají) a **Bloky** (knihovna: stav, úplnost, ověření, kde se používá). Schéma vztahů obvod → blok → součástky → díl. |
| 7 | **Editor bloku** | 8 sekcí s úplností (zapojení … provedení). Vzorce: tvoje položky a fialové **návrhy od Clauda** s Přijmout / Upravit / Zamítnout a výsledkem ověření. Vpravo panel Spolupráce: požadavek pro Clauda, čekající návrhy, historie. |
| 8 | **Katalog dílů** | Generický díl vs. konkrétní výrobek, filtry (typ, hodnota, THT/SMD a pouzdro, tolerance, výkon, TK, TME/GME, model, footprint), tabulka výrobků, detail s pouzdrem, modelem a KiCad footprintem, kontrola vůči obvodu. |
| 9 | **Přístroje** | Přední panely jako v labu: osciloskop 4+8 kanálů (MSO), multimetr s nejistotou údaje, generátor (zátěž Hi-Z/50 Ω), laboratorní zdroj CV/CC. Přepínač Ideální/Reálný, symboly přístrojů na schématu. |
| 10 | **Přechodový děj** | RC článek + Schmittův invertor 74HC14 + LED. Přehrávání v čase, logické vodiče H/L na plátně, panel **Průběhy** (jako Falstad) s analogovými i logickými pásy a společným kurzorem. |

Všechny obrazovky 1–4 mají v maketě přepínač motivu (panel Tweaks), takže jdou zobrazit v každém motivu.

## 4. Motivy vzhledu

| Motiv | Charakter |
|---|---|
| **Laboratorní papír** (výchozí) | světlý, milimetrový papír, černý inkoust, napětí červeně, modrý akcent. Jako protokol z měření. |
| **Osciloskop** | téměř černý, celé rozhraní neproporcionálním písmem, žlutá/azurová/purpurová jako barvy kanálů osciloskopu |
| **Blueprint** | modrý technický výkres, bílé čáry, žlutý akcent, zúžené písmo |
| **Grafit** | neutrální tmavý, jantarový akcent |
| *Vlastní* | soubor JSON v `knihovna/motivy/`, načíst nebo upravit v Předvolbách |

Motiv = sada **pojmenovaných barev a písem** (tokenů): pozadí, panely, čáry, text, akcent, plátno, mřížka, inkoust schématu, barvy napětí (záporné, 0 V, kladné), proud, stavy (ok, upozornění, chyba), písmo rozhraní a hodnot. Celé rozhraní i schéma kreslí jen přes tyto tokeny, takže nový motiv nic nerozbije.

## 5. Vizuální jazyk (společný pro všechny motivy)

- **Technický, ne „aplikační“:** malé zaoblení (3 px), tenké linky, popisky skupin velkými písmeny neproporcionálním písmem, razítko na plátně, karta bloku jako katalogový list.
- **Písmo:** IBM Plex Sans (rozhraní), IBM Plex Mono (hodnoty, jednotky, popisky), IBM Plex Serif kurzívou (vzorce).
- **Napětí:** barva vodiče se plynule mísí od 0 V do max. napětí v obvodu. Rezistor má na obrysu přechod mezi napětími svých vývodů.
- **Proud:** tečky po vodičích, rychlost ∝ velikost proudu, vypínatelné.
- **Porovnání:** každá řada má jinou barvu **i** jiný styl čáry (plná, čárkovaná), aby šly rozlišit i bez barev.
- **Čísla:** desetinná čárka, SI předpony, jednotka vždy u hodnoty.

## 6. Klíčové interakce

- **Vkládání:** pás nástrojů (R, C, L…), nebo *Vložit blok ▾*, nebo `Ctrl K` → napiš název → Enter.
- **Zkratky:** V výběr, W vodič, P sonda, R otočit, T text, F5 spustit, F8 panel výsledků, `Ctrl ,` předvolby.
- **Pohled:** přepínač Bloky / Součástky. Dvojklik na blok = rozbalit jen ten, dvojklik na rámeček = sbalit.
- **Živý režim:** posuvník u parametru = okamžitý přepočet.
- **Sonda:** klik na vodič = napětí, na součástku = U, I, P.
- **Rozmítání:** vybrat součástku → „Rozmítat“ → seznam hodnot → grafy se překryjí.

## 7. Název

**Vybráno: NotImportant Circuit Studio.** Původní návrhy pro historii:

| Název | Proč |
|---|---|
| **Svorka** | Bloky se propojují přes svorky (porty). Krátké, české, dobře se vyslovuje i čte. |
| **Uzel** | Základní pojem analýzy obvodů (uzlová metoda, uzly ve SPICE). |
| **Fázor** | Elektrotechnický pojem, zní technicky a neplete se s ničím běžným. |
| **Stavebnice** | Přesně vystihuje princip: skládání obvodů z bloků. |
| **Labka** | Laboratoř po ruce: přístroje, měření, pokusy. Přátelské. |

## 8. Co dál ověřit, než se začne programovat

1. **Prototyp jádra (etapa 0):** načíst `ngspice.dll` v Electronu na Windows, spustit netlist, dostat výsledky. Změřit, jestli přepočet malého obvodu zvládne pod ~20 ms (živý režim).
2. **Logika v ngspice:** ověřit XSPICE hradla ve sdílené knihovně a dostupnost modelů 74HC.
3. **Plátno:** výkon kreslení a animace u větších obvodů (stovky součástek).
4. **TME API:** podmínky přístupu (token z účtu), limity a co se smí ukládat. GME: jak spolehlivě načíst údaje z odkazu.
5. **SPICE modely výrobců:** licence. Raději je nechávat v tvém pracovním prostoru, ne je přibalovat k programu.
6. **Spolupráce s Claudem:** prototyp MCP serveru + formát `navrhy.json`. Vyzkoušet celý cyklus na bloku Dělič napětí.
7. **Formát bloku:** JSON schéma v1 a pravidla verzí, dřív než vznikne první skutečný blok.
8. **Rozhodnutí:** název programu, umístění pracovního prostoru, git ano/ne.
