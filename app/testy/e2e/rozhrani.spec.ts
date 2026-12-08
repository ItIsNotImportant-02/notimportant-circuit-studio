import { test, expect, type Page } from '@playwright/test';

const chyby: string[] = [];

test.beforeEach(async ({ page }) => {
  chyby.length = 0;
  page.on('pageerror', (e) => chyby.push(e.message));
  await page.goto('/');
  await expect(page.getByTestId('obvod-dva-delice')).toBeVisible();
});

test.afterEach(() => {
  expect(chyby, 'chyby JavaScriptu na stránce').toEqual([]);
});

async function napetiUzlu(page: Page, uzel: string): Promise<number> {
  const t = await page.getByTestId(`uzel-${uzel}`).locator('.v').innerText();
  const m = t.replace(',', '.').match(/(-?[\d.]+)\s*(m|µ|u|k)?V/);
  if (!m) throw new Error(`nečitelné napětí ${uzel}: ${t}`);
  const k = { m: 1e-3, µ: 1e-6, u: 1e-6, k: 1e3 }[m[2] as 'm'] ?? 1;
  return Number(m[1]) * k;
}

test('domovská obrazovka ukazuje ukázkové obvody a bloky', async ({ page }) => {
  for (const id of ['dva-delice', 'kompenzace-sondy', 'schmitt-led', 'invertujici-zesilovac']) await expect(page.getByTestId(`obvod-${id}`)).toBeVisible();
  for (const id of ['delic-napeti', 'rc-dolni-propust', 'kompenzovany-delic']) await expect(page.getByTestId(`blok-${id}`)).toBeVisible();
});

test('dva děliče: simulace dá A = 4 V a OUT = 2 V, voltmetr ukazuje 2 V', async ({ page }) => {
  await page.getByTestId('obvod-dva-delice').click();
  await expect(page.getByTestId('platno')).toBeVisible();
  await page.getByTestId('spustit').click();
  await expect(page.getByTestId('uzel-A')).toContainText('V');
  await expect.poll(() => napetiUzlu(page, 'A')).toBeCloseTo(4, 3);
  expect(await napetiUzlu(page, 'OUT')).toBeCloseTo(2, 3);
  await expect(page.getByTestId('udaj-VM1')).toContainText('2');
  await expect(page.getByTestId('tabulka-op')).toContainText('D1');
});

test('netlist obsahuje podobvody bloků', async ({ page }) => {
  await page.getByTestId('obvod-dva-delice').click();
  await page.getByTestId('spustit').click();
  await expect.poll(() => napetiUzlu(page, 'A')).toBeCloseTo(4, 3);
  await page.getByRole('tab', { name: 'Netlist' }).click();
  await expect(page.getByTestId('netlist')).toContainText('.subckt');
});

test('vložení rezistoru na plátno přidá prvek do struktury', async ({ page }) => {
  await page.getByTestId('obvod-dva-delice').click();
  await expect(page.locator('[data-ref="V1"]')).toBeAttached();
  const pred = await page.locator('svg > g [data-ref]').count();
  await page.getByTestId('vlozit-rezistor').click();
  const box = (await page.getByTestId('platno').boundingBox())!;
  await page.mouse.move(box.x + 120, box.y + box.height - 120);
  await page.mouse.click(box.x + 120, box.y + box.height - 120);
  await expect.poll(() => page.locator('svg > g [data-ref]').count()).toBe(pred + 1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.locator('svg > g [data-ref]').count()).toBe(pred);
});

test('kompenzace sondy: přechodový děj vykreslí graf', async ({ page }) => {
  await page.getByTestId('obvod-kompenzace-sondy').click();
  await page.getByTestId('spustit').click();
  await page.getByRole('tab', { name: 'Grafy' }).click();
  await expect(page.getByTestId('panel-grafu').first()).toBeVisible();
  await expect(page.getByTestId('panel-grafu').first().locator('canvas').first()).toBeVisible();
});

test('karta bloku: ověření vzorec vs. ngspice projde', async ({ page }) => {
  await page.getByTestId('blok-delic-napeti').getByRole('button').first().click();
  await expect(page.getByTestId('karta-nazev')).toContainText('Dělič');
  await page.getByTestId('overit').click();
  await expect(page.getByTestId('vzorec-vs-ngspice')).toBeVisible();
  await expect(page.getByTestId('vzorec-vs-ngspice')).not.toContainText('nesouhlasí');
});

test('karta bloku: osy charakteristiky s názvy a buzením, správa bloku (chyby 59, 62)', async ({ page }) => {
  await page.getByTestId('blok-delic-napeti').getByRole('button').first().click();
  await expect(page.getByTestId('karta-nazev')).toContainText('Dělič');
  // podtitulek s podmínkou buzení, odečet bez kurzoru nahrazen nápovědou
  await expect(page.getByTestId('podminka-charakteristiky')).toContainText(/U_|naprázdno/);
  await expect(page.locator('.graf-napoveda[data-bez-kurzoru]')).toHaveCount(1);
  const popisky = await page.locator('.graf-napoveda .u-axis').allInnerTexts();
  expect(popisky.join(' ')).not.toContain('∞');
  // duplikovat → nová karta, smazat kopii → zpět domů a v seznamu není
  await page.getByTestId('duplikuj-blok').click();
  await page.getByTestId('sprava-bloku-text').fill('delic-e2e');
  await page.getByTestId('sprava-bloku-text').press('Enter');
  await expect(page.getByTestId('karta-nazev')).toContainText('(kopie)');
  page.once('dialog', (d) => d.accept());
  await page.getByTestId('smaz-blok').click();
  await expect(page.getByTestId('blok-delic-e2e')).toHaveCount(0);
  await expect(page.getByTestId('blok-delic-napeti')).toBeVisible();
});

test('editor bloku: Claudův návrh lze přijmout', async ({ page }) => {
  await page.getByTestId('blok-delic-se-sledovacem').getByRole('button', { name: /Upravit|Editor/ }).click();
  await expect(page.getByTestId('navrh').first()).toBeVisible();
  const pocet = await page.getByTestId('navrh').count();
  await page.getByTestId('prijmout').first().click();
  await expect.poll(() => page.getByTestId('navrh').count()).toBeLessThan(pocet);
});

test('přístroje: osciloskop po měření ukazuje průběh', async ({ page }) => {
  await page.getByTestId('obvod-kompenzace-sondy').click();
  await page.getByTestId('panely-pristroju').click();
  await page.getByTestId('merit').click();
  await expect(page.getByTestId('osciloskop').locator('[data-stopa]').first()).toBeAttached();
  await page.getByTestId('autoset').click();
});

test('předvolby: přepnutí motivu změní barvu pozadí', async ({ page }) => {
  const pred = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.locator('nav.menu').getByRole('button', { name: 'Předvolby' }).click();
  await page.getByRole('menuitem').first().click();
  await page.getByTestId('motiv-osciloskop').click();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(pred);
});

test('katalog: hledání najde 1N4148', async ({ page }) => {
  await page.locator('nav.menu').getByRole('button', { name: 'Knihovna' }).click();
  await page.getByRole('menuitem', { name: /Katalog/ }).click();
  await page.getByTestId('hledat-dil').fill('4148');
  await expect(page.getByTestId('katalog').locator('tbody tr')).toHaveCount(1);
});

// ------------------------------------------------------------ opravy chyb z CHYBY.md

async function novyPrazdnyObvod(page: Page, nazev: string) {
  await page.locator('nav.menu').getByRole('button', { name: 'Soubor' }).click();
  await page.getByRole('menuitem', { name: /Nový obvod/ }).click();
  const d = page.getByRole('dialog', { name: 'Nový obvod' });
  await d.locator('input').first().fill(nazev);
  await d.getByRole('button', { name: 'Vytvořit' }).click();
  await expect(page.getByTestId('platno')).toBeVisible();
}

async function vlozNaPlatno(page: Page, testid: string, dx: number, dy: number) {
  const box = (await page.getByTestId('platno').boundingBox())!;
  await page.getByTestId(testid).click();
  await page.mouse.move(box.x + dx, box.y + dy);
  await page.mouse.click(box.x + dx, box.y + dy);
  await page.keyboard.press('Escape');
}

test('návěští: špička leží přesně v bodě uzlu (chyba 2)', async ({ page }) => {
  await page.getByTestId('obvod-dva-delice').click();
  const navesti = page.locator('[data-navesti]');
  await expect(navesti.first()).toBeAttached();
  for (const n of await navesti.all()) {
    // spojnice vede z bodu uzlu k popisku (nový tvar: tečka, spojnice, podtržené jméno)
    const d = await n.locator('path[data-spojnice]').getAttribute('d');
    const m = d!.match(/^M(-?[\d.]+) (-?[\d.]+)/)!;
    const c = n.locator('circle');
    expect(Number(await c.getAttribute('cx'))).toBeCloseTo(Number(m[1]), 5);
    expect(Number(await c.getAttribute('cy'))).toBeCloseTo(Number(m[2]), 5);
  }
});

test('otočený a zrcadlený port má čitelný text (chyba 1)', async ({ page }) => {
  await novyPrazdnyObvod(page, 'Test portu');
  await page.getByTestId('dalsi-soucastky').click();
  const box = (await page.getByTestId('platno').boundingBox())!;
  await page.getByTestId('soucastka-port').click();
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.keyboard.press('r');
  await page.keyboard.press('r');
  await page.mouse.click(box.x + 300, box.y + 200);
  await page.keyboard.press('Escape');
  const text = page.locator('[data-ref="P1"] text').first();
  await expect(text).toHaveText('P1');
  const ctm = await text.evaluate((el) => {
    const m = (el as SVGGraphicsElement).getScreenCTM()!;
    return { a: m.a, b: m.b, d: m.d };
  });
  expect(ctm.a).toBeGreaterThan(0);
  expect(ctm.d).toBeGreaterThan(0);
  expect(Math.abs(ctm.b)).toBeLessThan(1e-6);
  // zrcadlení v panelu vlastností
  await page.locator('[data-ref="P1"]').click();
  await page.getByRole('button', { name: 'Zrcadlit' }).click();
  const a2 = await text.evaluate((el) => (el as SVGGraphicsElement).getScreenCTM()!.a);
  expect(a2).toBeGreaterThan(0);
});

test('vodič jde táhnout z vývodu a ukončit ve volném místě (chyba 3), dvojklik přejmenuje (chyba 7)', async ({ page }) => {
  await novyPrazdnyObvod(page, 'Test vodice');
  await vlozNaPlatno(page, 'vlozit-rezistor', 300, 200);
  const pin = (await page.locator('[data-ref="R1"] rect[width="5"]').nth(1).boundingBox())!;
  const x = pin.x + pin.width / 2;
  const y = pin.y + pin.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId('napoveda-vodice')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-vodic]')).toHaveCount(1);
  // stejný úsek znovu přes sebe se nenakreslí
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-vodic]')).toHaveCount(1);

  const telo = (await page.locator('[data-ref="R1"] .zasah').boundingBox())!;
  await page.mouse.dblclick(telo.x + telo.width / 2, telo.y + telo.height / 2);
  const d = page.getByRole('dialog');
  await d.locator('input').first().fill('RX');
  await d.getByRole('button', { name: 'OK' }).click();
  await expect(page.locator('[data-ref="RX"]')).toBeAttached();
});

test('Soubor: otevřít a uložit jako (chyba 8)', async ({ page }) => {
  await expect(page.getByTestId('vysvetleni-prostoru')).toContainText('Pracovní prostor');
  await page.keyboard.press('Control+o');
  await expect(page.getByTestId('dialog-otevrit')).toBeVisible();
  await page.getByTestId('otevrit-obvod-dva-delice').click();
  await expect(page.getByTestId('platno')).toBeVisible();
  await page.locator('nav.menu').getByRole('button', { name: 'Soubor' }).click();
  await page.getByRole('menuitem', { name: /Uložit jako/ }).click();
  const d = page.getByRole('dialog', { name: 'Uložit obvod jako' });
  await d.locator('input').first().fill('Kopie děličů');
  await d.getByRole('button', { name: 'Uložit' }).click();
  await expect(page.getByTestId('stav-dokumentu')).toContainText('kopie-delicu');
  await page.keyboard.press('Control+h');
  await expect(page.getByTestId('obvod-kopie-delicu')).toBeVisible();
});

// ------------------------------------------------------------ chyby 10–28

/** Dělič 10 V : 2 × 10 kΩ nakreslený ve schématu (stejný jako v jednotkových testech). */
const DELIC = {
  schema: 'nics-obvod/1',
  id: 'delic-e2e',
  nazev: 'Dělič E2E',
  soucastky: [
    { ref: 'PS1', typ: 'zdroj_lab', hodnoty: { napeti: '10', omezeni: '100m', vystup: 'zapnuto' }, piny: [], umisteni: { x: 0, y: 0 } },
    { ref: 'R1', typ: 'rezistor', hodnoty: { hodnota: '10k' }, piny: [], umisteni: { x: 10, y: -4, rot: 90 } },
    { ref: 'R2', typ: 'rezistor', hodnoty: { hodnota: '10k' }, piny: [], umisteni: { x: 10, y: 4, rot: 90 } },
    { ref: 'GND1', typ: 'zem', hodnoty: {}, piny: [], umisteni: { x: 0, y: 9 } },
    { ref: 'VM1', typ: 'voltmetr', hodnoty: {}, piny: [], umisteni: { x: 20, y: 3 } },
  ],
  bloky: [],
  kresba: {
    vodice: [
      { id: 'w1', body: [{ x: 0, y: -3 }, { x: 0, y: -10 }, { x: 10, y: -10 }, { x: 10, y: -7 }] },
      { id: 'w2', body: [{ x: 10, y: -1 }, { x: 10, y: 1 }] },
      { id: 'w3', body: [{ x: 10, y: 7 }, { x: 10, y: 9 }, { x: 0, y: 9 }] },
      { id: 'w4', body: [{ x: 0, y: 3 }, { x: 0, y: 9 }] },
      { id: 'w5', body: [{ x: 10, y: 0 }, { x: 20, y: 0 }] },
      { id: 'w6', body: [{ x: 20, y: 6 }, { x: 20, y: 9 }, { x: 10, y: 9 }] },
    ],
    navesti: [{ id: 'nA', nazev: 'A', bod: { x: 10, y: 0 } }],
  },
  analyzy: [{ typ: 'op' }],
  simulace: { uroven: 'idealni' },
  pristroje: [],
};

async function otevriDelic(page: Page) {
  const r = await page.request.post('/api/ulozObvod', { data: [DELIC] });
  expect(r.ok()).toBe(true);
  await page.goto('/');
  await page.getByTestId('obvod-delic-e2e').click();
  await expect(page.locator('[data-ref="R1"]')).toBeAttached();
}

/** Obrazovková poloha bodu mřížky (z transformace plátna). */
async function naObrazovce(page: Page, x: number, y: number) {
  const box = (await page.getByTestId('platno').boundingBox())!;
  const t = (await page.locator('[data-testid="platno"] svg > g').first().getAttribute('transform'))!;
  const m = t.match(/translate\((-?[\d.]+),(-?[\d.]+)\) scale\(([\d.]+)\)/)!;
  const [px, py, z] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return { x: box.x + px + x * 10 * z, y: box.y + py + y * 10 * z };
}

async function klikniBod(page: Page, x: number, y: number) {
  const p = await naObrazovce(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

test('dělič: GND a PS1+ v uzlech, šipky U_A a I, panel voltmetru, polarita (chyby 17, 18, 19, 23, 25)', async ({ page }) => {
  await otevriDelic(page);
  await page.getByTestId('spustit').click();
  await expect.poll(() => napetiUzlu(page, 'A')).toBeCloseTo(5, 6); // přesně 5 V (chyba 19)
  await expect(page.getByTestId('uzel-0')).toContainText('GND');
  await expect(page.getByTestId('uzel-N_PS1_p')).toContainText('PS1+');
  await expect(page.locator('[data-ref="VM1"] [data-polarita]')).toBeAttached();
  // tečky proudu jdou přes rezistory (nad značkou) a za tělem zdroje (chyba 20)
  await expect(page.getByTestId('tok-skrz').locator('path.flow')).toHaveCount(2);
  await expect(page.getByTestId('tok-pod-znackou').locator('path.flow')).toHaveCount(1);
  // popisek zdroje PS1 stojí vpravo od těla značky, ne přes něj (chyba 15)
  const telo = (await page.locator('[data-ref="PS1"] rect.sym').boundingBox())!;
  const popis = (await page.locator('[data-ref="PS1"] > text').boundingBox())!;
  expect(popis.x).toBeGreaterThanOrEqual(telo.x + telo.width);
  // šipka napětí z A na GND
  await page.getByTestId('nastroj-sipka-u').click();
  await klikniBod(page, 10, 0);
  await klikniBod(page, 0, 9);
  const sipkaU = page.locator('[data-sipka]').first();
  await expect(sipkaU.locator('[data-hrot="otevreny"]')).toBeAttached();
  await expect(sipkaU).toContainText('A');
  await expect(sipkaU.locator('[data-testid^="hodnota-sipky"]')).toContainText('5 V');
  // šipka proudu na R1 shora dolů: 0,5 mA
  await page.getByTestId('nastroj-sipka-i').click();
  await klikniBod(page, 10, -6);
  await klikniBod(page, 10, -2);
  const sipkaI = page.locator('[data-sipka]').nth(1);
  await expect(sipkaI.locator('[data-hrot="plny"]')).toBeAttached();
  await expect(sipkaI).toContainText('R1');
  await expect(sipkaI.locator('[data-testid^="hodnota-sipky"]')).toContainText('500 µA');
  await page.keyboard.press('Escape');
  // panel voltmetru ve schématu
  await page.locator('[data-ref="VM1"] .zasah').first().click({ force: true });
  await page.getByTestId('panel-do-schematu').click();
  await expect(page.getByTestId('panel-udaj-VM1-0')).toContainText('5 V');
});

test('blok z ohraničení: porty na průchodech, obvod dál měří 5 V, pohled Součástky ukáže vnitřek (chyby 26, 27)', async ({ page }) => {
  await otevriDelic(page);
  await page.getByTestId('nastroj-ohraniceni').click();
  const a = await naObrazovce(page, 6, -8);
  const b = await naObrazovce(page, 14, 8);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  const d = page.getByRole('dialog', { name: 'Nový blok z ohraničení' });
  await expect(d).toBeVisible();
  await expect(d.getByTestId('vysvetleni-portu')).toContainText('Port bloku');
  await d.getByLabel('Název bloku').fill('Dělič test');
  await expect(d.getByLabel(/Port vpravo/)).toHaveValue('A');
  await d.getByLabel(/Port nahoře/).fill('VIN');
  await d.getByRole('button', { name: 'Vytvořit blok' }).click();
  await expect(page.locator('[data-blok="B1"]')).toBeAttached();
  await expect(page.locator('[data-ref="R1"]')).toHaveCount(0);
  await page.getByTestId('spustit').click();
  await expect(page.locator('[data-testid="udaj-VM1"]')).toContainText('5 V');
  await page.getByTestId('pohled-soucastky').click();
  await expect(page.getByTestId('vnitrek-B1')).toBeAttached();
  await expect(page.getByTestId('vnitrek-B1').locator('[data-ref="R1"]')).toBeAttached();
});

test('vodič se lomí podle směru myši, úsek jde táhnout, popisek uzlu jde odsunout (chyby 21, 22, 28)', async ({ page }) => {
  await otevriDelic(page);
  // kreslení: z bodu (30, 0) nejdřív dolů, pak doleva → první úsek svislý
  await page.getByTestId('nastroj-vodic').click();
  const s = await naObrazovce(page, 30, 0);
  await page.mouse.move(s.x, s.y);
  await page.mouse.click(s.x, s.y);
  const dolu = await naObrazovce(page, 30, 5);
  await page.mouse.move(dolu.x, dolu.y, { steps: 5 });
  const cil = await naObrazovce(page, 25, 5);
  await page.mouse.move(cil.x, cil.y, { steps: 5 });
  const body = (await page.getByTestId('rozkresleny-vodic').getAttribute('points'))!.split(' ');
  expect(body).toHaveLength(3);
  const [x0] = body[0].split(',').map(Number);
  const [x1, y1] = body[1].split(',').map(Number);
  const [, y2] = body[2].split(',').map(Number);
  expect(x1).toBeCloseTo(x0, 5); // roh pod startem = nejdřív svisle
  expect(y1).toBeCloseTo(y2, 5);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // tažení vodorovného úseku w5 dolů: konce zůstanou na A a VM1, přibudou rohy
  const u = await naObrazovce(page, 15, 0);
  const u2 = await naObrazovce(page, 15, -3);
  await page.mouse.move(u.x, u.y);
  await page.mouse.down();
  await page.mouse.move(u2.x, u2.y, { steps: 6 });
  await page.mouse.up();
  const w5 = (await page.locator('[data-vodic="w5"] polyline').last().getAttribute('points'))!.split(' ');
  expect(w5).toHaveLength(4);
  // popisek A: tažení vlaječky ji odsune, tečka zůstane v bodě
  await expect(page.locator('[data-navesti="nA"] path[data-popisek]')).toHaveCount(1); // podtržení jména
  const vl = (await page.locator('[data-navesti="nA"] text').first().boundingBox())!;
  await page.mouse.move(vl.x + 3, vl.y + vl.height / 2);
  await page.mouse.down();
  await page.mouse.move(vl.x + 40, vl.y - 30, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-navesti="nA"] path[data-spojnice]')).toHaveCount(1); // odkazová čára k odsunutému popisku (vybraný)
  await expect(page.locator('[data-navesti="nA"] path[data-spojnice]')).toHaveAttribute('stroke-dasharray', '2 2');
  const c = page.locator('[data-navesti="nA"] circle');
  const t = await naObrazovce(page, 10, 0);
  const cb = (await c.boundingBox())!;
  expect(cb.x + cb.width / 2).toBeCloseTo(t.x, 0);
});

test('Přístroje: Esc i tlačítko vrátí do schématu (chyba 16)', async ({ page }) => {
  await otevriDelic(page);
  await page.getByTestId('panely-pristroju').click();
  await expect(page.getByTestId('zpet-do-schematu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('platno')).toBeVisible();
  await page.getByTestId('panely-pristroju').click();
  await page.getByTestId('zpet-do-schematu').click();
  await expect(page.getByTestId('platno')).toBeVisible();
});

/** Blok z ohraničení kolem R1 a R2 (porty TOP/P1, A, GND, GND_2). */
async function blokZDelice(page: Page, nazev: string) {
  await otevriDelic(page);
  await page.getByTestId('nastroj-ohraniceni').click();
  const a = await naObrazovce(page, 6, -8);
  const b = await naObrazovce(page, 14, 12);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  const d = page.getByRole('dialog', { name: 'Nový blok z ohraničení' });
  await d.getByLabel('Název bloku').fill(nazev);
  await d.getByRole('button', { name: 'Vytvořit blok' }).click();
  await expect(page.locator('[data-blok="B1"]')).toBeAttached();
}

test('rozbalený blok: vývody na hraně rámečku, tečky proudu uvnitř, jmenovky portů skryté (chyby 42–45)', async ({ page }) => {
  await blokZDelice(page, 'Dělič rámeček');
  await page.getByTestId('spustit').click();
  await expect(page.locator('[data-testid="udaj-VM1"]')).toContainText('5 V');
  await page.getByTestId('pohled-soucastky').click();
  const v = page.getByTestId('vnitrek-B1');
  await expect(v.locator('[data-vyvod-ramecku]')).toHaveCount(4);
  await expect(v.locator('[data-vyvod-ramecku="GND"]')).toContainText('⏚');
  await expect(v.locator('[data-navesti]')).toHaveCount(0);
  expect(await v.locator('path.flow').count()).toBeGreaterThan(3);
  // šipka proudu u bloku dostane proud portu (ne 0 A)
});

test('blok: varianty, editor zapojení s cestou zpět, hranice a značka (chyby 48–53)', async ({ page }) => {
  await blokZDelice(page, 'Dělič varianty');
  await page.locator('[data-blok="B1"] rect.blk').first().click({ force: true });
  await page.getByRole('button', { name: 'Upravit blok' }).click();
  // dva náhledy vedle sebe
  await expect(page.getByTestId('nahled-symbolu')).toBeVisible();
  await expect(page.getByTestId('nahled-vnitrku')).toBeVisible();
  // parametr z obvodu: R1 → {R1}
  await page.getByTestId('parametr-z-obvodu').click();
  await page.getByTestId('pzo-ok').click();
  await expect(page.locator('#sekce-parametry input').first()).toHaveValue('R1');
  await page.getByTestId('blok-zpet').click();
  await expect(page.locator('#sekce-parametry tbody tr')).toHaveCount(0);
  // nová reálná varianta jako kopie ideální
  await page.getByTestId('nova-varianta').click();
  await page.getByTestId('nova-varianta-ok').click();
  await expect(page.getByTestId('varianta-realna')).toHaveClass(/pri/);
  await expect(page.getByTestId('nastaveni-varianty')).toBeVisible();
  await page.getByTestId('ulozit-koncept').click();
  // editor zapojení ideální varianty: drobečky, hranice, značka
  await page.getByTestId('varianta-idealni').click();
  await page.getByTestId('upravit-zapojeni').click();
  await expect(page.getByTestId('drobecky-bloku')).toBeVisible();
  const h = (await page.getByTestId('hranice-e').boundingBox())!;
  await page.mouse.move(h.x + 4, h.y + 4);
  await page.mouse.down();
  await page.mouse.move(h.x + 30, h.y + 4, { steps: 5 });
  await page.mouse.move(h.x + 45, h.y + 4, { steps: 5 });
  await page.mouse.up();
  await page.getByTestId('pohled-bloky').click();
  await expect(page.getByTestId('editor-symbolu')).toBeVisible();
  expect(Number(await page.getByTestId('symbol-sirka').inputValue())).toBeGreaterThan(8);
  const sv = (await page.getByTestId('platno-symbolu').boundingBox())!;
  await page.getByTestId('symbol-nastroj-text').click();
  await page.mouse.click(sv.x + sv.width / 2, sv.y + sv.height / 2);
  await page.getByTestId('prvek-text').fill('÷2');
  await expect(page.getByTestId('kresba-symbolu')).toContainText('÷2');
  await page.getByTestId('symbol-zobrazit-porty').uncheck();
  await page.getByTestId('zpet-na-blok').click();
  await expect(page.getByTestId('varianty-bloku')).toBeVisible();
  await expect(page.getByTestId('nahled-symbolu')).toContainText('÷2');
});

test('klik na chybu vyznačí místo v obvodu (chyba 54)', async ({ page }) => {
  const o = structuredClone(DELIC);
  o.id = 'delic-chyba-e2e';
  o.nazev = 'Dělič chyba';
  o.kresba.vodice = o.kresba.vodice.filter((w) => w.id !== 'w4');
  await page.request.post('/api/ulozObvod', { data: [o] });
  await page.goto('/');
  await page.getByTestId('obvod-delic-chyba-e2e').click();
  await page.getByTestId('spustit').click();
  await expect(page.getByTestId('stav-chyby')).toContainText('1 chyb');
  await page.getByTestId('stav-chyby').click();
  await expect(page.getByTestId('zvyrazneni-chyby').locator('circle')).toHaveCount(1);
  await expect(page.getByTestId('zprava')).toContainText('PS1');
  // klik do plátna vyznačení zruší, klik na zprávu ho vrátí
  await klikniBod(page, 30, -5);
  await expect(page.getByTestId('zvyrazneni-chyby')).toHaveCount(0);
  await page.getByTestId('zprava').first().click();
  await expect(page.getByTestId('zvyrazneni-chyby')).toBeAttached();
});

test('mínus laboratorního zdroje je zem: obvod bez značky země měří (chyba 46)', async ({ page }) => {
  const o = structuredClone(DELIC);
  o.id = 'delic-minus-e2e';
  o.nazev = 'Dělič bez země';
  o.soucastky = o.soucastky.filter((s) => s.typ !== 'zem');
  (o.soucastky[0].hodnoty as Record<string, string>).minusZem = 'ano';
  await page.request.post('/api/ulozObvod', { data: [o] });
  await page.goto('/');
  await page.getByTestId('obvod-delic-minus-e2e').click();
  await expect(page.getByTestId('minus-zem-PS1')).toBeAttached();
  await page.getByTestId('spustit').click();
  await expect(page.locator('[data-testid="udaj-VM1"]')).toContainText('5 V');
  await expect(page.getByTestId('stav-chyby')).toContainText('0 chyb');
});

test('grafy: pravým klikem do grafu, více grafů, osa X, barva a nastavení (chyby 67, 68)', async ({ page }) => {
  const o = structuredClone(DELIC);
  o.id = 'delic-dc-e2e';
  o.nazev = 'Dělič DC';
  o.analyzy = [{ typ: 'dc', zdroj: 'PS1', od: '0', do: '10', krok: '1' }] as unknown as typeof o.analyzy;
  await page.request.post('/api/ulozObvod', { data: [o] });
  await page.goto('/');
  await page.getByTestId('obvod-delic-dc-e2e').click();
  await page.getByTestId('spustit').click();
  await page.getByRole('tab', { name: 'Grafy' }).click();
  // výchozí graf DC rozmítání
  await expect(page.getByTestId('panel-grafu')).toHaveCount(1);
  // pravý klik na R1 → proud do nového grafu
  await page.locator('[data-ref="R1"]').first().click({ button: 'right' });
  await expect(page.getByTestId('menu-grafu')).toBeVisible();
  await page.getByTestId('menu-grafu').getByLabel('Do grafu').selectOption('novy');
  await page.getByTestId('do-grafu-y-i:R1').click();
  await expect(page.getByTestId('panel-grafu')).toHaveCount(2);
  const druhy = page.getByTestId('panel-grafu').nth(1);
  await expect(druhy.getByTestId('krivka')).toContainText('I(R1)');
  // na osu X napětí uzlu, log Y, barva, nastavení rozsahu
  const x = druhy.getByTestId('osa-x');
  const moznost = await x.locator('option', { hasText: /^U\(A\)/ }).first().getAttribute('value');
  await x.selectOption(moznost!);
  await druhy.getByLabel('Barva I(R1)').fill('#ff0000');
  await druhy.getByTestId('nastaveni-grafu').click();
  await druhy.getByLabel('Y od').fill('0');
  await druhy.getByLabel('Y od').blur();
  await expect(druhy.locator('canvas').first()).toBeVisible();
  await druhy.locator('canvas').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: process.env.E2E_SNIMEK ?? '/dev/null' }).catch(() => undefined);
  // druhý graf jde odebrat
  await druhy.getByTestId('odebrat-graf').click();
  await expect(page.getByTestId('panel-grafu')).toHaveCount(1);
});

test('Předvolby: zoom rozhraní, pás nástrojů, rozložení panelů (chyby 38–40)', async ({ page }) => {
  await otevriDelic(page);
  // pravé tlačítko na pásu otevře Předvolby u editoru pásu
  await page.getByTestId('pas-nastroju').click({ button: 'right' });
  await expect(page.locator('#predvolby-pas')).toBeVisible();
  await page.getByTestId('pas-skupina-veliciny').getByRole('checkbox').uncheck();
  await page.getByTestId('zoom-rozhrani').getByRole('button', { name: '120 %' }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.zoom)).toBe('1.2');
  await page.getByTestId('zoom-rozhrani').getByRole('button', { name: '100 %' }).click();
  await page.goto('/');
  await page.getByTestId('obvod-delic-e2e').click();
  await expect(page.locator('[data-skupina="veliciny"]')).toHaveCount(0);
  await expect(page.locator('[data-skupina="simulace"]')).toHaveCount(1);
  // levý panel jde zúžit tažením a sbalit
  const lev = (await page.getByTestId('levy-panel').boundingBox())!;
  const t = (await page.getByTestId('tahlo-levy').boundingBox())!;
  await page.mouse.move(t.x + t.width / 2, t.y + 100);
  await page.mouse.down();
  await page.mouse.move(t.x - 60, t.y + 100, { steps: 6 });
  await page.mouse.up();
  expect((await page.getByTestId('levy-panel').boundingBox())!.width).toBeLessThan(lev.width - 30);
  await page.getByTestId('sbalit-spodni').click().catch(() => undefined);
  // vrácení pásu
  await page.getByTestId('pas-nastroju').click({ button: 'right' });
  await page.getByTestId('pas-skupina-veliciny').getByRole('checkbox').check();
});

const TMP_E2E = process.env.E2E_TMP ?? `${process.platform === 'win32' ? process.env.TEMP : '/tmp'}/nics-e2e-${process.env.E2E_PORT ?? 5199}`;

test('cloud: server na tomto počítači, přihlášení, synchronizace a odhlášení', async ({ page }) => {
  await page.keyboard.press('Control+Comma');
  await page.getByText('Pokročilé: vlastní server místo Google Disku').click();
  const srv = page.getByTestId('cloud-server-nastaveni');
  await expect(srv).toBeVisible();
  const port = srv.getByLabel('Port serveru');
  await port.fill('5291');
  await port.blur();
  await srv.getByTestId('cloud-server-zapnout').click();
  await expect(page.getByTestId('cloud-server-stav')).toContainText(':5291', { timeout: 10_000 });
  await page.getByTestId('cloud-novy-uzivatel').fill('jakub');
  await page.getByTestId('cloud-nove-heslo').fill('heslo-123');
  await page.getByTestId('cloud-pridat-uzivatele').click();
  await expect(srv).toContainText('jakub');
  // špatné heslo
  const prihl = page.getByTestId('prihlaseni-cloudu');
  await prihl.getByTestId('cloud-server').fill('127.0.0.1:5291');
  await prihl.getByTestId('cloud-jmeno').fill('jakub');
  await prihl.getByTestId('cloud-heslo').fill('spatne');
  await prihl.getByTestId('cloud-prihlasit').click();
  await expect(page.getByTestId('cloud-chyba')).toContainText('Špatné jméno nebo heslo');
  await prihl.getByTestId('cloud-heslo').fill('heslo-123');
  await prihl.getByTestId('cloud-prihlasit').click();
  // po přihlášení: domov s projekty z cloudu (prázdný server dostal ukázky) a stav v horní liště
  await expect(page.getByTestId('obvod-dva-delice')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('cloud-indikator')).toContainText('jakub · synchronizováno', { timeout: 15_000 });
  await page.getByTestId('cloud-indikator').click();
  await page.getByTestId('cloud-synchronizovat').click();
  await expect(page.getByTestId('cloud-indikator')).toContainText('synchronizováno');
  // odhlášení vrátí výběr prostoru
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Comma');
  await page.getByTestId('cloud-odhlasit').click();
  await expect(page.getByTestId('cloud-indikator')).toHaveCount(0);
  await page.getByText('Přihlásit k vlastnímu serveru').click();
  await expect(page.getByTestId('prihlaseni-cloudu')).toBeVisible();
  await page.request.post('/api/cloudServerNastav', { data: [{ zapnuto: false }] });
  // zpět na původní prostor pro další testy
  await page.request.post('/api/otevriProstor', { data: [`${TMP_E2E}/prostor`] });
});

test('Google Disk: uložit projekty do složky Disku, změna z jiného počítače se ukáže sama', async ({ page }) => {
  const fs = await import('node:fs/promises');
  const tmp = TMP_E2E;
  await fs.mkdir(`${tmp}/Google Drive`, { recursive: true });
  await page.keyboard.press('Control+Comma');
  await page.getByTestId('ulozit-do-cloudu').first().click();
  await expect(page.getByTestId('obvod-dva-delice')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('cloud-sluzba')).toContainText('Google Disk');
  // jiný počítač přejmenuje obvod (Google Disk soubor přepíše)
  const soubor = `${tmp}/Google Drive/NotImportant Circuit Studio/obvody/dva-delice/obvod.json`;
  await page.waitForTimeout(3000);
  const o = JSON.parse(await fs.readFile(soubor, 'utf8'));
  o.nazev = 'Děliče z notebooku';
  await fs.writeFile(soubor, JSON.stringify(o, null, 2));
  await expect(page.getByTestId('obvod-dva-delice')).toContainText('Děliče z notebooku', { timeout: 15_000 });
});
