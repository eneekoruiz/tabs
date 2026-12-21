import test from 'node:test';
import assert from 'node:assert/strict';
import { VocalFeedback, signedFoldedCents } from '../src/audio/VocalFeedback.js';

const blocks = [];
for (let i = 0; i < 8; i += 1) blocks.push({ startTime: i * 500, duration: 450, midi: 60 + (i % 3), text: `la${i}` });
blocks.push({ startTime: 4400, duration: 1600, midi: 64, text: 'long' });
blocks.push({ startTime: 6300, duration: 500, midi: 62, text: 'end' });

function sing(fb, { offset = 0, lateMs = 0, fadeAt = 1, step = 20 } = {}) {
  for (let t = 0; t < 7000; t += step) {
    const block = blocks.find(b => t >= b.startTime && t < b.startTime + b.duration) || null;
    let midi = null;
    if (block) {
      const into = t - block.startTime;
      const voiced = into >= lateMs && into <= block.duration * (block.duration >= 900 ? fadeAt : 1);
      midi = voiced ? block.midi + offset / 100 : null;
    }
    fb.frame({ time: t, deltaMs: step, block, sungMidi: midi });
  }
}

test('signed cents fold octaves', () => {
  assert.equal(Math.round(signedFoldedCents(72.3, 60)), 30);
  assert.equal(Math.round(signedFoldedCents(59.6, 60)), -40);
});

test('breath points sit in the gaps after long phrases', () => {
  const fb = new VocalFeedback();
  fb.setBlocks(blocks);
  assert.ok(fb.breaths.length >= 1);
  assert.ok(fb.breaths.some(b => b.time === 3950 && b.phraseMs >= 2600));
});

test('a sharp singer is told to go down, a flat one to support', () => {
  const sharp = new VocalFeedback(); sharp.setBlocks(blocks); sing(sharp, { offset: 45 });
  assert.equal(sharp.summary().tips[0].kind, 'pitch');
  assert.match(sharp.summary().tips[0].title, /alto/);
  const flat = new VocalFeedback(); flat.setBlocks(blocks); sing(flat, { offset: -45 });
  assert.match(flat.summary().tips[0].title, /bajo/);
  assert.equal(flat.liveTip(2000)?.id ?? flat.liveTip(2000), flat.liveTip(2000)?.id);
});

test('late entries and fading long notes are reported', () => {
  const fb = new VocalFeedback(); fb.setBlocks(blocks); sing(fb, { lateMs: 260, fadeAt: 0.5 });
  const s = fb.summary();
  assert.ok(s.lateEntries >= 8, `late ${s.lateEntries}`);
  assert.ok(s.tips.some(t => t.kind === 'timing'));
  assert.equal(s.fades, 1);
  assert.ok(s.tips.some(t => t.kind === 'breath' && t.text.includes('long')));
});

test('a clean take gets encouragement, not invented problems', () => {
  const fb = new VocalFeedback(); fb.setBlocks(blocks); sing(fb, { offset: 3 });
  const s = fb.summary();
  assert.equal(s.tips.length, 1);
  assert.equal(s.tips[0].kind, 'good');
});

test('live tip warns before the breath and holds long enough to read', () => {
  const fb = new VocalFeedback(); fb.setBlocks(blocks);
  sing(fb, { offset: 0 });
  fb.reset();
  const tip = fb.liveTip(3200);
  assert.equal(tip?.kind, 'breath');
  assert.equal(fb.liveTip(3300)?.id, tip.id);
});
