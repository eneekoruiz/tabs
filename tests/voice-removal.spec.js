import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import { choose, openSinging, openSingMusic, pauseSinging, playSinging } from './helpers/journeys.js';

test.use({ serviceWorkers: 'block' });

// Voz y guitarra de verdad: «Let's Go Fishin'», de Karissa Hobbs (CC BY 3.0).
const SONG = path.resolve('tests/fixtures/real-audio/Karissa_Hobbs_-_Lets_Go_Fishin.ogg');
const engine = (page, key) => page.evaluate(name => window.__ACTIVE_LYRICS_VIEW__.backing[name], key);
const setup = page => page.locator('#singSetup');
const button = (page, name) => setup(page).getByRole('button', { name });

async function openPractice(page, song = {}) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.discovery-song-card').first().waitFor();
  await load(page, song);
}
async function load(page, song = {}) {
  await page.evaluate(async extra => {
    const { events } = await import('/src/core/EventBus.js');
    events.emit('ui:loadLyricsSong', { id: 'mi-cancion', title: 'Canción del ensayo', artist: 'Estudio', tempo: 100, lyricsChords: '[Verse]\n[C]Uno dos tres cuatro\n[G]Cinco seis siete ocho\n[C]Fin del ensayo', ...extra });
    events.emit('ui:switchTab', 'player');
  }, song);
  await expect(page.locator('.lyrics-song-title')).toHaveText(song.title || 'Canción del ensayo');
}
async function openVoiceless(page, song) {
  await openPractice(page, song);
  await openSinging(page);
  await choose(page, 'singBase', 'voiceless');
}

test('a song of your own loses its voice here and is ready to sing', async ({ page }, info) => {
  test.setTimeout(90_000);
  await openVoiceless(page);
  await expect(setup(page)).toContainText('sin subirlo a ningún sitio');
  const sent = [];
  page.on('request', request => { if (request.method() !== 'GET') sent.push(request.url()); });

  await button(page, 'Elegir la canción').isVisible();
  await page.locator('#originalSongFile').setInputFiles(SONG);
  await expect(setup(page)).toContainText('Quitando la voz');
  await expect(page.locator('#voiceJobTrack')).toHaveAttribute('aria-valuetext', /\d+ %/, { timeout: 30_000 });
  const audit = await new AxeBuilder({ page }).include('#singStageWorkspace').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(audit.violations).toEqual([]);
  await info.attach('quitando', { body: await page.screenshot(), contentType: 'image/png' });

  await expect(page.locator('#singBaseStatus')).toHaveText('La grabación original, sin la voz', { timeout: 60_000 });
  await expect(setup(page)).toBeHidden();
  expect(sent, 'la canción no sale del dispositivo').toEqual([]);
  await playSinging(page);
  await expect.poll(() => engine(page, 'currentTimeMs')).toBeGreaterThan(600);

  // Con la voz, para aprenderla: la misma canción por el mismo sitio.
  const duration = await engine(page, 'durationMs');
  await openSingMusic(page);
  await choose(page, 'singGuide', 'on');
  await expect(page.locator('#singBaseStatus')).toContainText('con su voz');
  expect(Math.abs(await engine(page, 'durationMs') - duration)).toBeLessThan(120);
  expect(await engine(page, 'currentTimeMs')).toBeGreaterThan(600);
  await choose(page, 'singGuide', 'off');
  await page.locator('#btnCloseSingMusic').click();
  await expect(page.locator('#btnSingPlayPause')).toHaveAttribute('data-state', 'playing');
  await pauseSinging(page);

  // Al volver otro día sigue ahí.
  await openPractice(page);
  await openSinging(page);
  await expect(page.locator('input[name="singBase"][value="voiceless"]')).toBeChecked();
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled();

  await openSingMusic(page);
  await page.locator('#btnRemoveKaraokeBacking').click();
  await expect(button(page, 'Elegir la canción')).toBeVisible();
});

test('your recording gets its lyrics in time and the melody it sings, measured against the written ones', async ({ page }, info) => {
  test.setTimeout(120_000);
  const id = 'jonathan-coulton-furry-old-lobster';
  await openPractice(page, { title: 'Furry Old Lobster', artist: 'Jonathan Coulton' });
  const written = await page.evaluate(async pack => {
    const { parseVocalReference } = await import('/src/audio/VocalReference.js');
    return parseVocalReference(await (await fetch(`/assets/practice/${pack}/reference.txt`)).text(), { normalizeLegacyOctave: true });
  }, id);
  await openSinging(page);
  // LRCLIB contesta con la letra de otra versión: siete segundos más de introducción.
  const stamp = ms => `[${String(Math.floor(ms / 60000)).padStart(2, '0')}:${(ms % 60000 / 1000).toFixed(2).padStart(5, '0')}]`;
  const asked = [];
  await page.unroute('https://lrclib.net/**');
  await page.route('https://lrclib.net/**', route => {
    asked.push(route.request().url());
    return route.fulfill({ json: [{ id: 7, trackName: 'Furry Old Lobster', artistName: 'Jonathan Coulton', duration: 129, instrumental: false, syncedLyrics: written.lyricCues.map(cue => `${stamp(cue.startTime + 7000)}${cue.text}`).join('\n') }] });
  });
  await choose(page, 'singBase', 'voiceless');
  await page.locator('#originalSongFile').setInputFiles(path.resolve(`assets/practice/${id}/original.mp3`));
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled({ timeout: 90_000 });
  await expect(page.locator('#singLane')).toBeVisible();

  const result = await page.evaluate(({ cues, melody }) => {
    const { engine } = window.__ACTIVE_LYRICS_VIEW__.sing;
    const lines = engine.timeline.lyricLines, late = lines.map((line, i) => Math.abs(line.startTime - cues[i].startTime));
    const count = Math.ceil(engine.durationMs / 10), mine = new Int16Array(count), theirs = new Int16Array(count);
    const fill = (row, notes) => { for (const note of notes) if (!note.isInterlude) for (let t = Math.floor(note.startTime / 10); t < (note.startTime + note.duration) / 10 && t < count; t++) row[t] = note.midi; };
    fill(mine, engine.notes); fill(theirs, melody);
    let sung = 0, heard = 0, right = 0;
    for (let t = 6; t < count; t++) if (theirs[t - 6]) { sung++; if (mine[t]) { heard++; if (Math.abs(((mine[t] - theirs[t - 6]) % 12 + 18) % 12 - 6) <= 1) right++; } }
    return { lines: lines.length, given: cues.length, onTime: late.filter(ms => ms < 350).length / lines.length, notes: engine.notes.length, heard: heard / sung, right: right / heard, from: engine.timingFrom, fitted: engine.fitted };
  }, { cues: written.lyricCues, melody: written.vocalMelody });
  await info.attach('letra-y-melodia.json', { body: JSON.stringify(result), contentType: 'application/json' });
  expect(asked.length).toBe(1);
  expect(decodeURIComponent(asked[0])).not.toMatch(/mp3|assets/);
  expect(result).toMatchObject({ lines: result.given, from: 'net', fitted: true });
  expect(result.onTime, JSON.stringify(result)).toBeGreaterThan(.85);
  expect(result.heard, JSON.stringify(result)).toBeGreaterThan(.75);
  expect(result.right, JSON.stringify(result)).toBeGreaterThan(.8);
  await openSingMusic(page);
  await expect(page.locator('#karaokeTimingNote')).toContainText('colocada escuchando tu grabación');
  await expect(page.locator('#karaokeTimingNote')).toContainText('puede haber alguna mal');
});

test('a song nobody has timed: tap each line while it plays and the lyrics follow', async ({ page }) => {
  test.setTimeout(120_000);
  const id = 'jonathan-coulton-furry-old-lobster';
  await openVoiceless(page, { title: 'Sin tiempos', lyricsChords: Array.from({ length: 12 }, (_, i) => `Esta es la línea número ${i + 1}`).join('\n') });
  await page.locator('#originalSongFile').setInputFiles(path.resolve(`assets/practice/${id}/original.mp3`));
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled({ timeout: 90_000 });
  await expect(page.locator('#singGuess')).toContainText('avanza por cálculo');
  await page.locator('#btnMarkLyricsNow').click();
  const marker = page.locator('#lyricMarker'), pad = page.locator('#btnMark');
  await expect(marker).toBeVisible();
  await expect(pad).toContainText('Empezar');
  await expect(page.locator('#btnMarkerSave')).toBeDisabled();
  expect((await new AxeBuilder({ page }).include('#lyricMarker').analyze()).violations).toEqual([]);
  await pad.click();
  await expect(pad).toContainText('Ahora');
  expect(await page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.sing.engine.guide), 'suena con su voz: sin oírla no se sabe cuándo entra').toBe(true);

  // Quien toca llega siempre un cuarto de segundo tarde. Se salta de línea en línea para no oírla entera.
  const starts = await page.evaluate(async pack => {
    const { parseVocalReference } = await import('/src/audio/VocalReference.js');
    const { lyricCues } = parseVocalReference(await (await fetch(`/assets/practice/${pack}/reference.txt`)).text(), { normalizeLegacyOctave: true });
    const { engine } = window.__ACTIVE_LYRICS_VIEW__.sing, button = document.querySelector('#btnMark');
    const some = lyricCues.map(cue => cue.startTime).filter((at, i) => i % 4 === 0).slice(0, 7);
    for (const at of some) {
      engine.seek(at - 500);
      await new Promise(resolve => { const look = () => (engine.lyricTimeMs >= at + 250 ? resolve() : requestAnimationFrame(look)); look(); });
      button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'touch' }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    }
    return some;
  }, id);
  await expect(page.locator('#markerCount')).toHaveText('7 de 12 líneas');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#markerCount')).toHaveText('6 de 12 líneas');
  // Un estribillo que se repite: la línea que viene es otra vez la segunda.
  const words = await marker.locator('.sing-line span').allTextContents();
  await marker.locator('.sing-line').nth(1).click();
  await expect(marker.locator('[aria-current]')).toContainText(words[1]);
  await page.evaluate(at => window.__ACTIVE_LYRICS_VIEW__.sing.engine.seek(at), starts[6] + 200);
  await page.keyboard.press('Space');
  await page.locator('#btnMarkerSave').click();
  await expect(marker).toBeHidden();
  await expect(page.locator('#singGuess')).toBeHidden();

  const lines = await page.evaluate(() => window.__ACTIVE_LYRICS_VIEW__.sing.engine.timeline.lyricLines.slice(0, 7));
  expect(lines.map(line => line.text)).toEqual([...words.slice(0, 6), words[1]]);
  // Se tocó 250 ms tarde: lo normal es que quede a menos de la mitad, y ninguna peor que como se tocó.
  const off = lines.slice(0, 6).map((line, i) => Math.abs(line.startTime - starts[i])).sort((a, b) => a - b);
  expect(off[3], off.join(' ')).toBeLessThan(125);
  expect(off[5], off.join(' ')).toBeLessThan(260);
  expect(await page.evaluate(() => { const { engine } = window.__ACTIVE_LYRICS_VIEW__.sing; return [engine.guide, engine.currentTimeMs, engine.playing]; })).toEqual([false, 0, false]);
  await openSingMusic(page);
  await expect(page.locator('#karaokeTimingNote')).toContainText('como la has marcado');
  await page.locator('#btnForgetMarks').click();
  await expect(page.locator('#singGuess')).toBeVisible();
});

test('leaving halfway keeps the song and offers to finish', async ({ page }) => {
  test.setTimeout(90_000);
  await openVoiceless(page);
  await page.locator('#originalSongFile').setInputFiles(SONG);
  await button(page, 'Cancelar').click();
  await expect(setup(page)).toContainText('Falta quitarle la voz');
  await expect(button(page, 'Quitar la voz')).toBeFocused();

  await openPractice(page);
  await openSinging(page);
  await expect(setup(page)).toContainText('Karissa_Hobbs');
  await button(page, 'Quitar la voz').click();
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled({ timeout: 60_000 });
});

test('the work goes on in another song and says when it is done', async ({ page }) => {
  test.setTimeout(90_000);
  await openVoiceless(page);
  await page.locator('#originalSongFile').setInputFiles(SONG);
  await expect(setup(page)).toContainText('Quitando la voz');
  await load(page, { id: 'otra', title: 'Otra canción' });
  const notice = page.locator('.toast', { hasText: '«Canción del ensayo» ya está sin voz' });
  await expect(notice).toBeVisible({ timeout: 60_000 });
  await notice.getByRole('button', { name: 'Cantar' }).click();
  await expect(page.locator('.lyrics-song-title')).toHaveText('Canción del ensayo');
  await expect(page.locator('#singBaseStatus')).toHaveText('La grabación original, sin la voz');
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled();
});

test('a file that is not music is explained and nothing is lost', async ({ page }) => {
  await openVoiceless(page);
  await page.locator('#originalSongFile').setInputFiles({ name: 'apuntes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('esto no es una canción') });
  await expect(page.locator('#karaokeBackingError')).toContainText('No se puede leer este archivo', { timeout: 20_000 });
  await expect(button(page, 'Elegir otra')).toBeVisible();
  await choose(page, 'singBase', 'band');
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled();
});

test('a browser that cannot do it says what is needed', async ({ page }) => {
  await page.addInitScript(() => { WebAssembly.validate = () => false; });
  await openPractice(page);
  await openSinging(page);
  await page.locator('label:has(> input[name="singBase"][value="voiceless"])').click();
  await expect(setup(page)).toContainText('Safari desde iOS 16.4');
  await expect(button(page, 'Cantar con la banda')).toBeVisible();
});

test('a ready song keeps its voiceless copy when it is opened again', async ({ page }) => {
  test.setTimeout(120_000);
  const openPack = async packId => {
    await page.evaluate(async id => {
      const { loadReadyKaraoke } = await import('/src/data/ReadyKaraokePractice.js');
      const { state } = await import('/src/core/State.js'); const { events } = await import('/src/core/EventBus.js');
      const song = await loadReadyKaraoke({ packId: id });
      state.set('activeSong', song); events.emit('ui:loadLyricsSong', song); events.emit('ui:switchTab', 'player');
    }, packId);
    await expect(page.locator('#singStageWorkspace')).toBeVisible();
    await expect.poll(() => engine(page, 'loading')).toBe(false);
  };
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.discovery-song-card').first().waitFor();
  await openPack('jonathan-coulton-furry-old-lobster');
  await choose(page, 'singBase', 'voiceless');
  await button(page, 'Quitar la voz').click();
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled({ timeout: 90_000 });
  // La línea que toca queda dentro del hueco de la letra, también recién terminado el trabajo.
  await playSinging(page);
  await page.evaluate(() => { const { sing } = window.__ACTIVE_LYRICS_VIEW__; sing.seek(sing.engine.timeline.lyricLines[14].startTime + 50); });
  await expect.poll(() => page.evaluate(() => {
    const line = document.querySelector('.sing-line[aria-current]')?.getBoundingClientRect(), room = document.querySelector('.sing-view').getBoundingClientRect();
    return Boolean(line) && line.top >= room.top && line.bottom <= room.top + room.height * .75;
  })).toBe(true);
  await pauseSinging(page);
  await openPack('jonathan-coulton-furry-old-lobster');
  await expect(page.locator('#singBaseStatus')).toHaveText('La grabación original, sin la voz');
  await expect(page.locator('#btnSingPlayPause')).toBeEnabled();

  // Si la canción ya trae su pista sin voz, se dice: suena mejor que quitándosela.
  await openPack('shearer-stay-with-me');
  await choose(page, 'singBase', 'voiceless');
  await expect(setup(page)).toContainText('Esta ya viene sin voz');
  await button(page, 'Ponerla').click();
  await expect(page.locator('#singBaseStatus')).toHaveText('Grabación sin voz', { timeout: 30_000 });
});

test('most of the voice goes and the music stays: measured on a known mix', async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.goto('/tests/fixtures/audio-harness.html');
  // Una pista sin voz de verdad más una voz de verdad: se sabe qué tenía que quedar.
  const result = await page.evaluate(async () => {
    const { removeVoice, canRemoveVoice, VOICE_RATE } = await import('/src/audio/voice/VoiceRemover.js');
    const RATE = 44100, SECONDS = 30, length = RATE * SECONDS;
    const open = async url => new OfflineAudioContext(2, 1, RATE).decodeAudioData(await (await fetch(url)).arrayBuffer());
    const [backing, singer] = await Promise.all([open('/assets/practice/shearer-stay-with-me/instrumental.ogg'), open('/tests/fixtures/real-audio/vocadito_1.wav')]);
    const music = [0, 1].map(side => backing.getChannelData(side).slice(RATE * 60, RATE * 60 + length));
    const energy = signal => signal.reduce((sum, value) => sum + value * value, 0);
    const voice = singer.getChannelData(0).slice(0, length);
    const level = Math.sqrt(energy(music[0]) / energy(voice));
    const mix = music.map(side => side.map((value, i) => (value + voice[i] * level) * .6));
    const wanted = music.map(side => side.map(value => value * .6));
    const { blob, voice: sung, seconds } = await removeVoice(new Blob(['x']), { decode: async () => ({ length, numberOfChannels: 2, getChannelData: side => mix[side] }) });
    const out = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await blob.arrayBuffer());
    const likeness = signals => { let same = 0, rest = 0; for (const side of [0, 1]) for (let i = 0; i < length; i++) { same += wanted[side][i] ** 2; rest += (wanted[side][i] - signals[side][i]) ** 2; } return 10 * Math.log10(same / rest); };
    const got = [0, 1].map(side => out.getChannelData(side));
    // Lo que se ha sacado como voz, contra la voz que había.
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < sung.length; i++) { const real = voice[i * 4]; xy += sung[i] * real; xx += sung[i] ** 2; yy += real ** 2; }
    return { supported: canRemoveVoice(), before: likeness(mix), after: likeness(got), voiceMatch: xy / Math.sqrt(xx * yy), seconds, decoded: out.duration, rate: VOICE_RATE, sung: sung.length };
  });
  await info.attach('voz.json', { body: JSON.stringify(result), contentType: 'application/json' });
  expect(result.supported).toBe(true);
  expect(result.seconds).toBe(30);
  expect(Math.abs(result.decoded - 30)).toBeLessThan(.06);
  expect(result.after - result.before, `de ${result.before.toFixed(1)} a ${result.after.toFixed(1)} dB`).toBeGreaterThan(5);
  expect(result.voiceMatch).toBeGreaterThan(.8);
});
