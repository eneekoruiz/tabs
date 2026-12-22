import { expect } from '@playwright/test';

// Catalog resolution can include the local index and score initialization.
// Wait for the result of the user action instead of racing a fixed delay.
export async function waitForSong(page) {
  await expect(page.locator('.lyrics-chords-container')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.lyrics-song-title')).not.toHaveText('Selecciona una canción');
}

/** Busca una canción y la abre como lo haría cualquiera: escribir y tocar el primer resultado. */
export async function openSong(page, query, title = query) {
  await page.locator('#exploreSearchInput').fill(query);
  const card = page.locator('.song-card', { hasText: title instanceof RegExp ? title : new RegExp(title, 'i') }).locator('.btn-select-song').first();
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.click();
  await waitForSong(page);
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

export async function openTool(page, name) {
  if (!['metronome','tuner','dictionary','vocal'].includes(name)) {
    const advanced = page.locator('#toolsAdvanced');
    if (!(await advanced.evaluate(element => element.open))) await advanced.locator('summary').click();
  }
  await page.locator(`[data-tool="${name}"] [data-preview-action="open-full"]`).click();
}

export async function openToolCatalogAdvanced(page) {
  const advanced = page.locator('#toolsAdvanced');
  if (!(await advanced.evaluate(element => element.open))) await advanced.locator('summary').click();
}

/**
 * Pasa a la pantalla de cantar. La app mide la canción con LRCLIB si hay conexión: sin cortarla, los
 * tiempos dependerían de que la máquina que prueba tenga internet.
 */
export async function openSinging(page) {
  await page.route('https://lrclib.net/**', route => route.abort());
  await page.locator('#btnPlaySingToggle').click();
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

export async function openSingSettings(page) {
  await page.locator('#btnSingSettings').click();
  await expect(page.getByRole('dialog', { name: 'Ajustes de canto' })).toBeVisible();
}

/** Lo que suena: la banda o la grabación, según la base elegida. */
export async function openSingMusic(page) {
  await page.locator('#btnSingMusic').click();
  await expect(page.locator('#singMusic')).toBeVisible();
}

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
