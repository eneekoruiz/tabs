// El profesor de piano sin pantalla: las piezas, quien juzga cada nota y quien decide lo siguiente.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PIANO_LESSONS } from '../src/learn/Lessons.js';
import { Coach, weakSpot } from '../src/learn/Coach.js';
import { Judge } from '../src/learn/Judge.js';
import { fromChords, fromLesson, fromMelody, fromMidi, keysFor, notesIn, readHand, voiceChord } from '../src/learn/Piece.js';
import { SingJudge, offKey } from '../src/learn/Judge.js';
import { fingersOf } from '../src/learn/Fingers.js';
import { fromHarmony, fromStrums, simplify } from '../src/learn/Piece.js';
import { buildPlayAlong } from '../src/playalong/PlayAlongModel.js';

const lesson = id => fromLesson(PIANO_LESSONS.find(item => item.id === id));

/** Un alumno: toca el ejercicio y falla las notas que diga `fails(note, exercise)`. */
function play(piece, exercise, { fails = () => false, late = 0 } = {}) {
  const judge = new Judge(notesIn(piece, exercise, exercise.hands), exercise);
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
  const coach = new Coach(piece, options); const done = [];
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
  const piece = lesson('cinco-notas'); const judge = new Judge(piece.notes, { waits: true });
  assert.equal(judge.limit(99), 0); assert.equal(judge.press(61, 0).kind, 'wrong'); assert.equal(judge.press(60, 0).kind, 'hit'); assert.ok(judge.limit(99) > 0);
  for (const { midi } of piece.notes.slice(1)) judge.press(midi, 0);
  assert.ok(judge.isDone); assert.ok(Math.abs(judge.result().notes - 16 / 17) < 1e-9);
});

test('a ritmo, el margen es el mismo en segundos de reloj a cualquier velocidad', () => {
  const piece = lesson('cinco-notas');
  for (const speed of [.5, 1]) {
    const judge = new Judge(piece.notes, { waits: false, speed }); const answer = judge.press(60, .08 * speed);
    assert.equal(answer.kind, 'hit'); assert.ok(Math.abs(answer.off - .08) < 1e-9);
    assert.equal(new Judge(piece.notes, { waits: false, speed }).press(60, .3 * speed).kind, 'wrong');
  }
});

test('en otra octava solo vale con un piano de verdad', () => {
  const { notes } = lesson('cinco-notas');
  assert.equal(new Judge(notes, {}).press(48, 0).kind, 'wrong'); assert.equal(new Judge(notes, {}).press(48, 0, { anyOctave: true }).kind, 'hit');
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
  const piece = lesson('oda-a-la-alegria'); const coach = new Coach(piece);
  while (coach.exercise.waits) coach.finish(play(piece, coach.exercise));
  const { exercise } = coach; const steps = notesIn(piece, exercise, 'R'); const stuck = steps[3].id;
  const told = coach.finish(play(piece, exercise, { fails: note => note.id === stuck || note.id === steps[4].id }));
  assert.equal(told.passed, false); assert.match(told.text, /Sol/);
  assert.equal(coach.exercise.kind, 'drill'); assert.ok(coach.exercise.waits);
  const drilled = notesIn(piece, coach.exercise, coach.exercise.hands); assert.ok(drilled.some(note => note.id === stuck)); assert.ok(drilled.length < steps.length);
  coach.finish(play(piece, coach.exercise)); assert.ok(coach.exercise.speed < exercise.speed);
});

test('si solo falla la izquierda, lo dice y el ejercicio es de esa mano', () => {
  const piece = lesson('canon'); const coach = new Coach(piece);
  while (coach.exercise.waits) coach.finish(play(piece, coach.exercise));
  const told = coach.finish(play(piece, coach.exercise, { fails: note => note.hand === 'L' }));
  assert.match(told.text, /izquierda/);
  if (coach.exercise.kind === 'drill') assert.equal(coach.exercise.hands, 'L');
});

test('distingue quien se adelanta de quien llega tarde', () => {
  const piece = lesson('cinco-notas'); const coach = new Coach(piece); const exercise = { ...coach.exercise, waits: false, speed: 1 };
  assert.match(coach.explain(play(piece, exercise, { late: .15 }), exercise), /tarde/); assert.match(coach.explain(play(piece, exercise, { late: -.15 }), exercise), /adelantas/);
});

test('otro día no se empieza de cero', () => {
  const piece = lesson('minueto'); const { coach } = lessonWith(piece, {}); const again = lessonWith(piece, {}, coach.save());
  assert.ok(again.done.every(({ exercise }) => exercise.kind !== 'learn')); assert.ok(again.done.length < lessonWith(piece, {}).done.length);
});

test('sin fallos no hay punto flaco', () => assert.equal(weakSpot({ steps: Array.from({ length: 6 }, () => ({ missed: [], wrong: [] })) }), null));

const SONG = { title: 'Prueba', artist: 'Yo', lyricsChords: '[Verse]\n[Bb]uno dos [Fm7]tres\n[Eb]cuatro [F]cinco\n[Bb]seis siete [Fm7]ocho\n[Eb]nueve [F]diez' };
const MODEL = buildPlayAlong({ ...SONG, tempo: 96, timeSignature: '4/4' });

test('los tres niveles de piano van de menos a más notas, y el fácil es de una mano', () => {
  const [easy, normal, hard] = ['easy', 'normal', 'hard'].map(level => fromChords(SONG, MODEL, level));
  assert.deepEqual(easy.hands, ['R']); assert.deepEqual(normal.hands, ['R', 'L']); assert.deepEqual(hard.hands, ['R', 'L']);
  assert.ok(easy.notes.length < normal.notes.length && normal.notes.length < hard.notes.length);
  assert.ok(!easy.notes.some(note => note.chord === 'Fm7')); assert.ok(normal.notes.some(note => note.chord === 'Fm7'));
  assert.equal(new Set([easy.id, normal.id, hard.id]).size, 3); assert.equal(normal.id, 'chords:Prueba|Yo');
  assert.equal(easy.lines[0].text, 'uno dos tres'); assert.equal(easy.length, normal.length);
});

test('en la guitarra, el nivel fácil busca la cejilla y el difícil lleva rasgueo', () => {
  const easy = fromStrums(SONG, MODEL, 'guitar', 'easy'); const hard = fromStrums(SONG, MODEL, 'guitar', 'hard');
  assert.ok(easy.capo > 0); assert.ok(!easy.notes.some(note => note.label === 'Bb'));
  // Con cejilla, las cuerdas suenan a los acordes de la canción.
  for (const { sounding, pitches } of easy.chords) assert.ok(pitches.some(midi => midi % 12 === { Bb: 10, Fm: 5, Eb: 3, F: 5 }[sounding]), sounding);
  assert.ok(hard.notes.some(note => note.stroke === 'U')); assert.ok(hard.notes.length > easy.notes.length * 2); assert.ok(easy.backing.length);
});

test('un golpe con otro acorde es un fallo, y lo explica con sus nombres', () => {
  const piece = fromStrums(SONG, MODEL, 'guitar'); const coach = new Coach(piece); const { exercise } = coach;
  const judge = new Judge(notesIn(piece, exercise), exercise); const [first] = judge.steps; const other = piece.notes.find(note => note.midi !== first.notes[0].midi);
  assert.equal(judge.press(other.midi, 0).kind, 'wrong'); for (const step of judge.steps) judge.press(step.notes[0].midi, step.at);
  assert.equal(coach.explain(judge.result(), exercise), `Donde va Bb ha sonado ${other.label}.`);
});

test('la segunda voz siempre es del acorde y se mueve poco', () => {
  const { notes, kind } = fromHarmony(SONG, MODEL); assert.equal(kind, 'voice');
  const inside = { Bb: [10, 2, 5], Fm7: [5, 8, 0], Eb: [3, 7, 10], F: [5, 9, 0] };
  notes.forEach((note, i) => { assert.ok(inside[note.chord].includes(note.midi % 12)); if (i) assert.ok(Math.abs(note.midi - notes[i - 1].midi) <= 5); });
});

test('cantar vale en cualquier octava, si la nota se mantiene', () => {
  assert.ok(Math.abs(offKey(48.2, 60) - .2) < 1e-9); assert.ok(Math.abs(offKey(71.9, 60) + .1) < 1e-9);
  const { notes } = lesson('cinco-notas'); const waits = new SingJudge(notes, { waits: true });
  assert.equal(waits.sing(48, 0, .05).kind, 'near'); let answer; for (let i = 0; i < 8; i += 1) { answer = waits.sing(48.1, 0, .05); if (answer.kind === 'hit') break; }
  assert.equal(answer.kind, 'hit'); assert.equal(waits.next, 1);
  for (let i = 0; i < 20; i += 1) waits.sing(55, 0, .05);
  assert.equal(waits.next, 1); assert.ok(waits.steps[1].wrong.length);
});

test('a ritmo, cantar entero da todas las notas, y callarse, ninguna', () => {
  const { notes } = lesson('cinco-notas');
  for (const isSinging of [true, false]) {
    const judge = new SingJudge(notes, { waits: false, speed: 1 });
    for (let at = 0; !judge.isDone; at += .03) { judge.sing(isSinging ? notes.findLast(note => note.at <= at).midi - 12 : null, at, .03); judge.advance(at); }
    const { notes: score, rhythm } = judge.result(); assert.equal(score, isSinging ? 1 : 0); if (isSinging) assert.equal(rhythm, 1);
  }
});

test('los dedos, como en un método', () => {
  const line = midis => midis.map((midi, id) => ({ id, midi, at: id * .5, length: .5 })); const chord = midis => midis.map((midi, id) => ({ id, midi, at: 0, length: 1 }));
  const read = (notes, hand) => { const fingers = fingersOf(notes, hand); return notes.map(note => fingers.get(note.id)).join(''); };
  assert.equal(read(line([60, 62, 64, 65, 67, 69, 71, 72]), 'R'), '12312345'); assert.equal(read(line([48, 50, 52, 53, 55, 57, 59, 60]), 'L'), '54321321');
  assert.equal(read(chord([60, 64, 67]), 'R'), '135'); assert.equal(read(chord([48, 52, 55]), 'L'), '531');
});

test('se puede empezar por la frase que se quiera, aunque ya saliera', () => {
  const piece = lesson('oda-a-la-alegria'); const known = lessonWith(piece, {}).coach.save(); const coach = new Coach(piece, known); coach.goTo(3);
  assert.equal(coach.exercise.phrase, 3); assert.equal(coach.exercise.kind, 'learn'); assert.ok(coach.exercise.waits);
});

test('simplificar deja una nota por mano y no cambia lo que dura', () => {
  const piece = lesson('minueto'); const easy = simplify(piece); assert.ok(easy.notes.length < piece.notes.length); assert.ok(Math.abs(easy.length - piece.length) < .01);
  for (const hand of ['R', 'L']) { const ats = easy.notes.filter(note => note.hand === hand).map(note => note.at); assert.equal(new Set(ats).size, ats.length); }
});
