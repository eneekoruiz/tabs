/**
 * @file SheetNotes.js
 * @description Lo que se dice de una hoja: cómo va su letra si hay que traerla de internet y, al pie, de
 * dónde salen los acordes y hasta dónde se puede fiar uno de ellos.
 */
import { isVideoVersion, videoCode } from '../../data/VideoLink.js';
import { KIND } from '../../data/Library.js';
import { lyricsState } from '../../data/MissingLyrics.js';
import { escapeHTML } from '../../utils/sanitize.js';

/** De dónde vienen los acordes de cada canción de la biblioteca (`from`). */
export const CHORD_SOURCES = Object.freeze({
  c: { name: 'Chordonomicon', url: 'https://huggingface.co/datasets/ailsntua/Chordonomicon' },
  m: { name: 'melodyGPT', url: 'https://huggingface.co/datasets/lluccardoner/melodyGPT-song-chords-text-1' },
  l: { name: 'Lakh MIDI Dataset', url: 'https://colinraffel.com/projects/lmd/' },
  h: { name: 'Hooktheory', url: 'https://github.com/chrisdonahue/sheetsage' },
  b: { name: 'McGill Billboard', url: 'https://ddmal.music.mcgill.ca/research/The_McGill_Billboard_Project_(Chord_Analysis_Dataset)' },
  i: { name: 'Isophonics', url: 'https://github.com/smashub/choco' },
  r: { name: 'Rolling Stone Corpus', url: 'https://github.com/smashub/choco' },
  u: { name: 'uspop2002', url: 'https://github.com/smashub/choco' },
});

const link = ({ name, url }) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`;
const retry = text => `<button type="button" class="sheet-link" data-lyrics-retry>${text}</button>`;

/** El aviso de encima de la hoja, mientras a la canción le falte la letra. */
export function lyricsNotice(song) {
  const text = {
    searching: 'Buscando la letra…',
    offline: `La letra se descarga la primera vez que abres la canción con internet. Los acordes ya están aquí. ${retry('Buscarla ahora')}`,
    failed: `No se ha podido traer la letra: el servicio que la tiene no responde. ${retry('Intentarlo otra vez')}`,
    missing: `No he encontrado la letra de esta canción. Se puede tocar con sus acordes. ${retry('Buscar otra vez')}`,
    instrumental: 'Es una canción instrumental.',
  }[lyricsState(song)];
  return text ? `<p class="lyrics-notice" role="status" data-state="${lyricsState(song)}">${text}</p>` : '';
}

/** De la versión de un vídeo: su enlace y lo que se sabe de ella. */
export function videoNotice(song) {
  if (!isVideoVersion(song) || !videoCode(song.sourceUrl)) return '';
  const video = link({ name: `Ver el vídeo${song.sourceAuthor ? ` de @${escapeHTML(song.sourceAuthor)}` : ''}`, url: escapeHTML(song.sourceUrl) });
  const about = [song.instrument === 'guitar' ? 'Guitarra' : 'Piano', song.versionDetail, song.difficulty ? `nivel ${song.difficulty}` : '', String(song.technique || '').replaceAll(';', ',')].filter(Boolean).map(escapeHTML).join(' · ');
  const isMissing = !song.pianoPiece && !song.guitarPiece && !/\[/.test(song.lyricsChords || '');
  return `<p class="lyrics-notice">${video}. ${about}.${isMissing ? ' Si sacas sus notas o acordes, <button type="button" class="sheet-link" data-edit-version>pónselos</button> y podrás aprenderla paso a paso.' : ''}</p>`;
}

/** Si la canción de la biblioteca es solo su letra. */
export const lacksChords = song => Boolean(song?.catalogOriginId && song.kind & KIND.lyrics && !(song.kind & KIND.chords));

/** De una canción sin acordes se dice que no los trae y por dónde seguir: `other`, otra con ese título que sí, o ponérselos. */
export function chordsNotice(song, other) {
  if (!lacksChords(song)) return '';
  const add = text => `<button type="button" class="sheet-link" data-add-chords>${text}</button>`;
  return `<p class="lyrics-notice">De esta canción solo tengo la letra. ${other
    ? `Con el mismo título, <button type="button" class="sheet-link" data-same-title>la de ${escapeHTML(other.artist)}</button> sí trae acordes. También puedes ${add('ponérselos tú')}.`
    : `Si sabes los acordes, ${add('pónselos tú')}.`}</p>`;
}

/** Cuánto se sabe de cuándo cambia cada acorde. */
function precision(song) {
  if (!(song.kind & KIND.chords)) return '';
  if (song.kind & KIND.measured) return song.checked ? 'Cada acorde dura lo que en la grabación, y otra fuente dice lo mismo.' : 'Cada acorde dura lo que en la grabación, según una sola fuente.';
  if (song.kind & KIND.placed) return '';
  return 'El orden de los acordes es seguro en cada estrofa; el momento exacto del cambio, aproximado.';
}

/** El pie de la hoja: de dónde sale. Vacío en las canciones propias. */
export function sheetSources(song) {
  if (!song?.catalogOriginId || !song.kind) return song?.credit ? `<p class="sheet-sources">${escapeHTML([song.credit, song.license].filter(Boolean).join(' · '))}</p>` : '';
  const source = CHORD_SOURCES[song.from]; const parts = [];
  if (song.kind & KIND.chords) parts.push(`${source ? `Acordes: ${link(source)}.` : 'Acordes de la app.'} ${precision(song)}`.trim());
  if (song.fetchedLyrics?.source) parts.push(`Letra: ${link({ name: 'LRCLIB', url: 'https://lrclib.net' })}, guardada en este dispositivo.`);
  if (/tono abajo/.test(song.tuning || '')) parts.push(`La grabación suena ${song.tuning}: para tocar encima, baja la afinación o usa el tono.`);
  if (song.credit) parts.push(escapeHTML([song.credit, song.license].filter(Boolean).join(' · ')));
  return parts.length ? `<p class="sheet-sources">${parts.join(' ')}</p>` : '';
}
