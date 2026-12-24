// La pantalla de una canción como la usa quien toca: el menú, los avisos, la voz, el
// pedal, los dos dedos para agrandar la letra, el repertorio y la copia de seguridad.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { choose, openSongOptions } from './helpers/journeys.js';

test.use({ serviceWorkers: 'block' });
test.setTimeout(60_000);

const VERSES = `[Verse 1]\n${'[Cmaj7]Cada verso de la [G7]prueba sigue [Am]despacio\nhasta que la [D/F#]página termina\n'.repeat(24)}`;
let errors;

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', error => errors.push(error.message));
});
test.afterEach(() => { expect(errors).toEqual([]); });

async function loadSong(page, song = {}) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.song-row').first().waitFor({ timeout: 30_000 });
  await page.evaluate(async song => {
    const { events } = await import('/src/core/EventBus.js');
    events.emit('ui:switchTab', 'player');
    events.emit('ui:loadLyricsSong', song);
  }, { id: 'prueba', title: 'Canción de prueba', artist: 'Tradicional', tempo: 100, lyricsChords: VERSES, ...song });
  await expect(page.locator('#lyricsBodyContent .chord-badge').first()).toBeVisible();
}

const scrollTop = page => page.locator('#score-viewport').evaluate(element => element.scrollTop);
const firstChords = (page, count = 4) => page.locator('#lyricsBodyContent .chord-badge').evaluateAll((nodes, count) => nodes.slice(0, count).map(node => node.textContent), count);

test.describe('en el móvil', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('el menú es una ventana: lo de detrás no se toca y se cierra fuera, arrastrando o con Escape', async ({ page }) => {
    await loadSong(page);
    const menu = page.locator('#lyricsToolsBottomSheetOverlay');
    const reachable = () => page.evaluate(() => [...document.body.children].filter(node => !node.inert && !node.matches('script, style, link, #toast-container, .tc-sheet-overlay')).length);

    await openSongOptions(page);
    await expect(menu.getByRole('dialog', { name: 'Canción de prueba' })).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('#btnMoreOptions')).toHaveAttribute('aria-expanded', 'true');
    expect(await reachable()).toBe(0);
    await page.waitForTimeout(350);
    expect((await new AxeBuilder({ page }).include('#lyricsToolsBottomSheetOverlay').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);

    // Tocar fuera.
    await page.mouse.click(195, 12);
    await expect(menu).toHaveCount(0);
    await expect(page.locator('#btnMoreOptions')).toBeFocused();
    expect(await reachable()).toBeGreaterThan(0);

    // Arrastrar poco la devuelve a su sitio; del todo, la cierra.
    await openSongOptions(page);
    await page.waitForTimeout(350);
    const drag = async distance => {
      const head = await menu.locator('.tc-sheet-titles').boundingBox();
      const [x, y] = [head.x + 40, head.y + head.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + distance / 2, { steps: 6 });
      await page.waitForTimeout(120);
      await page.mouse.move(x, y + distance, { steps: 6 });
      await page.mouse.up();
    };
    await drag(24);
    await expect(menu).toBeVisible();
    await drag(190);
    await expect(menu).toHaveCount(0);

    await openSongOptions(page);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  });

  test('dos dedos agrandan la letra y cada acorde sigue sobre su sílaba', async ({ page }) => {
    await loadSong(page);
    const pinch = (from, to) => page.evaluate(({ from, to }) => {
      const line = document.querySelectorAll('#lyricsBodyContent .lyrics-line')[2];
      const y = line.getBoundingClientRect().top + 20;
      const touches = gap => [1, 2].map(id => new Touch({ identifier: id, target: line, clientX: 195 + (id === 1 ? -gap : gap) / 2, clientY: y }));
      const send = (type, list) => line.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: list, targetTouches: list, changedTouches: list }));
      send('touchstart', touches(from));
      send('touchmove', touches((from + to) / 2));
      send('touchmove', touches(to));
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => { send('touchend', []); resolve(); })));
    }, { from, to });
    const size = () => page.locator('.lyrics-content-body').evaluate(element => parseFloat(getComputedStyle(element).fontSize));
    const drift = () => page.locator('#lyricsBodyContent .lyrics-chord-word-pair').evaluateAll(pairs => Math.max(...pairs.slice(0, 20).map(pair => Math.abs(pair.querySelector('.chord-badge').getBoundingClientRect().left - pair.querySelector('.lyrics-word').getBoundingClientRect().left))));
    const before = await size();
    const apart = await drift();
    await pinch(120, 180);
    expect(await size()).toBeGreaterThan(before * 1.35);
    expect(Math.abs(await drift() - apart)).toBeLessThan(4);
    await openSongOptions(page);
    await expect(page.locator('#lblFontScalePercent')).toHaveText('150%');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test('«Acordes fáciles» y «Solo la letra» cambian la canción al momento', async ({ page }) => {
  await loadSong(page);
  expect(await firstChords(page)).toEqual(['Cmaj7', 'G7', 'Am', 'D/F#']);
  await openSongOptions(page);
  const easy = page.locator('#btnToggleSimplified');
  await easy.click();
  await expect(easy).toHaveAttribute('aria-checked', 'true');
  expect(await firstChords(page)).toEqual(['C', 'G', 'Am', 'D']);
  await easy.click();
  expect(await firstChords(page)).toEqual(['Cmaj7', 'G7', 'Am', 'D/F#']);

  const plain = page.locator('#btnToggleHideChords');
  await plain.click();
  await expect(plain).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#lyricsBodyContent .chord-badge')).toHaveCount(0);
  await expect(page.locator('#lyricsBodyContent')).toContainText('Cada verso de la prueba sigue despacio');
  await plain.click();
  await expect(page.locator('#lyricsBodyContent .chord-badge').first()).toBeVisible();
});

test('la cejilla propuesta se pone con un toque y el tono que suena no cambia', async ({ page }) => {
  await loadSong(page, { lyricsChords: `[Verse]\n${'[Bb]Una [Eb]canción con [F]cejillas [Gm]siempre\n'.repeat(6)}` });
  const key = await page.locator('.lyrics-song-key').textContent();
  await openSongOptions(page);
  const tip = page.locator('#btnEasyCapo');
  await expect(tip).toContainText('Con la cejilla en el 3');
  await tip.click();
  await expect(page.locator('#lblSongCapo')).toHaveText('3');
  await expect(tip).toBeHidden();
  expect(await firstChords(page)).toEqual(['G', 'C', 'D', 'Em']);
  await expect(page.locator('.lyrics-song-key')).toHaveText(key);
});

test('los avisos se deshacen, se apartan con el dedo y no se amontonan', async ({ page }) => {
  await loadSong(page);
  const show = (...args) => page.evaluate(async args => {
    const { toast } = await import('/src/ui/Toast.js');
    const [message, type, options] = args;
    toast.show(message, type, options?.undo ? { ...options, action: { label: 'Deshacer', onClick: () => { window.__undone = (window.__undone || 0) + 1; } } } : options);
  }, args);
  const toasts = page.locator('.toast:not(.is-leaving)');

  await show('🗑️ Canción borrada', 'info', { undo: true });
  await expect(toasts.locator('.toast-message')).toHaveText('Canción borrada');
  await toasts.getByRole('button', { name: 'Deshacer' }).click();
  expect(await page.evaluate(() => window.__undone)).toBe(1);
  await expect(toasts).toHaveCount(0);

  // El mismo proceso ocupa un solo sitio, y como mucho se ven dos.
  await show('Preparando la copia…', 'info', { id: 'copia' });
  await show('Copia guardada', 'success', { id: 'copia' });
  await expect(toasts).toHaveCount(1);
  await show('Uno'); await show('Dos'); await show('Tres');
  await expect(toasts).toHaveCount(2);
  await expect(toasts.last()).toContainText('Tres');

  // Un error se anuncia de inmediato y se queda aunque lleguen otros.
  await show('No se ha podido guardar', 'error');
  await expect(page.locator('[data-live="assertive"]')).toHaveText('No se ha podido guardar');
  await show('Cuatro'); await show('Cinco');
  await expect(toasts.filter({ hasText: 'No se ha podido guardar' })).toHaveCount(1);

  const message = toasts.last().locator('.toast-message');
  const box = await message.boundingBox();
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(toasts).toHaveCount(1);
});

test('un aviso se puede tocar con una ventana abierta y se lee bien en los tres temas', async ({ page }) => {
  await loadSong(page);
  await openSongOptions(page);
  for (const theme of ['ivory', 'charcoal', 'amber']) {
    await page.evaluate(async theme => {
      document.body.className = `theme-${theme}`;
      const { toast } = await import('/src/ui/Toast.js');
      toast.clear();
      toast.show(`Guardada con el tema ${theme}`, 'success', { action: { label: 'Ver', onClick: () => { window.__seen = theme; } } });
    }, theme);
    const notice = page.locator('.toast', { hasText: `tema ${theme}` });
    await expect(notice).toHaveClass(/toast-visible/);
    await page.waitForTimeout(300);
    expect((await new AxeBuilder({ page }).include('#toast-container').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, theme).toEqual([]);
    await notice.getByRole('button', { name: 'Ver' }).click();
    expect(await page.evaluate(() => window.__seen)).toBe(theme);
  }
});

test('las órdenes de voz mueven la canción y un verso cantado no', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = class { constructor() { window.__voice = this; } start() {} stop() {} };
    window.webkitSpeechRecognition = window.SpeechRecognition;
  });
  await loadSong(page);
  await openSongOptions(page, { advanced: true });
  await page.locator('#btnToggleLiveListen').click();
  await expect(page.locator('.toast', { hasText: 'Te escucho' })).toBeVisible();
  const say = text => page.evaluate(text => window.__voice.onresult({ results: [[{ transcript: text }]] }), text);

  const scroll = page.locator('#btnBottomToggleAutoScroll');
  await say('toca');
  await expect(scroll).toHaveAttribute('aria-pressed', 'true');
  await say('para siempre te querré');
  await expect(scroll).toHaveAttribute('aria-pressed', 'true');
  await say('más rápido');
  await expect(page.locator('#lblBottomScrollSpeed')).toHaveText('1,1×');
  await say('para');
  await expect(scroll).toHaveAttribute('aria-pressed', 'false');
  await say('sube el tono');
  // En re bemol, con sus bemoles.
  expect((await firstChords(page, 1))[0]).toBe('Dbmaj7');
  await say('metrónomo');
  await expect(page.locator('#btnBottomMetronomePlay')).toHaveAttribute('aria-pressed', 'true');
  await say('quita el metrónomo');
  await expect(page.locator('#btnBottomMetronomePlay')).toHaveAttribute('aria-pressed', 'false');

  await openSongOptions(page, { advanced: true });
  await expect(page.locator('#btnToggleLiveListen')).toContainText('Dejar de escuchar');
  await page.locator('#btnToggleLiveListen').click();
  await expect(page.locator('.toast', { hasText: 'Ya no escucho' })).toBeVisible();
});

test('un pedal pasa páginas, también en el atril, y escribir no mueve nada', async ({ page }) => {
  await loadSong(page);
  const height = await page.locator('#score-viewport').evaluate(element => element.clientHeight);
  await page.keyboard.press('PageDown');
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(height * 0.6);
  const first = await scrollTop(page);
  expect(first).toBeLessThan(height); // quedan a la vista las últimas líneas de antes
  await page.keyboard.press('PageUp');
  await expect.poll(() => scrollTop(page)).toBeLessThan(4);

  await page.keyboard.press('g');
  await expect(page.locator('body')).toHaveClass(/is-stage/);
  await page.waitForTimeout(400); // que termine de ponerse a pantalla completa
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(100);
  await page.keyboard.press('Home');
  await expect.poll(() => scrollTop(page)).toBeLessThan(4);
  // Con el scroll en marcha, arriba y abajo cambian su velocidad.
  await page.keyboard.press('Enter');
  await expect(page.locator('#btnBottomToggleAutoScroll')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#lblBottomScrollSpeed')).toHaveText('1,1×');
  await page.keyboard.press(' ');
  await expect(page.locator('#btnBottomToggleAutoScroll')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).not.toHaveClass(/is-stage/);

  await page.locator('#btnBackToExplore').click();
  await page.locator('#exploreSearchInput').pressSequentially('gnm ');
  await expect(page.locator('#exploreSearchInput')).toHaveValue('gnm ');
  await expect(page.locator('body')).not.toHaveClass(/is-stage/);
});

test('a 1× la letra dura lo que la canción y la velocidad no pasa a la siguiente', async ({ page }) => {
  await loadSong(page);
  const scroll = page.locator('#btnBottomToggleAutoScroll');
  // Lo que se ve moverse: la posición del scroll más el desplazamiento de menos de un píxel.
  const measure = async () => {
    await scroll.click();
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(1);
    const speed = await page.evaluate(() => new Promise(resolve => {
      const viewport = document.getElementById('score-viewport');
      const lyrics = document.getElementById('lyricsBodyContent');
      const position = () => viewport.scrollTop - new DOMMatrix(getComputedStyle(lyrics).transform).f;
      const [from, time] = [position(), performance.now()];
      setTimeout(() => resolve((position() - from) / ((performance.now() - time) / 1000)), 2500);
    }));
    await scroll.click();
    return speed;
  };
  const expected = await page.evaluate(async ({ lyricsChords, tempo }) => {
    const { buildPlayAlong } = await import('/src/playalong/PlayAlongModel.js');
    const seconds = buildPlayAlong({ title: 'Canción de prueba', artist: 'Tradicional', tempo, lyricsChords }).durationSeconds;
    return document.getElementById('lyricsBodyContent').offsetHeight / seconds;
  }, { lyricsChords: VERSES, tempo: 100 });
  const normal = await measure();
  expect(normal).toBeGreaterThan(expected * 0.7);
  expect(normal).toBeLessThan(expected * 1.2);

  await openSongOptions(page);
  for (let i = 0; i < 5; i += 1) await page.locator('#btnAutoScrollDecr').click();
  await expect(page.locator('#lblAutoScrollPercent')).toHaveText('0,5×');
  await page.locator('#btnCloseToolsSheet').click();
  const slow = await measure();
  expect(slow).toBeGreaterThan(normal * 0.3);
  expect(slow).toBeLessThan(normal * 0.7);

  await page.evaluate(async lyricsChords => {
    const { events } = await import('/src/core/EventBus.js');
    events.emit('ui:loadLyricsSong', { id: 'otra', title: 'Otra canción', artist: 'Tradicional', tempo: 90, lyricsChords });
  }, VERSES);
  await expect(page.locator('.lyrics-song-title')).toContainText('Otra canción');
  await expect(page.locator('#lblBottomScrollSpeed')).toHaveText('1×');
});

test('el repertorio pasa de canción con el pedal y avisa al llegar al final', async ({ page }) => {
  await loadSong(page);
  await page.evaluate(async lyricsChords => {
    const { db } = await import('/src/data/Database.js');
    const { setlistManager } = await import('/src/data/SetlistManager.js');
    const ids = [];
    for (const title of ['Primera del ensayo', 'Segunda del ensayo']) ids.push(await db.saveSong({ title, artist: 'Tradicional', lyricsChords }));
    const setlist = await setlistManager.createSetlist('Ensayo', ids, { silent: true });
    setlistManager.setActiveSetlist(setlist?.id ?? setlist, 0);
    await setlistManager.openSong(0);
  }, VERSES);
  await expect(page.locator('.lyrics-song-title')).toContainText('Primera del ensayo');
  await page.keyboard.press('n');
  await expect(page.locator('.lyrics-song-title')).toContainText('Segunda del ensayo');
  await page.keyboard.press('n');
  await expect(page.locator('.toast', { hasText: 'Fin del repertorio' })).toBeVisible();
  await expect(page.locator('.lyrics-song-title')).toContainText('Segunda del ensayo');
});

test('la copia de seguridad devuelve canciones, repertorios, práctica y ajustes', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.song-row').first().waitFor({ timeout: 30_000 });
  await page.locator('.nav-tab-btn[data-tab="settings"]').click();
  await choose(page, 'settingsTheme', 'amber');
  const result = await page.evaluate(async lyricsChords => {
    const { db } = await import('/src/data/Database.js');
    const { setlistManager } = await import('/src/data/SetlistManager.js');
    const { practiceTrackerService: practice } = await import('/src/data/PracticeTrackerService.js');
    const { backupSyncEngine: backup } = await import('/src/data/BackupSyncEngine.js');
    const id = await db.saveSong({ title: 'Mi canción', artist: 'Yo', lyricsChords });
    const created = await setlistManager.createSetlist('Fogata', [id], { silent: true });
    const setlistId = created?.id ?? created;
    practice.importData({ version: 2, days: { '2026-02-01': 1800 }, songs: {} });

    let file;
    const original = backup._triggerDownload;
    backup._triggerDownload = blob => { file = blob; };
    const saved = await backup.exportFullBackup();
    backup._triggerDownload = original;

    // Como en un móvil nuevo.
    await setlistManager.deleteSetlist(setlistId);
    await db.deleteSong(id);
    practice.practice = { days: {}, songs: {} };
    localStorage.setItem('app_visual_theme', 'paper');
    const restored = await backup.importFullBackup(file);
    const lists = await setlistManager.loadAllSetlists();
    const list = lists.find(item => item.name === 'Fogata');
    return { saved: saved.success, restored: restored.success, song: (await db.getSong(id))?.title, listed: list?.songIds, id,
      seconds: practice.practice.days['2026-02-01'], theme: localStorage.getItem('app_visual_theme') };
  }, VERSES);
  expect(result).toMatchObject({ saved: true, restored: true, song: 'Mi canción', seconds: 1800, theme: 'amber' });
  expect(result.listed).toEqual([result.id]);
});
