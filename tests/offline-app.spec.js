import { test, expect } from '@playwright/test';
import { blockInternet, openSinging, openSong, openTool, playSinging } from './helpers/journeys.js';

test.use({ serviceWorkers: 'allow' });
test.describe.configure({ timeout: 60_000 });

/** Lo que hay guardado, por paquetes. */
const packs = page => page.evaluate(async () => { const { offlinePacks } = await import('/src/data/OfflinePacks.js'); return Object.fromEntries((await offlinePacks.list()).map(({ id, state, saved, bytes }) => [id, { state, saved, bytes }])); });
const saved = async (page, id) => expect.poll(async () => (await packs(page))[id].state, { timeout: 40_000 }).toBe('saved');

test.describe('La app sin conexión', () => {
  test('se guarda sola y después se abre, busca, toca y canta sin internet', async ({ page, context }) => {
    await blockInternet(page);
    await page.goto('/');
    for (const id of ['app', 'cancionero', 'banda', 'voz', 'melodias', 'partituras']) await saved(page, id);
    expect((await packs(page)).karaoke).toMatchObject({ state: 'missing', saved: 0 });

    await context.setOffline(true);
    await page.reload();
    await openSong(page, 'Blackbird');
    await openSinging(page);
    await playSinging(page);
    await expect.poll(() => page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.backing.currentTimeMs), { timeout: 15_000 }).toBeGreaterThan(500);
  });

  test('en Ajustes se ve lo que hay guardado, y el piano se aprende sin internet', async ({ page, context }) => {
    await blockInternet(page);
    await page.goto('/');
    for (const id of ['app', 'cancionero', 'banda', 'voz', 'melodias', 'partituras']) await saved(page, id);
    await page.locator('#bottom-nav-container [data-tab="settings"]').click();
    const panel = page.locator('#offlinePanel');
    await expect(panel.locator('#offlineSummary')).toContainText('Todo listo');
    await expect(panel.locator('[data-row="cancionero"]')).toHaveAttribute('data-state', 'saved');
    await expect(panel.getByRole('button', { name: 'Guardar Karaoke grabado' })).toBeVisible();
    await expect(panel.getByRole('button')).toHaveCount(1);

    await context.setOffline(true);
    await page.reload();
    const host = await openTool(page, 'piano');
    await host.locator('[data-lesson="oda-a-la-alegria"]').click();
    await page.locator('[data-mode="listen"]').click();
    await expect(page.locator('.piano-hint')).toHaveText('Escucha', { timeout: 20_000 });
  });

  test('se abre sin conexión aunque se entrara un momento, con el cancionero a medias', async ({ page, context }) => {
    await blockInternet(page);
    await page.route('**/assets/data/library/0*.json*', route => route.abort());
    await page.goto('/');
    await saved(page, 'app');
    await context.setOffline(true);
    await page.goto('/index.html');
    await expect(page.locator('.song-row').first()).toBeVisible();
    await page.locator('.nav-tab-btn[data-tab="tools"]').click();
    await expect(page.getByRole('heading', { name: 'Herramientas' })).toBeVisible();
  });

  test('si se corta la descarga, sigue donde lo dejó sin volver a bajar lo que ya tiene', async ({ page, context }) => {
    const asked = []; let isCut = true;
    context.on('request', request => { const { pathname } = new URL(request.url()); if (request.serviceWorker() && /\/library\/\d+\.json$/.test(pathname)) asked.push(pathname); });
    await context.route(/\/library\/\d+\.json/, route => (isCut && asked.length > 60 ? route.abort() : route.continue()));
    await blockInternet(page);
    await page.goto('/');
    await expect.poll(async () => { const { saved: has, bytes } = (await packs(page)).cancionero; return has > 0 && has < bytes && asked.length > 60; }, { timeout: 30_000 }).toBe(true);
    await page.waitForTimeout(500);
    const before = await page.evaluate(async () => (await (await caches.open('tabs-chords')).keys()).map(({ url }) => new URL(url).pathname).filter(path => /\/library\/\d+\.json$/.test(path)));
    isCut = false; asked.length = 0;
    await page.reload();
    await saved(page, 'cancionero');
    expect(asked.filter(path => before.includes(path))).toEqual([]);
  });

  test('lo que se guardó con la versión anterior no se vuelve a bajar', async ({ page, context }) => {
    const songs = []; context.on('request', request => { if (request.serviceWorker() && /\/library\/\d+\.json/.test(request.url())) songs.push(request.url()); });
    // El almacén tal como lo dejaba la versión de antes: un nombre con su número y las direcciones sin versión.
    await page.route('**/src/mainV2.js', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await blockInternet(page);
    await page.goto('/');
    await page.evaluate(async () => {
      const store = await caches.open('tabs-chords-pro-v8.1'); const names = Array.from({ length: 40 }, (_, i) => `./assets/data/library/${String(i).padStart(3, '0')}.json`);
      await Promise.all(names.map(name => store.add(name)));
      await store.put('./assets/data/library/040.json', new Response('una hoja antigua'));
    });
    await page.unroute('**/src/mainV2.js');
    await page.reload();
    await saved(page, 'cancionero');
    expect(songs.filter(url => /\/0[0-3]\d\.json/.test(url))).toEqual([]);
    expect(songs.some(url => url.includes('/040.json'))).toBe(true);
    expect(await page.evaluate(() => caches.keys())).toEqual(['tabs-chords']);
  });

  test('una versión nueva avisa y solo entra cuando se toca el aviso', async ({ page }) => {
    await blockInternet(page);
    await page.goto('/');
    await saved(page, 'app');
    const reloads = []; page.on('load', () => reloads.push(1));
    // Para el navegador, el mismo service worker con otra dirección es una versión nueva.
    await page.evaluate(() => navigator.serviceWorker.register('/sw.js?nueva').then(() => {}));
    const notice = page.locator('.toast', { hasText: 'Hay una versión nueva de la app.' });
    await expect(notice).toBeVisible({ timeout: 20_000 });
    expect(reloads).toEqual([]);
    expect(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL)).not.toContain('nueva');
    await notice.getByRole('button', { name: 'Actualizar' }).click();
    await expect.poll(() => reloads.length).toBe(1);
    expect(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL)).toContain('nueva');
    await expect(page.locator('.song-row').first()).toBeVisible();
  });

  test('el sonido guardado se sirve a trozos, como lo pide Safari', async ({ page, context }) => {
    await blockInternet(page);
    await page.goto('/');
    await saved(page, 'banda');
    await context.setOffline(true);
    const parts = await page.evaluate(async () => {
      const ask = async range => { const response = await fetch('/assets/band/piano.mp3', { headers: range ? { Range: range } : {} }); return { status: response.status, range: response.headers.get('Content-Range'), type: response.headers.get('Content-Type'), size: (await response.arrayBuffer()).byteLength }; };
      return { whole: await ask(), first: await ask('bytes=0-1'), tail: await ask('bytes=-100'), rest: await ask('bytes=1000-'), beyond: await ask('bytes=99999999-') };
    });
    const { size } = parts.whole;
    expect(parts.whole).toMatchObject({ status: 200, type: 'audio/mpeg' });
    expect(parts.first).toEqual({ status: 206, range: `bytes 0-1/${size}`, type: 'audio/mpeg', size: 2 });
    expect(parts.tail).toMatchObject({ status: 206, range: `bytes ${size - 100}-${size - 1}/${size}`, size: 100 });
    expect(parts.rest).toMatchObject({ status: 206, size: size - 1000 });
    expect(parts.beyond).toMatchObject({ status: 416, size: 0 });
  });

  test('si una pantalla falla al arrancar, las demás funcionan', async ({ page }) => {
    await blockInternet(page);
    await page.route('**/src/ui/SettingsView.js', route => route.fulfill({ contentType: 'text/javascript', body: 'export class SettingsView { constructor() { throw new Error("rota a propósito"); } }' }));
    await page.goto('/');
    await expect(page.locator('.song-row').first()).toBeVisible();
    await page.locator('.nav-tab-btn[data-tab="settings"]').click();
    await expect(page.locator('#settings-view-container')).toContainText('Esta pantalla no se ha podido abrir');
    await page.locator('.nav-tab-btn[data-tab="tools"]').click();
    await expect(page.getByRole('heading', { name: 'Herramientas' })).toBeVisible();
  });
});
