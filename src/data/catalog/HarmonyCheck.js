/**
 * @file HarmonyCheck.js
 * @description Comprobación musical de un cifrado: cada acorde existe y se
 * puede tocar, la tonalidad se deduce de los propios acordes y la armonía es
 * coherente con ella (grados diatónicos, dominantes secundarias y préstamos
 * habituales), y la canción resuelve en la tónica. No sustituye a escuchar
 * la canción, pero detecta acordes mal escritos, tonos equivocados,
 * transposiciones a medias y cifrados inventados.
 */
import { parseChord, mod12 } from '../../tools/chord/ChordTheory.js';
import { keyName } from '../../tools/chord/ChordSpelling.js';

const TOKEN = /\[([^\]]+)\]/g;
// Perfiles de Krumhansl-Kessler (tonalidad mayor y menor).
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

// Grados permitidos: [semitonos desde la tónica, calidad].
const DIATONIC = {
  major: [[0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj'], [9, 'min'], [11, 'dim']],
  minor: [[0, 'min'], [2, 'dim'], [3, 'maj'], [5, 'min'], [7, 'min'], [7, 'maj'], [8, 'maj'], [10, 'maj'], [11, 'dim']],
};
// Color habitual en canción popular: dominantes secundarias, préstamos
// del modo paralelo, IV dórico, bVII mixolidio...
const COLOUR = {
  major: [[2, 'maj'], [4, 'maj'], [9, 'maj'], [11, 'maj'], [5, 'min'], [10, 'maj'], [8, 'maj'], [3, 'maj'], [0, 'min'], [1, 'dim'], [6, 'dim'], [8, 'dim'], [3, 'dim'], [7, 'min'], [0, 'aug'], [7, 'aug']],
  minor: [[5, 'maj'], [2, 'maj'], [0, 'maj'], [2, 'min'], [1, 'maj'], [6, 'dim'], [9, 'dim'], [7, 'aug'], [4, 'maj'], [9, 'maj']],
};

export function quality(chord) {
  const set = new Set(chord.intervals.map(mod12));
  if (set.has(3) && set.has(6) && !set.has(7)) return 'dim';
  if (set.has(4) && set.has(8) && !set.has(7)) return 'aug';
  if (set.has(3) && !set.has(4)) return 'min';
  if (set.has(4)) return 'maj';
  return 'open'; // sus2, sus4, power chord: sin tercera
}

export const SECTION_WORD = /^(intro|verse|verso|estrofa|chorus|coro|estribillo|bridge|puente|outro|final|pre|interlude|interludio|solo|instrumental|tag|refrain|refrán|coda|hook|break|riff)\b/i;

/** Chord events of a sheet in order, skipping section labels. */
export function chordEvents(sheet) {
  const events = [];
  const unknown = [];
  for (const line of String(sheet || '').split(/\r?\n/)) {
    for (const match of line.matchAll(TOKEN)) {
      const raw = match[1].trim();
      if (!raw || SECTION_WORD.test(raw) || /\s/.test(raw) && !/^[A-G]/.test(raw)) continue;
      const chord = parseChord(raw);
      if (chord) events.push({ name: raw, chord, quality: quality(chord) });
      else if (/^[A-G]/.test(raw) || /^(Do|Re|Mi|Fa|Sol|La|Si)/.test(raw)) unknown.push(raw);
    }
  }
  return { events, unknown };
}

function correlate(histogram, profile, tonic) {
  const xs = []; const ys = [];
  for (let i = 0; i < 12; i++) { xs.push(histogram[mod12(i + tonic)]); ys.push(profile[i]); }
  const mx = xs.reduce((a, b) => a + b, 0) / 12;
  const my = ys.reduce((a, b) => a + b, 0) / 12;
  let num = 0; let dx = 0; let dy = 0;
  for (let i = 0; i < 12; i++) { num += (xs[i] - mx) * (ys[i] - my); dx += (xs[i] - mx) ** 2; dy += (ys[i] - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : 0;
}

/** Key implied by the chords themselves (Krumhansl-Schmuckler on chord tones). */
export function estimateKey(events) {
  const histogram = new Array(12).fill(0);
  events.forEach((event, i) => {
    // Opening and closing chords weigh more: songs start and end at home.
    const edge = i === 0 || i === events.length - 1 ? 1.5 : 1;
    event.chord.pitches.forEach((pc, j) => { histogram[pc] += (j === 0 ? 2 : 1) * edge; });
  });
  const ranked = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const [mode, profile] of [['major', MAJOR_PROFILE], ['minor', MINOR_PROFILE]]) {
      ranked.push({ tonic, mode, score: correlate(histogram, profile, tonic) });
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  // Musicians name the key after the chord the song comes home to. Among
  // the keys that fit almost as well as the best one, prefer the one whose
  // tonic chord opens or closes the song (relative major/minor ambiguity).
  const home = [events[0], events.at(-1)].filter(Boolean);
  const isHome = key => home.some(e => e.chord.rootPc === key.tonic &&
    (e.quality === 'open' || (key.mode === 'minor') === (e.quality === 'min')));
  const best = ranked.find(key => key.score >= ranked[0].score - 0.15 && isHome(key)) || ranked[0];
  return { ...best, name: keyName(best) };
}

/** El tono de una hoja, deducido de sus acordes; null si no hay bastantes. */
export function sheetKey(sheet) {
  const { events } = chordEvents(sheet);
  return events.length > 1 ? estimateKey(events) : null;
}

function fits(table, key, event) {
  const degree = mod12(event.chord.rootPc - key.tonic);
  if (event.quality === 'open') return DIATONIC[key.mode].some(([d]) => d === degree) || table[key.mode].some(([d]) => d === degree);
  return table[key.mode].some(([d, q]) => d === degree && q === event.quality);
}

/**
 * Full check of one sheet. `issues` is empty for a sheet that is musically
 * consistent; `warnings` are worth a look but common in real songs.
 */
export function checkHarmony(sheet, { minDiatonic = 0.5, minTonal = 0.9 } = {}) {
  const { events, unknown } = chordEvents(sheet);
  const issues = [];
  const warnings = [];
  if (unknown.length) issues.push(`acordes que no existen: ${[...new Set(unknown)].join(', ')}`);
  if (events.length < 2) {
    issues.push('menos de dos acordes');
    return { key: null, events, issues, warnings, diatonic: 0, tonal: 0 };
  }
  const key = estimateKey(events);
  const diatonic = events.filter(e => fits(DIATONIC, key, e)).length / events.length;
  const tonal = events.filter(e => fits(DIATONIC, key, e) || fits(COLOUR, key, e)).length / events.length;
  if (diatonic < minDiatonic) issues.push(`solo el ${Math.round(diatonic * 100)} % de los acordes son de ${key.name}`);
  if (tonal < minTonal) {
    const strange = [...new Set(events.filter(e => !fits(DIATONIC, key, e) && !fits(COLOUR, key, e)).map(e => e.name))];
    issues.push(`acordes ajenos a ${key.name}: ${strange.join(', ')}`);
  }
  const first = events[0].chord.rootPc;
  const last = events.at(-1).chord.rootPc;
  if (last !== key.tonic && first !== key.tonic) issues.push(`ni empieza ni termina en la tónica (${key.name})`);
  else if (last !== key.tonic) warnings.push(`termina fuera de la tónica (${events.at(-1).name})`);
  return { key, events, issues, warnings, diatonic, tonal };
}
