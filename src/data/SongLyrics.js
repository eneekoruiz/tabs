/**
 * @file SongLyrics.js
 * @description La hoja de una canción de la biblioteca. Los acordes vienen con la app. La letra, si no
 * viene, se pide a internet la primera vez que se abre la canción y se queda en el dispositivo: aquí se
 * junta con los acordes. Cada vez que se abre se hace de nuevo, así que si los acordes mejoran en una
 * versión de la app, su hoja también.
 */
import { buildPlayAlong, isSung } from '../playalong/PlayAlongModel.js';
import { measureTiming, toTiming } from '../playalong/RecordingTiming.js';
import { parseLrc } from '../audio/KaraokeTimeline.js';
import { composeSheet, partsOf } from './SheetComposer.js';
import { KIND } from './Library.js';
import { lyricStanzas } from './LyricStanzas.js';

/** En una hoja que se hizo con una letra que no viene con la app, el sitio de cada palabra. */
const WORD = '_';

/** Si a una canción de la biblioteca le falta la letra. */
export const lacksLyrics = page => Boolean(page) && !(page.kind & KIND.lyrics);

const hasPlaces = line => line.includes(WORD) && !line.startsWith('{');

/** Los acordes de esa hoja, sin los sitios de las palabras. */
const onlyChords = sheet => sheet.split('\n').flatMap(line => {
  if (!hasPlaces(line)) return [line];
  const chords = line.replaceAll(WORD, '').replace(/\s+/g, ' ').trim();
  return chords ? [chords] : [];
}).join('\n');

/** Pone cada palabra en su sitio. null si la letra no es la misma con la que se hizo la hoja. */
function fill(sheet, lines) {
  let next = 0;
  const filled = sheet.split('\n').map(line => {
    if (!hasPlaces(line)) return line;
    const words = (lines[next++] || '').split(' ');
    if (line.split(WORD).length - 1 !== words.length) next = Infinity;
    return line.replaceAll(WORD, () => words.shift() || '');
  });
  return next === lines.length ? filled.join('\n') : null;
}

function sungLines({ plain, synced }) {
  let lines = String(plain || '').split(/\r?\n/);
  if (synced) try { lines = parseLrc(synced).map(({ text }) => text); } catch { /* sin tiempos legibles */ }
  return lines.map(text => text.replace(/\s+/g, ' ').trim()).filter(isSung);
}

/**
 * @param {object} page la hoja que viene con la app: `{ sheet, kind, tempo?, meter?, timing?, lyrics? }`
 * @param {{plain:string, synced:string, seconds:number}|null} [lyrics] la letra que se pidió, si se tiene
 * @returns {{lyricsChords:string, timing:object|null}}
 */
export function completeSheet(page, lyrics = null) {
  const hollow = Boolean(page.lyrics); const chords = hollow ? onlyChords(page.sheet) : page.sheet; const timing = page.timing || null;
  if (!lyrics || !lacksLyrics(page)) return { lyricsChords: chords, timing };
  const song = { tempo: page.tempo, timeSignature: page.meter };
  if (hollow) {
    const lyricsChords = fill(page.sheet, sungLines(lyrics));
    // Lo que dura cada acorde se midió con esos mismos versos.
    if (lyricsChords) return { lyricsChords, timing: { ...timing, lineCount: buildPlayAlong({ ...song, lyricsChords }).lyricLines.length } };
  }
  const text = lyricStanzas(lyrics);
  const lyricsChords = composeSheet(text, partsOf(chords))?.sheet || [chords, text].filter(Boolean).join('\n\n');
  return { lyricsChords, timing: lyrics.synced ? toTiming(measureTiming({ ...song, lyricsChords }, { synced: lyrics.synced, duration: lyrics.seconds })) : null };
}
