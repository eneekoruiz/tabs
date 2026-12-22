// Sincronía bajo condiciones reales: pestaña en segundo plano, interrupciones
// del sistema (llamada, pantalla bloqueada en iOS), latencia de salida
// (auriculares Bluetooth) y relojes de audio que avanzan a saltos (WebKit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayAlongEngine } from '../src/playalong/PlayAlongEngine.js';
import { buildPlayAlong } from '../src/playalong/PlayAlongModel.js';
import { KaraokeBackingEngine } from '../src/audio/KaraokeBackingEngine.js';

/** A Web Audio stand-in that records when every source starts. */
class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'running';
    this.outputLatency = 0;
    this.starts = [];
    this.listeners = {};
    this.destination = this._node();
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  emit(type) { for (const fn of this.listeners[type] || []) fn(); }
  setState(state) { this.state = state; this.emit('statechange'); }
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
  _param(value = 0) {
    return { value, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} };
  }
  _node(extra = {}) {
    const ctx = this;
    return {
      gain: ctx._param(1), frequency: ctx._param(440), Q: ctx._param(1), delayTime: ctx._param(0),
      threshold: ctx._param(0), ratio: ctx._param(1), attack: ctx._param(0), release: ctx._param(0),
      connect(target) { return target || this; }, disconnect() {},
      start(time = 0) { ctx.starts.push(time); }, stop() {},
      ...extra,
    };
  }
  createGain() { return this._node(); }
  createDynamicsCompressor() { return this._node(); }
  createDelay() { return this._node(); }
  createBiquadFilter() { return this._node(); }
  createOscillator() { return this._node(); }
  createBufferSource() { return this._node({ buffer: null }); }
  createBuffer(channels, length) {
    const data = new Float32Array(length);
    return { duration: length / this.sampleRate, getChannelData: () => data };
  }
}

globalThis.window = globalThis.window || globalThis;
window.AudioContext = FakeAudioContext;

const sheet = Array.from({ length: 16 }, () => '[G]uno dos tres [C]cuatro cinco seis').join('\n');

function playAlong() {
  const intervals = [];
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  globalThis.setInterval = fn => { intervals.push(fn); return intervals.length; };
  globalThis.clearInterval = () => {};
  const engine = new PlayAlongEngine();
  engine.load(buildPlayAlong({ lyricsChords: sheet, tempo: 120 }));
  return { engine, restore: () => { globalThis.setInterval = realSet; globalThis.clearInterval = realClear; } };
}

test('play along: a late timer skips the missed cells instead of playing them in a burst', async () => {
  const { engine, restore } = playAlong();
  try {
    await engine.play({ countIn: false });
    const ctx = engine.ctx;
    ctx.starts.length = 0;
    // The tab went to the background: the next tick arrives 3 s late.
    ctx.currentTime = 3;
    engine._schedule();
    const past = ctx.starts.filter(t => t < ctx.currentTime - 0.021);
    assert.equal(past.length, 0, `no note may be scheduled in the past (got ${past.length})`);
    assert.ok(ctx.starts.some(t => t >= 3), 'it keeps playing from where the music is now');
    // The cursor follows the audio clock, so the highlighted bar is the heard one.
    const expected = (3 - 0.06) / engine.cellDuration;
    assert.ok(Math.abs(engine.position() - expected) < 1.01, `position ${engine.position()} ≈ ${expected}`);
  } finally { engine.stop(); restore(); }
});

test('play along: an iOS interruption pauses at the heard cell and tells the UI', async () => {
  const { engine, restore } = playAlong();
  let interrupted = 0;
  engine.onInterrupted = () => { interrupted += 1; };
  try {
    await engine.play({ countIn: false });
    const ctx = engine.ctx;
    ctx.currentTime = 2;
    engine._schedule();
    const heard = Math.floor(engine.position());
    ctx.setState('interrupted');
    assert.equal(engine.isPlaying, false);
    assert.equal(interrupted, 1);
    assert.equal(engine.cursorCell, heard, 'resumes from the same cell');
    ctx.currentTime = 30; // the clock may jump while suspended
    assert.equal(engine.position(), heard);
  } finally { engine.stop(); restore(); }
});

test('play along: output latency is taken off the highlighted position', async () => {
  const { engine, restore } = playAlong();
  try {
    await engine.play({ countIn: false });
    const ctx = engine.ctx;
    ctx.currentTime = 2;
    engine._schedule();
    const plain = engine.position();
    ctx.outputLatency = 0.2; // Bluetooth headphones
    const late = engine.position();
    assert.ok(Math.abs((plain - late) * engine.cellDuration - 0.2) < 1e-6, 'the cursor waits for what is heard');
  } finally { engine.stop(); restore(); }
});

test('play along: the tempo trainer speeds up each loop pass without a jump or a gap', async () => {
  const { engine, restore } = playAlong();
  const changes = [];
  engine.onSpeedChange = speed => changes.push(speed);
  try {
    engine.setSpeed(0.6);
    engine.setLoop({ startBar: 0, endBar: 2 });
    engine.setTrainer({ step: 0.05, target: 1 });
    await engine.play({ countIn: false });
    const ctx = engine.ctx;
    const cpb = engine.model.meter.cellsPerBar;
    const times = [];
    const cells = [];
    // Run long enough for several passes, one tick at a time.
    for (let t = 0; t < 90; t += 0.025) {
      ctx.currentTime = t;
      engine._schedule();
    }
    for (const mark of engine._marks) { times.push(mark.time); cells.push(mark.cell); }
    assert.deepEqual(changes.slice(0, 3), [0.65, 0.7, 0.75]);
    assert.equal(changes.at(-1), 1, 'it stops at the original tempo');
    assert.ok(changes.every(speed => speed <= 1));
    // Each pass repeats the looped bars, and every gap is one cell at the speed of its pass.
    assert.ok(cells.every(cell => cell >= 0 && cell < 2 * cpb));
    for (let i = 1; i < engine._marks.length; i++) {
      const gap = times[i] - times[i - 1];
      assert.ok(Math.abs(gap - engine._marks[i - 1].dur) < 1e-9, `gap ${gap} = duration of the cell before`);
    }
    // The cursor stays on the beat while the speed changes under it.
    const last = engine._marks.at(-1);
    ctx.currentTime = last.time + last.dur / 2 + (ctx.outputLatency || 0);
    assert.ok(Math.abs(engine.position() - (last.cell + 0.5)) < 1e-6);
    engine.setTrainer(null);
    assert.equal(engine.trainer, null);
  } finally { engine.stop(); restore(); }
});

const memoryStore = () => {
  let record;
  return { get: async () => record, put: async (_, value) => { record = structuredClone(value); },
    updateSettings: async (_, value) => { record = { ...record, ...structuredClone(value) }; }, close() {} };
};
const song = () => ({ title: 'Sync fixture', artist: 'Test', tempo: 120, lyricsChords: Array(12).fill('[C]One two three four').join('\n') });

test('karaoke synth: lyrics follow what is heard, and pause resumes from it', async () => {
  const engine = new KaraokeBackingEngine({ store: memoryStore() });
  await engine.loadSong(song());
  engine.setMode('synth');
  engine.context = new FakeAudioContext();
  engine.master = engine.context.createGain();
  await engine.play();
  engine.context.currentTime = 2;
  engine.context.outputLatency = 0.15;
  assert.equal(engine.currentTimeMs, 2000);
  assert.equal(engine.lyricTimeMs, 1850);
  engine.pause();
  assert.equal(engine.currentTimeMs, 1850, 'resume from the heard position, not the scheduled one');
  assert.equal(engine.lyricTimeMs, 1850, 'no jump on pause');
  engine.destroy();
});

test('karaoke recording: a coarse audio clock is smoothed, bounded and never steps back', async () => {
  const engine = new KaraokeBackingEngine({ store: memoryStore() });
  await engine.loadSong(song());
  const audio = { currentTime: 4, duration: 60, volume: 1, paused: false, seeking: false, readyState: 4, playbackRate: 1,
    pause() { this.paused = true; this.onpause?.(); }, play: async () => {}, removeAttribute() {}, load() {} };
  engine.media = { audio, url: 'blob:test' }; engine.mode = 'local'; engine.attachMedia();
  engine.playing = true;
  let now = 1000;
  const realPerformance = globalThis.performance;
  Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
  try {
    assert.equal(engine.currentTimeMs, 4000);
    now += 120; // currentTime has not moved yet (WebKit)
    assert.equal(engine.currentTimeMs, 4120, 'projected between coarse updates');
    now += 1000; // a stall: never run more than 250 ms ahead of the real value
    assert.equal(engine.currentTimeMs, 4250);
    audio.currentTime = 4.23; now += 5; // a fresh value slightly behind what was shown
    assert.equal(engine.currentTimeMs, 4250, 'no visible step backwards');
    audio.currentTime = 9; now += 10; // a real seek forward is followed at once
    assert.equal(engine.currentTimeMs, 9000);
    // The system pauses the recording (a call, headphones unplugged).
    audio.pause();
    assert.equal(engine.playing, false);
    assert.equal(engine.currentTimeMs, 9000);
  } finally {
    Object.defineProperty(globalThis, 'performance', { value: realPerformance, configurable: true });
    engine.destroy();
  }
});

test('karaoke synth: an iOS interruption pauses the transport', async () => {
  const engine = new KaraokeBackingEngine({ store: memoryStore() });
  await engine.loadSong(song());
  engine.setMode('synth');
  // Let play() build its own context so the interruption listener is attached.
  engine.context = null;
  await engine.play();
  engine.context.currentTime = 1.5;
  engine.context.setState('interrupted');
  assert.equal(engine.playing, false);
  assert.equal(engine.currentTimeMs, 1500);
  engine.destroy();
});
