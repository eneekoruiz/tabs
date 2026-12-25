import assert from 'node:assert/strict'; import test from 'node:test'; import { readAsk } from '../src/data/AskSongs.js';
test('se entiende lo que se pide con palabras', () => {
  assert.deepEqual(readAsk('quiero canciones de rock fáciles en español').change, { level: 0, spanish: true, genre: 'Rock' });
  assert.deepEqual(readAsk('Lentas en Sol').change, { key: 'G', pace: 'slow' });
  assert.deepEqual(readAsk('algo movido en la menor con pocos acordes').change, { key: 'Am', pace: 'fast', few: true });
  assert.deepEqual(readAsk('baladas latinas sin conexión').change, { offline: true, pace: 'slow', genre: 'Latin' });
  assert.equal(readAsk('canciones parecidas a Zombie').like, 'zombie');
});
test('un título no se confunde con una petición', () => {
  for (const title of ['Wonderwall', 'La Flaca', 'Hey Jude', 'Mi gran noche', 'Let it be']) assert.equal(readAsk(title), null, title);
  assert.equal(readAsk('pop de Madonna').rest, 'madonna'); assert.ok(readAsk('We will rock you').rest.length > 3);
});
