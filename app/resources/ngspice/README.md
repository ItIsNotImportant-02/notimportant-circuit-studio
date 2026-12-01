# ngspice pro balení

Simulační proces hledá sdílenou knihovnu ngspice v tomto pořadí
(viz `simulace/ngspice.ts`, funkce `kandidatiKnihovny`):

1. cesta z Předvoleb → *Knihovna ngspice* (proměnná `NICS_NGSPICE_LIB`),
2. `<resources>/ngspice/win32/ngspice.dll` (Windows) nebo `<resources>/ngspice/linux/libngspice.so`,
3. systémová knihovna (`ngspice.dll` v PATH, `libngspice.so.0`).

## Windows (neověřeno)

1. Stáhni `ngspice-42_dll_64.7z` (nebo novější) ze stránky
   <https://sourceforge.net/projects/ngspice/files/ng-spice-rework/42/>.
2. Rozbal a zkopíruj `Spice64_dll/dll-vs/ngspice.dll` (a případné `.dll` vedle něj)
   do `resources/ngspice/win32/`.
3. `npm run dist:win` → `release/`.

Skript `node skripty/over-ngspice.mjs` vypíše, kterou knihovnu by aplikace použila.

## Linux

Stačí systémový balíček (`apt install libngspice0` nebo `ngspice`), nic se nepřibaluje.
