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
/** De cada canción a la que le falta la letra, su hoja en la biblioteca: para volver a pedirla. */
const pages = new WeakMap();
/** La última que se abrió y sigue esperando a tener conexión. */
let waiting = null;

const isOffline = () => globalThis.navigator?.onLine === false;

/**
 * Cómo va la letra de una canción abierta: '' (no le falta), 'searching', 'offline' (no hay conexión), 'failed'
 * (no responde quien la tiene), 'missing' (no la tiene), 'instrumental' o 'found'.
 */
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
  pages.set(song, page);
  if (isOffline()) { waiting = song; tell(song, 'offline'); return; }
  if (waiting === song) waiting = null;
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
    // La letra ha llegado y lo que ha fallado es guardarla: por lo menos, se ve.
    if (song.fetchedLyrics) { tell(song, song.fetchedLyrics.instrumental ? 'instrumental' : 'found'); return; }
    waiting = song;
    tell(song, isOffline() ? 'offline' : 'failed');
  }
}

/** Vuelve a pedir la letra de una canción que se quedó sin ella. */
export const retryLyrics = (song, options) => bringLyrics(song, pages.get(song), options);

/** Al volver la conexión, la de la última que se abrió. */
export function retryWhenOnline() {
  globalThis.addEventListener?.('online', () => { if (waiting) void retryLyrics(waiting); });
}
