import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { gunzip, unpack } from '../src/data/Packed.js';

const HOME = new URL('../assets/data/library/', import.meta.url);

test('sin ayuda del navegador se lee lo mismo', async () => {
  for (const name of (await readdir(HOME)).filter((_, i) => i % 40 === 3)) {
    const text = await readFile(new URL(name, HOME));
    for (const level of [0, 1, 9]) assert.ok(Buffer.from(gunzip(new Uint8Array(gzipSync(text, { level })))).equals(text), `${name}, nivel ${level}`);
  }
  assert.equal(Buffer.from(gunzip(new Uint8Array(gzipSync('ñ', { strategy: 4 })))).toString(), 'ñ');
});

test('lo que no está comprimido se lee tal cual', async () => {
  assert.equal(await unpack(new TextEncoder().encode('[1,"á"]')), '[1,"á"]');
  assert.equal(await unpack(new Uint8Array(gzipSync('[1,"á"]')), { Stream: null }), '[1,"á"]');
  assert.equal(await unpack(new Uint8Array(gzipSync('[1,"á"]'))), '[1,"á"]');
});
