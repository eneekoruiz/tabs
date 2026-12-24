/** Lo aprendido de cada pieza, en este dispositivo. */
const KEY = 'piano_progress_v1'; const MAX = 80;
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

export const progressOf = id => read()[id] || null;
/** Las últimas, la más reciente primero. */
export const recentPieces = (limit = 3) => Object.values(read()).filter(piece => piece.place).sort((a, b) => b.when - a.when).slice(0, limit);

/** @param {object} piece @param {object} place cómo volver a abrirla; null si salió de un archivo @param {object} data */
export function saveProgress(piece, place, data) {
  const all = read();
  all[piece.id] = { ...all[piece.id], ...data, kind: piece.kind, title: piece.title, artist: piece.artist, place, when: Date.now() };
  const kept = Object.entries(all).sort(([, a], [, b]) => b.when - a.when).slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* sin sitio: dura lo que la visita */ }
}
