// Aprender guitarra sin pantalla: la tablatura nota a nota de una canción guardada.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fromTab, readTab } from '../src/guitar/GuitarPiece.js';

const TAB = `e|----8----11----8----|
B|----9----9----9----|
G|----8----8----7----|
D|----10----10----8h10----|
A|-------------------|
E|-------------------|`;

test('una tablatura se lee cuerda a cuerda, con su técnica', () => {
  const notes = readTab(TAB);
  assert.equal(notes.length, 13);
  assert.deepEqual(notes.filter(note => note.string === 1).map(note => note.fret), [8, 11, 8]);
  assert.equal(notes.find(note => note.technique === 'h').fret, 10);
});

test('la pieza de guitarra suena a su tempo, con cejilla y enlace al vídeo', () => {
  const piece = fromTab({ id: 3, title: 'Riff de un vídeo', artist: '', sourceUrl: 'https://example.invalid/v',
    guitarPiece: { tempo: 120, capo: 2, tab: TAB } });
  assert.equal(piece.id, 'tab:3');
  assert.equal(piece.sourceUrl, 'https://example.invalid/v');
  assert.equal(piece.notes[0].midi, 64 + 8 + 2);
  assert.ok(piece.steps.length > 1 && piece.length > 0);
  assert.throws(() => fromTab({ title: 'Sin tab', guitarPiece: { tab: '' } }), /no trae tablatura/);
});
