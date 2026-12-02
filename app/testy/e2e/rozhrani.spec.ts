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
  await expect(page.getByTestId('graf-tran')).toBeVisible();
  await expect(page.getByTestId('graf-tran').locator('canvas').first()).toBeVisible();
});

test('karta bloku: ověření vzorec vs. ngspice projde', async ({ page }) => {
  await page.getByTestId('blok-delic-napeti').getByRole('button').first().click();
  await expect(page.getByTestId('karta-nazev')).toContainText('Dělič');
  await page.getByTestId('overit').click();
  await expect(page.getByTestId('vzorec-vs-ngspice')).toBeVisible();
  await expect(page.getByTestId('vzorec-vs-ngspice')).not.toContainText('nesouhlasí');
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
    const d = await n.locator('path').getAttribute('d');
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
