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
import { audioEngine } from '../core/AudioEngineV2.js';
import { db } from '../data/Database.js';
import { library } from '../data/Library.js';
import { songs } from '../data/SongSearch.js';
import { toast } from './Toast.js';

const numericId = id => (Number.isInteger(id) && id > 0) || /^\d+$/.test(String(id ?? '')) ? Number(id) : null;
let latest = 0;

/** Lleva al reproductor una canción que ya está completa. */
export function showSong(song) {
  latest += 1;
  state.set('activeSong', song);
  const title = document.getElementById('songInfoTitle');
  const artist = document.getElementById('songInfoArtist');
  if (title) title.textContent = song.title;
  if (artist) artist.textContent = song.artist ? `— ${song.artist}` : '';
  events.emit('ui:switchTab', 'player');
  events.emit('ui:loadLyricsSong', song);
  if (song.data) audioEngine.loadScoreToAlphaTab(song.data);
}

/**
 * La canción guardada en el dispositivo, creándola o poniéndola al día si es de la biblioteca.
 * @returns {Promise<object|null>} null si no existe. Falla si su letra aún no está en el dispositivo y no hay conexión.
 */
export async function savedSong({ id, catalogId, title, artist } = {}) {
  await songs.open();
  let saved = numericId(id) ? await db.getSong(numericId(id)) : null;
  const original = saved ? songs.originalOf(saved) : library.byId.get(catalogId || id) || (title ? library.find(title, artist) : null);
  if (!saved && original) {
    const copy = songs.copies.get(original.id);
    if (copy) saved = await db.getSong(copy.id);
  }
  if (!original) {
    if (saved || !title) return saved;
    const own = songs.find(title, artist);
    return own ? db.getSong(own.id) : null;
  }
  const page = await library.sheet(original).catch(error => { if (saved?.lyricsChords) return null; throw error; });
  if (!page) return saved;
  const { sheet, credit, license, harmonySource } = page;
  const song = {
    addedAt: Date.now(), isFavorite: false, versionId: original.versionId,
    ...saved,
    title: original.title, artist: original.artist, genre: original.genre,
    tempo: original.tempo || saved?.tempo || null, timeSignature: original.timeSignature || saved?.timeSignature || null,
    lyricsChords: sheet, credit, license, harmonySource, data: null,
    catalogOriginId: original.id, contentSource: original.contentSource,
  };
  const same = saved && ['title', 'artist', 'genre', 'tempo', 'timeSignature', 'lyricsChords', 'credit', 'license', 'harmonySource', 'catalogOriginId', 'contentSource'].every(field => (saved[field] ?? null) === (song[field] ?? null)) && !saved.data;
  if (!same) song.id = await db.saveSong(song);
  return song;
}

/**
 * Abre una canción por su identificador (el de la copia o el de la biblioteca) o por título y artista.
 * Si mientras se prepara se abre otra, gana la última.
 */
export async function openSong(target) {
  const turn = ++latest;
  try {
    const song = await savedSong(target);
    if (turn !== latest) return false;
    if (!song || (!song.data && !song.lyricsChords?.trim())) {
      toast.show('Esta canción no tiene letra ni partitura', 'error');
      return false;
    }
    void db.recordSongVisit(song);
    showSong(song);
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
