import { choose, openLyricsOnly, openSinging } from './helpers/journeys.js';
import { test, expect } from '@playwright/test';

test.setTimeout(120000);
test.use({ serviceWorkers: 'block' });

test('the list says what each song brings and the filters keep only songs that have it', async ({ page }) => {
  await page.goto('/');
  await page.locator('.song-row').first().waitFor();
  const status = page.locator('#songsStatus');
  await page.locator('[data-chip="offline"]').click();
  await expect(status).toHaveText(/canciones$/);
  // Completas sin conexión: ninguna pide descargar la letra.
  await expect(page.locator('.song-row').first()).toBeVisible();
  await expect(page.locator('.found-list .song-row-cloud')).toHaveCount(0);
  const offline = await status.textContent();
  await page.locator('#btnSongFilters').click();
  await page.locator('#filterMeasured').click();
  await expect(status).not.toHaveText(offline);
  await page.locator('#songFilters [data-done]').click();
  // Lo que cuenta el filtro es lo que trae la biblioteca.
  const counts = await page.evaluate(async () => {
    const { library } = await import('/src/data/Library.js');
    let both = 0;
    for (let i = 0; i < library.size; i++) { const song = library.at(i); if (song.isMeasured && song.hasLyrics && song.chords) both += 1; }
    return both;
  });
  expect(Number((await status.textContent()).replace(/\D/g, ''))).toBe(counts);
});

test('opening plain lyrics does not manufacture chords, score or BPM', async ({ page }) => {
  await page.goto('/');
  await page.locator('.song-row').first().waitFor();
  const song = await openLyricsOnly(page);
  await expect(page.locator('#lyricsBodyContent .chord-badge')).toHaveCount(0);
  const active = await page.evaluate(async () => {
    const { lyricsChords, tempo, data } = (await import('/src/core/State.js')).state.get('activeSong');
    return { lyricsChords, tempo, data };
  });
  expect(active.lyricsChords).toBe(song.sheet);
  expect(active.tempo).toBeNull();
  expect(active.data).toBeFalsy();
  // Sin acordes la banda no se inventa nada: la opción sale tachada y dice por qué.
  await openSinging(page);
  await expect(page.locator('input[name="singBase"][value="karaoke"]')).toBeChecked();
  await expect(page.locator('label:has(> input[name="singBase"][value="band"])')).toHaveClass(/is-off/);
  await choose(page, 'singBase', 'band');
  await expect(page.locator('#singSetup')).toContainText('La banda necesita acordes');
  await expect(page.locator('#btnSingPlayPause')).toBeHidden();
});

test('a song that only brings its lyrics says so and leads to one with chords, or to writing them', async ({ page }) => {
  await page.goto('/');
  await page.locator('.song-row').first().waitFor();
  const open = async () => {
    await page.locator('#exploreSearchInput').fill("Knockin' on Heaven's Door Guns N' Roses");
    await page.locator('.song-row').filter({ hasText: "Guns N' Roses" }).first().locator('.song-row-open').click();
    await expect(page.locator('.lyrics-notice')).toContainText('solo tengo la letra');
  };
  await open();
  await page.locator('[data-same-title]').click();
  await expect(page.locator('.lyrics-song-artist')).toHaveText('Bob Dylan');
  await expect(page.locator('#lyricsBodyContent .chord-badge').first()).toBeVisible();
  await expect(page.locator('.lyrics-notice')).toHaveCount(0);
  await page.goto('/');
  await page.locator('.song-row').first().waitFor();
  await open();
  await page.locator('[data-add-chords]').click();
  await expect(page.locator('#importArtist')).toHaveValue("Guns N' Roses");
  await expect(page.locator('#importLyrics')).toHaveValue(/\S/);
  await expect(page.locator('#importFormatStatus')).toContainText('entre corchetes');
});
