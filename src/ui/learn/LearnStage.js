/**
 * @file LearnStage.js
 * @description La pantalla de la clase: lo que hay que tocar o cantar, cayendo hacia el teclado o hacia el acorde, y,
 * entre ejercicio y ejercicio, lo que dice el profesor. Con él se sigue su plan; a tu aire se elige la mano, la
 * velocidad y el trozo. Sirve igual para piano, guitarra, ukelele y voz: solo cambian el oído y el instrumento.
 */
import { events } from '../../core/EventBus.js';
import { midiController } from '../../audio/MidiController.js';
import { describeMicrophoneProblem } from '../../audio/AudioSession.js';
import { Coach, passed } from '../../learn/Coach.js';
import { DELAY, PianoEar, STRUM_DELAY, StrumEar, VoiceEar } from '../../learn/Ear.js';
import { Judge, offKey, SingJudge } from '../../learn/Judge.js';
import { fingersOf } from '../../learn/Fingers.js';
import { keysFor, noteName, notesIn } from '../../learn/Piece.js';
import { progressOf, saveProgress } from '../../learn/Progress.js';
import { learnSound } from '../../learn/Sound.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { segmented, toggleRow } from '../Controls.js';
import { glyph } from '../Glyphs.js';
import { trapModalFocus } from '../ModalFocus.js';
import { ChordBoard } from './ChordBoard.js';
import { PianoKeys } from './PianoKeys.js';
import { PianoRoll } from './PianoRoll.js';

const HANDS = { R: 'Mano derecha', L: 'Mano izquierda', RL: 'Las dos manos' };
const SPEEDS = [40, 55, 70, 85, 100];
const HINT_AFTER = 6;
const percent = value => `${Math.round(value * 100)} %`;

export class LearnStage {
  /** @param {object} piece @param {{mode: 'coach'|'free'|'listen', input: 'touch'|'mic'|'midi', headphones?: boolean, place?: object, names?: string, onClose: Function}} options */
  constructor(piece, { mode, input, headphones = false, place = null, names = 'latin', onClose }) {
    Object.assign(this, { piece, mode, input, headphones, place, names, onClose }); this.isVoice = piece.kind === 'voice'; this.isStrings = piece.kind === 'guitar' || piece.kind === 'ukulele';
    this.fingers = piece.kind === 'piano' ? new Map(piece.hands.flatMap(hand => [...fingersOf(piece.notes.filter(note => note.hand === hand), hand)])) : null; this.marks = new Map(); this.isRunning = false; this.releases = new Map();
    this.free = { hands: piece.hands.join(''), speed: 70, waits: true, phrase: 'all' };
    const root = document.createElement('section'); root.className = 'piano-stage'; root.id = 'pianoStage'; root.tabIndex = -1; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', `${this.isVoice ? 'Cantar' : 'Tocar'} ${piece.title}`);
    root.innerHTML = `
      <header class="piano-top">
        <button type="button" class="icon-button" data-do="close" aria-label="Salir">${glyph('close', 22)}</button>
        <div><h2></h2><p></p></div>
        <button type="button" class="icon-button" data-do="pause" aria-label="Pausa" hidden>${glyph('pause', 24)}</button>
      </header>
      <ol class="piano-map" aria-label="Frases de la pieza"></ol>
      <p class="piano-line" aria-hidden="true" ${piece.lines.length ? '' : 'hidden'}></p>
      <div class="piano-roll"><canvas aria-hidden="true"></canvas><p class="piano-hint" role="status"></p><div class="piano-card" hidden></div></div>
      <div class="piano-keys" role="group" aria-label="${this.isStrings ? 'Acordes' : 'Teclado. También con las letras de la A a la Ñ'}"></div>`;
    this.root = root; this.title = root.querySelector('h2'); this.about = root.querySelector('.piano-top p'); this.card = root.querySelector('.piano-card'); this.hint = root.querySelector('.piano-hint'); this.pauseButton = root.querySelector('[data-do="pause"]'); this.mapList = root.querySelector('.piano-map');
    document.body.append(root);
    this.silenced = [...document.body.children].filter(node => node !== root && !node.inert && !node.matches('script, style, link, #toast-container')); this.silenced.forEach(node => { node.inert = true; });
    this.roll = new PianoRoll(root.querySelector('canvas'), { names });
    const board = root.querySelector('.piano-keys');
    this.keys = this.isStrings ? new ChordBoard(board, { instrument: piece.kind, onPress: () => this.tapped() }) : new PianoKeys(board, { names, onPress: midi => this.played(midi, 'touch'), onRelease: midi => this.released(midi) });
    this.releaseFocus = trapModalFocus(root, { onClose: () => this.leave(), initialFocus: root, isScreen: true });
    root.addEventListener('click', event => { const button = event.target.closest('[data-do]'); if (button) this.act(button.dataset.do); });
    root.addEventListener('change', event => this.changed(event.target));
    this.onKey = event => {
      if (event.type === 'keydown' && event.key === ' ' && !event.target.closest('button, input')) { event.preventDefault(); this.act(this.isRunning ? 'pause' : 'start'); return; }
      if (this.isRunning && this.input === 'touch' && this.keys.letter(event, event.type === 'keydown', this.judge?.step?.notes.at(-1).midi)) event.preventDefault();
    };
    root.addEventListener('keydown', this.onKey); root.addEventListener('keyup', this.onKey);
    this.onHidden = () => { if (document.hidden && this.isRunning) this.pause(); }; document.addEventListener('visibilitychange', this.onHidden);
    this.unsubs = [events.on('midi:noteOn', ({ note, velocity }) => { if (this.input === 'midi') this.played(note, 'midi', velocity); }), events.on('midi:noteOff', ({ note }) => this.released(note))];
    const onNote = midi => this.played(midi, 'mic'); const expected = () => this.expected();
    this.ear = this.isVoice ? new VoiceEar({ onVoice: sung => this.sang(sung) }) : this.isStrings ? new StrumEar({ expected, onNote, chords: this.strummable() }) : new PianoEar({ expected, onNote, onWrong: onNote });
    // El audio y el micrófono tienen que pedirse dentro del toque que ha abierto esta pantalla.
    learnSound.wake(); this.ready = this.prepare();
    if (mode === 'coach') { const before = progressOf(piece.id) || {}; this.coach = new Coach(piece, { mastered: before.mastered, weak: before.weak, names }); this.offer(); }
    else if (mode === 'listen') this.listen({ from: 0, to: piece.length + .01, hands: 'RL', speed: 1, title: piece.title });
    else this.offerFree();
  }

  async prepare() {
    const sound = learnSound.load(this.isStrings ? ['piano', this.guitar] : ['piano']).catch(error => console.warn('[Piano] Sin las grabaciones:', error));
    if (this.mode !== 'listen' && this.input === 'mic') {
      try { await this.ear.open(learnSound.context); } catch (error) { this.input = 'touch'; this.problem = `${describeMicrophoneProblem(error)} Mientras, puedes tocar en la pantalla.`; this.say(this.problem); }
    }
    if (this.mode !== 'listen' && this.input === 'midi') {
      const isOpen = await midiController.initialize();
      if (!isOpen || !midiController.inputs.length) { this.input = 'touch'; this.problem = 'No veo ningún teclado MIDI. Enchúfalo y vuelve a entrar; mientras, puedes tocar en la pantalla.'; this.say(this.problem); }
    }
    await sound;
  }

  get guitar() { return this.piece.kind === 'ukulele' ? 'ukulele' : 'steel'; }
  chordOf(note) { return this.piece.chords.find(({ shape, sounding }) => sounding === note.chord && shape === note.label); }
  /** Los acordes de la pieza, con el número que llevan sus golpes. */
  strummable() { const found = new Map(); for (const note of this.piece.notes) if (!found.has(note.midi)) found.set(note.midi, { id: note.midi, pitches: this.chordOf(note).pitches }); return [...found.values()].filter(({ pitches }) => pitches.length); }
  /** Con el micrófono abierto y sin auriculares, la app se oiría a sí misma. */
  get isQuiet() { return this.input === 'mic' && !this.headphones; }

  say(text) { this.hint.textContent = text; }

  // ---------- Entre ejercicio y ejercicio ----------

  setCard(html) { this.card.innerHTML = html && `${html}<p class="piano-turn">Con el móvil tumbado las teclas salen más anchas.</p>`; this.card.hidden = !html; this.root.classList.toggle('has-card', Boolean(html)); if (html) this.card.querySelector('.is-primary')?.focus({ preventScroll: true }); }

  /** El profesor propone el ejercicio que toca; `told`, lo que dice del anterior. */
  offer(told = null) {
    const { coach } = this; const { exercise } = coach; this.showMap();
    if (!exercise) { this.finale(told); return; }
    this.current = exercise; this.preview(exercise);
    const how = [this.piece.hands.length > 1 ? HANDS[exercise.hands] : '', exercise.waits ? 'la música te espera' : `a ritmo, al ${percent(exercise.speed)}`].filter(Boolean).join(' · ').replace(/^./, first => first.toUpperCase());
    this.setCard(`
      ${told ? this.toldHTML(told) : ''}
      <div class="piano-next"><h3>${escapeHTML(exercise.title)}</h3><p>${escapeHTML(exercise.why)}</p><small>${how}</small></div>
      <div class="piano-buttons"><button type="button" class="tc-button is-primary" data-do="start">${told ? 'Seguir' : 'Empezar'}</button><button type="button" class="tc-button" data-do="example">Oírlo antes</button></div>
      <div class="piano-more"><button type="button" class="piano-skip" data-do="skip">Saltar este</button>${this.phraseChooser('learnGoTo', exercise.phrase, 'Ir a otra frase')}</div>`);
  }

  /** Cada frase, con lo que se canta en ella si se sabe. */
  phraseChooser(name, current, label, first = '') {
    const { phrases, lines } = this.piece; if (phrases.length < 2) return '';
    const about = ({ from, to }) => { const text = lines.find(line => line.at >= from - .05 && line.at < to - .05)?.text || ''; return text ? `: ${text.length > 34 ? `${text.slice(0, 33).trim()}…` : text}` : ''; };
    return `<label class="piano-choose"><span>${label}</span><select name="${name}">${first}${phrases.map((phrase, i) => `<option value="${i}" ${String(i) === String(current) ? 'selected' : ''}>Frase ${i + 1}${escapeHTML(about(phrase))}</option>`).join('')}</select></label>`;
  }

  toldHTML({ title, text, result, isGood }) {
    const scores = [['Notas', result.notes], ...(result.rhythm === null ? [] : [['Ritmo', result.rhythm]])];
    return `<div class="piano-told ${isGood ? 'is-good' : ''}" role="status"><h3>${escapeHTML(title)}</h3><p>${escapeHTML(text)}</p><dl>${scores.map(([name, value]) => `<div><dt>${name}</dt><dd>${percent(value)}</dd></div>`).join('')}</dl></div>`;
  }

  finale(told) {
    const { done, total } = this.coach.save(); const left = total - done;
    this.title.textContent = this.piece.title; this.about.textContent = 'Clase terminada';
    this.setCard(`${told ? this.toldHTML(told) : ''}
      <div class="piano-next"><h3>${left ? `Te sabes ${done} de ${total} frases` : 'Pieza aprendida'}</h3><p>${left ? 'Las que faltan se quedan apuntadas: otro día empezaremos por ellas.' : 'Vuelve mañana y tócala una vez: así se queda.'}</p></div>
      <div class="piano-buttons"><button type="button" class="tc-button is-primary" data-do="close">Terminar</button><button type="button" class="tc-button" data-do="restart">Otra vez entera</button></div>`);
  }

  offerFree(told = null) {
    const { free, piece } = this; this.current = this.freeExercise(); this.preview(this.current); this.showMap();
    this.setCard(`${told ? this.toldHTML(told) : ''}
      ${piece.hands.length > 1 ? segmented('pianoHands', 'Qué mano tocas', [['RL', 'Las dos'], ['R', 'Derecha'], ['L', 'Izquierda']], free.hands) : ''}
      ${segmented('pianoSpeed', 'Velocidad', SPEEDS.map(speed => [speed, `${speed} %`]), free.speed)}
${this.phraseChooser('pianoPhrase', free.phrase, 'Qué trozo', '<option value="all">La pieza entera</option>')}
      ${toggleRow('pianoWaits', 'Esperarme en cada nota', 'La música no sigue hasta que tocas la buena', free.waits)}
      <div class="piano-buttons"><button type="button" class="tc-button is-primary" data-do="start">Tocar</button><button type="button" class="tc-button" data-do="example">Oírlo antes</button></div>`);
    this.card.querySelector('#pianoWaits').addEventListener('click', event => { free.waits = !free.waits; event.currentTarget.setAttribute('aria-checked', String(free.waits)); this.current = this.freeExercise(); });
  }

  freeExercise() {
    const { free, piece } = this; const phrase = piece.phrases[free.phrase]; const range = phrase || { from: 0, to: piece.length + .01 };
    const hands = notesIn(piece, range, free.hands).length ? free.hands : piece.hands.join('');
    return { from: range.from, to: range.to, hands, waits: free.waits, speed: free.speed / 100, title: phrase ? `Frase ${phrase.index + 1}` : piece.title, phrase: phrase?.index ?? -1 };
  }

  changed({ name, value }) {
    if (name === 'learnGoTo') { this.coach.goTo(Number(value)); this.offer(); return; }
    const { free } = this; if (!name?.startsWith('piano')) return;
    if (name === 'pianoHands') free.hands = value; if (name === 'pianoSpeed') free.speed = Number(value); if (name === 'pianoPhrase') free.phrase = value;
    this.current = this.freeExercise(); this.preview(this.current); this.showMap();
  }

  showMap() {
    const words = { known: 'aprendida', now: 'ahora', weak: 'para repasar', new: 'por aprender' };
    const map = this.coach ? this.coach.map : this.piece.phrases.map((_, i) => (i === this.current?.phrase ? 'now' : 'new'));
    this.mapList.hidden = map.length < 2 || this.mode === 'listen';
    this.mapList.innerHTML = map.map((state, i) => `<li data-state="${state}"><span class="sr-only">Frase ${i + 1}, ${words[state]}</span></li>`).join('');
  }

  /** Coloca el teclado y las notas del ejercicio, paradas. */
  preview(exercise) {
    const own = notesIn(this.piece, exercise, exercise.hands); this.mine = new Set(own); this.shown = notesIn(this.piece, exercise);
    this.marks.clear(); this.keys.show(this.isStrings ? own : keysFor(own)); this.at = exercise.from; this.title.textContent = exercise.title; this.about.textContent = this.piece.title === exercise.title ? this.piece.artist : this.piece.title; this.draw(exercise.speed);
    this.root.classList.toggle('is-cramped', this.keys.whites.length > 0 && this.roll.width / this.keys.whites.length < 17); this.sung = null; this.showLine();
    if (this.isStrings) this.showChords(own[0]);
  }

  // ---------- Tocar ----------

  act(what) {
    learnSound.wake();
    if (what === 'close') this.leave();
    if (what === 'start') void this.start(this.current);
    if (what === 'example') this.listen(this.current);
    if (what === 'pause') this.pause();
    if (what === 'resume') this.resume();
    if (what === 'skip') { this.coach.skip(); this.offer(); }
    if (what === 'options') this.back();
    if (what === 'restart') { this.coach = new Coach(this.piece, { ...this.coach.save(), names: this.names }); this.offer(); }
  }

  back() { this.halt(); if (this.mode === 'coach') this.offer(); else if (this.mode === 'free') this.offerFree(); else this.leave(); }

  async start(exercise) {
    if (!exercise || this.isStarting) return;
    this.isStarting = true; this.say(this.problem || 'Preparando los instrumentos…'); await this.ready; this.isStarting = false; if (this.isGone) return;
    this.preview(exercise); this.setCard(''); this.judge = new (this.isVoice ? SingJudge : Judge)([...this.mine], exercise); this.isExample = false; this.run(exercise);
    this.say(this.problem || (exercise.waits ? '' : this.isVoice ? 'Entra cuando la primera nota llegue abajo' : 'Entra cuando la primera nota llegue a la línea')); this.problem = '';
  }

  /** El piano toca solo, para saber cómo suena. */
  listen(exercise) {
    void this.ready.then(() => {
      if (this.isGone) return;
      this.current = exercise; this.preview(exercise); if (this.mode === 'listen') this.keys.show(this.isStrings ? [] : keysFor([...this.mine]));
      this.setCard(''); this.judge = null; this.isExample = true; this.run({ ...exercise, waits: false, speed: this.mode === 'listen' ? 1 : Math.max(.7, exercise.speed) }); this.say('Escucha');
    });
  }

  run(exercise) {
    this.running = exercise; const { beatsPerBar, tempo } = this.piece; this.beat = tempo ? 60 / tempo : .6;
    // Dos segundos largos para poner las manos; a ritmo, contando los pulsos de un compás.
    const lead = exercise.waits || this.isExample ? .9 : Math.max(1.8, Math.min(8, Math.ceil(beatsPerBar || 4)) * this.beat);
    this.at = exercise.from - lead * (exercise.waits || this.isExample ? exercise.speed : 1); this.clicked = Math.ceil((this.at - exercise.from) / this.beat - .01) - 1;
    // Con quien canta o rasguea suena un piano de fondo, menos mientras la música espera.
    const backing = exercise.waits && !this.isExample ? [] : this.piece.backing.filter(note => note.at >= exercise.from - .01 && note.at < exercise.to - .01).map(note => ({ ...note, isBacking: true }));
    this.waiting = [...this.shown.filter(note => this.isExample || !this.mine.has(note)), ...backing].sort((a, b) => a.at - b.at); this.rushTo = null; this.idle = 0; this.endedAt = null;
    this.ear.isDeaf = this.isExample; this.aim(); this.lineAt = -1; this.resume(); if (this.isVoice && this.judge?.waits) this.giveNote();
  }

  resume() { this.setCard(''); this.isRunning = true; this.pauseButton.hidden = false; this.last = performance.now(); cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(now => this.tick(now)); this.root.focus({ preventScroll: true }); }

  pause() {
    if (!this.isRunning) return;
    this.isRunning = false; cancelAnimationFrame(this.frame); this.pauseButton.hidden = true; learnSound.hush();
    this.setCard(`<div class="piano-next"><h3>En pausa</h3></div><div class="piano-buttons"><button type="button" class="tc-button is-primary" data-do="resume">Seguir</button><button type="button" class="tc-button" data-do="${this.isExample && this.mode === 'listen' ? 'close' : 'options'}">${this.mode === 'listen' ? 'Salir' : 'Dejarlo'}</button></div>`);
  }

  halt() { this.isRunning = false; cancelAnimationFrame(this.frame); this.pauseButton.hidden = true; learnSound.hush(); this.keys.point([]); this.say(''); }

  tick(now) {
    if (!this.isRunning) return;
    const passedSeconds = Math.min(.1, (now - this.last) / 1000); this.last = now; const { judge, running } = this;
    const isRushing = this.rushTo !== null && this.at < this.rushTo; let next = this.at + passedSeconds * running.speed * (isRushing ? 6 : 1);
    if (isRushing && next >= this.rushTo) { next = this.rushTo; this.rushTo = null; }
    this.at = judge ? judge.limit(next) : next;
    if (!running.waits && !this.isExample && this.piece.tempo) { const beat = Math.floor((this.at - running.from) / this.beat + 1e-6); if (beat > this.clicked) { this.clicked = beat; const per = Math.max(1, Math.round(this.piece.beatsPerBar || 4)); if (beat < 0 || this.at < running.to) learnSound.click((beat % per + per) % per === 0); } }
    // La otra mano y el acompañamiento suenan solos, menos si el micrófono los fuera a oír como tuyos.
    while (this.waiting.length && this.waiting[0].at <= this.at + .005) {
      const note = this.waiting.shift(); if (this.isExample || !this.isQuiet) this.sound(note, running.speed);
      if (this.isExample && !note.isBacking) { this.keys.flash(note.midi, note.hand); if (this.isStrings) this.showChords(note); }
    }
    if (judge) {
      const lost = judge.advance(this.at); lost.forEach(note => this.marks.set(note.id, 'miss')); if (!judge.waits && this.isStrings && judge.step) this.showChords(judge.step.notes[0]);
      if (judge.waits && judge.step && this.at >= judge.step.at) { this.idle += passedSeconds; if (this.idle > HINT_AFTER) { this.idle = -1e9; const both = running.hands === 'RL'; if (this.isVoice) { this.idle = 0; this.giveNote(); this.say(`Canta ${noteName(judge.step.notes[0].midi, this.names)}`); } else if (this.isStrings) this.say(`Toca ${judge.step.notes[0].label}`); else this.say(`Toca ${judge.step.notes.filter(note => judge.step.left.has(note)).map(note => `${noteName(note.midi, this.names)}${both ? ` con la ${note.hand === 'L' ? 'izquierda' : 'derecha'}` : ''}`).join(' y ')}`); } }
    }
    this.showLine(); this.draw(running.speed);
    const isOver = judge?.waits ? judge.isDone : this.at >= running.to && (!judge || judge.isDone || this.at > running.to + .3);
    if (isOver) { this.endedAt ??= now; if (now - this.endedAt > (this.isExample ? 350 : 650)) { this.over(); return; } }
    this.frame = requestAnimationFrame(time => this.tick(time));
  }

  draw(speed) { this.roll.draw({ at: this.at, speed, notes: this.shown, mine: this.mine, marks: this.marks, bars: this.piece.bars.filter(bar => bar >= this.current.from - .01 && bar <= this.current.to + .01), places: this.keys.places, fingers: this.fingers, voice: this.sung, isInTune: this.isInTune }); }


  sound(note, speed) {
    const length = note.length / speed; if (note.isBacking) { learnSound.note(note.midi, { length, velocity: 52 }); return; }
    if (this.isStrings) learnSound.strum(this.chordOf(note).pitches, { length, stroke: note.stroke, instrument: this.guitar }); else learnSound.note(note.midi, { length, velocity: this.isExample ? 84 : 58 });
  }

  /** Señala lo que toca ahora. */
  aim() { const { judge } = this; if (!judge?.step) { this.keys.point([]); return; } if (this.isStrings) this.showChords(judge.step.notes[0]); else this.keys.point(judge.waits ? judge.step.notes : [], null, this.fingers); }

  /** El acorde de ahora y el primero distinto que viene. */
  showChords(note) { const next = this.piece.notes.find(other => other.at > note.at && other.label !== note.label) || null; this.keys.point([note], next); }

  /** El verso que se canta en este momento, para no perderse. */
  showLine() {
    const { lines } = this.piece; if (!lines.length) return;
    const at = this.isRunning ? this.at : this.current?.from || 0; const line = lines.find(({ at: from, to }) => at >= from - .4 && at < to - .4); if (line === this.line && this.isRunning) return;
    this.line = line; this.root.querySelector('.piano-line').textContent = line?.text || '';
  }

  /** Da la nota que hay que cantar. Mientras suena no se escucha, que no se oiga a sí misma. */
  giveNote() {
    const { step } = this.judge || {}; if (!step) return;
    learnSound.note(step.notes[0].midi, { length: .7, velocity: 80 });
    if (!this.isQuiet) return;
    this.ear.isDeaf = true; clearTimeout(this.deaf); this.deaf = setTimeout(() => { if (!this.isExample) this.ear.isDeaf = false; this.heardAt = performance.now(); }, 900);
  }

  /** @param {number|null} voice lo que se oye cantar, en semitonos */
  sang(voice) {
    const now = performance.now(); const seconds = Math.min(.12, (now - (this.heardAt || now)) / 1000); this.heardAt = now; const { judge } = this;
    if (!this.isRunning || !judge?.step) { this.sung = null; return; }
    const answer = judge.sing(voice, this.at - .06 * this.running.speed, seconds); const target = (answer.note || judge.step.notes[0]).midi;
    this.sung = voice === null ? null : target + offKey(voice, target); this.isInTune = answer.by !== undefined && Math.abs(answer.by) < .65;
    if (answer.kind === 'hit') { this.marks.set(answer.note.id, 'hit'); this.idle = 0; this.away = 0; this.say(''); if (judge.waits) { this.keys.flash(answer.note.midi, 'hit'); this.rushTo = Math.max(this.at, answer.note.at); this.aim(); if (judge.step && judge.step.notes[0].midi !== answer.note.midi) this.giveNote(); } return; }
    if (answer.kind === 'silence') return;
    this.idle = Math.min(this.idle, 2); this.away = this.isInTune ? 0 : (this.away || 0) + seconds;
    if (this.away > .5) this.say(answer.by < 0 ? 'Más agudo' : 'Más grave'); else if (this.isInTune && judge.waits) this.say('Ahí: mantenla');
  }

  /** Un golpe dado en la pantalla: vale por el acorde que toca. */
  tapped() {
    if (this.input === 'mic') return; const { judge } = this; const step = judge?.waits ? judge.step : judge?.steps.slice(judge.next, judge.next + 2).sort((a, b) => Math.abs(a.at - this.at) - Math.abs(b.at - this.at))[0];
    const note = step?.notes[0] || [...this.mine][0]; learnSound.strum(this.chordOf(note).pitches, { stroke: note.stroke, instrument: this.guitar });
    if (this.isRunning && step) this.answer(note.midi, this.at, 'touch');
  }

  /** Las notas que tiene sentido que suenen ahora: las del micrófono se buscan entre estas. */
  expected() {
    const { judge } = this; if (!this.isRunning || !judge || judge.isDone) return [];
    if (judge.waits) return [...judge.step.left].map(note => note.midi);
    return judge.steps.filter(step => Math.abs(step.at - this.at) < .32 * this.running.speed).flatMap(step => [...step.left].map(note => note.midi));
  }

  played(midi, from, velocity = 84) {
    if (from === 'touch' && this.input === 'mic') return;
    if (from !== 'mic' && !this.isStrings) { this.releases.get(midi)?.(); this.releases.set(midi, learnSound.note(midi, { velocity })); }
    if (!this.isRunning || !this.judge) return;
    const late = from !== 'mic' ? 0 : this.isStrings ? STRUM_DELAY : DELAY; this.answer(midi, this.at - late * this.running.speed, from);
  }

  answer(midi, heardAt, from) {
    const { judge } = this; const { step } = judge;
    // Antes de la primera nota se puede probar el instrumento sin que cuente.
    if (!judge.waits && heardAt < this.running.from - .3 * this.running.speed) return;
    if (this.isVoice) return;
    const answer = judge.press(midi, heardAt, { anyOctave: from !== 'touch' && !this.isStrings });
    if (answer.kind === 'hit') {
      this.marks.set(answer.note.id, 'hit'); this.keys.flash(answer.note.midi, 'hit'); this.idle = 0; if (judge.waits) this.say('');
      if (judge.waits && answer.stepDone) { this.rushTo = Math.max(this.at, step.at); this.aim(); }
      // De un acorde grande, al micrófono se le puede escapar una nota: con las demás basta.
      else if (from === 'mic' && judge.waits && step.notes.length > 2 && step.left.size === 1) setTimeout(() => { if (this.judge === judge && judge.step === step && step.left.size === 1) this.played([...step.left][0].midi, 'mic'); }, 450);
    } else if (answer.kind === 'wrong') { this.keys.flash(midi, 'wrong'); if (judge.waits) this.idle = Math.max(this.idle, HINT_AFTER - 2); }
  }

  released(midi) { this.releases.get(midi)?.(); this.releases.delete(midi); }

  over() {
    const { judge } = this; const wasExample = this.isExample; this.halt();
    if (wasExample) { if (this.mode === 'coach') this.offer(); else if (this.mode === 'free') this.offerFree(); else this.leave(); return; }
    const result = judge.result(); const before = progressOf(this.piece.id) || {};
    if (this.mode === 'free') {
      const helper = new Coach(this.piece, { names: this.names }); const isGood = passed(result);
      saveProgress(this.piece, this.place, before); this.offerFree({ title: isGood ? 'Bien' : 'Casi', text: helper.explain(result, this.current) || (isGood ? 'Todo en su sitio.' : ''), result, isGood }); return;
    }
    const told = this.coach.finish(result); const saved = this.coach.save(); saveProgress(this.piece, this.place, { ...saved, lessons: (before.lessons || 0) + 1 });
    this.offer({ ...told, text: told.text || (told.passed ? 'Todo en su sitio.' : ''), result, isGood: told.passed });
  }

  leave() { this.close(); this.onClose(); }

  close() {
    if (this.isGone) return; this.isGone = true; this.halt(); this.ear.close(); clearTimeout(this.deaf); if (this.input === 'midi') midiController.destroy();
    this.unsubs.forEach(unsub => unsub()); this.keys.destroy(); this.roll.destroy(); document.removeEventListener('visibilitychange', this.onHidden);
    this.silenced.forEach(node => { node.inert = false; }); this.releaseFocus(true); this.root.remove();
  }
}
