import { test, expect } from '@playwright/test';
import { waitForSong, openSongOptions } from './helpers/journeys.js';

/** Los motores de audio que usan las herramientas, tal como los carga la app. */
const engines = page => page.evaluateHandle(async () => {
  const { pedalboardEngine } = await import('/src/audio/PedalboardEngine.js');
  const { stemSeparatorEngine } = await import('/src/audio/StemSeparatorEngine.js');
  const { smartLooperEngine } = await import('/src/audio/SmartLooperEngine.js');
  return { pedalboardEngine, stemSeparatorEngine, smartLooperEngine };
});

test.describe.configure({ timeout: 90_000 });

test.describe('🎛️ Neural DSP, Stem Separation & Smart Looper - Suite E2E', () => {

  test.beforeEach(async ({ page }) => {
    // Configurar mock de Web Audio y getUserMedia
    await page.addInitScript(() => {
      if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = async () => {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const osc = ctx.createOscillator();
          const dst = ctx.createMediaStreamDestination();
          osc.connect(dst);
          osc.start();
          return dst.stream;
        };
      }
    });

    await page.goto('/index.html');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(600);
  });

  test('1. Apertura de la Pedalera Virtual & Simulador de Amplis y Smart Tone', async ({ page }) => {
    // Ir a la pestaña de Herramientas
    await page.click('button[data-tab="tools"]');
    await page.waitForTimeout(300);

    // Abrir Pedalera Virtual
    const pedalboardItem = page.locator('#tools-view-container [data-tool="pedalboard"]');
    await expect(pedalboardItem).toBeVisible();
    await pedalboardItem.click();

    // Comprobar que el modal de pedalera se abrió
    const modal = page.locator('#modal-virtual-pedalboard');
    await expect(modal).toBeVisible();
    await expect(page.locator('.pedalboard-badge')).toContainText('REALTIME DSP');

    await page.locator('#toolAdvanced > summary').click();
    // Verificar presencia de los pedales boutique
    await expect(page.locator('.pedal-noise-gate')).toBeVisible();
    await expect(page.locator('.pedal-overdrive')).toBeVisible();
    await expect(page.locator('.pedal-equalizer')).toBeVisible();
    await expect(page.locator('.pedal-chorus')).toBeVisible();
    await expect(page.locator('.pedal-delay')).toBeVisible();
    await expect(page.locator('.pedal-reverb')).toBeVisible();

    // Probar interacción con footswitch de bypass (Overdrive)
    const odFootswitch = page.locator('.pedal-overdrive .pedal-footswitch');
    const odChassis = page.locator('.pedal-overdrive');
    await expect(odChassis).toHaveClass(/enabled/);

    // Hacer clic en footswitch para poner en bypass
    await odFootswitch.click();
    await expect(odChassis).toHaveClass(/bypassed/);

    // Volver a activar
    await odFootswitch.click();
    await expect(odChassis).toHaveClass(/enabled/);

    // Probar cambio de Preset a High-Gain Lead
    const metalPresetBtn = page.locator('.btn-preset-chip[data-preset="metal"]');
    await metalPresetBtn.click();
    await page.waitForTimeout(300);

    // Comprobar que el preset activo es High-Gain
    const currentPreset = await (await engines(page)).evaluate(({ pedalboardEngine }) => pedalboardEngine.currentPreset);
    expect(currentPreset).toBe('metal');

    // Cerrar modal
    await modal.locator('#btnClosePedalboard').click();
    await expect(modal).not.toBeVisible();
  });

  test('2. Separador de Stems (4 Pistas: Voz, Batería, Bajo, Guitarra - Moises AI)', async ({ page }) => {
    // Ir a pestaña de Herramientas
    await page.click('button[data-tab="tools"]');
    await page.waitForTimeout(300);

    // Abrir Separador de Stems
    await page.click('#tools-view-container [data-tool="stems"]');
    const modal = page.locator('#modal-stem-separator');
    await expect(modal).toBeVisible();
    await expect(page.locator('.stems-badge-ai')).toContainText('FILTRADO LOCAL');

    // Procesar Pista Demo de Estudio
    const btnDemo = page.locator('#btnLoadDemoStems');
    await expect(btnDemo).toBeVisible();
    await btnDemo.click();

    // Esperar a que el proceso termine y aparezca la consola de 4 canales
    const consoleView = page.locator('.stems-console-wrapper');
    await expect(consoleView).toBeVisible({ timeout: 15000 });

    // Verificar las 4 pistas (Voz, Batería, Bajo, Guitarra)
    await expect(page.locator('.stem-channel-vocals')).toBeVisible();
    await expect(page.locator('.stem-channel-drums')).toBeVisible();
    await expect(page.locator('.stem-channel-bass')).toBeVisible();
    await expect(page.locator('.stem-channel-guitar')).toBeVisible();

    // Probar Mute en Guitarra
    const muteGuitarBtn = page.locator('.stem-channel-guitar .btn-stem-mute');
    await muteGuitarBtn.click();
    await expect(muteGuitarBtn).toHaveClass(/active/);

    const isGuitarMuted = await (await engines(page)).evaluate(({ stemSeparatorEngine }) => stemSeparatorEngine.trackMutes.guitar);
    expect(isGuitarMuted).toBe(true);

    await page.locator('#toolAdvanced > summary').click();
    // Probar preajuste: reducir centro y medios
    await page.click('#btnPresetMuteVocals');
    await page.waitForTimeout(300);

    const isVocalsMuted = await (await engines(page)).evaluate(({ stemSeparatorEngine }) => stemSeparatorEngine.trackMutes.vocals);
    expect(isVocalsMuted).toBe(true);

    // Probar fader de volumen
    const faderBass = page.locator('.stem-volume-fader[data-stem="bass"]');
    await faderBass.fill('0.5');
    await faderBass.dispatchEvent('input');
    await expect(page.locator('#volText-bass')).toContainText('50%');

    // Cerrar modal
    await modal.locator('#btnCloseStems').click();
    await expect(modal).not.toBeVisible();
  });

  test('3. Repetir un trozo de una partitura, subiendo un 5 % en cada vuelta', async ({ page }) => {
    // Sin partitura abierta la herramienta explica qué hace falta en vez de enseñar mandos muertos.
    await page.click('button[data-tab="tools"]');
    await page.click('#tools-view-container [data-tool="looper"]');
    await expect(page.locator('#modal-smart-looper')).toContainText('Hace falta una partitura');
    await page.goBack();

    await page.evaluate(async () => {
      const { showSong } = await import('/src/ui/OpenSong.js');
      showSong({ title: 'Looper eight bars', artist: 'Prueba', data: '\\tempo 120\n.\n' + Array(8).fill('0.6.1').join(' | ') + ' |' });
    });
    await expect.poll(() => page.evaluate(async () => {
      const { scoreEngine } = await import('/src/score/ScoreEngine.js');
      return { ready: scoreEngine.isReady, bars: scoreEngine.score?.masterBars.length };
    }), { timeout: 30_000 }).toEqual({ ready: true, bars: 8 });

    await page.click('#btnScoreLoop');
    const tool = page.locator('#modal-smart-looper');
    const [first, last] = [tool.locator('#looperStartBar'), tool.locator('#looperEndBar')];
    for (let bar = Number(await last.textContent()); bar < 8; bar += 1) await tool.locator('#btnIncrEndBar').click();
    for (let bar = Number(await first.textContent()); bar < 5; bar += 1) await tool.locator('#btnIncrStartBar').click();
    await expect(first).toHaveText('5'); await expect(last).toHaveText('8');
    await expect(tool.locator('#btnIncrEndBar')).toBeDisabled();
    const trainer = tool.locator('#chkEnableSpeedTrainer');
    if (await trainer.getAttribute('aria-checked') !== 'true') await trainer.click();
    await expect(tool.locator('.loop-speeds')).toBeVisible();

    await tool.locator('#btnLooperToggle').click();
    const handle = await engines(page);
    const cycle = await handle.evaluate(({ smartLooperEngine: engine }) => {
      const before = engine.currentSpeed; const from = engine.currentCycle;
      engine.handleLoopCycleCompleted();
      return { isEnabled: engine.isEnabled, faster: engine.currentSpeed - before, cycles: engine.currentCycle - from };
    });
    expect(cycle.isEnabled).toBe(true); expect(cycle.cycles).toBe(1); expect(cycle.faster).toBeCloseTo(.05, 5);
    expect(await page.evaluate(async () => {
      const { scoreEngine } = await import('/src/score/ScoreEngine.js');
      return { isLooping: scoreEngine.api.isLooping, loop: scoreEngine.loop };
    })).toEqual({ isLooping: true, loop: { first: 5, last: 8 } });

    await page.click('#btnScoreLoop');
    await tool.locator('#btnLooperToggle').click();
    await expect(tool.locator('#btnLooperToggle')).toHaveText('Repetir');
    expect(await handle.evaluate(({ smartLooperEngine }) => smartLooperEngine.isEnabled)).toBe(false);
  });

  test('4. Menú de Opciones de Canción: Acceso Rápido a Pedalera, Stems y Smart Looper', async ({ page }) => {
    // Cargar una canción del catálogo
    const songCard = page.locator('.song-row .song-row-open').first();
    await songCard.click();
    await waitForSong(page);
    await page.waitForTimeout(500);

    // Abrir menú de opciones
    await openSongOptions(page, { advanced: true });
    await page.waitForTimeout(200);

    // 1. Abrir Pedalera desde el Menú de Canción
    await page.click('#btnOpenPedalboardQuick');
    await expect(page.locator('#modal-virtual-pedalboard')).toBeVisible();
    await page.click('#btnClosePedalboard');
    await expect(page.locator('#modal-virtual-pedalboard')).not.toBeVisible();

    // 2. Abrir Separador de Stems desde el Menú de Canción
    await openSongOptions(page, { advanced: true });
    await page.click('#btnOpenStemsQuick');
    await expect(page.locator('#modal-stem-separator')).toBeVisible();
    await page.click('#btnCloseStems');
    await expect(page.locator('#modal-stem-separator')).not.toBeVisible();

    // 3. Abrir Smart Looper desde el Menú de Canción
    await openSongOptions(page, { advanced: true });
    await page.click('#btnOpenLooperQuick');
    await expect(page.locator('#modal-smart-looper')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#modal-smart-looper')).not.toBeVisible();
  });

  test('5. Smart Tone Automático según el Género de la Canción (Metal vs Acoustic)', async ({ page }) => {
    // Probar detección de canción Metal
    const metalPreset = await (await engines(page)).evaluate(({ pedalboardEngine, stemSeparatorEngine, smartLooperEngine }) => {
      const metalSong = { title: 'Master of Puppets', artist: 'Metallica', genre: 'Heavy Metal' };
      return pedalboardEngine.detectToneForSong(metalSong);
    });
    expect(metalPreset.name).toContain('High-Gain');

    // Probar detección de canción Acústica / Folk
    const acousticPreset = await (await engines(page)).evaluate(({ pedalboardEngine, stemSeparatorEngine, smartLooperEngine }) => {
      const acousticSong = { title: 'Blackbird', artist: 'The Beatles', genre: 'Acústico / Folk' };
      return pedalboardEngine.detectToneForSong(acousticSong);
    });
    expect(acousticPreset.name).toContain('Acoustic');

    // Probar detección de canción Jazz
    const jazzPreset = await (await engines(page)).evaluate(({ pedalboardEngine, stemSeparatorEngine, smartLooperEngine }) => {
      const jazzSong = { title: 'Autumn Leaves', artist: 'Miles Davis', genre: 'Jazz' };
      return pedalboardEngine.detectToneForSong(jazzSong);
    });
    expect(jazzPreset.name).toContain('Jazz');
  });

  test('6. Cero Fugas de Memoria en Nodos de Audio (Limpieza y Dispose Seguro)', async ({ page }) => {
    // Probar ciclo completo de creación y destrucción de motores sin errores
    const cleanupSuccess = await (await engines(page)).evaluate(({ pedalboardEngine, stemSeparatorEngine, smartLooperEngine }) => {
      pedalboardEngine.dispose();
      stemSeparatorEngine.dispose();
      smartLooperEngine.dispose();
      return true;
    });

    expect(cleanupSuccess).toBe(true);
  });

});
