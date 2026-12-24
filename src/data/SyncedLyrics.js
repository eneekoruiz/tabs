/**
 * @file SyncedLyrics.js
 * @description Letra de una canción, con tiempos si los hay, de LRCLIB (lrclib.net, abierto y sin
 * cuentas). Se le pregunta solo por el título y el artista. Lo que devuelve se queda en este
 * dispositivo: no forma parte de la app.
 */
import { parseLrc } from '../audio/KaraokeTimeline.js';

const API = 'https://lrclib.net/api/';
const plain = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** «Zombie (Remastered 2018)» y «Zombie - Live» son «Zombie». */
const short = title => String(title || '').replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '').trim();
/** Las mismas palabras, o las de uno dentro del otro: «The Cranberries» y «Cranberries», pero no «Queen» y «Queensrÿche». */
const alike = (a, b) => { const [x, y] = [a, b].map(text => ` ${plain(text)} `); return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x)); };

/**
 * Las versiones de una canción que tiene LRCLIB, de la que más se parece a la que menos.
 * @param {{title:string, artist:string}} song
 * @param {number} seconds lo que dura la grabación; 0 si no se sabe
 */
async function* versionsOf({ title, artist } = {}, seconds, { timeoutMs = 8000, request = (...args) => fetch(...args) } = {}) {
  if (!title || !artist) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (const name of new Set([title, short(title)])) {
      if (!name) continue;
      const answer = await request(`${API}search?track_name=${encodeURIComponent(name)}&artist_name=${encodeURIComponent(artist)}`, { signal: controller.signal });
      if (!answer.ok) throw new Error(`LRCLIB: ${answer.status}`);
      const list = await answer.json();
      // Primero las que se llaman igual: «Girl» no es «Another Girl», aunque sea del mismo disco.
      const far = item => (plain(short(item.trackName)) === plain(short(name)) ? 0 : 1e4) + (seconds && item.duration ? Math.abs(item.duration - seconds) : 0);
      yield* (Array.isArray(list) ? list : [])
        .filter(item => item && alike(short(item.trackName), name) && alike(item.artistName, artist))
        .sort((a, b) => far(a) - far(b));
    }
  } finally { clearTimeout(timer); }
}

/**
 * La letra con el momento en que empieza cada verso, para cantar sobre una grabación.
 * @returns {Promise<{source:string, id:number, seconds:number, lines:Array<{startTime:number,duration:number,text:string}>, text?:string[]}|null>}
 *   `text`, la letra entera cuando la tienen sin tiempos. null si no la tienen; si no se ha podido preguntar, falla
 */
export async function findSyncedLyrics(song, seconds = 0, options) {
  let untimed = null;
  for await (const { id, duration, instrumental, syncedLyrics, plainLyrics } of versionsOf(song, seconds, options)) {
    if (instrumental) continue;
    const found = { source: 'LRCLIB', id, seconds: duration || 0, lines: [] };
    if (syncedLyrics) try { return { ...found, lines: parseLrc(syncedLyrics, found.seconds * 1000) }; } catch { /* sin un solo tiempo legible: la siguiente versión */ }
    const text = String(plainLyrics || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!untimed && text.length > 1) untimed = { ...found, text };
  }
  return untimed;
}

const kept = ({ id, duration, plainLyrics, syncedLyrics }) => ({ source: 'LRCLIB', id, seconds: duration || 0, plain: plainLyrics || '', synced: syncedLyrics || '' });

/** Una letra concreta, por su número. null si ya no está. */
async function lyricsById(id, { timeoutMs = 8000, request = (...args) => fetch(...args) } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const answer = await request(`${API}get/${Number(id)}`, { signal: controller.signal });
    if (answer.status === 404) return null;
    if (!answer.ok) throw new Error(`LRCLIB: ${answer.status}`);
    const item = await answer.json();
    return item?.plainLyrics || item?.syncedLyrics ? kept(item) : null;
  } finally { clearTimeout(timer); }
}

/**
 * La letra tal como la dan, para ponerla en la hoja de una canción que solo trae acordes.
 * @param {{title:string, artist:string, seconds?:number, lyrics?:number}} song `lyrics`, el número de la letra
 *   con la que se colocaron los acordes, si se sabe
 * @returns {Promise<{source:string, id:number, seconds:number, plain:string, synced:string}|{instrumental:true}|null>}
 *   null si no la tienen; si no se ha podido preguntar, falla
 */
export async function findLyrics({ title, artist, seconds = 0, lyrics = 0 } = {}, options) {
  const exact = lyrics ? await lyricsById(lyrics, options) : null;
  if (exact) return exact;
  let untimed = null; let instrumental = null;
  for await (const item of versionsOf({ title, artist }, seconds, options)) {
    if (item.instrumental) instrumental ||= { instrumental: true };
    else if (item.syncedLyrics) return kept(item);
    else if (item.plainLyrics) untimed ||= kept(item);
  }
  return untimed || instrumental;
}
