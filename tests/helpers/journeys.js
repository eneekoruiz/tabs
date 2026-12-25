import { expect } from '@playwright/test';

// Catalog resolution can include the local index and score initialization.
// Wait for the result of the user action instead of racing a fixed delay.
export async function waitForSong(page) {
  await expect(page.locator('.lyrics-chords-container')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.lyrics-song-title')).not.toHaveText('Selecciona una canción');
}

/** Abre la app y espera a que se pueda usar: el cancionero está en pantalla. */
export async function openApp(page, { internet = false, path = '/' } = {}) {
  if (!internet) await blockInternet(page);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#explore-view-container .song-row').first()).toBeVisible({ timeout: 30_000 });
}

/** Abre una canción que no está en el cancionero, con los datos que haga falta probar. */
export async function showSong(page, song) {
  await page.evaluate(async data => { (await import('/src/ui/OpenSong.js')).showSong(data); }, { id: 'prueba', title: 'Canción de prueba', artist: 'Tradicional', tempo: 100, ...song });
  await waitForSong(page);
}

/** Va a una pestaña de la barra de abajo: explore (Canciones), library (Listas), tools o settings. */
export async function openTab(page, tab) {
  await page.locator(`#bottom-nav-container [data-tab="${tab}"]`).click();
}

/** La app no depende de internet: sin esto, lo que se ve dependería de si la máquina que prueba lo tiene. */
export async function blockInternet(page) {
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname) && url.protocol.startsWith('http'), route => route.abort());
}

/** Busca una canción y la abre como lo haría cualquiera: escribir y tocar el primer resultado. */
export async function openSong(page, query, title = query) {
  await page.locator('#exploreSearchInput').fill(query);
  const row = page.locator('#explore-view-container .song-row', { hasText: title instanceof RegExp ? title : new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).locator('.song-row-open').first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.click();
  await waitForSong(page);
}

/** Abre una canción de la biblioteca que solo trae la letra. @returns lo que la biblioteca sabe de ella */
export async function openLyricsOnly(page) {
  const song = await page.evaluate(async () => {
    const { library } = await import('/src/data/Library.js');
    for (let i = 0; i < library.size; i++) {
      const { title, artist, chords, hasLyrics, tempo } = library.at(i);
      if (hasLyrics && !chords && !tempo) return { title, artist, sheet: (await library.sheet(library.at(i))).sheet };
    }
    return null;
  });
  await page.locator('#exploreSearchInput').fill(`${song.title} ${song.artist}`);
  const row = page.locator('.song-row').filter({ has: page.getByText(song.title, { exact: true }) }).filter({ hasText: song.artist }).first();
  await expect(row).toContainText('solo letra');
  await row.locator('.song-row-open').click();
  await waitForSong(page);
  await expect(page.locator('.lyrics-song-title')).toHaveText(song.title);
  return song;
}

/** Una canción de la lista «Para cantar». @param {'recorded'|'video'|'melody'} kind */
export async function openKaraoke(page, title, kind = 'recorded') {
  const songs = page.locator('#explore-view-container');
  await songs.locator('[data-place*="karaoke"]').click();
  await expect(songs.getByRole('heading', { name: 'Para cantar' })).toBeVisible();
  await choose(page, 'karaokeKind', kind);
  await page.locator('#karaokeSearch').fill(title);
  await songs.locator('[data-screen="page"] .song-row', { hasText: title }).locator('.song-row-open').first().click();
}

/** Elige una opción de un grupo de segmentos (los radios están ocultos bajo su etiqueta). */
export async function choose(page, group, value) {
  await page.locator(`label:has(> input[name="${group}"][value="${value}"])`).click();
  await expect(page.locator(`input[name="${group}"][value="${value}"]`)).toBeChecked();
}

export async function openSongOptions(page, { advanced = false } = {}) {
  await waitForSong(page);
  await page.locator('#btnMoreOptions').click();
  await expect(page.locator('#lyricsToolsBottomSheetOverlay')).toBeVisible();
  if (advanced) {
    const details = page.locator('.song-advanced-options');
    if (!(await details.evaluate(element => element.open))) await details.locator('summary').click();
  }
}

/** Abre una herramienta desde su pestaña y espera a que esté pintada. Devuelve el sitio donde está. */
export async function openTool(page, name) {
  await openTab(page, 'tools');
  await page.locator(`#tools-view-container [data-tool="${name}"]`).click();
  // «Mi progreso» sale en una ventana; las demás, en su pantalla.
  const host = name === 'analytics' ? page.locator('.tc-sheet-overlay') : page.locator('#tools-view-container .tool-host');
  await expect(host.locator('> *').first()).toBeVisible({ timeout: 15_000 });
  return host;
}

/**
 * Pasa a la pantalla de cantar. La app mide la canción con LRCLIB si hay conexión: sin cortarla, los
 * tiempos dependerían de que la máquina que prueba tenga internet.
 */
export async function openSinging(page) {
  await page.route('https://lrclib.net/**', route => route.abort());
  await page.locator('#btnModeSing').click();
  await expect(page.locator('#singStageWorkspace')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__?.backing.loading)).toBe(false);
}

/** Pone la banda. Los instrumentos se cargan solos por detrás; el play espera a que estén. */
export async function useBand(page) {
  await choose(page, 'singBase', 'band');
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled();
}

/** Da al play y espera a que suene de verdad: la primera vez hay que descomprimir los instrumentos. */
export async function playSinging(page) {
  await page.locator('#btnSingPlayPause').click();
  await expect(page.locator('#btnSingPlayPause')).toHaveAttribute('data-state', 'playing', { timeout: 45_000 });
}

export async function pauseSinging(page) {
  await page.locator('#btnSingPlayPause').click();
  await expect(page.locator('#btnSingPlayPause')).toHaveAttribute('data-state', 'paused');
}

export async function openSingSettings(page, panel = 'voice') {
  await page.locator('#btnSingSettings').click();
  await expect(page.locator('#singSettings')).toBeVisible();
  await choose(page, 'singPanel', panel);
}

/** Lo que suena: la banda o la grabación, según la base elegida. */
export const openSingMusic = page => openSingSettings(page, 'music');
/** De dónde salen la letra y las notas, y sus tiempos. */
export const openSingLyrics = page => openSingSettings(page, 'lyrics');

export async function seekKaraoke(page, seconds) {
  const range = page.locator('#karaokeSeek');
  await expect(range).toBeEnabled();
  await range.evaluate((element, value) => {
    element.value = String(value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, seconds);
  // También con el teclado.
  await range.focus(); await range.press('ArrowRight'); await range.press('ArrowLeft');
  await expect(range).toHaveValue(String(seconds));
}
