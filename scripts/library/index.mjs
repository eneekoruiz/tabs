/**
 * Rehace assets/data/library/index.json a partir de las hojas y comprueba que estén bien.
 *   node scripts/library/index.mjs           escribe el índice
 *   node scripts/library/index.mjs --check   solo comprueba (CI)
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { SHARDS, shardName, shardOf, songId } from '../../src/data/Library.js';
import { ChordProParser } from '../../src/ui/lyrics/ChordProParser.js';
import { chordEvents, estimateKey } from '../../src/data/catalog/HarmonyCheck.js';
import { songLevel } from '../../src/tools/chord/ChordLevel.js';

const ROOT = new URL('../../assets/data/library/', import.meta.url);

/** Todas las hojas de la biblioteca, en el orden de los archivos. */
export async function readLibrary() {
  const songs = [];
  for (let number = 0; number < SHARDS; number += 1) {
    const rows = JSON.parse(await readFile(new URL(shardName(number), ROOT), 'utf8').catch(() => '[]'));
    songs.push(...rows.map(row => ({ ...row, shard: number })));
  }
  return songs;
}

/** Lo que está mal en las hojas: sitio, identificador, repetidas o vacías. */
export function problems(songs) {
  const found = []; const seen = new Set();
  for (const song of songs) {
    const name = `${song.title} — ${song.artist}`;
    if (!song.title || !song.artist || !song.genre) found.push(`${name}: faltan datos`);
    if (song.id !== songId(song)) found.push(`${name}: su identificador debería ser ${songId(song)}`);
    if (song.shard !== shardOf(song.artist)) found.push(`${name}: va en ${shardName(shardOf(song.artist))}`);
    if (seen.has(song.id)) found.push(`${name}: repetida`);
    if (!/[\p{L}\p{N}]/u.test(String(song.sheet).replace(/\{[^}]*\}/g, ''))) found.push(`${name}: hoja vacía`);
    if (/\[\d+:\d+|[♪\r\0]/.test(song.sheet)) found.push(`${name}: marcas que no son letra`);
    seen.add(song.id);
  }
  return found;
}

/** El tono que marcan los acordes de la hoja, p. ej. "G" o "Em"; 0 si no tiene bastantes. */
function keyOf(sheet) {
  const { events } = chordEvents(sheet);
  return events.length > 2 ? estimateKey(events).name : 0;
}

/** El índice que lee la app. Las filas se acortan quitando los huecos del final. */
export function buildIndex(songs) {
  const artists = [...new Set(songs.map(song => song.artist))].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }) || (a < b ? -1 : 1));
  const genres = [...new Set(songs.map(song => song.genre))].sort();
  const at = new Map(artists.map((name, i) => [name, i]));
  const rows = songs.map(song => {
    const chords = ChordProParser.extractUniqueChords(song.sheet).join(' ');
    const row = [song.id.replace('catalog_', ''), song.title, at.get(song.artist), genres.indexOf(song.genre), chords || 0, keyOf(song.sheet),
      chords ? songLevel(chords, 'guitar') * 3 + songLevel(chords, 'ukulele') : 0, song.tempo || 0, song.meter || 0, song.popularity || 0];
    while (!row.at(-1)) row.pop();
    return row;
  }).sort((a, b) => a[2] - b[2] || a[1].localeCompare(b[1], 'es', { sensitivity: 'base', numeric: true }) || (a[0] < b[0] ? -1 : 1));
  return `{"artists":${JSON.stringify(artists)},\n"genres":${JSON.stringify(genres)},\n"songs":[\n${rows.map(row => JSON.stringify(row)).join(',\n')}\n]}\n`;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const songs = await readLibrary(); const wrong = problems(songs); const index = buildIndex(songs);
  const extra = (await readdir(ROOT)).filter(name => name !== 'index.json' && !/^(0\d\d|1[01]\d|12[0-7])\.json$/.test(name));
  wrong.push(...extra.map(name => `${name}: sobra`));
  if (process.argv.includes('--check')) {
    if (await readFile(new URL('index.json', ROOT), 'utf8').catch(() => '') !== index) wrong.push('El índice no corresponde a las hojas: ejecuta node scripts/library/index.mjs');
  } else await writeFile(new URL('index.json', ROOT), index);
  if (wrong.length) { console.error(wrong.slice(0, 40).join('\n')); process.exitCode = 1; }
  console.log(`${songs.length} canciones · ${songs.filter(song => ChordProParser.extractUniqueChords(song.sheet).length).length} con acordes · índice de ${Math.round(index.length / 1024)} KB`);
}
