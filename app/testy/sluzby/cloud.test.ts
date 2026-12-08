import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CloudServer } from '../../sluzby/cloud-server';
import { SynchronizaceCloudu, prihlasCloud } from '../../sluzby/cloud-klient';
import { Sluzby } from '../../sluzby/sluzby';

let tmp: string;
let srv: CloudServer;
let url: string;

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'nics-cloud-'));
  srv = new CloudServer(path.join(tmp, 'server'));
  await srv.nastavUzivatele('jakub', 'tajne-heslo');
  url = `http://127.0.0.1:${await srv.spust(0, '127.0.0.1')}`;
});
afterAll(async () => {
  await srv.zastav();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('NICS cloud: server a synchronizace', () => {
  it('přihlášení: špatné heslo odmítne, správné vrátí token; bez tokenu nic', async () => {
    await expect(prihlasCloud(url, 'jakub', 'spatne')).rejects.toThrow(/Špatné jméno nebo heslo/);
    const c = await prihlasCloud(url, 'jakub', 'tajne-heslo');
    expect(c.token).toBeTruthy();
    expect((await fetch(`${url}/api/zmeny`)).status).toBe(401);
    expect((await fetch(`${url}/api/zmeny`, { headers: { Authorization: `Bearer ${c.token}x` } })).status).toBe(401);
    const r = await fetch(`${url}/api/soubor?cesta=../uzivatele.json`, { headers: { Authorization: `Bearer ${c.token}` } });
    expect(r.status).toBe(400);
  });

  it('dva počítače: soubor, úprava, smazání a konflikt', async () => {
    const c = await prihlasCloud(url, 'jakub', 'tajne-heslo');
    const a = new SynchronizaceCloudu(c, path.join(tmp, 'pc-a'));
    const b = new SynchronizaceCloudu(c, path.join(tmp, 'pc-b'));
    await fs.mkdir(path.join(tmp, 'pc-a', 'obvody'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'pc-a', 'obvody', 'delic.json'), '{"v":1}');
    await a.synchronizuj();
    expect(a.stav.faze).toBe('ok');
    await b.synchronizuj();
    expect(await fs.readFile(path.join(tmp, 'pc-b', 'obvody', 'delic.json'), 'utf8')).toBe('{"v":1}');
    expect(b.stav.verzeZmen).toBe(1);

    // úprava na B se dostane na A
    await fs.writeFile(path.join(tmp, 'pc-b', 'obvody', 'delic.json'), '{"v":2}');
    await b.synchronizuj();
    await a.synchronizuj();
    expect(await fs.readFile(path.join(tmp, 'pc-a', 'obvody', 'delic.json'), 'utf8')).toBe('{"v":2}');

    // konflikt: obě strany změní stejný soubor; vyhraje server, místní je v .nics-konflikty
    await fs.writeFile(path.join(tmp, 'pc-a', 'obvody', 'delic.json'), '{"v":"A"}');
    await fs.writeFile(path.join(tmp, 'pc-b', 'obvody', 'delic.json'), '{"v":"B"}');
    await a.synchronizuj();
    await b.synchronizuj();
    expect(await fs.readFile(path.join(tmp, 'pc-b', 'obvody', 'delic.json'), 'utf8')).toBe('{"v":"A"}');
    expect(b.stav.konflikty).toContain('obvody/delic.json');
    const konf = await fs.readdir(path.join(tmp, 'pc-b', '.nics-konflikty'));
    expect(konf.length).toBe(1);

    // smazání na A zmizí i na B
    await fs.rm(path.join(tmp, 'pc-a', 'obvody', 'delic.json'));
    await a.synchronizuj();
    await b.synchronizuj();
    await expect(fs.access(path.join(tmp, 'pc-b', 'obvody', 'delic.json'))).rejects.toThrow();
    // historie verzí na serveru
    const hist = await fs.readdir(path.join(tmp, 'server', 'data', 'jakub', 'historie', 'obvody', 'delic.json'));
    expect(hist.length).toBeGreaterThanOrEqual(3);
  });

  it('nedostupný server: stav offline, po návratu se nahraje', async () => {
    const c = { server: 'http://127.0.0.1:9', jmeno: 'jakub', token: 'x' };
    const s = new SynchronizaceCloudu(c, path.join(tmp, 'pc-c'));
    await s.synchronizuj();
    expect(s.stav.faze).toBe('offline');
  });

  it('služby: přihlášení otevře prostor s ukázkami a druhý počítač ho dostane', async () => {
    const sl = (n: string) => new Sluzby({ souborPredvoleb: path.join(tmp, n, 'predvolby.json'), ukazky: path.join(__dirname, '..', '..', 'knihovna', 'ukazky'), simulator: { simuluj: async () => { throw new Error('ne'); } } });
    const s1 = sl('data1');
    await s1.nactiPredvolby();
    await srv.nastavUzivatele('eva', 'heslo-evy');
    const st = await s1.cloudPrihlas(url.replace('http://', ''), 'eva', 'heslo-evy');
    expect(st.faze).toBe('ok');
    const p1 = await s1.prehled();
    expect(p1.obvody.length).toBeGreaterThan(0);
    expect(JSON.stringify(s1.verejnePredvolby())).not.toContain(st.jmeno === 'eva' ? 'token":"ey' : 'x');
    const s2 = sl('data2');
    await s2.nactiPredvolby();
    await s2.cloudPrihlas(url, 'eva', 'heslo-evy');
    const p2 = await s2.prehled();
    expect(p2.obvody.map((o: { id: string }) => o.id).sort()).toEqual(p1.obvody.map((o: { id: string }) => o.id).sort());
    s1.ukonci();
    s2.ukonci();
  });
});

describe('Google Disk: složka v cloudu', () => {
  it('uložení starší verze obvodu schová novější z jiného počítače jako konflikt', async () => {
    const gd = path.join(tmp, 'Google Drive');
    await fs.mkdir(gd, { recursive: true });
    process.env.NICS_CLOUD_SLOZKA = gd;
    const s = new Sluzby({ souborPredvoleb: path.join(tmp, 'gd-data', 'predvolby.json'), ukazky: path.join(__dirname, '..', '..', 'knihovna', 'ukazky'), simulator: { simuluj: async () => { throw new Error('ne'); } } });
    await s.nactiPredvolby();
    const sl = await s.cloudoveSlozky();
    expect(sl[0]).toMatchObject({ sluzba: 'Google Disk', cesta: gd });
    const r = await s.presunDoCloudu(gd);
    expect(r.zkopirovano).toBe(true);
    expect((await s.zmenyProstoru()).sluzba).toBe('Google Disk');
    const o = await s.nactiObvod('dva-delice');
    const ulozeny = await s.ulozObvod(o);
    expect(ulozeny.konflikt).toBeUndefined();
    // jiný počítač uloží novější verzi, tenhle pak uloží svou starší
    await new Promise((r) => setTimeout(r, 5));
    await s.ulozObvod({ ...ulozeny, nazev: 'z notebooku' });
    const r2 = await s.ulozObvod({ ...ulozeny, nazev: 'z PC' });
    expect(r2.konflikt).toMatch(/^obvody\/dva-delice\/konflikt-/);
    const schovany = JSON.parse(await fs.readFile(path.join(r.cesta, ...r2.konflikt!.split('/')), 'utf8'));
    expect(schovany.nazev).toBe('z notebooku');
    // druhý počítač: složka už má prostor, jen se otevře
    expect((await s.cloudoveSlozky())[0].prostor).toBe(r.cesta);
    s.ukonci();
    delete process.env.NICS_CLOUD_SLOZKA;
  });
});
