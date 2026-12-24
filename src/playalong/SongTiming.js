/**
 * @file SongTiming.js
 * @description Cuánto dura cada línea de una canción en su grabación, y lo que cada persona ha
 * corregido en ella. Lo comparten el Play Along y la banda del modo cantar, así las dos van igual.
 *
 * Muchas canciones de la biblioteca traen las medidas hechas, y las que traen la letra de internet se
 * miden con ella. Para las demás se mide una vez, con conexión, a partir de la letra sincronizada de
 * LRCLIB, y se guarda para tocar sin ella. Solo se guardan números, nunca la letra.
 */
import { buildPlayAlong } from './PlayAlongModel.js';
import { measureTiming, toTiming } from './RecordingTiming.js';

const CACHE_KEY = 'playalong_recording_timing_v1';
const PREFS_KEY = 'playalong_song_prefs_v1';
const MAX_CACHED = 200;

const songKey = song => `${song?.title || ''}|${song?.artist || ''}`.trim().toLowerCase();
const read = key => { try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { return {}; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* modo privado o sin espacio */ } };

/** Lo que se ajusta en una canción (tempo marcado, patrón) es de esa canción: las demás no cambian. */
export const songPrefs = song => read(PREFS_KEY)[songKey(song)] || {};
export function saveSongPrefs(song, partial) {
  const all = read(PREFS_KEY);
  all[songKey(song)] = { ...(all[songKey(song)] || {}), ...partial };
  write(PREFS_KEY, all);
}

export const storedTiming = song => song?.timing || read(CACHE_KEY)[songKey(song)] || null;
function saveTiming(song, timing) {
  const all = read(CACHE_KEY);
  delete all[songKey(song)];
  all[songKey(song)] = timing;
  for (const old of Object.keys(all).slice(0, Math.max(0, Object.keys(all).length - MAX_CACHED))) delete all[old];
  write(CACHE_KEY, all);
}

/** Una medida solo vale para la hoja con la que se hizo. */
export function usableTiming(song, timing = storedTiming(song)) {
  return timing && timing.lineCount === buildPlayAlong(song).lyricLines.length ? timing : null;
}

/** Mide la canción con su grabación y lo guarda. Sin conexión o sin letra sincronizada devuelve null. */
export async function fetchTiming(song, { timeoutMs = 7000 } = {}) {
  const { title, artist } = song || {};
  if (!title || !artist || globalThis.navigator?.onLine === false || typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://lrclib.net/api/get?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data?.syncedLyrics) return null;
    const timing = toTiming(measureTiming(song, { synced: data.syncedLyrics, duration: data.duration }));
    if (timing) saveTiming(song, timing);
    return timing;
  } catch { return null; } finally { clearTimeout(timer); }
}

/** La rejilla de compases de la canción con su tempo corregido y el ritmo de la grabación. */
export function measuredModel(song, { timing = storedTiming(song), tempo = songPrefs(song).tempo, ...options } = {}) {
  return buildPlayAlong(Number.isFinite(tempo) ? { ...song, tempo } : song, { ...options, timing: usableTiming(song, timing) });
}
