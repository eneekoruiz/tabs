/** Cómo se cuentan y se miden los repertorios en palabras. */
import { setlistManager } from '../../data/SetlistManager.js';

/** «52 min», «1 h 10 min» o «3:45» si es una sola canción. */
export function inMinutes(seconds) {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
}

export const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;

/** Cuántas canciones tiene y cuánto dura, contando solo las que tienen duración. */
export function countAndTime(setlist) {
  const { totalCount, knownSeconds, unknownCount, knownCount } = setlistManager.getDurationSummary(setlist.id);
  if (!totalCount) return 'Sin canciones';
  const songs = `${totalCount} ${totalCount === 1 ? 'canción' : 'canciones'}`;
  if (!knownCount) return songs;
  return `${songs}, ${unknownCount ? 'más de ' : ''}${inMinutes(knownSeconds)}`;
}
