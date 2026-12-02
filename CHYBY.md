# Nalezené chyby

Sběr chyb z testování. **Neopravovat, dokud Jakub neřekne.** Ke každé je napsaná pravděpodobná příčina z prvního pohledu do kódu (nic se zatím neměnilo).

| # | Nahlášeno | Chyba | Pravděpodobná příčina | Stav |
|---|---|---|---|---|
| 1 | 2. 12. (Windows) | Při otáčení (R) nebo zrcadlení portu se otáčí a zrcadlí i jeho popisek, text je pak vzhůru nohama nebo zrcadlově. Nejspíš totéž u dalších součástek (znaménka + / − u OZ, D / Q u klopného obvodu, text ve zdrojích a přístrojích). | Texty jsou kreslené uvnitř značky (`rozhrani/symboly.tsx`) a značka dostane celou transformaci otočení i zrcadlení (`Platno.tsx`, `rotate() scale(-1,1)`). Texty se mají kreslit zvlášť a jen se posunout podle orientace. | nahlášeno |
| 2 | 2. 12. | Návěští nesměřuje přesně na uzel, je posunuté asi o jeden bod mřížky, poloha nedává smysl. Navíc není jasné, co návěští je. | Tvar návěští se kreslí s posunem `translate(0,7)` vůči bodu, ke kterému patří, takže špička neleží na bodu. Chybí vysvětlení v nástroji (návěští = jméno uzlu; stejné jméno spojí vodiče bez kreslení). | nahlášeno |
| 3 | 2. 12. | Nejde kreslit vodiče volně: spojovat vodiče mezi sebou a vést je mimo vývody součástek. | Nástroj Vodič teď počítá hlavně se začátkem a koncem na vývodu. Chybí začátek a konec na existujícím vodiči (vznik spoje s tečkou) a ve volném bodě. | nahlášeno |
| 4 | 2. 12. | Hláška „Port P1 … není nikam připojen“, i když žádný port P1 ve schématu není. | Rozhraní bloku (sekce Porty v editoru bloku) dostane po „+ port“ výchozí jméno P1, P2…, ale porty nakreslené ve schématu mají jiná jména. Kontrola (`jadro/erc.ts`) porovnává rozhraní se schématem podle jména. Hláška by měla říct, kde port je, a jména by se měla držet v souladu. Ověřit na Jakubově bloku. | nahlášeno |
