import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlayAlong, chordAtCell, hasPlayableChords, parseMeter, patternsForMeter, splitLine } from '../src/playalong/PlayAlongModel.js';

const sheet = `[Intro]
[G] [Am7] [G/B] [G]

[Verse 1]
[G]Blackbird [Am7]singing in the [G/B]dead of night
[D]learn to [D#dim]fly
You were only waiting for this moment
[Chorus]
Oh [Em]Breakfast at Tiffany's and [C]bottles of bubbles`;

test('sections, bars and chords follow the sheet', () => {
  const m = buildPlayAlong({ lyricsChords: sheet, tempo: 94, timeSignature: '4/4' });
  assert.deepEqual(m.sections.map(s => s.label), ['Intro', 'Estrofa 1', 'Estribillo']);
  assert.deepEqual(m.chords, ['G', 'Am7', 'G/B', 'D', 'D#dim', 'Em', 'C']);
  assert.equal(m.meter.cellsPerBar, 8);
  assert.equal(m.sections[0].endBar - m.sections[0].startBar, 4, 'chord-only intro: one bar per chord');
  assert.equal(m.totalCells, m.bars.length * 8);
  assert.ok(Math.abs(m.cellSeconds - 60 / (94 * 2)) < 1e-9);
});

test('two short chord changes share one bar', () => {
  const m = buildPlayAlong({ lyricsChords: '[D]learn to [D#dim]fly', tempo: 100 });
  assert.equal(m.bars.length, 1);
  assert.deepEqual(m.bars[0].slots.map(s => [s.chord, s.startCell, s.endCell]), [['D', 0, 4], ['D#dim', 4, 8]]);
  assert.equal(chordAtCell(m, 5).chord, 'D#dim');
});

test('lyrics without chords keep the last chord and never vanish', () => {
  const m = buildPlayAlong({ lyricsChords: sheet, tempo: 94 });
  const held = m.bars.filter(b => b.slots.every(s => s.held));
  assert.ok(held.length >= 1);
  const words = m.bars.flatMap(b => b.lyrics.map(l => l.text)).join(' ');
  for (const w of ['Blackbird', 'singing', 'waiting', 'moment', 'Oh', 'Breakfast', 'bubbles']) assert.ok(words.includes(w), w);
});

test('words never overlap and stay inside the bar', () => {
  const m = buildPlayAlong({ lyricsChords: sheet, tempo: 94 });
  for (const bar of m.bars) {
    let end = 0;
    for (const item of bar.lyrics) {
      assert.ok(item.cell >= end, `overlap in bar ${bar.index}`);
      assert.ok(item.cell + item.span <= 8);
      end = item.cell + item.span;
    }
  }
});

test('transpose and bars per chord', () => {
  const m = buildPlayAlong({ lyricsChords: '[G]uno dos tres [C]cuatro cinco seis', tempo: 120 }, { transpose: 2, barsPerChord: 2 });
  assert.deepEqual(m.chords, ['A', 'D']);
  assert.equal(m.bars.length, 4);
});

test('meters and patterns', () => {
  assert.equal(parseMeter('6/8').cellsPerBar, 6);
  assert.equal(parseMeter('6/8').beatsPerBar, 2);
  assert.equal(parseMeter('3/4').family, 'triple');
  assert.equal(parseMeter('nonsense').cellsPerBar, 8);
  for (const meter of ['4/4', '3/4', '6/8', '2/4', '12/8'].map(parseMeter)) {
    for (const p of patternsForMeter(meter)) {
      assert.match(p.cells, /^[DU.]+$/);
      assert.equal(p.cells.length % meter.cellsPerBeat, 0);
      assert.equal(p.cells[0], 'D', 'every pattern starts on a downstroke');
    }
  }
});

test('section labels are not mistaken for chords', () => {
  assert.equal(hasPlayableChords({ lyricsChords: '[Chorus]\nla la la' }), false);
  assert.equal(hasPlayableChords({ lyricsChords: '[C]la' }), true);
  assert.equal(hasPlayableChords(null), false);
  assert.deepEqual(splitLine('Oh [Em]yeah [C]no').segments.map(s => s.chord), ['Em', 'C']);
});
