// Guardar de golpe las letras de una lista: sin repetir preguntas, sin abusar y sin perder lo hecho si algo falla.
import assert from 'node:assert/strict';
import test from 'node:test';

const store = new Map();
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) };
const { AT_ONCE, LyricsKeeper } = await import('../src/data/LyricsKeeper.js');
const { bringLyrics } = await import('../src/data/MissingLyrics.js');

const list = count => Array.from({ length: count }, (_, i) => ({ id: `s${i}`, catalogId: `s${i}`, title: `Canción ${i}`, artist: 'Yo', hasLyrics: i % 5 === 0 }));
const keeperWith = answer => {
  const asked = []; const saved = [];
  const keeper = new LyricsKeeper({ pause: 0, open: async ({ id, title, artist }) => ({ song: { id, title, artist }, page: { kind: 2, sheet: '[C] [G]' } }), bring: (song, page) => bringLyrics(song, page, { find: async ({ title }) => { asked.push(title); return answer(title); }, store: { saveSong: async song => { saved.push(song.id); } } }) });
  return { keeper, asked, saved };
};
const LYRICS = { source: 'LRCLIB', id: 1, seconds: 0, plain: 'una línea\notra línea', synced: '' };

test('trae las que faltan, y ninguna que ya esté', async () => {
  store.clear(); const { keeper, asked, saved } = keeperWith(() => LYRICS); const result = await keeper.save(list(20));
  assert.deepEqual([result.done, result.total, result.stopped], [16, 16, '']); assert.equal(asked.length, 16); assert.equal(saved.length, 16);
});

test('nunca más de cien seguidas', async () => { store.clear(); assert.equal((await keeperWith(() => LYRICS).keeper.save(list(400))).total, AT_ONCE); });

test('las que no existen no se vuelven a preguntar', async () => {
  store.clear(); const { keeper, asked } = keeperWith(() => null); await keeper.save(list(6)); assert.equal(asked.length, 4); assert.equal(keeper.missing(list(6)).length, 0);
  await keeper.save(list(6)); assert.equal(asked.length, 4);
});

test('si el servicio no responde se para, y esas se podrán pedir otra vez', async () => {
  store.clear(); const { keeper, asked } = keeperWith(() => { throw new Error('503'); }); const { stopped, done } = await keeper.save(list(50));
  assert.equal(stopped, 'failed'); assert.ok(asked.length <= 4); assert.ok(done < 4); assert.equal(keeper.missing(list(50)).length, 40);
});

test('se puede parar a mitad', async () => {
  store.clear(); const { keeper } = keeperWith(title => { if (title === 'Canción 3') keeper.cancel(); return LYRICS; }); const { stopped, done } = await keeper.save(list(50));
  assert.equal(stopped, 'cancelled'); assert.equal(done, 3);
});
