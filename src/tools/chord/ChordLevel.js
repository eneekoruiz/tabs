/**
 * @file ChordLevel.js
 * @description Lo difíciles que son los acordes de una canción con la mejor cejilla: 0 fácil (todo
 * abierto), 1 media (alguna cejilla de mano o muchos acordes), 2 difícil.
 */
import { chordEffort } from './CapoAdvisor.js';
import { parseChord, transposeChordName } from './ChordTheory.js';

export const LEVELS = ['Fácil', 'Media', 'Difícil'];
const MAX_CAPO = 5;
const HARD = .8;
const known = new Map();

/** @param {string} chords acordes distintos separados por espacios, como en el índice */
export function songLevel(chords, instrument = 'guitar') {
  const id = `${instrument}|${chords}`;
  if (known.has(id)) return known.get(id);
  const names = String(chords).split(' ').filter(Boolean);
  let level;
  if (instrument === 'piano') {
    // En el piano no hay cejillas: cuentan los acordes distintos y las notas que añaden a la tríada.
    const rich = names.filter(name => (parseChord(name)?.intervals.length || 3) > 3).length;
    level = names.length <= 5 && rich <= 1 ? 0 : names.length <= 8 && rich <= 4 ? 1 : 2;
  } else {
    let hard = Infinity;
    for (let capo = 0; capo <= MAX_CAPO && hard; capo += 1) hard = Math.min(hard, names.filter(name => chordEffort(transposeChordName(name, -capo), instrument) >= HARD).length);
    level = !hard ? (names.length <= 6 ? 0 : 1) : hard === 1 && names.length <= 8 ? 1 : 2;
  }
  known.set(id, level);
  return level;
}
