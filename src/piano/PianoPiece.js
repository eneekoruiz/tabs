/**
 * @file PianoPiece.js
 * @description Una pieza para aprender al piano: sus notas, con la mano que las toca, y las frases en que se
 * parte. Puede salir de una lección, de los acordes de una canción, de una melodía o de un archivo MIDI. Los
 * tiempos van en segundos a la velocidad original. Son funciones puras.
 */
import { parseChord } from '../tools/chord/ChordTheory.js';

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
  const made = { bars: [], tempo: null, beatsPerBar: null, artist: '', ...piece, notes, length };
  made.hands = ['R', 'L'].filter(hand => notes.some(note => note.hand === hand));
  made.phrases = phrasesOf(made);
  return made;
}

/** @param {object} lesson una de `PianoLessons.js` */
export function fromLesson(lesson) {
  const beat = 60 / lesson.tempo; const right = readHand(lesson.right); const left = lesson.left ? readHand(lesson.left) : null;
  const put = (hand, list) => list.map(({ at, length, midi }) => ({ at: at * beat, length: length * beat, midi, hand }));
  let at = 0; const bars = right.bars.map(length => { const start = at * beat; at += length; return start; });
  return finish({ id: `lesson:${lesson.id}`, title: lesson.title, artist: lesson.artist, tempo: lesson.tempo, beatsPerBar: lesson.beatsPerBar, bars, notes: [...put('R', right.notes), ...(left ? put('L', left.notes) : [])] });
}

/**
 * La versión nota a nota que trae una canción guardada (`song.pianoPiece`), escrita como las lecciones:
 * `{ tempo, beatsPerBar, right, left }` en notación de `readHand`; una mano puede faltar. Es la vía para
 * aprender una versión concreta —la de un vídeo, la de una partitura— y no la que salga de los acordes.
 * @param {object} song una canción guardada con `pianoPiece`
 */
export function fromNotes(song) {
  const spec = song?.pianoPiece;
  if (!spec?.right && !spec?.left) throw new Error('Esta canción no trae notas de piano.');
  const tempo = Number(spec.tempo) > 0 ? Number(spec.tempo) : 90;
  const beat = 60 / tempo;
  const hands = [['R', spec.right], ['L', spec.left]].filter(([, text]) => text)
    .map(([hand, text]) => ({ hand, ...readHand(text) }));
  const notes = hands.flatMap(({ hand, notes: list }) =>
    list.map(({ at, length, midi }) => ({ at: at * beat, length: length * beat, midi, hand })));
  let at = 0; const bars = hands[0].bars.map(length => { const start = at * beat; at += length; return start; });
  return finish({ id: `notes:${song.id ?? `${song.title}|${song.artist || ''}`}`, title: song.title, artist: song.artist || '', tempo, beatsPerBar: spec.beatsPerBar || null, bars, notes, sourceUrl: song.sourceUrl || null });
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

/**
 * Los acordes de una canción, con lo que dura cada uno en ella.
 * @param {object} song @param {object} model el de `measuredModel(song)`
 */
export function fromChords(song, model) {
  const bar = model.meter.cellsPerBar * model.cellSeconds; const notes = []; let before = null;
  for (const { index, slots } of model.bars) for (const { chord, startCell, endCell } of slots) {
    const voiced = chord ? voiceChord(chord, before) : null; if (!voiced) continue;
    before = voiced.right;
    const at = index * bar + startCell * model.cellSeconds; const length = (endCell - startCell) * model.cellSeconds;
    for (const hand of ['left', 'right']) for (const midi of voiced[hand]) notes.push({ at, length, midi, hand: hand === 'left' ? 'L' : 'R', chord });
  }
  return finish({ id: `chords:${song.title}|${song.artist || ''}`, title: song.title, artist: song.artist || '', tempo: model.tempo, beatsPerBar: model.meter.beatsPerBar, bars: model.bars.map(({ index }) => index * bar), notes, sourceUrl: song.sourceUrl || null });
}

/** Una melodía con sus tiempos en milisegundos, como las que se usan para cantar. Va en la derecha, en el centro del teclado. */
export function fromMelody({ id, title, artist, notes: melody }) {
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
  return finish({ id: `melody:${id}`, title, artist, notes });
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
export function phrasesOf({ notes, bars, length }) {
  const steps = stepsOf(notes); const cuts = [0];
  if (bars.length > 1) {
    let inside = 0; let taken = 0;
    bars.forEach((start, i) => {
      const end = bars[i + 1] ?? Infinity; const count = steps.filter(step => step.at >= start - .01 && step.at < end - .01).length;
      if (taken && (inside >= ENOUGH || taken >= 4 || inside + count > MANY)) { cuts.push(start); inside = 0; taken = 0; }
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
export const printOf = (piece, phrase) => notesIn(piece, phrase).map(note => `${Math.round((note.at - phrase.from) * 12)}:${note.midi}${note.hand}`).join(' ');

/** El trozo de teclado que hace falta: empieza en Do o en Fa, acaba en Mi o en Si, y tiene diez blancas como poco. */
export function keysFor(notes) {
  let low = Math.min(...notes.map(note => note.midi)); let high = Math.max(...notes.map(note => note.midi));
  const open = () => { while (low % 12 !== 0 && low % 12 !== 5) low -= 1; while (high % 12 !== 4 && high % 12 !== 11) high += 1; };
  open(); while (high - low < 16) { if (low > 60) low -= 1; else high += 1; open(); }
  return { low: Math.max(LOWEST, low), high: Math.min(HIGHEST, high) };
}
