import { test, expect } from '@playwright/test';
import { waitForSong, openSongOptions } from './helpers/journeys.js';

test.describe.configure({ timeout: 90_000 });

test.describe('⚡ Control MIDI en directo', () => {
  let consoleErrors = [];

  test.beforeEach(async ({ page }) => {
    consoleErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.addInitScript(() => {
      // Mock de Web Audio, WebRTC y Web MIDI API
      class MockAudioContext {
        constructor() {
          this.state = 'running';
          this.currentTime = 0;
          this.sampleRate = 44100;
          this.destination = {};
        }
        createGain() { return { gain: { value: 1, setValueAtTime: () => {}, setTargetAtTime: () => {} }, connect: () => {} }; }
        resume() { return Promise.resolve(); }
        close() { return Promise.resolve(); }
      }

      window.AudioContext = MockAudioContext;
      window.webkitAudioContext = MockAudioContext;

      // Mock de Web MIDI API
      const mockOutput = {
        id: 'kemper-profiler-1',
        name: 'Kemper Profiler USB MIDI',
        manufacturer: 'Kemper Digital',
        send: (bytes) => { window._lastSentMidiBytes = bytes; }
      };

      navigator.requestMIDIAccess = async () => ({
        outputs: new Map([['kemper-profiler-1', mockOutput]])
      });

      // Mock de BroadcastChannel para controles de sala local.
      class MockBroadcastChannel {
        constructor(name) { this.name = name; }
        postMessage(data) {}
        close() {}
      }
      window.BroadcastChannel = MockBroadcastChannel;
    });

    await page.goto('/index.html');
    await page.waitForSelector('.bottom-nav-bar', { timeout: 30_000 });
  });

  test.afterEach(async () => {
    const realErrors = consoleErrors.filter(e =>
      !e.includes('Failed to load resource') &&
      !e.includes('favicon')
    );
    expect(realErrors, `Errores de consola detectados: ${realErrors.join(', ')}`).toEqual([]);
  });

  test('2. Stage Automation: Configuración de Pedaleras USB MIDI y Mapeo de Presets por Compás', async ({ page }) => {
    // 1. Navegar a Herramientas
    await page.locator('.nav-tab-btn[data-tab="tools"]').click();

    // 2. Abrir Stage Automation
    const stageCard = page.locator('#tools-view-container [data-tool="stage"]');
    await expect(stageCard).toBeVisible();
    await stageCard.click();

    const stageModal = page.locator('#modal-stage-automation');
    await expect(stageModal).toBeVisible();

    // 3. Activar automatización
    const btnToggle = page.locator('#btnToggleStageAuto');
    await expect(btnToggle).toBeVisible();
    await btnToggle.click();
    await expect(btnToggle).toHaveClass(/active/);

    // 4. Mapear cambio de preset en Compás 16
    await page.locator('#numTargetBar').fill('16');
    await page.locator('#numCmdNumber').fill('7');
    await page.locator('#txtPresetLabel').fill('Solo Lead High Gain Helix');
    await page.locator('#btnAddStageMapping').click();

    // 5. Verificar que se ha añadido a la tabla y probar envío
    const tableRow = page.locator('.stage-mappings-table tbody tr').first();
    await expect(tableRow).toBeVisible();
    await expect(tableRow).toContainText('Compás 16');
    await expect(tableRow).toContainText('Solo Lead High Gain Helix');

    const btnTest = page.locator('.btn-test-cmd').first();
    await btnTest.click();

    // Cerrar modal
    await page.locator('#btnCloseStage').click();
    await expect(stageModal).not.toBeVisible();
  });

  test('El control MIDI también se abre encima de la canción', async ({ page }) => {
    await page.locator('.song-row .song-row-open').first().click();
    await waitForSong(page);
    await openSongOptions(page, { advanced: true });
    await page.click('#btnOpenStageQuick');
    await expect(page.locator('#modal-stage-automation')).toBeVisible();
    await page.click('#btnCloseStage');
    await expect(page.locator('#modal-stage-automation')).toHaveCount(0);
    await expect(page.locator('.lyrics-chords-container')).toBeVisible();
  });
});
