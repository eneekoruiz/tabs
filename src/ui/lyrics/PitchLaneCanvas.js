/**
 * @file PitchLaneCanvas.js
 * @description Las notas que hay que cantar, frase a frase, y la voz encima en tiempo real.
 *
 * Se ve quieta la frase entera: cuanto más arriba, más aguda es la nota, y debajo va su sílaba. Lo único que se mueve
 * es la raya de por dónde se va y el punto de la voz. Lo que se canta afinado (dentro del margen elegido, en cualquier
 * octava) se queda pintado, y de esos mismos tramos sale la puntuación: no hay animaciones que premien sin cantar.
 */

import { events } from '../../core/EventBus.js';
import { vocalCoachEngine } from '../../audio/VocalCoachEngine.js';
import { VocalFeedback, signedFoldedCents } from '../../audio/VocalFeedback.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MIDI_MIN = 45; // A2: sin melodía, rango de voz habitual
const MIDI_MAX = 76; // E5
const PAST_MS = 9000;    // lo que se guarda de la voz: más que la frase más larga
const MIN_SPAN = 11;     // semitonos mínimos a la vista: con menos, un tono parece un salto enorme
const MAX_SPAN = 18;     // si la canción entera cabe en estos, la altura no cambia de una frase a otra
const PHRASE_MAX_MS = 6500; // una frase más larga se parte: las sílabas no cabrían
const PHRASE_GAP_MS = 450;  // un silencio así separa dos frases cuando no hay letra que lo diga
const FRAME = { left: 16, right: 16, top: 14, bottom: 22 };
const FRESH_PITCH_MS = 150;
const HIT_CREDIT = 0.7; // cantar afinado el 70 % de una nota ya cuenta como nota completa
const HIT_NOTE = 0.5;   // a partir de la mitad, la nota se considera acertada

// La pista va sobre el papel de la app: los colores salen del tema (`sing-stage.css`).
const INK = { ink: '242, 235, 223', paper: '#1f1b16', good: '#e9b949', near: '#f2ebdf', off: '#ff8a63' };

export class PitchLaneCanvas {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ trailWidth?: number, clock?: () => number, rate?: () => number, noteLabel?: (name: string) => string,
   *   onScore?: (summary: object) => void, onHeard?: (now: object) => void, onPhrase?: (phrase: object) => void, onFrame?: (timeMs: number) => void }} options
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.options = { trailWidth: 4, noteLabel: name => name, ...options };
    this.feedback = new VocalFeedback();
    this.phrases = [];
    this.ink = INK;

    this.midiMin = MIDI_MIN;
    this.midiMax = MIDI_MAX;
    this.isRunning = false;
    this.isPlaying = false;
    this.animFrameId = null;
    this._dpr = 1;
    this.currentTime = 0;

    /** @type {Array<{time:number, midi:number, note:string, octave:string|number, accuracyStatus:string}|{time:number, silence:true}>} */
    this.trail = [];
    /** @type {Array<{startTime:number, duration:number, midi:number, text:string, hitSpans?:number[][], expectedMs?:number, hitMs?:number}>} */
    this.targetBlocks = [];
    this.transposeSemitones = 0;

    this._pitchUnsub = null;
    this._silenceUnsub = null;
    this._resizeObs = null;
    this._lastScoreEmit = 0;

    this._setupCanvas();
    this._bindResize();
  }

  /**
   * Notas que hay que cantar. Solo las aportadas se convierten en objetivo: sin melodía de
   * referencia la pista se queda vacía y no se puntúa nada.
   * @param {Array<{startTime:number, duration:number, midi:number, text?:string, isInterlude?:boolean}>} notes
   * @param {Array<{startTime:number, duration:number}>} [lines] las líneas de la letra, para partir por ellas las frases
   */
  setNotes(notes = [], lines = []) {
    this.targetBlocks = (Array.isArray(notes) ? notes : []).filter(c =>
      c && Number.isFinite(c.startTime) && c.startTime >= 0 && Number.isFinite(c.duration) && c.duration > 0 &&
      Number.isFinite(c.midi) && c.midi >= 24 && c.midi <= 108
    ).map(c => ({ ...c, originalMidi: c.midi, text: c.text || '' }))
      .sort((a, b) => a.startTime - b.startTime);
    this._singable = this.targetBlocks.filter(block => !block.isInterlude);
    this.feedback.setBlocks(this._singable);
    this.phrases = PitchLaneCanvas.phrasesOf(this._singable, lines);
    this.resetScore();
    this._hasCompleted = false;
    this.setTranspose(this.transposeSemitones || 0, true);
    vocalCoachEngine.referenceMode = this._singable.length > 0;
    vocalCoachEngine.setTargetNote(null);
  }

  get hasMelody() { return Boolean(this._singable?.length); }

  /**
   * Lo que se canta de un tirón. Con letra, sus líneas; sin ella, donde hay silencio. Las largas se parten por el mejor
   * hueco y las muy cortas se juntan con la siguiente: si no, no daría tiempo a mirarlas.
   */
  static phrasesOf(notes, lines = []) {
    if (!notes.length) return [];
    const end = note => note.startTime + note.duration; const groups = []; const sorted = [...lines].sort((a, b) => a.startTime - b.startTime); let line = -1;
    notes.forEach((note, i) => {
      let at = line; while (at + 1 < sorted.length && sorted[at + 1].startTime <= note.startTime + 40) at += 1;
      if (!i || (sorted.length ? at !== line : note.startTime - end(notes[i - 1]) >= PHRASE_GAP_MS)) groups.push([]);
      line = at; groups.at(-1).push(note);
    });
    const split = group => {
      if (end(group.at(-1)) - group[0].startTime <= PHRASE_MAX_MS || group.length < 4) return [group];
      const from = group[0].startTime; const length = end(group.at(-1)) - from; let best = 0; let cut = 0;
      for (let i = 1; i < group.length; i += 1) { const gap = group[i].startTime - end(group[i - 1]); const where = (group[i].startTime - from) / length; const worth = (gap + 60) * (1 - Math.abs(where - .5) * 1.7); if (worth > best) { best = worth; cut = i; } }
      return cut ? [...split(group.slice(0, cut)), ...split(group.slice(cut))] : [group];
    };
    const phrases = [];
    for (const group of groups.flatMap(split)) {
      const last = phrases.at(-1); const isShort = list => end(list.at(-1)) - list[0].startTime < 900 || list.length < 3;
      if (last && (isShort(last) || isShort(group)) && group[0].startTime - end(last.at(-1)) < 700 && end(group.at(-1)) - last[0].startTime <= PHRASE_MAX_MS) last.push(...group); else phrases.push([...group]);
    }
    return phrases.map(list => ({ notes: list, start: list[0].startTime, end: end(list.at(-1)) }));
  }

  /** La frase que se enseña en un momento: la que se canta o, en cuanto termina, la que viene. */
  phraseAt(time) {
    const { phrases } = this; let index = 0;
    while (index + 1 < phrases.length && time >= phrases[index].end + Math.min(380, (phrases[index + 1].start - phrases[index].end) * .5)) index += 1;
    return index;
  }

  setTranspose(semitones, force = false) {
    if (!force && semitones === this.transposeSemitones) return;
    this.transposeSemitones = semitones;
    this.targetBlocks.forEach(block => {
      block.midi = block.originalMidi + semitones;
      block.noteName = NOTE_NAMES[((Math.round(block.midi) % 12) + 12) % 12];
    });
    const pitches = this.targetBlocks.filter(block => !block.isInterlude).map(block => block.midi);
    if (pitches.length) {
      const low = Math.min(...pitches) - 2, high = Math.max(...pitches) + 2;
      const center = (low + high) / 2, span = Math.max(MIN_SPAN, high - low);
      this.midiMin = Math.floor(center - span / 2);
      this.midiMax = Math.ceil(center + span / 2);
      this.fixedRange = high - low <= MAX_SPAN;
    } else {
      this.midiMin = MIDI_MIN;
      this.midiMax = MIDI_MAX;
    }
    vocalCoachEngine.setTargetNote(null);
  }

  /** Borra los aciertos de todas las notas (nuevo intento). */
  resetScore() {
    this.targetBlocks.forEach(block => { block.hitSpans = []; block.expectedMs = 0; block.hitMs = 0; });
    this._judged = -1; this._heard = null;
    this.feedback?.reset();
    this._lastScoreEmit = 0;
    this._emitScore(true);
  }

  play() {
    this.isPlaying = true;
    this.lastTimestamp = performance.now();
    try { vocalCoachEngine.setPlaybackActive(true); } catch (_) {}
  }

  pause() {
    this.isPlaying = false;
    try { vocalCoachEngine.setPlaybackActive(false); } catch (_) {}
    this._emitScore(true);
  }

  seek(timeMs) {
    const time = Number(timeMs) || 0;
    // Al volver atrás, las notas que se van a cantar otra vez empiezan de cero.
    if (time < this.currentTime - 50 || time === 0) {
      this.targetBlocks.forEach(block => {
        if (block.startTime + block.duration > time) { block.hitSpans = []; block.expectedMs = 0; block.hitMs = 0; }
      });
      this.feedback.reset();
    }
    this._judged = this.phrases.length ? this.phraseAt(time) - 1 : -1; this._heard = null;
    this.currentTime = time;
    this.trail = [];
    vocalCoachEngine.setTargetNote(null);
    this._hasCompleted = false;
    this._emitScore(true);
  }

  /** Inicia la escucha de eventos y el bucle de dibujo. */
  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this._targetProvider = latencyMs => {
      if (!this.isPlaying) return null;
      const block = this._blockAt(this._evalTime(latencyMs));
      return block && !block.isInterlude ? block.midi : null;
    };
    vocalCoachEngine.targetProvider = this._targetProvider;
    vocalCoachEngine.referenceMode = this.targetBlocks.some(block => !block.isInterlude);
    this.isPlaying = false;
    this.lastTimestamp = performance.now();
    this.trail = [];

    this._pitchUnsub = events.on('vocalCoach:pitch', (pitch) => {
      if (!this.isPlaying || this.isDeaf) return;
      const abs = Math.abs(pitch.centsOffset ?? 0);
      const tolerance = vocalCoachEngine.centsTolerance;
      const acc = abs <= tolerance ? 'in-tune' : abs <= tolerance + 30 ? 'near-tune' : 'out-tune';
      this.trail.push({
        time: this.currentTime,
        midi: pitch.midi + (pitch.cents || 0) / 100,
        note: pitch.note ?? '?',
        octave: pitch.octave ?? '',
        accuracyStatus: acc,
        level: pitch.rms || 0,
      });
      if (this.trail.length > 900) this.trail.shift();
      const cutoff = this.currentTime - PAST_MS;
      while (this.trail.length && this.trail[0].time < cutoff) this.trail.shift();

      if (typeof window !== 'undefined' && window.__IS_TESTING__) {
        window.__VOCAL_STATE__ = { isHit: acc === 'in-tune', currentMidi: pitch.midi, accuracy: acc, trailLength: this.trail.length };
      }
    });

    this._silenceUnsub = events.on('vocalCoach:silence', () => {
      if (!this.isPlaying || this.trail.at(-1)?.silence) return;
      this.trail.push({ time: this.currentTime, silence: true });
      if (this.trail.length > 900) this.trail.shift();
    });

    this._loop(performance.now());
  }

  /** Detiene el bucle y libera los listeners. */
  stop() {
    this.isRunning = false;
    this.isPlaying = false;
    try { vocalCoachEngine.setPlaybackActive(false); } catch (_) {}
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this._pitchUnsub?.();
    this._silenceUnsub?.();
    this._resizeObs?.disconnect();
    if (vocalCoachEngine.targetProvider === this._targetProvider) {
      vocalCoachEngine.targetProvider = null;
      vocalCoachEngine.referenceMode = false;
    }
    vocalCoachEngine.setTargetNote(null);
  }

  // ── Tiempo y puntuación ───────────────────────────────────────────────────

  /** Momento de la canción al que corresponde la voz que se está oyendo ahora. */
  _evalTime(latencyMs = vocalCoachEngine.inputLatencyMs || 0) {
    const analysisMs = 1024 / (vocalCoachEngine.audioContext?.sampleRate || 44100) * 1000;
    const now = this.options.clock ? this.options.clock() : this.currentTime;
    return now - (analysisMs + latencyMs) * (this.options.rate?.() || 1);
  }

  _blockAt(time) {
    return this.targetBlocks.find(b => b.startTime <= time && time < b.startTime + b.duration) || null;
  }

  /** Nota cantada ahora mismo, o null si hay silencio o el dato es viejo. */
  _freshPitch() {
    const last = this.trail[this.trail.length - 1];
    if (!last || last.silence || this.currentTime - last.time > FRESH_PITCH_MS) return null;
    return last;
  }

  static _foldedCents(sungMidi, targetMidi) {
    const diff = sungMidi - targetMidi;
    return Math.abs(diff - Math.round(diff / 12) * 12) * 100;
  }

  _scoreFrame(deltaMs) {
    if (!this.isPlaying || !vocalCoachEngine.isRunning || deltaMs <= 0 || deltaMs > 250) return;
    const time = this._evalTime();
    const block = this._blockAt(time);
    const sung = this._freshPitch();
    this.feedback.frame({ time, deltaMs, block: block && !block.isInterlude ? block : null, sungMidi: sung ? sung.midi : null });
    if (block && !block.isInterlude && sung) {
      const heard = this._heard?.block === block ? this._heard : (this._heard = { block });
      if (heard.at === undefined) { heard.at = time; (this._entries ||= []).push(Math.max(0, time - block.startTime)); }
      const cents = signedFoldedCents(sung.midi, block.midi); if (Math.abs(cents) < 400) (this._sides ||= []).push(cents);
    }
    if (!block || block.isInterlude) return;
    block.expectedMs = (block.expectedMs || 0) + deltaMs;
    if (!sung || PitchLaneCanvas._foldedCents(sung.midi, block.midi) > vocalCoachEngine.centsTolerance) return;
    block.hitMs = (block.hitMs || 0) + deltaMs;
    const spans = block.hitSpans || (block.hitSpans = []);
    const last = spans[spans.length - 1];
    const from = Math.max(block.startTime, time - deltaMs);
    if (last && from - last[1] < 80) last[1] = time;
    else spans.push([from, time]);
  }

  /** Mientras suena un ejemplo no se puntúa ni se pinta la voz. */
  setListening(on) { this.isDeaf = !on; if (!on) this.trail = []; }

  /** Una frase que acaba de terminar, con lo que hace falta para decir cómo ha ido. */
  _judgePhrases() {
    const time = this._evalTime(); const { phrases } = this; const next = this._judged + 1;
    if (next >= phrases.length || time < phrases[next].end + 60) return;
    this._judged = next; const middle = list => { const sorted = [...list].sort((a, b) => a - b); return sorted[sorted.length >> 1] ?? 0; };
    const entries = this._entries || []; const sides = this._sides || []; this._entries = []; this._sides = [];
    if (vocalCoachEngine.isRunning) this.options.onPhrase?.({ index: next, notes: phrases[next].notes, lateMs: entries.length ? middle(entries) : 0, side: middle(sides), rest: phrases[next + 1] ? phrases[next + 1].start - time : Infinity });
  }

  static _credit(block) {
    if (!block.expectedMs) return 0;
    return Math.min(1, (block.hitMs || 0) / (block.expectedMs * HIT_CREDIT));
  }

  /** Resumen honesto: solo cuentan las notas que ya han sonado. */
  getScoreSummary() {
    const time = this._evalTime();
    const singable = this._singable || [];
    let weight = 0, earned = 0, passed = 0, hit = 0;
    for (const block of singable) {
      if (block.startTime + block.duration > time) break;
      if (!block.expectedMs) continue;
      passed++;
      weight += block.duration;
      earned += block.duration * PitchLaneCanvas._credit(block);
      if ((block.hitMs || 0) / block.expectedMs >= HIT_NOTE) hit++;
    }
    return {
      hasMelody: singable.length > 0,
      totalNotes: singable.length,
      passedNotes: passed,
      hitNotes: hit,
      percent: weight ? Math.round((earned / weight) * 100) : null,
      listening: Boolean(vocalCoachEngine.isRunning),
    };
  }

  _emitScore(force = false) {
    if (!this.options.onScore) return;
    const now = performance.now();
    if (!force && now - this._lastScoreEmit < 200) return;
    this._lastScoreEmit = now;
    try { this.options.onScore(this.getScoreSummary()); } catch (_) {}
  }

  /**
   * Cómo va una nota: por cantar, sonando, acertada, fallada o pasada sin micrófono.
   * @returns {''|'now'|'now-hit'|'hit'|'miss'|'sung'}
   */
  noteState(block, time = this._evalTime()) {
    const ratio = block.expectedMs ? (block.hitMs || 0) / block.expectedMs : 0;
    if (block.startTime + block.duration <= time) return ratio >= HIT_NOTE ? 'hit' : block.expectedMs ? 'miss' : 'sung';
    if (block.startTime <= time) return ratio >= HIT_NOTE ? 'now-hit' : 'now';
    return '';
  }

  _loop(timestamp) {
    if (!this.isRunning) return;
    if (this.lastTimestamp === undefined) this.lastTimestamp = timestamp;
    const delta = timestamp - this.lastTimestamp;
    this.lastTimestamp = timestamp;

    if (this.isPlaying) {
      const previous = this.currentTime;
      this.currentTime = this.options.clock ? this.options.clock() : this.currentTime + delta;
      if (!this.isDeaf) this._scoreFrame(Math.max(0, Math.min(delta, this.currentTime - previous + 1)));

      // Sin reloj externo, la canción acaba 1,5 s después de la última nota.
      if (!this.options.clock && this.targetBlocks.length > 0) {
        const lastBlock = this.targetBlocks[this.targetBlocks.length - 1];
        if (this.currentTime >= lastBlock.startTime + lastBlock.duration + 1500 && !this._hasCompleted) {
          this._hasCompleted = true;
          this.pause();
          events.emit('pitchLane:songCompleted');
        }
      }
      this._emitScore();
      this._judgePhrases();
    }

    this.options.onFrame?.(this.options.clock ? this.options.clock() : this.currentTime);
    if (this.isPlaying && vocalCoachEngine.isRunning) this.options.onHeard?.(this.heardNow());
    if (this.hasMelody) this._draw();
    this.animFrameId = requestAnimationFrame((ts) => this._loop(ts));
  }

  /** Qué toca y qué se oye ahora mismo, para aconsejar a quien canta. */
  heardNow() {
    const time = this._evalTime(); const block = this._blockAt(time); const note = block && !block.isInterlude ? block : null; const fresh = this._freshPitch();
    // Coger aire solo tiene sentido donde hay un hueco de verdad, no entre sílaba y sílaba.
    const blocks = this._singable || []; const next = note ? -1 : blocks.findIndex(({ startTime }) => startTime > time); const before = blocks[next - 1]; const isRest = next === 0 || (next > 0 && blocks[next].startTime - before.startTime - before.duration > 650);
    return { time, note, sung: fresh?.midi ?? null, level: fresh?.level || 0, rest: isRest ? (blocks[next].startTime - time) / (this.options.rate?.() || 1) : 0 };
  }

  /** Resumen de lo que se ha oído en la toma (para el resumen final). */
  getFeedbackSummary() {
    return this.feedback.summary();
  }

  // ── Dibujo ───────────────────────────────────────────────────────────────

  /** El trozo de tiempo y de alturas que ocupa la pantalla con una frase. */
  _view(index) {
    const { phrases } = this; const { notes, start, end } = phrases[index]; const before = phrases[index - 1];
    const lead = Math.min(700, before ? Math.max(120, start - before.end) : 700); const from = start - lead; const to = Math.max(end + 160, from + 2400);
    let { midiMin: low, midiMax: high } = this;
    if (!this.fixedRange) {
      const lowest = Math.min(...notes.map(({ midi }) => midi)); const highest = Math.max(...notes.map(({ midi }) => midi)); const span = Math.max(MIN_SPAN, highest - lowest + 3);
      low = (lowest + highest - span) / 2; high = low + span;
    }
    return { notes, from, to, low, high };
  }

  _draw() {
    const { canvas, ctx, ink } = this; const dpr = this._dpr; const W = canvas.width / dpr; const H = canvas.height / dpr;
    if (!W || !H || !this.phrases.length) return;
    const now = this.currentTime; const evalTime = this._evalTime(); const comp = now - evalTime; const index = this.phraseAt(evalTime);
    if (index !== this._drawn) { this._drawn = index; this._drawnAt = performance.now(); }
    const { notes, from, to, low, high } = this._view(index);
    const timeToX = time => FRAME.left + (time - from) / (to - from) * (W - FRAME.left - FRAME.right);
    const row = (H - FRAME.top - FRAME.bottom) / (high - low); const midiToY = midi => FRAME.top + (high - midi) * row;
    const barH = Math.max(9, Math.min(17, row * 1.5)); const shade = alpha => `rgba(${ink.ink}, ${alpha})`;

    ctx.save(); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, W, H);
    // La frase nueva entra en un parpadeo: si apareciera de golpe parecería un fallo.
    ctx.globalAlpha = Math.min(1, .25 + (performance.now() - this._drawnAt) / 160);

    // Unas pocas rayas para ver de un vistazo si una nota sube o baja.
    ctx.lineWidth = 1; ctx.strokeStyle = shade(.09); const every = high - low > 15 ? 4 : 3;
    for (let midi = Math.ceil(low); midi <= high; midi += 1) if (midi % every === 0) { const y = Math.round(midiToY(midi)) + .5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    this._drawNotes(notes, { evalTime, timeToX, midiToY, barH, shade, W });
    const cursor = timeToX(Math.max(from, Math.min(to, evalTime)));
    ctx.strokeStyle = shade(.55); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cursor, 4); ctx.lineTo(cursor, H - FRAME.bottom + 8); ctx.stroke();
    this._drawVoice({ from, evalTime, comp, timeToX, midiToY, low, high, barH });
    ctx.restore();
  }

  _drawNotes(notes, { evalTime, timeToX, midiToY, barH, shade, W }) {
    const { ctx, ink } = this; const placed = []; const hasWords = notes.some(({ text }) => String(text || '').trim());
    ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = '600 12.5px Inter, -apple-system, system-ui, sans-serif';
    for (const block of notes) {
      const x = timeToX(block.startTime); const w = Math.max(barH, timeToX(block.startTime + block.duration) - x - 2); const y = midiToY(block.midi) - barH / 2; const r = barH / 2;
      const done = block.startTime + block.duration <= evalTime; const active = !done && block.startTime <= evalTime; const ratio = block.expectedMs ? (block.hitMs || 0) / block.expectedMs : 0; const isMissed = done && block.expectedMs && ratio < HIT_NOTE;
      ctx.fillStyle = shade(active ? .3 : done ? .1 : .2); this._roundRect(x, y, w, barH, r); ctx.fill();
      // Lo cantado afinado se queda pintado, recortado a la forma de la nota.
      if (block.hitSpans?.length) {
        ctx.save(); this._roundRect(x, y, w, barH, r); ctx.clip(); ctx.fillStyle = ink.good;
        for (const [a, b] of block.hitSpans) { const start = timeToX(a); ctx.fillRect(start - .5, y, Math.max(2, timeToX(b) - start + 1), barH); }
        ctx.restore();
      }
      if (active || isMissed) { ctx.lineWidth = active ? 2 : 1.5; ctx.strokeStyle = isMissed ? ink.off : shade(1); this._roundRect(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, w - ctx.lineWidth, barH - ctx.lineWidth, r); ctx.stroke(); }

      const text = String(block.text || '').trim() || (!hasWords ? this.options.noteLabel(block.noteName) : ''); if (!text) continue;
      const width = ctx.measureText(text).width; const left = Math.max(2, Math.min(W - width - 2, x)); const isFree = top => placed.every(box => left > box.right + 3 || left + width < box.left - 3 || Math.abs(top - box.top) > 13);
      const top = [y + barH + 3, y - 16].find(isFree); if (top === undefined) continue;
      placed.push({ left, right: left + width, top });
      ctx.fillStyle = shade(active ? 1 : done ? .55 : .8); ctx.fillText(text, left, top);
    }
  }

  /** La voz, en la octava de la nota que tocaba, y hacia dónde moverla si no está en su sitio. */
  _drawVoice({ from, evalTime, comp, timeToX, midiToY, low, high, barH }) {
    const { ctx, ink } = this; const colour = { 'in-tune': ink.good, 'near-tune': ink.near, 'out-tune': ink.off }; const active = this._blockAt(evalTime);
    let last = null; let head = null; ctx.lineWidth = this.options.trailWidth; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const point of this.trail) {
      const time = point.time - comp; if (point.silence || time < from) { last = null; continue; }
      const target = this._blockAt(time); const anchor = target && !target.isInterlude ? target.midi : last?.midi ?? active?.midi ?? (low + high) / 2;
      const midi = Math.max(low - 1, Math.min(high + 1, point.midi + 12 * Math.round((anchor - point.midi) / 12))); const here = { x: timeToX(time), y: midiToY(midi), midi };
      const tint = target && !target.isInterlude ? colour[point.accuracyStatus] : `rgba(${ink.ink}, .35)`;
      if (last && Math.abs(midi - last.midi) < 7) { ctx.strokeStyle = tint; ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(here.x, here.y); ctx.stroke(); }
      last = here; head = { ...here, colour: tint };
    }
    if (!head || !this._freshPitch()) return;
    ctx.fillStyle = head.colour; ctx.beginPath(); ctx.arc(head.x, head.y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = ink.paper; ctx.stroke();
    if (!active || active.isInterlude) return;
    const away = midiToY(active.midi) - head.y; if (Math.abs(away) < barH * .9) return;
    const way = Math.sign(away); const tip = head.y + way * 19; ctx.fillStyle = head.colour; ctx.beginPath(); ctx.moveTo(head.x - 6, tip - way * 7); ctx.lineTo(head.x + 6, tip - way * 7); ctx.lineTo(head.x, tip); ctx.closePath(); ctx.fill();
  }

  _roundRect(x, y, w, h, r) {
    const { ctx } = this;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  // ── Tamaño ──────────────────────────────────────────────────────────────

  _setupCanvas() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    this._readInk(parent);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this._dpr = dpr;
    const rect = parent.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
  }

  _readInk(node) {
    const style = getComputedStyle(node);
    this.ink = Object.fromEntries(Object.entries(INK).map(([name, fallback]) => [name, style.getPropertyValue(`--lane-${name}`).trim() || fallback]));
  }

  _bindResize() {
    if (!window.ResizeObserver) return;
    const parent = this.canvas.parentElement;
    if (!parent) return;
    this._resizeObs = new ResizeObserver(() => this._setupCanvas());
    this._resizeObs.observe(parent);
  }
}

export default PitchLaneCanvas;
