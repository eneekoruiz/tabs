import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({ serviceWorkers: 'block' });
test.setTimeout(90000);

async function openPlayAlong(page, title) {
  await page.goto('/');
  await page.locator('.song-card').first().waitFor();
  await page.locator('#exploreSearchInput').fill(title);
  await page.locator('.song-card').first().click();
  await page.locator('#btnOpenPlayAlong').click();
  await expect(page.locator('#playAlongView')).toBeVisible();
}

for (const width of [375, 1440]) {
  test(`play along is readable and accessible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 812 : 900 });
    await openPlayAlong(page, '7 rings');
    await expect(page.locator('.pa-chord-card')).toHaveCount(5); // C#m A F#m G# G#7 (TheoryTab)
    await expect(page.locator('.pa-section-chip').first()).toHaveText('Intro');
    const overflow = await page.evaluate(() => document.querySelector('.pa-shell').scrollWidth - document.querySelector('.pa-shell').clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    for (const id of ['#paPlay', '#paRestart', '#paLoop', '#paPatternBtn']) {
      const box = await page.locator(id).boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const audit = await new AxeBuilder({ page }).include('#playAlongView').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(audit.violations).toEqual([]);
    await page.locator('#paSettingsBtn').click();
    const settings = await new AxeBuilder({ page }).include('#paSettings').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(settings.violations).toEqual([]);
  });
}

test('play along really plays: audio, playhead, chords and lyrics advance together', async ({ page }) => {
  await openPlayAlong(page, '7 rings');
  await page.locator('#paSettingsBtn').click();
  await page.locator('#paCountInToggle').click();
  await page.locator('#paSettingsClose').click();
  await page.evaluate(() => {
    const view = document.querySelector('#playAlongView').playAlong;
    const ctx = view.engine._context();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    view.engine.master.connect(analyser);
    window.__paLevel = () => { const d = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((a, v) => a + v * v, 0) / d.length); };
  });
  await page.locator('#paPlay').click();
  await expect(page.locator('#paPlay')).toHaveAttribute('aria-pressed', 'true');
  let peak = 0;
  for (let i = 0; i < 15; i += 1) { await page.waitForTimeout(100); peak = Math.max(peak, await page.evaluate(() => window.__paLevel())); }
  expect(peak).toBeGreaterThan(0.01);
  // 140 BPM, 4/4: un compás dura ~1,71 s.
  await expect.poll(async () => Number(await page.locator('.pa-bar.is-now').getAttribute('data-bar')), { timeout: 6000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.pa-cell.is-now')).toHaveCount(1);
  const nowChord = await page.locator('#paNowChord').textContent();
  const barChord = await page.locator('.pa-bar.is-now .pa-slot-name').first().textContent();
  expect(['C#m', 'A', 'F#m', 'G#', 'G#7']).toContain(nowChord);
  expect(barChord).toBe(nowChord);
  await expect(page.locator('.pa-chord-card.is-now')).toHaveAttribute('data-chord', nowChord);

  // Pausa y retoma en el mismo sitio.
  await page.locator('#paPlay').click();
  const pausedAt = await page.evaluate(() => document.querySelector('#playAlongView').playAlong.engine.position());
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.querySelector('#playAlongView').playAlong.engine.position())).toBe(pausedAt);
});

test('pattern, loop, speed and sections drive the engine', async ({ page }) => {
  await openPlayAlong(page, '7 rings');
  const view = () => page.evaluate(() => {
    const v = document.querySelector('#playAlongView').playAlong;
    return { pattern: v.engine.pattern, speed: v.engine.speed, loop: v.engine.loop, pos: v.engine.position(), sections: v.model.sections.map(s => [s.startBar, s.endBar]) };
  });
  const strokes = () => page.locator('.pa-bar').first().locator('.pa-cell').evaluateAll(cells => cells.map(c => c.querySelector('path')?.getAttribute('d')?.startsWith('M8 3') ? 'D' : c.querySelector('path') ? 'U' : '.').join(''));
  const arrowsBefore = await strokes();
  await page.locator('#paPatternBtn').click();
  await expect(page.locator('#paPatternName')).not.toHaveText('Pop');
  expect((await view()).pattern).not.toBe('D.DU.UDU');
  const arrowsAfter = await strokes();
  expect(arrowsBefore).toBe('D.DU.UDU');
  expect(arrowsAfter).not.toBe(arrowsBefore);

  await page.locator('#paSpeed').selectOption('0.75');
  expect((await view()).speed).toBe(0.75);

  await page.locator('.pa-section-chip').nth(1).click();
  const state = await view();
  expect(Math.floor(state.pos / 8)).toBe(state.sections[1][0]);
  await expect(page.locator('.pa-section-chip').nth(1)).toHaveClass(/is-now/);

  await page.locator('#paLoop').click();
  await expect(page.locator('#paLoop')).toHaveAttribute('aria-pressed', 'true');
  expect((await view()).loop).toEqual({ startBar: state.sections[1][0], endBar: state.sections[1][1] });
  await expect(page.locator('.pa-section-chip').nth(1)).toHaveClass(/is-looped/);

  // Tocar un compás salta a él.
  await page.locator('.pa-bar[data-bar="5"]').click();
  expect(Math.floor((await view()).pos / 8)).toBe(5);

  // Cerrar devuelve el foco al botón que lo abrió.
  await page.keyboard.press('Escape');
  await expect(page.locator('#playAlongView')).toHaveCount(0);
  await expect(page.locator('#btnOpenPlayAlong')).toBeFocused();
});

test('songs without chords do not offer Play Along', async ({ page }) => {
  await page.goto('/');
  await page.locator('.song-card').first().waitFor();
  const song = await page.evaluate(async () => {
    const { searchEngine } = await import('/src/data/SearchEngine.js');
    const s = searchEngine.catalogIndex.find(s => !s.quality.hasChords && s.versionId === 'repository-sheet');
    return { title: s.title, artist: s.artist };
  });
  await page.locator('#exploreSearchInput').fill(`${song.title} ${song.artist}`);
  await page.getByRole('button', { name: `Abrir ${song.title} de ${song.artist}`, exact: true }).first().click();
  await expect(page.locator('.lyrics-song-title')).toBeVisible();
  await expect(page.locator('#btnOpenPlayAlong')).toHaveCount(0);
});
