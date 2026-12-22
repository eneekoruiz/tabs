// Ritmo real de una canción a partir de su letra sincronizada (formato LRC, p. ej. de
// LRCLIB): cuántos pulsos dura cada línea cantada de la hoja en la grabación y a cuántas
// sílabas por pulso se canta. Lo usan el script que prepara el catálogo y la app con
// canciones importadas. Solo devuelve números.
import { buildPlayAlong, countSyllables } from './PlayAlongModel.js';

const norm = text => (String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9']+/g) || []).map(w => w.replace(/'/g, ''));
const median = list => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
export const parseLrc = text => String(text).split('\n')
  .map(line => line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/)).filter(Boolean)
  .map(m => ({ t: Number(m[1]) * 60 + Number(m[2]), words: norm(m[3]) }));

// Cada palabra de la grabación con su instante aproximado: el de su línea más su parte
// proporcional de lo que se tarda en cantar la línea (no del silencio que la sigue).
function timedWords(lrcLines) {
  const list = [];
  lrcLines.forEach((line, k) => {
    const next = lrcLines[k + 1]?.t ?? line.t + 4;
    const sung = Math.min(next - line.t, line.words.length * 0.42 + 0.3);
    line.words.forEach((word, i) => list.push({ word, t: line.t + (i / line.words.length) * sung }));
  });
  return list;
}

// Alineamiento palabra a palabra (subsecuencia común más larga): no depende de cómo
// corte las líneas cada fuente ni de que la hoja se salte estrofas.
function alignWords(sheetWords, recWords) {
  const n = sheetWords.length, m = recWords.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) {
    dp[i][j] = sheetWords[i] === recWords[j].word ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const pairs = new Array(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (sheetWords[i] === recWords[j].word) { pairs[i] = j; i += 1; j += 1; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i += 1; else j += 1;
  }
  return pairs;
}

export function measureTiming(song, recording) {
  const model = buildPlayAlong(song);
  const { english } = model;
  const recWords = timedWords(parseLrc(recording.synced).filter(l => l.words.length));
  if (recWords.length < 8) return { usable: 0 };
  const sheet = model.lyricLines.map(line => ({ ...line, words: norm(line.text) }));
  const flat = [];
  sheet.forEach((line, i) => line.words.forEach((word, k) => flat.push({ word, line: i, k })));
  const pairs = alignWords(flat.map(w => w.word), recWords);
  // Inicio de cada línea: su primera palabra emparejada (entre las dos primeras), y
  // cuántas de sus palabras se encontraron.
  const starts = sheet.map(() => null);
  const found = sheet.map(() => 0);
  const firstRec = sheet.map(() => null);
  flat.forEach((w, idx) => {
    if (pairs[idx] < 0) return;
    found[w.line] += 1;
    if (firstRec[w.line] === null && w.k <= 1) { firstRec[w.line] = pairs[idx]; starts[w.line] = recWords[pairs[idx]].t - w.k * 0.3; }
  });
  const raw = sheet.map((line, i) => {
    const next = i + 1;
    if (next >= sheet.length || starts[i] === null || starts[next] === null) return null;
    if (found[i] < Math.max(2, line.words.length * 0.6)) return null;
    // Entre una línea y la siguiente no puede haber letra de la grabación que la hoja
    // no tenga (una estrofa saltada): el salto de palabras debe parecerse a la línea.
    const gap = firstRec[next] - firstRec[i];
    if (gap < line.words.length * 0.6 || gap > line.words.length * 1.5 + 1) return null;
    return (starts[next] - starts[i]) * model.tempo / 60;
  });
  const syllables = sheet.map(line => countSyllables(line.text, english));
  // Líneas a las que sigue un trozo instrumental: lo que pasa hasta la siguiente no es solo cantar.
  const played = sheet.map((line, i) => i + 1 < sheet.length && sheet[i + 1].startBar > line.endBar);
  const rates = raw.map((beats, i) => (beats > 0 && !played[i] ? syllables[i] / beats : null)).filter(Boolean);
  const spb = median(rates);
  if (!spb || rates.length < 3) return { usable: rates.length };
  // Una línea que dura mucho más de lo que se tarda en cantarla esconde un solo o un
  // silencio que la hoja no recoge: esa línea se queda con la estimación.
  const breaks = {};
  const lines = raw.map((beats, i) => {
    if (!(beats > 0)) return null;
    if (played[i]) { breaks[i] = Math.max(1, Math.round(beats - syllables[i] / spb)); return null; }
    const expected = syllables[i] / spb;
    if (beats > expected * 2.6 || beats < expected * 0.38) return null;
    return Math.round(beats * 4) / 4;
  });
  // Cuánto suena antes de cantar, si la hoja empieza por donde empieza la grabación.
  const lead = starts[0] !== null && firstRec[0] <= 3 ? Math.round(starts[0] * model.tempo / 60) : null;
  return {
    usable: lines.filter(x => x !== null).length, spb: Math.round(spb * 100) / 100, lines, lead, breaks,
    lineCount: sheet.length, tempo: model.tempo, recording: Math.round(recording.duration || 0),
  };
}

/** Forma que consume buildPlayAlong({ timing }). */
export function toTiming(measured) {
  return measured?.spb ? {
    syllablesPerBeat: measured.spb, lineBeats: measured.lines, leadBeats: measured.lead ?? null, breakBeats: measured.breaks || {},
    lineCount: measured.lineCount, tempo: measured.tempo,
  } : null;
}

/**
 * Qué parte de la letra de una hoja aparece, en orden, en la letra de la grabación
 * (0–100). Sirve para detectar hojas con versos inventados o de otra canción.
 */
export function lyricsMatch(song, syncedOrPlain) {
  const sheet = buildPlayAlong(song).lyricLines.flatMap(line => norm(line.text));
  const recording = norm(String(syncedOrPlain).replace(/\[[^\]]*\]/g, ' '));
  if (sheet.length < 6 || recording.length < 10) return null;
  let row = new Uint16Array(recording.length + 1);
  for (const word of sheet) {
    const next = new Uint16Array(recording.length + 1);
    for (let j = 1; j <= recording.length; j += 1) next[j] = word === recording[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
    row = next;
  }
  return Math.round((row[recording.length] / sheet.length) * 100);
}
