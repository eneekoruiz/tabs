/**
 * @file PitchLaneCanvas.js
 * @description Pista de canto: dibuja la melodía de referencia como barras y la voz
 * del cantante como una línea encima, en tiempo real.
 *
 * Cada nota guarda los tramos en los que se ha cantado afinada (dentro del margen
 * elegido, en cualquier octava). Esos tramos se pintan en dorado y no se borran al
 * pasar, así que se ve exactamente qué notas se han acertado y cuáles no.
 * La puntuación sale de esos mismos tramos: no hay animaciones que premien sin cantar.
 */

import { events } from '../../core/EventBus.js';
import { vocalCoachEngine } from '../../audio/VocalCoachEngine.js';
import { buildKaraokeTimeline } from '../../audio/KaraokeTimeline.js';
import { VocalFeedback } from '../../audio/VocalFeedback.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MIDI_MIN = 45; // A2: sin melodía, rango de voz habitual
const MIDI_MAX = 76; // E5
const PAST_MS = 1600;   // historia visible a la izquierda del cursor
const FUTURE_MS = 3600; // notas que vienen, a la derecha
const MIN_SPAN = 14;    // semitonos mínimos visibles: notas grandes y legibles
const FRESH_PITCH_MS = 150;
const HIT_CREDIT = 0.7; // cantar afinado el 70 % de una nota ya cuenta como nota completa
const HIT_NOTE = 0.5;   // a partir de la mitad, la nota se considera acertada

const INK = {
  bg: '#1b1814',
  line: 'rgba(242, 235, 223, ',
  cream: '#f2ebdf',
  gold: '#e9b949',
  pencil: '#ff8a63',
  breath: '#8fc3ea',
};

export class PitchLaneCanvas {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ showNoteLabels?: boolean, trailWidth?: number, clock?: () => number, rate?: () => number,
   *   lyricHost?: HTMLElement|null, onScore?: (summary: object) => void }} options
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.options = { showNoteLabels: true, trailWidth: 3, ...options };
    this.feedback = new VocalFeedback();
    this._coachText = null;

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
    this.lyricLines = [];
    this.transposeSemitones = 0;

    this._pitchUnsub = null;
    this._silenceUnsub = null;
    this._resizeObs = null;
    this._lastScoreEmit = 0;
    this._lyricLineIndex = -2;

    this._setupCanvas();
    this._bindResize();
  }

  setTargetLyrics(chordProText, tempo = 72, songMeta = {}) {
    this.targetBlocks = [];
    const timeline = buildKaraokeTimeline({ ...songMeta, tempo, lyricsChords: chordProText });
    this.lyricLines = timeline.lyricLines;
    this.timingIsEstimated = timeline.timingIsEstimated;
    // Solo las notas vocales aportadas se convierten en objetivo de afinación.
    if (Array.isArray(songMeta.vocalMelody)) {
      this.targetBlocks = songMeta.vocalMelody.filter(c =>
        c && Number.isFinite(c.startTime) && c.startTime >= 0 && Number.isFinite(c.duration) && c.duration > 0 &&
        Number.isFinite(c.midi) && c.midi >= 24 && c.midi <= 108
      ).map(c => ({ ...c, originalMidi: c.midi, text: c.text || '' }))
        .sort((a, b) => a.startTime - b.startTime);
    }
    this._singable = this.targetBlocks.filter(block => !block.isInterlude);
    this.feedback.setBlocks(this._singable);
    this.resetScore();
    this._hasCompleted = false;
    this._lyricLineIndex = -2;
    this.setTranspose(this.transposeSemitones || 0, true);
    vocalCoachEngine.referenceMode = this._singable.length > 0;
    vocalCoachEngine.setTargetNote(null);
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
    } else {
      this.midiMin = MIDI_MIN;
      this.midiMax = MIDI_MAX;
    }
    vocalCoachEngine.setTargetNote(null);
  }

  /** Borra los aciertos de todas las notas (nuevo intento). */
  resetScore() {
    this.targetBlocks.forEach(block => { block.hitSpans = []; block.expectedMs = 0; block.hitMs = 0; });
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
    this.currentTime = time;
    this.trail = [];
    this._lyricLineIndex = -2;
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
      if (!this.isPlaying) return;
      const abs = Math.abs(pitch.centsOffset ?? 0);
      const tolerance = vocalCoachEngine.centsTolerance;
      const acc = abs <= tolerance ? 'in-tune' : abs <= tolerance + 30 ? 'near-tune' : 'out-tune';
      this.trail.push({
        time: this.currentTime,
        midi: pitch.midi + (pitch.cents || 0) / 100,
        note: pitch.note ?? '?',
        octave: pitch.octave ?? '',
        accuracyStatus: acc,
      });
      if (this.trail.length > 400) this.trail.shift();
      const cutoff = this.currentTime - PAST_MS - 400;
      while (this.trail.length && this.trail[0].time < cutoff) this.trail.shift();

      if (typeof window !== 'undefined' && window.__IS_TESTING__) {
        window.__VOCAL_STATE__ = { isHit: acc === 'in-tune', currentMidi: pitch.midi, accuracy: acc, trailLength: this.trail.length };
      }
    });

    this._silenceUnsub = events.on('vocalCoach:silence', () => {
      if (!this.isPlaying || this.trail.at(-1)?.silence) return;
      this.trail.push({ time: this.currentTime, silence: true });
      if (this.trail.length > 400) this.trail.shift();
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

  // ── Letra sílaba a sílaba ─────────────────────────────────────────────────

  _updateLyricHost() {
    const host = this.options.lyricHost;
    if (!host || !host.isConnected || !this._singable?.length) return;
    const now = this.currentTime;
    const lines = this.lyricLines || [];
    let index = lines.findIndex(line => now >= line.startTime && now < line.startTime + line.duration);
    if (index < 0) {
      const next = lines.findIndex(line => line.startTime > now);
      // Entre frases se prepara la siguiente si llega en menos de 1,2 s.
      index = next >= 0 && lines[next].startTime - now < 1200 ? next : -1;
    }
    this.displayedLineIndex = index;
    if (index !== this._lyricLineIndex) {
      this._lyricLineIndex = index;
      const nextHost = this.options.nextLyricHost;
      if (nextHost?.isConnected) {
        nextHost.textContent = (index >= 0 ? lines[index + 1] : lines.find(line => line.startTime > now))?.text || '';
      }
      if (index < 0) {
        const first = lines[0];
        host.textContent = first && now < first.startTime ? 'Introducción instrumental' : '';
        this._lyricSpans = [];
        return;
      }
      const line = lines[index];
      const end = line.startTime + line.duration;
      const blocks = this._singable.filter(b => b.startTime >= line.startTime - 40 && b.startTime < end);
      if (!blocks.length) { host.textContent = line.text; this._lyricSpans = []; return; }
      host.replaceChildren(...blocks.map(block => {
        const span = document.createElement('span');
        span.className = 'tc-syl';
        span.textContent = block.text;
        return span;
      }));
      this._lyricSpans = blocks.map((block, i) => ({ block, el: host.children[i], state: '' }));
    }
    const time = this._evalTime();
    for (const item of this._lyricSpans || []) {
      const { block } = item;
      const done = block.startTime + block.duration <= time;
      const active = !done && block.startTime <= time;
      const ratio = block.expectedMs ? (block.hitMs || 0) / block.expectedMs : 0;
      const state = done ? (ratio >= HIT_NOTE ? 'tc-syl is-hit' : block.expectedMs ? 'tc-syl is-miss' : 'tc-syl is-sung')
        : active ? (ratio >= HIT_NOTE ? 'tc-syl is-now is-hit' : 'tc-syl is-now') : 'tc-syl';
      if (state !== item.state) { item.state = state; item.el.className = state; }
    }
  }

  _loop(timestamp) {
    if (!this.isRunning) return;
    if (this.lastTimestamp === undefined) this.lastTimestamp = timestamp;
    const delta = timestamp - this.lastTimestamp;
    this.lastTimestamp = timestamp;

    if (this.isPlaying) {
      const previous = this.currentTime;
      this.currentTime = this.options.clock ? this.options.clock() : this.currentTime + delta;
      this._scoreFrame(Math.max(0, Math.min(delta, this.currentTime - previous + 1)));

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
    }

    this._updateLyricHost();
    this._updateCoach();
    this._draw();
    this.animFrameId = requestAnimationFrame((ts) => this._loop(ts));
  }

  /** Consejo en vivo bajo la letra: solo cuando el micro escucha y la canción suena. */
  _updateCoach() {
    const host = this.options.coachHost;
    if (!host || !host.isConnected) return;
    const tip = this.isPlaying && vocalCoachEngine.isRunning && this._singable?.length ? this.feedback.liveTip(this._evalTime()) : null;
    const text = tip?.text || '';
    if (text === this._coachText) return;
    this._coachText = text;
    host.textContent = text;
    host.dataset.kind = tip?.kind || '';
    host.hidden = !text;
  }

  /** Resumen de lo que se ha oído en la toma (para el resumen final). */
  getFeedbackSummary() {
    return this.feedback.summary();
  }

  // ── Dibujo ───────────────────────────────────────────────────────────────

  _draw() {
    const { canvas, ctx } = this;
    const dpr = this._dpr;
    const W = canvas.width / dpr;
    const H = canvas.height / dpr;
    if (!W || !H) return;
    const now = this.currentTime;
    const comp = this.currentTime - this._evalTime();
    this._followRange(now);
    const LABEL = this.options.showNoteLabels ? 30 : 0;
    const DRAW_W = W - LABEL;
    const cursorX = LABEL + DRAW_W * (PAST_MS / (PAST_MS + FUTURE_MS));
    const pad = 10;
    const midiToY = midi => pad + (1 - (midi - this.midiMin) / (this.midiMax - this.midiMin)) * (H - pad * 2);
    const timeToX = t => cursorX + ((t - now) / (PAST_MS + FUTURE_MS)) * DRAW_W;
    const rowH = (H - pad * 2) / (this.midiMax - this.midiMin);

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = INK.bg;
    ctx.fillRect(0, 0, W, H);

    // Rejilla: una línea por semitono, más marcada en cada Do.
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (let m = Math.ceil(this.midiMin); m <= Math.floor(this.midiMax); m++) {
      const name = NOTE_NAMES[((m % 12) + 12) % 12];
      const isC = name === 'C';
      const y = midiToY(m);
      ctx.strokeStyle = INK.line + (isC ? '.18)' : name.includes('#') ? '.025)' : '.06)');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LABEL, Math.round(y) + .5);
      ctx.lineTo(W, Math.round(y) + .5);
      ctx.stroke();
      if (isC && LABEL) {
        ctx.fillStyle = INK.line + '.5)';
        ctx.fillText(`C${Math.floor(m / 12) - 1}`, LABEL - 5, y);
      }
    }

    // Cursor del presente.
    ctx.fillStyle = INK.line + '.06)';
    ctx.fillRect(LABEL, 0, cursorX - LABEL, H);
    ctx.strokeStyle = INK.line + '.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cursorX, 0);
    ctx.lineTo(cursorX, H);
    ctx.stroke();

    // Respiraciones: una coma de partitura en cada pausa tras una frase larga.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '700 18px Georgia, serif';
    for (const t of this.feedback.breathMarks()) {
      const x = timeToX(t + 120);
      if (x < LABEL || x > W) continue;
      ctx.fillStyle = INK.breath;
      ctx.fillText('’', x, 4);
    }

    // Notas de la melodía.
    const evalTime = now - comp;
    const barH = Math.max(6, Math.min(16, rowH * .8));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '500 11px ui-sans-serif, -apple-system, "Segoe UI", sans-serif';
    for (const block of this.targetBlocks) {
      const x0 = timeToX(block.startTime);
      const x1 = timeToX(block.startTime + block.duration);
      if (x1 < LABEL || x0 > W) continue;
      if (block.isInterlude) continue;
      const y = midiToY(block.midi) - barH / 2;
      const w = Math.max(3, x1 - x0 - 1.5);
      const done = block.startTime + block.duration <= evalTime;
      const active = !done && block.startTime <= evalTime;
      const ratio = block.expectedMs ? (block.hitMs || 0) / block.expectedMs : 0;

      ctx.fillStyle = INK.line + (active ? '.3)' : done ? '.08)' : '.16)');
      this._roundRect(x0, y, w, barH, Math.min(4, barH / 2));
      ctx.fill();

      // Tramos cantados afinados: se quedan pintados.
      if (block.hitSpans?.length) {
        ctx.fillStyle = INK.gold;
        for (const [a, b] of block.hitSpans) {
          const sx = Math.max(x0, timeToX(a));
          const ex = Math.min(x0 + w, timeToX(b) + 2);
          if (ex > sx) { this._roundRect(sx, y, ex - sx, barH, Math.min(4, barH / 2)); ctx.fill(); }
        }
      }

      ctx.lineWidth = active ? 1.5 : 1;
      ctx.strokeStyle = done && block.expectedMs && ratio < 0.2 ? 'rgba(255, 138, 99, .75)'
        : active ? INK.cream : INK.line + (done ? '.18)' : '.4)');
      this._roundRect(x0 + .5, y + .5, w - 1, barH - 1, Math.min(4, barH / 2));
      ctx.stroke();

      // Sílaba debajo, solo si cabe.
      const text = String(block.text || '').trim();
      if (text && x0 > LABEL) {
        const width = ctx.measureText(text).width;
        if (width <= w + 2) {
          ctx.fillStyle = INK.line + (active ? '.95)' : done ? '.35)' : '.6)');
          ctx.fillText(text, x0, y + barH + 3);
        }
      }
    }

    // Voz del cantante.
    const active = this._blockAt(evalTime);
    const color = status => status === 'in-tune' ? INK.gold : status === 'near-tune' ? INK.cream : INK.pencil;
    let path = [];
    let pathColor = null;
    const flush = () => {
      if (path.length > 1) {
        ctx.strokeStyle = pathColor;
        ctx.lineWidth = this.options.trailWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(path[0].x, path[0].y);
        for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
        ctx.stroke();
      }
    };
    let head = null;
    let lastMidi = null;
    for (const pt of this.trail) {
      if (pt.silence) { flush(); path = []; pathColor = null; continue; }
      const x = timeToX(pt.time - comp);
      if (x < LABEL) continue;
      // La voz se dibuja en la octava de la nota que tocaba (o junto al trazo anterior).
      const ref = this._blockAt(pt.time - comp);
      const anchor = ref && !ref.isInterlude ? ref.midi : lastMidi ?? active?.midi;
      const midi = anchor != null ? pt.midi + 12 * Math.round((anchor - pt.midi) / 12) : pt.midi;
      const point = { x, y: midiToY(midi) };
      const c = color(pt.accuracyStatus);
      const jumped = lastMidi != null && Math.abs(midi - lastMidi) > 7;
      lastMidi = midi;
      if (jumped) { flush(); path = []; }
      else if (pathColor && c !== pathColor) { const last = path[path.length - 1]; flush(); path = last ? [last] : []; }
      pathColor = c;
      path.push(point);
      head = { ...point, pt, c };
    }
    flush();

    if (head && this._freshPitch()) {
      ctx.fillStyle = head.c;
      ctx.beginPath();
      ctx.arc(head.x, head.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK.cream;
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${head.pt.note}${head.pt.octave}`, head.x + 9, head.y);
    }

    ctx.restore();
  }

  /**
   * Ajusta suavemente el rango vertical a las notas cercanas, para que se vean
   * grandes aunque la canción entera abarque dos octavas.
   */
  _followRange(now) {
    const singable = this._singable || [];
    if (!singable.length) return;
    const near = singable.filter(b => b.startTime + b.duration > now - PAST_MS && b.startTime < now + FUTURE_MS + 2500);
    if (!near.length) return;
    const lo = Math.min(...near.map(b => b.midi)) - 2;
    const hi = Math.max(...near.map(b => b.midi)) + 2;
    const span = Math.max(12, hi - lo);
    const center = (lo + hi) / 2;
    const targetMin = center - span / 2, targetMax = center + span / 2;
    if (!Number.isFinite(this._rangeMin) || Math.abs(targetMin - this._rangeMin) > 18) {
      this._rangeMin = targetMin; this._rangeMax = targetMax;
    } else {
      this._rangeMin += (targetMin - this._rangeMin) * 0.06;
      this._rangeMax += (targetMax - this._rangeMax) * 0.06;
    }
    this.midiMin = this._rangeMin;
    this.midiMax = this._rangeMax;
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
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this._dpr = dpr;
    const rect = parent.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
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
