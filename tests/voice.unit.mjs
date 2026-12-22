import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { canRemoveVoice, removeVoice, VOICE_RATE } from '../src/audio/voice/VoiceRemover.js';
import { VoiceJobs } from '../src/audio/voice/VoiceJobs.js';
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
function bench({ full = false } = {}) {
  const running = [], saved = new Map(), events = [];
  const store = {
    updateSettings: async (place, settings) => { if (full && settings.voiceless) throw new DOMException('lleno', 'QuotaExceededError'); const key = karaokeSongKey(place); saved.set(key, { ...saved.get(key), ...settings }); },
    get: async place => saved.get(karaokeSongKey(place)), getLegacy: async () => null, put: async () => {}, close() {},
  };
  const remove = (blob, { signal, onProgress }) => new Promise((resolve, reject) => {
    const work = { blob, onProgress, finish: () => resolve({ blob: new Blob(['sin voz'], { type: 'audio/mpeg' }), seconds: 200, voice: new Float32Array(4) }), fail: reject };
    signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
    running.push(work);
  });
  const jobs = new VoiceJobs({ store, remove });
  jobs.subscribe((job, event, result) => events.push([job.song.title, event, result?.message || '']));
  return { jobs, running, saved, events, store };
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
function studio(t, options) {
  const all = bench(options);
  const engine = new KaraokeBackingEngine({ store: all.store, jobs: all.jobs });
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

test('an old browser is told before choosing a file', () => {
  assert.equal(canRemoveVoice(), false, 'aquí no hay Worker del navegador');
});
