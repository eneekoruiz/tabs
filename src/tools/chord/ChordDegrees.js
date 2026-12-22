/**
 * @file ChordDegrees.js
 * @description Grados armónicos (I, IV, V, vi…) de un acorde dentro de una
 * tonalidad: la forma en la que los músicos hablan de una progresión sin
 * atarse al tono ("I–V–vi–IV"). Se mantienen al transponer o poner cejilla.
 */
import { parseChord } from './ChordTheory.js';
import { quality } from '../../data/catalog/HarmonyCheck.js';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];
const mod12 = n => ((n % 12) + 12) % 12;

/** Número de grado con alteración respecto a la escala de la tonalidad. */
function degreeOfPitch(pc, key) {
  const steps = key.mode === 'minor' ? MINOR_STEPS : MAJOR_STEPS;
  const interval = mod12(pc - key.tonic);
  const exact = steps.indexOf(interval);
  if (exact >= 0) return { accidental: '', index: exact };
  // Fuera de la escala: se nombra como alteración del grado vecino. En mayor
  // se prefiere el bemol (♭VII, ♭VI, ♭III prestados); el sostenido solo para
  // el cuarto grado elevado (♯IV), como se analiza habitualmente.
  const flatOf = steps.indexOf(mod12(interval + 1));
  const sharpOf = steps.indexOf(mod12(interval - 1));
  if (sharpOf === 3 && key.mode !== 'minor') return { accidental: '♯', index: 3 };
  if (flatOf >= 0) return { accidental: '♭', index: flatOf };
  return { accidental: '♯', index: sharpOf };
}

/**
 * @param {string} chordName  p. ej. "Am7", "F/C", "Bbmaj7"
 * @param {{tonic:number, mode:'major'|'minor'}} key
 * @returns {string} p. ej. "vi7", "IV/1", "♭VIImaj7"; el nombre tal cual si no se reconoce.
 */
export function chordDegree(chordName, key) {
  const chord = parseChord(chordName);
  if (!chord || !key || !Number.isInteger(key.tonic)) return chordName;
  const { accidental, index } = degreeOfPitch(chord.rootPc, key);
  const kind = quality(chord);
  const lower = kind === 'min' || kind === 'dim';
  let numeral = accidental + (lower ? ROMAN[index].toLowerCase() : ROMAN[index]);
  // El sufijo conserva extensiones y suspensiones; la calidad ya va en la caja.
  let suffix = chord.suffix.replace(/^m(?!aj)/, '');
  if (kind === 'dim') suffix = suffix.replace(/^dim/, '°');
  if (kind === 'aug') suffix = suffix.replace(/^aug/, '+');
  numeral += suffix;
  if (chord.bassPc !== null) {
    const bass = degreeOfPitch(chord.bassPc, key);
    numeral += `/${bass.accidental}${bass.index + 1}`;
  }
  return numeral;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const SPANISH = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];

/** "Do mayor", "La menor"… o "C major" con notation anglo. */
export function describeKey(key, { notation = 'anglo', semitones = 0 } = {}) {
  if (!key) return '';
  const tonic = mod12(key.tonic + semitones);
  if (notation === 'latin') return `${SPANISH[tonic]} ${key.mode === 'minor' ? 'menor' : 'mayor'}`;
  return `${NOTE_NAMES[tonic]}${key.mode === 'minor' ? 'm' : ''}`;
}
