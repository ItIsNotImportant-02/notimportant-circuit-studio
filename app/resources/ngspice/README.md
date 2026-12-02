# ngspice pro balení

Simulační proces hledá sdílenou knihovnu ngspice v tomto pořadí
(viz `simulace/ngspice.ts`, funkce `kandidatiKnihovny`):

1. cesta z Předvoleb → *Knihovna ngspice* (proměnná `NICS_NGSPICE_LIB`),
2. `<resources>/ngspice/win32/ngspice.dll` (Windows) nebo `<resources>/ngspice/linux/libngspice.so`,
3. systémová knihovna (`ngspice.dll` v PATH, `libngspice.so.0`).

## Windows

`node skripty/stahni-ngspice.mjs` stáhne oficiální ngspice 47 ze SourceForge, ověří SHA-256
a připraví `resources/ngspice/win32/`: `ngspice.dll`, jeho závislosti (`sndfile.dll`,
`samplerate.dll`, `libomp140.x86_64.dll`, ty jsou až v konzolové verzi) a modely XSPICE
`lib/ngspice/*.cm`. Potřebuje 7-Zip (`7z` v PATH). Pak `npm run dist:win` → `release/`.

Totéž dělá automaticky GitHub Actions (`.github/workflows/sestaveni.yml`).

Skript `node skripty/over-ngspice.mjs` vypíše, kterou knihovnu by aplikace použila.

## Linux

Stačí systémové balíčky `libngspice0` (knihovna) a `ngspice` (modely XSPICE `*.cm`, bez nich nefungují logické a Schmittovy obvody), nic se nepřibaluje.
