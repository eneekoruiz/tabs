/**
 * @file ChordProParser.js
 * @description Parser y formateador de letras con acordes interactivos (ChordPro).
 * Soporta transposición cromática, cejillas (capo) y notación anglo/latina (Do, Re, Mi).
 */

import { escapeHTML } from '../../utils/sanitize.js';
import { chordDegree } from '../../tools/chord/ChordDegrees.js';
import { readStanzaLine } from '../../tools/chord/StanzaLine.js';
import { spellChord } from '../../tools/chord/ChordSpelling.js';

const CHORD_PATTERN = '[A-G][#b]?(?:(?:maj|min|dim|aug|sus|add|m|M|[#b]?\\d|\\+|\\(|\\)|°)*)(?:/[A-G][#b]?)?';
const SINGLE_CHORD = new RegExp(`^${CHORD_PATTERN}$`);
/** Acorde, espacio o trozo de palabra. Un corchete que no abre un acorde es texto. */
const TOKENS = new RegExp(`\\[(${CHORD_PATTERN})\\]|(\\s+)|([^\\s\\[]+|\\[)`, 'g');
const ANY_CHORD = new RegExp(`\\[(${CHORD_PATTERN})\\]`, 'g');
/** Una línea solo de acordes que se toca varias veces: «[Am] [F] [C] [G] x2». */
const LOOP = new RegExp(`^((?:\\[${CHORD_PATTERN}\\]\\s*)+)[x×]\\s?(\\d+)$`);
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
  /** `auto`: como toca en el tono de cada canción. */
  static getAccidentalPreference() {
    try {
      const stored = globalThis.localStorage?.getItem('app_accidental_preference');
      return stored === 'flats' || stored === 'sharps' ? stored : 'auto';
    } catch {
      return 'auto';
    }
  }

  static spellAccidentals(chord, preference = this.getAccidentalPreference()) {
    if (!chord) return '';
    if (preference === 'auto') return String(chord);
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
   * @param {{tonic:number, mode:string}|null} [key] el tono de la hoja: con él se escribe cada nota como toca
   * @returns {string}
   */
  static transposeChord(chordName, semitones, capoFret = 0, key = null) {
    const totalSemitones = Math.round(Number(semitones) - Number(capoFret));
    if (!Number.isFinite(totalSemitones) || !chordName) return chordName;
    if (key) return spellChord(chordName, key, totalSemitones);
    if (totalSemitones === 0) return chordName;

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
   * @param {object|null} [key] el tono de la hoja
   * @returns {string[]}
   */
  static extractUniqueChords(rawText, semitones = 0, capoFret = 0, mapChord = chord => chord, key = null) {
    if (typeof rawText === 'object' && rawText !== null) {
      rawText = rawText.chordpro || rawText.lyrics || rawText.text || '';
    }
    if (!rawText || typeof rawText !== 'string') return [];
    const chords = new Set();
    const regex = new RegExp(`\\[(${CHORD_PATTERN})\\]`, 'g');
    let match;
    while ((match = regex.exec(rawText)) !== null) {
      if (match[1]) {
        chords.add(mapChord(this.transposeChord(match[1], semitones, capoFret, key)));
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
   * @param {Object} options `key`: el tono de la hoja
   * @returns {string}
   */
  static parseToHtml(rawText, { semitones = 0, capoFret = 0, notation = 'anglo', hideChords = false, key = null, mapChord = chord => chord } = {}) {
    const shapes = key && { ...key, tonic: (((key.tonic + semitones - capoFret) % 12) + 12) % 12 };
    // Grados (I, IV, V…): encima de la letra va la función; el nombre real queda en
    // la etiqueta accesible y en el diagrama al pulsarla.
    const degrees = notation === 'degrees' && shapes;
    const label = chord => (degrees ? chordDegree(chord, shapes) : this.formatChordDisplay(chord, notation));
    const button = chord => {
      const shown = label(chord);
      const spoken = `${this.formatChordDisplay(chord, notation === 'latin' ? 'latin' : 'anglo')}${degrees ? ` (${shown})` : ''}`;
      return `<button type="button" class="chord-badge" data-chord="${chord}" data-original-chord="${chord}" aria-label="Ver acorde ${spoken}">${shown}</button>`;
    };
    if (typeof rawText === 'object' && rawText !== null) {
      rawText = rawText.chordpro || rawText.lyrics || rawText.text || '';
    }
    if (!rawText || typeof rawText !== 'string') return '<div class="lyrics-empty-state" role="status"><strong>Esta canción no tiene letra ni acordes</strong></div>';

    const options = { button, hideChords, sound: name => mapChord(this.transposeChord(name, semitones, capoFret, key)) };
    const stanzas = [];
    let stanza = null;
    const add = html => { if (!stanza) stanzas.push(stanza = []); stanza.push(html); };
    for (const rawLine of rawText.split('\n')) {
      const line = rawLine.trim();
      // Una línea en blanco separa estrofas, salvo justo debajo del título de la sección.
      if (!line) { if (!(stanza?.length === 1 && stanza[0].startsWith('<h2'))) stanza = null; continue; }
      const comment = line.match(/^\{\s*(?:c|comment)\s*:\s*(.+?)\s*\}$/i)?.[1];
      if (comment) { add(`<p class="lyrics-comment">${escapeHTML(comment)}</p>`); continue; }
      const title = line.match(/^\[([^\[\]]+)\]$/)?.[1].trim();
      if (title && !SINGLE_CHORD.test(title)) { stanza = null; add(`<h2 class="lyrics-section-header">${escapeHTML(title)}</h2>`); continue; }
      const groups = readStanzaLine(line);
      const loop = !groups && line.match(LOOP);
      const html = groups ? this.stanzaChordsToHtml(groups, options)
        : loop ? this.stanzaChordsToHtml([{ chords: [...loop[1].matchAll(ANY_CHORD)].map(([, name]) => name), times: Number(loop[2]) }], options, 'Acordes sin letra') : this.lineToHtml(line, options);
      if (html) add(html);
    }
    // Sin acordes, una introducción o un solo se quedan en el título: que se sepa que ahí no se canta.
    if (hideChords) for (const lines of stanzas) if (lines.length === 1 && lines[0].startsWith('<h2')) lines[0] = lines[0].replace('</h2>', ' · instrumental</h2>');
    return `<div class="lyrics-content-body">${stanzas.map(lines => `<div class="lyrics-stanza">${lines.join('')}</div>`).join('')}</div>`;
  }

  /** Los acordes que lleva la estrofa que viene debajo, en orden. */
  static stanzaChordsToHtml(groups, { button, hideChords, sound }, label = 'Acordes de la estrofa') {
    if (hideChords || !groups.length) return '';
    const parts = groups.map(({ chords, times }) => `<span class="stanza-loop">${chords.map(name => button(sound(name))).join('')}${times > 1 ? `<i aria-label="${times} veces">×${times}</i>` : ''}</span>`);
    return `<div class="stanza-chords" role="group" aria-label="${label}">${parts.join('')}</div>`;
  }

  /**
   * Un verso: texto corrido, y cada sílaba con acorde en una caja con el acorde encima.
   * Las sílabas de una misma palabra van juntas, así que «Black[G]bird» ni se separa ni
   * se parte al final del renglón.
   */
  static lineToHtml(line, { button, hideChords, sound }) {
    const parts = []; // trozos de verso: { plain, html }
    let word = []; let chord = null; let hasText = false; let hasChord = false;
    const push = (html, plain) => { const last = parts.at(-1); if (plain && last?.plain) last.html += html; else parts.push({ plain, html }); };
    const endWord = () => {
      if (!word.length) return;
      if (word.every(piece => piece.plain)) push(word.map(piece => piece.html).join(''), true);
      else {
        const html = word.map(piece => (piece.plain ? `<span class="lyrics-word">${piece.html}</span>` : piece.html)).join('');
        push(word.length > 1 ? `<span class="lyrics-joined">${html}</span>` : html, false);
      }
      word = [];
    };
    const syllable = text => {
      word.push(chord ? { html: `<span class="lyrics-chord-word-pair">${button(chord)}<span class="lyrics-word">${text}</span></span>` } : { plain: true, html: text });
      chord = null;
    };
    // Un acorde que no tiene letra debajo: compases instrumentales y finales de verso.
    const alone = () => {
      if (!chord) return;
      endWord();
      push(`<span class="lyrics-chord-word-pair is-alone">${button(chord)}<span class="lyrics-word">&nbsp;</span></span>`, false);
      chord = null;
    };
    for (const [, name, space, text] of line.matchAll(TOKENS)) {
      if (name) { hasChord = true; alone(); if (!hideChords) chord = sound(name); }
      else if (space || /^\.+$/.test(text)) { endWord(); push(' ', true); }
      else { hasText = true; syllable(escapeHTML(text)); }
    }
    endWord();
    alone();
    if (!hasText && (hideChords || !hasChord)) return '';
    const html = parts.map(part => (part.plain && part.html.trim() ? `<span class="lyrics-word">${part.html}</span>` : part.html)).join('');
    return `<div class="lyrics-line${hasText ? '' : ' is-chords'}">${html}</div>`;
  }
}

export default ChordProParser;
