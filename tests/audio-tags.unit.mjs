import assert from 'node:assert/strict'; import test from 'node:test'; import { readAudioName, readAudioTags } from '../src/data/AudioTags.js';
const latin = text => Uint8Array.from(text, char => char.charCodeAt(0)); const join = (...parts) => { const all = parts.flatMap(part => [...part]); return Uint8Array.from(all); }; const u32 = value => [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];
const file = (bytes, name) => new File([bytes], name);
test('ID3, M4A y FLAC', async () => {
  const frame = (id, value) => { const body = join([3], new TextEncoder().encode(value)); return join(latin(id), u32(body.length), [0, 0], body); }; const frames = join(frame('TIT2', 'Corazón'), frame('TPE1', 'Mía'), new Uint8Array(300)); const size = frames.length;
  assert.deepEqual(await readAudioTags(file(join(latin('ID3'), [3, 0, 0], [(size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127], frames), 'x.mp3')), { title: 'Corazón', artist: 'Mía' });
  const atom = (kind, body) => join(u32(body.length + 8), latin(kind), body); const data = value => atom('data', join(u32(1), u32(0), new TextEncoder().encode(value)));
  const mp4 = join(atom('ftyp', latin('M4A isom')), atom('moov', atom('udta', atom('meta', join(u32(0), atom('ilst', join(atom('\u00a9nam', data('Zombie')), atom('\u00a9ART', data('The Cranberries')))))))));
  assert.deepEqual(await readAudioTags(file(mp4, 'x.m4a')), { title: 'Zombie', artist: 'The Cranberries' });
  const le = value => [value & 255, value >> 8, 0, 0]; const note = value => join(le(value.length), latin(value)); assert.deepEqual(await readAudioTags(file(join(latin('fLaC'), new Uint8Array(20), note('ARTIST=Oasis'), note('TITLE=Wonderwall')), 'x.flac')), { title: 'Wonderwall', artist: 'Oasis' });
});
test('sin etiquetas, el nombre del archivo', () => {
  assert.deepEqual(readAudioName('03 - Oasis - Wonderwall (Official Video).mp3'), { artist: 'Oasis', title: 'Wonderwall' }); assert.deepEqual(readAudioName('Hey_Jude.m4a'), { artist: '', title: 'Hey Jude' });
});
