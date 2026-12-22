/**
 * Práctica de la mano derecha con los patrones de Play Along: los que encajan con el
 * compás de la canción, a su tempo y con sus acordes, sin abrir nada más.
 */
import { chordEngine } from '../../tools/ChordEngine.js';
import { resumeAudio } from '../../audio/AudioSession.js';
import { parseMeter, patternsForMeter, suggestPattern } from '../../playalong/PlayAlongModel.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { glyph } from '../Glyphs.js';

const STROKES = { D: ['↓', 'abajo'], U: ['↑', 'arriba'], B: ['●', 'bajo'], T: ['●', 'bajo'], P: ['○', 'agudas'], '.': ['', 'suena'] };

export class StrumPractice {
  constructor() {
    this.host = null;
    this.playing = false;
    this.timer = 0;
  }

  /** @param {{tempo?:number,timeSignature?:string,title?:string}} song @param {string[]} chords */
  render(song, chords) {
    this.song = song || {};
    this.chords = chords.slice(0, 4);
    this.tempo = Math.max(40, Math.min(240, Number(this.song.tempo) || 100));
    this.meter = parseMeter(this.song.timeSignature);
    this.patterns = patternsForMeter(this.meter);
    if (!this.patterns.some(p => p.id === this.patternId) || this.patternSong !== this.song.title) {
      this.patternId = suggestPattern(this.meter, this.tempo, this.song).id;
      this.patternSong = this.song.title;
    }
    if (!this.chords.length) return '';
    return `
      <details class="practice-strumming" ${this.open ? 'open' : ''}>
        <summary>Practicar el rasgueo</summary>
        <div class="strumming-pattern-card">
          <fieldset class="tc-segmented strum-patterns"><legend>Patrón</legend>
            <div class="tc-segmented-track">${this.patterns.map(p => `<label><input type="radio" name="strumPattern" value="${p.id}" ${p.id === this.patternId ? 'checked' : ''}><span>${escapeHTML(p.label)}</span></label>`).join('')}</div>
          </fieldset>
          <div class="strum-cells" role="img"></div>
          <p class="strum-hint"></p>
          <button type="button" class="btn-secondary" id="btnPreviewStrumming"></button>
        </div>
      </details>`;
  }

  mount(container) {
    this.host = container.querySelector('.practice-strumming');
    if (!this.host) { this.stop(); return; }
    this.host.addEventListener('toggle', () => { this.open = this.host.open; if (!this.open) this.stop(); });
    this.host.querySelector('.strum-patterns').addEventListener('change', event => { this.patternId = event.target.value; this.paint(); });
    this.host.querySelector('#btnPreviewStrumming').addEventListener('click', () => (this.playing ? this.stop() : this.play()));
    this.paint();
  }

  get pattern() { return this.patterns.find(p => p.id === this.patternId) || this.patterns[0]; }

  paint() {
    if (!this.host) return;
    const { pattern, meter } = this;
    const cells = this.host.querySelector('.strum-cells');
    cells.innerHTML = [...pattern.cells].map((stroke, i) => `<i class="${i % meter.cellsPerBeat ? '' : 'on-beat'} ${stroke === '.' ? 'is-rest' : ''}">${STROKES[stroke]?.[0] ?? ''}</i>`).join('');
    cells.setAttribute('aria-label', [...pattern.cells].filter(c => c !== '.').map(c => STROKES[c]?.[1]).join(', '));
    this.host.querySelector('.strum-hint').textContent = pattern.hint;
    const button = this.host.querySelector('#btnPreviewStrumming');
    button.classList.toggle('playing', this.playing);
    button.innerHTML = `${glyph(this.playing ? 'pause' : 'play', 20)}<span>${this.playing ? 'Parar' : `Escuchar a ${this.tempo} BPM`}</span>`;
  }

  async play() {
    this.playing = true;
    this.paint();
    const ctx = chordEngine.getAudioContext();
    if (ctx && ctx.state !== 'running') await resumeAudio(ctx);
    if (!this.playing) return;
    const cellMs = 60000 / this.tempo / this.meter.cellsPerBeat;
    const start = performance.now() + 40;
    let step = 0;
    const tick = () => {
      if (!this.playing) return;
      if (!this.host?.isConnected) { this.stop(); return; }
      const { cells } = this.pattern;
      const at = step % cells.length;
      const chord = this.chords[Math.floor(step / cells.length) % this.chords.length];
      this.host.querySelectorAll('.strum-cells i').forEach((cell, i) => cell.classList.toggle('is-now', i === at));
      const stroke = cells[at];
      if (stroke !== '.') chordEngine.strumGuitar(chord, stroke === 'U' || stroke === 'P' ? 'up' : 'down', this.tempo);
      step += 1;
      // La hora de cada celda sale del principio, no de la anterior: así no se acumula retraso.
      this.timer = setTimeout(tick, Math.max(0, start + step * cellMs - performance.now()));
    };
    this.timer = setTimeout(tick, 40);
  }

  stop() {
    clearTimeout(this.timer);
    if (!this.playing) return;
    this.playing = false;
    this.host?.querySelectorAll('.is-now').forEach(cell => cell.classList.remove('is-now'));
    this.paint();
  }
}

export default StrumPractice;
