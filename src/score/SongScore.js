/**
 * @file SongScore.js
 * @description La partitura de cualquier canción que tenga acordes, escrita al momento en alphaTex: la melodía con su letra,
 * si alguien la ha escrito, el piano a dos manos y la guitarra en tablatura. Sale de los mismos compases que usa la banda.
 */
import { fitMelody, isGoodFit } from '../audio/MelodyFit.js';
import { bandFromMelody } from '../audio/band/MelodyBand.js';
import { bandModel, bandTimeline } from '../audio/band/BandSong.js';
import { sheetKey } from '../data/catalog/HarmonyCheck.js';
import { fromChords, fromStrums } from '../learn/Piece.js';
import { ChordSvgRenderer } from '../tools/chord/ChordSvgRenderer.js';
import { keyName } from '../tools/chord/ChordSpelling.js';

const NAMES = { sharp: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], flat: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] };
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);
const KEYS = new Set(['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);
/** Duraciones que se escriben con una sola figura, en semicorcheas. */
const FIGURES = [[16, '1', ''], [12, '2', 'd'], [8, '2', ''], [6, '4', 'd'], [4, '4', ''], [3, '8', 'd'], [2, '8', ''], [1, '16', '']];
const safe = value => String(value ?? '').replace(/[\\\u0000-\u001f\u007f]/g, ' ').replace(/"/g, '’').replace(/\s+/g, ' ').trim();

/** Parte una duración en figuras que se leen bien: sin cruzar los tiempos cuando se empieza entre medias. */
function figuresFor(from, length, beat) {
  const out = []; let at = from; let left = length;
  while (left > 0) { const inBeat = at % beat; const room = inBeat ? Math.min(left, beat - inBeat) : left; const [size, name, dot] = FIGURES.find(([units]) => units <= room && (inBeat || units % beat === 0 || units < beat || beat === 4)); out.push({ size, name, dot }); at += size; left -= size; }
  return out;
}

/**
 * Un pentagrama: lo que suena, con sus silencios, compás a compás.
 * @param {Array<{at: number, end: number, notes: string[], effects?: string[], lyric?: string}>} hits en semicorcheas, en orden
 * @param {{marks: Map<number, string>, parts?: Map<number, string>}} grid dónde cambia el acorde y dónde empieza cada parte
 */
function writeStaff(hits, { bars, barUnits, beat, marks, heads, parts = new Map() }) {
  const byBar = Array.from({ length: bars }, () => []);
  const push = (bar, from, length, note) => byBar[bar].push({ from, length, ...note });
  let now = 0; const cuts = [...marks.keys()].sort((a, b) => a - b); const total = bars * barUnits;
  const lay = (from, to, hit) => { // de `from` a `to`, partido por compases y por cambios de acorde
    let at = from; let isFirst = true;
    while (at < to) { const bar = Math.floor(at / barUnits); const cut = cuts.find(value => value > at && value < to); const until = Math.min(to, (bar + 1) * barUnits, cut ?? Infinity); push(bar, at - bar * barUnits, until - at, { hit, isTied: !isFirst, isFirst }); at = until; isFirst = false; }
  };
  hits.forEach((hit, i) => { const next = Math.min(total, hits[i + 1]?.at ?? total); if (hit.at >= total) return; const end = Math.min(next, hit.end + (next - hit.end <= 2 ? next - hit.end : 0)); if (hit.at > now) lay(now, hit.at, null); lay(Math.max(now, hit.at), Math.max(hit.at + 1, end), hit); now = Math.max(hit.at + 1, end); });
  if (now < total) lay(now, total, null);
  return byBar.map((pieces, bar) => heads[bar] + pieces.flatMap(({ from, length, hit, isTied, isFirst }) => figuresFor(from, length, beat).map(({ size, name, dot }, k, all) => {
    const start = bar * barUnits + from + all.slice(0, k).reduce((sum, figure) => sum + figure.size, 0); const chord = marks.get(start); const held = isTied || k > 0;
    const effects = [dot, chord ? `ch "${safe(chord)}"` : '', parts.has(start) ? `txt "${safe(parts.get(start))}"` : '', !held && hit?.lyric ? `lyrics "${safe(hit.lyric)}"` : '', ...(!held && isFirst ? hit?.effects || [] : [])].filter(Boolean);
    const body = !hit ? 'r' : hit.notes.length === 1 ? hit.notes[0] + (held ? '{t}' : '') : `(${hit.notes.map(note => note + (held ? '{t}' : '')).join(' ')})`;
    return `${body}.${name}${effects.length ? `{${effects.join(' ')}}` : ''}`;
  })).join(' ')).join(' |\n');
}

/** Junta en un mismo golpe las notas que empiezan a la vez. */
function hitsOf(notes, unit, spell) {
  const map = new Map();
  for (const { at, length, midi, ...rest } of notes) { const from = Math.round(at / unit); const end = Math.max(from + 1, Math.round((at + length) / unit)); if (!map.has(from)) map.set(from, { at: from, end, midis: [], ...rest }); const hit = map.get(from); hit.end = Math.max(hit.end, end); if (!hit.midis.includes(midi)) hit.midis.push(midi); }
  return [...map.values()].sort((a, b) => a.at - b.at).map(({ midis, ...hit }) => ({ ...hit, notes: midis.sort((a, b) => a - b).map(spell) }));
}

/** La melodía, nota a nota: dos que caen en el mismo sitio se separan, para no perder ninguna sílaba. */
function melodyHits(notes, unit, spell) {
  const hits = []; const middle = notes.reduce((sum, { midi }) => sum + midi, 0) / notes.length; const lift = middle < 63 ? 12 : middle > 79 ? -12 : 0; // las voces graves se escriben una octava arriba
  for (const { startTime, duration, midi, text } of notes) {
    const last = hits.at(-1); const at = Math.max(Math.round(startTime / 1000 / unit), last ? last.at + 1 : 0); const end = Math.max(at + 1, Math.round((startTime + duration) / 1000 / unit));
    if (last && last.end > at) last.end = at; hits.push({ at, end, notes: [spell(midi + lift)], lyric: String(text || '').trim() });
  }
  return hits;
}

/**
 * @param {object} song con su hoja de acordes
 * @param {{melody?: Array<object>|null}} [options] la melodía escrita, si se tiene
 * @returns {{tex: string, hasMelody: boolean}|null} null si no hay con qué escribirla
 */
export function writeSongScore(song, { melody = null } = {}) {
  let model = bandModel(song); let notes = [];
  if (melody?.length) {
    const fit = model?.exact ? fitMelody(melody, model) : null;
    if (isGoodFit(fit)) notes = fit.notes; else { const made = bandFromMelody(melody, { model, tempo: Number(song.tempo) || null, timeSignature: song.timeSignature, lines: model ? bandTimeline(model).lyricLines : [], linesFromSheet: true }); if (made) ({ model, notes } = made); }
  }
  if (!model) return null;
  const { cellsPerBar, cellsPerBeat } = model.meter; const unit = model.cellSeconds / 2; const barUnits = cellsPerBar * 2; const beat = cellsPerBeat === 3 ? 6 : cellsPerBeat * 2; const bars = model.bars.length;
  const found = song.lyricsChords ? sheetKey(song.lyricsChords) : null; const key = found ? keyName(found) : String(song.key || '').replace(/^([A-G][#b]?)(m)?.*$/, '$1$2'); const spelling = FLAT_KEYS.has(key) || (!KEYS.has(key) && model.chords.some(chord => /^[A-G]b/.test(chord))) ? 'flat' : 'sharp'; const spell = midi => `${NAMES[spelling][midi % 12]}${Math.floor(midi / 12) - 1}`;
  const marks = new Map(); let before = null; for (const { index, slots } of model.bars) for (const { chord, startCell } of slots) { if (chord && chord !== before) marks.set(index * barUnits + Math.round(startCell * 2), chord); before = chord; }
  const time = cellsPerBeat === 3 ? `${cellsPerBar} 8` : `${cellsPerBar / 2} 4`; const signature = `\\ts (${time}) ${KEYS.has(key) ? `\\ks (${key.endsWith('m') ? `${key.slice(0, -1)}minor` : key}) ` : ''}`;
  const heads = model.bars.map(({ index }) => (index === 0 ? signature : '')); const grid = { bars, barUnits, beat, marks, heads };
  const parts = new Map(model.sections.flatMap(({ startBar, label }) => (label ? [[startBar * barUnits, label]] : []))); const tracks = [];
  if (notes.length) tracks.push(`\\track "Melodía"\n\\staff {score}\n\\tuning piano\n\\instrument 0\n${writeStaff(melodyHits(notes, unit, spell), { ...grid, parts })}`);
  const piece = fromChords(song, model, 'hard'); const hand = side => piece.notes.filter(note => note.hand === side); const right = hitsOf(hand('R'), unit, spell);
  if (!notes.length) { // sin melodía, la letra va con el piano: cada palabra en el golpe que le toca
    const words = model.bars.flatMap(({ index, lyrics }) => lyrics.map(({ cell, text }) => ({ at: index * barUnits + Math.round(cell * 2), text }))); let i = 0; right.forEach((hit, k) => { const next = right[k + 1]?.at ?? Infinity; const own = []; while (i < words.length && words[i].at < next) { own.push(words[i].text); i += 1; } hit.lyric = own.join(' '); });
  }
  tracks.push(`\\track "Piano"\n\\staff {score}\n\\tuning piano\n\\instrument 0\n\\clef G2\n${writeStaff(right, { ...grid, parts: notes.length ? undefined : parts })}\n\\staff {score}\n\\tuning piano\n\\clef F4\n${writeStaff(hitsOf(hand('L'), unit, spell), { ...grid, marks: new Map() })}`);
  try {
    const strums = fromStrums(song, model, 'guitar', 'hard'); const fretted = strums.notes.flatMap(({ at, length, label, stroke }) => { const frets = ChordSvgRenderer.getGuitarChord(label)?.frets.flatMap((fret, string) => (fret < 0 ? [] : [`${fret}.${6 - string}`])); return frets?.length ? [{ at: Math.round(at / unit), end: Math.round((at + length) / unit), notes: frets, effects: [stroke === 'U' ? 'su' : 'sd'] }] : []; });
    if (fretted.length) tracks.push(`\\track "Guitarra"\n\\staff {tabs}\n\\tuning E4 B3 G3 D3 A2 E2\n${strums.capo ? `\\capo ${strums.capo}\n` : ''}\\instrument 25\n${writeStaff(fretted, { ...grid, parts })}`);
  } catch { /* sin guitarra */ }
  return { tex: `\\title "${safe(song.title)}"\n\\artist "${safe(song.artist)}"\n\\tempo ${Math.round(model.tempo)}\n.\n${tracks.join('\n')}`, hasMelody: notes.length > 0 };
}
