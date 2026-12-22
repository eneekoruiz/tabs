import { test, expect } from '@playwright/test';
import { choose, openSong, openSongOptions, openToolCatalogAdvanced, useGeneratedGuide, waitForSong } from './helpers/journeys.js';
import AxeBuilder from '@axe-core/playwright';

test.describe.configure({ timeout: 90_000 });

// Configuración de emulación móvil estricta (iPhone 13 - 390x844)
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

test.describe('🎸 Tabs & Chords PRO - Suite E2E Modo Letras & Acordes Multi-Instrumento', () => {

  let consoleErrors = [];
  let networkErrors = [];

  test.beforeEach(async ({ page }) => {
    test.setTimeout(90000);
    consoleErrors = [];
    networkErrors = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });

    page.on('response', (resp) => {
      if (resp.status() >= 400) {
        networkErrors.push(`${resp.status()} ${resp.url()}`);
      }
    });

    await page.addInitScript(() => {
      if (!navigator.mediaDevices) {
        navigator.mediaDevices = {};
      }
      navigator.mediaDevices.getUserMedia = async () => {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const audioCtx = new AudioCtx();
        const osc = audioCtx.createOscillator();
        osc.frequency.setValueAtTime(440, audioCtx.currentTime);
        const dst = audioCtx.createMediaStreamDestination();
        osc.connect(dst);
        try { osc.start(); } catch (e) {}
        return dst.stream;
      };

      navigator.getBattery = async () => ({
        charging: true,
        chargingTime: 0,
        dischargingTime: Infinity,
        level: 0.95,
        addEventListener: () => {},
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.bottom-nav-bar');
    // Esperar a que el toast de arranque desaparezca para no bloquear clics
    await page.waitForFunction(() => {
      const toasts = document.querySelectorAll('.toast-visible');
      return toasts.length === 0;
    }, null, { timeout: 15_000 });
  });

  test.afterEach(async () => {
    const realErrors = consoleErrors.filter(e => !e.includes('Failed to load resource') && !e.includes('favicon') && !e.includes('isExternalMethodAvailable'));
    expect(realErrors, `Se detectaron errores en la consola: ${realErrors.join(', ')}`).toEqual([]);
  });

  test('1. Navegación Inferior Mobile-First con Ajustes (Bottom Nav Bar Visible)', async ({ page }) => {
    const bottomNav = page.locator('.bottom-nav-bar');
    await expect(bottomNav).toBeVisible();

    await expect(page.locator('.nav-tab-btn[data-tab="explore"]')).toBeVisible();
    await expect(page.locator('.nav-tab-btn[data-tab="library"]')).toBeVisible();
    await expect(page.locator('.nav-tab-btn[data-tab="tools"]')).toBeVisible();
    await expect(page.locator('.nav-tab-btn[data-tab="settings"]')).toBeVisible();
  });

  test('2. Auditoría de Accesibilidad Total en Viewport Móvil (axe-core)', async ({ page }) => {
    test.setTimeout(120000);
    // Check default theme (should be charcoal/dark)
    await page.evaluate(() => {
      document.body.className = 'theme-charcoal';
      localStorage.setItem('app_visual_theme', 'oled');
    });
    const resultsCharcoal = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(resultsCharcoal.violations).toEqual([]);

    // Check ivory theme (light)
    await page.evaluate(() => {
      document.body.className = 'theme-ivory';
      localStorage.setItem('app_visual_theme', 'paper');
    });
    // Wait a tick for CSS transition
    await page.waitForTimeout(500);
    const resultsIvory = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
    expect(resultsIvory.violations).toEqual([]);
  });

  test('3. Blackbird: fragmentos guardados en el catálogo y ausencia de relleno', async ({ page }) => {
    const heroSearch = page.locator('#exploreSearchInput');
    await expect(heroSearch).toBeVisible();

    await heroSearch.fill('Blackbird');
    const songCard = page.locator('.song-card', { hasText: /Blackbird/i }).locator('.btn-select-song').first();
    await expect(songCard).toBeVisible({ timeout: 10000 });
    await songCard.click();
    await waitForSong(page);

    const lyricsContainer = page.locator('.lyrics-chords-container');
    await expect(lyricsContainer).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.lyrics-song-title')).toHaveText(/Blackbird/i);

    // Fragmentos del contenido guardado; no certifica autenticidad oficial.
    await expect(lyricsContainer).toContainText(/singing/i);
    await expect(lyricsContainer).toContainText(/dead/i);
    await expect(lyricsContainer).toContainText(/night/i);
    await expect(lyricsContainer).toContainText(/broken/i);
    await expect(lyricsContainer).toContainText(/wings/i);
    await expect(lyricsContainer).toContainText(/fly/i);

    // Asegurarse de que NUNCA aparezca texto de relleno
    await expect(lyricsContainer).not.toContainText(/Letra disponible para tocar/i);
  });

  test('4. Ficha del acorde: notas, tres instrumentos, posiciones y cierre con el foco de vuelta', async ({ page }) => {
    await openSong(page, 'Wonderwall');
    const chord = page.locator('#lyricsBodyContent .chord-badge').first();
    await chord.click();

    const card = page.locator('#chordPopoverCard');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('role', 'dialog');
    await expect(card.locator('.chord-card-name')).toHaveText('Em7');
    await expect(card.locator('.chord-card-notes')).toHaveText('E · G · B · D');
    await expect(card.locator('.guitar-svg')).toBeVisible();

    await card.locator('[data-popinst="piano"]').click();
    await expect(card.locator('.piano-svg')).toBeVisible();
    await expect(card.locator('[data-voicing]')).toHaveText(['Fundamental', '1.ª inversión', '2.ª inversión']);
    await card.locator('[data-popinst="ukulele"]').click();
    await expect(card.locator('.ukulele-svg')).toBeVisible();
    await card.locator('#btnAuditionPopoverChord').click();

    await card.locator('#btnPopoverXClose').click();
    await expect(card).toHaveCount(0);
    await expect(chord).toBeFocused();
  });

  test('5. Tema elegido en Ajustes: se aplica al momento y también dentro de la canción', async ({ page }) => {
    await page.locator('.nav-tab-btn[data-tab="settings"]').click();
    await choose(page, 'settingsTheme', 'amber');
    await expect(page.locator('body')).toHaveClass(/theme-amber/);

    await page.locator('.nav-tab-btn[data-tab="explore"]').click();
    await openSong(page, 'Let It Be');
    await expect(page.locator('.lyrics-chords-container')).toHaveClass(/theme-amber/);
    // El tema elegido se nota de verdad: fondo oscuro y letra clara, no el del papel.
    const [paper, ink] = await page.evaluate(() => ['--tc-card', '--tc-ink'].map(name => getComputedStyle(document.body).getPropertyValue(name).trim()));
    expect(paper).not.toBe('#fbf8f1');
    expect(ink).not.toBe('#1f1b16');
  });

  test('6. Scroll al ritmo de la canción: 1× por defecto, pasos de velocidad y pausa', async ({ page }) => {
    await openSong(page, 'Hallelujah');
    await openSongOptions(page);
    const speed = page.locator('#lblAutoScrollPercent');
    await expect(speed).toHaveText('1×');
    await expect(page.locator('[data-hint="scroll"]')).toHaveText('al ritmo de la canción');
    await page.locator('#btnAutoScrollIncr').click();
    await expect(speed).toHaveText('1,1×');
    await page.locator('#btnAutoScrollDecr').click();
    await page.locator('#btnAutoScrollDecr').click();
    await expect(page.locator('[data-hint="scroll"]')).toHaveText('más despacio');
    await page.locator('#btnAutoScrollIncr').click();
    await page.locator('#btnCloseToolsSheet').click();

    const scroll = page.locator('#btnBottomToggleAutoScroll');
    const top = () => page.locator('#score-viewport').evaluate(element => element.scrollTop);
    await scroll.click();
    await expect(scroll).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(top, { timeout: 5000 }).toBeGreaterThan(8);
    await scroll.click();
    await expect(scroll).toHaveAttribute('aria-pressed', 'false');
    const stopped = await top();
    await page.waitForTimeout(400);
    expect(Math.abs(await top() - stopped)).toBeLessThan(2);
  });

  test('7. Afinador Cromático Profesional con Clavijeros Reales y Menú de Opciones', async ({ page }) => {
    const heroSearch = page.locator('#exploreSearchInput');
    await heroSearch.fill('Dust in the Wind');
    const songCard = page.locator('.song-card', { hasText: /Dust in the Wind/i }).locator('.btn-select-song').first();
    await expect(songCard).toBeVisible({ timeout: 10000 });
    await songCard.click();
    await waitForSong(page);

    // 1. Abrir desplegable "Opciones"
    const btnMoreOptions = page.locator('#btnMoreOptions');
    await expect(btnMoreOptions).toBeVisible();
    await btnMoreOptions.click();

    // 2. Probar botón de Escucha Activa
    const btnLiveListen = page.locator('#btnToggleLiveListen');
    await page.locator('.song-advanced-options summary').click();
    await expect(btnLiveListen).toBeVisible();
    await btnLiveListen.click();

    // 3. Abrir Afinador con botón de acceso rápido
    await btnMoreOptions.click();
    const btnTunerQuick = page.locator('#btnOpenTunerQuick');
    await expect(btnTunerQuick).toBeVisible();
    await btnTunerQuick.click();

    const tunerModal = page.locator('.tuner-modal-card');
    await expect(tunerModal).toBeVisible();

    // 4. Comprobar selector de clavijero (Guitarra 3+3, 6L, Ukelele 2+2, Bajo 4L)
    const selPreset = tunerModal.locator('#selTunerPreset');
    await expect(selPreset).toBeVisible();
    await expect(selPreset).toHaveValue('guitar_33');

    // Comprobar presencia de clavijas interactivas
    const pegs = tunerModal.locator('.tuner-peg-btn');
    await expect(pegs).toHaveCount(6);

    // Probar clic en clavija para tono de referencia
    await pegs.first().click();

    // Cambiar a Ukelele (2+2)
    await selPreset.selectOption('ukulele_22');
    await expect(tunerModal.locator('.tuner-peg-btn')).toHaveCount(4);

    // Cambiar a Guitarra 6 en Línea
    await selPreset.selectOption('guitar_6l');
    await expect(tunerModal.locator('.tuner-peg-btn')).toHaveCount(6);

    // 5. Cerrar afinador con la [X]
    const btnCloseTuner = tunerModal.locator('#btnCloseTuner');
    await expect(btnCloseTuner).toBeVisible();
    await btnCloseTuner.click();
    await expect(tunerModal).toBeHidden();
  });

  test('8. Búsqueda Universal Masiva: Katy Perry (Roar/Firework) y Cero Mensajes Bloqueantes', async ({ page }) => {
    const heroSearch = page.locator('#exploreSearchInput');
    await heroSearch.fill('katy');

    // Comprobar que aparecen canciones de Katy Perry al instante
    const songCard = page.locator('.song-card', { hasText: /Katy Perry|Roar|Firework/i }).locator('.btn-select-song').first();
    await expect(songCard).toBeVisible({ timeout: 10000 });

    // Comprobar que NUNCA aparece el mensaje erróneo de "No tienes katy guardada localmente"
    await expect(page.locator('.library-empty-state')).toBeHidden();

    // Tocar canción de Katy Perry
    await songCard.click();
    await waitForSong(page);
    const lyricsContainer = page.locator('.lyrics-chords-container');
    await expect(lyricsContainer).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.lyrics-song-artist')).toContainText(/Katy Perry/i);
  });

  test('9. Ajustes: zurdo, afinación a 432 Hz y copia de seguridad descargada', async ({ page }) => {
    await page.locator('.nav-tab-btn[data-tab="settings"]').click();
    await expect(page.locator('.settings-view-wrapper')).toBeVisible();

    const leftHanded = page.locator('#btnSettingsLeftHanded');
    await expect(leftHanded).toHaveAttribute('aria-checked', 'false');
    await leftHanded.click();
    await expect(leftHanded).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => localStorage.getItem('app_lefthanded'))).toBe('true');

    await choose(page, 'settingsTuning', '432');
    expect(await page.evaluate(() => localStorage.getItem('app_master_tuning'))).toBe('432');

    const [copy] = await Promise.all([page.waitForEvent('download'), page.locator('#btnExportBackup').click()]);
    expect(copy.suggestedFilename()).toMatch(/\.(agytab|json|tabsbackup)$/);
  });

  test('10. Tamaño de letra, vuelta al catálogo, cejilla y círculo de quintas', async ({ page }) => {
    await openSong(page, 'Imagine Dragons', /Imagine Dragons|Believer/i);
    await expect(page.locator('#transport-container')).toBeHidden();
    await expect(page.locator('#songInfoStrip')).toBeHidden();

    await openSongOptions(page);
    const size = () => page.locator('#lyricsBodyContent .lyrics-content-body').evaluate(element => parseFloat(getComputedStyle(element).fontSize));
    const before = await size();
    await page.locator('#btnFontIncr').click();
    await expect(page.locator('#lblFontScalePercent')).toHaveText('110%');
    expect(await size()).toBeGreaterThan(before);
    await page.locator('#btnCloseToolsSheet').click();

    await page.locator('#btnBackToExplore').click();
    await expect(page.locator('.explore-hero')).toBeVisible();

    await page.locator('.nav-tab-btn[data-tab="tools"]').click();
    await openToolCatalogAdvanced(page);
    for (const tool of ['capo', 'circle']) {
      await page.locator(`.premium-list-item[data-tool="${tool}"] [data-preview-action="open-full"]`).click();
      await expect(page.locator(`#modal-${tool}`)).toBeVisible();
      await page.locator(`#modal-${tool} .btn-close-modal`).click();
    }
  });

  test('11. Cero Colisiones de Atajos de Teclado al Escribir y Buscar (Texto, Espacio y Letras de Atajos)', async ({ page }) => {
    const heroSearch = page.locator('#exploreSearchInput');
    await expect(heroSearch).toBeVisible();

    // Enfocar el input de búsqueda y escribir palabras que contienen letras de atajos (m, a, t, c, l, f, g, space)
    await heroSearch.focus();
    await page.keyboard.type('metallica coldplay katy perry');

    // Verificar que el input contiene exactamente todo el texto escrito con sus espacios
    await expect(heroSearch).toHaveValue('metallica coldplay katy perry');

    // Verificar que NINGÚN modal u overlay se abrió por accidente (afinador, speedtrainer, chord modal, etc.)
    const tunerModal = page.locator('.tuner-modal-card');
    await expect(tunerModal).toBeHidden();

    const chordModal = page.locator('#chordModal');
    if (await chordModal.count() > 0) {
      await expect(chordModal).toBeHidden();
    }

    const speedTrainer = page.locator('#speedtrainer-container');
    if (await speedTrainer.count() > 0) {
      await expect(speedTrainer).not.toHaveClass(/open/);
    }
  });

  test('12. Dark Horse: fragmentos guardados y ausencia de relleno', async ({ page }) => {
    const heroSearch = page.locator('#exploreSearchInput');
    await heroSearch.fill('Dark Horse');

    const songCard = page.locator('.song-card', { hasText: /Dark Horse/i }).locator('.btn-select-song').first();
    await expect(songCard).toBeVisible({ timeout: 10000 });
    await songCard.click();
    await waitForSong(page);

    const lyricsContainer = page.locator('.lyrics-chords-container');
    await expect(lyricsContainer).toBeVisible({ timeout: 10000 });

    // Comprobar el contenido guardado; no certifica autenticidad oficial.
    const bodyContent = page.locator('#lyricsBodyContent');
    await expect(bodyContent).toBeVisible();
    await expect(bodyContent).toContainText(/I knew you were|Aphrodite|dark horse/i);

    // Verificar terminantemente que NO hay texto de relleno falso
    await expect(bodyContent).not.toContainText(/Interpretada por/i);
    await expect(bodyContent).not.toContainText(/Acordes colocados para/i);
    await expect(bodyContent).not.toContainText(/Usa la transposición/i);
  });

  test('13. Atril: contraste de escenario, barra que se aparta y salida', async ({ page }) => {
    await openSong(page, 'Hotel California');
    await page.locator('#btnBottomEnterStage').click();
    await expect(page.locator('.stage-mode-view')).toBeVisible();

    // Negro puro, letra blanca y acordes amarillos: lo que se lee de lejos en un escenario.
    const colours = await page.evaluate(() => ({
      background: getComputedStyle(document.querySelector('#score-viewport')).backgroundColor,
      lyrics: getComputedStyle(document.querySelector('.lyrics-word')).color,
      chords: getComputedStyle(document.querySelector('.chord-badge')).color,
    }));
    expect(colours).toEqual({ background: 'rgb(0, 0, 0)', lyrics: 'rgb(255, 255, 255)', chords: 'rgb(255, 215, 0)' });

    // La navegación desaparece y queda la barra del atril.
    await expect(page.locator('.nav-tab-btn').first()).toBeHidden();
    const dock = page.locator('.song-dock.is-stage-dock');
    await expect(dock).toBeVisible();

    // Al correr el scroll la barra se aparta; tocar la letra lo para y la barra vuelve.
    await page.locator('#btnBottomToggleAutoScroll').click();
    await expect(page.locator('body')).toHaveClass(/is-stage-quiet/, { timeout: 6000 });
    await expect(dock).toBeHidden();
    await page.locator('.lyrics-section-header').first().dispatchEvent('click');
    await expect(dock).toBeVisible();
    await expect(page.locator('#btnBottomToggleAutoScroll')).toHaveAttribute('aria-pressed', 'false');

    // Con la letra andando, tocar un acorde también la para; con ella quieta, enseña cómo se pone.
    const chord = page.locator('#lyricsBodyContent .chord-badge').first();
    await page.locator('#btnBottomToggleAutoScroll').click();
    await chord.dispatchEvent('click');
    await expect(page.locator('#btnBottomToggleAutoScroll')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#chordPopoverCard')).toHaveCount(0);
    await chord.click();
    await expect(page.locator('#chordPopoverCard')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.locator('#btnStageLight').click();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('#score-viewport')).backgroundColor)).toBe('rgb(255, 255, 255)');

    await page.locator('#btnExitStageMode').click();
    await expect(page.locator('.stage-mode-view')).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveClass(/is-stage/);
  });

  test('14. Cifrado latino y en grados desde el menú, sin cerrarlo', async ({ page }) => {
    await openSong(page, 'Let It Be');
    await openSongOptions(page);
    await choose(page, 'songNotation', 'latin');
    const chord = page.locator('#lyricsBodyContent .chord-badge').first();
    await expect(chord).toHaveText('Do');
    await expect(chord).toHaveAttribute('aria-label', /Ver acorde Do/);
    // Cambia con el menú abierto: no se cierra ni se pierde el sitio.
    await expect(page.locator('#lyricsToolsBottomSheetOverlay')).toBeVisible();
    await choose(page, 'songNotation', 'degrees');
    await expect(chord).toHaveText('I');
  });

  test('15. Diagramas de los acordes de la canción y práctica del rasgueo', async ({ page }) => {
    await openSong(page, 'Wonderwall');
    const strip = page.locator('.song-chords');
    await expect(strip.locator('.used-chord-pill').first()).toBeVisible();
    await page.locator('#btnToggleDiagrams').click();
    const cards = strip.locator('.song-chord-visual-card');
    expect(await cards.count()).toBeGreaterThan(2);
    await expect(cards.first().locator('svg.chord-diagram-svg')).toBeVisible();
    await cards.first().click();

    const strumming = page.locator('.practice-strumming');
    await strumming.locator('summary').click();
    expect(await strumming.locator('.strum-cells i').count()).toBeGreaterThanOrEqual(8);
    const before = await strumming.locator('.strum-cells').getAttribute('aria-label');
    await strumming.locator('label:has(> input:not(:checked))').first().click();
    expect(await strumming.locator('.strum-cells').getAttribute('aria-label')).not.toBe(before);
    await strumming.locator('#btnPreviewStrumming').click();
    await expect(strumming.locator('#btnPreviewStrumming')).toHaveText('Parar');
    await strumming.locator('#btnPreviewStrumming').click();
  });

  test('16. Grabar: se elige audio o vídeo y se puede cancelar', async ({ page }) => {
    await openSong(page, 'Perfect');
    await page.locator('#btnBottomToggleRecord').click();
    const sheet = page.locator('#recordingChoice');
    await expect(sheet.getByRole('dialog')).toBeVisible();
    await expect(sheet.locator('[data-recording-choice]')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('#btnBottomToggleRecord')).toBeFocused();
  });

  test('17. Catálogo Precargado Masivo de Ariana Grande y Búsqueda Universal Instantánea', async ({ page }) => {
    const heroSearch = page.locator('#exploreSearchInput');
    await expect(heroSearch).toBeVisible({ timeout: 10000 });

    // 1. Buscar "Ariana Grande" en el buscador
    await heroSearch.fill('Ariana Grande');
    await page.waitForTimeout(500);

    // 2. Verificar que se muestran canciones de Ariana Grande
    const arianaCard = page.locator('.song-card', { hasText: /7 rings/i }).locator('.btn-select-song').first();
    await expect(arianaCard).toBeVisible({ timeout: 10000 });

    const thankUCard = page.locator('.song-card', { hasText: /thank u, next/i }).locator('.btn-select-song').first();
    await expect(thankUCard).toBeVisible({ timeout: 10000 });

    // 3. Abrir "7 rings" y verificar modo letra con acordes y barra contextual
    await arianaCard.click();
    await waitForSong(page);
    await page.waitForTimeout(600);

    const activeView = page.locator('#score-viewport');
    await expect(activeView).toHaveClass(/active-view/);

    const titleEl = page.locator('.lyrics-song-title');
    await expect(titleEl).toContainText(/7 rings/i);

    const chordsInLyrics = page.locator('.chord-badge');
    await expect(chordsInLyrics.first()).toBeVisible({ timeout: 10000 });

    // 4. Volver a explorar y buscar "Olivia Rodrigo"
    const btnBack = page.locator('#btnBackToExplore');
    await expect(btnBack).toBeVisible();
    await btnBack.click();

    await heroSearch.fill('Olivia Rodrigo');
    await page.waitForTimeout(500);
    const oliviaCard = page.locator('.song-card', { hasText: /drivers license|vampire/i }).locator('.btn-select-song').first();
    await expect(oliviaCard).toBeVisible({ timeout: 10000 });
  });

  test('18. Búsqueda 100% Offline de Discografía de Imagine Dragons (Believer, Radioactive, Demons, Bones)', async ({ page }) => {
    const heroSearch = page.locator('#exploreSearchInput');
    await expect(heroSearch).toBeVisible();

    await heroSearch.fill('Imagine Dragons');
    await page.waitForTimeout(400);

    const believerCard = page.locator('.song-card', { hasText: /Believer/i }).locator('.btn-select-song').first();
    await expect(believerCard).toBeVisible({ timeout: 10000 });
    await believerCard.click();
    await waitForSong(page);

    const lyricsContainer = page.locator('.lyrics-chords-container');
    await expect(lyricsContainer).toBeVisible({ timeout: 10000 });

    const bodyContent = page.locator('#lyricsBodyContent');
    await expect(bodyContent).toContainText(/First things first|pain!|believer/i);
    await expect(bodyContent).not.toContainText(/Letra disponible para tocar/i);

    const btnBack = page.locator('#btnBackToExplore');
    await btnBack.click();

    await heroSearch.fill('Radioactive');
    await page.waitForTimeout(400);
    const radioCard = page.locator('.song-card', { hasText: /Radioactive/i }).locator('.btn-select-song').first();
    await expect(radioCard).toBeVisible({ timeout: 10000 });
    await radioCard.click();
    await waitForSong(page);

    await expect(page.locator('#lyricsBodyContent')).toContainText(/chemicals|welcome to the new age|radioactive/i);
  });

  test('19. Explorar: Tendencias Plegadas, Filtro de Género y Desplegable de Recientes', async ({ page }) => {
    await page.locator('#exploreAdvanced > summary').click();
    const trendingAccordion = page.locator('.explore-trending-accordion');
    await expect(trendingAccordion).toBeVisible();
    await expect(trendingAccordion.locator('summary')).toBeVisible();

    const btnGenreToggle = page.locator('#btnToggleGenreFilter');
    await expect(btnGenreToggle).toBeVisible();
    await btnGenreToggle.click();

    const genreDropdown = page.locator('#exploreGenreDropdownFilter');
    await expect(genreDropdown).toBeVisible();

    const btnRock = genreDropdown.locator('.genre-card-item[data-genre="rock"]');
    await btnRock.click();
    await expect(btnGenreToggle).toHaveClass(/active-filter/);

    const searchInput = page.locator('#exploreSearchInput');
    await searchInput.click();
    const recentsDropdown = page.locator('#exploreRecentsDropdown');
    await expect(recentsDropdown).toBeVisible();
  });

  test('20. Mis Tabs: Pestañas Favoritas, Más Visitadas, Setlists Explicativo y Estados Vacíos', async ({ page }) => {
    const navLibrary = page.locator('.nav-tab-btn[data-tab="library"]');
    await navLibrary.click();

    const libSidebar = page.locator('.library-sidebar');
    await expect(libSidebar).toBeVisible();

    const tabFav = page.locator('.lib-tab[data-filter="favorites"]');
    await expect(tabFav).toBeVisible();
    await tabFav.click();
    await expect(page.locator('.library-empty-state')).toBeVisible();

    const tabVisited = page.locator('.lib-tab[data-filter="visited"]');
    await expect(tabVisited).toBeVisible();
    await tabVisited.click();
    await expect(page.locator('.library-empty-state')).toBeVisible();

    const tabSetlists = page.locator('.lib-tab[data-filter="setlists"]');
    await expect(tabSetlists).toBeVisible();
    await tabSetlists.click();

    const explainerCard = page.locator('.setlist-explainer-card');
    await expect(explainerCard).toBeVisible();
    await expect(explainerCard).toContainText(/¿Qué es una Setlist\?/i);
  });

  test('21. Afinador Híbrido (Micrófono Automático y Diapasón Manual de Oído)', async ({ page }) => {
    const navTools = page.locator('.nav-tab-btn[data-tab="tools"]');
    await navTools.click();
    await openToolCatalogAdvanced(page);

    const tunerCard = page.locator('.premium-list-item[data-tool="tuner"]');
    await tunerCard.locator('[data-preview-action="open-full"]').click();

    const btnAutoMode = page.locator('#btnModeAutoTuner');
    const btnManualMode = page.locator('#btnModeManualTuner');
    await expect(btnAutoMode).toBeVisible();
    await expect(btnManualMode).toBeVisible();

    await btnManualMode.click();
    const stringCard = page.locator('.tuner-string-card').first();
    await expect(stringCard).toBeVisible();
    await stringCard.click();

    await page.locator('#btnCloseToolModal').click();
  });

  test('22. Reproductor original de YouTube seguro y persistente por canción', async ({ page }) => {
    await page.locator('#exploreSearchInput').fill('Blackbird');
    const songCard = page.locator('.song-card', { hasText: /Blackbird/i }).locator('.btn-select-song').first();
    await expect(songCard).toBeVisible({ timeout: 10000 });
    await songCard.click();
    await waitForSong(page);
    await expect(page.locator('.lyrics-chords-container')).toBeVisible({ timeout: 10000 });

    await page.locator('#btnToggleYouTube').click();
    const form = page.locator('#youtubeCompanionForm');
    const input = page.locator('#youtubeCompanionUrl');
    await expect(form).toBeVisible();

    await input.fill('https://example.com/watch?v=dQw4w9WgXcQ');
    await form.locator('button[type="submit"]').click();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#youtubeCompanionStatus')).toContainText(/enlace válido/i);

    await input.fill('https://youtu.be/dQw4w9WgXcQ?t=12');
    await form.locator('button[type="submit"]').click();
    await expect(page.locator('.youtube-companion iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);

    await page.locator('#btnCloseYouTube').click();
    await page.locator('#btnToggleYouTube').click();
    await expect(page.locator('.youtube-companion iframe')).toHaveAttribute('src', /dQw4w9WgXcQ/);
  });

  test('23. Preferencia sostenidos/bemoles persistente en Ajustes', async ({ page }) => {
    await page.locator('.nav-tab-btn[data-tab="settings"]').click();
    await choose(page, 'settingsAccidentals', 'flats');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('app_accidental_preference'))).toBe('flats');

    await page.evaluate(() => localStorage.removeItem('tabs_chords_music_session_v1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.nav-tab-btn[data-tab="settings"]'));
    await page.evaluate(() => document.querySelector('.nav-tab-btn[data-tab="settings"]')?.click());
    await expect(page.locator('input[name="settingsAccidentals"][value="flats"]')).toBeChecked();
  });

  test('24. Metrónomo integrado en visor de canciones: control compacto, ajustes y count-in', async ({ page }) => {
    await page.locator('#exploreSearchInput').fill('Blackbird');
    const songCard = page.locator('.song-card', { hasText: /Blackbird/i }).locator('.btn-select-song').first();
    await expect(songCard).toBeVisible({ timeout: 10000 });
    await songCard.click();
    await waitForSong(page);
    await expect(page.locator('.lyrics-chords-container')).toBeVisible({ timeout: 10000 });

    await openSongOptions(page);
    await page.locator('#btnSongTopMetronome').click();
    // Control compacto y ajustes en el panel de la misma canción
    const btnMetroPlay = page.locator('#btnBottomMetronomePlay');
    const bpmBadge = page.locator('#songMetroBpmDisplay');
    const btnMetroMinus = page.locator('#songMetroMinus');
    const btnMetroPlus = page.locator('#songMetroPlus');
    const btnMetroTap = page.locator('#songMetroTap');


    await expect(btnMetroPlay).toBeVisible();
    await expect(bpmBadge).toBeVisible();
    await expect(btnMetroMinus).toBeVisible();
    await expect(btnMetroPlus).toBeVisible();
    await expect(btnMetroTap).toBeVisible();

    // Iniciar metrónomo
    await page.locator('#btnSongMetroToggle').click();
    await expect(btnMetroPlay).toHaveAttribute('aria-pressed', 'true');
    await expect(btnMetroPlay).toHaveClass(/active/);

    // Ajustar tempo con stepper
    const currentBpmText = await bpmBadge.textContent();
    const initialBpm = parseInt(currentBpmText, 10);
    await btnMetroPlus.click();
    await expect(bpmBadge).toHaveText(String(initialBpm + 1));
    await btnMetroMinus.click();
    await expect(bpmBadge).toHaveText(String(initialBpm));

    // Tap tempo
    await btnMetroTap.click();
    await page.waitForTimeout(400);
    await btnMetroTap.click();

    // Abrir panel modal completo

    const metroOverlay = page.locator('#songMetronomeOverlay');
    await expect(metroOverlay).toBeVisible();
    await expect(page.locator('#songMetroBpmDisplay')).toBeVisible();

    // Cambiar compás a 3/4
    const btn34 = page.locator('[data-metro-signature="3/4"]');
    await btn34.click();
    await expect(btn34).toHaveClass(/active/);

    // Configurar count-in de 1 compás
    const btnCount1 = page.locator('[data-metro-countin="1"]');
    await btnCount1.click();
    await expect(btnCount1).toHaveClass(/active/);

    // Cerrar modal
    await page.locator('#btnCloseSongMetronome').click();
    await expect(metroOverlay).not.toBeVisible();

    // Pausar metrónomo
    await btnMetroPlay.click();
    await expect(btnMetroPlay).toHaveAttribute('aria-pressed', 'false');
  });

  test('25. Metrónomo, scroll, vídeo original y atril a la vez', async ({ page }) => {
    await openSong(page, 'Blackbird');
    const metronome = page.locator('#btnBottomMetronomePlay');
    const scroll = page.locator('#btnBottomToggleAutoScroll');
    await metronome.click();
    await expect(metronome).toHaveAttribute('aria-pressed', 'true');
    await scroll.click();
    await expect(scroll).toHaveAttribute('aria-pressed', 'true');

    // El vídeo original se abre encima sin perder la canción.
    await page.locator('#btnToggleYouTube').click();
    await expect(page.locator('#youtubeCompanion')).toBeVisible();
    await page.locator('#btnCloseYouTube').click();

    // En el atril siguen el metrónomo y sus controles.
    await page.locator('#btnBottomEnterStage').click();
    await expect(page.locator('.stage-mode-view')).toBeVisible();
    await expect(metronome).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#btnExitStageMode').click();
    await expect(page.locator('.stage-mode-view')).toHaveCount(0);

    // Volver a explorar lo para todo.
    await page.locator('#btnBackToExplore').click();
    await expect(page.locator('#explore-view-container')).toHaveClass(/active-view/);
  });

  test('26. Killer Queen: letra guardada completa y metrónomo desde el menú', async ({ page }) => {
    await openSong(page, 'Killer Queen');
    const lyrics = page.locator('#lyricsBodyContent');
    for (const word of [/Moët/i, /Chandon/i, /caviar/i, /cigarettes/i, /Killer/i, /Queen/i]) await expect(lyrics).toContainText(word);
    await expect(lyrics).not.toContainText(/Letra disponible para tocar/i);

    await openSongOptions(page);
    await page.locator('#btnSongTopMetronome').click();
    await expect(page.locator('#lyricsToolsBottomSheetOverlay')).toHaveCount(0);
    const metronome = page.locator('#songMetronomeOverlay');
    await expect(metronome).toBeVisible();
    await page.locator('#btnCloseSongMetronome').click();
    await expect(metronome).toHaveCount(0);
  });

  test('26. Un solo selector Tocar/Cantar y posiciones del acorde', async ({ page }) => {
    await openSong(page, 'Blackbird');
    // Tocar y Cantar están en un solo sitio, no repetidos en el menú.
    const modes = page.locator('#btnPlaySingToggle');
    await expect(modes).toHaveCount(1);
    await expect(modes).toHaveAttribute('aria-checked', 'false');
    await expect(modes.locator('[data-mode="play"]')).toHaveText('Tocar');
    await expect(modes.locator('[data-mode="sing"]')).toHaveText('Cantar');
    await openSongOptions(page, { advanced: true });
    const menu = page.locator('#lyricsToolsBottomSheetOverlay');
    await expect(menu.getByText(/^(Tocar|Cantar|Modo cantar)$/)).toHaveCount(0);
    await expect(menu.locator('#btnQuickExportPdf')).toBeVisible();
    await page.locator('#btnCloseToolsSheet').click();

    await page.locator('#lyricsBodyContent .chord-badge').first().click();
    const card = page.locator('#chordPopoverCard');
    const positions = card.locator('[data-voicing]');
    await expect(positions.first()).toHaveAttribute('aria-pressed', 'true');
    const drawing = () => card.locator('#popoverDiagramBox').innerHTML();
    const first = await drawing();
    await positions.nth(1).click();
    await expect(positions.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(positions.first()).toHaveAttribute('aria-pressed', 'false');
    expect(await drawing()).not.toBe(first);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
  });

  test('27. Unificación total de alteraciones: coherencia estricta entre título y diagrama (# vs b)', async ({ page }) => {
    // 1. Verificar unificación en el Diccionario de Acordes (Tools)
    const navTools = page.locator('.nav-tab-btn[data-tab="tools"]');
    await navTools.click();
    await openToolCatalogAdvanced(page);

    const dictCard = page.locator('.premium-list-item[data-tool="dictionary"]');
    await dictCard.locator('[data-preview-action="open-full"]').click();

    const overlay = page.locator('#toolModalOverlay');
    await expect(overlay).toBeVisible();

    await page.locator('#toolAdvanced > summary').click();
    // Comprobar toggle de sostenidos y bemoles
    const btnSharps = overlay.locator('.btn-dict-accidental[data-accidental="sharps"]');
    const btnFlats = overlay.locator('.btn-dict-accidental[data-accidental="flats"]');
    await expect(btnSharps).toBeVisible();
    await expect(btnFlats).toBeVisible();

    // En modo sostenidos (#): comprobar que aparecen C#, D#, F#, G#, A# y no bemoles mezclados
    await btnSharps.click();
    const rootsSharps = await overlay.locator('.dict-pill-btn[data-type="root"]').allTextContents();
    expect(rootsSharps).toContain('A#');
    expect(rootsSharps).toContain('C#');
    expect(rootsSharps).not.toContain('Bb');
    expect(rootsSharps).not.toContain('Eb');

    // Seleccionar A# y verificar diagrama
    await overlay.locator('.dict-pill-btn[data-type="root"][data-val="A#"]').click();
    const chordTitleSharps = await overlay.locator('.dict-chord-title-big').textContent();
    const svgTitleSharps = await overlay.locator('.chord-diagram-title').textContent();
    expect(chordTitleSharps).toContain('A#');
    expect(svgTitleSharps).toContain('A#');
    expect(svgTitleSharps).not.toContain('Bb');

    // Cambiar a modo bemoles (b)
    await btnFlats.click();
    const rootsFlats = await overlay.locator('.dict-pill-btn[data-type="root"]').allTextContents();
    expect(rootsFlats).toContain('Bb');
    expect(rootsFlats).toContain('Eb');
    expect(rootsFlats).not.toContain('A#');
    expect(rootsFlats).not.toContain('C#');

    // Cerrar modal
    await overlay.locator('#btnCloseToolModal').click();
    await expect(overlay).toBeHidden();
  });

  test('28. Karaoke: referencia de vídeo, guía estimada y ausencia de melodía inventada', async ({ page }) => {
    // 1. Cargar Bohemian Rhapsody
    await page.locator('#exploreSearchInput').fill('Bohemian Rhapsody');
    const songCard = page.locator('.song-card', { hasText: /Bohemian Rhapsody/i }).locator('.btn-select-song').first();
    await expect(songCard).toBeVisible({ timeout: 10000 });
    await songCard.click();
    await waitForSong(page);

    await expect(page.locator('.lyrics-chords-container')).toBeVisible({ timeout: 10000 });

    // 2. Activar Modo Cantar (Karaoke)
    const btnPlaySingToggle = page.locator('#btnPlaySingToggle');
    await expect(btnPlaySingToggle).toBeVisible();
    await btnPlaySingToggle.click();

    // 3. Verificar que el Canvas y el Panel de Pista Real están visibles
    const canvas = page.locator('#pitchLaneCanvas');
    await expect(canvas).toBeVisible({ timeout: 10000 });

    const audioCompanion = page.locator('#karaokeAudioCompanion');
    await expect(audioCompanion).toBeVisible();
    await expect(audioCompanion).toHaveAccessibleName('Base de canto');
    await expect(page.locator('#karaokeTimingNote')).toContainText(/avance estimado/i);
    await expect(page.locator('#karaokeTimingNote')).toContainText(/sin evaluación de la melodía original/i);

    const settingsDrawer = page.locator('#karaokeSecondaryDrawer');
    if (!(await settingsDrawer.evaluate(element => element.open))) await settingsDrawer.locator('summary').click();

    // 4. Verificar conmutador de audio (Original vs Instrumental)
    const btnOriginal = page.locator('#btnKaraokeTrackOriginal');
    const btnInstrumental = page.locator('#btnKaraokeTrackInstrumental');
    await expect(btnOriginal).toBeVisible();
    await expect(btnInstrumental).toBeVisible();
    await expect(btnOriginal).toHaveClass(/active/);

    // 5. Verificar que el iframe de YouTube está incrustado con el ID de Bohemian Rhapsody
    const iframe = page.locator('#karaokeYouTubeIframe');
    await expect(iframe).toBeVisible();
    const iframeSrc = await iframe.getAttribute('src');
    expect(iframeSrc).toContain('fJ9rUzIMcZQ'); // Referencia almacenada en el catálogo.

    // 6. Cambiar a Modo Pista Karaoke (Instrumental)
    await expect(btnInstrumental).toBeDisabled();
    expect(iframeSrc).not.toContain('1G4isv_Fylg'); // That ID is Coldplay's Paradise, not Queen karaoke.

    // 7. Verificar el contrato de timing: la letra sí se dibuja, pero no se
    // inventan notas vocales cuando el catálogo no aporta una melodía real.
    await expect(page.locator('#btnSingPlayPause')).toBeDisabled();
    await useGeneratedGuide(page);
    const timelineData = await page.evaluate(() => {
      const lane = window.__PITCH_LANE_INSTANCE__;
      const view = window.__ACTIVE_LYRICS_VIEW__;
      return {
        targetBlocks: lane?.targetBlocks || [],
        lyricLines: lane?.lyricLines || [],
        estimated: lane?.timingIsEstimated,
        duration: view?.backing?.durationMs,
        timelineDuration: view?.backing?.timeline?.durationMs,
        beatMs: view?.backing?.getBeatMs?.(),
        tempo: view?.backing?.baseTempoBpm,
      };
    });

    expect(timelineData.lyricLines.length).toBeGreaterThan(5);
    expect(timelineData.targetBlocks).toHaveLength(0);
    expect(timelineData.estimated).toBe(true);
    const allTexts = timelineData.lyricLines.map(line => line.text).join(' ');
    expect(allTexts).toContain('reality');
    expect(allTexts).toContain('Open');
    expect(timelineData.duration).toBe(timelineData.timelineDuration);
    expect(timelineData.beatMs).toBeCloseTo(60000 / timelineData.tempo, 3);

    // 8. Verificar botones de control flotante (Play / Pausa)
    const btnPlayPause = page.locator('#btnSingPlayPause');
    await expect(btnPlayPause).toBeVisible();
    await btnPlayPause.click(); // Iniciar reproducción

    // Verificar que el indicador de estado cambia
    const statusLabel = page.locator('#singerPitchNoteLabel');
    await expect(statusLabel).toContainText(/Escuchando tu voz|Canta|Base en reproducción/i);

    // Pausar
    await btnPlayPause.click();
  });

});
