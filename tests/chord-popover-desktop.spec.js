import { test, expect } from '@playwright/test';

// La ficha del acorde en un ordenador: al lado de la letra, con el teclado y el ratón.
test.describe('Ficha del acorde en pantalla ancha', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, serviceWorkers: 'block' });

  let problems = [];
  test.beforeEach(async ({ page }) => {
    problems = [];
    page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
    page.on('pageerror', error => problems.push(error.message));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.discovery-song-card', { timeout: 20_000 });
    await page.evaluate(async () => {
      const { events } = await import('./src/core/EventBus.js');
      events.emit('ui:switchTab', 'player');
      events.emit('ui:loadLyricsSong', {
        title: 'Canción de prueba', artist: 'Tradicional', data: '',
        lyricsChords: `[Verse 1]\n${'[Bb]Mira, ya [Gm]viene el alba\nPor la [Cm]orilla del río, cantando [F7]sola\n'.repeat(14)}`,
      });
    });
    await page.waitForSelector('#lyricsBodyContent .chord-badge', { timeout: 10_000 });
  });

  test.afterEach(() => {
    expect(problems.filter(text => !/Failed to load resource|favicon|isExternalMethodAvailable/.test(text))).toEqual([]);
  });

  const open = async (page, index = 0) => {
    const badge = page.locator('#lyricsBodyContent .chord-badge[data-chord="Cm"]').nth(index);
    await badge.click();
    const card = page.locator('#chordPopoverCard');
    await expect(card).toHaveClass(/is-open/);
    return { badge, card };
  };

  test('se queda a un lado y no tapa ni el acorde ni su verso', async ({ page }) => {
    const { badge, card } = await open(page);
    await page.waitForTimeout(350);
    // La caja del verso ocupa todo el ancho: lo que cuenta es hasta dónde llega el texto.
    const line = await page.locator('.lyrics-line').nth(1).evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const { x, y, width, height } = range.getBoundingClientRect();
      const right = Math.max(...[...element.children].map(child => child.getBoundingClientRect().right));
      return { x, y, width: Math.min(width, right - x), height };
    });
    const [box, chord] = await Promise.all([card.boundingBox(), badge.boundingBox()]);
    const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(overlaps(box, chord)).toBe(false);
    expect(overlaps(box, line)).toBe(false);
    expect(box.x + box.width).toBeLessThanOrEqual(1280);
    expect(box.y + box.height).toBeLessThanOrEqual(800);
  });

  test('el piano se toca tecla a tecla y la ayuda cambia con el instrumento', async ({ page }) => {
    const { card } = await open(page);
    const hint = card.locator('.chord-card-hint');
    await expect(hint).toHaveText('Toca una cuerda para oírla');
    await card.locator('[data-popinst="piano"]').click();
    await expect(card.locator('[data-popinst="piano"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(hint).toHaveText('Toca una tecla para oírla');
    const keys = card.locator('.chord-interactive-key');
    expect(await keys.count()).toBeGreaterThan(12);
    // Las notas del acorde llevan su nombre encima: C, E♭ y G.
    expect(await card.locator('.piano-key-name').allTextContents()).toEqual(expect.arrayContaining(['C', 'G']));
    await keys.first().click();
    await card.locator('#btnAuditionPopoverChord').click();
    await expect(card).toBeVisible();
  });

  test('sigue abierta al mover la ficha y se cierra al seguir leyendo', async ({ page }) => {
    const { card } = await open(page);
    await card.locator('#popoverDiagramBox').click();
    await expect(card).toBeVisible();
    await page.mouse.move(300, 500);
    await page.mouse.wheel(0, 240);
    await expect(card).toHaveCount(0);
  });

  test('las flechas recorren las posiciones y el arpegio suena sin cerrar', async ({ page }) => {
    const { card } = await open(page);
    const positions = card.locator('[data-voicing]');
    expect(await positions.count()).toBeGreaterThan(1);
    await page.keyboard.press('ArrowRight');
    await expect(positions.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(positions.first()).toHaveAttribute('aria-pressed', 'true');
    await card.locator('#btnArpeggiatePopoverChord').click();
    await expect(card.locator('.is-ringing').first()).toBeVisible();
    await expect(card).toBeVisible();
  });

  test('Escape devuelve el foco al acorde y tocar otro acorde cambia la ficha', async ({ page }) => {
    const { badge, card } = await open(page);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(badge).toBeFocused();
    await open(page);
    await page.locator('#lyricsBodyContent .chord-badge[data-chord="Gm"]').first().click();
    await expect(card.locator('.chord-card-name')).toHaveText('Gm');
    await page.locator('.lyrics-section-header').first().click();
    await expect(card).toHaveCount(0);
  });
});
