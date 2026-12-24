import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { choose, openApp, openSong, openSongOptions, openTool } from './helpers/journeys.js';

const stage = page => page.locator('#pianoStage');
const start = page => stage(page).locator('[data-do="start"]').click();

/** Un alumno que toca en la pantalla lo que toca en cada momento. */
async function student(page) {
  await page.evaluate(async () => {
    const { tool } = await import('/src/ui/tools/LearnTool.js');
    window.student = setInterval(() => {
      const { stage } = tool; const { judge } = stage || {}; if (!stage?.isRunning || !judge?.step || stage.at < judge.step.at - .02) return;
      for (const { midi } of [...judge.step.left]) {
        const key = stage.keys.key(midi); const finger = { bubbles: true, cancelable: true, pointerId: midi };
        key.dispatchEvent(new PointerEvent('pointerdown', finger)); setTimeout(() => window.dispatchEvent(new PointerEvent('pointerup', finger)), 60);
      }
    }, 8);
  });
}

async function openLesson(page, id, input = 'touch') {
  const host = await openTool(page, 'learn');
  await host.locator(`[data-lesson="${id}"]`).click();
  await choose(page, 'pianoInput', input);
  return host;
}

test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 390, height: 844 }); await openApp(page); });

test('con el profesor: espera en cada nota, dice cómo ha ido y sigue con lo siguiente', async ({ page }) => {
  test.setTimeout(90_000);
  await openLesson(page, 'cinco-notas');
  await page.locator('[data-mode="coach"]').click();
  await expect(stage(page).getByRole('heading', { name: 'Frase 1 de 2' }).last()).toBeVisible();
  await start(page);
  const next = stage(page).locator('.pk[data-next]');
  await expect(next).toHaveAttribute('data-midi', '60');
  // Una tecla mala no la hace seguir.
  await stage(page).locator('[data-midi="64"]').click(); await page.waitForTimeout(400);
  await expect(next).toHaveAttribute('data-midi', '60');
  await stage(page).locator('[data-midi="60"]').click();
  await expect(next).toHaveAttribute('data-midi', '62');
  await student(page);
  await expect(stage(page).locator('.piano-told h3')).toHaveText('Bien', { timeout: 30_000 });
  await expect(stage(page).locator('.piano-told')).toContainText('Donde va Do has tocado Mi');
  await expect(stage(page).locator('.piano-next')).toContainText(/a ritmo, al 55 %/i);
  // A ritmo, tocando en su sitio.
  await start(page);
  await expect(stage(page).locator('.piano-told')).toContainText('Ritmo', { timeout: 40_000 });
  await expect(stage(page).locator('.piano-told')).toHaveClass(/is-good/);
});

test('al salir se guarda lo aprendido y «Seguir» lleva a la misma pieza', async ({ page }) => {
  test.setTimeout(90_000);
  await openLesson(page, 'cinco-notas'); await student(page);
  await page.locator('[data-mode="free"]').click(); await start(page);
  await expect(stage(page).locator('.piano-told h3')).toHaveText('Bien', { timeout: 40_000 });
  await stage(page).getByRole('button', { name: 'Salir' }).click();
  await expect(stage(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Volver' }).click();
  await page.locator('[data-recent="0"]').click();
  await expect(page.locator('.piano-piece h2')).toHaveText('Tus primeras cinco notas');
});

test('sin tocar nada a ritmo no se aprueba, y el profesor baja la velocidad', async ({ page }) => {
  test.setTimeout(60_000);
  await openLesson(page, 'cinco-notas'); await page.locator('[data-mode="coach"]').click();
  await stage(page).locator('[data-do="skip"]').click();
  await expect(stage(page).locator('.piano-next')).toContainText('al 55 %');
  await start(page);
  await expect(stage(page).locator('.piano-told h3')).toHaveText('Casi', { timeout: 40_000 });
  await expect(stage(page).locator('.piano-next')).toBeVisible();
});

test('de una canción cualquiera se aprenden sus acordes, y «atrás» vuelve a ella', async ({ page }) => {
  await openSong(page, 'Amazing Grace Tradicional', 'Amazing Grace');
  await openSongOptions(page); await page.locator('#btnLearnFromMenu').click();
  await expect(page.locator('.piano-piece h2')).toHaveText(/Amazing Grace/i, { timeout: 15_000 });
  await expect(page.locator('input[name="learnWith"]')).toHaveCount(4); await choose(page, 'learnWith', 'piano');
  await choose(page, 'pianoInput', 'touch'); await page.locator('[data-mode="coach"]').click();
  await expect(stage(page).locator('.piano-next')).toContainText('Mano derecha');
  await stage(page).locator('select[name="learnGoTo"]').selectOption('1'); await expect(stage(page).locator('.piano-line')).not.toBeEmpty();
  await page.goBack();
  await expect(stage(page)).toHaveCount(0); await expect(page.locator('.lyrics-song-title')).toBeVisible();
});

test('se busca una canción desde el piano y se abre un archivo MIDI', async ({ page }) => {
  const host = await openTool(page, 'learn');
  await host.locator('#pianoSearch').fill('yesterday'); await expect(host.locator('[data-song]').first()).toBeVisible();
  // Do, Re, Mi en negras.
  const track = [0, 0x90, 60, 90, 96, 0x80, 60, 0, 0, 0x90, 62, 90, 96, 0x80, 62, 0, 0, 0x90, 64, 90, 96, 0x80, 64, 0, 0, 0xff, 0x2f, 0];
  const file = [...Buffer.from('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, ...Buffer.from('MTrk'), 0, 0, 0, track.length, ...track];
  await host.locator('#pianoFile').setInputFiles({ name: 'Yo - Mi tema.mid', mimeType: 'audio/midi', buffer: Buffer.from(file) });
  await expect(page.locator('.piano-piece h2')).toHaveText('Mi tema');
  await page.getByRole('button', { name: 'Volver' }).click();
  await host.locator('#pianoFile').setInputFiles({ name: 'roto.mid', mimeType: 'audio/midi', buffer: Buffer.from('nada') });
  await expect(host.locator('#pianoProblem')).toContainText('no se puede leer');
});

test('oye un piano de verdad por el micrófono', async ({ page }) => {
  test.setTimeout(120_000);
  // El micrófono es un piano grabado que toca lo que toca, y al principio una nota mala.
  await page.evaluate(async () => {
    const { BandKit, loadBandData } = await import('/src/audio/band/BandKit.js'); const { tool } = await import('/src/ui/tools/LearnTool.js');
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext(); const kit = new BandKit(context, await loadBandData()); await kit.load(['piano']); const out = context.createMediaStreamDestination();
      const strike = midi => { const zone = kit.note('piano', midi, 90); const source = context.createBufferSource(); const gain = context.createGain(); source.buffer = zone.buffer; source.playbackRate.value = zone.rate; gain.gain.value = .4; gain.gain.setTargetAtTime(0, context.currentTime + .6, .08); source.connect(gain).connect(out); source.start(0, zone.offset, 1.4); };
      let struck = null; let isFirst = true;
      setInterval(() => { const { judge, isRunning, at } = tool.stage || {}; const step = judge?.step; if (!isRunning || !step || struck === step || at < step.at - .001) return; struck = step; if (isFirst) { isFirst = false; strike(66); struck = null; window.wait = performance.now() + 900; return; } if (performance.now() < window.wait) { struck = null; return; } setTimeout(() => step.notes.forEach(({ midi }) => strike(midi)), 260); }, 15);
      return out.stream;
    };
  });
  await openLesson(page, 'cuatro-acordes', 'mic'); await page.locator('[data-mode="coach"]').click(); await start(page);
  await expect(stage(page).locator('.piano-told')).toContainText('Notas', { timeout: 60_000 });
  const notes = Number((await stage(page).locator('.piano-told dd').first().textContent()).replace(/\D/g, ''));
  expect(notes).toBeGreaterThanOrEqual(75); expect(notes).toBeLessThan(100);
});

test('sin micrófono se puede seguir en la pantalla', async ({ page }) => {
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); }; });
  await openLesson(page, 'cinco-notas', 'mic'); await page.locator('[data-mode="coach"]').click(); await start(page);
  await expect(stage(page).locator('.piano-hint')).toContainText('puedes tocar en la pantalla');
  await expect(stage(page).locator('.pk[data-next]')).toHaveAttribute('data-midi', '60');
  await stage(page).locator('[data-midi="60"]').click(); await expect(stage(page).locator('.pk[data-next]')).toHaveAttribute('data-midi', '62');
});

test('con el teclado del ordenador, y Escape sale', async ({ page }) => {
  await openLesson(page, 'cinco-notas'); await page.locator('[data-mode="coach"]').click(); await start(page);
  await expect(stage(page).locator('.pk[data-next]')).toHaveAttribute('data-midi', '60');
  await page.keyboard.press('a'); await expect(stage(page).locator('.pk[data-next]')).toHaveAttribute('data-midi', '62');
  await page.keyboard.press('s'); await expect(stage(page).locator('.pk[data-next]')).toHaveAttribute('data-midi', '64');
  await page.keyboard.press('Escape'); await expect(stage(page)).toHaveCount(0); await expect(page.locator('.piano-piece')).toBeVisible();
});

for (const theme of ['ivory', 'oled', 'amber']) test(`se lee bien con el tema ${theme}, también con el móvil tumbado`, async ({ page }, info) => {
  await page.evaluate(name => localStorage.setItem('app_visual_theme', name), theme); await page.reload(); await expect(page.locator('#explore-view-container .song-row').first()).toBeVisible({ timeout: 30_000 });
  await openLesson(page, 'minueto'); const check = async name => { await page.waitForTimeout(350); await page.screenshot({ path: info.outputPath(`${name}.png`) }); const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze(); expect(violations.map(({ id, nodes }) => [id, nodes[0].target])).toEqual([]); };
  await check('ficha'); await page.locator('[data-mode="free"]').click(); await check('aire');
  await start(page); await expect(stage(page).locator('.pk[data-next]').first()).toBeVisible(); await check('tocando');
  await page.setViewportSize({ width: 844, height: 390 }); await check('tumbado');
  await stage(page).getByRole('button', { name: 'Pausa' }).click(); await check('pausa');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

/** Un micrófono al que se le puede tocar o cantar desde la prueba. */
const fakeMicrophone = page => page.evaluate(async () => {
  const { BandKit, loadBandData } = await import('/src/audio/band/BandKit.js'); const { tool } = await import('/src/ui/tools/LearnTool.js'); window.learn = tool;
  navigator.mediaDevices.getUserMedia = async () => {
    const context = new AudioContext(); const kit = new BandKit(context, await loadBandData()); await kit.load(['steel']); const out = context.createMediaStreamDestination();
    window.strum = pitches => pitches.forEach((midi, i) => { const zone = kit.note('steel', midi, 95); const source = context.createBufferSource(); const gain = context.createGain(); source.buffer = zone.buffer; source.playbackRate.value = zone.rate; const at = context.currentTime + i * .009; gain.gain.setValueAtTime(.3, at); gain.gain.setTargetAtTime(0, at + .8, .1); source.connect(gain).connect(out); source.start(at, zone.offset, 1.6); });
    const voice = context.createOscillator(); voice.type = 'sawtooth'; const loud = context.createGain(); loud.gain.value = 0; voice.connect(loud).connect(out); voice.start();
    window.sing = midi => { loud.gain.setTargetAtTime(midi ? .25 : 0, context.currentTime, .015); if (midi) voice.frequency.setTargetAtTime(440 * 2 ** ((midi - 69) / 12), context.currentTime, .01); };
    return out.stream;
  };
});
const score = async (page, at = 0) => Number((await stage(page).locator('.piano-told dd').nth(at).textContent()).replace(/\D/g, ''));

test('oye los acordes de una guitarra, esperando y a ritmo', async ({ page }) => {
  test.setTimeout(150_000); await fakeMicrophone(page);
  await page.evaluate(async () => { (await import('/src/ui/ToolsView.js')); const { events } = await import('/src/core/EventBus.js'); events.emit('ui:openTool', { tool: 'learn', song: { title: 'Amazing Grace', artist: 'Tradicional' }, with: 'guitar' }); });
  await expect(page.locator('.piano-piece h2')).toHaveText('Amazing Grace', { timeout: 20_000 }); await choose(page, 'learnLevel', 'normal'); await choose(page, 'pianoInput', 'mic');
  await page.locator('[data-mode="coach"]').click(); await start(page); await expect(stage(page).locator('.chord-now strong')).toHaveText('G', { timeout: 20_000 });
  await page.evaluate(() => { let struck = null; window.student = setInterval(() => { const { stage: now } = window.learn; const step = now?.judge?.step; const steps = now?.judge?.steps; if (!now?.isRunning || !step) return; const next = now.judge.waits ? step : steps.find(one => one !== struck && one.at >= now.at - .02 && (!struck || one.at > struck.at || one.index === 0)); if (!next || next === struck || now.at < next.at - .01) return; struck = next; window.strum(now.chordOf(next.notes[0]).pitches); }, 8); });
  await expect(stage(page).locator('.piano-told')).toContainText('Notas', { timeout: 60_000 }); expect(await score(page)).toBeGreaterThanOrEqual(85);
  await start(page); await expect(stage(page).locator('.piano-told')).toContainText('Ritmo', { timeout: 60_000 }); expect(await score(page)).toBeGreaterThanOrEqual(80); expect(await score(page, 1)).toBeGreaterThanOrEqual(70);
});

test('oye cantar, y dice si hay que subir o bajar', async ({ page }) => {
  test.setTimeout(150_000); await fakeMicrophone(page);
  await page.evaluate(async () => { const { events } = await import('/src/core/EventBus.js'); events.emit('ui:openTool', { tool: 'learn', song: { title: 'Amazing Grace', artist: 'Tradicional' }, with: 'voice' }); });
  await expect(page.locator('.piano-piece')).toContainText('segunda voz', { timeout: 20_000 }); await page.locator('[data-mode="coach"]').click(); await start(page);
  await expect(stage(page).locator('.pk[data-next]')).toHaveCount(1, { timeout: 20_000 });
  // Dos semitonos por debajo: no vale, y lo dice.
  await page.evaluate(() => window.sing(window.learn.stage.judge.step.notes[0].midi - 14)); await expect(stage(page).locator('.piano-hint')).toHaveText('Más agudo', { timeout: 10_000 });
  expect(await page.evaluate(() => window.learn.stage.judge.next)).toBe(0);
  // En su octava, afinada: sigue.
  await page.evaluate(() => { window.student = setInterval(() => { const { stage: now } = window.learn; const { judge } = now || {}; if (!now?.isRunning || !judge?.step) { window.sing(0); return; } const step = judge.waits ? judge.step : judge.steps.findLast(one => one.at <= now.at); window.sing(step ? step.notes[0].midi - 12 : 0); }, 20); });
  await expect(stage(page).locator('.piano-told')).toContainText('Notas', { timeout: 60_000 });
  // Por haber cantado mal manda antes un ejercicio: se sigue hasta llegar a cantar a ritmo.
  for (let i = 0; i < 4 && !await stage(page).locator('.piano-told', { hasText: 'Ritmo' }).count(); i += 1) { await start(page); await expect(stage(page).locator('.piano-card')).toBeHidden(); await expect(stage(page).locator('.piano-told')).toBeVisible({ timeout: 60_000 }); }
  await expect(stage(page).locator('.piano-told')).toContainText('Ritmo'); expect(await score(page)).toBeGreaterThanOrEqual(85);
});

test('una canción se aprende con cuatro cosas y en tres niveles, y se elige por qué frase empezar', async ({ page }) => {
  await openSong(page, 'Amazing Grace'); await page.locator('#btnLearnSong').click(); await expect(page.locator('.piano-piece')).toBeVisible({ timeout: 15_000 });
  for (const [instrument, levels] of [['piano', 3], ['guitar', 3], ['ukulele', 3]]) { await choose(page, 'learnWith', instrument); await expect(page.locator('input[name="learnLevel"]')).toHaveCount(levels); }
  await choose(page, 'learnLevel', 'easy'); await choose(page, 'pianoInput', 'touch'); await page.locator('[data-mode="coach"]').click();
  await stage(page).locator('select[name="learnGoTo"]').selectOption('2'); await expect(stage(page).locator('.piano-next h3')).toHaveText(/^Frase 3 de/);
  await start(page); const now = stage(page).locator('.chord-now'); await expect(stage(page).getByRole('button', { name: 'Pausa' })).toBeVisible({ timeout: 20_000 });
  const before = await page.evaluate(async () => (await import('/src/ui/tools/LearnTool.js')).tool.stage.judge.next); await now.click();
  await expect.poll(() => page.evaluate(async () => (await import('/src/ui/tools/LearnTool.js')).tool.stage.judge?.next)).toBe(before + 1);
});

test('una lista entera se guarda sin conexión, y lo dice', async ({ page }) => {
  await page.route('https://lrclib.net/**', route => route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify([]) }));
  await page.locator('[data-place*="acustico"]').click(); const bar = page.locator('.keep-bar'); await expect(bar).toContainText('por guardar');
  await bar.getByRole('button').click(); await expect(bar).toContainText('Guardando letras'); await bar.getByRole('button', { name: 'Parar' }).click(); await expect(bar).toContainText('por guardar');
});

for (const kind of ['guitar', 'voice']) test(`la clase de ${kind} se lee bien, también tumbada`, async ({ page }, info) => {
  await openSong(page, 'Amazing Grace'); await page.locator('#btnLearnSong').click(); await expect(page.locator('.piano-piece')).toBeVisible({ timeout: 15_000 }); await choose(page, 'learnWith', kind); if (kind === 'guitar') await choose(page, 'pianoInput', 'touch'); else await fakeMicrophone(page);
  const check = async name => { await page.waitForTimeout(350); await page.screenshot({ path: info.outputPath(`${name}.png`) }); const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze(); expect(violations.map(({ id, nodes }) => [id, nodes[0].target])).toEqual([]); };
  await check('ficha'); await page.locator('[data-mode="coach"]').click(); await check('profesor'); await start(page); await page.waitForTimeout(1500); await check('clase'); await page.setViewportSize({ width: 844, height: 390 }); await check('tumbada');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
