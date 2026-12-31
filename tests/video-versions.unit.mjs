// Las versiones con vídeo: que la lista esté bien, que cada una caiga en su canción y que la agrupación privada no duplique.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isVideoVersion, videoCode } from '../src/data/VideoLink.js';
import { sheetOf, toSong, VideoVersions } from '../src/data/VideoVersions.js';
import { Library } from '../src/data/Library.js';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { SongSearch } = await import('../src/data/SongSearch.js');
const { addSavedVideos } = await import('../src/data/SavedVideos.js');
const { videoNotice } = await import('../src/ui/lyrics/SheetNotes.js');
const read = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url)));
const pack = read('assets/data/videos/versions.json');
const videos = new VideoVersions({ read: async () => pack });

/** Un dispositivo de mentira: canciones y repertorios. */
function device() {
  let next = 1; const store = { songs: [], getAllSongsMetadata: async () => store.songs.map(song => ({ ...song })),
    saveSongsBatch: async list => { store.songs.push(...list.map(song => ({ ...song, id: next++ }))); } };
  const lists = { setlists: [], loadAllSetlists: async () => lists.setlists,
    createSetlist: async (name, songIds) => { const list = { id: lists.setlists.length + 1, name, songIds }; lists.setlists.push(list); return list; },
    updateSetlist: async (id, change) => change(lists.setlists.find(list => list.id === id)) };
  return { store, lists, add: () => addSavedVideos({ videos, store, lists }) };
}
const library = new Library({ read: async name => read(`assets/data/library/${name}`) });
const searchWith = store => new SongSearch({ catalogue: library, store, videos }).open();

test('la lista trae los 172 vídeos, sin repetir ninguno', () => {
  const codes = pack.versions.flatMap(({ url, alternates = [] }) => [url, ...alternates].map(videoCode));
  assert.equal(pack.versions.length, 172); assert.ok(codes.every(Boolean)); assert.equal(new Set(codes).size, codes.length);
  assert.equal(pack.versions.filter(({ instrument }) => instrument === 'guitar').length, 31); assert.equal(pack.versions.filter(({ chords }) => chords).length, 7);
  assert.doesNotMatch(sheetOf({}), /\[/);
});

test('el mismo vídeo se reconoce se escriba como se escriba', () => {
  for (const url of ['https://www.instagram.com/reel/Dc6PjutjRxZ/', 'https://instagram.com/p/Dc6PjutjRxZ?igsh=abc', 'https://www.instagram.com/aupiano.fr/reel/Dc6PjutjRxZ/']) assert.equal(videoCode(url), 'Dc6PjutjRxZ');
  assert.equal(videoCode('https://example.com/reel/Dc6PjutjRxZ/'), ''); assert.equal(videoCode(null), '');
});

test('una canción de la biblioteca con vídeo tiene Versión 1 y Versión 2, y sigue saliendo una sola vez al buscar', async () => {
  const { store } = device(); const songs = await searchWith(store);
  const original = songs.find('Piano Man', 'Billy Joel'); assert.ok(original.catalogId);
  assert.deepEqual(songs.versionsOf(original).map(({ about, isCurrent, target }) => [about, isCurrent, target.version]), [['Acordes', true, 'library'], ['Piano · principiante', false, 'Dc6PjutjRxZ']]);
  assert.equal(songs.versionCount(original), 2);
  await store.saveSongsBatch([toSong(videos.byCode.get('Dc6PjutjRxZ'))]); await songs.readOwn();
  assert.deepEqual(songs.versionsOf(store.songs[0]).map(({ isCurrent }) => isCurrent), [false, true]);
  assert.equal(songs.search({ query: 'piano man billy joel' }).songs.filter(({ title, artist }) => title === 'Piano Man' && artist === 'Billy Joel').length, 1);
  assert.equal(songs.added.length, 0); assert.ok(songs.find('Piano Man', 'Billy Joel').catalogId);
});

test('la que no está en la biblioteca entra con todas sus versiones', async () => {
  const songs = await searchWith(device().store);
  const [canon, ...others] = songs.search({ query: 'canon in d pachelbel' }).songs.filter(({ isExtra }) => isExtra);
  assert.equal(canon.title, 'Canon in D'); assert.equal(others.length, 0); assert.equal(songs.versionsOf(canon).length, 6);
  assert.ok(!songs.search({}).songs.some(({ isExtra }) => isExtra), 'sin buscar nada no tapan las más conocidas');
});

test('una canción propia con el mismo título y artista es otra versión', async () => {
  const { store } = device(); store.songs.push({ id: 7, title: 'piano man', artist: 'Billy Joel', contentSource: 'user', chords: 'C G' });
  const songs = await searchWith(store);
  assert.deepEqual(songs.versionsOf(store.songs[0]).map(({ about, isCurrent }) => [about, isCurrent]), [['Acordes', false], ['Piano · principiante', false], ['Tuya', true]]);
});

test('si falta la lista de vídeos, el cancionero funciona igual', async () => {
  const { warn } = console; console.warn = () => {};
  try {
    const songs = await new SongSearch({ catalogue: library, store: device().store, videos: new VideoVersions({ read: async () => { throw new Error('sin red'); } }) }).open();
    assert.equal(songs.versionsOf(songs.find('Piano Man', 'Billy Joel')).length, 1);
  } finally { console.warn = warn; }
});

test('la agrupación privada crea dos repertorios; repetirla no duplica ni toca lo que se haya cambiado', async () => {
  const { store, lists, add } = device(); await Promise.all([add(), add()]);
  assert.equal(store.songs.length, 172); assert.ok(store.songs.every(isVideoVersion));
  assert.deepEqual(lists.setlists.map(({ songIds }) => songIds.length), [141, 31]);
  store.songs[0].lyricsChords = '[C]Mis acordes'; lists.setlists[0].songIds.shift(); lists.setlists[0].name = 'Para el piano';
  assert.deepEqual(await add(), { added: 0, total: 172 });
  assert.equal(store.songs[0].lyricsChords, '[C]Mis acordes'); assert.deepEqual(lists.setlists.map(({ name, songIds }) => [name, songIds.length]), [['Para el piano', 140], ['Vídeos · Guitarra', 31]]);
});

test('la ficha enlaza el vídeo y no deja pasar HTML ni otras direcciones', () => {
  const song = toSong({ title: 'X', artist: '', instrument: 'piano', url: 'https://www.instagram.com/reel/Dc6PjutjRxZ/', author: '<b>yo', technique: 'riff; <i>' });
  assert.match(videoNotice(song), /href="https:\/\/www\.instagram\.com\/reel\/Dc6PjutjRxZ\/"/); assert.doesNotMatch(videoNotice(song), /<b>|<i>/);
  assert.equal(videoNotice({ ...song, sourceUrl: 'javascript:alert(1)' }), ''); assert.equal(videoNotice({ title: 'X' }), '');
});
