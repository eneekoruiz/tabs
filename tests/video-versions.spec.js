import { test, expect } from '@playwright/test';

test.setTimeout(90000);
test.use({ viewport: { width: 390, height: 844 } });
const ready = page => page.locator('.song-row').first().waitFor();
const videoSongs = page => page.evaluate(async () => (await (await import('/src/data/Database.js')).db.getAllSongs()).filter(song => song.contentSource === 'video_version').length);
const setlists = page => page.evaluate(async () => (await (await import('/src/data/SetlistManager.js')).setlistManager.loadAllSetlists()).map(({ name, songIds }) => [name, songIds.length]));

test('al entrar en una canción se elige la versión, y se vuelve a la otra', async ({ page }) => {
  await page.goto('/'); await ready(page);
  expect(await setlists(page)).toEqual([]);
  await page.getByRole('searchbox').first().fill('piano man billy joel');
  const row = page.locator('.song-row', { hasText: 'Billy Joel' }).first();
  await expect(row).toContainText('2 versiones'); await row.locator('.song-row-open').click();
  const versions = page.locator('.song-versions button');
  await expect(versions).toHaveCount(2); await expect(versions.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lyrics-chords-container [data-chord]').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/version-1.png' });
  await versions.nth(1).click();
  await expect(versions.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lyrics-notice').getByRole('link')).toHaveAttribute('href', 'https://www.instagram.com/reel/Dc6PjutjRxZ/');
  await page.screenshot({ path: 'test-results/version-2.png' });
  await versions.nth(0).click();
  await expect(page.locator('.lyrics-chords-container [data-chord]').first()).toBeVisible();
  expect(await videoSongs(page)).toBe(1); expect(await setlists(page)).toEqual([]);
});

test('una canción que solo tiene vídeos se busca, se abre y se marca como favorita', async ({ page }) => {
  await page.goto('/'); await ready(page);
  await page.getByRole('searchbox').first().fill('river flows in you');
  const row = page.locator('.song-row', { hasText: 'Yiruma' }).first();
  await row.locator('.song-row-side').click();
  await expect(row.locator('.song-row-side')).toHaveAttribute('aria-pressed', 'true');
  await row.locator('.song-row-open').click();
  await expect(page.locator('.song-versions button')).toHaveCount(2);
  await expect(page.locator('.lyrics-notice').getByRole('link')).toBeVisible();
});

test('a una versión se le ponen sus notas y entra en «Aprender piano», sin tocar la de la biblioteca', async ({ page }) => {
  await page.goto('/'); await ready(page);
  await page.evaluate(async () => (await import('/src/ui/OpenSong.js')).openSong({ title: 'Piano Man', artist: 'Billy Joel', version: 'Dc6PjutjRxZ' }));
  await page.locator('[data-edit-version]').click();
  await page.locator('summary', { hasText: 'nota a nota' }).click();
  await page.locator('#importPianoRight').fill('E4 E4 F4 G4 | G4 F4 E4 D4');
  await page.locator('#songImporterForm button[type="submit"]').click();
  await expect(page.locator('[data-edit-version]')).toHaveCount(0);
  await page.locator('#btnMoreOptions').click(); await expect(page.locator('#btnLearnPiano')).toBeVisible();
  const kept = await page.evaluate(async () => (await (await import('/src/data/Database.js')).db.getAllSongs()).map(song => [song.contentSource, Boolean(song.pianoPiece?.right), song.sourceUrl]));
  expect(kept).toEqual([['video_version', true, 'https://www.instagram.com/reel/Dc6PjutjRxZ/']]);
});

test('la agrupación privada solo aparece si se pide, por la dirección o por el buscador', async ({ page }) => {
  await page.goto('/?mis-videos');
  await expect(page.locator('.toast', { hasText: '172 vídeos' })).toBeVisible({ timeout: 30000 });
  expect(page.url()).not.toContain('mis-videos');
  const LISTS = [['Vídeos · Piano', 141], ['Vídeos · Guitarra', 31]];
  expect(await setlists(page)).toEqual(LISTS);
  await page.goto('/'); await ready(page);
  await page.getByRole('searchbox').first().fill(':mis-videos'); await page.keyboard.press('Enter');
  await expect(page.locator('.toast', { hasText: 'Ya tenías los 172' })).toBeVisible();
  expect(await setlists(page)).toEqual(LISTS); expect(await videoSongs(page)).toBe(172);
});
