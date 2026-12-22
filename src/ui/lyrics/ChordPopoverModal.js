/**
 * Ficha de un acorde: cómo se pone en cada instrumento y a qué suena.
 * No bloquea la canción: se cierra al tocar fuera o seguir leyendo, y tocar otro acorde
 * la cambia sin cerrarla.
 */
import { chordEngine } from '../../tools/ChordEngine.js';
import { chordNoteNames, notePitchClass, parseChord } from '../../tools/chord/ChordTheory.js';
import { ChordProParser } from './ChordProParser.js';
import { events } from '../../core/EventBus.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { glyph } from '../Glyphs.js';

const INSTRUMENTS = [['guitar', 'Guitarra'], ['ukulele', 'Ukelele'], ['piano', 'Piano']];
const INVERSIONS = ['Fundamental', '1.ª inversión', '2.ª inversión'];
const RING_MS = 320;

export class ChordPopoverModal {
  constructor({ instrument = 'guitar', notation = 'anglo', onOpen = () => {}, onClose = () => {} } = {}) {
    this.instrument = instrument;
    this.notation = notation;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.root = null;
    this.onKey = event => this.handleKey(event);
    this.onOutside = event => {
      if (this.root?.contains(event.target)) return;
      // Otro acorde cambia la ficha en su propio clic; aquí no hay que cerrarla antes.
      if (event.type === 'pointerdown' && event.target.closest?.('.chord-badge')) return;
      this.close({ restoreFocus: false });
    };
    events.on('ui:closeAllOverlays', () => this.close());
  }

  /** @param {string} chord @param {HTMLElement} trigger */
  show(chord, trigger, instrument = this.instrument, notation = this.notation) {
    if (this.root && this.trigger === trigger) { this.close(); return; }
    this.chord = chord;
    this.trigger = trigger;
    this.instrument = instrument;
    this.notation = notation === 'latin' ? 'latin' : 'anglo';
    this.position = 0;
    const isNew = !this.root;
    if (isNew) this.mount();
    // En el móvil sale por el lado contrario al acorde, para no taparlo.
    const { top, bottom } = trigger.getBoundingClientRect();
    this.root.dataset.side = (top + bottom) / 2 > innerHeight / 2 ? 'top' : 'bottom';
    this.draw();
    if (isNew) { void this.root.offsetHeight; this.root.classList.add('is-open'); this.onOpen(); }
    this.root.focus({ preventScroll: true });
    this.strum();
  }

  mount() {
    this.root = document.createElement('section');
    this.root.id = 'chordPopoverCard';
    this.root.className = 'chord-card';
    this.root.tabIndex = -1;
    this.root.setAttribute('role', 'dialog');
    this.root.addEventListener('click', event => this.handleClick(event));
    document.body.append(this.root);
    window.addEventListener('keydown', this.onKey, true);
    document.addEventListener('pointerdown', this.onOutside, true);
    document.addEventListener('wheel', this.onOutside, { capture: true, passive: true });
  }

  note(name) { return ChordProParser.formatChordDisplay(name, this.notation).replace('#', '♯').replace(/^([A-Z][a-z]*)b$/, '$1♭'); }

  get voicings() { return chordEngine.getVoicings(this.chord, this.instrument); }

  positionNames() {
    if (this.instrument === 'piano') return this.voicings.map((_, i) => (parseChord(this.chord)?.bass ? 'Bajo indicado' : INVERSIONS[i]));
    const names = this.voicings.map(({ frets }) => (frets.includes(0) ? 'Al aire' : `Traste ${Math.min(...frets.filter(fret => fret > 0))}`));
    // Dos posiciones en el mismo traste se distinguen por hasta dónde llega la mano.
    return names.map((name, i) => (names.filter(other => other === name).length > 1 ? `${name} al ${Math.max(...this.voicings[i].frets)}` : name));
  }

  draw() {
    const name = ChordProParser.formatChordDisplay(this.chord, this.notation);
    const notes = chordNoteNames(this.chord).map(note => this.note(note));
    this.root.setAttribute('aria-label', `Acorde ${name}`);
    this.root.innerHTML = `
      <header class="chord-card-head">
        <h2 class="chord-card-name">${escapeHTML(name)}</h2>
        <p class="chord-card-notes">${escapeHTML(notes.join(' · '))}</p>
        <button type="button" class="tc-sheet-close" id="btnPopoverXClose" aria-label="Cerrar la ficha del acorde">${glyph('close', 20)}</button>
      </header>
      <div class="tc-segmented" role="group" aria-label="Instrumento"><div class="tc-segmented-track">
        ${INSTRUMENTS.map(([id, label]) => `<button type="button" data-popinst="${id}" aria-pressed="${id === this.instrument}">${label}</button>`).join('')}
      </div></div>
      <div class="chord-card-diagram" id="popoverDiagramBox"></div>
      <p class="chord-card-hint" role="status"></p>
      <div class="tc-segmented chord-card-positions" role="group" aria-label="Posiciones"></div>
      <footer class="chord-card-actions">
        <button type="button" class="tc-button" id="btnAuditionPopoverChord">${glyph('strum', 20)}Rasguear</button>
        <button type="button" class="tc-button" id="btnArpeggiatePopoverChord">${glyph('arpeggio', 20)}Nota a nota</button>
      </footer>`;
    this.drawPositions();
    this.drawDiagram();
  }

  drawPositions() {
    const host = this.root.querySelector('.chord-card-positions');
    const names = this.positionNames();
    host.hidden = names.length < 2;
    host.innerHTML = `<div class="tc-segmented-track">${names.map((name, i) => `<button type="button" data-voicing="${i}" aria-pressed="${i === this.position}">${name}</button>`).join('')}</div>`;
    this.root.querySelectorAll('[data-popinst]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.popinst === this.instrument)));
  }

  drawDiagram() {
    const box = this.root.querySelector('#popoverDiagramBox');
    const spelled = new Map(chordNoteNames(this.chord).map(note => [notePitchClass(note), this.note(note)]));
    box.innerHTML = chordEngine.renderChordSVG(this.chord, {
      instrument: this.instrument, voicingIndex: this.position, bare: true,
      displayName: ChordProParser.formatChordDisplay(this.chord, this.notation),
      noteName: key => spelled.get(notePitchClass(key)) || this.note(key),
    });
    this.root.querySelectorAll('[data-voicing]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.voicing) === this.position)));
    this.tell(this.instrument === 'piano' ? 'Toca una tecla para oírla' : 'Toca una cuerda para oírla');
  }

  handleClick(event) {
    const target = event.target;
    const instrument = target.closest('[data-popinst]')?.dataset.popinst;
    const voicing = target.closest('[data-voicing]')?.dataset.voicing;
    if (target.closest('#btnPopoverXClose')) this.close();
    else if (instrument) this.setInstrument(instrument);
    else if (voicing) this.setPosition(Number(voicing));
    else if (target.closest('#btnAuditionPopoverChord')) this.strum();
    else if (target.closest('#btnArpeggiatePopoverChord')) this.arpeggiate();
    else if (target.closest('.chord-interactive-string')) this.pluck(target.closest('.chord-interactive-string'));
    else if (target.closest('.chord-interactive-key')) this.press(target.closest('.chord-interactive-key'));
  }

  handleKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.('input, textarea, select, .tc-sheet')) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const instrument = { g: 'guitar', p: 'piano', u: 'ukulele' }[event.key.toLowerCase()];
    if (event.key === 'Escape') this.close();
    else if (step) this.setPosition((this.position + step + this.voicings.length) % this.voicings.length);
    else if (event.key === ' ' && !event.target.closest?.('button')) this.strum();
    else if (event.key.toLowerCase() === 'a') this.arpeggiate();
    else if (instrument) this.setInstrument(instrument);
    else return;
    event.preventDefault();
    // Con la ficha abierta estas teclas son suyas: que no muevan también la canción.
    event.stopPropagation();
  }

  setInstrument(instrument) {
    if (instrument === this.instrument) return;
    this.instrument = instrument;
    this.position = 0;
    this.drawPositions();
    this.drawDiagram();
    this.strum();
  }

  setPosition(index) {
    if (index === this.position || !this.voicings[index]) return;
    this.position = index;
    this.drawDiagram();
    this.strum();
  }

  strum() { chordEngine.auditionChord(this.chord, this.instrument, this.position); }

  arpeggiate() {
    const box = this.root.querySelector('#popoverDiagramBox');
    chordEngine.arpeggiateChord(this.chord, this.instrument, this.position, note => {
      if (!box.isConnected) return;
      const target = this.instrument === 'piano'
        ? [...box.querySelectorAll('.chord-interactive-key')].find(key => Number(key.dataset.oct) === note.oct && notePitchClass(key.dataset.note) === notePitchClass(note.key))
        : box.querySelector(`.chord-interactive-string[data-string-idx="${note.stringIndex}"]`);
      this.ring(target);
    });
  }

  ring(target) {
    if (!target) return;
    target.classList.add('is-ringing');
    setTimeout(() => target.classList.remove('is-ringing'), RING_MS);
  }

  pluck(string) {
    const index = Number(string.dataset.stringIdx);
    const sound = chordEngine.pluckString(index, this.chord, this.instrument, this.position);
    // Las cuerdas se cuentan desde la más aguda, al revés de como se guardan.
    const label = `Cuerda ${(this.instrument === 'ukulele' ? 4 : 6) - index}`;
    if (sound?.muted) { this.tell(`${label}: no se toca`); return; }
    this.ring(string);
    if (!sound?.freq) return;
    const midi = Math.round(69 + 12 * Math.log2(sound.freq / 440));
    const spelled = chordNoteNames(this.chord).find(note => notePitchClass(note) === ((midi % 12) + 12) % 12);
    this.tell(`${label}, ${sound.fret === 0 ? 'al aire' : `traste ${sound.fret}`}${spelled ? `: ${this.note(spelled)}` : ''}`);
  }

  press(key) {
    const sound = chordEngine.playPianoKey(key.dataset.note, Number(key.dataset.oct) || 4);
    this.ring(key);
    if (sound?.freq) this.tell(`${this.note(sound.note)}${sound.octave}`);
  }

  tell(text) {
    const line = this.root?.querySelector('.chord-card-hint');
    if (line) line.textContent = text;
  }

  close({ restoreFocus = true } = {}) {
    if (!this.root) return;
    const { root, trigger } = this;
    const hadFocus = root.contains(document.activeElement);
    this.root = this.trigger = null;
    window.removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('pointerdown', this.onOutside, true);
    document.removeEventListener('wheel', this.onOutside, true);
    root.remove();
    if (restoreFocus && hadFocus) trigger?.isConnected && trigger.focus({ preventScroll: true });
    this.onClose();
  }
}

export default ChordPopoverModal;
