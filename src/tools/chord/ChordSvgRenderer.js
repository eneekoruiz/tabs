/**
 * @file ChordSvgRenderer.js
 * @description Generador visual SVG para diagramas de Guitarra, Ukelele y Piano.
 * Adaptado a Modo Oscuro / Claro con variables CSS semánticas de alto contraste.
 */

import { 
  GUITAR_CHORDS, 
  UKULELE_CHORDS, 
  PIANO_VOICINGS, 
  ALTERNATE_GUITAR_VOICINGS,
  ALTERNATE_UKULELE_VOICINGS,
  CHROMATIC_SCALE_SHARPS, CHROMATIC_SCALE_FLATS
} from './ChordDefinitions.js';
import { normalizeChordName, parseChord, notePitchClass, mod12, validStringVoicing, STRING_TUNINGS } from './ChordTheory.js';
import { escapeHTML } from '../../utils/sanitize.js';

const voicingCache = new Map();
const BOARDS = {
  guitar: { x: 25, gap: 20, name: 'Guitarra', spoken: 'guitarra' },
  ukulele: { x: 36, gap: 26, name: 'Ukelele', spoken: 'ukelele' },
};

export class ChordSvgRenderer {
  static normalizeChordKey(chordName) { return normalizeChordName(chordName); }

  static simplifyChord(chord) {
    const spec = parseChord(chord);
    return spec ? spec.root + (spec.suffix.startsWith('m') && !spec.suffix.startsWith('maj') ? 'm' : '') : normalizeChordName(chord);
  }

  static getEnharmonic(root) {
    const pc = notePitchClass(root);
    if (pc === null) return null;
    return CHROMATIC_SCALE_SHARPS[pc] === root ? CHROMATIC_SCALE_FLATS[pc] : CHROMATIC_SCALE_SHARPS[pc];
  }

  static _stringVoicings(chordName, instrument) {
    const spec = parseChord(chordName);
    if (!spec || !STRING_TUNINGS[instrument]) return [];
    const cacheKey = instrument + ':' + spec.key;
    if (voicingCache.has(cacheKey)) return voicingCache.get(cacheKey);
    const db = instrument === 'ukulele' ? UKULELE_CHORDS : GUITAR_CHORDS;
    const alternates = instrument === 'ukulele' ? ALTERNATE_UKULELE_VOICINGS : ALTERNATE_GUITAR_VOICINGS;
    const enhKey = this.getEnharmonic(spec.root) + spec.suffix + (spec.bass ? '/' + spec.bass : '');
    const rows = [];
    const lowestFret = frets => Math.min(...frets.filter(fret => fret > 0));
    const add = shape => {
      if (!validStringVoicing(shape, spec, instrument) || rows.some(row => row.frets.join(',') === shape.frets.join(','))) return;
      const positive = shape.frets.filter(fret => fret > 0);
      const baseFret = positive.length && Math.max(...positive) > 5 ? Math.min(...positive) : (shape.baseFret || 1);
      rows.push({ ...shape, baseFret, fingers: shape.fingers?.length ? shape.fingers : this._fingering(shape.frets), index: rows.length });
    };
    for (const shape of alternates[spec.key] || alternates[enhKey] || []) add(shape);
    add(db[spec.key] || db[enhKey]);
    // Lo que falte se busca en el mástil: posiciones que se alcanzan con cuatro dedos y sin quedarse sin trastes.
    if (rows.length < 3) {
      for (const shape of this._searchVoicings(spec, instrument)) {
        if (rows.some(row => Math.abs(lowestFret(row.frets) - lowestFret(shape.frets)) < 2)) continue;
        add(shape);
        if (rows.length >= 3) break;
      }
    }
    if (!rows.length) add(this._findSlashVoicing(spec, instrument));
    // La primera es la que se aprende antes, salvo que quede arriba del todo habiendo otra
    // junto a la cejuela; las demás, subiendo por el mástil.
    const isHigh = rows.length && lowestFret(rows[0].frets) > (instrument === 'ukulele' ? 4 : 5);
    const byFret = (a, b) => lowestFret(a.frets) - lowestFret(b.frets);
    const ordered = (isHigh ? rows.sort(byFret) : [...rows.slice(0, 1), ...rows.slice(1).sort(byFret)]).map((row, index) => ({ ...row, index }));
    voicingCache.set(cacheKey, ordered);
    return ordered;
  }

  /** Dedo de cada cuerda: la cejilla con el 1 y el resto en orden de traste, como se escribe siempre. */
  static _fingering(frets) {
    const fretted = frets.map((fret, string) => ({ fret, string })).filter(item => item.fret > 0);
    if (!fretted.length) return [];
    const lowest = Math.min(...fretted.map(item => item.fret));
    const onLowest = fretted.filter(item => item.fret === lowest);
    const barre = onLowest.length > 1 && fretted.length > 3 && frets.slice(onLowest[0].string, onLowest.at(-1).string + 1).every(fret => fret > 0);
    const rest = barre ? fretted.filter(item => item.fret > lowest) : fretted;
    if (rest.length + (barre ? 1 : 0) > 4) return [];
    const fingers = frets.map(() => 0);
    if (barre) onLowest.forEach(item => { fingers[item.string] = 1; });
    rest.sort((a, b) => a.fret - b.fret || a.string - b.string).forEach((item, i) => { fingers[item.string] = i + (barre ? 2 : 1); });
    return fingers;
  }

  /** Posiciones tocables del acorde, de la más cómoda a la que menos. */
  static _searchVoicings(spec, instrument) {
    const tuning = STRING_TUNINGS[instrument];
    const guitar = instrument === 'guitar';
    const allowed = spec.bassPc === null ? spec.pitches : [...spec.pitches, spec.bassPc];
    const found = new Map();
    for (let base = 1; base <= (guitar ? 12 : 9); base++) {
      const choices = tuning.map(open => [-1, 0, base, base + 1, base + 2, base + 3].filter(fret => fret < 0 || allowed.includes(mod12(open + fret))));
      const visit = frets => {
        if (frets.length < tuning.length) { for (const fret of choices[frets.length]) visit([...frets, fret]); return; }
        const key = frets.join(',');
        if (found.has(key)) return;
        const played = frets.flatMap((fret, string) => (fret >= 0 ? [string] : []));
        const muted = tuning.length - played.length;
        // Solo se dejan sin tocar cuerdas de los extremos: una muda en medio no se puede rasguear.
        if (played.length < 4 || played.at(-1) - played[0] + 1 !== played.length || played.at(-1) < tuning.length - 1) return;
        if (guitar && mod12(tuning[played[0]] + frets[played[0]]) !== (spec.bassPc ?? spec.rootPc)) return;
        const fingers = this._fingering(frets);
        const fretted = frets.filter(fret => fret > 0);
        if (!fingers.length || !validStringVoicing({ frets }, spec, instrument)) return;
        const low = Math.min(...fretted), high = Math.max(...fretted);
        // Cuerdas al aire con la mano a medio mástil: suenan bien a veces, pero no es lo que se busca aquí.
        if (high > 4 && frets.includes(0)) return;
        found.set(key, { frets, fingers, cost: low * 0.5 + (high - low) * 2 + Math.max(...fingers) * 1.5 + muted });
      };
      visit([]);
    }
    return [...found.values()].sort((a, b) => a.cost - b.cost);
  }

  static _findSlashVoicing(spec, instrument) {
    const tuning = STRING_TUNINGS[instrument];
    const allowed = [...spec.pitches, spec.bassPc];
    let best = null;
    let bestCost = Infinity;
    for (let base = 1; base <= 16; base++) {
      const choices = tuning.map(open => [-1, 0, ...Array.from({ length: 5 }, (_, offset) => base + offset)]
        .filter(fret => fret < 0 || allowed.includes(mod12(open + fret))));
      const visit = (frets, index) => {
        if (index < tuning.length) {
          for (const fret of choices[index]) visit([...frets, fret], index + 1);
          return;
        }
        const positive = frets.filter(fret => fret > 0);
        const shape = { frets, fingers: [], baseFret: positive.length ? Math.min(...positive) : 1 };
        if (!validStringVoicing(shape, spec, instrument)) return;
        const cost = frets.filter(fret => fret < 0).length * 20 + Math.max(0, ...frets) + (positive.length ? Math.max(...positive) - Math.min(...positive) : 0);
        if (cost < bestCost) { best = shape; bestCost = cost; }
      };
      visit([], 0);
    }
    return best;
  }

  static getVoicings(chordName, instrument = 'guitar') {
    if (instrument !== 'piano') return this._stringVoicings(chordName, instrument).map(shape => this._copyShape(shape));
    const spec = parseChord(chordName);
    if (!spec) return [];
    if (spec.bass) return [{ index: 0, name: 'Bajo indicado', detail: spec.bass + ' en el bajo' }];
    return Array.from({ length: Math.min(3, spec.intervals.length) }, (_, index) => ({ index,
      name: ['Posición Fundamental', '1ª Inversión', '2ª Inversión'][index], detail: 'Se conservan todas las notas del acorde' }));
  }

  static getGuitarChord(chordName, voicingIndex = 0) {
    return this._copyShape(this._stringVoicings(chordName, 'guitar')[voicingIndex]);
  }

  static getUkuleleChord(chordName, voicingIndex = 0) {
    return this._copyShape(this._stringVoicings(chordName, 'ukulele')[voicingIndex]);
  }

  static _copyShape(shape) {
    return shape ? { ...shape, frets: [...shape.frets], fingers: [...(shape.fingers || [])],
      ...(shape.barres ? { barres: [...shape.barres] } : {}) } : null;
  }

  static getPianoChord(chordName, voicingIndex = 0) {
    const spec = parseChord(chordName);
    if (!spec || !Number.isInteger(voicingIndex) || !this.getVoicings(chordName, 'piano')[voicingIndex]) return null;
    const enhKey = this.getEnharmonic(spec.root) + spec.suffix;
    const stored = PIANO_VOICINGS[spec.key] || (!spec.bass && PIANO_VOICINGS[enhKey]);
    let midi = stored ? stored.map(note => 12 * (note.oct + 1) + notePitchClass(note.key))
      : spec.intervals.map(interval => 60 + spec.rootPc + interval);
    midi.sort((a, b) => a - b);
    if (spec.bass) {
      const bass = 60 + spec.bassPc;
      midi = [bass, ...midi.map(note => { while (note <= bass) note += 12; return note; })].sort((a, b) => a - b);
    } else {
      for (let index = 0; index < voicingIndex; index++) midi.push(midi.shift() + 12);
      midi.sort((a, b) => a - b);
    }
    return midi.map(note => ({ key: CHROMATIC_SCALE_SHARPS[mod12(note)], oct: Math.floor(note / 12) - 1 }));
  }

  /**
   * Diagrama de acorde de mástil: cejuela, trastes, cejilla y dedos.
   * @param {{instrument?: 'guitar'|'ukulele', isLeftHanded?: boolean, voicingIndex?: number, displayName?: string|null, bare?: boolean}} [options]
   *   bare: sin el nombre encima, para cuando ya lo dice quien lo enseña.
   */
  static renderStrings(chordName, { instrument = 'guitar', isLeftHanded = false, voicingIndex = 0, displayName = null, bare = false } = {}) {
    const chord = this._copyShape(this._stringVoicings(chordName, instrument)[voicingIndex]);
    if (!chord) return '<div class="chord-not-found">Acorde no disponible</div>';

    const board = BOARDS[instrument];
    const label = escapeHTML(displayName || chordName);
    const top = 36, fretGap = 24, rows = 5, bottom = top + rows * fretGap;
    const x = column => board.x + column * board.gap;
    const right = x(chord.frets.length - 1);
    const offset = chord.baseFret > 1 ? chord.baseFret - 1 : 0;
    const columns = chord.frets.map((fret, index) => ({ fret, index, finger: chord.fingers?.[index] || '' }));
    if (isLeftHanded) columns.reverse();
    const y = row => top + (row - 0.5) * fretGap;
    const dots = columns.map((item, column) => ({ ...item, column, row: item.fret - offset }))
      .filter(item => item.fret > 0 && item.row >= 1 && item.row <= rows);
    const barre = this._barre(dots, columns);

    return `
      <svg width="150" height="${bare ? 148 : 175}" viewBox="0 ${bare ? 16 : 0} 150 ${bare ? 148 : 175}" class="chord-diagram-svg ${instrument}-svg" role="img" aria-label="Diagrama de ${board.spoken} ${label}">
        ${bare ? '' : `<text x="75" y="20" text-anchor="middle" class="chord-diagram-title">${label} (${board.name})</text>`}
        ${offset ? `<text x="${board.x - 7}" y="${y(1) + 4}" text-anchor="end" class="chord-fret-number">${chord.baseFret}</text>` : `<path class="chord-nut" d="M${board.x} ${top}H${right}"/>`}
        ${Array.from({ length: rows + 1 }, (_, row) => `<path class="chord-fret-line" d="M${board.x} ${top + row * fretGap}H${right}"/>`).join('')}
        ${columns.map((item, column) => `
          <g class="chord-interactive-string" data-string-idx="${item.index}" data-fret="${item.fret}">
            <path class="chord-string-line" d="M${x(column)} ${top}V${bottom}"/>
            <rect class="chord-string-hitarea" x="${x(column) - board.gap / 2}" y="${top - 18}" width="${board.gap}" height="${bottom - top + 22}" fill="transparent" pointer-events="all"/>
          </g>`).join('')}
        ${columns.map(({ fret }, column) => (fret === -1 ? `<path class="chord-mute" d="m${x(column) - 3.5} ${top - 13.5} 7 7m0-7-7 7"/>` : fret === 0 ? `<circle class="chord-open" cx="${x(column)}" cy="${top - 10}" r="3.6"/>` : '')).join('')}
        ${barre ? `<path class="chord-barre" d="M${x(barre.from)} ${y(barre.row)}H${x(barre.to)}"/>` : ''}
        ${dots.map(({ column, row, finger }) => `<circle cx="${x(column)}" cy="${y(row)}" r="7.6" class="chord-finger-dot"/>${finger ? `<text x="${x(column)}" y="${y(row) + 3.6}" text-anchor="middle" class="chord-finger-number">${finger}</text>` : ''}`).join('')}
      </svg>`;
  }

  /** Cejilla: un dedo que pisa varias cuerdas en el mismo traste. Sin digitación, se deduce de la forma. */
  static _barre(dots, columns) {
    const groups = new Map();
    for (const dot of dots) {
      const key = dot.finger ? `${dot.finger}:${dot.row}` : `·:${dot.row}`;
      groups.set(key, [...(groups.get(key) || []), dot]);
    }
    const lowest = Math.min(...dots.map(dot => dot.row));
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const from = group[0].column, to = group.at(-1).column, { row, finger } = group[0];
      // Una cuerda al aire en medio delata que no puede ser el mismo dedo.
      if (columns.slice(from, to + 1).some(item => item.fret <= 0)) continue;
      if (finger || (row === lowest && dots.length > 3)) return { from, to, row };
    }
    return null;
  }

  /**
   * Teclado con las notas del acorde marcadas.
   * @param {{voicingIndex?: number, displayName?: string|null, bare?: boolean, noteName?: (key: string) => string}} [options]
   */
  static renderPiano(chordName, { voicingIndex = 0, displayName = null, bare = false, noteName = key => key } = {}) {
    const voicing = this.getPianoChord(chordName, voicingIndex);
    if (!voicing) return '<div class="chord-not-found">Acorde no disponible</div>';

    const label = escapeHTML(displayName || chordName);
    const white = 13.5, black = 9, left = 6, top = 24;
    const octaves = voicing.map(note => note.oct);
    const first = Math.min(...octaves), last = Math.max(first + 1, ...octaves);
    const width = left * 2 + 7 * white * (last - first + 1);
    const played = (key, oct) => voicing.some(note => notePitchClass(note.key) === notePitchClass(key) && note.oct === oct);
    const drawn = [];
    for (let oct = first; oct <= last; oct++) {
      const start = left + (oct - first) * 7 * white;
      ['C', 'D', 'E', 'F', 'G', 'A', 'B'].forEach((key, i) => drawn.push({ key, oct, x: start + i * white, w: white, h: 75, on: played(key, oct) }));
    }
    for (let oct = first; oct <= last; oct++) {
      const start = left + (oct - first) * 7 * white;
      [['C#', 1], ['D#', 2], ['F#', 4], ['G#', 5], ['A#', 6]].forEach(([key, i]) => drawn.push({ key, oct, x: start + i * white - black / 2, w: black, h: 46, on: played(key, oct), isBlack: true }));
    }

    return `
      <svg width="${width}" height="${bare ? 80 : 104}" viewBox="0 ${bare ? 22 : 0} ${width} ${bare ? 80 : 104}" class="chord-diagram-svg piano-svg" role="img" aria-label="Diagrama de teclado ${label}">
        ${bare ? '' : `<text x="${width / 2}" y="15" text-anchor="middle" class="chord-diagram-title">${label} (Piano)</text>`}
        ${drawn.map(({ key, oct, x, w, h, on, isBlack }) => `
          <g class="chord-interactive-key ${isBlack ? 'chord-piano-black-key' : ''}" data-note="${key}" data-oct="${oct}" data-active="${on}">
            <rect class="piano-key-rect" x="${x}" y="${top}" width="${w}" height="${h}" rx="2"/>
            ${on ? `<text x="${x + w / 2}" y="${top + h - 6}" text-anchor="middle" class="piano-key-name">${escapeHTML(noteName(key))}</text>` : ''}
          </g>`).join('')}
      </svg>`;
  }
}

export default ChordSvgRenderer;
