import assert from 'node:assert/strict'; import test from 'node:test'; import { createRequire } from 'node:module';
import { writeSongScore } from '../src/score/SongScore.js';
const alphaTab = createRequire(import.meta.url)('@coderline/alphatab');
const read = tex => alphaTab.importer.ScoreLoader.loadAlphaTex(tex, new alphaTab.Settings());
/** Cada compás de cada pentagrama tiene que durar lo que dice la clave, ni más ni menos. */
function check(score) { for (const track of score.tracks) for (const staff of track.staves) for (const bar of staff.bars) { const wanted = bar.masterBar.calculateDuration(); const got = bar.voices[0].beats.reduce((sum, beat) => sum + beat.playbackDuration, 0); assert.equal(got, wanted, `${track.name}, compás ${bar.index + 1}`); } }
const sheet = '[Estrofa]\n[Am]Uno dos tres [F]cuatro cinco\n[C]Seis y siete [G]ocho y nueve\n[Estribillo]\n[Am]Diez once [F]doce trece\n[C]Catorce [G]quince';

test('cualquier canción con acordes tiene partitura de piano y de guitarra, con su letra', () => {
  for (const timeSignature of ['4/4', '3/4', '6/8']) {
    const { tex, hasMelody } = writeSongScore({ title: 'Una "prueba" \\track', artist: 'Nadie', lyricsChords: sheet, tempo: 100, timeSignature, key: 'Am' }); const score = read(tex);
    assert.equal(hasMelody, false); assert.deepEqual(score.tracks.map(track => track.name), ['Piano', 'Guitarra']); assert.equal(score.tracks[0].staves.length, 2); check(score);
    const said = score.tracks[0].staves[0].bars.flatMap(bar => bar.voices[0].beats.flatMap(beat => beat.lyrics || [])).join(' '); for (const word of ['Uno', 'cuatro', 'Catorce', 'quince']) assert.match(said, new RegExp(word));
  }
});

test('con la melodía escrita, delante va lo que se canta, con la palabra de cada nota', () => {
  const melody = Array.from({ length: 48 }, (_, i) => ({ startTime: 2000 + i * 300, duration: i % 4 === 3 ? 180 : 290, midi: 57 + [0, 3, 7, 5][i % 4] }));
  const { tex, hasMelody } = writeSongScore({ title: 'Otra', artist: 'Nadie', lyricsChords: sheet, tempo: 100, timeSignature: '4/4', key: 'Am' }, { melody }); const score = read(tex);
  assert.equal(hasMelody, true); assert.equal(score.tracks[0].name, 'Melodía'); check(score);
  const beats = score.tracks[0].staves[0].bars.flatMap(bar => bar.voices[0].beats); assert.equal(beats.filter(beat => beat.notes.length && !beat.notes[0].isTieDestination).length, 48); assert.ok(beats.some(beat => beat.lyrics?.length));
});

test('sin acordes ni melodía no se inventa nada', () => assert.equal(writeSongScore({ title: 'Nada', lyricsChords: 'solo letra' }), null));
