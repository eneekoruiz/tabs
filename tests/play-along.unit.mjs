import test from 'node:test';
import assert from 'node:assert/strict';
import { CHORD_COLORS, buildPlayAlong, chordAtCell, hasPlayableChords, parseMeter, patternsForMeter, splitLine } from '../src/playalong/PlayAlongModel.js';
import { buildKaraokeTimeline } from '../src/audio/KaraokeTimeline.js';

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
      assert.match(p.cells, /^(?:[DU.]+|[BTP]+)$/, 'strumming or picking, never both');
      assert.equal(p.cells.length % meter.cellsPerBeat, 0);
      assert.ok(p.cells[0] === 'D' || p.cells[0] === 'B', 'every pattern starts on a downstroke or the bass');
    }
  }
});

test('section labels are not mistaken for chords', () => {
  assert.equal(hasPlayableChords({ lyricsChords: '[Chorus]\nla la la' }), false);
  assert.equal(hasPlayableChords({ lyricsChords: '[C]la' }), true);
  assert.equal(hasPlayableChords(null), false);
  assert.deepEqual(splitLine('Oh [Em]yeah [C]no').segments.map(s => s.chord), ['Em', 'C']);
});

test('every chord colour reads at 4.5:1 on the card and on the paper', () => {
  // Chord names are drawn in their colour on these two surfaces (cards, the
  // current chord and the slot names over the bars).
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const colour of CHORD_COLORS) {
    for (const surface of ['#fbf8f1', '#f3ede2']) {
      assert.ok(contrast(colour, surface) >= 4.5, `${colour} on ${surface}: ${contrast(colour, surface).toFixed(2)}`);
    }
  }
});

test('a line with only «♪» is music without words, not a lyric that lasts nothing', () => {
  const song = { title: 'x', tempo: 120, lyricsChords: '[Verse]\n[C]I would do it [G]all again\n[Am]♪\n[F]…\n♪\n[C]The things you [G]did to me' };
  const model = buildPlayAlong(song);
  assert.deepEqual(model.lyricLines.map(line => line.text), ['I would do it all again', 'The things you did to me']);
  assert.ok(model.bars.every(bar => bar.slots.length && bar.slots.every(slot => slot.endCell > slot.startCell)), 'todos los compases tienen acorde');
  assert.ok(model.lyricLines[1].startBar - model.lyricLines[0].endBar >= 2, 'los acordes sin letra ocupan su sitio');
  const timeline = buildKaraokeTimeline(song);
  assert.deepEqual(timeline.lyricLines.map(line => line.text), ['I would do it all again', 'The things you did to me']);
});
