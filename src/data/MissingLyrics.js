/**
 * @file MissingLyrics.js
 * @description La letra de las canciones que solo traen los acordes. Se pide a internet la primera vez que se
 * abre la canción y se queda en el dispositivo: desde entonces se abre entera sin conexión.
 */
import { events } from '../core/EventBus.js';
import { db } from './Database.js';
import { completeSheet, lacksLyrics } from './SongLyrics.js';
import { findLyrics } from './SyncedLyrics.js';

const states = new WeakMap();
const waiting = new Map(); // canción → su hoja, a la espera de conexión

/** Cómo va la letra de una canción abierta: '' (no falta), 'searching', 'offline', 'missing', 'instrumental' o 'found'. */
export const lyricsState = song => (song && states.get(song)) || '';

function tell(song, state) {
  states.set(song, state);
  events.emit('song:lyrics', song);
}

/**
 * Pide la letra si a la canción le falta.
 * @param {object} song la canción abierta; se completa ella misma
 * @param {object} page su hoja en la biblioteca
 */
export async function bringLyrics(song, page, { find = findLyrics, store = db } = {}) {
  if (!song || !lacksLyrics(page) || states.get(song) === 'searching') return;
  if (song.fetchedLyrics) { if (song.fetchedLyrics.instrumental) tell(song, 'instrumental'); return; }
  waiting.delete(song);
  if (globalThis.navigator?.onLine === false) { waiting.set(song, page); tell(song, 'offline'); return; }
  tell(song, 'searching');
  try {
    const found = await find({ title: song.title, artist: song.artist, seconds: page.seconds, lyrics: page.lyrics });
    if (!found) { tell(song, 'missing'); return; }
    Object.assign(song, { fetchedLyrics: found }, found.instrumental ? {} : completeSheet(page, found));
    // Solo lo que ha cambiado: mientras tanto se ha podido marcar como favorita.
    if (song.id) await store.saveSong({ id: song.id, title: song.title, artist: song.artist, fetchedLyrics: found, lyricsChords: song.lyricsChords, timing: song.timing });
    tell(song, found.instrumental ? 'instrumental' : 'found');
  } catch (error) {
    console.warn('[MissingLyrics]', error);
    if (song.fetchedLyrics && !song.fetchedLyrics.instrumental) { tell(song, 'found'); return; }
    waiting.set(song, page); tell(song, 'offline');
  }
}

/** Vuelve a pedir la letra de una canción que se quedó sin ella. */
export function retryLyrics(song) {
  const page = waiting.get(song);
  if (page) void bringLyrics(song, page);
}

/** Al volver la conexión, la de la última que se abrió. */
export function retryWhenOnline() {
  globalThis.addEventListener?.('online', () => { const [song] = [...waiting.keys()].slice(-1); if (song) retryLyrics(song); });
}
