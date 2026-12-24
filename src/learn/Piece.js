/**
 * @file Piece.js
 * @description Una pieza para aprender: sus notas y las frases en que se parte. Puede ser para piano (con la mano
 * que toca cada una), para cantar o para guitarra y ukelele (cada «nota» es un rasgueo). Sale de una lección, de los
 * acordes de una canción, de una melodía o de un archivo. Los tiempos van en segundos a la velocidad original. Son
 * funciones puras.
 */
import { suggestPattern } from '../playalong/PlayAlongModel.js';
import { suggestCapo } from '../tools/chord/CapoAdvisor.js';
import { ChordSvgRenderer } from '../tools/chord/ChordSvgRenderer.js';
import { chordPitches, parseChord, transposeChordName } from '../tools/chord/ChordTheory.js';

export const LOWEST = 21;
export const HIGHEST = 108;
/** Las notas que entran con menos diferencia que esta se tocan a la vez. */
const TOGETHER = .05;
const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LATIN = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const ANGLO = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const isBlack = midi => [1, 3, 6, 8, 10].includes(midi % 12);
export const noteName = (midi, names = 'latin') => (names === 'anglo' ? ANGLO : LATIN)[midi % 12];

/** «F#5» → 78 */
export function pitchOf(name) {
  const [, letter, sign, octave] = /^([A-G])([#b]?)(\d)$/.exec(name) || [];
  if (!letter) throw new Error(`Nota desconocida: ${name}`);
  return 12 * (Number(octave) + 1) + NATURAL[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0);
}

/**
 * Lo que toca una mano, escrito a mano: «E4 E4 F4/.5 -/2 C3+E3/4 | …». Tras la barra, los pulsos que dura (uno
 * si no se dice); «-» es un silencio.
 * @returns {{notes: Array<{at, length, midi}>, bars: number[]}} en pulsos; `bars`, lo que dura cada compás
 */
export function readHand(text) {
  const notes = []; const bars = []; let at = 0;
  for (const bar of text.split('|')) {
    const start = at;
    for (const token of bar.trim().split(/\s+/).filter(Boolean)) {
      const [names, beats = '1'] = token.split('/'); const length = Number(beats);
      if (!(length > 0)) throw new Error(`Duración desconocida: ${token}`);
      if (names !== '-') for (const name of names.split('+')) notes.push({ at, length, midi: pitchOf(name) });
      at += length;
    }
    bars.push(at - start);
  }
  return { notes, bars };
}

/** Ordena las notas, quita las que no caben en un piano y las repetidas, y las numera. */
function finish(piece) {
  const seen = new Set();
  const notes = piece.notes.filter(note => note.midi >= LOWEST && note.midi <= HIGHEST && note.length > 0)
    .sort((a, b) => a.at - b.at || a.midi - b.midi)
    .filter(note => { const key = `${Math.round(note.at / TOGETHER)}/${note.midi}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .map((note, id) => ({ ...note, id }));
  if (!notes.length) throw new Error('No hay notas que tocar.');
  const length = Math.max(...notes.map(note => note.at + note.length));
  const made = { kind: 'piano', bars: [], tempo: null, beatsPerBar: null, artist: '', lines: [], backing: [], ...piece, notes, length };
  made.hands = ['R', 'L'].filter(hand => notes.some(note => note.hand === hand));
  made.phrases = phrasesOf(made);
  return made;
}

/** @param {object} lesson una de `Lessons.js` */
export function fromLesson(lesson) {
  const beat = 60 / lesson.tempo; const right = readHand(lesson.right); const left = lesson.left ? readHand(lesson.left) : null;
  const put = (hand, list) => list.map(({ at, length, midi }) => ({ at: at * beat, length: length * beat, midi, hand }));
  let at = 0; const bars = right.bars.map(length => { const start = at * beat; at += length; return start; });
  return finish({ id: `lesson:${lesson.id}`, title: lesson.title, artist: lesson.artist, tempo: lesson.tempo, beatsPerBar: lesson.beatsPerBar, bars, notes: [...put('R', right.notes), ...(left ? put('L', left.notes) : [])] });
}

/** Los acordes de un nombre en el piano: el bajo en la izquierda y las demás notas, juntas, en la derecha. */
export function voiceChord(name, before = null) {
  const chord = parseChord(name); if (!chord) return null;
  const pitches = [...new Set(chord.pitches)];
  // Con cuatro notas o más se deja fuera la fundamental, que ya la lleva la izquierda.
  const right = pitches.length > 3 ? pitches.filter(pitch => pitch !== chord.rootPc).slice(0, 3) : pitches;
  const center = before ? before.reduce((sum, midi) => sum + midi, 0) / before.length : 65;
  let best = null;
  for (let low = 57; low <= 71; low += 1) {
    if (!right.includes(low % 12)) continue;
    const notes = right.map(pitch => low + ((pitch - low) % 12 + 12) % 12).sort((a, b) => a - b);
    const middle = notes.reduce((sum, midi) => sum + midi, 0) / notes.length;
    // Se elige la postura que menos mueve la mano, sin salirse del centro del teclado.
    const cost = Math.abs(middle - center) + Math.abs(middle - 65) * .3 + (notes[0] < 59 ? 4 : 0);
    if (!best || cost < best.cost) best = { notes, cost };
  }
  return { left: [48 + (chord.bassPc ?? chord.rootPc)], right: best.notes };
}

/** Los cambios de acorde de una canción, con su momento. `each`: también al empezar cada compás. */
function changesOf(model, { each = true } = {}) {
  const cell = model.cellSeconds; const perBar = model.meter.cellsPerBar; const found = [];
  for (const { index, slots } of model.bars) for (const { chord, startCell, endCell, held } of slots) {
    if (!chord || !parseChord(chord)) continue;
    const last = found.at(-1); const from = index * perBar + startCell; const cells = endCell - startCell;
    if (!each && last && held && last.chord === chord && last.from + last.cells === from) { last.cells += cells; continue; }
    found.push({ chord, from, cells, at: from * cell, length: cells * cell, inBar: startCell });
  }
  return found;
}

/** Lo que tienen en común todas las piezas que salen de la hoja de una canción. */
function frameOf(song, model, kind, level) {
  const bar = model.meter.cellsPerBar * model.cellSeconds;
  return {
    id: `${kind === 'piano' ? 'chords' : kind}:${song.title}|${song.artist || ''}${level === 'normal' ? '' : `:${level}`}`, kind, level, title: song.title, artist: song.artist || '',
    tempo: model.tempo, beatsPerBar: model.meter.beatsPerBar, bars: model.bars.map(({ index }) => index * bar),
    lines: model.lyricLines.map(({ text, startBar, endBar }) => ({ text, at: startBar * bar, to: endBar * bar })),
  };
}

/** Los acordes tocados por el piano, para acompañar a quien canta o rasguea. */
function backingOf(model) {
  let before = null;
  return changesOf(model).flatMap(({ chord, at, length }) => { const voiced = voiceChord(chord, before); before = voiced.right; return [...voiced.left, ...voiced.right].map(midi => ({ at, length, midi })); });
}

/** Golpes de la derecha en un compás, en corcheas: lo bastante movido para que suene a canción. */
const COMPING = { simple: [0, 3, 6], triple: [0, 2, 4], compound: [0, 2, 3, 5] };

/**
 * Los acordes de una canción al piano. Fácil: una mano y acordes de tres notas. Normal: el bajo en la izquierda y el
 * acorde entero en la derecha. Difícil: la izquierda en arpegio y la derecha con ritmo.
 * @param {object} song @param {object} model el de `measuredModel(song)` @param {'easy'|'normal'|'hard'} [level]
 */
export function fromChords(song, model, level = 'normal') {
  const notes = []; let before = null; const { cellSeconds: cell, meter } = model;
  for (const { chord: written, at, length, cells, inBar } of changesOf(model)) {
    const chord = level === 'easy' ? ChordSvgRenderer.simplifyChord(written) : written; const { left, right } = voiceChord(chord, before); before = right;
    const put = (hand, midi, from, lasts) => notes.push({ at: from, length: lasts, midi, hand, chord });
    if (level !== 'easy') { if (level === 'normal') put('L', left[0], at, length); }
    if (level !== 'hard') { right.forEach(midi => put('R', midi, at, length)); continue; }
    const { intervals, bassPc } = parseChord(chord); const root = left[0] - 12; const fifth = bassPc === null && intervals.includes(7) ? 7 : 12;
    // A mucha velocidad, corcheas en la izquierda no hay quien las toque.
    const step = cell < .19 ? 2 : 1; const shape = [0, fifth, 12, fifth];
    for (let i = 0; i < cells; i += step) put('L', root + shape[(i / step) % 4], at + i * cell, step * cell);
    const hits = (COMPING[meter.family] || COMPING.simple).map(hit => hit - inBar).filter(hit => hit > 0 && hit < cells); hits.unshift(0);
    hits.forEach((hit, i) => { const next = hits[i + 1] ?? cells; right.forEach(midi => put('R', midi, at + hit * cell, (next - hit) * cell)); });
  }
  return finish({ ...frameOf(song, model, 'piano', level), notes, fewestBars: level === 'hard' ? 2 : 1 });
}

/** Tocar o cantar con la guitarra: los acordes van numerados desde aquí para poder tratarlos como notas. */
const FIRST_CHORD = 24;

/**
 * Los acordes de una canción con la guitarra o el ukelele. Fácil: acordes sencillos, con la cejilla que mejor viene, y
 * un golpe por compás. Normal: los acordes de la canción, un golpe en cada cambio. Difícil: con su rasgueo.
 * @param {'guitar'|'ukulele'} instrument
 */
export function fromStrums(song, model, instrument, level = 'normal') {
  const changes = changesOf(model).map(change => ({ ...change, chord: level === 'easy' ? ChordSvgRenderer.simplifyChord(change.chord) : change.chord }));
  if (!changes.length) throw new Error('No hay notas que tocar.');
  const names = [...new Set(changes.map(({ chord }) => chord))];
  const fret = level === 'easy' ? suggestCapo(changes.map(({ chord }) => chord), { instrument })?.fret || 0 : instrument === 'guitar' ? Math.max(0, Math.min(7, Number(song.capo) || 0)) : 0;
  const chords = names.map(sounding => { const shape = transposeChordName(sounding, -fret); const [voicing] = ChordSvgRenderer.getVoicings(shape, instrument); return { sounding, shape, pitches: voicing ? chordPitches(voicing, instrument).map(midi => midi + fret).sort((a, b) => a - b) : parseChord(sounding).pitches.map(pitch => 60 + pitch) }; });
  const pattern = suggestPattern(model.meter, model.tempo, song).cells; const { cellSeconds: cell } = model; const notes = [];
  for (const { chord, at, length, cells, inBar } of changes) {
    const midi = FIRST_CHORD + names.indexOf(chord) % 84; const put = (from, lasts, stroke) => notes.push({ at: from, length: lasts, midi, hand: 'R', chord, label: chords[names.indexOf(chord)].shape, stroke });
    if (level !== 'hard') { put(at, length, 'D'); continue; }
    const hits = [0]; for (let i = 1; i < cells; i += 1) if (/[DUBT]/.test(pattern[(inBar + i) % pattern.length] || '.')) hits.push(i);
    hits.forEach((hit, i) => put(at + hit * cell, ((hits[i + 1] ?? cells) - hit) * cell, pattern[(inBar + hit) % pattern.length] === 'U' ? 'U' : 'D'));
  }
  return finish({ ...frameOf(song, model, instrument, level), notes, chords, capo: fret, backing: backingOf(model), fewestBars: 2 });
}

/**
 * Una segunda voz para las canciones de las que no se conoce la melodía: notas largas, siempre del acorde que suena
 * y lo más cerca posible de la anterior.
 */
export function fromHarmony(song, model) {
  let last = 64; const notes = [];
  for (const { chord, at, length } of changesOf(model)) {
    const { pitches } = parseChord(chord); let best = null;
    for (let midi = 57; midi <= 72; midi += 1) if (pitches.slice(0, 3).includes(midi % 12)) { const cost = Math.abs(midi - last) + Math.abs(midi - 64) * .15; if (!best || cost < best.cost) best = { midi, cost }; }
    last = best.midi; notes.push({ at, length: length * .92, midi: last, hand: 'R', chord });
  }
  const frame = frameOf(song, model, 'voice', 'normal');
  return finish({ ...frame, id: `harmony:${song.title}|${song.artist || ''}`, notes, backing: backingOf(model) });
}

/** La misma pieza con menos notas: la más aguda de la derecha y la más grave de la izquierda, sin carreras. */
export function simplify(piece, { closest = .24 } = {}) {
  const notes = [];
  for (const hand of piece.hands) {
    let last = null;
    for (const step of stepsOf(piece.notes.filter(note => note.hand === hand))) {
      const note = hand === 'R' ? step.notes.at(-1) : step.notes[0];
      if (last && note.at - last.at < closest) { last.length = Math.max(last.length, note.at + note.length - last.at); continue; }
      last = { ...note }; notes.push(last);
    }
  }
  return finish({ ...piece, id: `${piece.id}:easy`, level: 'easy', notes });
}

/**
 * Una melodía con sus tiempos en milisegundos, como las que se usan para cantar. Va en el centro del teclado.
 * @param {{kind?: 'piano'|'voice'}} [options]
 */
export function fromMelody({ id, title, artist, notes: melody }, { kind = 'piano' } = {}) {
  const sung = melody.filter(note => !note.isInterlude); if (!sung.length) throw new Error('No hay notas que tocar.');
  const start = sung[0].startTime; const middle = [...sung].sort((a, b) => a.midi - b.midi)[sung.length >> 1].midi;
  const shift = 12 * Math.round((67 - middle) / 12);
  let skipped = 0; let end = start;
  const notes = sung.map(note => {
    // Los trozos en que no se canta se acortan: aquí no hay nada que tocar.
    const gap = note.startTime - end; if (gap > 2500) skipped += gap - 1500;
    end = note.startTime + note.duration;
    return { at: (note.startTime - start - skipped) / 1000, length: note.duration / 1000, midi: note.midi + shift, hand: 'R' };
  });
  return finish({ id: `${kind === 'voice' ? 'sung' : 'melody'}:${id}`, kind, title, artist, notes });
}

/** Qué pistas son de piano y qué mano toca cada una. */
function handsOf(midi) {
  const groups = new Map();
  midi.tracks.forEach((track, number) => track.notes.forEach(note => {
    if (note.channel === 9) return;
    const key = `${number}/${note.channel}`; if (!groups.has(key)) groups.set(key, { notes: [], isPiano: note.program < 8 });
    groups.get(key).notes.push(note);
  }));
  let list = [...groups.values()];
  if (list.length > 2 && list.some(group => group.isPiano)) list = list.filter(group => group.isPiano);
  if (list.length > 2) list = list.sort((a, b) => b.notes.length - a.notes.length).slice(0, 2);
  const mean = ({ notes }) => notes.reduce((sum, note) => sum + note.pitch, 0) / notes.length;
  list.sort((a, b) => mean(b) - mean(a));
  if (list.length === 2 && mean(list[0]) - mean(list[1]) >= 5) return list.flatMap(({ notes }, i) => notes.map(note => ({ note, hand: i ? 'L' : 'R' })));
  // Todo junto: del Do central para arriba, la derecha.
  return list.flatMap(({ notes }) => notes.map(note => ({ note, hand: note.pitch >= 60 ? 'R' : 'L' })));
}

/** @param {object} midi lo que devuelve `readMidi` @param {{title: string, artist?: string}} about */
export function fromMidi(midi, { title, artist = '' }) {
  const tempos = midi.tempos.length && midi.tempos[0].at <= 0 ? midi.tempos : [{ at: 0, seconds: .5 }, ...midi.tempos];
  const marks = []; let seconds = 0;
  tempos.forEach((tempo, i) => { if (i) seconds += (tempo.at - tempos[i - 1].at) * tempos[i - 1].seconds; marks.push({ ...tempo, from: seconds }); });
  const timeOf = beat => { let i = marks.length - 1; while (i > 0 && marks[i].at > beat) i -= 1; return marks[i].from + (beat - marks[i].at) * marks[i].seconds; };
  const played = handsOf(midi); if (!played.length) throw new Error('No hay notas que tocar.');
  // El silencio del principio sobra, pero los compases tienen que seguir en su sitio.
  const meter = midi.meters[0] || { beats: 4, unit: 4 }; const perBar = meter.beats * 4 / meter.unit;
  const first = Math.min(...played.map(({ note }) => note.at)); const from = Math.floor(first / perBar + 1e-6) * perBar; const start = timeOf(from);
  const notes = played.map(({ note, hand }) => ({ at: timeOf(note.at) - start, length: Math.max(.08, timeOf(note.at + note.length) - timeOf(note.at)), midi: note.pitch, hand }));
  const bars = []; for (let beat = from; beat < midi.length; beat += perBar) bars.push(timeOf(beat) - start);
  return finish({ id: `file:${title}`, title, artist, notes, bars, tempo: Math.round(60 / marks[0].seconds), beatsPerBar: meter.unit === 8 && meter.beats % 3 === 0 ? meter.beats / 3 : meter.beats });
}

/** Las notas agrupadas por lo que se toca a la vez. */
export function stepsOf(notes) {
  const steps = [];
  for (const note of notes) {
    const step = steps.at(-1);
    if (step && note.at - step.at < TOGETHER) step.notes.push(note); else steps.push({ at: note.at, notes: [note] });
  }
  return steps;
}

const FEW = 3; const ENOUGH = 6; const MANY = 14;

/** Parte la pieza en trozos que se puedan aprender de una sentada: por compases si se conocen; si no, por las pausas. */
export function phrasesOf({ notes, bars, length, fewestBars = 1 }) {
  const steps = stepsOf(notes); const cuts = [0];
  if (bars.length > 1) {
    let inside = 0; let taken = 0;
    bars.forEach((start, i) => {
      const end = bars[i + 1] ?? Infinity; const count = steps.filter(step => step.at >= start - .01 && step.at < end - .01).length;
      if (taken >= fewestBars && (inside >= ENOUGH || taken >= 4 || inside + count > MANY)) { cuts.push(start); inside = 0; taken = 0; }
      inside += count; taken += 1;
    });
  } else {
    let first = 0;
    for (let i = 1; i < steps.length; i += 1) {
      const end = Math.max(...steps[i - 1].notes.map(note => note.at + note.length));
      const inside = i - first;
      if ((inside >= FEW && steps[i].at - end > .45) || inside >= MANY) { cuts.push(steps[i].at); first = i; }
    }
  }
  const ranges = cuts.map((from, i) => ({ from, to: cuts[i + 1] ?? length }));
  const count = ({ from, to }) => steps.filter(step => step.at >= from - .01 && step.at < to - .01).length;
  const phrases = [];
  for (const range of ranges) {
    const size = count(range); if (!size) continue;
    // Un final de una o dos notas va con la frase de antes.
    if (size < FEW && phrases.length) phrases.at(-1).to = range.to; else phrases.push({ ...range });
  }
  return phrases.map((phrase, index) => ({ ...phrase, index }));
}

export const notesIn = (piece, { from, to }, hands = 'RL') => piece.notes.filter(note => note.at >= from - .01 && note.at < to - .01 && hands.includes(note.hand));

/** Dos frases con la misma huella se tocan igual: solo hay que aprenderse una. */
export const printOf = (piece, phrase) => notesIn(piece, phrase).map(note => `${Math.round((note.at - phrase.from) * 12)}:${note.midi}${note.hand}${note.stroke === 'U' ? 'u' : ''}`).join(' ');

/** El trozo de teclado que hace falta: empieza en Do o en Fa, acaba en Mi o en Si, y tiene diez blancas como poco. */
export function keysFor(notes) {
  let low = Math.min(...notes.map(note => note.midi)); let high = Math.max(...notes.map(note => note.midi));
  const open = () => { while (low % 12 !== 0 && low % 12 !== 5) low -= 1; while (high % 12 !== 4 && high % 12 !== 11) high += 1; };
  open(); while (high - low < 16) { if (low > 60) low -= 1; else high += 1; open(); }
  return { low: Math.max(LOWEST, low), high: Math.min(HIGHEST, high) };
}
