import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { canRemoveVoice, removeVoice, VOICE_RATE } from '../src/audio/voice/VoiceRemover.js';
import { VoiceJobs, studyVoice } from '../src/audio/voice/VoiceJobs.js';
import { listen, notesWithin, sungNotes } from '../src/audio/voice/VoiceAnalysis.js';
import { fitLines, snapLines } from '../src/audio/voice/LyricSync.js';
import { findSyncedLyrics } from '../src/data/SyncedLyrics.js';
import { KaraokeBackingEngine } from '../src/audio/KaraokeBackingEngine.js';
import { karaokeSongKey } from '../src/data/KaraokeBackingStore.js';

const RATE = 44100, SPAN = 512 * 1024, OVERLAP = 64 * 1024, STEP = SPAN - OVERLAP, PAD = 2048;
const file = name => fs.readFileSync(new URL(`../assets/voice/${name}`, import.meta.url));
const bytes = buffer => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length);
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (done, ms = 2000) => { for (const end = Date.now() + ms; !done();) { if (Date.now() > end) assert.fail('no llega'); await tick(2); } };
const fetchFile = async url => { const body = file(new URL(url).pathname.split('/').pop()); return { ok: true, status: 200, headers: new Headers({ 'content-length': String(body.length) }), body: null, arrayBuffer: async () => bytes(body) }; };
const recording = (...sides) => async () => ({ length: sides[0].length, numberOfChannels: sides.length, getChannelData: side => sides[side] });
const noise = (length, seed = 7) => { const out = new Float32Array(length); let x = seed; for (let i = 0; i < length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; out[i] = (x / 0x7fffffff - .5) * .6; } return out; };
const song = new Blob(['una canción'], { type: 'audio/mpeg' });

/** Un hilo que no quita nada: devuelve lo que le llega, fundido en los extremos como el de verdad. */
function plainWorker({ delay = () => 0, fail = () => null, log = [] } = {}) {
  const pcm = [];
  const worker = {
    alive: true, terminate() { this.alive = false; },
    async postMessage(data) {
      log.push(data);
      const answer = (() => {
        const error = fail(data, worker);
        if (error) return { id: data.id, error };
        if (data.role) { worker.role = data.role; return { id: data.id }; }
        if (worker.role === 'mp3') {
          pcm.push(data.pcm);
          return data.end ? { id: data.id, file: bytes(Buffer.concat(pcm.map(part => Buffer.from(part.buffer, part.byteOffset, part.byteLength)))) } : { id: data.id };
        }
        const music = new Int16Array(SPAN * 2), voice = new Float32Array(SPAN / 4);
        for (let i = 0; i < SPAN; i++) {
          const fade = !data.first && i < OVERLAP ? i / OVERLAP : !data.final && i >= STEP ? 1 - (i - STEP) / OVERLAP : 1;
          music[2 * i] = Math.round(data.left[i + PAD] * fade * 32767); music[2 * i + 1] = Math.round(data.right[i + PAD] * fade * 32767);
          if (i % 4 === 0) voice[i / 4] = data.left[i + PAD] * fade;
        }
        return { id: data.id, music, voice };
      })();
      await tick(delay(data));
      if (worker.alive) worker.onmessage?.({ data: answer });
    },
  };
  return worker;
}
const samples = async blob => new Int16Array(await blob.arrayBuffer());

/** El hilo de verdad, con su código y sus módulos, dentro de Node. */
function realWorker() {
  const source = fs.readFileSync(new URL('../src/audio/voice/voice-worker.js', import.meta.url), 'utf8');
  const worker = { alive: true, terminate() { this.alive = false; } };
  const self = { postMessage: data => { if (worker.alive) queueMicrotask(() => worker.onmessage?.({ data })); } };
  new Function('self', source)(self);
  worker.postMessage = data => { void tick().then(() => worker.alive && self.onmessage({ data })); };
  return worker;
}

// ── Trozos ───────────────────────────────────────────────────────────────────
test('the pieces fit back together exactly, in any length and in any order', async () => {
  for (const [length, threads] of [[RATE, 1], [SPAN, 1], [SPAN + 1, 2], [STEP * 3 + 1234, 2], [STEP * 4 + OVERLAP, 2]]) {
    const left = noise(length), right = noise(length, 99);
    let turn = 0;
    const { blob, seconds, voice } = await removeVoice(song, { threads, fetchFile, decode: recording(left, right), createWorker: () => plainWorker({ delay: data => (data.left ? [12, 1, 5][turn++ % 3] : 0) }) });
    const pcm = await samples(blob);
    assert.equal(blob.type, 'audio/mpeg'); assert.equal(seconds, length / RATE);
    assert.equal(pcm.length, length * 2, `${length}: ni una muestra de más ni de menos`);
    let worst = 0;
    for (let i = 0; i < length; i++) worst = Math.max(worst, Math.abs(pcm[2 * i] - left[i] * 32767), Math.abs(pcm[2 * i + 1] - right[i] * 32767));
    assert.ok(worst <= 1.51, `${length} con ${threads}: se desvía ${worst}`);
    assert.equal(voice.length, Math.ceil(length / 4));
    for (let i = 0; i < voice.length; i += 997) assert.ok(Math.abs(voice[i] - left[i * 4]) < 1e-5);
  }
});

test('a mono song is used on both sides', async () => {
  const only = noise(RATE * 2);
  const { blob } = await removeVoice(song, { threads: 1, fetchFile, decode: recording(only), createWorker: () => plainWorker() });
  const pcm = await samples(blob);
  assert.equal(pcm[2000], pcm[2001]);
});

test('progress only goes forward and says how long is left', async () => {
  const seen = [];
  await removeVoice(song, { threads: 2, fetchFile, decode: recording(noise(STEP * 6)), createWorker: () => plainWorker({ delay: data => (data.left ? 4 : 0) }), onProgress: state => seen.push(state) });
  assert.deepEqual([...new Set(seen.map(s => s.phase))], ['load', 'open', 'work', 'save']);
  const work = seen.filter(s => s.phase === 'work').map(s => s.done);
  assert.deepEqual(work, [...work].sort((a, b) => a - b)); assert.equal(work.at(-1), 1);
  assert.ok(seen.some(s => s.secondsLeft > 0));
});

test('one thread is enough when the device cannot open a second one', async () => {
  let opened = 0;
  const createWorker = () => { opened++; const mine = opened; return plainWorker({ fail: data => (data.role === 'voice' && mine === 3 ? { name: 'RangeError', message: 'Out of memory' } : null) }); };
  const { blob } = await removeVoice(song, { threads: 2, fetchFile, decode: recording(noise(STEP * 4)), createWorker });
  assert.equal(opened, 3); assert.equal((await samples(blob)).length, STEP * 8);
});

test('cancelling stops the threads at once', async () => {
  const controller = new AbortController(), workers = [];
  const running = removeVoice(song, { signal: controller.signal, threads: 2, fetchFile, decode: recording(noise(STEP * 5)), createWorker: () => { const worker = plainWorker({ delay: data => (data.left ? 30 : 0) }); workers.push(worker); return worker; }, onProgress: ({ done }) => { if (done > 0) controller.abort(); } });
  await assert.rejects(running, { name: 'AbortError' });
  assert.equal(workers.length, 3); assert.ok(workers.every(worker => !worker.alive));
});

test('failures are told in words that help', async () => {
  const run = options => removeVoice(song, { threads: 1, fetchFile, decode: recording(noise(RATE * 3)), createWorker: () => plainWorker(), ...options });
  await assert.rejects(run({ fetchFile: async () => { throw new TypeError('Failed to fetch'); } }), { name: 'NetworkError', message: /hace falta conexión/ });
  await assert.rejects(run({ fetchFile: async () => ({ ok: false, status: 503 }) }), { name: 'NetworkError' });
  await assert.rejects(run({ decode: recording(noise(1000)) }), { message: /menos de un segundo/ });
  await assert.rejects(run({ decode: async () => ({ length: RATE * 60 * 13, numberOfChannels: 1, getChannelData: () => new Float32Array(1) }) }), { message: /más de 12 minutos/ });
  await assert.rejects(run({ createWorker: () => plainWorker({ fail: data => (data.left ? { name: 'RangeError', message: 'Out of memory' } : null) }) }), { message: /sin memoria/ });
  await assert.rejects(run({ createWorker: () => plainWorker({ fail: data => (data.left ? { name: 'Error', message: 'x is not defined' } : null) }) }), { message: 'No se ha podido quitar la voz. Vuelve a intentarlo.' });
});

// ── El módulo de verdad ──────────────────────────────────────────────────────
test('the real network gives the same music with one thread or two, and a well-formed MP3', { timeout: 60000 }, async () => {
  const length = STEP * 2 + 90000;
  const left = noise(length), right = noise(length, 3);
  for (let i = 0; i < length; i++) { const chord = [220, 277.2, 329.6].reduce((sum, hz) => sum + Math.sin(2 * Math.PI * hz * i / RATE), 0) * .12; left[i] = left[i] * .1 + chord; right[i] = right[i] * .1 + chord; }
  const run = threads => removeVoice(song, { threads, fetchFile, decode: recording(left, right), createWorker: realWorker });
  const [one, two] = [await run(1), await run(2)];
  const [a, b] = await Promise.all([one, two].map(async r => new Uint8Array(await r.blob.arrayBuffer())));
  assert.deepEqual(a, b);
  assert.ok(one.voice.every(Number.isFinite));
  // Tramas de 192 kbps a 44,1 kHz, una detrás de otra hasta el final.
  let at = 0, frames = 0;
  while (at < a.length) {
    assert.equal(a[at], 0xff); assert.equal(a[at + 1] & 0xfa, 0xfa, `trama ${frames}`);
    assert.equal(a[at + 2] >> 4, 11); assert.equal(a[at + 2] >> 2 & 3, 0);
    at += Math.floor(144 * 192000 / RATE) + (a[at + 2] >> 1 & 1); frames++;
  }
  assert.equal(at, a.length);
  assert.ok(frames >= length / 1152 && frames <= length / 1152 + 4, `${frames} tramas`);
});

test('silence stays silent', { timeout: 60000 }, async () => {
  const { voice } = await removeVoice(song, { threads: 1, fetchFile, decode: recording(new Float32Array(RATE * 5)), createWorker: realWorker });
  assert.ok(voice.every(value => Math.abs(value) < 1e-4)); assert.equal(voice.length, RATE * 5 / 4); assert.equal(VOICE_RATE, 11025);
});

// ── La cola ──────────────────────────────────────────────────────────────────
const tracks = [{ title: 'Una', artist: 'A' }, { title: 'Dos', artist: 'B' }, { title: 'Tres', artist: 'C' }];
function bench({ full = false, study = async () => ({ notes: [], activity: new Uint8Array(10) }), findLyrics = async () => null } = {}, saved = new Map()) {
  const running = [], events = [];
  const store = {
    updateSettings: async (place, settings) => { if (full && settings.voiceless) throw new DOMException('lleno', 'QuotaExceededError'); const key = karaokeSongKey(place); saved.set(key, { ...saved.get(key), ...settings }); },
    get: async place => saved.get(karaokeSongKey(place)), getLegacy: async () => null, put: async () => {}, close() {},
  };
  const remove = (blob, { signal, onProgress }) => new Promise((resolve, reject) => {
    const work = { blob, onProgress, finish: () => resolve({ blob: new Blob(['sin voz'], { type: 'audio/mpeg' }), seconds: 200, voice: new Float32Array(4) }), fail: reject };
    signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
    running.push(work);
  });
  const jobs = new VoiceJobs({ store, remove, study, findLyrics });
  jobs.subscribe((job, event, result) => events.push([job.song.title, event, result?.message || '']));
  return { jobs, running, saved, events, store, findLyrics };
}

test('songs wait their turn, one at a time, and each is kept in its own place', async () => {
  const { jobs, running, saved, events } = bench();
  for (const track of tracks) jobs.add(track, { blob: song, name: `${track.title}.mp3` });
  await tick();
  assert.equal(running.length, 1); assert.equal(jobs.of(karaokeSongKey(tracks[1])).state.phase, 'queue');
  running[0].onProgress({ phase: 'work', done: .5, secondsLeft: 3 });
  assert.equal(jobs.of(karaokeSongKey(tracks[0])).state.done, .5);
  assert.equal(jobs.cancel(karaokeSongKey(tracks[1])), true);
  running[0].finish(); await until(() => running.length === 2);
  assert.equal(jobs.of(karaokeSongKey(tracks[0])), null);
  running[1].finish(); await until(() => saved.size === 2); await tick(5);
  assert.deepEqual([...saved.keys()], [karaokeSongKey(tracks[0]), karaokeSongKey(tracks[2])]);
  assert.equal(saved.get(karaokeSongKey(tracks[2])).voiceless.name, 'Tres.mp3');
  assert.deepEqual(events.filter(([, event]) => event !== 'progress'), [['Dos', 'cancel', ''], ['Una', 'done', ''], ['Tres', 'done', '']]);
});

test('a song that fails or does not fit does not stop the next one', async () => {
  const { jobs, running, events } = bench({ full: true });
  jobs.add(tracks[0], { blob: song, name: 'a' }); jobs.add(tracks[1], { blob: song, name: 'b' });
  await tick(); running[0].fail(new Error('No se puede leer este archivo.'));
  await until(() => running.length === 2); running[1].finish(); await until(() => events.filter(e => e[1] === 'error').length === 2);
  assert.deepEqual(events.filter(e => e[1] === 'error').map(e => e[2]), ['No se puede leer este archivo.', 'No queda espacio en el dispositivo para guardar la canción sin voz.']);
});

// ── En la pantalla de cantar ─────────────────────────────────────────────────
function studio(t, options, saved) {
  const all = bench(options, saved);
  const engine = new KaraokeBackingEngine({ store: all.store, jobs: all.jobs, findLyrics: all.findLyrics });
  engine.prepareMedia = async blob => ({ url: 'blob:prueba', audio: { currentTime: 0, duration: 200, volume: 1, paused: true, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; }, removeAttribute() {}, load() {}, blob } });
  t.after(() => engine.destroy());
  return { ...all, engine };
}
const lyrics = { lyricsChords: 'Una letra\nsin acordes', artist: 'Nadie' };
const mine = () => Object.assign(new Blob(['mi canción'], { type: 'audio/mpeg' }), { name: 'mi cancion.mp3' });

test('a file goes in with its voice and comes out without it', async t => {
  const { engine, running, saved } = studio(t);
  const track = { title: 'La mía', ...lyrics };
  await engine.loadSong(track);
  assert.equal(await engine.stripVoice(), false, 'sin archivo ni grabación no hay nada que hacer');
  assert.equal(await engine.stripVoice(mine()), true);
  const record = () => saved.get(karaokeSongKey(track));
  assert.equal(record().original.name, 'mi cancion.mp3', 'el original se guarda antes de empezar');
  assert.equal(engine.base, 'voiceless'); assert.equal(engine.ready, false); assert.equal(engine.job.phase, 'queue');
  await tick(); running[0].onProgress({ phase: 'work', done: .4, secondsLeft: 6 }); assert.equal(engine.job.done, .4);
  running[0].finish(); await until(() => engine.ready);
  assert.equal(engine.job, null); assert.equal(engine.bases[1].ready, true);
  assert.equal(engine.media.audio.blob, record().voiceless.blob);

  await engine.play(); engine.seek(42000);
  await engine.setGuide(true);
  assert.equal(engine.media.audio.blob, record().original.blob, 'con la voz para aprenderla');
  assert.equal(engine.currentTimeMs, 42000); assert.equal(engine.playing, true, 'y sigue sonando por donde iba');
  await engine.setGuide(false);
  assert.equal(engine.media.audio.blob, record().voiceless.blob); assert.equal(engine.currentTimeMs, 42000);

  assert.equal(await engine.removeFile(), true);
  assert.equal(record().original, null); assert.equal(record().voiceless, null); assert.equal(engine.ready, false);
});

test('the work goes on while another song is open and is there on coming back', async t => {
  const { engine, running } = studio(t);
  const first = { title: 'Primera', ...lyrics }, second = { title: 'Segunda', ...lyrics };
  await engine.loadSong(first); await engine.stripVoice(mine()); await tick();
  await engine.loadSong(second);
  assert.equal(engine.job, null); assert.equal(engine.ready, false);
  running[0].finish(); await tick(10);
  assert.equal(engine.ready, false, 'lo de una canción no aparece en otra');
  await engine.loadSong(first);
  assert.equal(engine.base, 'voiceless'); assert.equal(engine.ready, true);
});

test('an interrupted song can be finished without looking for the file again', async t => {
  const { engine, running, saved, jobs } = studio(t);
  const track = { title: 'A medias', ...lyrics };
  await engine.loadSong(track); await engine.stripVoice(mine()); await tick();
  assert.equal(engine.cancelStrip(), true);
  assert.equal(engine.job, null); assert.equal(engine.original.name, 'mi cancion.mp3'); assert.equal(engine.ready, false);
  await engine.loadSong({ title: 'Otra', ...lyrics }); await engine.loadSong(track);
  assert.equal(engine.base, 'voiceless', 'vuelve adonde lo dejó');
  assert.equal(await engine.stripVoice(), true); await until(() => running.length === 2);
  running[1].finish(); await until(() => engine.ready);
  assert.equal(jobs.queue.length, 0); assert.ok(saved.get(karaokeSongKey(track)).voiceless.blob);
});

test('a recording that is already here is not stored twice', async t => {
  const { engine, saved, running, store } = studio(t);
  const track = { title: 'Preparada', ...lyrics };
  await store.updateSettings(track, { blob: song, name: 'Alguien · Preparada · original con voz', base: 'karaoke' });
  await engine.loadSong(track); assert.equal(engine.base, 'karaoke');
  await engine.stripVoice(); await tick();
  const record = saved.get(karaokeSongKey(track));
  assert.deepEqual(record.original, { from: 'karaoke', name: 'Alguien · Preparada' }); assert.equal(running[0].blob, song);
  running[0].finish(); await until(() => engine.ready);
  await engine.setGuide(true); assert.equal(engine.media.audio.blob, song);
  assert.equal(engine.bases[2].ready, true, 'la grabación con voz sigue en su pestaña');
});

test('a full device keeps what was already saved and says so', async t => {
  const { engine, running } = studio(t, { full: true });
  const track = { title: 'No cabe', ...lyrics };
  await engine.loadSong(track); await engine.stripVoice(mine()); await tick(); running[0].finish(); await until(() => engine.error);
  assert.match(engine.error, /No queda espacio/); assert.equal(engine.ready, false); assert.equal(engine.original.name, 'mi cancion.mp3');
});

// ── Lo que se aprende de la voz ──────────────────────────────────────────────
const VOICE = 11025;
/** Una voz de laboratorio: vocal con armónicos, vibrato y un poco de soplo, y silencio entre notas. */
function sing(notes, seconds) {
  const out = noise(Math.round(seconds * VOICE), 5).map(value => value * .002);
  for (const { at, long, midi, vibrato = .25 } of notes) {
    let phase = 0;
    for (let i = 0, from = Math.round(at * VOICE), count = Math.round(long * VOICE); i < count; i++) {
      const t = i / VOICE, hz = 440 * 2 ** ((midi - 69 + vibrato * Math.sin(2 * Math.PI * 5.5 * t)) / 12);
      phase += hz / VOICE;
      const edge = Math.min(1, t / .03, (long - t) / .05);
      let value = 0;
      for (let k = 1; k <= 8 && k * hz < VOICE / 2; k++) value += Math.sin(2 * Math.PI * k * phase) / k;
      out[from + i] += value * .16 * edge;
    }
  }
  return out;
}
const melody = [[.5, .6, 57], [1.2, .4, 60], [1.7, .9, 64], [3.4, .35, 62], [3.85, .35, 62], [4.3, 1.4, 55], [6.6, .5, 69], [7.2, .5, 67], [7.8, 1.2, 45]].map(([at, long, midi]) => ({ at, long, midi }));

test('the notes that are sung are the notes that come out', async () => {
  const notes = sungNotes(await listen(sing(melody, 10)));
  assert.equal(notes.length, melody.length, JSON.stringify(notes));
  notes.forEach((note, i) => {
    const { at, long, midi } = melody[i];
    assert.equal(note.midi, midi);
    assert.ok(Math.abs(note.startTime - at * 1000) < 60 && Math.abs(note.startTime + note.duration - (at + long) * 1000) < 80, `nota ${i}: ${note.startTime}+${note.duration}`);
  });
});

test('a wide vibrato is one note and noise is none', async () => {
  assert.equal(sungNotes(await listen(sing([{ at: 1, long: 2, midi: 60, vibrato: .6 }], 4))).length, 1);
  assert.deepEqual(sungNotes(await listen(noise(VOICE * 4))), []);
  assert.deepEqual(sungNotes(await listen(new Float32Array(100))), []);
});

test('listening gives way to the screen and can be cancelled', async () => {
  let rests = 0;
  const controller = new AbortController();
  await assert.rejects(listen(sing(melody, 10), { rest: async () => { rests += 1; if (rests === 2) controller.abort(); }, signal: controller.signal }), { name: 'AbortError' });
});

// Quince líneas de tres segundos, con un solo de diez a la mitad, contadas en veinteavos de segundo.
const verse = Array.from({ length: 15 }, (_, i) => ({ startTime: 8000 + i * 4000 + (i > 7 ? 10000 : 0) + (i % 3) * 300, duration: 3000, text: `palabras de la línea número ${i}` }));
function voiceOf(lines, seconds) {
  const out = new Float32Array(seconds * 20);
  for (const line of lines) for (let t = Math.round(line.startTime / 50); t < (line.startTime + line.duration) / 50; t++) out[t] = t % 7 ? .9 : .5;
  return out;
}

test('lyrics timed for another version land where this one is sung', () => {
  const activity = voiceOf(verse, 90);
  const check = (given, name, limit = 120) => {
    const { lines, sure } = fitLines(given, activity);
    assert.equal(lines.length, verse.length); assert.ok(sure > .9, `${name}: ${sure}`);
    lines.forEach((line, i) => { assert.equal(line.text, verse[i].text); assert.ok(Math.abs(line.startTime - verse[i].startTime) <= limit, `${name}, línea ${i}: ${line.startTime} y es ${verse[i].startTime}`); });
  };
  check(verse, 'la misma');
  check(verse.map(line => ({ ...line, startTime: line.startTime + 21000 })), 'con una intro más larga');
  check(verse.map(line => ({ ...line, startTime: Math.max(0, line.startTime - 7400) })), 'sin intro');
  check(verse.map((line, i) => ({ ...line, startTime: line.startTime - (i > 7 ? 10000 : 0) })), 'sin el solo');
  check(verse.map((line, i) => ({ ...line, startTime: line.startTime + (i % 2 ? 250 : -250) })), 'marcada a ojo');
});

test('lines tapped late and unevenly land where the voice comes in, and end where it stops', () => {
  const activity = voiceOf(verse, 90), late = [310, 220, 400, 280, 350, 190, 330, 260];
  const marks = verse.map((line, i) => ({ ...line, startTime: line.startTime + late[i % late.length], duration: 4000 }));
  snapLines(marks, activity).forEach((line, i) => {
    assert.equal(line.text, verse[i].text);
    assert.ok(Math.abs(line.startTime - verse[i].startTime) <= 100, `línea ${i}: ${line.startTime} y es ${verse[i].startTime}`);
    assert.ok(Math.abs(line.duration - 3000) <= 160, `línea ${i} dura ${line.duration}`);
  });
  // Donde no se oye ninguna entrada, vale lo que se tocó.
  const [quiet] = snapLines([{ startTime: 5000, duration: 900, text: 'hablada' }], new Float32Array(400));
  assert.ok(Math.abs(quiet.startTime - 4900) <= 50, String(quiet.startTime));
});

test('silences in the lyrics are not lines, and too little to go on gives nothing', () => {
  const given = verse.flatMap(line => [line, { startTime: line.startTime + 3100, text: '♪' }]);
  const { lines } = fitLines(given, voiceOf(verse, 90));
  assert.equal(lines.length, verse.length);
  for (let i = 1; i < lines.length; i++) assert.ok(lines[i].startTime >= lines[i - 1].startTime + lines[i - 1].duration);
  assert.equal(fitLines(verse.slice(0, 1), voiceOf(verse, 90)), null); assert.equal(fitLines(verse, new Float32Array(50)), null);
});

test('notes outside the lyrics are left out', () => {
  const at = startTime => ({ startTime, duration: 200, midi: 60 });
  assert.deepEqual(notesWithin([at(1000), at(7600), at(9000), at(11500), at(12000), at(30000)], verse.slice(0, 1)).map(n => n.startTime), [7600, 9000, 11500]);
  assert.equal(notesWithin([at(1000)], []).length, 1);
});

// ── Letra de internet ────────────────────────────────────────────────────────
test('the synced lyrics are those of the closest version of that song and artist', async () => {
  const asked = [];
  const row = (extra = {}) => ({ id: 1, trackName: 'Zombie', artistName: 'The Cranberries', duration: 300, instrumental: false, syncedLyrics: '[00:10.00]Una línea\n[00:14.00]\n[00:20.50]Otra línea', ...extra });
  const request = list => async url => { asked.push(decodeURIComponent(url)); return { ok: true, json: async () => list }; };
  const found = await findSyncedLyrics({ title: 'Zombie', artist: 'The Cranberries' }, 247, { request: request([row(), row({ id: 2, duration: 246 }), row({ id: 3, duration: 247, syncedLyrics: null }), row({ id: 4, duration: 247, artistName: 'Miserable' }), row({ id: 5, duration: 247, instrumental: true })]) });
  assert.equal(found.id, 2); assert.deepEqual(found.lines.map(l => [l.startTime, l.text]), [[10000, 'Una línea'], [14000, ''], [20500, 'Otra línea']]);
  assert.ok(asked.every(url => url.startsWith('https://lrclib.net/api/search?track_name=Zombie&artist_name=The Cranberries')));
  asked.length = 0;
  assert.equal(await findSyncedLyrics({ title: 'Zombie (Remastered 2018)', artist: 'The Cranberries' }, 0, { request: request([]) }), null);
  assert.equal(asked.length, 2, 'prueba también sin el apellido del disco');
  assert.equal(await findSyncedLyrics({ title: 'Mía' }), null, 'sin artista no se pregunta');
  // Con el mismo artista, un título más largo que contiene al otro es otra canción.
  const girls = [row({ id: 6, trackName: 'Another Girl', artistName: 'The Beatles', duration: 150 }), row({ id: 7, trackName: 'Girl - Remastered 2009', artistName: 'Beatles', duration: 153 })];
  assert.equal((await findSyncedLyrics({ title: 'Girl', artist: 'The Beatles' }, 150, { request: request(girls) })).id, 7);
  assert.equal(await findSyncedLyrics({ title: 'Zombie', artist: 'Queen' }, 0, { request: request([row({ artistName: 'Queensrÿche' })]) }), null);
  await assert.rejects(findSyncedLyrics({ title: 'A', artist: 'B' }, 0, { request: async () => ({ ok: false, status: 500 }) }));
});

test('lyrics that nobody has timed come whole, to be marked by hand', async () => {
  const list = [{ id: 1, trackName: 'Mía', artistName: 'Yo', duration: 180, plainLyrics: 'Una\n\nOtra\r\nY otra' }, { id: 2, trackName: 'Mía', artistName: 'Yo', duration: 240, syncedLyrics: '', plainLyrics: 'No' }];
  const found = await findSyncedLyrics({ title: 'Mía', artist: 'Yo' }, 181, { request: async () => ({ ok: true, json: async () => list }) });
  assert.equal(found.id, 1); assert.deepEqual(found.lines, []); assert.deepEqual(found.text, ['Una', 'Otra', 'Y otra']);
});

const heard = { study: async () => ({ notes: verse.map(line => ({ startTime: line.startTime + 200, duration: 400, midi: 62, text: '' })), activity: Uint8Array.from(voiceOf(verse, 200), v => v * 255) }) };
const shifted = ms => verse.map(line => ({ ...line, startTime: line.startTime + ms }));

test('your recording gets its lyrics in time and its own melody to score', async t => {
  const { engine, running } = studio(t, { ...heard, findLyrics: async (_, seconds) => { assert.equal(seconds, 200); return { source: 'LRCLIB', id: 9, seconds: 214, lines: shifted(14000) }; } });
  await engine.loadSong({ title: 'La mía', ...lyrics });
  await engine.stripVoice(mine()); await tick(); running[0].finish(); await until(() => engine.ready);
  assert.equal(engine.timingFrom, 'net'); assert.equal(engine.fitted, true); assert.equal(engine.timeline.timingIsEstimated, false);
  engine.timeline.lyricLines.forEach((line, i) => assert.ok(Math.abs(line.startTime - verse[i].startTime) <= 120));
  assert.equal(engine.notes.length, verse.length); assert.equal(engine.melodyIsHeard, true);
});

test('a melody written for another version moves with its lines', async t => {
  const { engine, running } = studio(t, heard);
  const written = shifted(9000).map(line => ({ startTime: line.startTime + 500, duration: 300, midi: 65, text: 'la' }));
  await engine.loadSong({ title: 'De la comunidad', ...lyrics, lyricCues: shifted(9000), vocalMelody: written });
  await engine.stripVoice(mine()); await tick(); running[0].finish(); await until(() => engine.ready);
  assert.equal(engine.melodyIsHeard, false);
  engine.notes.forEach((note, i) => { assert.equal(note.midi, 65); assert.ok(Math.abs(note.startTime - verse[i].startTime - 500) <= 130, `${i}: ${note.startTime}`); });
});

test('without lyrics on the net it still plays, and asks again another day', async t => {
  let asked = 0;
  const { engine, running, saved } = studio(t, { ...heard, findLyrics: async () => { asked += 1; throw new TypeError('sin conexión'); } });
  const track = { title: 'Sin red', ...lyrics };
  await engine.loadSong(track);
  await engine.stripVoice(mine()); await tick(); running[0].finish(); await until(() => engine.ready && asked === 2);
  assert.equal(engine.timeline.timingIsEstimated, true); assert.equal('cues' in saved.get(karaokeSongKey(track)), false);
});

test('lyrics that arrive while singing wait for the pause', async t => {
  let answer;
  const { engine, store } = studio(t, { findLyrics: () => new Promise(resolve => { answer = resolve; }) });
  const track = { title: 'Pista mía', ...lyrics };
  await store.updateSettings(track, { blob: song, name: 'pista.mp3', base: 'karaoke' });
  await engine.loadSong(track); await engine.play();
  const before = engine.timeline; answer({ source: 'LRCLIB', id: 3, seconds: 200, lines: shifted(0) }); await tick(5);
  assert.equal(engine.timeline, before); engine.pause();
  assert.equal(engine.timeline.lyricLines.length, verse.length); assert.equal(engine.fitted, false, 'sin voz que escuchar se usan tal cual');
});

test('lines marked by hand are for that recording, and can be forgotten', async t => {
  const { engine, running, saved } = studio(t, { ...heard, findLyrics: async () => ({ source: 'LRCLIB', id: 4, seconds: 200, lines: [], text: verse.map(line => line.text) }) });
  const track = { title: 'A mano', ...lyrics };
  await engine.loadSong(track);
  await engine.stripVoice(mine()); await tick(); running[0].finish(); await until(() => engine.ready);
  assert.equal(engine.timeline.timingIsEstimated, true); assert.deepEqual(engine.words, verse.map(line => line.text), 'la letra entera, no la de la hoja');
  assert.equal(await engine.saveMarks(shifted(300)), true);
  assert.equal(engine.timingFrom, 'marks'); assert.equal(engine.timeline.timingIsEstimated, false); assert.equal(engine.notes.length, verse.length);
  engine.timeline.lyricLines.forEach((line, i) => assert.ok(Math.abs(line.startTime - verse[i].startTime) <= 100, `${i}: ${line.startTime}`));
  // Se conservan al volver a abrir la canción, y otra grabación con otra duración no los usa.
  const again = studio(t, {}, saved).engine; await again.loadSong(track);
  assert.equal(again.timingFrom, 'marks');
  again.record.marks.voiceless.durationMs += 4000; again.readRecording(); assert.equal(again.timingFrom, '');
  await engine.saveMarks(null); assert.equal(engine.timeline.timingIsEstimated, true); assert.equal(saved.get(karaokeSongKey(track)).marks.voiceless, null);
});

test('the voice of a recording is studied from start to end', async () => {
  const { notes, activity } = await studyVoice(sing(melody, 12));
  assert.equal(notes.length, melody.length); assert.ok(activity instanceof Uint8Array); assert.ok(Math.abs(activity.length - 240) <= 3);
  assert.ok(activity[15] > 128 && activity[55] < 40, `${activity[15]} ${activity[55]}`);
});

test('an old browser is told before choosing a file', () => {
  assert.equal(canRemoveVoice(), false, 'aquí no hay Worker del navegador');
});
