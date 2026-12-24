import test from 'node:test';
import assert from 'node:assert/strict';
import { keyName, spellChord } from '../src/tools/chord/ChordSpelling.js';
import { describeKey } from '../src/tools/chord/ChordDegrees.js';
import { ChordProParser } from '../src/ui/lyrics/ChordProParser.js';
import { chordEvents, estimateKey } from '../src/data/catalog/HarmonyCheck.js';
import { notePitchClass, parseChord } from '../src/tools/chord/ChordTheory.js';

const major = tonic => ({ tonic, mode: 'major' });
const minor = tonic => ({ tonic, mode: 'minor' });
const all = (names, key, up) => names.split(' ').map(name => spellChord(name, key, up)).join(' ');

test('cada nota se escribe como toca en el tono de la canción', () => {
  assert.equal(all('F A# C Dm A#/D', major(5)), 'F Bb C Dm Bb/D');
  assert.equal(all('D# G# A# Cm', minor(0)), 'Eb Ab Bb Cm');
  assert.equal(all('E A B C#m G#m', major(4)), 'E A B C#m G#m');
  assert.equal(all('B E F# Abm Dbm', major(11)), 'B E F# G#m C#m');
  assert.equal(all('Gb Bbm Ebm7', major(6)), 'F# A#m D#m7');
});

test('un acorde prestado también: el ♭VII de Do es Si♭ y el III de Mi menor sigue siendo Si', () => {
  assert.equal(all('C A# F G#', major(0)), 'C Bb F Ab');
  assert.equal(all('Em B7 Ebdim', minor(4)), 'Em B7 D#dim'); assert.equal(all('Am E/Ab A#', minor(9)), 'Am E/G# Bb');
});

test('al transponer se escribe para el tono nuevo', () => {
  assert.equal(all('G D Em C', major(7), 1), 'Ab Eb Fm Db');
  assert.equal(all('C G Am F', major(0), 5), 'F C Dm Bb');
  assert.equal(all('C G/B Am F', major(0), -1), 'B F#/A# G#m E');
});

test('transponer nunca cambia la nota que suena, en ningún tono', () => {
  for (let tonic = 0; tonic < 12; tonic += 1) for (const mode of ['major', 'minor']) for (let up = -12; up <= 12; up += 1) for (const name of ['C', 'C#m7', 'Db', 'D#dim', 'Ebmaj7/G', 'F#sus4', 'Gb', 'Ab7', 'A#', 'Bbm/F']) {
    const before = parseChord(name); const after = parseChord(spellChord(name, { tonic, mode }, up));
    assert.equal(after.rootPc, (((before.rootPc + up) % 12) + 12) % 12); assert.equal(after.suffix, before.suffix);
    if (before.bass) assert.equal(after.bassPc, (((before.bassPc + up) % 12) + 12) % 12);
  }
});

test('sin tono se deja como está', () => {
  assert.equal(spellChord('A#', null, 3), 'A#');
  assert.equal(ChordProParser.transposeChord('A#', 0), 'A#');
});

test('el nombre del tono usa las mismas notas que sus acordes', () => {
  for (let tonic = 0; tonic < 12; tonic += 1) for (const mode of ['major', 'minor']) {
    const key = { tonic, mode }; const name = keyName(key).replace('m', '');
    assert.equal(notePitchClass(name), tonic); assert.equal(spellChord(name, key), name);
  }
  assert.equal(describeKey(major(1)), 'Db'); assert.equal(describeKey(minor(1)), 'C#m');
  assert.equal(describeKey(major(1), { notation: 'latin' }), 'Re♭ mayor');
  assert.equal(describeKey(minor(9), { notation: 'latin', semitones: 1 }), 'Si♭ menor');
});

test('una hoja subida medio tono se lee con bemoles', () => {
  const sheet = '[G]La [D]noche [Em]cae [C]ya [G]';
  const key = estimateKey(chordEvents(sheet).events);
  assert.deepEqual(ChordProParser.extractUniqueChords(sheet, 1, 0, undefined, key), ['Ab', 'Eb', 'Fm', 'Db']);
  assert.match(ChordProParser.parseToHtml(sheet, { semitones: 1, key }), /data-chord="Db"/);
});
