// Filtro de notas fantasma: notas que el modelo inventa y no suenan en el audio.
import assert from 'node:assert/strict';
import test from 'node:test';
import { filterGhostNotes, noteEnergyRatio } from '../src/audio/GhostNoteFilter.js';

const SR = 22050;
const freq = midi => 440 * 2 ** ((midi - 69) / 12);

/** Audio sintético: senos de las notas dadas {midi, start, end, amp}. */
function synth(notes, seconds = 2) {
  const samples = new Float32Array(Math.ceil(seconds * SR));
  for (const n of notes) {
    const f = freq(n.midi);
    for (let i = Math.floor(n.start * SR); i < Math.min(samples.length, n.end * SR); i++) {
      samples[i] += (n.amp ?? 0.5) * Math.sin((2 * Math.PI * f * i) / SR);
    }
  }
  return samples;
}

test('conserva la nota que suena y descarta la fantasma', () => {
  const audio = synth([{ midi: 60, start: 0.1, end: 0.9 }]); // Do central
  const notes = [
    { start: 0.1, end: 0.9, midi: 60, amp: 0.8 },
    { start: 0.1, end: 0.9, midi: 64, amp: 0.8 }, // Mi: no suena
    { start: 1.2, end: 1.8, midi: 67, amp: 0.8 }, // Sol en silencio
  ];
  const { kept, discarded, discardedCount } = filterGhostNotes(notes, audio, SR);
  assert.deepEqual(kept.map(n => n.midi), [60]);
  assert.deepEqual(discarded.map(n => n.midi), [64, 67]);
  assert.equal(discardedCount, 2);
  assert.ok(kept[0].energyRatio > 0.5);
  assert.ok(discarded.every(n => n.energyRatio < 0.08));
});

test('un acorde real conserva todas sus notas', () => {
  const chord = [60, 64, 67].map(midi => ({ midi, start: 0.1, end: 0.9, amp: 0.3 }));
  const audio = synth(chord);
  const { kept, discardedCount } = filterGhostNotes(chord, audio, SR);
  assert.equal(kept.length, 3);
  assert.equal(discardedCount, 0);
});

test('el umbral es configurable', () => {
  const audio = synth([{ midi: 60, start: 0.1, end: 0.9, amp: 0.5 }, { midi: 72, start: 0.1, end: 0.9, amp: 0.05 }]);
  const notes = [{ start: 0.1, end: 0.9, midi: 72 }];
  const ratio = noteEnergyRatio(notes[0], audio, SR);
  assert.ok(ratio > 0 && ratio < 0.2, `ratio=${ratio}`);
  assert.equal(filterGhostNotes(notes, audio, SR, { threshold: 0.001 }).kept.length, 1);
  assert.equal(filterGhostNotes(notes, audio, SR, { threshold: 0.5 }).kept.length, 0);
});

test('silencio total descarta todo y no explota', () => {
  const { kept, discardedCount } = filterGhostNotes(
    [{ start: 0, end: 1, midi: 60 }], new Float32Array(SR), SR);
  assert.equal(kept.length, 0);
  assert.equal(discardedCount, 1);
});
