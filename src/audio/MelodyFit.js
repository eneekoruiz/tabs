/**
 * @file MelodyFit.js
 * @description Pone la melodía escrita de una canción encima de los compases de la banda. La melodía lleva los tiempos
 * de la grabación; la banda, los de la hoja de acordes. Se emparejan línea a línea por sus sílabas (casi siempre hay una
 * nota por sílaba) y por lo que duran, y después se busca el punto exacto en que las notas caen en el pulso y en el
 * acorde que suena. Si no casan bien, se dice: es preferible no tener notas a tenerlas mal.
 */
import { countSyllables, looksEnglish } from '../playalong/PlayAlongModel.js';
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

/** Lo que cuesta cada cosa que no cuadra. Ajustado midiendo dónde caen las líneas de casi quinientas canciones. */
const COST = { skipLine: .8, skipNotes: .55, perNote: .012, entry: .3, inner: .45, weight: 1.1, cap: 1.4, look: 3 };

/**
 * Coloca las líneas de una letra en una melodía. Cada línea se lleva tantas notas como sílabas, más o menos, y entre una
 * y otra pasa el tiempo que dice el reloj de la letra, salvo saltos, que cuestan: así una línea perdida no arrastra a las demás.
 * @param {Array<{time: number, syllables: number}>} lines con su momento en milisegundos, de cualquier reloj que corra igual
 * @param {{tol: Function, slope: Function, jump: number, prior?: Function|null}} rules `tol`, lo que puede moverse una línea sin
 *   que cueste; `slope`, cuánto más vale un punto; `jump`, lo que cuesta un salto; `prior`, lo que cuesta empezar a destiempo
 * @returns {{cost: number, starts: Array<[number, number]|null>}} para cada línea, su primera nota y la que sigue a la última
 */
function place(lines, notes, { tol, slope, jump, prior = null }) {
  const L = lines.length; const N = notes.length; const W = N + 1; const INF = 1e9; const { skipLine, skipNotes, perNote } = COST;
  const at = notes.map(note => note.startTime); const gap = notes.map((note, j) => (j ? at[j] - notes[j - 1].startTime - notes[j - 1].duration : 3000)); const isPhrase = gap.map(space => space > 380);
  const before = new Int32Array(W).fill(-1); let last = 0; for (let j = 1; j <= N; j += 1) { before[j] = last; if (j < N && isPhrase[j]) last = j; }
  const entry = gap.map(space => COST.entry * (1 - Math.min(600, Math.max(0, space)) / 600));
  // on[i, j]: lo menos que cuesta que la línea i empiece en la nota j. done[i, j]: tener resueltas las i primeras líneas y gastadas las j primeras notas.
  const on = new Float64Array(L * W).fill(INF); const cameFrom = new Int32Array(L * W).fill(-1); const endsAt = new Int32Array(L * W);
  const done = new Float64Array((L + 1) * W).fill(INF); const doneBy = new Int32Array((L + 1) * W).fill(-1); // -2: línea que no se canta; -3: frase sin letra; si no, la línea y la nota de `on`
  const skipPhrases = row => { for (let j = 1; j <= N; j += 1) if (j === N || isPhrase[j]) { const cost = done[row + before[j]] + skipNotes + perNote * (j - before[j]); if (cost < done[row + j]) { done[row + j] = cost; doneBy[row + j] = -3; } } };
  const isFirst = state => { for (let r = state; ;) { const by = doneBy[r]; if (by === -1) return r === 0; if (by === -2) r -= W; else if (by === -3) r = r - r % W + before[r % W]; else return false; } };
  done[0] = 0; skipPhrases(0);
  for (let i = 0; i < L; i += 1) {
    const row = i * W; const next = row + W; const { syllables, time } = lines[i]; const high = Math.ceil(syllables * 2.2) + 3;
    for (let j = 0; j < N; j += 1) if (done[row + j] < INF) { const cost = done[row + j] + entry[j] + (isFirst(row + j) ? prior?.(at[j] - time) || 0 : jump); if (cost < on[row + j]) { on[row + j] = cost; cameFrom[row + j] = -2; } }
    const ahead = []; for (let r = 1; r <= COST.look && i + r < L; r += 1) { const wait = lines[i + r].time - time; const free = tol(wait); const unit = slope(wait); ahead.push({ row: (i + r) * W, wait, free, unit, wide: free + (jump - .1) * unit, skipped: (r - 1) * skipLine }); }
    const far = Math.max(-1, ...ahead.map(({ wait, wide }) => wait + wide));
    for (let j = 0; j < N; j += 1) {
      const here = on[row + j]; if (here >= INF) continue; let inner = 0; let cut = INF; let cutAt = -1;
      for (let e = j + 1; e <= Math.min(N, j + 90); e += 1) {
        const n = e - j; if (n > 1 && gap[e - 1] > 900) inner += COST.inner; const own = Math.min(COST.cap, Math.abs(n - syllables) / Math.max(4, syllables) * COST.weight) + inner;
        if (n <= high && here + own < done[next + e]) { done[next + e] = here + own; doneBy[next + e] = row + j; }
        if (e === N) break;
        const elapsed = at[e] - at[j]; const short = cut + perNote * e;
        for (const { row: to, wait, free, unit, wide, skipped } of ahead) { const off = Math.abs(elapsed - wait); if (off > wide) continue; const cost = here + Math.min(own, short) + skipped + entry[e] + (off <= free ? off / free * .08 : .08 + (off - free) / unit); if (cost < on[to + e]) { on[to + e] = cost; cameFrom[to + e] = row + j; endsAt[to + e] = short < own ? cutAt : e; } }
        if (isPhrase[e] && own + skipNotes - perNote * e < cut) { cut = own + skipNotes - perNote * e; cutAt = e; }
        if (elapsed > far && n > high) break;
      }
    }
    for (let j = 0; j <= N; j += 1) if (done[row + j] + skipLine < done[next + j]) { done[next + j] = done[row + j] + skipLine; doneBy[next + j] = -2; }
    skipPhrases(next);
  }
  // Las notas que sobran al final cuentan como una frase sin letra.
  const tail = L * W; let state = tail + N; let cost = done[state]; for (let j = 0; j < N; j += 1) { const total = done[tail + j] + .4 + (N - j) * perNote; if (total < cost) { cost = total; state = tail + j; } }
  const starts = Array(L).fill(null); let end = -1;
  for (let steps = 0; steps < 4 * (L + N); steps += 1) {
    if (end >= 0) { const j = state % W; starts[(state - j) / W] = [j, end]; const from = cameFrom[state]; end = from === -2 ? -1 : endsAt[state]; if (from !== -2) state = from; continue; }
    const by = doneBy[state]; if (by === -1) break; if (by === -2) state -= W; else if (by === -3) state = state - state % W + before[state % W]; else { end = state % W; state = by; }
  }
  return { cost, starts };
}

/** Con el reloj de una hoja, que va en pulsos: el tempo escrito puede ser el doble o la mitad del de la grabación, y casi nunca es exacto. */
function placeByBeats(lines, notes, nominal, { loose = 1, prior = null } = {}) {
  const run = beatMs => ({ ...place(lines.map(({ beat, syllables }) => ({ time: beat * beatMs, syllables })), notes, { tol: wait => (beatMs + wait * .1) * loose, slope: wait => (beatMs + wait * .1) * loose, jump: 1.8, prior }), beatMs });
  let best = null; for (const ratio of [1, .5, 2]) { const found = run(nominal * ratio); if (!best || found.cost < best.cost - .4) best = found; }
  const placed = best.starts.flatMap((span, i) => (span ? [[lines[i].beat, notes[span[0]].startTime]] : [])); const slopes = placed.flatMap(([beat, time], i) => [2, 4, 6].flatMap(k => (placed[i + k] && placed[i + k][0] - beat >= 8 ? [(placed[i + k][1] - time) / (placed[i + k][0] - beat)] : [])));
  const real = slopes.length > 6 ? median(slopes) : best.beatMs; const change = Math.abs(real / best.beatMs - 1); if (change > .004 && change < .25) { const found = run(real); if (found.cost < best.cost) best = found; }
  return best;
}
/** Una hoja que trae su introducción empieza a la vez que la grabación; a otra se le ha puesto una entrada cualquiera. */
const sameClock = model => (model.entryBars ? null : off => Math.min(2, Math.max(0, Math.abs(off) - 1500) / 1500));

const plain = text => String(text).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * Cuándo se canta cada línea de la hoja, según otra copia de la letra que sí trae sus tiempos.
 * @param {Array<{text: string}>} lines @param {Array<{text: string, startTime: number}>} timed
 * @returns {Array<number|null>} milisegundos de la grabación
 */
export function timesFrom(lines, timed) {
  const list = rows => rows.flatMap(({ text, startTime }, l) => { const all = String(text || '').split(/\s+/).map(plain).filter(Boolean); return all.map((word, k) => ({ word, l, k, share: k / all.length, startTime })); });
  const a = list(lines); const b = list(timed); const W = b.length + 1; const t = new Uint16Array((a.length + 1) * W);
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) t[i * W + j] = a[i].word === b[j].word ? t[(i + 1) * W + j + 1] + 1 : Math.max(t[(i + 1) * W + j], t[i * W + j + 1]);
  const out = Array(lines.length).fill(null); const hits = Array(lines.length).fill(0); const size = lines.map(() => 0); a.forEach(({ l }) => { size[l] += 1; });
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i].word === b[j].word && t[i * W + j] === t[(i + 1) * W + j + 1] + 1) { const { l, k } = a[i]; hits[l] += 1; if (k === 0 || out[l] === null) { const until = timed[b[j].l + 1]?.startTime ?? b[j].startTime + 4000; out[l] = b[j].startTime + Math.min(6000, until - b[j].startTime) * b[j].share * .8 - k * 250; } i += 1; j += 1; }
    else if (t[(i + 1) * W + j] >= t[i * W + j + 1]) i += 1; else j += 1;
  }
  return out.map((time, l) => (hits[l] >= Math.max(1, size[l] * .5) ? time : null));
}
/** Coloca las líneas de la hoja por los tiempos de otra copia de la letra. Las que no están en ella se quedan sin sitio. */
function placeByText(lines, notes, texts, timed) {
  const times = timesFrom(texts, timed); const known = lines.flatMap(({ syllables }, i) => (times[i] === null ? [] : [{ i, time: times[i], syllables }])); if (known.length < Math.max(4, lines.length * .5)) return null;
  const { starts, cost } = place(known, notes, { ...CLOSE, prior: null }); const all = Array(lines.length).fill(null); known.forEach(({ i }, k) => { all[i] = starts[k]; }); return { starts: all, cost };
}
/** Tiempos de la propia grabación, con el error de quien los ha puesto a mano. */
const CLOSE = { tol: () => 220, slope: () => 350, jump: 2.5 };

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
 * @param {Array<{text: string, startTime: number}>|null} [timed] la letra con los tiempos de la grabación, si se tiene
 * @returns {{notes: object[], lines: Map<number, object>, semitones: number, tempo: number, quality: {lines: number, chords: number, lift: number, pulse: number}}|null}
 *   las notas con los tiempos de la banda; `lines`, las líneas de la hoja que las cantan, con los suyos; `tempo`, el de la grabación
 */
export function fitMelody(melody, model, timed = null) {
  const notes = melody.filter(({ isInterlude, duration }) => !isInterlude && duration > 0).sort((a, b) => a.startTime - b.startTime); const lines = model ? sungLines(model) : [];
  if (notes.length < 24 || lines.length < 4) return null;
  const found = (timed?.length && placeByText(lines, notes, model.lyricLines, timed)) || placeByBeats(lines, notes, 60000 / model.tempo, { loose: model.exact ? 1 : 2, prior: sameClock(model) });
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
  const sung = new Map([...byLine].map(([line, own]) => [line, placeLine(model.lyricLines[line].text, own, model.english)]));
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
 * Escribe la letra de una línea en sus notas: a cada nota, la palabra (o las palabras) que empieza en ella. Cada palabra se
 * lleva tantas notas como sílabas, sin partirse por una pausa. Lo escrito, seguido, es la línea entera, así que la letra se
 * puede encender nota a nota sin perder nada.
 * @returns {Array<{text: string, time: number}>} cuándo empieza cada palabra
 */
function spell(notes, text, english = false) {
  const words = text.trim().split(/\s+/); const M = words.length; const N = notes.length; const size = words.map(word => Math.max(1, countSyllables(word, english))); const W = N + 1;
  const gap = notes.map(({ startTime }, j) => (j ? startTime - notes[j - 1].startTime - notes[j - 1].duration : 0)); const best = new Float64Array((M + 1) * W).fill(Infinity); const took = new Int32Array((M + 1) * W); best[0] = 0;
  for (let k = 0; k < M; k += 1) for (let j = 0; j <= N; j += 1) {
    const here = best[k * W + j]; if (here === Infinity) continue; let inner = 0;
    // Sin notas de sobra, una palabra comparte la de la anterior.
    for (let n = j ? 0 : 1; j + n <= N && n <= size[k] + 6; n += 1) { if (n > 1) inner += Math.min(1, Math.max(0, gap[j + n - 1] - 60) / 260) * .9; const cost = here + inner + (n ? Math.abs(n - size[k]) * (n < size[k] ? .7 : .55) : .5 + size[k] * .7); const to = (k + 1) * W + j + n; if (cost < best[to]) { best[to] = cost; took[to] = n; } }
  }
  notes.forEach(note => { note.text = ''; }); let left = N; while (best[M * W + left] === Infinity) left -= 1;
  const first = Array(M); for (let k = M; k > 0; k -= 1) { const n = took[k * W + left]; left -= n; first[k - 1] = n ? left : left - 1; }
  return words.map((word, k) => { const note = notes[first[k]]; note.text += word + (k + 1 < M ? ' ' : ''); return { text: word, time: note.startTime }; });
}

const placeLine = (text, notes, english) => { const words = spell(notes, text, english); const end = notes.at(-1); return { text: text.trim(), startTime: notes[0].startTime, duration: end.startTime + end.duration - notes[0].startTime, words }; };

/**
 * Reparte la letra por la melodía: cada línea empieza en su primera nota y cada nota dice su palabra.
 * @param {Array<{text: string, startTime?: number}>} lines la letra; `startTime`, si se sabe, en milisegundos
 * @param {Array<{startTime: number, duration: number}>} notes las de la melodía: se quedan con su texto
 * @param {{english?: boolean, sheet?: object|null}} [options] `sheet`: la hoja de la que salen las líneas, si los tiempos son los suyos y no los de la grabación
 * @returns {Array<{text: string, startTime: number, duration: number, words: Array<{text: string, time: number}>}>} las líneas que han encontrado sitio
 */
export function pairLines(lines, notes, beatMs, { english = looksEnglish(lines.map(({ text }) => text).join(' ')), sheet = null } = {}) {
  const sung = lines.filter(({ text }) => String(text || '').trim()); if (!sung.length || !notes.length) return [];
  let beat = 0; const isTimed = sung.every(({ startTime }) => Number.isFinite(startTime)); const syllablesOf = ({ text }) => Math.max(1, countSyllables(text, english));
  const { starts } = isTimed && !sheet ? place(sung.map(line => ({ time: line.startTime, syllables: syllablesOf(line) })), notes, CLOSE)
    : placeByBeats(sung.map(line => { const syllables = syllablesOf(line); const row = { beat: isTimed ? line.startTime / beatMs : beat, syllables }; beat += Math.max(2, syllables / 1.1 + 1); return row; }), notes, beatMs, { loose: 2, prior: isTimed ? sameClock(sheet) : null });
  return sung.flatMap(({ text }, i) => (starts[i] ? [placeLine(text, notes.slice(...starts[i]), english)] : []));
}

/**
 * Lo mismo con una letra que ya lleva sus tiempos: a cada línea, las notas que suenan mientras dura.
 * @returns {object[]} las notas, con la palabra que se canta en cada una
 */
export function spellNotes(notes, lines) {
  const out = notes.map(note => ({ ...note })); const english = looksEnglish(lines.map(({ text }) => text).join(' '));
  for (const { text, startTime, duration } of lines) { const own = out.filter(note => note.startTime >= startTime - 40 && note.startTime < startTime + duration); if (own.length && String(text || '').trim()) spell(own, text, english); }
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
