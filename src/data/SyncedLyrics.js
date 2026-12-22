/**
 * @file SyncedLyrics.js
 * @description Letra completa y con tiempos de una grabación, de LRCLIB (lrclib.net, abierto y sin
 * cuentas). Se le pregunta solo por el título y el artista. Lo que devuelve se queda en este
 * dispositivo, junto a la grabación de quien canta: no forma parte de la app.
 */
import { parseLrc } from '../audio/KaraokeTimeline.js';

const plain = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** «Zombie (Remastered 2018)» y «Zombie - Live» son «Zombie». */
const short = title => String(title || '').replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '').trim();
/** Las mismas palabras, o las de uno dentro del otro: «The Cranberries» y «Cranberries», pero no «Queen» y «Queensrÿche». */
const alike = (a, b) => { const [x, y] = [a, b].map(text => ` ${plain(text)} `); return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x)); };

/**
 * @param {{title:string, artist:string}} song
 * @param {number} [seconds] lo que dura la grabación: de las versiones que haya se elige la más parecida
 * @returns {Promise<{source:string, id:number, seconds:number, lines:Array<{startTime:number,duration:number,text:string}>, text?:string[]}|null>}
 *   `text`, la letra entera cuando la tienen sin tiempos. null si no la tienen; si no se ha podido preguntar, falla
 */
export async function findSyncedLyrics({ title, artist } = {}, seconds = 0, { timeoutMs = 8000, request = (...args) => fetch(...args) } = {}) {
  if (!title || !artist) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let untimed = null;
  try {
    for (const name of new Set([title, short(title)])) {
      if (!name) continue;
      const answer = await request(`https://lrclib.net/api/search?track_name=${encodeURIComponent(name)}&artist_name=${encodeURIComponent(artist)}`, { signal: controller.signal });
      if (!answer.ok) throw new Error(`LRCLIB: ${answer.status}`);
      const list = await answer.json();
      // Primero las que se llaman igual: «Girl» no es «Another Girl», aunque sea del mismo disco.
      const far = item => (plain(short(item.trackName)) === plain(short(name)) ? 0 : 1e4) + (seconds && item.duration ? Math.abs(item.duration - seconds) : 0);
      const versions = (Array.isArray(list) ? list : [])
        .filter(item => item && !item.instrumental && alike(short(item.trackName), name) && alike(item.artistName, artist))
        .sort((a, b) => far(a) - far(b));
      for (const { id, duration, syncedLyrics, plainLyrics } of versions) {
        const found = { source: 'LRCLIB', id, seconds: duration || 0, lines: [] };
        if (syncedLyrics) try { return { ...found, lines: parseLrc(syncedLyrics, found.seconds * 1000) }; } catch { /* sin un solo tiempo legible: la siguiente versión */ }
        const text = String(plainLyrics || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        if (!untimed && text.length > 1) untimed = { ...found, text };
      }
    }
    return untimed;
  } finally { clearTimeout(timer); }
}
