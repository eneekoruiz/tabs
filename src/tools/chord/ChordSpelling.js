/**
 * @file ChordSpelling.js
 * @description Cómo se escribe cada nota según el tono de la canción: Si♭ en Fa mayor, La♯ en Si mayor.
 * Al transponer, las notas se vuelven a escribir para el tono nuevo.
 */
const mod12 = value => ((value % 12) + 12) % 12;
const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// La línea de quintas: dos notas que están cerca suelen salir en la misma canción.
const FIFTHS = { Gb: -6, Db: -5, Ab: -4, Eb: -3, Bb: -2, F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, 'G#': 8, 'D#': 9, 'A#': 10 };
const pitchOf = note => mod12(PITCH[note[0]] + (note[1] === '#' ? 1 : note[1] === 'b' ? -1 : 0));
const NAMES = Array.from({ length: 12 }, (_, pitch) => Object.keys(FIFTHS).filter(note => pitchOf(note) === pitch));
/** Dónde está cada tono mayor en esa línea; el de Fa♯ se escribe con sostenidos. */
const HOME = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];

const MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

/** «G», «Bb», «F#m»… */
export const keyName = ({ tonic, mode }) => (mode === 'minor' ? `${MINOR[mod12(tonic)]}m` : MAJOR[mod12(tonic)]);

/**
 * Sube un acorde y lo escribe como toca en el tono al que llega.
 * @param {string} name p. ej. "A#m7", "F/A"
 * @param {{tonic:number, mode:'major'|'minor'}|null} key el tono de la hoja, antes de subirla
 * @param {number} [up] semitonos
 */
export function spellChord(name, key, up = 0) {
  if (!key || !Number.isInteger(key.tonic)) return name;
  // El menor tira hacia los sostenidos: su sensible es Re♯ en Mi menor y Sol♯ en La menor.
  const minor = key.mode === 'minor'; const centre = HOME[mod12(key.tonic + (minor ? 3 : 0) + up)] + (minor ? 3 : 2);
  return String(name).split('/').map(part => part.replace(/^[A-G][#b]?/, note => NAMES[mod12(pitchOf(note) + up)]
    .reduce((best, option) => (Math.abs(FIFTHS[option] - centre) < Math.abs(FIFTHS[best] - centre) ? option : best)))).join('/');
}
