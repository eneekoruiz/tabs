/**
 * @file StanzaLine.js
 * @description Los acordes de una estrofa entera, cuando se sabe en qué orden van pero no en qué
 * palabra cae cada uno. En la hoja es una línea encima de la estrofa:
 *
 *   {x_tc_stanza: [G] [D] [Em] [C] x2 | [C] [G]}
 *
 * ChordPro reserva el prefijo «x_» para lo que añade cada programa; los demás se la saltan. Los
 * acordes van entre corchetes, como en la letra: contarlos o transponerlos no necesita nada nuevo.
 */
import { parseChord } from './ChordTheory.js';

const LINE = /^\s*\{x_tc_stanza:\s*(.*?)\s*\}\s*$/;

/** @returns {Array<{chords:string[], times:number}>|null} null si la línea no es de este tipo */
export function readStanzaLine(line) {
  const content = String(line).match(LINE)?.[1];
  if (content === undefined) return null;
  return content.split('|').map(part => ({
    chords: [...part.matchAll(/\[([^\]]+)\]/g)].map(([, name]) => name.trim()).filter(parseChord),
    times: Number(part.match(/x(\d+)\s*$/)?.[1]) || 1,
  })).filter(({ chords }) => chords.length);
}

const written = ({ chords, times }) => chords.map(name => `[${name}]`).join(' ') + (times > 1 ? ` x${times}` : '');

export const writeStanzaLine = groups => `{x_tc_stanza: ${groups.map(written).join(' | ')}}`;

/** Los mismos acordes en una línea suelta, para un trozo sin letra o para otros programas. */
export const writeChordLines = groups => groups.map(written).join('\n');

/** Todos los acordes, uno detrás de otro y con las vueltas dadas. */
export const inOrder = groups => groups.flatMap(({ chords, times }) => Array.from({ length: times }, () => chords).flat());

/** «C G Am F C G Am F C G» → [{ chords: [C,G,Am,F], times: 2 }, { chords: [C,G], times: 1 }] */
export function foldLoops(names) {
  const groups = []; let i = 0;
  while (i < names.length) {
    let size = 1; let times = 1;
    for (let wanted = 1; wanted <= 16 && i + wanted * 2 <= names.length; wanted += 1) {
      let found = 1;
      while (i + wanted * (found + 1) <= names.length && names.slice(i, i + wanted).every((name, k) => name === names[i + wanted * found + k])) found += 1;
      // Un acorde dos veces seguidas se lee mejor escrito dos veces que con «x2».
      if (found > (wanted === 1 ? 2 : 1) && wanted * found > size * times) { size = wanted; times = found; }
    }
    if (times === 1) {
      const last = groups.at(-1);
      if (last?.times === 1) last.chords.push(names[i]); else groups.push({ chords: [names[i]], times: 1 });
      i += 1;
    } else { groups.push({ chords: names.slice(i, i + size), times }); i += size * times; }
  }
  return groups;
}
