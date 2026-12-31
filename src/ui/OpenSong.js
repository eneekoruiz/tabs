/**
 * @file OpenSong.js
 * @description La puerta de entrada al reproductor: las listas, los repertorios, las estadísticas y el
 * karaoke abren aquí sus canciones.
 *
 * De una canción de la biblioteca se guarda una copia en el dispositivo la primera vez que se abre. La
 * copia sirve para sus favoritas, sus repertorios y sus ajustes; la letra y los acordes se ponen al día
 * con los de la biblioteca cada vez que se abre.
 */
import { events } from '../core/EventBus.js';
import { state } from '../core/State.js';
import { db } from '../data/Database.js';
import { library } from '../data/Library.js';
import { bringLyrics } from '../data/MissingLyrics.js';
import { completeSheet } from '../data/SongLyrics.js';
import { songs } from '../data/SongSearch.js';
import { toSong } from '../data/VideoVersions.js';
import { once } from '../utils/once.js';
import { toast } from './Toast.js';

const numericId = id => (Number.isInteger(id) && id > 0) || /^\d+$/.test(String(id ?? '')) ? Number(id) : null;
let latest = 0;

/** Lleva al reproductor una canción que ya está completa. */
export function showSong(song) {
  latest += 1;
  state.set('activeSong', song);
  events.emit('ui:switchTab', 'player');
  events.emit('ui:loadLyricsSong', song);
}

const TUNINGS = { '-1': 'medio tono abajo', '-2': 'un tono abajo' };
/** Lo que se pone al día con la biblioteca cada vez que se abre una copia. Lo demás es de la persona. */
const FRESH = ['title', 'artist', 'genre', 'tempo', 'timeSignature', 'duration', 'capo', 'tuning', 'lyricsChords', 'timing', 'from', 'checked', 'kind', 'credit', 'license', 'catalogOriginId', 'contentSource', 'data'];
const same = (a, b) => (a ?? null) === (b ?? null) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** La copia de una canción de la biblioteca, con su hoja de ahora y la letra que ya se trajo de internet. */
export function freshCopy(original, page, saved) {
  return {
    addedAt: Date.now(), isFavorite: false, ...saved, versionId: original.versionId,
    title: original.title, artist: original.artist, genre: original.genre,
    tempo: original.tempo || null, timeSignature: original.timeSignature || null, duration: page.seconds || null,
    capo: page.capo || 0, tuning: TUNINGS[page.tuning] || '',
    ...completeSheet(page, saved?.fetchedLyrics?.instrumental ? null : saved?.fetchedLyrics),
    from: page.from, checked: page.checked || 0, kind: page.kind, credit: page.credit || null, license: page.license || null,
    harmonySource: null, data: null, catalogOriginId: original.id, contentSource: original.contentSource,
  };
}

/** La copia de una versión con vídeo; la primera vez se guarda, para poder ponerle acordes o notas. */
const videoSong = code => once(`video:${code}`, async () => {
  const version = songs.videos.byCode.get(code); const copy = songs.videoCopies.get(code);
  if (copy) return db.getSong(copy.id);
  if (!version) return null;
  const song = toSong(version);
  song.id = await db.saveSong(song).catch(error => { console.warn('[OpenSong] Sin guardar:', error); return undefined; });
  return song;
});

/**
 * La canción guardada en el dispositivo, creándola o poniéndola al día si es de la biblioteca.
 * @returns {Promise<{song:object|null, page:object|null}>} `page`, su hoja en la biblioteca. Falla si esa hoja
 *   todavía no está en el dispositivo y no hay conexión.
 */
async function find({ id, catalogId, title, artist, version } = {}) {
  await songs.open();
  if (version && version !== 'library') return { song: await videoSong(version), page: null };
  const saved = numericId(id) ? await db.getSong(numericId(id)) : null;
  const original = saved ? songs.originalOf(saved) : title ? library.find(title, artist) : null;
  if (!original) {
    if (saved || !title) return { song: saved, page: null };
    const own = songs.find(title, artist);
    if (own?.isExtra) return { song: await videoSong(own.code), page: null };
    return { song: own ? await db.getSong(own.id) : null, page: null };
  }
  return once(`library:${original.id}:${saved?.id ?? ''}`, () => libraryCopy(original, saved));
}

/** La copia al día de una canción de la biblioteca, y su hoja. */
async function libraryCopy(original, known) {
  const copy = known ? null : songs.copies.get(original.id); const saved = copy ? await db.getSong(copy.id) : known;
  const page = await library.sheet(original).catch(error => { if (saved?.lyricsChords) return null; throw error; });
  if (!page) return { song: saved, page: null };
  const song = freshCopy(original, page, saved);
  if (!saved || !FRESH.every(field => same(saved[field], song[field]))) {
    // Sin sitio o sin almacenamiento, la canción se abre igual; solo se queda sin guardar.
    song.id = await db.saveSong(song).catch(error => { console.warn('[OpenSong] Sin guardar:', error); return saved?.id; });
  }
  return { song, page };
}

/** @returns {Promise<object|null>} null si no existe */
export const savedSong = async target => (await find(target)).song;

/**
 * Abre una canción por su identificador (el de la copia o el de la biblioteca) o por título y artista.
 * Los acordes salen al momento; si le falta la letra, se pide y aparece en cuanto llega.
 * Si mientras se prepara se abre otra, gana la última.
 * @param {object} target `{ id?, title?, artist?, version?, recovery? }`; `version`, 'library' o el código de un vídeo; `recovery`, dónde se quedó la última vez
 */
export async function openSong({ recovery, ...target } = {}) {
  const turn = ++latest;
  try {
    const { song, page } = await find(target);
    if (turn !== latest) return false;
    if (!song || (!song.data && !song.lyricsChords?.trim() && !song.pianoPiece && !song.guitarPiece)) {
      toast.show('Esta canción no tiene letra ni partitura', 'error');
      return false;
    }
    if (recovery) song._practiceRecovery = recovery;
    void db.recordSongVisit(song);
    showSong(song);
    void bringLyrics(song, page);
    return true;
  } catch (error) {
    if (turn !== latest) return false;
    console.error('[OpenSong]', error);
    toast.show(navigator.onLine === false ? 'Esta canción todavía no está guardada en el dispositivo. Ábrela cuando tengas conexión.' : 'No se ha podido abrir la canción', 'error');
    return false;
  }
}

/** Marca o desmarca una canción de cualquier lista; si es de la biblioteca, la guarda antes. */
export async function toggleFavorite(target) {
  const song = await savedSong(target);
  return song ? db.toggleFavorite(song.id) : false;
}
