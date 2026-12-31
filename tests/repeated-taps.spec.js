// Botones machacados: veinte toques seguidos hacen el trabajo una sola vez.
import { test, expect } from '@playwright/test';

test.setTimeout(90000);
test.use({ viewport: { width: 390, height: 844 } });
const mash = (page, selector, times = 20) => page.evaluate(([wanted, count]) => { for (let i = 0; i < count; i += 1) document.querySelector(wanted)?.click(); }, [selector, times]);
const saved = page => page.evaluate(async () => (await (await import('/src/data/Database.js')).db.getAllSongs()).map(({ title, contentSource, isFavorite }) => ({ title, contentSource, isFavorite })));
const settled = page => page.waitForTimeout(900);
async function start(page) { await page.goto('/'); await page.locator('.song-row').first().waitFor(); }
const openPianoMan = page => page.evaluate(async () => (await import('/src/ui/OpenSong.js')).openSong({ title: 'Piano Man', artist: 'Billy Joel' }));

test('abrir una canción de la biblioteca veinte veces guarda una sola copia', async ({ page }) => {
  await start(page); await mash(page, '.song-row .song-row-open');
  await page.evaluate(async () => { const { openSong } = await import('/src/ui/OpenSong.js'); await Promise.all(Array.from({ length: 20 }, () => openSong({ title: 'Piano Man', artist: 'Billy Joel' }))); });
  await settled(page);
  const titles = (await saved(page)).map(({ title }) => title);
  expect(titles.filter(title => title === 'Piano Man')).toHaveLength(1); expect(new Set(titles).size).toBe(titles.length);
});

test('elegir una versión veinte veces guarda una sola copia y se queda en ella', async ({ page }) => {
  await start(page); await openPianoMan(page);
  await page.locator('.song-versions button').nth(1).waitFor(); await mash(page, '[data-version="1"]'); await settled(page);
  expect((await saved(page)).filter(({ contentSource }) => contentSource === 'video_version')).toHaveLength(1);
  await expect(page.locator('[data-version="1"]')).toHaveAttribute('aria-pressed', 'true');
});

test('la estrella no duplica la canción', async ({ page }) => {
  await start(page); await mash(page, '.song-row .song-row-side'); await settled(page);
  expect(await saved(page)).toHaveLength(1);
  await expect(page.locator('.song-row .song-row-side').first()).toHaveAttribute('aria-pressed', 'true');
});

test('guardar una canción propia veinte veces la guarda una', async ({ page }) => {
  await start(page); await mash(page, '#btnAddSong');
  await expect(page.locator('#songImporterForm')).toHaveCount(1);
  const form = page.locator('#songImporterForm');
  await form.getByLabel('Título').fill('Machacada'); await form.locator('#importLyrics').fill('[C]Hola');
  await mash(page, '#songImporterForm button[type="submit"]'); await settled(page);
  expect(await saved(page)).toHaveLength(1);
});

test('crear un repertorio veinte veces crea uno', async ({ page }) => {
  await start(page); await page.evaluate(async () => (await import('/src/core/EventBus.js')).events.emit('ui:switchTab', 'library'));
  await page.getByRole('button', { name: 'Nuevo repertorio' }).last().click();
  const dialog = page.getByRole('dialog').last(); await dialog.locator('input').first().fill('Concierto');
  await dialog.locator('button[type="submit"], .tc-button.is-primary').first().evaluate(button => { for (let i = 0; i < 20; i += 1) button.click(); });
  await settled(page);
  expect(await page.evaluate(async () => (await (await import('/src/data/SetlistManager.js')).setlistManager.loadAllSetlists()).length)).toBe(1);
});

test('todos los botones de cada pantalla aguantan veinte toques sin errores', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('download', download => void download.cancel()); page.on('filechooser', () => {});
  await start(page); await openPianoMan(page); await settled(page);
  for (const tab of ['explore', 'library', 'tools', 'settings', 'player']) {
    const show = () => page.evaluate(async name => { document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()); (await import('/src/core/EventBus.js')).events.emit('ui:switchTab', name); }, tab);
    await show(); await page.waitForTimeout(200);
    const count = await page.locator('button:visible').count();
    for (let i = 0; i < Math.min(count, 30); i += 1) {
      await page.evaluate(at => { const button = [...document.querySelectorAll('button')].filter(item => item.offsetParent)[at]; for (let n = 0; n < 20 && button; n += 1) button.click(); }, i);
      await page.waitForTimeout(60); await page.keyboard.press('Escape'); await show();
    }
  }
  expect(errors).toEqual([]);
  await start(page);
});
