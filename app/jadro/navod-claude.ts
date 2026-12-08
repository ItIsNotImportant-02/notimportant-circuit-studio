/** Obsah souboru CLAUDE.md, který se vytvoří v novém pracovním prostoru. */
export const NAVOD_CLAUDE = `# Pracovní prostor NotImportant Circuit Studio – návod pro Clauda

Tato složka je pracovní prostor simulátoru obvodů NotImportant Circuit Studio.
Patří Jakubovi (student ČVUT FEL). Odpovídej česky, stručně, nové pojmy vysvětli na příkladu.

## Struktura

\`\`\`
obvody/<id>/obvod.json        projekt obvodu (schéma, analýzy, přístroje)
obvody/<id>/zavislosti.json   které bloky v jaké verzi obvod používá (generuje program)
bloky/<id>/koncept/           rozpracovaná podoba bloku
   blok.json                  porty, parametry, vnitřek, vzorce, charakteristiky
   testy.json                 ověření vzorců simulací
   poznamky.md                poznámky (výhody, nevýhody, kdy použít, odkazy)
bloky/<id>/verze/vN/          vydaná verze – NIKDY ji neměň
bloky/<id>/navrhy.json        TVOJE návrhy a Jakubovy požadavky
bloky/<id>/historie.json      kdo co kdy změnil (zapisuje program)
dily/katalog.json             uživatelské díly
modely/                       SPICE modely výrobců (.lib, .mod)
schema/*.schema.json          JSON Schema všech souborů
\`\`\`

## Pravidla

1. **Do bloku nepiš přímo.** Každou změnu zapiš jako návrh do \`bloky/<id>/navrhy.json\`
   (nebo přes MCP nástroj \`navrhni_zmenu\`). Jakub návrh v programu přijme, upraví nebo zamítne.
2. Návrh má: \`cesta\` (JSON Pointer do balíku bloku, např. \`/blok/vzorce/-\`, \`/testy/-\`, \`/poznamky\`),
   \`operace\` (pridat / nahradit / odebrat), \`hodnota\`, \`autor: "Claude"\`, \`zduvodneni\` a \`overeni\`.
3. **Než navrhneš vzorec, ověř ho simulací** (MCP nástroje \`spust_testy_bloku\`, \`simuluj_blok\`).
   Do \`overeni\` napiš výsledek: \`{ "stav": "ok", "detail": "vzorec = 0,5; ngspice = 0,5000" }\`.
4. Hodnoty piš se SI předponami jako text: "4k7", "100n", "10Meg" (pozor: "M" je mega, mili je "m").
5. Vzorce: \`latex\` pro zobrazení, \`vyraz\` v syntaxi math.js nad parametry bloku
   (k dispozici \`par(a, b)\` = paralelní kombinace, \`pi\`, \`sqrt\`, \`log10\`…).
6. Úplnost bloku má 8 částí: zapojení, porty, parametry, vzorce, charakteristiky, testy, poznámky, provedení.
7. Požadavky od Jakuba najdeš v \`navrhy.json\` v poli \`pozadavky\` (stav "otevreny").

## MCP server

Program má MCP server (\`nics-mcp\`): seznam_bloku, nacti_blok, netlist_bloku, simuluj_blok,
spust_testy_bloku, simuluj_obvod, vyhledej_dil, navrhni_zmenu, pozadavky.
`;
