/**
 * @file PhrasePractice.js
 * @description Aprender a cantar una canción frase a frase, en la misma pantalla de cantar. Primero suena la frase con
 * su melodía, luego le toca a quien canta. Si sale, pasa a la siguiente; si no, dice qué cambiar y la repite, más
 * despacio cuando se atasca. Sin melodía escrita o sin micrófono no se puntúa, pero la frase se repite igual.
 */
import { progressOf, saveProgress } from '../../learn/Progress.js';
import { learnSound } from '../../learn/Sound.js';
import { toast } from '../Toast.js';

/** Con esto, la frase está aprendida. */
const PASS = 62;
const TRIES = 3;
const SLOWER = .8;
const TAIL_MS = 260;
/** Lo que se adelantan las notas de guía al reloj, para que lleguen a tiempo. */
const AHEAD_MS = 320;
const pause = { turn: 500, good: 1300, again: 1900 };
/** Con qué nombre se guarda lo que se sabe cantar de una canción. */
export const sungId = ({ title, artist = '' }) => `voice:${title}|${artist}`;

export class PhrasePractice {
  /** @param {import('./SingStage.js').SingStage} stage */
  constructor(stage) { this.stage = stage; this.on = false; this.reset(); }

  reset() { this.phase = ''; this.index = 0; this.tries = 0; this.message = null; this.range = null; this.verdict = null; this.next = 0; this.isWaiting = false; clearTimeout(this.timer); }

  get isListening() { return this.on && this.phase === 'listen'; }
  /** Sonando, o entre una frase y la siguiente: para quien canta, en marcha. */
  get isRunning() { return this.on && (this.isWaiting || this.stage.playing); }
  get hasNotes() { return Boolean(this.stage.lane?.hasMelody); }

  /** Las frases de la canción: las de la melodía o, sin ella, las líneas de la letra. */
  get phrases() {
    const { lane, lyrics } = this.stage; if (!lane) return [];
    return lane.hasMelody ? lane.phrases.map(({ start, end, notes }) => ({ start, end, notes })) : (lyrics?.items || []).map(({ start, end }) => ({ start, end, notes: [] }));
  }

  /** Cambia la letra o la melodía: las frases son otras. */
  changed() { if (!this.on) return; const { phrases } = this; if (!phrases.length) this.leave(); else if (this.index >= phrases.length) this.index = 0; if (this.on && !this.phase) this.arm(); }

  /** Lo que ya se sabe de otras veces. Si las frases han cambiado, ya no vale. */
  recall() { const saved = progressOf(sungId(this.stage.song)); this.known = new Set(saved?.total === this.phrases.length ? saved.mastered : []); }

  /** La primera frase por aprender desde donde está la canción. */
  whereToStart(now = this.stage.engine.lyricTimeMs) {
    const { phrases, known } = this; const here = Math.max(0, phrases.findIndex(({ end }) => end > now));
    if (here > 0) return here;
    const next = phrases.findIndex((_, i) => !known.has(i)); return Math.max(0, next);
  }

  /** Deja todo listo para empezar con el play: así se entra desde «Aprender». */
  arm() {
    const { stage } = this; if (!this.phrases.length) return;
    if (!this.on) { this.on = true; this.usualTempo = stage.engine.tempoBpm; this.recall(); this.index = this.whereToStart(0); }
    this.message = { tone: 'listen', text: this.hasNotes ? 'Dale al play: escuchas una frase y la cantas' : 'Dale al play: vamos frase a frase' };
    stage.sync();
  }

  async toggle(on = !this.on) {
    if (!on) { this.leave(); this.stage.pause(); this.stage.sync(); return; }
    const { stage, phrases } = this; if (!phrases.length) return;
    this.on = true; this.recall(); this.index = this.whereToStart(); this.usualTempo = stage.engine.tempoBpm;
    if (!this.hasNotes) toast.show('De esta canción no tenemos la melodía: se repite cada frase para que la cantes encima.', { id: 'frases' });
    await this.begin();
  }

  /** La frase que toca, desde el principio. */
  async begin() {
    this.wakeGuide(); const { stage } = this;
    // Para decir cómo ha salido hay que oírla: se pregunta aquí, una vez, antes de que suene nada.
    if (!this.asked && this.on) { this.asked = true; await stage.listenForPhrases(); if (!this.on || !stage.mounted) return; }
    await this.start(this.hasNotes ? 'listen' : 'sing');
  }

  /** El botón grande: para, o sigue con la frase en la que se estaba. */
  async playPause() {
    const { stage } = this;
    if (!this.isRunning && !stage.engine.starting) { await (this.phase === 'sing' ? (this.wakeGuide(), this.start('sing')) : this.begin()); return; }
    this.halt(); this.range = null; this.message = { tone: '', text: `En pausa · frase ${this.index + 1} de ${this.phrases.length}` }; stage.pause(); stage.sync();
  }

  /** Sale del modo y deja la velocidad como estaba. */
  leave() {
    if (!this.on) return;
    this.on = false; this.hush(); this.stage.lane?.setListening(true); if (this.usualTempo) this.stage.engine.setTempoBpm(this.usualTempo); this.reset();
  }

  /** Para donde está, sin salir del modo. */
  halt() { clearTimeout(this.timer); this.isWaiting = false; this.hush(); }

  async goTo(ms) { const { phrases } = this; const found = phrases.findIndex(({ end }) => end > ms); if (found < 0) return; this.move(found); await this.begin(); }
  async forward() { const { phrases } = this; if (this.index + 1 >= phrases.length) { this.finish(); return; } this.move(this.index + 1); await this.begin(); }
  async again() { await this.begin(); }

  move(index) { this.index = index; this.tries = 0; this.verdict = null; if (this.usualTempo) this.stage.engine.setTempoBpm(this.usualTempo); }

  finish() {
    const { known, phrases, hasNotes } = this; const left = phrases.length - known.size;
    this.stage.pause(); this.leave(); this.stage.sync();
    toast.show(!hasNotes || !left ? 'Ya está la canción entera. Prueba a cantarla de un tirón.' : `Te sabes ${known.size} de ${phrases.length} frases. Las que faltan se quedan apuntadas.`, 'success');
  }

  /** Pone una frase: `listen` con la melodía sonando, `sing` para cantarla. */
  async start(phase) {
    const { stage, phrases } = this; const phrase = phrases[this.index]; if (!phrase) return;
    this.halt();
    stage.engine.pause(); stage.lane.pause();
    this.phase = phase; this.verdict = null;
    this.message = phase === 'listen' ? { tone: 'listen', text: `Escucha · ${this.index + 1} de ${phrases.length}` } : null;
    const { engine } = stage; const before = phrases[this.index - 1]; const beat = engine.timeline?.beatMs || 60000 / engine.baseTempoBpm;
    // Un compás de entrada para cogerla a tiempo, sin repetir entera la frase de antes.
    const from = Math.max(0, phrase.start - Math.max(1100, Math.min(beat * 4, phrase.start - (before ? before.end - 400 : 0))));
    this.range = { from, to: phrase.end + TAIL_MS }; this.next = 0; this.notes = phrase.notes;
    stage.seek(from + (engine.usesBand ? 0 : engine.offsetMs));
    stage.lane.setListening(phase === 'sing');
    stage.sync();
    await stage.play();
  }

  /** En cada fotograma: al llegar al final de la frase, lo siguiente. */
  tick(ms) {
    if (!this.on || !this.range || !this.stage.playing) return;
    if (this.phase === 'sing' && !this.message && ms < this.range.to - 400 && ms > this.range.from && !this.stage.advice) this.message = null;
    if (ms >= this.range.to) this.ended();
  }

  ended() {
    if (!this.on || !this.range) return;
    const { stage } = this; const wasListening = this.phase === 'listen'; this.range = null; this.isWaiting = true;
    // Entre frase y frase se sigue escuchando: volver a abrir el micrófono cada vez cortaría la entrada.
    stage.engine.pause(); stage.lane.pause(); this.hush();
    if (wasListening) { this.message = { tone: 'sing', text: 'Ahora tú' }; stage.showVoice(); this.later(() => this.start('sing'), pause.turn); return; }
    const { verdict } = this; this.tries += 1;
    if (!verdict) { this.message = { tone: 'sing', text: 'Siguiente frase' }; stage.showVoice(); this.later(() => this.forward(), pause.turn); stage.sync(); return; }
    if (verdict.score >= PASS) this.remember();
    const isDone = verdict.score >= PASS || this.tries >= TRIES; const slows = !isDone && this.tries >= 2 && verdict.score < 45;
    this.message = { tone: verdict.tone, text: isDone && verdict.score < PASS ? `${verdict.text}. Luego la repasamos` : slows ? `${verdict.text}. Vamos más despacio` : verdict.text };
    if (slows) stage.engine.setTempoBpm(this.usualTempo * SLOWER);
    stage.sync();
    this.later(() => (isDone ? this.forward() : this.start(this.tries === 1 ? 'sing' : 'listen')), isDone ? pause.good : pause.again);
  }

  /** Una frase más que se sabe: se queda apuntada en el dispositivo y sale en «Aprender». */
  remember() {
    const { stage, known, phrases } = this; const { id, title, artist = '' } = stage.song; known.add(this.index);
    saveProgress({ id: sungId(stage.song), kind: 'voice', title, artist }, { song: { id, title, artist }, with: 'voice' }, { done: known.size, total: phrases.length, mastered: [...known] });
  }

  /** Cómo ha salido la frase que se acaba de cantar. Llega un poco antes de que pare la música. */
  judged(verdict) { if (this.phase === 'sing') this.verdict = verdict; }

  later(action, ms) { clearTimeout(this.timer); this.isWaiting = true; this.timer = setTimeout(() => { this.isWaiting = false; if (this.on && this.stage.mounted) void action(); }, ms); }

  // ── La melodía de guía ────────────────────────────────────────────────────

  /** Dentro del toque: el iPhone solo deja sonar lo que empieza en uno. */
  wakeGuide() { learnSound.wake(); void learnSound.load(['piano']).catch(() => {}); }

  /** Toca las notas que vienen, cada una en su momento. */
  guide(ms) {
    const { stage } = this; const notes = this.isListening ? this.notes : stage.notes; if (!notes?.length || !learnSound.context) return;
    const rate = stage.engine.playbackRate; const { context } = learnSound; const late = (context.outputLatency || context.baseLatency || 0) * 1000;
    // Al saltar, se empieza por la nota que toque.
    if (this.guided !== notes || ms < this.guidedAt - 80 || ms > this.guidedAt + 1500) { this.guided = notes; this.next = notes.findIndex(({ startTime }) => startTime >= ms - 30); if (this.next < 0) this.next = notes.length; }
    this.guidedAt = ms;
    while (this.next < notes.length && notes[this.next].startTime <= ms + AHEAD_MS * rate) {
      const note = notes[this.next]; this.next += 1; if (note.isInterlude) continue;
      const midi = (note.originalMidi ?? note.midi) + stage.engine.effectiveTranspose;
      learnSound.note(midi, { length: Math.max(.12, note.duration / 1000 / rate - .02), velocity: this.isListening ? 92 : 66, after: Math.max(0, (note.startTime - ms) / 1000 / rate - late / 1000) });
    }
  }

  hush() { this.guided = null; learnSound.hush(); }
}

export default PhrasePractice;
