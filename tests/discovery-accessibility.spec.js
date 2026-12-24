import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

test('opening the app never overwrites the last real music session', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.song-row').first().waitFor();
  await expect(page.locator('[data-resume]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('tabs_chords_music_session_v1'))).toBeNull();
  await page.evaluate(async () => {
    const { SessionRecovery } = await import('/src/data/SessionRecovery.js');
    new SessionRecovery().flush({ song: { id: 'saved-real-song', title: 'Mi ensayo guardado', artist: 'Mi repertorio',
      lyricsChords: '[C]Una sesión real', versionId: 'acoustic' }, transposeSemitones: 3, capoFret: 2 });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-resume]')).toContainText('Mi ensayo guardado');
  await page.locator('.song-row').first().waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tabs_chords_music_session_v1')));
  expect(saved.song.title).toBe('Mi ensayo guardado');
  expect(saved.song.versionId).toBe('acoustic');
  expect(saved.transposeSemitones).toBe(3);
  expect(saved.capoFret).toBe(2);
});

test('what is being chosen in «Para cantar» survives the library finishing its load', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/assets/data/library/index.json', async route => { await held; await route.continue(); });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('[data-place*="karaoke"]').click();
  await page.locator('label:has(> input[name="karaokeKind"][value="video"])').click();
  await page.locator('#karaokeSearch').fill('Andante');
  release();
  await expect(page.locator('#exploreSearchInput')).toHaveAttribute('placeholder', /Busca entre/);
  await expect(page.locator('#karaokeSearch')).toHaveValue('Andante');
  await expect(page.locator('input[name="karaokeKind"][value="video"]')).toBeChecked();
});

test('writing the title and the artist puts that song first, even if another is better known', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.song-row').first().waitFor();
  for (const query of ['Killer Queen Queen', 'queen killer queen']) {
    await page.locator('#exploreSearchInput').fill(query);
    await expect(page.locator('.song-row').first()).toContainText('Killer Queen Queen');
  }
});

for (const width of [375, 768, 1440]) {
  test(`discovery keyboard, contrast and layout at ${width}px`, async ({ page }, testInfo) => {
    testInfo.setTimeout(180000);
    await page.setViewportSize({ width, height: 960 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('.song-row').first().waitFor();

    // Buscar y recorrer los resultados sin ratón.
    const search = page.getByRole('searchbox', { name: 'Buscar una canción o un artista' });
    await search.fill('Queen');
    await search.press('Enter');
    await expect(page.locator('#songsStatus')).toHaveText(/canciones$/);
    const rows = page.locator('#explore-view-container [data-screen="home"] .song-row-open');
    await expect(rows.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toBeFocused();
    await page.locator('#btnClearSearch').click();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(page.locator('.recent-searches [data-query="Queen"]')).toBeVisible();
    await search.fill('nada de esto');
    await search.press('Escape');
    await expect(search).toHaveValue('');
    const add = await page.getByRole('button', { name: 'Añadir una canción', exact: true }).first().boundingBox();
    expect(add.width).toBeGreaterThanOrEqual(44);
    expect(add.height).toBeGreaterThanOrEqual(44);

    // Artistas: al volver de uno se sigue en su letra y en su fila.
    await page.locator('[data-place*="artists"]').click();
    await expect(page.getByRole('heading', { name: 'Artistas', level: 1 })).toBeFocused();
    await page.locator('[data-letter="Q"]').click();
    const artist = page.locator('.artist-row[data-artist="Queen"]');
    await artist.focus();
    await artist.press('Enter');
    await expect(page.getByRole('heading', { name: 'Queen', level: 1 })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('artist.png') });
    const back = page.locator('#explore-view-container').getByRole('button', { name: 'Volver', exact: true });
    await back.focus();
    await back.press('Space');
    await expect(page.locator('[data-letter="Q"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(artist).toBeFocused();
    await back.click();
    await expect(search).toBeVisible();

    for (const view of ['explore', 'library', 'settings']) {
      const nav = page.locator(`.nav-tab-btn[data-tab="${view}"]`);
      await nav.focus();
      await nav.press('Enter');
      await expect(nav).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('.nav-tab-btn[aria-current]')).toHaveCount(1);
      for (const theme of ['ivory', 'charcoal', 'amber']) {
        await page.evaluate(theme => { document.body.className = `theme-${theme}`; }, theme);
        const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(audit.violations, `${view} / ${theme}`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    }
    for (const group of ['Instrumento', 'Notas alteradas', 'La del afinador', 'Tema']) await expect(page.getByRole('group', { name: group, exact: true })).toBeVisible();
    await expect(page.getByRole('switch', { name: /Toco en zurdo/ })).toBeVisible();
    expect(errors).toEqual([]);
  });
}
