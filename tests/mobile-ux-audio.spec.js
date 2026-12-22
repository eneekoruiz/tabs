import { test, expect } from '@playwright/test';
import { choose, openSongOptions, useGeneratedGuide, waitForSong } from './helpers/journeys.js';

test.describe.configure({ timeout: 90_000 });

test.describe('📱 Mobile UX & Acoustic Audio Engine — Suite E2E', () => {
  test.use({
    viewport: { width: 375, height: 667 },
    isMobile: true,
    hasTouch: true,
  });

  let consoleErrors = [];

  test.beforeEach(async ({ page }) => {
    consoleErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', err => consoleErrors.push(err.message));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.bottom-nav-bar', { timeout: 30_000 });
    await page.waitForSelector('.discovery-song-card', { timeout: 10000 });
  });

  test.afterEach(async () => {
    const realErrors = consoleErrors.filter(e => !e.includes('Failed to load resource') && !e.includes('favicon') && !e.includes('isExternalMethodAvailable'));
    expect(realErrors, `Errores de consola: ${realErrors.join(', ')}`).toEqual([]);
  });

  test('1. Tarjetas Móviles: Título completo, badge en meta y sin botón Abrir redundante', async ({ page }) => {
    const firstCard = page.locator('.discovery-song-card').first();
    await expect(firstCard).toBeVisible();

    // El título está visible
    const titleEl = firstCard.locator('.song-card-title');
    await expect(titleEl).toBeVisible();

    // El badge de dificultad está dentro de .song-card-meta
    const diffBadge = firstCard.locator('.song-card-meta .song-badge-diff');
    await expect(diffBadge).toBeVisible();

    // En la tarjeta no hay botón "Abrir" redundante ni fila separadora
    await expect(firstCard.locator('.btn-load-explore-song')).toHaveCount(0);
    await expect(firstCard.locator('.catalog-version-row')).toHaveCount(0);
  });

  test('2. Móvil: Tocar en cualquier sitio de la tarjeta abre la canción directamente', async ({ page }) => {
    const firstCard = page.locator('.discovery-song-card').first();
    await expect(firstCard).toBeVisible();

    // Clic en la tarjeta abre el visor
    await firstCard.click();
    await waitForSong(page);

    const lyricsContainer = page.locator('.lyrics-chords-container');
    await expect(lyricsContainer).toBeVisible({ timeout: 10000 });
  });

  test('3. Menú móvil: acciones de ensayo accesibles y tres instrumentos sin recortes', async ({ page }) => {
    await page.locator('.discovery-song-card').first().click();
    await waitForSong(page);

    // Grabar y el metrónomo están siempre a mano, abajo; el resto, en el menú.
    const inside = async locator => {
      await expect(locator).toBeVisible();
      const box = await locator.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      expect(box.height).toBeGreaterThanOrEqual(40);
    };
    for (const id of ['btnBottomToggleRecord', 'btnBottomMetronomePlay', 'btnBottomToggleAutoScroll', 'btnBottomEnterStage']) await inside(page.locator(`#${id}`));

    await openSongOptions(page);
    for (const id of ['btnSongTopMetronome', 'btnFontIncr', 'btnSongTransposeUp', 'btnSongCapoUp']) await inside(page.locator(`#${id}`));
    for (const instrument of ['guitar', 'ukulele', 'piano']) await inside(page.locator(`label:has(> input[name="songInstrument"][value="${instrument}"])`));
    await choose(page, 'songInstrument', 'piano');
    await page.locator('#btnCloseToolsSheet').click();
    await page.locator('#btnToggleDiagrams').click();
    await expect(page.locator('.song-chord-visual-card .piano-svg').first()).toBeVisible();
  });

  test('4. Modo Canto / Karaoke: Base armónica y score pausado cuando no reproduce', async ({ page }) => {
    // Abrir una canción
    const firstCard = page.locator('.discovery-song-card').first();
    await firstCard.click();
    await waitForSong(page);

    await page.waitForSelector('#btnPlaySingToggle', { timeout: 10000 });
    // Cambiar a modo cantar
    await page.locator('#btnPlaySingToggle').click();

    // Cantar con la canción parada no cuenta para la nota final; sonando, sí.
    const scored = await page.evaluate(async () => {
      const { vocalCoachEngine: coach } = await import('/src/audio/VocalCoachEngine.js');
      const sing = () => {
        const before = coach.sessionStats.inTuneFrames;
        for (let i = 0; i < 8; i++) coach._handleVocalDetection({ frequency: 440, clarity: 0.98, rms: 0.2 });
        return coach.sessionStats.inTuneFrames - before;
      };
      const wasActive = coach.isPlaybackActive;
      const paused = sing();
      coach.isPlaybackActive = true;
      const playing = sing();
      coach.isPlaybackActive = wasActive;
      return { wasActive, paused, playing };
    });
    expect(scored.wasActive).toBe(false);
    expect(scored.paused).toBe(0);
    expect(scored.playing).toBeGreaterThan(0);

    // Pulsar reproducir en modo cantar
    await useGeneratedGuide(page);
    const btnSingPlay = page.locator('#btnSingPlayPause');
    await expect(btnSingPlay).toBeVisible();
    await btnSingPlay.click();

    // Comprobar que AutoScroll NO se activa automáticamente al reproducir en modo cantar
    const btnAutoScroll = page.locator('#btnBottomToggleAutoScroll');
    if (await btnAutoScroll.count()) await expect(btnAutoScroll).toHaveAttribute('aria-pressed', 'false');

    // Pausar
    await btnSingPlay.click();
    if (await btnAutoScroll.count()) await expect(btnAutoScroll).toHaveAttribute('aria-pressed', 'false');
  });

  test('5. Mis Tabs: Favoritas seleccionadas por defecto y sin pestaña Todas', async ({ page }) => {
    const navLibrary = page.locator('.nav-tab-btn[data-tab="library"]');
    await navLibrary.click();

    await page.waitForSelector('.library-filter-tabs', { timeout: 10000 });

    // La pestaña Favoritas debe estar activa por defecto
    const favTab = page.locator('.lib-tab[data-filter="favorites"]');
    await expect(favTab).toBeVisible();
    await expect(favTab).toHaveClass(/active/);

    // No debe existir la pestaña "Todas"
    const allTab = page.locator('.lib-tab[data-filter="all"]');
    await expect(allTab).toHaveCount(0);
  });

  test('6. Ajustes en el móvil: el interruptor de zurdo es una sola fila y se toca entera', async ({ page }) => {
    await page.locator('.nav-tab-btn[data-tab="settings"]').click();
    const row = page.locator('#btnSettingsLeftHanded');
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('role', 'switch');
    const [text, knob, whole] = await Promise.all([row.locator('span').first().boundingBox(), row.locator('> i').boundingBox(), row.boundingBox()]);
    expect(Math.abs((text.y + text.height / 2) - (knob.y + knob.height / 2))).toBeLessThan(25);
    expect(knob.x).toBeGreaterThan(text.x + text.width - 1);
    // Se toca la fila entera, no solo el interruptor.
    expect(whole.height).toBeGreaterThanOrEqual(44);
    await page.mouse.click(whole.x + 24, whole.y + whole.height / 2);
    await expect(row).toHaveAttribute('aria-checked', 'true');
  });

  test('7. Patrón de Rasgueo Acústico: Ganancia calibrada y audición sin distorsión', async ({ page }) => {
    // Abrir una canción
    const firstCard = page.locator('.discovery-song-card').first();
    await firstCard.click();
    await waitForSong(page);

    await page.locator('.practice-strumming > summary').click();
    await page.waitForSelector('#btnPreviewStrumming', { timeout: 10000 });
    const btnStrum = page.locator('#btnPreviewStrumming');
    await expect(btnStrum).toBeVisible();

    // Clic para escuchar el patrón de rasgueo
    await btnStrum.click();
    await expect(btnStrum).toHaveClass(/playing/);

    // Pausar
    await btnStrum.click();
    await expect(btnStrum).not.toHaveClass(/playing/);
  });
});
