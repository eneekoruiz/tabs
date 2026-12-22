/**
 * @file ChordProParser.js
 * @description Parser y formateador de letras con acordes interactivos (ChordPro).
 * Soporta transposición cromática, cejillas (capo) y notación anglo/latina (Do, Re, Mi).
 */

import { escapeHTML } from '../../utils/sanitize.js';
import { chordDegree } from '../../tools/chord/ChordDegrees.js';

const CHORD_PATTERN = '[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|m|M|[#b]?\\d|\\+|\\(|\\)|°)*)(?:/[A-G][#b]?)?';
const NOTES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const LATIN_MAP = {
  'C': 'Do', 'C#': 'Do#', 'Db': 'Reb',
  'D': 'Re', 'D#': 'Re#', 'Eb': 'Mib',
  'E': 'Mi',
  'F': 'Fa', 'F#': 'Fa#', 'Gb': 'Solb',
  'G': 'Sol', 'G#': 'Sol#', 'Ab': 'Lab',
  'A': 'La', 'A#': 'La#', 'Bb': 'Sib',
  'B': 'Si'
};

export class ChordProParser {
  static getAccidentalPreference() {
    try {
      return globalThis.localStorage?.getItem('app_accidental_preference') === 'flats' ? 'flats' : 'sharps';
    } catch {
      return 'sharps';
    }
  }

  static spellAccidentals(chord, preference = this.getAccidentalPreference()) {
    if (!chord) return '';
    const notes = preference === 'flats' ? NOTES_FLAT : NOTES_SHARP;
    return String(chord).split('/').map((part) => part.replace(/^([A-G][#b]?)/, (match, note) => {
      let index = NOTES_SHARP.indexOf(note);
      if (index < 0) index = NOTES_FLAT.indexOf(note);
      return index < 0 ? match : notes[index];
    })).join('/');
  }

  /**
   * Transpone un acorde un número de semitonos teniendo en cuenta la cejilla.
   * @param {string} chordName 
   * @param {number} semitones 
   * @param {number} [capoFret=0] 
   * @returns {string}
   */
  static transposeChord(chordName, semitones, capoFret = 0) {
    const totalSemitones = Math.round(Number(semitones) - Number(capoFret));
    if (!Number.isFinite(totalSemitones)) return chordName;
    if (totalSemitones === 0 || !chordName) return chordName;

    // Transpose both the root and an explicitly notated bass, preserving extensions.
    return String(chordName).split('/').map(part => part.replace(/^([A-G][#b]?)/, (root) => {
      let idx = NOTES_SHARP.indexOf(root);
      const notes = idx < 0 ? NOTES_FLAT : NOTES_SHARP;
      if (idx < 0) idx = NOTES_FLAT.indexOf(root);
      if (idx < 0) return root;
      return notes[((idx + totalSemitones) % 12 + 12) % 12];
    })).join('/');
  }

  /**
   * Extrae la lista única de acordes de un texto ChordPro.
   * @param {string} rawText 
   * @param {number} semitones 
   * @param {number} capoFret 
   * @param {(chord:string)=>string} [mapChord] p. ej. para simplificar cada acorde
   * @returns {string[]}
   */
  static extractUniqueChords(rawText, semitones = 0, capoFret = 0, mapChord = chord => chord) {
    if (typeof rawText === 'object' && rawText !== null) {
      rawText = rawText.chordpro || rawText.lyrics || rawText.text || '';
    }
    if (!rawText || typeof rawText !== 'string') return [];
    const chords = new Set();
    const regex = new RegExp(`\\[(${CHORD_PATTERN})\\]`, 'g');
    let match;
    while ((match = regex.exec(rawText)) !== null) {
      if (match[1]) {
        chords.add(mapChord(this.transposeChord(match[1], semitones, capoFret)));
      }
    }
    return Array.from(chords);
  }

  /**
   * Formatea un acorde según el sistema de notación (anglo o latino).
   * @param {string} chord 
   * @param {'anglo'|'latin'|'degrees'} notation 
   * @returns {string}
   */
  static formatChordDisplay(chord, notation = 'anglo', accidentalPreference = this.getAccidentalPreference()) {
    if (!chord) return '';
    const spelledChord = this.spellAccidentals(chord, accidentalPreference);
    if (notation !== 'latin') return spelledChord;

    return spelledChord.split('/').map(part => part.replace(/^([A-G][#b]?)/,
      root => LATIN_MAP[root] || root)).join('/');
  }

  /**
   * Parsea un texto ChordPro y genera el HTML interactivo con botones de acordes.
   * @param {string} rawText 
   * @param {Object} options 
   * @returns {string}
   */
  static parseToHtml(rawText, { semitones = 0, capoFret = 0, notation = 'anglo', hideChords = false, key = null, mapChord = chord => chord } = {}) {
    // Grados (I, IV, V…): la caja muestra la función; el nombre real queda en
    // la etiqueta accesible y en el diagrama al pulsarla.
    const label = chord => (notation === 'degrees' && key ? chordDegree(chord, key) : this.formatChordDisplay(chord, notation));
    const spoken = (chord, shown) => `${this.formatChordDisplay(chord, notation === 'latin' ? 'latin' : 'anglo')}${notation === 'degrees' && key ? ` (${shown})` : ''}`;
    if (typeof rawText === 'object' && rawText !== null) {
      rawText = rawText.chordpro || rawText.lyrics || rawText.text || '';
    }
    if (!rawText || typeof rawText !== 'string') return '<div class="lyrics-empty-state" role="status"><strong>Letra no disponible todavía</strong><span>Prueba otra versión o importa tu propia tablatura.</span></div>';

    const lines = rawText.split('\n');
    let html = '<div class="lyrics-content-body" id="lyricsContentBodyInner">';

    for (const rawLine of lines) {
      const line = rawLine.trim();

      if (/^\[[^\[\]]+\]$/.test(line)) {
        const inner = line.slice(1, -1).trim();
        const isSingleChord = new RegExp(`^${CHORD_PATTERN}$`).test(inner);
        if (!isSingleChord) {
          html += `<div class="lyrics-section-header">${escapeHTML(inner)}</div>`;
          continue;
        }
      }

      if (line === '') {
        html += '<div class="lyrics-spacer" style="height: 14px;"></div>';
        continue;
      }

      html += '<div class="lyrics-line">';

      const regex = new RegExp(`\\[(${CHORD_PATTERN})\\]|([^\\[]+)`, 'g');
      let match;
      let currentChord = null;

      while ((match = regex.exec(rawLine)) !== null) {
        if (match[1]) {
          const transposed = mapChord(this.transposeChord(match[1], semitones, capoFret));
          if (currentChord) {
            const displayChord = label(currentChord);
            html += `
              <div class="lyrics-chord-word-pair">
                ${!hideChords ? `<button class="chord-badge btn-chord-popover" data-chord="${currentChord}" data-original-chord="${currentChord}" aria-label="Ver acorde ${spoken(currentChord, displayChord)}">${displayChord}</button>` : ''}
                <span class="lyrics-word">&nbsp;&nbsp;&nbsp;&nbsp;</span>
              </div>
            `;
          }
          currentChord = transposed;
        } else if (match[2]) {
          const textPart = match[2];
          const words = textPart.split(/(\s+)/);
          for (const w of words) {
            const trimmedWord = w.trim();
            if (trimmedWord === '') {
              // Mantener un espacio real en el texto accesible y en copiado,
              // aunque visualmente el espaciador se controle con CSS.
              html += `<span class="lyrics-space" aria-hidden="true" style="display: inline-block; width: 6px;"> </span>`;
            } else if (/^\.+$/.test(trimmedWord)) {
              // Filtrar puntos de ritmo o compás para que no se muestren como letras sueltas
              html += `<span class="lyrics-space" style="display: inline-block; width: 8px;"></span>`;
            } else {
              const displayChord = currentChord ? label(currentChord) : '';
              html += `
                <div class="lyrics-chord-word-pair">
                  ${!hideChords && currentChord ? `<button class="chord-badge btn-chord-popover" data-chord="${currentChord}" data-original-chord="${currentChord}" aria-label="Ver acorde ${spoken(currentChord, displayChord)}">${displayChord}</button>` : (!hideChords ? '<span class="chord-placeholder" style="height: 20px; display: block;"></span>' : '')}
                  <span class="lyrics-word">${escapeHTML(w)}</span>
                </div>
              `;
              currentChord = null;
            }
          }
        }
      }

      if (currentChord) {
        const displayChord = label(currentChord);
        html += `
          <div class="lyrics-chord-word-pair">
            ${!hideChords ? `<button class="chord-badge btn-chord-popover" data-chord="${currentChord}" data-original-chord="${currentChord}" aria-label="Ver acorde ${spoken(currentChord, displayChord)}">${displayChord}</button>` : ''}
            <span class="lyrics-word">&nbsp;</span>
          </div>
        `;
      }

      html += '</div>';
    }

    html += '</div>';
    return html;
  }
}

export default ChordProParser;
