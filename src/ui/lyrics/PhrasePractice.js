/**
 * @file PhrasePractice.js
 * @description Aprender a cantar una canción frase a frase, en la misma pantalla de cantar. Primero suena la frase con
 * su melodía, luego le toca a quien canta. Si sale, pasa a la siguiente; si no, dice qué cambiar y la repite, más
 * despacio cuando se atasca. Sin melodía escrita o sin micrófono no se puntúa, pero la frase se repite igual.
 */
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

export class PhrasePractice {
  /** @param {import('./SingStage.js').SingStage} stage */
  constructor(stage) { this.stage = stage; this.on = false; this.reset(); }

  reset() { this.phase = ''; this.index = 0; this.tries = 0; this.message = null; this.range = null; this.verdict = null; this.next = 0; clearTimeout(this.timer); }

  get isListening() { return this.on && this.phase === 'listen'; }
  get hasNotes() { return Boolean(this.stage.lane?.hasMelody); }

  /** Las frases de la canción: las de la melodía o, sin ella, las líneas de la letra. */
  get phrases() {
    const { lane, lyrics } = this.stage; if (!lane) return [];
    return lane.hasMelody ? lane.phrases.map(({ start, end, notes }) => ({ start, end, notes })) : (lyrics?.items || []).map(({ start, end }) => ({ start, end, notes: [] }));
  }

  /** Cambia la letra o la melodía: las frases son otras. */
  changed() { if (!this.on) return; const { phrases } = this; if (!phrases.length) this.leave(); else if (this.index >= phrases.length) this.index = 0; }

  async toggle(on = !this.on) {
    if (!on) { this.leave(); this.stage.pause(); this.stage.sync(); return; }
    const { stage, phrases } = this; if (!phrases.length) return;
    this.on = true; this.wakeGuide();
    const now = stage.engine.lyricTimeMs; const found = phrases.findIndex(({ end }) => end > now); this.index = Math.max(0, found);
    this.usualTempo = stage.engine.tempoBpm;
    if (!this.hasNotes) toast.show('De esta canción no tenemos la melodía: se repite cada frase para que la cantes encima.', { id: 'frases' });
    await this.start(this.hasNotes ? 'listen' : 'sing');
  }

  /** Sale del modo y deja la velocidad como estaba. */
  leave() {
    if (!this.on) return;
    this.on = false; this.hush(); this.stage.lane?.setListening(true); if (this.usualTempo) this.stage.engine.setTempoBpm(this.usualTempo); this.reset();
  }

  /** Para donde está, sin salir del modo. */
  halt() { clearTimeout(this.timer); this.hush(); }

  async goTo(ms) { const { phrases } = this; const found = phrases.findIndex(({ end }) => end > ms); if (found < 0) return; this.move(found); await this.start(this.hasNotes ? 'listen' : 'sing'); }
  async forward() { const { phrases } = this; if (this.index + 1 >= phrases.length) { this.finish(); return; } this.move(this.index + 1); await this.start(this.hasNotes ? 'listen' : 'sing'); }
  async again() { this.wakeGuide(); await this.start(this.hasNotes ? 'listen' : 'sing'); }

  move(index) { this.index = index; this.tries = 0; this.verdict = null; if (this.usualTempo) this.stage.engine.setTempoBpm(this.usualTempo); }

  finish() { this.stage.pause(); this.leave(); this.stage.sync(); toast.show('Ya está la canción entera. Prueba a cantarla de un tirón.', 'success'); }

  /** Pone una frase: `listen` con la melodía sonando, `sing` para cantarla. */
  async start(phase) {
    const { stage, phrases } = this; const phrase = phrases[this.index]; if (!phrase) return;
    clearTimeout(this.timer); this.hush();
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
    const { stage } = this; const wasListening = this.phase === 'listen'; this.range = null;
    // Entre frase y frase se sigue escuchando: volver a abrir el micrófono cada vez cortaría la entrada.
    stage.engine.pause(); stage.lane.pause(); this.hush();
    if (wasListening) { this.message = { tone: 'sing', text: 'Ahora tú' }; stage.showVoice(); this.later(() => this.start('sing'), pause.turn); return; }
    const { verdict } = this; this.tries += 1;
    if (!verdict) { this.message = { tone: 'sing', text: 'Siguiente frase' }; stage.showVoice(); this.later(() => this.forward(), pause.turn); stage.sync(); return; }
    const isDone = verdict.score >= PASS || this.tries >= TRIES; const slows = !isDone && this.tries >= 2 && verdict.score < 45;
    this.message = { tone: verdict.tone, text: isDone && verdict.score < PASS ? `${verdict.text}. Luego la repasamos` : slows ? `${verdict.text}. Vamos más despacio` : verdict.text };
    if (slows) stage.engine.setTempoBpm(this.usualTempo * SLOWER);
    stage.sync();
    this.later(() => (isDone ? this.forward() : this.start(this.tries === 1 ? 'sing' : 'listen')), isDone ? pause.good : pause.again);
  }

  /** Cómo ha salido la frase que se acaba de cantar. Llega un poco antes de que pare la música. */
  judged(verdict) { if (this.phase === 'sing') this.verdict = verdict; }

  later(action, ms) { clearTimeout(this.timer); this.timer = setTimeout(() => { if (this.on && this.stage.mounted) void action(); }, ms); }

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
