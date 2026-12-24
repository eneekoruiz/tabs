// Herramientas de cifrado de punta a punta: tonalidad y grados, exportar a
// ChordPro, importar lo copiado de Ultimate Guitar o un .cho, y el
// entrenador de tempo del Play Along.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { choose } from './helpers/journeys.js';

test.use({ serviceWorkers: 'block' });
test.setTimeout(90000);

async function openSong(page, title, artist = 'Tradicional') {
  await page.goto('/');
  await page.locator('.song-row').first().waitFor();
  await page.locator('#exploreSearchInput').fill(`${title} ${artist}`);
  const row = page.locator('.song-row').filter({ has: page.getByText(title, { exact: true }) }).filter({ hasText: artist });
  await row.locator('.song-row-open').first().click();
  await expect(page.locator('.lyrics-song-title')).toContainText(title);
}

async function openOptions(page) {
  await page.locator('#btnMoreOptions').click();
  await expect(page.locator('#lyricsToolsBottomSheetOverlay')).toBeVisible();
}

test('la canción muestra su tonalidad y los acordes como grados, también transpuesta', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openSong(page, 'Silent Night');
  await expect(page.locator('.lyrics-song-key')).toHaveText('Tono: Bb');
  const badges = () => page.locator('#lyricsBodyContent .chord-badge').evaluateAll(nodes => nodes.slice(0, 4).map(n => n.textContent.trim()));
  expect(await badges()).toEqual(['Bb', 'F7', 'Bb', 'Bb']);

  await openOptions(page);
  await choose(page, 'songNotation', 'degrees');
  await expect(page.locator('#lyricsToolsBottomSheetOverlay')).toBeVisible();
  expect(await badges()).toEqual(['I', 'V7', 'I', 'I']); // intro Bb F7 Bb, luego «Silent night»
  await expect(page.locator('#lyricsBodyContent .chord-badge').nth(1)).toHaveAttribute('aria-label', 'Ver acorde F7 (V7)');

  // Transponer cambia el tono que suena, no los grados.
  await page.locator('#btnSongTransposeUp').click();
  await page.locator('#btnSongTransposeUp').click();
  await expect(page.locator('.lyrics-song-key')).toHaveText('Tono: C');
  expect(await badges()).toEqual(['I', 'V7', 'I', 'I']);
  await expect(page.locator('#lyricsBodyContent .chord-badge').first()).toHaveAttribute('data-chord', 'C');

  // Al pulsar un grado se ve el acorde real.
  await page.locator('#btnCloseToolsSheet').click();
  await page.locator('#lyricsBodyContent .chord-badge').nth(1).click();
  await expect(page.locator('#chordPopoverCard .chord-card-name')).toHaveText('G7');
  expect(errors).toEqual([]);
});

test('exporta la canción a ChordPro con la transposición que se ve', async ({ page }) => {
  await openSong(page, 'Amazing Grace');
  await openOptions(page);
  await page.locator('#btnSongTransposeUp').click();
  await page.locator('.song-advanced-options > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btnExportChordPro').click()]);
  expect(download.suggestedFilename()).toBe('Amazing Grace.cho');
  const text = await (await download.createReadStream()).toArray().then(chunks => Buffer.concat(chunks).toString('utf8'));
  expect(text).toMatch(/^\{title: Amazing Grace\}\n\{artist: Tradicional\}\n\{key: G#\}|^\{title: Amazing Grace\}\n\{artist: Tradicional\}\n\{key: Ab\}/);
  expect(text).toContain('{tempo: 62}');
  expect(text).toContain('{copyright: Letra: John Newton (1779).');
  expect(text).toContain('{start_of_verse: Estrofa 1}');
  expect(text).toMatch(/\[(G#|Ab)\]Amazing grace, how sweet the sound/);
  expect(text).toContain('{end_of_verse}');
});

test('importa una hoja de acordes encima de la letra y un archivo .cho', async ({ page }) => {
  await page.goto('/');
  await page.locator('.song-row').first().waitFor();
  await page.locator('#exploreSearchInput').fill('Mi canción inventada sin resultados');
  await page.locator('[data-add]').click();
  const form = page.locator('#songImporterForm');
  await expect(form).toBeVisible();
  const audit = await new AxeBuilder({ page }).include('#songImporterForm').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(audit.violations).toEqual([]);

  // Un .cho rellena título, artista y tempo y se convierte al formato de la app.
  await page.locator('#importTitle').fill('');
  await page.locator('#importFile').setInputFiles({
    name: 'prueba.cho', mimeType: 'text/plain',
    buffer: Buffer.from('{title: Canción de prueba}\n{artist: Grupo Local}\n{tempo: 96}\n{time: 3/4}\n\n{soc}\n[G]Hola [D]mundo\n{eoc}\n'),
  });
  await expect(page.locator('#importTitle')).toHaveValue('Canción de prueba');
  await expect(page.locator('#importArtist')).toHaveValue('Grupo Local');
  await expect(page.locator('#importTempo')).toHaveValue('96');
  await expect(page.locator('#importLyrics')).toHaveValue('[Chorus]\n[G]Hola [D]mundo');
  await expect(page.locator('#importFormatStatus')).toContainText('ChordPro');

  // Pegar lo copiado de Ultimate Guitar: los acordes caen sobre su sílaba.
  const pasted = 'Verse 1:\nG             D\nAmazing grace how sweet the sound\nEm        C\nThat saved a wretch like me';
  await page.locator('#importLyrics').fill('');
  await page.locator('#importLyrics').focus();
  await page.evaluate(text => {
    const field = document.querySelector('#importLyrics');
    field.value = text;
    field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true }));
  }, pasted);
  await expect(page.locator('#importLyrics')).toHaveValue('[Verse 1]\n[G]Amazing grace [D]how sweet the sound\n[Em]That saved [C]a wretch like me');
  await expect(page.locator('#importFormatStatus')).toContainText('cada uno en su sílaba');

  await page.locator('#btnSubmitImport').click();
  await expect(page.locator('.lyrics-song-title')).toContainText('Canción de prueba');
  const pairs = await page.locator('#lyricsBodyContent .lyrics-chord-word-pair').evaluateAll(nodes => nodes.map(n => [n.querySelector('.chord-badge')?.textContent.trim(), n.querySelector('.lyrics-word')?.textContent.trim()]));
  expect(pairs[0]).toEqual(['G', 'Amazing']);
  expect(pairs.find(([chord]) => chord === 'C')?.[1]).toBe('a');
});

test('el entrenador de tempo sube la velocidad en cada vuelta del bucle', async ({ page }) => {
  await openSong(page, 'Down in the Valley');
  await page.locator('#btnOpenPlayAlong').click();
  await expect(page.locator('#playAlongView')).toBeVisible();
  await page.locator('#paSpeed').selectOption('0.5');
  await page.locator('#paSettingsBtn').click();
  await page.locator('#paTrainerToggle').click();
  await expect(page.locator('#paTrainerToggle')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#paSettingsClose').click();
  await page.locator('#paLoop').click();
  const state = () => page.evaluate(() => {
    const e = document.querySelector('#playAlongView').playAlong.engine;
    return { trainer: e.trainer, speed: e.speed, loop: e.loop };
  });
  expect((await state()).trainer).toEqual({ step: 0.05, target: 1 });
  // Recorre varias vueltas del bucle sin esperar en tiempo real.
  await page.evaluate(() => {
    const e = document.querySelector('#playAlongView').playAlong.engine;
    const cpb = e.model.meter.cellsPerBar;
    const passes = 3;
    for (let pass = 0; pass < passes; pass++) {
      e._nextCell = e.loop.endBar * cpb;
      e.isPlaying = true;
      e.ctx = e._context();
      e._nextTime = e.ctx.currentTime + 10; // nada que programar: solo la vuelta
      const before = e._nextCell;
      // La vuelta ocurre al programar la siguiente celda.
      e._nextTime = e.ctx.currentTime + 0.02;
      e._schedule();
      e.isPlaying = false;
      clearInterval(e._timer);
      void before;
    }
  });
  const after = await state();
  expect(after.speed).toBeGreaterThan(0.5);
  await expect(page.locator('#paSpeed')).toHaveValue(String(after.speed));
  await expect(page.locator('#paStatus')).toContainText('%');
});
