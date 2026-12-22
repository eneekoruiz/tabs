import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { choose, openSinging, openSingMusic, openSingSettings, openSongOptions, pauseSinging, playSinging, seekKaraoke, useBand } from './helpers/journeys.js';

test.use({ serviceWorkers: 'block' });
test.setTimeout(120000);

async function loadPractice(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.discovery-song-card').first().waitFor();
  await page.evaluate(async () => {
    const { events } = await import('/src/core/EventBus.js');
    events.emit('ui:loadLyricsSong', { id: 'studio-fixture', title: 'Ensayo de sincronización', artist: 'Estudio', tempo: 120,
      lyricsChords: '[Verse]\n[C]Uno dos tres cuatro\n[G]Cinco seis siete ocho\n[C]Fin del ensayo' });
    events.emit('ui:switchTab', 'player');
  });
  await expect(page.locator('.lyrics-chords-container')).toBeVisible();
}

function silentWav(seconds = 12) {
  const dataSize = 8000 * seconds * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF'); buffer.writeUInt32LE(36 + dataSize, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24); buffer.writeUInt32LE(16000, 28);
  buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

test('karaoke: real audio clock, LRC import, tempo, seek, pause and persisted recovery', async ({ page }) => {
  await loadPractice(page);
  await openSinging(page);
  await page.locator('#karaokeBackingFile').setInputFiles({ name: 'ensayo.wav', mimeType: 'audio/wav', buffer: silentWav() });
  await expect(page.locator('#singBaseStatus')).toContainText('ensayo.wav');
  await expect(page.locator('input[name="singBase"][value="karaoke"]')).toBeChecked();
  await openSingMusic(page);
  await expect(page.locator('#karaokeTimingNote')).toContainText('avanza por cálculo');
  await expect(page.locator('#karaokeTimingNote')).toContainText('no se puntúa');
  await page.locator('#btnCloseSingMusic').click();
  await page.locator('#karaokeLyricsFile').setInputFiles({ name: 'ensayo.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:01.25]Primera frase\n[00:04.00]Segunda frase\n[00:09.50]Final') });
  await expect(page.locator('.sing-line').first()).toHaveText('Primera frase');
  await openSingMusic(page);
  await expect(page.locator('#karaokeTimingNote')).toContainText('lleva sus tiempos');
  for (let i = 0; i < 5; i += 1) await page.locator('#btnLyricsLater').click();
  await expect(page.locator('#karaokeOffset')).toHaveText('0,5 s');
  await page.locator('#btnCloseSingMusic').click();
  await openSingSettings(page);
  for (let i = 0; i < 10; i += 1) await page.locator('#btnSingSlower').click();
  await expect(page.locator('#lblSingSpeed')).toHaveText('50 %');
  await expect(page.locator('#btnSingSlower')).toBeDisabled();
  // Una grabación se queda en su tono: el botón lo dice en vez de no hacer nada.
  await expect(page.locator('#btnSingKeyUp')).toBeDisabled();
  await page.locator('#btnCloseSingSettings').click();
  await seekKaraoke(page, 5);
  await expect(page.locator('.sing-line.is-now')).toHaveText('Segunda frase');
  await playSinging(page);
  await expect.poll(() => page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.backing.currentTimeMs)).toBeGreaterThan(5100);
  const timing = await page.evaluate(() => {
    const v = window.__ACTIVE_LYRICS_VIEW__;
    return { difference: Math.abs(v.pitchLane.currentTime - v.backing.lyricTimeMs), rate: v.backing.media.audio.playbackRate,
      notes: v.pitchLane.targetBlocks.length, playing: v.backing.playing };
  });
  expect(timing.difference).toBeLessThan(120);
  expect(timing.rate).toBe(0.5); expect(timing.notes).toBe(0); expect(timing.playing).toBe(true);
  await pauseSinging(page);
  const paused = await page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.backing.currentTimeMs);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.backing.currentTimeMs)).toBeCloseTo(paused, 0);
  // Cambiar otra cosa de la canción no mueve la música ni borra los tiempos aportados.
  await openSongOptions(page);
  await page.locator('#btnFontIncr').click();
  expect(Math.abs(await page.evaluate(() => window.__PITCH_LANE_INSTANCE__.currentTime) - (paused - 500))).toBeLessThan(34);
  await loadPractice(page);
  await openSinging(page);
  await expect(page.locator('#singBaseStatus')).toContainText('ensayo.wav');
  await expect(page.locator('.sing-line').first()).toHaveText('Primera frase');
  await openSingSettings(page);
  await expect(page.locator('#lblSingSpeed')).toHaveText('50 %');
  await page.locator('#btnCloseSingSettings').click();
  await openSingMusic(page);
  await expect(page.locator('#karaokeOffset')).toHaveText('0,5 s');
  await page.locator('#btnCloseSingMusic').click();
  await seekKaraoke(page, 5);
  // Sin haber cantado no hay nada que resumir.
  await expect(page.locator('#btnFinishVocalSession')).toBeHidden();
  await page.locator('#btnSingRestart').click();
  await expect(page.locator('#karaokeTime')).toHaveText('0:00');
});

test('the summary counts what was sung and singing again starts from the top', async ({ page }) => {
  await page.addInitScript(() => { window.__IS_TESTING__ = true; });
  await loadPractice(page);
  await openSinging(page);
  await page.locator('#btnKaraokeMic').click();
  await expect(page.locator('#btnKaraokeMic')).toHaveText('Te oigo');
  await playSinging(page);
  await expect.poll(() => page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.sing.heardEnough), { timeout: 20_000 }).toBe(true);
  await pauseSinging(page);
  await page.locator('#btnFinishVocalSession').click();
  await expect(page.locator('#vocalScorecardModal')).toBeVisible();
  await page.evaluate(() => {
    const backing = window.__ACTIVE_LYRICS_VIEW__.backing;
    const seek = backing.seek.bind(backing);
    window.retryPositions = [];
    backing.seek = position => { window.retryPositions.push(position); return seek(position); };
  });
  await page.locator('#btnScorecardRetry').click();
  expect(await page.evaluate(() => window.retryPositions)).toContain(0);
  await expect.poll(() => page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.backing.playing), { timeout: 20_000 }).toBe(true);
});

test('dialogs trap focus, close with Escape and return to their trigger', async ({ page }) => {
  await loadPractice(page);
  await openSongOptions(page);
  await page.locator('#btnSongTopMetronome').click();
  await expect(page.locator('#btnCloseSongMetronome')).toBeFocused();
  // Hacia atrás desde el primero se llega al último, y de ahí otra vez al primero.
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('[data-metro-countin="4"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#btnCloseSongMetronome')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#songMetronomeOverlay')).toBeHidden();
  // El menú ya se cerró al elegir: el foco vuelve al botón que lo abrió.
  await expect(page.locator('#btnMoreOptions')).toBeFocused();
  await page.locator('#btnToggleYouTube').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#youtubeCompanion')).toBeHidden();
  await expect(page.locator('#btnToggleYouTube')).toBeFocused();
});

test('the band follows the key, a recording keeps its own, and the practice session resumes after reload', async ({ page }) => {
  await loadPractice(page);
  await page.evaluate(async () => {
    const { events } = await import('/src/core/EventBus.js');
    events.emit('ui:loadLyricsSong', { id: 'studio-fixture', versionId: 'acoustic',
      title: 'Ensayo de sincronización', artist: 'Estudio', tempo: 120,
      lyricsChords: '[Verse]\n' + Array(30).fill('[C/E]Versión acústica guardada').join('\n'),
      vocalMelody: [{ startTime: 0, duration: 60000, midi: 60, text: 'Voz' }] });
  });
  await expect(page.locator('.lyrics-word').filter({ hasText: 'acústica' }).first()).toBeVisible();
  await openSinging(page);
  await useBand(page);
  await playSinging(page);
  // Cada nota que se apunta en el reloj de audio, con los semitonos que se mueve.
  await page.evaluate(() => {
    const { voices } = window.__ACTIVE_LYRICS_VIEW__.backing.band;
    const play = voices.play.bind(voices);
    window.playedShifts = [];
    voices.play = (event, when, beat, shift) => { if (event.p === undefined) window.playedShifts.push(shift); return play(event, when, beat, shift); };
  });
  await openSingSettings(page);
  await page.locator('#btnSingKeyUp').click();
  await page.locator('#btnSingKeyUp').press('Enter');
  await expect(page.locator('[data-hint="key"]')).toHaveText('+2 semitonos');
  await page.locator('#btnCloseSingSettings').click();
  await expect.poll(() => page.evaluate(() => window.playedShifts.at(-1))).toBe(2);
  const music = await page.evaluate(() => {
    const { backing, transposeSemitones } = window.__ACTIVE_LYRICS_VIEW__;
    return { sheet: transposeSemitones, engine: backing.transposeSemitones, band: backing.band.semitones, playing: backing.playing };
  });
  expect(music).toEqual({ sheet: 2, engine: 2, band: 2, playing: true });
  await expect(page.locator('#singKeyName')).toHaveText('D');
  // La melodía de referencia es de una grabación: con la banda, que va a su ritmo, no se enseña.
  await expect(page.locator('#singLane')).toBeHidden();
  await page.evaluate(() => { const v = window.__ACTIVE_LYRICS_VIEW__; v.setCapo(2); v.pauseSinging(); v.savePracticeSession(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-resume-snapshot="true"]').click();
  await expect(page.locator('#singStageWorkspace')).toBeVisible();
  expect(await page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.currentSong.lyricsChords)).toContain('Versión acústica guardada');
  await expect.poll(() => page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.backing.ready)).toBe(true);
  const recovered = await page.evaluate(() => {
    const v = window.__ACTIVE_LYRICS_VIEW__;
    return { transpose: v.transposeSemitones, capo: v.capoFret, base: v.backing.base, version: v.currentSong.versionId, playing: v.backing.playing };
  });
  expect(recovered).toEqual({ transpose: 2, capo: 2, base: 'band', version: 'acoustic', playing: false });
  // Una grabación y su melodía se quedan en el tono original.
  await page.locator('#karaokeBackingFile').setInputFiles({ name: 'original.wav', mimeType: 'audio/wav', buffer: silentWav() });
  await expect(page.locator('#singBaseStatus')).toContainText('original.wav');
  await expect(page.locator('#pitchLaneCanvas')).toBeVisible();
  expect(await page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.pitchLane.targetBlocks[0].midi)).toBe(60);
  await expect(page.locator('#btnSingKey')).toBeHidden();
  await openSingSettings(page);
  await expect(page.locator('[data-hint="key"]')).toHaveText('solo con la banda');
});

for (const width of [375, 768, 834, 1440]) {
  test(`studio layout ${width}px: no clipped controls and readable themes`, async ({ page }, testInfo) => {
    // Multiple contrast audits, screenshots and theme changes need their own budget.
    testInfo.setTimeout(120000);
    await page.setViewportSize({ width, height: 960 });
    await loadPractice(page);
    const bounds = await page.locator('.song-head').evaluate(element => [...element.querySelectorAll('button, select')]
      .filter(node => node.getClientRects().length).map(node => ({ id: node.id, left: node.getBoundingClientRect().left, right: node.getBoundingClientRect().right })));
    for (const control of bounds) {
      expect(control.left, control.id).toBeGreaterThanOrEqual(0);
      expect(control.right, control.id).toBeLessThanOrEqual(width);
    }
    await page.screenshot({ path: testInfo.outputPath('player.png') });
    await openSinging(page);
    await expect(page.locator('#btnSingPlayPause')).toBeEnabled();
    const transportBounds = await page.locator('.sing-transport').boundingBox();
    expect(transportBounds.x).toBeGreaterThanOrEqual(0);
    expect(transportBounds.x + transportBounds.width).toBeLessThanOrEqual(width);
    const audit = await new AxeBuilder({ page }).include('#singStageWorkspace').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(audit.violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('karaoke.png') });
    await page.locator('#btnMoreOptions').click();
    await expect(page.locator('#btnCloseToolsSheet')).toBeFocused();
    const menu = page.locator('#lyricsToolsBottomSheetOverlay');
    await expect(menu.getByRole('dialog', { name: 'Ensayo de sincronización' })).toHaveAttribute('aria-modal', 'true');
    // El foco da la vuelta dentro de la ventana, sin salir a la canción de detrás.
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('.song-advanced-options > summary')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#btnCloseToolsSheet')).toBeFocused();
    const card = await menu.getByRole('dialog').boundingBox();
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(width);
    await page.waitForTimeout(350);
    const optionsAudit = await new AxeBuilder({ page }).include('#lyricsToolsBottomSheetOverlay').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(optionsAudit.violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('options.png') });
    await page.keyboard.press('Escape');
    await expect(page.locator('#btnMoreOptions')).toBeFocused();
    if (width === 1440) {
      for (const theme of ['theme-charcoal', 'theme-amber']) {
        await page.evaluate(theme => { document.body.className = theme; }, theme);
        await page.waitForTimeout(250);
        const darkAudit = await new AxeBuilder({ page }).include('#singStageWorkspace').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(darkAudit.violations, theme).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath(`${theme}.png`) });
      }
    }
  });
}

test('tool catalogue has accessible buttons and keyboard-operated dialogs', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.song-card').first().waitFor();
  await page.locator('.nav-tab-btn[data-tab="tools"]').click();
  const audit = await new AxeBuilder({ page }).include('.tools-view-wrapper').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(audit.violations).toEqual([]);
  const open = page.locator('[data-tool="metronome"] button');
  await open.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#toolModalOverlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#toolModalOverlay')).toHaveCount(0);
  await expect(open).toBeFocused();
});

for (const [width, height] of [[375, 667], [390, 844], [412, 915], [844, 390]]) {
  test(`singing: everything needed fits the first view at ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await loadPractice(page);
    await openSinging(page);
    await expect(page.locator('#btnSingPlayPause')).toBeEnabled();
    const geometry = await page.evaluate(() => {
      const box = id => { const r = document.getElementById(id).getBoundingClientRect(); return { id, top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };
      return {
        controls: ['btnSingRestart', 'btnKaraokeMic', 'btnSingPlayPause', 'btnSingKey', 'btnSingSettings', 'karaokeSeek', 'btnSingMusic'].map(box),
        lyrics: box('singLyrics'), line: document.querySelector('.sing-line').getBoundingClientRect().top,
        wide: document.documentElement.scrollWidth, scroll: document.getElementById('score-viewport').scrollTop,
      };
    });
    await info.attach('first-view-controls.json', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' });
    expect(geometry.scroll).toBe(0);
    expect(geometry.wide).toBeLessThanOrEqual(width);
    for (const control of geometry.controls) {
      expect(control.top, control.id).toBeGreaterThanOrEqual(0);
      expect(control.bottom, control.id).toBeLessThanOrEqual(height);
      expect(control.left, control.id).toBeGreaterThanOrEqual(0);
      expect(control.right, control.id).toBeLessThanOrEqual(width);
      // Con el dedo hacen falta 44 px.
      expect(control.height, control.id).toBeGreaterThanOrEqual(43.5);
    }
    expect(geometry.lyrics.height).toBeGreaterThan(height * .25);
    expect(geometry.line).toBeLessThan(height / 2);
    await page.locator('#btnKaraokeMic').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#btnSingPlayPause')).toBeFocused();
  });
}

test('each base says what it plays or what is missing', async ({ page }) => {
  await loadPractice(page);
  await openSinging(page);
  await expect(page.locator('input[name="singBase"][value="band"]')).toBeChecked();
  await expect(page.locator('#singBaseStatus')).toContainText(':', { timeout: 30_000 });
  await choose(page, 'singBase', 'voiceless');
  await expect(page.locator('#singSetup')).toContainText('Quítale la voz a la canción');
  await expect(page.locator('#btnSingPlayPause')).toBeHidden();
  // La letra se queda para cantar a capela.
  await expect(page.locator('#singLyrics')).toContainText('Uno dos tres cuatro');
  await choose(page, 'singBase', 'karaoke');
  await expect(page.locator('#singSetup')).toContainText('No hay karaoke grabado');
  await expect(page.locator('#singSetup').getByRole('link', { name: 'Buscarla en internet' })).toHaveAttribute('href', /karaokenerds\.com/);
  await choose(page, 'singBase', 'band');
  await expect(page.locator('#singSetup')).toBeHidden();
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled();
});
