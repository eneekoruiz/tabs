/**
 * @file MelodyBand.js
 * @description Una banda hecha a la medida de una melodía escrita. La melodía trae los tiempos de la grabación, así que
 * de ella salen el pulso, los compases y dónde empieza cada frase; los acordes son los de la hoja de la canción, puestos
 * donde mejor le van a lo que se canta, o los del tono si la canción no tiene hoja. Así las notas que se ven, la letra y
 * la banda van siempre a la vez.
 */
import { countSyllables, parseMeter } from '../../playalong/PlayAlongModel.js';
import { mod12, parseChord } from '../../tools/chord/ChordTheory.js';
import { pairLines } from '../MelodyFit.js';

const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']; const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_KEYS = { major: new Set([1, 3, 5, 8, 10]), minor: new Set([0, 2, 3, 5, 7, 10]) };
const PROFILE = { major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] };
/** Cuánto se espera a la primera frase: lo justo para coger el tono y el pulso. */
const ENTRY_SECONDS = 4.5;

const correlate = (a, b, shift) => { const mean = list => list.reduce((sum, value) => sum + value, 0) / 12; const ma = mean(a); const mb = mean(b); let xy = 0; let xx = 0; let yy = 0; for (let i = 0; i < 12; i += 1) { const x = a[(i + shift) % 12] - ma; const y = b[i] - mb; xy += x * y; xx += x * x; yy += y * y; } return xx && yy ? xy / Math.sqrt(xx * yy) : 0; };

/** El tono en que está una melodía: la nota de llegada y si es mayor o menor. */
export function melodyKey(notes) {
  const heard = Array(12).fill(0); for (const { midi, duration } of notes) heard[mod12(midi)] += Math.min(1500, duration);
  let best = { tonic: 0, mode: 'major', score: -2 };
  for (const mode of ['major', 'minor']) for (let tonic = 0; tonic < 12; tonic += 1) { const score = correlate(heard, PROFILE[mode], tonic); if (score > best.score) best = { tonic, mode, score }; }
  return best;
}

/** Los acordes de un tono, con los nombres que se usan en él. */
function diatonic({ tonic, mode }) {
  const names = FLAT_KEYS[mode].has(tonic) ? FLATS : SHARPS; const steps = mode === 'minor' ? [[0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [7, ''], [8, ''], [10, '']] : [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [9, 'm']];
  return steps.map(([step, kind]) => names[mod12(tonic + step)] + kind);
}
/** Los pasos de un acorde a otro que más se tocan, por grados: con ellos la vuelta suena a canción. */
const COMMON = { major: ['0>5', '0>9', '0>7', '5>7', '5>0', '7>0', '7>9', '9>5', '9>2', '2>7', '4>9', '4>5'], minor: ['0>8', '0>5', '0>10', '8>3', '3>10', '10>0', '5>7', '7>0', '8>10', '5>0', '10>8'] };

/** El pulso: cuánto dura y en qué momento cae, mirando dónde empiezan las notas. */
function pulseOf(notes, sheetTempo) {
  const strength = beatMs => { let score = 0; let phase = 0; [[1, 1], [2, .55], [4, .3]].forEach(([split, weight]) => { let x = 0; let y = 0; let total = 0; for (const { startTime, duration } of notes) { const w = Math.min(2, duration / beatMs) + .25; const turn = startTime / beatMs * split * 2 * Math.PI; x += w * Math.cos(turn); y += w * Math.sin(turn); total += w; } score += Math.hypot(x, y) / total * weight; if (split === 1) phase = Math.atan2(y, x) / (2 * Math.PI) * beatMs; }); return { score, phase }; };
  let best = null; const look = (tempo, bonus) => { const beatMs = 60000 / tempo; const { score, phase } = strength(beatMs); if (!best || score + bonus > best.score) best = { score: score + bonus, beatMs, phase }; };
  if (sheetTempo) for (let k = -50; k <= 50; k += 1) look(sheetTempo * (1 + k * .0008), -Math.abs(k) * .002);
  // Sin tempo en la hoja, se busca en todo lo cantable, con preferencia por el centro.
  if (!sheetTempo || best.score < .35) for (let tempo = 62; tempo < 176; tempo *= 1.0012) look(tempo, -((Math.log2(tempo / 104)) ** 2) * .35 - (sheetTempo ? .25 : 0));
  return best;
}

/**
 * @param {Array<{startTime: number, duration: number, midi: number}>} melody en milisegundos de la grabación
 * @param {{model?: object|null, tempo?: number|null, timeSignature?: string|null, lines?: Array<{text: string, startTime?: number}>, linesFromSheet?: boolean}} [song]
 *   `model`: la rejilla de su hoja de acordes, si tiene; `lines`: la letra, con sus tiempos si se saben; `linesFromSheet`: esos tiempos son los de la hoja, no los de la grabación
 * @returns {{model: object, timeline: object, notes: object[], semitones: number}|null}
 */
export function bandFromMelody(melody, { model: sheet = null, tempo = null, timeSignature = null, lines = [], linesFromSheet = false } = {}) {
  const written = melody.filter(({ isInterlude, duration }) => !isInterlude && duration > 0).sort((a, b) => a.startTime - b.startTime); if (written.length < 8) return null;
  const meter = sheet?.meter || parseMeter(timeSignature); const N = meter.beatsPerBar; const { beatMs, phase } = pulseOf(written, sheet?.tempoKnown === false ? null : tempo || sheet?.tempo || null);

  // Los acordes de la hoja pueden estar en otro tono (para tocarlos con cejilla): se canta en el de la hoja.
  const played = Array(12).fill(0); const slots = sheet ? sheet.bars.flatMap(bar => bar.slots) : []; for (const { chord, startCell, endCell } of slots) for (const pitch of parseChord(chord)?.pitches || []) played[pitch] += endCell - startCell;
  const heard = Array(12).fill(0); for (const { midi, duration } of written) heard[mod12(midi)] += Math.min(1500, duration);
  let semitones = 0; if (slots.length) { const same = correlate(heard, played, 0); let top = same + .12; for (let shift = 1; shift < 12; shift += 1) { const fit = correlate(heard, played, shift); if (fit > top) { top = fit; semitones = shift > 6 ? 12 - shift : -shift; } } }

  const beats = written.map(note => ({ from: (note.startTime - phase) / beatMs, length: note.duration / beatMs, pitch: mod12(note.midi + semitones), note }));
  const key = melodyKey(written.map(note => ({ ...note, midi: note.midi + semitones }))); const scale = new Set((key.mode === 'minor' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map(step => mod12(step + key.tonic)));

  // Qué acordes hay y cuáles se siguen unos a otros.
  const follows = new Map(); const count = (a, b, weight = 1) => follows.set(`${a}>${b}`, (follows.get(`${a}>${b}`) || 0) + weight); const names = [];
  let changes = 0; let before = null;
  for (const { chord, held } of slots) { if (!parseChord(chord)) continue; if (!names.includes(chord)) names.push(chord); if (before && before !== chord) { count(before, chord); changes += 1; } if (!held) before = chord; }
  if (!names.length) { names.push(...diatonic(key)); for (const a of names) for (const b of names) { const degree = name => mod12(parseChord(name).rootPc - key.tonic); if (COMMON[key.mode].includes(`${degree(a)}>${degree(b)}`)) count(a, b); } changes = 8; }
  const specs = names.map(parseChord); const out = new Map(); for (const [pair, times] of follows) { const from = pair.slice(0, pair.indexOf('>')); out.set(from, (out.get(from) || 0) + times); }

  const unit = N % 2 ? N : N / 2; const perBar = N / unit; const firstBeat = Math.floor(beats[0].from / N) * N; const entry = Math.max(1, Math.round(ENTRY_SECONDS * 1000 / beatMs / N)) * N; const lastBeat = Math.max(...beats.map(({ from, length }) => from + length));
  const { cellsPerBar, cellsPerBeat } = meter; const grid = { beats, scale, N, unit, perBar, firstBeat, entry, lastBeat, meter };
  const { start, bars } = sheet && slots.length ? alongSheet(sheet, grid) : fromKey(names, specs, follows, out, grid);
  const notes = beats.map(({ from, note }) => ({ ...note, midi: note.midi + semitones, startTime: Math.round((from - start) * beatMs), duration: Math.round(note.duration) }));
  const lyricLines = lines.length ? pairLines(lines, notes, beatMs, { sheet: linesFromSheet ? sheet : null }) : []; const barMs = N * beatMs;
  const sections = sectionsOf(bars.length, notes, barMs, entry / N); bars.forEach(bar => { bar.section = sections.findIndex(({ endBar }) => bar.index < endBar); });
  const barOf = ms => Math.max(0, Math.min(bars.length - 1, Math.floor(ms / barMs)));
  const chords = [...new Set(bars.flatMap(bar => bar.slots.map(({ chord }) => chord)))];
  const model = {
    meter, tempo: 60000 / beatMs, tempoKnown: true, tempoSource: 'melody', barsPerChord: 1, exact: true, timed: true, english: false, fromMelody: true,
    bars, rows: Array.from({ length: Math.ceil(bars.length / 4) }, (_, i) => bars.slice(i * 4, i * 4 + 4).map(({ index }) => index)), sections, chords, colorOf: {},
    lyricLines: lyricLines.map(({ text, startTime, duration }) => ({ text, startBar: barOf(startTime), endBar: barOf(startTime + duration) + 1, chords: 1 })),
    totalCells: bars.length * cellsPerBar, cellSeconds: beatMs / 1000 / cellsPerBeat, durationSeconds: bars.length * barMs / 1000,
  };
  const spans = []; for (const bar of bars) for (const { chord, startCell, endCell } of bar.slots) { const time = (bar.index * cellsPerBar + startCell) / cellsPerBeat * beatMs; const duration = (endCell - startCell) / cellsPerBeat * beatMs; if (spans.at(-1)?.chord === chord) spans.at(-1).duration += duration; else spans.push({ time, duration, chord }); }
  return { model, notes, semitones, key, timeline: { beatMs, beatsPerBar: N, chords: spans, lyricLines, durationMs: bars.length * barMs, timingIsEstimated: false } };
}

/** Dónde empieza el primer compás si el fuerte cae en el pulso `down`. */
function firstBar({ firstBeat, N, beats, entry }, down) { let start = firstBeat + down - N; while (start + N <= beats[0].from) start += N; return start - entry; }

/** Sin hoja: el camino por los acordes del tono que mejor acompaña a la melodía. */
function fromKey(names, specs, follows, out, grid) {
  const { beats, scale, N, unit, perBar, lastBeat, meter } = grid; let best = null;
  for (let down = 0; down < N; down += 1) {
    const start = firstBar(grid, down);
    const units = Math.ceil((lastBeat - start) / N + 1) * perBar; const fit = Array.from({ length: units }, () => new Float64Array(names.length)); let accents = 0; let weights = 0;
    for (const { from, length, pitch } of beats) {
      const inBar = ((from - start) % N + N) % N; const isStrong = inBar < .2 || inBar > N - .12; const weight = Math.min(2.5, length); weights += weight; if (isStrong) accents += weight; else if (Math.abs(inBar - N / 2) < .2) accents += weight * .5;
      for (let at = from; at < from + length - .02;) {
        const cell = Math.floor((at - start + .12) / unit); const until = Math.min(from + length, start + (cell + 1) * unit); const share = Math.max(.02, until - at) * (at === from && isStrong ? 1.5 : 1);
        if (fit[cell]) specs.forEach((spec, c) => { fit[cell][c] += share * (spec.pitches.slice(0, 3).includes(pitch) ? 1 : spec.pitches.includes(pitch) ? .55 : scale.has(pitch) ? -.45 : -.9); });
        at = until > at ? until : at + unit;
      }
    }
    // El camino de acordes que mejor acompaña a la melodía y mejor sigue el orden de la hoja.
    let row = new Float64Array(names.length); const back = [];
    for (let u = 0; u < units; u += 1) {
      const next = new Float64Array(names.length).fill(-Infinity); const from = new Int16Array(names.length); const isBar = u % perBar === 0;
      for (let c = 0; c < names.length; c += 1) {
        for (let b = 0; b < names.length; b += 1) {
          const share = (follows.get(`${names[b]}>${names[c]}`) || 0) / (out.get(names[b]) || 1); const step = b === c ? (isBar ? -.25 : .45) : share ? (isBar ? .5 : -.35) + share * .7 : -1.6; const total = row[b] + (u ? step : 0); if (total > next[c]) { next[c] = total; from[c] = b; }
        }
        next[c] += fit[u][c];
      }
      row = next; back.push(from);
    }
    const score = Math.max(...row) / weights + accents / weights * .9; if (best && score <= best.score) continue;
    const path = Array(units); let c = row.indexOf(Math.max(...row)); for (let u = units - 1; u >= 0; u -= 1) { path[u] = c; c = back[u][c]; }
    best = { score, start, path };
  }


  const { start, path } = best; const { cellsPerBeat } = meter; const bars = [];
  for (let u = 0; u < path.length; u += perBar) {
    const index = u / perBar; const bar = { index, slots: [], lyrics: [], section: 0, rowStart: index % 4 === 0 };
    for (let k = 0; k < perBar; k += 1) { const chord = names[path[u + k]]; const last = bar.slots.at(-1); if (last?.chord === chord) last.endCell = (k + 1) * unit * cellsPerBeat; else bar.slots.push({ chord, startCell: k * unit * cellsPerBeat, endCell: (k + 1) * unit * cellsPerBeat, held: !k && index > 0 && bars[index - 1].slots.at(-1).chord === chord }); }
    bars.push(bar);
  }
  return { start, bars };
}

/**
 * Con hoja: sus compases, en su orden, estirando o encogiendo donde la grabación tarda más o menos. Se casan por los
 * acordes que le van a lo que se canta y, si la hoja trae la letra, por cuántas sílabas caben en cada compás.
 */
function alongSheet(sheet, grid) {
  const { beats, scale, N, lastBeat, meter } = grid; const { cellsPerBeat } = meter; const from = sheet.bars; const S = from.length; const hasWords = sheet.lyricLines.length > 3;
  const bars = from.map(bar => ({ slots: bar.slots.map(({ chord, startCell, endCell }) => ({ from: startCell / cellsPerBeat, to: endCell / cellsPerBeat, spec: parseChord(chord) })), syllables: bar.lyrics.reduce((sum, { text }) => sum + countSyllables(text, sheet.english), 0) }));
  let best = null;
  for (let down = 0; down < N; down += 1) {
    const start = firstBar(grid, down); const M = Math.ceil((lastBeat - start) / N) + 1; const sung = Array.from({ length: M }, () => []); let accents = 0; let weights = 0;
    for (const { from: at, length, pitch } of beats) {
      const m = Math.floor((at - start + .12) / N); const inBar = at - start - m * N; const weight = Math.min(2.5, length); weights += weight; if (inBar < .2) accents += weight; else if (Math.abs(inBar - N / 2) < .2) accents += weight * .5;
      sung[m]?.push({ at: Math.max(0, inBar), length, pitch }); const over = at + length - (start + (m + 1) * N); if (over > .3) sung[m + 1]?.push({ at: 0, length: over, pitch, isTail: true });
    }
    const fit = (m, s) => {
      const list = sung[m]; const { slots, syllables } = bars[s]; let sum = 0; let total = 0; let count = 0;
      for (const { at, length, pitch, isTail } of list) { if (!isTail) count += 1; for (const { from: a, to: b, spec } of slots) { const share = Math.min(at + length, b) - Math.max(at, a); if (share <= .02 || !spec) continue; total += share; sum += share * (spec.pitches.slice(0, 3).includes(pitch) ? 1 : spec.pitches.includes(pitch) ? .5 : scale.has(pitch) ? -.4 : -.8); } }
      const harmony = total ? sum / Math.max(1.5, total) * Math.min(1, total / 1.5) : 0; if (!hasWords) return harmony;
      return harmony * .8 - Math.min(1.4, Math.abs(count - syllables) * .16) - (Boolean(count) === Boolean(syllables) ? 0 : .45);
    };
    // La entrada se recorta: se puede empezar en cualquier compás de los primeros, y acabar antes de que acabe la hoja.
    let row = new Float64Array(S); for (let s = 0; s < S; s += 1) row[s] = -Math.min(1.5, s * .05) + fit(0, s); const back = [];
    for (let m = 1; m < M; m += 1) {
      const next = new Float64Array(S).fill(-Infinity); const trace = new Int32Array(S);
      for (let s = 0; s < S; s += 1) {
        const ways = [[row[s] - .7, s], [s > 0 ? row[s - 1] : -Infinity, s - 1], [s > 1 ? row[s - 2] - .75 : -Infinity, s - 2]];
        // Un salto grande es otra vuelta o un trozo que falta: cuesta, pero pasa.
        for (const [total, before] of ways) if (total > next[s]) { next[s] = total; trace[s] = before; }
      }
      let top = 0; for (let s = 1; s < S; s += 1) if (row[s] > row[top]) top = s;
      for (let s = 0; s < S; s += 1) { if (row[top] - 2.6 > next[s]) { next[s] = row[top] - 2.6; trace[s] = top; } next[s] += fit(m, s); }
      back.push(trace); row = next;
    }
    let end = 0; for (let s = 1; s < S; s += 1) if (row[s] > row[end]) end = s; const score = row[end] / M + accents / weights * .6; if (best && score <= best.score) continue;
    const path = Array(M); path[M - 1] = end; for (let m = M - 2; m >= 0; m -= 1) path[m] = back[m][path[m + 1]]; best = { score, start, path };
  }
  const { start, path } = best;
  return { start, bars: path.map((s, index) => ({ index, lyrics: [], section: 0, rowStart: index % 4 === 0, slots: from[s].slots.map((slot, k) => ({ ...slot, held: !k && index > 0 && slot.held && path[index - 1] === s - 1 })) })) };
}

/** Partes de la canción: donde la melodía sube es el estribillo, y la banda entra entera. */
function sectionsOf(barCount, notes, barMs, entryBars) {
  const SIZE = 8; const all = notes.reduce((sum, { midi }) => sum + midi, 0) / notes.length; const sections = [{ label: 'Intro', raw: '', startBar: 0, endBar: Math.min(barCount, entryBars) }];
  for (let from = entryBars; from < barCount; from += SIZE) {
    const to = barCount - from < SIZE * 1.5 ? barCount : from + SIZE; const sung = notes.filter(({ startTime }) => startTime >= from * barMs && startTime < to * barMs);
    const label = !sung.length ? 'Interludio' : sung.length > 6 && sung.reduce((sum, { midi }) => sum + midi, 0) / sung.length > all + 1.2 ? 'Estribillo' : 'Estrofa'; const last = sections.at(-1);
    if (last.label === label && label !== 'Estrofa') last.endBar = to; else sections.push({ label, raw: '', startBar: from, endBar: to }); if (to === barCount) break;
  }
  return sections.map((section, index) => ({ ...section, index }));
}
