/**
 * Tira de acordes de la canción: los nombres en una fila o, si se prefiere, los
 * diagramas ya dibujados. La elección se recuerda entre canciones.
 */
import { chordEngine } from '../../tools/ChordEngine.js';
import { ChordProParser } from './ChordProParser.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { glyph } from '../Glyphs.js';

const STORAGE_KEY = 'tc_chord_strip';

export class ChordDiagramRenderer {
  static getInstrumentDisplayName(inst) {
    return { piano: 'Piano', ukulele: 'Ukelele' }[inst] || 'Guitarra';
  }

  static get showsDiagrams() {
    try { return localStorage.getItem(STORAGE_KEY) === 'diagrams'; } catch { return false; }
  }

  static set showsDiagrams(on) {
    try { localStorage.setItem(STORAGE_KEY, on ? 'diagrams' : 'names'); } catch { /* solo se pierde la preferencia */ }
  }

  static renderChords(uniqueChords, { instrument = 'guitar', notation = 'anglo' } = {}) {
    return uniqueChords.map(chord => {
      const name = escapeHTML(ChordProParser.formatChordDisplay(chord, notation));
      const safe = escapeHTML(chord);
      if (!this.showsDiagrams) return `<button type="button" class="used-chord-pill chord-badge" data-chord="${safe}" data-original-chord="${safe}" aria-label="${name}: ver cómo se toca y escucharlo">${name}</button>`;
      return `<button type="button" class="song-chord-visual-card" data-chord="${safe}" data-original-chord="${safe}" aria-label="Escuchar ${name}">${chordEngine.renderChordSVG(chord, { instrument, bare: true, displayName: ChordProParser.formatChordDisplay(chord, notation) })}<b>${name}</b></button>`;
    }).join('');
  }

  /** @param {string[]} uniqueChords acordes ya transpuestos y con la cejilla descontada */
  static renderGallery(uniqueChords, options = {}) {
    if (!uniqueChords?.length) return '';
    const on = this.showsDiagrams;
    return `
      <section class="song-chords ${on ? 'is-diagrams' : ''}" aria-label="Acordes para ${this.getInstrumentDisplayName(options.instrument).toLowerCase()}">
        <div class="song-chords-row" tabindex="0" role="group" aria-label="Acordes de la canción">${this.renderChords(uniqueChords, options)}</div>
        <button type="button" class="song-chords-toggle" id="btnToggleDiagrams" aria-pressed="${on}" aria-label="Ver los diagramas">${glyph('chord', 20)}<span>Diagramas</span></button>
      </section>`;
  }
}

export default ChordDiagramRenderer;
