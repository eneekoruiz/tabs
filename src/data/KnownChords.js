/**
 * @file KnownChords.js
 * @description Los acordes que sabe tocar cada persona, para encontrar canciones que ya puede tocar.
 */
import { ChordSvgRenderer } from '../tools/chord/ChordSvgRenderer.js';

const KEY = 'tc_known_chords';
/** En el orden en que se suelen aprender con la guitarra. */
export const LEARNED = [
  ['Los primeros', ['Em', 'Am', 'E', 'A', 'D', 'G', 'C', 'Dm']],
  ['Con cejilla de mano', ['F', 'Bm', 'F#m', 'B', 'Bb', 'Gm', 'Cm', 'C#m', 'Fm', 'G#m', 'F#', 'Eb', 'Ab', 'Db', 'Bbm', 'Ebm']],
  ['Séptimas', ['E7', 'A7', 'D7', 'G7', 'C7', 'B7', 'F7', 'Am7', 'Em7', 'Dm7', 'Bm7', 'Cmaj7', 'Fmaj7']],
];
const STARTERS = LEARNED[0][1];
const ALL = new Set(LEARNED.flatMap(([, names]) => names));

/** @returns {{names: string[], isLoose: boolean}} `isLoose`: un Dsus4 o un D/F# valen si se sabe Re */
export function readKnownChords(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY)); const names = saved.names.filter(name => ALL.has(name));
    return { names, isLoose: saved.isLoose !== false };
  } catch { return { names: [...STARTERS], isLoose: true }; }
}

export function saveKnownChords(known, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(known)); } catch { /* Sin almacenamiento, vale para esta visita. */ }
}

let families = null;
/**
 * Todos los nombres de acorde de la biblioteca que se pueden tocar con los que se saben.
 * @param {string[]} everyName los de la biblioteca
 */
export function playableChords({ names, isLoose }, everyName) {
  const known = new Set(names);
  if (!isLoose) return known;
  families ||= new Map(everyName.map(name => [name, ChordSvgRenderer.simplifyChord(name)]));
  for (const [name, simple] of families) if (names.includes(simple)) known.add(name);
  return known;
}
