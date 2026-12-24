/**
 * @file MelodyFit.js
 * @description Pone la melodía escrita de una canción encima de los compases de la banda. La melodía lleva los tiempos
 * de la grabación; la banda, los de la hoja de acordes. Se emparejan línea a línea por sus sílabas (casi siempre hay una
 * nota por sílaba) y por lo que duran, y después se busca el punto exacto en que las notas caen en el pulso y en el
 * acorde que suena. Si no casan bien, se dice: es preferible no tener notas a tenerlas mal.
 */
import { countSyllables } from '../playalong/PlayAlongModel.js';
import { mod12, parseChord } from '../tools/chord/ChordTheory.js';

/** En las hojas, la primera palabra se escribe justo en el acorde; al cantar, de media, entra algo más de medio pulso después. */
const USUAL = .6;
const median = list => { const sorted = [...list].sort((a, b) => a - b); return sorted[sorted.length >> 1] ?? 0; };

/** Las líneas cantadas de la hoja: dónde empieza cada una, en pulsos, y cuántas sílabas tiene. */
function sungLines(model) {
  const { cellsPerBar, cellsPerBeat } = model.meter;
  return model.lyricLines.map(({ startBar, endBar, text }) => {
    const words = model.bars.slice(startBar, endBar).flatMap(bar => bar.lyrics.map(({ cell }) => (bar.index * cellsPerBar + cell) / cellsPerBeat));
    return { beat: words[0] ?? startBar * cellsPerBar / cellsPerBeat, end: endBar * cellsPerBar / cellsPerBeat, syllables: Math.max(1, countSyllables(text, model.english)) };
  });
}

/** Empareja líneas con notas consecutivas. @returns {{cost: number, starts: Array<[number, number]|null>}} para cada línea, su primera nota y la que sigue a la última */
function pair(lines, notes, beatMs) {
  const L = lines.length; const N = notes.length; const at = notes.map(({ startTime }) => startTime); const ends = notes.map(({ startTime, duration }) => startTime + duration);
  const gap = notes.map((_, i) => (i ? at[i] - ends[i - 1] : 2000)); const phraseAt = gap.flatMap((space, i) => (space > 380 ? [i] : []));
  // best[j]: lo menos que cuesta tener colocadas las líneas de antes y que la siguiente empiece en la nota j.
  let best = new Float64Array(N + 1).fill(Infinity); best[0] = 0; const back = [];
  const skipNotes = row => { // Frases que canta la grabación y la hoja no trae.
    const from = new Int32Array(N + 1).fill(-1);
    for (let k = 0; k < phraseAt.length; k += 1) { const j = phraseAt[k]; const to = phraseAt[k + 1] ?? N; const cost = row[j] + .75 + (to - j) * .012; if (cost < row[to]) { row[to] = cost; from[to] = j; } }
    return from;
  };
  let skipped = skipNotes(best);
  for (let i = 0; i < L; i += 1) {
    const { syllables, beat } = lines[i]; const until = lines[i + 1]?.beat ?? null; const next = new Float64Array(N + 1).fill(Infinity); const trace = new Int32Array(N + 1).fill(-1);
    const low = Math.max(1, Math.floor(syllables * .45)); const high = Math.ceil(syllables * 2) + 2;
    for (let j = 0; j <= N; j += 1) {
      if (best[j] === Infinity) continue;
      const without = best[j] + 1.05; if (without < next[j]) { next[j] = without; trace[j] = j; }
      if (j === N) continue;
      const entry = best[j] - Math.min(600, Math.max(0, gap[j])) / 600 * .3; let inner = 0;
      for (let n = 1; n <= high && j + n <= N; n += 1) {
        if (n > 1 && gap[j + n - 1] > 900) inner += .45;
        if (n < low) continue;
        const to = j + n; let cost = entry + inner + Math.abs(n - syllables) / Math.max(4, syllables) * 1.15;
        if (to < N && until !== null) { const wanted = until - beat; const real = (at[to] - at[j]) / beatMs; cost += Math.min(1.2, Math.abs(real - wanted) / Math.max(4, wanted) * 1.6); }
        if (cost < next[to]) { next[to] = cost; trace[to] = j; }
      }
    }
    back.push({ trace, skipped }); best = next; skipped = skipNotes(best);
  }
  // Las notas que sobran al final cuentan como una frase sin letra.
  let last = N; let cost = best[N];
  for (let j = 0; j <= N; j += 1) { const total = best[j] + (N - j) * .02 + (j < N ? .6 : 0); if (total < cost) { cost = total; last = j; } }
  const starts = Array(L).fill(null); let j = last;
  for (let i = L - 1; i >= 0; i -= 1) {
    let hops = 0; const jumps = i === L - 1 ? skipped : back[i + 1].skipped; while (jumps[j] >= 0 && back[i].trace[j] < 0 && hops < N) { j = jumps[j]; hops += 1; }
    // Una casilla puede venir de saltarse una frase, aunque también tenga su propio camino: se sigue el que la hizo más barata.
    const from = back[i].trace[j]; if (from < 0) return null;
    if (from !== j) starts[i] = [from, j]; j = from;
  }
  return { cost, starts };
}

/** Acorde que suena en cada pulso, como conjunto de notas. */
function harmony(model) {
  const { cellsPerBar, cellsPerBeat, beatsPerBar } = model.meter; const spans = [];
  for (const bar of model.bars) for (const { chord, startCell, endCell } of bar.slots) spans.push({ from: (bar.index * cellsPerBar + startCell) / cellsPerBeat, to: (bar.index * cellsPerBar + endCell) / cellsPerBeat, notes: new Set(parseChord(chord)?.pitches || []) });
  return { at(beat) { const guess = Math.floor(beat / beatsPerBar); let low = 0; let high = spans.length; while (low < high) { const mid = (low + high) >> 1; if (spans[mid].from <= beat) low = mid + 1; else high = mid; } return spans[Math.max(0, low - 1)]?.notes || null; } };
}

/** Cuánto pega la melodía con los acordes y con el pulso si se mueve `shift` pulsos. De 0 a 1. */
function agreement(placed, chords, { shift = 0, semitones = 0 }) {
  let fit = 0; let total = 0; let pulse = 0; let count = 0;
  for (const { beat, beats, midi } of placed) {
    const weight = Math.min(2, beats); const start = beat + shift; const notes = chords.at(start + Math.min(.2, beats / 3));
    if (notes?.size) { total += weight; if (notes.has(mod12(midi + semitones))) fit += weight; }
    const phase = start - Math.round(start * 4) / 4; const quarter = ((Math.round(start * 4) % 4) + 4) % 4; count += 1; pulse += (1 - Math.min(1, Math.abs(phase) * 8)) * [1, .35, .75, .35][quarter];
  }
  return { chords: total ? fit / total : 0, pulse: count ? pulse / count : 0 };
}

/**
 * @param {Array<{startTime: number, duration: number, midi: number}>} melody con los tiempos de la grabación, en milisegundos
 * @param {object} model la rejilla de la banda (buildPlayAlong)
 * @returns {{notes: object[], lines: Map<number, object>, semitones: number, tempo: number, quality: {lines: number, chords: number, lift: number, pulse: number}}|null}
 *   las notas con los tiempos de la banda; `lines`, las líneas de la hoja que las cantan, con los suyos; `tempo`, el de la grabación
 */
export function fitMelody(melody, model) {
  const notes = melody.filter(({ isInterlude, duration }) => !isInterlude && duration > 0).sort((a, b) => a.startTime - b.startTime); const lines = model ? sungLines(model) : [];
  if (notes.length < 24 || lines.length < 4) return null;
  const nominal = 60000 / model.tempo; let found = null;
  // El tempo de la hoja está redondeado, y a veces es el doble o la mitad del de la grabación.
  for (const ratio of [1, .97, 1.03, .94, 1.06, .5, 2]) { const paired = pair(lines, notes, nominal * ratio); if (paired && (!found || paired.cost < found.cost - .4)) found = { ...paired, ratio }; }
  if (!found) return null;
  const matched = found.starts.flatMap((span, i) => (span ? [{ line: i, from: span[0], to: span[1] }] : [])); const good = matched.filter(({ line, from, to }) => { const n = to - from; return n >= lines[line].syllables * .6 && n <= lines[line].syllables * 1.6; });
  if (good.length < 4) return null;

  // El tempo de verdad, por lo que tarda la grabación de una línea a otra.
  const slopes = []; for (let i = 0; i + 1 < good.length; i += 1) for (const k of [i + 1, i + 3]) { const b = good[k]; if (!b) continue; const beats = lines[b.line].beat - lines[good[i].line].beat; if (beats >= 4 && b.line - good[i].line <= 5) slopes.push((notes[b.from].startTime - notes[good[i].from].startTime) / beats); }
  const guess = median(slopes); if (!(guess > 200 && guess < 1500)) return null;
  const beatMs = tempoOf(notes, guess);

  // Cada línea, a pulsos enteros de la anterior: así ninguna nota pierde su sitio dentro del pulso.
  const offsets = good.map(({ line, from }) => lines[line].beat - notes[from].startTime / beatMs); const turns = offsets.map(value => value * 2 * Math.PI);
  const base = Math.atan2(turns.reduce((sum, a) => sum + Math.sin(a), 0), turns.reduce((sum, a) => sum + Math.cos(a), 0)) / (2 * Math.PI);
  const hops = steady(offsets.map(value => value - base), good.map(({ line }) => line)); const hopOf = new Map(good.map(({ line }, i) => [line, hops[i]])); let hop = hops[0];
  const placed = matched.flatMap(({ from, to }, i) => notes.slice(from, to).map(note => ({ note, beat: note.startTime / beatMs + base + (hop = hopOf.get(matched[i].line) ?? hop), beats: note.duration / beatMs, midi: note.midi })));

  // El último ajuste, de oído: la fracción de pulso y el tono en que mejor suena.
  const chords = harmony(model); let best = null; const everyShift = [];
  for (let shift = -1.5; shift <= 1.5; shift += .125) { for (const semitones of [0, 1, 2, 3, 4, 5, 6, -1, -2, -3, -4, -5]) { const { chords: fit, pulse } = agreement(placed, chords, { shift, semitones }); const score = fit + pulse * .4 - (semitones ? .08 : 0) - ((shift - USUAL) / .8) ** 2 * .05; if (!best || score > best.score) best = { shift, semitones, score, fit, pulse }; } }
  for (const away of [-8, -6, -5, -3, 3, 5, 6, 8]) everyShift.push(agreement(placed, chords, { shift: best.shift + away, semitones: best.semitones }).chords);
  const bandBeat = 60000 / model.tempo; const out = []; const ownerOf = new Map(matched.flatMap(({ line, from, to }) => notes.slice(from, to).map(note => [note, line]))); const byLine = new Map();
  for (const { note, beat, beats } of placed) { const startTime = Math.round((beat + best.shift) * bandBeat); if (startTime < 0) continue; const before = out.at(-1); if (before && before.startTime + before.duration > startTime) before.duration = Math.max(40, startTime - before.startTime); if (before && startTime <= before.startTime) continue; const made = { ...note, startTime, duration: Math.max(60, Math.round(beats * bandBeat)), midi: note.midi + best.semitones }; out.push(made); const line = ownerOf.get(note); if (!byLine.has(line)) byLine.set(line, []); byLine.get(line).push(made); }
  const sung = new Map([...byLine].map(([line, own]) => [line, placeLine(model.lyricLines[line].text, own)]));
  return { notes: out, lines: sung, semitones: best.semitones, tempo: 60000 / beatMs, quality: { lines: good.length / lines.length, used: placed.length / notes.length, chords: best.fit, lift: best.fit - everyShift.reduce((a, b) => a + b, 0) / everyShift.length, pulse: best.pulse, shift: best.shift } };
}

/**
 * El desfase de cada línea en pulsos enteros. La grabación y la hoja van juntas casi siempre: solo se cambia de desfase
 * si varias líneas seguidas lo piden, que es lo que pasa cuando a una de las dos le falta o le sobra un trozo.
 */
function steady(offsets) {
  const choices = [...new Set(offsets.map(Math.round))]; let row = choices.map(choice => miss(offsets[0], choice)); const back = [];
  for (let i = 1; i < offsets.length; i += 1) {
    const top = row.indexOf(Math.min(...row)); const from = choices.map((_, c) => (row[c] <= row[top] + 1.9 ? c : top)); back.push(from);
    row = choices.map((choice, c) => (from[c] === c ? row[c] : row[top] + 1.9) + miss(offsets[i], choice));
  }
  let c = row.indexOf(Math.min(...row)); const path = [choices[c]]; for (let i = back.length - 1; i >= 0; i -= 1) { c = back[i][c]; path.unshift(choices[c]); }
  return path;
}
const miss = (offset, choice) => Math.min(1.6, Math.abs(offset - choice) * .6);

/** El pulso exacto cerca de `guess`: el que hace caer más notas en su sitio. */
function tempoOf(notes, guess) {
  const times = notes.map(({ startTime }) => startTime); let best = { beatMs: guess, score: -1 };
  for (let k = -40; k <= 40; k += 1) {
    const beatMs = guess * (1 + k * .001); let x = 0; let y = 0;
    for (const time of times) { const turn = time / beatMs * 4 * 2 * Math.PI; x += Math.cos(turn); y += Math.sin(turn); }
    const score = Math.hypot(x, y) / times.length - Math.abs(k) * .002; if (score > best.score) best = { beatMs, score };
  }
  return best.beatMs;
}


/**
 * Escribe la letra de una línea en sus notas: a cada nota, la palabra (o las palabras) que empieza en ella. Lo escrito,
 * seguido, es la línea entera, así que la letra se puede encender nota a nota sin perder nada.
 * @returns {Array<{text: string, time: number}>} cuándo empieza cada palabra
 */
function spell(notes, text) {
  const words = text.trim().split(/\s+/); const weights = words.map(word => Math.max(1, countSyllables(word))); const total = weights.reduce((a, b) => a + b, 0); const N = notes.length; const M = words.length;
  notes.forEach(note => { note.text = ''; }); let before = 0; let last = -1;
  return words.map((word, k) => {
    const share = Math.round(before / total * N); before += weights[k];
    // Una nota para cada palabra mientras haya bastantes; si no, varias palabras comparten nota.
    last = k === 0 ? 0 : N >= M ? Math.max(last + 1, Math.min(N - (M - k), share)) : Math.min(N - 1, Math.max(last, share));
    notes[last].text += word + (k + 1 < M ? ' ' : ''); return { text: word, time: notes[last].startTime };
  });
}

const placeLine = (text, notes) => { const words = spell(notes, text); const end = notes.at(-1); return { text: text.trim(), startTime: notes[0].startTime, duration: end.startTime + end.duration - notes[0].startTime, words }; };

/**
 * Reparte la letra por la melodía: cada línea empieza en su primera nota y cada nota dice su palabra.
 * @param {Array<{text: string, startTime?: number}>} lines la letra; `startTime`, si se sabe, en milisegundos de cualquier reloj
 * @param {Array<{startTime: number, duration: number}>} notes las de la melodía: se quedan con su texto
 * @returns {Array<{text: string, startTime: number, duration: number, words: Array<{text: string, time: number}>}>} las líneas que han encontrado sitio
 */
export function pairLines(lines, notes, beatMs) {
  const sung = lines.filter(({ text }) => String(text || '').trim()); if (!sung.length || !notes.length) return [];
  let beat = 0; const isTimed = sung.every(({ startTime }) => Number.isFinite(startTime));
  const shaped = sung.map(({ text, startTime }) => { const syllables = Math.max(1, countSyllables(text)); const line = { beat: isTimed ? startTime / beatMs : beat, syllables }; beat += Math.max(2, syllables / 1.1 + 1); return line; });
  const paired = pair(shaped, notes, beatMs); if (!paired) return [];
  return sung.flatMap(({ text }, i) => (paired.starts[i] ? [placeLine(text, notes.slice(...paired.starts[i]))] : []));
}

/**
 * Lo mismo con una letra que ya lleva sus tiempos: a cada línea, las notas que suenan mientras dura.
 * @returns {object[]} las notas, con la palabra que se canta en cada una
 */
export function spellNotes(notes, lines) {
  const out = notes.map(note => ({ ...note }));
  for (const { text, startTime, duration } of lines) { const own = out.filter(note => note.startTime >= startTime - 40 && note.startTime < startTime + duration); if (own.length && String(text || '').trim()) spell(own, text); }
  return out;
}

/** Si la colocación es de fiar: casi todas las líneas han encontrado sus notas, y las notas no se dan de tortas con los acordes. */
export const isGoodFit = fit => Boolean(fit) && fit.quality.lines >= .7 && fit.quality.used >= .7 && fit.quality.chords >= .42;

/**
 * Pone la melodía escrita a la hora de una grabación en la que se ha escuchado la voz. Solo vale si es la misma versión:
 * a algún desfase, la mayor parte de lo que se oye tiene que ser lo que está escrito.
 * @param {object[]} [written] @param {object[]} [heard] notas que se oyen en la voz, en milisegundos
 * @returns {object[]|null}
 */
export function followVoice(written, heard) {
  const notes = (written || []).filter(({ isInterlude }) => !isInterlude); const voice = (heard || []).filter(({ duration }) => duration > 90); if (notes.length < 24 || voice.length < 24) return null;
  const STEP = 50; const size = Math.ceil(Math.max(...voice.map(({ startTime, duration }) => startTime + duration), ...notes.map(({ startTime, duration }) => startTime + duration)) / STEP) + 1;
  const chart = new Int8Array(size).fill(-1); for (const { startTime, duration, midi } of voice) chart.fill(mod12(Math.round(midi)), Math.round(startTime / STEP), Math.round((startTime + duration) / STEP));
  const spans = notes.map(({ startTime, duration, midi }) => [Math.round(startTime / STEP), Math.max(1, Math.round(duration / STEP)), mod12(midi)]); const total = spans.reduce((sum, [, length]) => sum + length, 0); let best = { hits: 0, offset: 0 };
  for (let offset = -400; offset <= 400; offset += 1) { let hits = 0; for (const [from, length, pitch] of spans) for (let i = Math.max(0, from + offset); i < from + offset + length && i < size; i += 1) if (chart[i] === pitch) hits += 1; if (hits > best.hits) best = { hits, offset }; }
  return best.hits / total < .5 ? null : notes.map(note => ({ ...note, startTime: note.startTime + best.offset * STEP })).filter(({ startTime }) => startTime >= 0);
}
