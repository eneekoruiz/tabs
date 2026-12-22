// Motor de audio del Play Along: toca de verdad el cifrado con el patrón elegido.
// Guitarra/ukelele por síntesis Karplus-Strong (cuerda pulsada), bajo, batería y clic,
// todo programado en Web Audio con antelación para que el pulso no dependa del hilo de la UI.
import { ChordSvgRenderer } from '../tools/chord/ChordSvgRenderer.js';
import { parseChord, STRING_TUNINGS } from '../tools/chord/ChordTheory.js';
import { chordAtCell } from './PlayAlongModel.js';
import { preparePlayback, resumeAudio } from '../audio/AudioSession.js';

const LOOKAHEAD = 0.14;
const TICK_MS = 25;
// How late a cell may still be played (s). Later than this it is skipped.
const LATE_TOLERANCE = 0.02;
const PIANO_KEYS = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

const midiToFreq = midi => 440 * Math.pow(2, (midi - 69) / 12);

export class PlayAlongEngine {
  constructor({ onEnded = () => {}, onCell = () => {}, onInterrupted = () => {}, onSpeedChange = () => {} } = {}) {
    this.onEnded = onEnded;
    this.onSpeedChange = onSpeedChange;
    this.onInterrupted = onInterrupted;
    this.onCell = onCell;
    this.ctx = null;
    this.model = null;
    this.instrument = 'guitar';
    this.pattern = 'D.DU.UDU';
    this.speed = 1;
    this.loop = null; // { startBar, endBar }
    this.trainer = null; // { step, target }: sube la velocidad en cada vuelta del bucle
    this.mix = { guitar: true, bass: true, drums: true, click: false };
    this.countIn = true;
    this.isPlaying = false;
    this.cursorCell = 0; // posición cuando está parado
    this._timer = null;
    this._marks = []; // [{ time, cell }] para traducir reloj de audio → celda
    this._sources = new Set();
    this._ringing = [];
    this._ksCache = new Map();
    this._endTime = null;
  }

  _context() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      const master = this.ctx.createGain();
      master.gain.value = 0.9;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
      master.connect(comp).connect(this.ctx.destination);
      // iOS suspends ("interrupted") the context on a call, Siri or the lock
      // screen, and the audio clock stops. Pause where the music actually
      // was, so resuming starts from the same bar instead of jumping.
      this.ctx.addEventListener?.('statechange', () => {
        if (this.isPlaying && this.ctx.state !== 'running') {
          this.pause();
          this.onInterrupted();
        }
      });
      this.master = master;
      this.buses = {};
      for (const name of ['guitar', 'bass', 'drums', 'click']) {
        const g = this.ctx.createGain();
        g.gain.value = this.mix[name] ? 1 : 0;
        g.connect(master);
        this.buses[name] = g;
      }
      // Un poco de sala para la guitarra.
      const delay = this.ctx.createDelay(0.2); delay.delayTime.value = 0.045;
      const fb = this.ctx.createGain(); fb.gain.value = 0.18;
      const wet = this.ctx.createGain(); wet.gain.value = 0.16;
      this.buses.guitar.connect(delay); delay.connect(fb).connect(delay); delay.connect(wet).connect(master);
    }
    return this.ctx;
  }

  load(model, { instrument } = {}) {
    this.stop();
    this.model = model;
    if (instrument) this.instrument = instrument;
    this.cursorCell = 0;
    this.loop = null;
  }

  setInstrument(instrument) { this.instrument = ['guitar', 'ukulele', 'piano'].includes(instrument) ? instrument : 'guitar'; }
  setPattern(cells) {
    if (typeof cells !== 'string' || !cells.length) return;
    this.pattern = cells;
    // En punteo el pulgar ya hace el bajo: el bajo eléctrico se calla para no embarrar.
    this._patternPicks = /[BTP]/.test(cells);
  }
  setCountIn(on) { this.countIn = Boolean(on); }

  setMix(partial) {
    Object.assign(this.mix, partial);
    if (this.ctx) for (const [name, bus] of Object.entries(this.buses)) bus.gain.setTargetAtTime(this.mix[name] ? 1 : 0, this.ctx.currentTime, 0.02);
  }

  get cellDuration() { return (this.model?.cellSeconds || 0.33) / this.speed; }

  setSpeed(rate) {
    const next = Math.max(0.4, Math.min(1.5, Number(rate) || 1));
    if (next === this.speed) return;
    const here = this.isPlaying ? Math.max(0, Math.floor(this.position())) : null;
    this.speed = next;
    if (here !== null) this._restartAt(here, false);
  }

  /** Entrenador de tempo: cada vez que el bucle vuelve a empezar, un poco más rápido. */
  setTrainer(trainer) {
    const step = Number(trainer?.step);
    this.trainer = step > 0 ? { step, target: Math.max(0.4, Math.min(1.5, Number(trainer.target) || 1)) } : null;
  }

  setLoop(range) {
    this.loop = range && range.endBar > range.startBar ? { startBar: range.startBar, endBar: range.endBar } : null;
    if (this.loop && this.isPlaying) {
      const pos = this.position();
      const cpb = this.model.meter.cellsPerBar;
      if (pos < this.loop.startBar * cpb || pos >= this.loop.endBar * cpb) this._restartAt(this.loop.startBar * cpb, false);
    }
  }

  // Celda (con decimales) que suena ahora mismo. Negativa durante la cuenta atrás.
  position() {
    if (!this.isPlaying || !this.ctx) return this.cursorCell;
    const now = this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
    let mark = null;
    for (let i = this._marks.length - 1; i >= 0; i -= 1) if (this._marks[i].time <= now) { mark = this._marks[i]; break; }
    if (!mark) {
      const first = this._marks[0];
      return first ? first.cell - (first.time - now) / this.cellDuration : this.cursorCell;
    }
    return mark.cell + Math.min(mark.span || 1, (now - mark.time) / (mark.dur || this.cellDuration));
  }

  async play({ countIn = this.countIn } = {}) {
    if (!this.model || !this.model.totalCells) return;
    const ctx = this._context();
    preparePlayback();
    if (ctx.state !== 'running') await resumeAudio(ctx);
    if (this.isPlaying) return;
    let start = Math.floor(this.cursorCell);
    if (start >= this.model.totalCells) start = 0;
    if (this.loop) {
      const cpb = this.model.meter.cellsPerBar;
      if (start < this.loop.startBar * cpb || start >= this.loop.endBar * cpb) start = this.loop.startBar * cpb;
    }
    this._restartAt(start, countIn);
  }

  _restartAt(cell, withCountIn) {
    const ctx = this._context();
    this._silence();
    this.isPlaying = true;
    this._marks = [];
    this._endTime = null;
    let t = ctx.currentTime + 0.06;
    if (withCountIn) {
      const { beatsPerBar, cellsPerBeat } = this.model.meter;
      for (let b = 0; b < beatsPerBar; b += 1) {
        this._click(t + b * cellsPerBeat * this.cellDuration, b === 0, 1.2);
        this._marks.push({ time: t + b * cellsPerBeat * this.cellDuration, cell: cell - (beatsPerBar - b) * cellsPerBeat, span: cellsPerBeat, dur: this.cellDuration });
      }
      t += beatsPerBar * cellsPerBeat * this.cellDuration;
    }
    this._nextCell = Math.floor(cell);
    this._nextTime = t;
    clearInterval(this._timer);
    this._timer = setInterval(() => this._schedule(), TICK_MS);
    this._schedule();
  }

  _schedule() {
    if (!this.isPlaying) return;
    const ctx = this.ctx;
    const model = this.model;
    const cpb = model.meter.cellsPerBar;
    while (this._nextTime < ctx.currentTime + LOOKAHEAD) {
      if (this.loop && this._nextCell >= this.loop.endBar * cpb) {
        this._nextCell = this.loop.startBar * cpb;
        // The new speed applies from the first cell of the next pass: cells
        // already scheduled keep theirs, so nothing jumps or restarts.
        if (this.trainer && this.speed < this.trainer.target) {
          this.speed = Math.min(this.trainer.target, Math.round((this.speed + this.trainer.step) * 100) / 100);
          this.onSpeedChange(this.speed);
        }
      }
      if (this._nextCell >= model.totalCells) {
        if (this._endTime === null) this._endTime = this._nextTime + this.cellDuration * 4;
        break;
      }
      // A throttled timer (background tab, busy main thread) can wake up
      // late: cells whose time has already passed are skipped silently, so
      // the band never plays a burst of missed notes to catch up.
      if (this._nextTime >= ctx.currentTime - LATE_TOLERANCE) this._playCell(this._nextCell, this._nextTime);
      this._marks.push({ time: this._nextTime, cell: this._nextCell, span: 1, dur: this.cellDuration });
      if (this._marks.length > 96) this._marks.splice(0, this._marks.length - 96);
      this._nextCell += 1;
      this._nextTime += this.cellDuration;
    }
    if (this._endTime !== null && ctx.currentTime >= this._endTime) {
      this.stop();
      this.cursorCell = 0;
      this.onEnded();
    }
  }

  _playCell(absCell, time) {
    const { meter } = this.model;
    const cell = absCell % meter.cellsPerBar;
    const slot = chordAtCell(this.model, absCell);
    const chord = slot?.chord;
    const onBeat = cell % meter.cellsPerBeat === 0;
    const beat = Math.floor(cell / meter.cellsPerBeat);
    const changed = slot && cell === slot.startCell && !slot.held;
    const stroke = this.pattern[cell % this.pattern.length];
    const picking = stroke === 'B' || stroke === 'T' || stroke === 'P';
    if (chord && (stroke === 'D' || stroke === 'U')) this._strum(chord, stroke, time, cell === 0 ? 1 : stroke === 'D' ? 0.82 : 0.6);
    else if (chord && picking) this._pick(chord, stroke, time, cell === 0 ? 1 : 0.8);
    else if (chord && changed && stroke === '.') this._strum(chord, 'D', time, 0.7); // un cambio nunca queda mudo
    if (chord && onBeat && !this._patternPicks) this._bassFor(chord, beat, meter, time);
    this._drumsFor(cell, meter, time);
    if (onBeat) this._click(time, cell === 0, 1);
  }

  // ---------- Instrumentos ----------

  _ks(midi, kind) {
    const key = `${kind}:${midi}`;
    if (this._ksCache.has(key)) return this._ksCache.get(key);
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const freq = midiToFreq(midi);
    const seconds = kind === 'bass' ? 1.4 : kind === 'ukulele' ? 1.3 : 2.2;
    const t60 = kind === 'bass' ? 1.6 : kind === 'ukulele' ? 1.1 : 2.4;
    const brightness = kind === 'bass' ? 0.18 : kind === 'ukulele' ? 0.55 : 0.42;
    const len = Math.floor(sr * seconds);
    const buffer = ctx.createBuffer(1, len, sr);
    const out = buffer.getChannelData(0);
    const period = Math.max(2, Math.round(sr / freq - 0.5));
    const loss = Math.pow(0.001, 1 / (freq * t60));
    const ring = new Float32Array(period);
    let smooth = 0;
    for (let i = 0; i < period; i += 1) { smooth += brightness * ((Math.random() * 2 - 1) - smooth); ring[i] = smooth; }
    let idx = 0; let peak = 0;
    for (let i = 0; i < len; i += 1) {
      const a = ring[idx]; const b = ring[(idx + 1) % period];
      ring[idx] = (a + b) * 0.5 * loss;
      out[i] = a;
      if (Math.abs(a) > peak) peak = Math.abs(a);
      idx = (idx + 1) % period;
    }
    const norm = peak > 0 ? 0.9 / peak : 1;
    const fade = Math.floor(sr * 0.05);
    for (let i = 0; i < len; i += 1) out[i] *= norm * (i > len - fade ? (len - i) / fade : 1);
    this._ksCache.set(key, buffer);
    return buffer;
  }

  _voice(buffer, time, gainValue, bus, { cutoff = null, duration = null } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainValue, time);
    let node = src;
    if (cutoff) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; node.connect(f); node = f; }
    node.connect(gain).connect(bus);
    src.start(time);
    const end = duration ? time + duration : time + buffer.duration;
    if (duration) { gain.gain.setTargetAtTime(0, end - 0.03, 0.02); src.stop(end + 0.1); }
    this._track(src);
    return gain;
  }

  _track(src) {
    this._sources.add(src);
    src.onended = () => this._sources.delete(src);
  }

  _stringNotes(chord) {
    if (this.instrument === 'piano') {
      const notes = ChordSvgRenderer.getPianoChord(chord) || [];
      return notes.map(n => 12 * (Number(n.oct) + 1) + (PIANO_KEYS[n.key] ?? 0) - 12);
    }
    const shape = this.instrument === 'ukulele' ? ChordSvgRenderer.getUkuleleChord(chord) : ChordSvgRenderer.getGuitarChord(chord);
    const tuning = STRING_TUNINGS[this.instrument] || STRING_TUNINGS.guitar;
    if (shape?.frets) return shape.frets.map((f, i) => (Number(f) >= 0 ? tuning[i] + Number(f) : null)).filter(m => m !== null);
    // Sin digitación conocida: tríada en posición cerrada.
    const spec = parseChord(chord);
    if (!spec) return [];
    const root = 48 + spec.rootPc;
    return [root, ...spec.intervals.slice(1, 4).map(iv => root + iv)];
  }

  /**
   * Punteo: el pulgar alterna entre las dos cuerdas graves del acorde y los dedos
   * tocan las agudas. Cada cuerda deja sonar la nota anterior hasta que se vuelve a
   * pulsar esa misma cuerda, como en una guitarra real.
   */
  _pick(chord, stroke, time, velocity) {
    const notes = this._stringNotes(chord);
    if (!notes.length) return;
    const lows = notes.slice(0, Math.min(2, notes.length));
    const highs = notes.length > 3 ? notes.slice(-2) : notes.slice(-1);
    const chosen = stroke === 'B' ? [lows[0]] : stroke === 'T' ? [lows[lows.length - 1]] : highs;
    const kind = this.instrument === 'ukulele' ? 'ukulele' : 'guitar';
    const level = (this.instrument === 'piano' ? 0.24 : 0.2) * velocity * (stroke === 'P' ? 0.85 : 1);
    this._picked ||= new Map();
    for (const midi of chosen) {
      if (this.instrument === 'piano') { this._piano(midi, time, level); continue; }
      const voice = stroke === 'P' ? 'treble' : 'bass';
      const previous = this._picked.get(voice + midi % 12) || this._picked.get(voice);
      try { previous?.gain.setTargetAtTime(0, time, 0.03); } catch { /* ya terminada */ }
      const g = this._voice(this._ks(midi, kind), time + (Math.random() - 0.5) * 0.003, level * (0.92 + Math.random() * 0.16), this.buses.guitar, { cutoff: stroke === 'P' ? 5200 : 3800 });
      this._picked.set(voice, g);
      this._ringing.push(g);
    }
  }

  _strum(chord, stroke, time, velocity) {
    const notes = this._stringNotes(chord);
    if (!notes.length) return;
    // Las cuerdas anteriores se apagan al volver a golpear (como la mano real).
    for (const g of this._ringing) { try { g.gain.setTargetAtTime(0, time, 0.025); } catch { /* ya terminada */ } }
    this._ringing = [];
    const kind = this.instrument === 'ukulele' ? 'ukulele' : 'guitar';
    const ordered = stroke === 'D' ? notes : [...notes].reverse().slice(0, Math.max(3, notes.length - 2));
    const spread = Math.min(0.014, this.cellDuration / 18);
    const perString = (this.instrument === 'piano' ? 0.2 : 0.16) * velocity;
    ordered.forEach((midi, i) => {
      if (this.instrument === 'piano') { this._piano(midi, time, perString); return; }
      const jitter = (Math.random() - 0.5) * 0.002;
      const g = this._voice(this._ks(midi, kind), time + i * spread + jitter, perString * (0.9 + Math.random() * 0.2), this.buses.guitar, { cutoff: stroke === 'U' ? 4200 : 6500 });
      this._ringing.push(g);
    });
  }

  _piano(midi, time, gainValue) {
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(gainValue, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(gainValue * 0.35, time + 0.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 1.6);
    gain.connect(this.buses.guitar);
    this._ringing.push(gain);
    [[1, 'triangle', 1], [2, 'sine', 0.35], [3, 'sine', 0.12]].forEach(([mult, type, level]) => {
      const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = freq * mult;
      const g = ctx.createGain(); g.gain.value = level;
      osc.connect(g).connect(gain); osc.start(time); osc.stop(time + 1.7); this._track(osc);
    });
  }

  _bassFor(chord, beat, meter, time) {
    const strong = beat === 0 || (meter.family === 'simple' && meter.beatsPerBar === 4 && beat === 2) || (meter.family === 'compound' && beat === 1);
    if (!strong) return;
    const spec = parseChord(chord);
    if (!spec) return;
    const pc = spec.bassPc ?? spec.rootPc;
    let midi = 28 + ((pc - 4 + 12) % 12); // E1..D#2
    if (beat !== 0 && spec.bassPc === null) midi += 7; // quinta en el segundo golpe
    if (midi > 43) midi -= 12;
    const dur = this.cellDuration * meter.cellsPerBeat * (meter.family === 'triple' ? 2.8 : 1.9);
    this._voice(this._ks(midi + 12, 'bass'), time, 0.55, this.buses.bass, { cutoff: 900, duration: dur });
  }

  _noise() {
    if (this._noiseBuf) return this._noiseBuf;
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    this._noiseBuf = buf;
    return buf;
  }

  _drumsFor(cell, meter, time) {
    const beatCell = cell % meter.cellsPerBeat === 0;
    const beat = Math.floor(cell / meter.cellsPerBeat);
    if (meter.family === 'compound') {
      if (cell === 0) this._kick(time, 1);
      if (beatCell && beat === 1) this._snare(time, 0.9);
      this._hat(time, beatCell ? 0.32 : 0.18);
      return;
    }
    if (meter.family === 'triple') {
      if (cell === 0) this._kick(time, 1);
      if (beatCell && beat > 0) this._snare(time, 0.45);
      this._hat(time, beatCell ? 0.3 : 0.16);
      return;
    }
    if (beatCell && beat % 2 === 0) this._kick(time, beat === 0 ? 1 : 0.85);
    if (cell === meter.cellsPerBar - 3 && meter.cellsPerBar === 8) this._kick(time, 0.55); // "y" del 3
    if (beatCell && beat % 2 === 1) this._snare(time, 0.9);
    this._hat(time, beatCell ? 0.32 : 0.2);
  }

  _kick(time, level) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.9 * level, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.32);
    osc.connect(g).connect(this.buses.drums);
    osc.start(time); osc.stop(time + 0.35); this._track(osc);
  }

  _snare(time, level) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this._noise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.42 * level, time + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    src.connect(bp).connect(g).connect(this.buses.drums);
    src.start(time); src.stop(time + 0.2); this._track(src);
    const tone = ctx.createOscillator(); tone.frequency.value = 190;
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.25 * level, time); tg.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
    tone.connect(tg).connect(this.buses.drums); tone.start(time); tone.stop(time + 0.1); this._track(tone);
  }

  _hat(time, level) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this._noise();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.22 * level, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    src.connect(hp).connect(g).connect(this.buses.drums);
    src.start(time, Math.random() * 0.3); src.stop(time + 0.06); this._track(src);
  }

  _click(time, accent, level) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator(); osc.type = 'square';
    osc.frequency.value = accent ? 1760 : 1180;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.16 * level, time + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    osc.connect(g).connect(level > 1 ? this.master : this.buses.click);
    osc.start(time); osc.stop(time + 0.05); this._track(osc);
  }

  // ---------- Transporte ----------

  _silence() {
    clearInterval(this._timer);
    this._timer = null;
    for (const src of this._sources) { try { src.stop(); } catch { /* ya parada */ } }
    this._sources.clear();
    this._ringing = [];
  }

  pause() {
    if (!this.isPlaying) return;
    this.cursorCell = Math.max(0, Math.floor(this.position()));
    this.isPlaying = false;
    this._silence();
  }

  stop() {
    this.isPlaying = false;
    this._silence();
  }

  async toggle() { if (this.isPlaying) this.pause(); else await this.play(); }

  seekCell(cell) {
    const target = Math.max(0, Math.min((this.model?.totalCells || 1) - 1, Math.floor(cell)));
    if (this.isPlaying) this._restartAt(target, false);
    else this.cursorCell = target;
  }

  seekBar(bar) { this.seekCell(bar * (this.model?.meter.cellsPerBar || 8)); }

  // Previsualiza un acorde al tocar su diagrama.
  async audition(chord) {
    const ctx = this._context();
    preparePlayback();
    if (ctx.state !== 'running') await resumeAudio(ctx);
    this._strum(chord, 'D', ctx.currentTime + 0.02, 0.9);
  }

  destroy() {
    this.stop();
    try { this.ctx?.close(); } catch { /* nada */ }
    this.ctx = null;
    this._ksCache.clear();
  }
}
