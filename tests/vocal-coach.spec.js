import { test, expect } from '@playwright/test';
import { openKaraoke, playSinging } from './helpers/journeys.js';

/** Una canción con melodía de referencia, el micrófono (aquí un oscilador) encendido y sonando. */
async function openPack(page) {
  await openKaraoke(page, 'Stay With Me');
  await expect(page.locator('#pitchLaneCanvas')).toBeVisible({ timeout: 30_000 });
  await page.locator('#btnKaraokeMic').click();
  await expect(page.locator('#btnKaraokeMic')).toHaveText('Te oigo');
  await playSinging(page);
}

test.describe('Vocal Coach QA Extremo', () => {
  test.setTimeout(60000);
  test.beforeEach(async ({ page }) => {
    // Inject __IS_TESTING__ before the app loads
    await page.addInitScript(() => {
      window.__IS_TESTING__ = true;
    });
    
    // Abrir la app local
    await page.goto('/');
    await page.waitForLoadState('networkidle');
  });

  test('Mocking de Audio y Validación de Estado (Canvas)', async ({ page }) => {
    await openPack(page);
    // 3. El engine de VocalCoach y PitchLane arrancan, el mock de Oscillator también.
    // 4. El oscillator mock empieza en 440Hz (A4) y a los 2 segundos cambia a 523.25Hz (C5).
    // Esperamos 500ms para que se inicialice.
    await expect.poll(() => page.evaluate(() => window.__VOCAL_STATE__?.trailLength || 0)).toBeGreaterThan(0);

    // En los primeros 2 segundos, debe detectar in-tune o near-tune (dependiendo del target)
    // Extraemos el estado interno de __VOCAL_STATE__
    const state1 = await page.evaluate(() => window.__VOCAL_STATE__);
    
    // Verificamos que el engine está trackeando audio (trailLength > 0) y currentMidi (440Hz es MIDI 69)
    expect(state1).not.toBeNull();
    expect(state1.currentMidi).toBeGreaterThan(60); // 440Hz es A4 (MIDI 69)
    expect(state1.trailLength).toBeGreaterThan(0);

    // Esperar a que el oscillator cambie de tono (2 segundos + padding)
    await page.waitForTimeout(2000);

    const state2 = await page.evaluate(() => window.__VOCAL_STATE__);
    
    // Ahora debe ser 523.25Hz (C5 -> MIDI 72)
    expect(state2.currentMidi).toBeGreaterThan(70); 
    
    // Se confirma que el estado interno se expone y reacciona correctamente
  });

  test('Controlled audio: bounded trail and heap after 15 seconds', async ({ page }) => {
    test.setTimeout(120000); // Dar 2 minutos de timeout

    await openPack(page);

    // Monitorizar la RAM usada (JS heap size si está disponible, o asertar FPS)
    const getPerformanceInfo = async () => {
      return page.evaluate(() => {
        return {
          heap: window.performance?.memory?.usedJSHeapSize || 0,
          trail: window.__PITCH_LANE_INSTANCE__?.trail.length || 0
        };
      });
    };

    const initialStats = await getPerformanceInfo();
    
    // Dejar cantar simulado durante 15 segundos
    await page.waitForTimeout(15000);

    const finalStats = await getPerformanceInfo();
    expect(finalStats.trail).toBeGreaterThan(30);
    expect(finalStats.trail).toBeLessThanOrEqual(400);

    // El heap memory no debería inflarse masivamente (ej. +50MB) 
    // por culpa del bucle del Pitch Lane, ya que limitamos trail a 400 elementos y object pooling.
    if (finalStats.heap > 0 && initialStats.heap > 0) {
      const diffMB = (finalStats.heap - initialStats.heap) / 1024 / 1024;
      // Esperamos que no haya fugado más de 35MB (ajuste para GC en entornos CI headless)
      expect(diffMB).toBeLessThan(35);
    }
  });
});
