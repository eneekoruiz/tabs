/**
 * Rehace assets/data/library/index.json a partir de las hojas y comprueba que estén bien.
 *   node scripts/library/index.mjs           escribe el índice
 *   node scripts/library/index.mjs --check   solo comprueba (CI)
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { artistKey, KIND, SHARDS, shardName, shardOf, songId, ZERO } from '../../src/data/Library.js';
import { ChordProParser } from '../../src/ui/lyrics/ChordProParser.js';
import { chordEvents, estimateKey } from '../../src/data/catalog/HarmonyCheck.js';
import { songLevel } from '../../src/tools/chord/ChordLevel.js';
import { buildPlayAlong } from '../../src/playalong/PlayAlongModel.js';

const ROOT = new URL('../../assets/data/library/', import.meta.url);

/** Todas las hojas de la biblioteca, en el orden de los archivos. */
export async function readLibrary() {
  const songs = [];
  for (let number = 0; number < SHARDS; number += 1) {
    const rows = JSON.parse(await readFile(new URL(shardName(number), ROOT), 'utf8').catch(() => '[]'));
    for (const row of rows) songs.push({ ...row, shard: number });
  }
  return songs;
}

/** Lo que está mal en las hojas: sitio, identificador, repetidas, vacías o con otra cosa de la que dicen traer. */
export function problems(songs) {
  const found = []; const seen = new Set(); const spelled = new Map();
  for (const song of songs) {
    const name = `${song.title} — ${song.artist}`; const chords = ChordProParser.extractUniqueChords(song.sheet).length;
    const words = String(song.sheet).replace(/\{[^}]*\}|\[[^\]]*\]|\bx\d+\b|_/g, '');
    if (!song.title || !song.artist || !song.genre) found.push(`${name}: faltan datos`);
    if (song.id !== songId(song)) found.push(`${name}: su identificador debería ser ${songId(song)}`);
    if (song.shard !== shardOf(song.artist)) found.push(`${name}: va en ${shardName(shardOf(song.artist))}`);
    if (seen.has(song.id)) found.push(`${name}: repetida`);
    if (/[\n\r\t]/.test(`${song.title}${song.artist}`)) found.push(`${name}: saltos de línea en el título`);
    if (/\[\d+:\d+|[♪\r\0]/.test(song.sheet)) found.push(`${name}: marcas que no son letra`);
    if (Boolean(song.kind & KIND.lyrics) !== /\p{L}/u.test(words)) found.push(`${name}: ${song.kind & KIND.lyrics ? 'no tiene letra' : 'tiene letra'}`);
    if (Boolean(song.kind & KIND.chords) !== chords > 0) found.push(`${name}: ${chords ? 'tiene' : 'no tiene'} acordes`);
    if (song.timing) {
      const model = buildPlayAlong({ lyricsChords: song.sheet, tempo: song.tempo, timeSignature: song.meter }, { timing: song.timing });
      if (song.timing.lineCount !== buildPlayAlong({ lyricsChords: song.sheet, tempo: song.tempo, timeSignature: song.meter }).lyricLines.length) found.push(`${name}: se midió con otra hoja`);
      if (Boolean(song.kind & KIND.measured) !== model.exact || Boolean(song.timing.beats) !== model.exact) found.push(`${name}: la duración de sus acordes no cuadra con la hoja`);
    } else if (song.kind & KIND.measured) found.push(`${name}: no trae la duración de sus acordes`);
    const key = artistKey(song.artist); const other = spelled.get(key);
    if (other && other !== song.artist) found.push(`${name}: ese artista también está como «${other}»`);
    spelled.set(key, song.artist); seen.add(song.id);
  }
  return found;
}

/** El tono que marcan los acordes de la hoja, p. ej. "G" o "Em"; vacío si no tiene bastantes. */
function keyOf(sheet) {
  const { events } = chordEvents(sheet);
  return events.length > 2 ? estimateKey(events).name : '';
}

const compare = new Intl.Collator('es', { sensitivity: 'base', numeric: true }).compare;
const oneOf = values => ['', ...new Set(values.filter(Boolean))].sort();

/** El índice que lee la app, por columnas: un carácter por canción en cada una (véase `ZERO`). */
export function buildIndex(songs) {
  const rows = songs.map(song => ({ song, key: keyOf(song.sheet), chords: ChordProParser.extractUniqueChords(song.sheet, 0, song.capo || 0).join(' ') }))
    .sort((a, b) => compare(a.song.artist, b.song.artist) || (a.song.artist < b.song.artist ? -1 : a.song.artist > b.song.artist ? 1 : 0) || compare(a.song.title, b.song.title) || (a.song.id < b.song.id ? -1 : 1));
  const artists = []; const counts = [];
  for (const { song } of rows) { if (artists.at(-1) !== song.artist) { artists.push(song.artist); counts.push(0); } counts[counts.length - 1] += 1; }
  const genres = oneOf(rows.map(({ song }) => song.genre)); const keys = oneOf(rows.map(({ key }) => key)); const meters = oneOf(rows.map(({ song }) => song.meter));
  const column = read => rows.map(row => String.fromCharCode(ZERO + (read(row) || 0))).join('');
  const lines = {
    artists, counts, genres, keys, meters,
    titles: rows.map(({ song }) => song.title).join('\n'),
    chords: rows.map(({ chords }) => chords).join('\n'),
    columns: {
      genre: column(({ song }) => genres.indexOf(song.genre)), key: column(({ key }) => keys.indexOf(key)), meter: column(({ song }) => meters.indexOf(song.meter || '')),
      levels: column(({ chords }) => (chords ? songLevel(chords, 'guitar') * 3 + songLevel(chords, 'ukulele') : 0)),
      kind: column(({ song }) => song.kind), tempo: column(({ song }) => song.tempo), popularity: column(({ song }) => song.popularity), marks: column(({ song }) => song.marks),
    },
  };
  return `${JSON.stringify(lines).replace(/,"(?=(?:counts|genres|keys|meters|titles|chords|columns|key|meter|levels|kind|tempo|popularity|marks)":)/g, ',\n"')}\n`;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const songs = await readLibrary(); const wrong = problems(songs); const index = buildIndex(songs);
  const names = new Set(Array.from({ length: SHARDS }, (_, number) => shardName(number)).concat('index.json'));
  wrong.push(...(await readdir(ROOT)).filter(name => !names.has(name)).map(name => `${name}: sobra`));
  if (process.argv.includes('--check')) {
    if (await readFile(new URL('index.json', ROOT), 'utf8').catch(() => '') !== index) wrong.push('El índice no corresponde a las hojas: ejecuta node scripts/library/index.mjs');
  } else await writeFile(new URL('index.json', ROOT), index);
  if (wrong.length) { console.error(wrong.slice(0, 40).join('\n'), wrong.length > 40 ? `\n… y ${wrong.length - 40} más` : ''); process.exitCode = 1; }
  const have = bit => songs.filter(song => song.kind & bit).length;
  console.log(`${songs.length} canciones · ${have(KIND.chords)} con acordes · ${have(KIND.lyrics)} con letra · ${have(KIND.measured)} con la duración medida · índice de ${Math.round(index.length / 1024)} KB`);
}
