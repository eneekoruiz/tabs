// El profesor de piano sin pantalla: las piezas, quien juzga cada nota y quien decide lo siguiente.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PIANO_LESSONS } from '../src/piano/PianoLessons.js';
import { PianoCoach, weakSpot } from '../src/piano/PianoCoach.js';
import { PianoJudge } from '../src/piano/PianoJudge.js';
import { fromChords, fromLesson, fromMelody, fromMidi, fromNotes, keysFor, notesIn, readHand, voiceChord } from '../src/piano/PianoPiece.js';
import { buildPlayAlong } from '../src/playalong/PlayAlongModel.js';

const lesson = id => fromLesson(PIANO_LESSONS.find(item => item.id === id));

/** Un alumno: toca el ejercicio y falla las notas que diga `fails(note, exercise)`. */
function play(piece, exercise, { fails = () => false, late = 0 } = {}) {
  const judge = new PianoJudge(notesIn(piece, exercise, exercise.hands), exercise);
  for (const step of [...judge.steps]) {
    const at = step.at + late * exercise.speed; judge.advance(at);
    for (const note of step.notes) {
      if (fails(note, exercise)) { judge.press(note.midi + 1, at); if (exercise.waits) judge.press(note.midi, at); } else judge.press(note.midi, at);
    }
  }
  judge.advance(Infinity);
  return judge.result();
}

function lessonWith(piece, student, options) {
  const coach = new PianoCoach(piece, options); const done = [];
  while (!coach.isDone) { assert.ok(done.length < 400, 'la clase no se acaba nunca'); const { exercise } = coach; done.push({ exercise, told: coach.finish(play(piece, exercise, student)) }); }
  return { coach, done };
}

test('las dos manos de cada lección duran lo mismo, compás a compás', () => {
  for (const { id, right, left, beatsPerBar } of PIANO_LESSONS) {
    const bars = readHand(right).bars; bars.slice(1, -1).forEach((beats, i) => assert.ok(Math.abs(beats - beatsPerBar) < 1e-9, `${id}, compás ${i + 1}: ${beats}`));
    if (left) assert.deepEqual(readHand(left).bars.map(beats => beats.toFixed(4)), bars.map(beats => beats.toFixed(4)), id);
  }
});

test('las frases cubren la pieza entera, sin pisarse', () => {
  for (const { id } of PIANO_LESSONS) {
    const piece = lesson(id); const taken = piece.phrases.flatMap(phrase => notesIn(piece, phrase).map(note => note.id));
    assert.deepEqual(taken.sort((a, b) => a - b), piece.notes.map(note => note.id), id);
  }
});

test('un acorde se reparte entre las dos manos y la derecha se mueve poco', () => {
  const c = voiceChord('C'); assert.deepEqual(c.left, [48]); assert.deepEqual(c.right.map(midi => midi % 12).sort((a, b) => a - b), [0, 4, 7]);
  const g = voiceChord('G', c.right); const move = c.right.reduce((sum, midi, i) => sum + Math.abs(midi - g.right[i]), 0);
  assert.ok(move <= 5, `mueve ${move} semitonos`);
  assert.equal(voiceChord('C/E').left[0] % 12, 4);
  assert.equal(voiceChord('N.C.'), null);
});

test('los acordes de una canción caen donde suenan', () => {
  const model = buildPlayAlong({ lyricsChords: '[Verse]\n[C] [G] [Am] [F]\n[C] [G] [Am] [F]', tempo: 120, timeSignature: '4/4' });
  const piece = fromChords({ title: 'Prueba' }, model); const left = piece.notes.filter(note => note.hand === 'L');
  assert.equal(left.length, 8); assert.ok(Math.abs(left[1].at - 2) < 1e-6);
});

test('una melodía se lleva al centro del teclado y se salta los trozos sin cantar', () => {
  const piece = fromMelody({ id: 'x', title: 'x', notes: [[9000, 40], [9500, 42], [40000, 43]].map(([startTime, midi]) => ({ startTime, midi, duration: 400, isInterlude: false })) });
  assert.equal(piece.notes[0].at, 0); assert.ok(piece.notes[0].midi >= 60 && piece.notes[0].midi <= 72); assert.ok(piece.notes[2].at < 4);
});

test('de un MIDI se separan las manos, sin la batería', () => {
  const note = (at, pitch, channel = 0) => ({ at, length: 1, pitch, velocity: 90, channel, program: 0 });
  const piece = fromMidi({ tracks: [{ notes: [note(4, 72), note(5, 74)] }, { notes: [note(4, 48)] }, { notes: [note(4, 36, 9)] }], tempos: [{ at: 0, seconds: .5 }, { at: 5, seconds: 1 }], meters: [], length: 6 }, { title: 'x' });
  assert.deepEqual(piece.notes.map(({ at, midi, hand }) => [at, midi, hand]), [[0, 48, 'L'], [0, 72, 'R'], [.5, 74, 'R']]);
  assert.equal(piece.notes[2].length, 1);
});

test('el trozo de teclado empieza y acaba donde un piano de verdad', () => {
  assert.deepEqual(keysFor([{ midi: 60 }, { midi: 67 }]), { low: 60, high: 76 });
  for (let midi = 21; midi <= 108; midi += 1) { const { low, high } = keysFor([{ midi }]); assert.ok(low <= midi && high >= midi && low >= 21 && high <= 108); }
});

test('esperando, la música se para en la nota que falta y un fallo no cuenta como acierto', () => {
  const piece = lesson('cinco-notas'); const judge = new PianoJudge(piece.notes, { waits: true });
  assert.equal(judge.limit(99), 0); assert.equal(judge.press(61, 0).kind, 'wrong'); assert.equal(judge.press(60, 0).kind, 'hit'); assert.ok(judge.limit(99) > 0);
  for (const { midi } of piece.notes.slice(1)) judge.press(midi, 0);
  assert.ok(judge.isDone); assert.ok(Math.abs(judge.result().notes - 16 / 17) < 1e-9);
});

test('a ritmo, el margen es el mismo en segundos de reloj a cualquier velocidad', () => {
  const piece = lesson('cinco-notas');
  for (const speed of [.5, 1]) {
    const judge = new PianoJudge(piece.notes, { waits: false, speed }); const answer = judge.press(60, .08 * speed);
    assert.equal(answer.kind, 'hit'); assert.ok(Math.abs(answer.off - .08) < 1e-9);
    assert.equal(new PianoJudge(piece.notes, { waits: false, speed }).press(60, .3 * speed).kind, 'wrong');
  }
});

test('en otra octava solo vale con un piano de verdad', () => {
  const { notes } = lesson('cinco-notas');
  assert.equal(new PianoJudge(notes, {}).press(48, 0).kind, 'wrong'); assert.equal(new PianoJudge(notes, {}).press(48, 0, { anyOctave: true }).kind, 'hit');
});

test('quien toca bien aprende todas las piezas, y lo que se repite solo se enseña una vez', () => {
  for (const { id } of PIANO_LESSONS) {
    const piece = lesson(id); const { coach, done } = lessonWith(piece, {});
    const { done: known, total } = coach.save(); assert.equal(known, total, id); assert.ok(done.every(({ told }) => told.passed), id);
  }
  const star = lessonWith(lesson('estrellita'), {}).done.filter(({ exercise }) => exercise.kind === 'learn');
  assert.ok(new Set(star.map(({ exercise }) => exercise.phrase)).size < lesson('estrellita').phrases.length);
});

test('quien falla siempre también termina la clase, y se le apunta lo que no sale', () => {
  for (const { id } of PIANO_LESSONS) { const { coach } = lessonWith(lesson(id), { fails: () => true }); assert.equal(coach.save().done, 0, id); assert.ok(coach.save().weak.length, id); }
});

test('si se atasca una nota, baja la velocidad y manda un ejercicio con ese trozo', () => {
  const piece = lesson('oda-a-la-alegria'); const coach = new PianoCoach(piece);
  while (coach.exercise.waits) coach.finish(play(piece, coach.exercise));
  const { exercise } = coach; const steps = notesIn(piece, exercise, 'R'); const stuck = steps[3].id;
  const told = coach.finish(play(piece, exercise, { fails: note => note.id === stuck || note.id === steps[4].id }));
  assert.equal(told.passed, false); assert.match(told.text, /Sol/);
  assert.equal(coach.exercise.kind, 'drill'); assert.ok(coach.exercise.waits);
  const drilled = notesIn(piece, coach.exercise, coach.exercise.hands); assert.ok(drilled.some(note => note.id === stuck)); assert.ok(drilled.length < steps.length);
  coach.finish(play(piece, coach.exercise)); assert.ok(coach.exercise.speed < exercise.speed);
});

test('si solo falla la izquierda, lo dice y el ejercicio es de esa mano', () => {
  const piece = lesson('canon'); const coach = new PianoCoach(piece);
  while (coach.exercise.waits) coach.finish(play(piece, coach.exercise));
  const told = coach.finish(play(piece, coach.exercise, { fails: note => note.hand === 'L' }));
  assert.match(told.text, /izquierda/);
  if (coach.exercise.kind === 'drill') assert.equal(coach.exercise.hands, 'L');
});

test('distingue quien se adelanta de quien llega tarde', () => {
  const piece = lesson('cinco-notas'); const coach = new PianoCoach(piece); const exercise = { ...coach.exercise, waits: false, speed: 1 };
  assert.match(coach.explain(play(piece, exercise, { late: .15 }), exercise), /tarde/); assert.match(coach.explain(play(piece, exercise, { late: -.15 }), exercise), /adelantas/);
});

test('otro día no se empieza de cero', () => {
  const piece = lesson('minueto'); const { coach } = lessonWith(piece, {}); const again = lessonWith(piece, {}, coach.save());
  assert.ok(again.done.every(({ exercise }) => exercise.kind !== 'learn')); assert.ok(again.done.length < lessonWith(piece, {}).done.length);
});

test('sin fallos no hay punto flaco', () => assert.equal(weakSpot({ steps: Array.from({ length: 6 }, () => ({ missed: [], wrong: [] })) }), null));

test('una canción guardada con su versión nota a nota se aprende tal cual, mano a mano', () => {
  const song = { id: 7, title: 'Patrón de un vídeo', artist: '', pianoPiece: {
    tempo: 120, beatsPerBar: 4,
    right: 'D5 A4 D5 G4 | C#5 A4 C#5 G4',
    left: 'D3 D3 D3 D3 | F#3 F#3 F#3 F#3' } };
  const piece = fromNotes(song);
  assert.equal(piece.id, 'notes:7');
  assert.deepEqual(piece.hands, ['R', 'L']);
  assert.deepEqual(piece.notes.filter(note => note.hand === 'R').map(note => note.midi), [74, 69, 74, 67, 73, 69, 73, 67]);
  assert.deepEqual(piece.notes.filter(note => note.hand === 'L').map(note => note.midi), [50, 50, 50, 50, 54, 54, 54, 54]);
  assert.equal(piece.tempo, 120);
  // Una sola mano también vale, y sin notas no hay pieza.
  assert.deepEqual(fromNotes({ title: 'Solo derecha', pianoPiece: { right: 'C4 E4 G4' } }).hands, ['R']);
  assert.throws(() => fromNotes({ title: 'Sin notas', pianoPiece: {} }), /no trae notas/);
});
