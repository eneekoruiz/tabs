#!/usr/bin/env node
// Mide cuánto dura cada línea cantada en la grabación de cada canción del catálogo y lo
// guarda en src/data/catalog/PlayAlongTiming.js para que el Play Along vaya al ritmo real.
//
// Fuente: letras sincronizadas de LRCLIB (lrclib.net, API pública). Solo se guardan
// números (pulsos por línea y sílabas por pulso), ni una palabra de letra.
//
//   node scripts/playalong-timing.mjs              descarga y regenera
//   node scripts/playalong-timing.mjs --cache f    reutiliza/guarda las descargas en f
//   node scripts/playalong-timing.mjs --report     además imprime la desviación por canción
//
// Hay que volver a ejecutarlo cuando se edita la hoja de una canción: la prueba
// tests/play-along-timing.unit.mjs avisa si los datos se han quedado desfasados.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lyricsMatch, measureTiming as measure } from '../src/playalong/RecordingTiming.js';
import { ACOUSTIC_CATALOG } from '../src/data/catalog/AcousticCatalog.js';
import { POP_CATALOG } from '../src/data/catalog/PopCatalog.js';
import { ROCK_CATALOG } from '../src/data/catalog/RockCatalog.js';
import { PUBLIC_DOMAIN_CATALOG } from '../src/data/catalog/PublicDomainCatalog.js';
import { timingKey } from '../src/data/catalog/PlayAlongTiming.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const cachePath = args.includes('--cache') ? args[args.indexOf('--cache') + 1] : null;
const report = args.includes('--report');
const cache = cachePath && fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};

async function lrclib(song) {
  const key = timingKey(song);
  if (cache[key]) return cache[key];
  const traditional = /tradicional|traditional/i.test(song.artist);
  const headers = { 'User-Agent': 'tabs-and-chords playalong-timing script' };
  const candidates = [];
  if (!traditional) {
    const r = await fetch(`https://lrclib.net/api/get?track_name=${encodeURIComponent(song.title)}&artist_name=${encodeURIComponent(song.artist)}`, { headers });
    if (r.ok) { const d = await r.json(); if (d?.syncedLyrics) candidates.push(d); }
  }
  if (!candidates.length) {
    const r = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(traditional ? song.title : `${song.title} ${song.artist}`)}`, { headers });
    if (r.ok) candidates.push(...(await r.json()).filter(d => d.syncedLyrics).slice(0, 6));
  }
  cache[key] = candidates.map(d => ({ synced: d.syncedLyrics, duration: d.duration, artist: d.artistName, track: d.trackName }));
  await new Promise(resolve => setTimeout(resolve, 350));
  return cache[key];
}

const songs = [];
for (const song of [...ACOUSTIC_CATALOG, ...POP_CATALOG, ...ROCK_CATALOG, ...PUBLIC_DOMAIN_CATALOG]) {
  if (!song?.lyricsChords || songs.some(s => timingKey(s) === timingKey(song))) continue;
  songs.push(song);
}

const out = {};
const matches = {};
for (const song of songs) {
  let recordings = [];
  try { recordings = await lrclib(song); } catch (error) { console.warn('sin conexión con LRCLIB:', song.title, error.message); }
  let best = null;
  for (const recording of recordings) {
    const result = measure(song, recording);
    if (result.spb && (!best || result.usable > best.usable)) best = { ...result, artist: recording.artist };
    // Una canción tradicional no tiene un disco de referencia: la entrada de uno cualquiera no es la suya.
    if (best && /tradicional|traditional/i.test(song.artist)) best.lead = null;
  }
  if (best) out[timingKey(song)] = best;
  const match = Math.max(-1, ...recordings.map(r => lyricsMatch(song, r.synced) ?? -1));
  if (match >= 0) matches[timingKey(song)] = match;
  if (report) console.log(best ? `${song.title.padEnd(34)} líneas ${String(best.usable).padStart(2)}/${best.lineCount}  ${best.spb} síl/pulso` : `${song.title.padEnd(34)} sin letra sincronizada`);
}
if (cachePath) fs.writeFileSync(cachePath, JSON.stringify(cache));

const body = Object.entries(out).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) =>
  `  ${JSON.stringify(key)}: { spb: ${v.spb}, tempo: ${v.tempo}, lineCount: ${v.lineCount}, recording: ${v.recording}, ${v.lead ? `lead: ${v.lead}, ` : ''}${Object.keys(v.breaks).length ? `breaks: { ${Object.entries(v.breaks).map(([line, beats]) => `${line}: ${beats}`).join(', ')} }, ` : ''}lines: [${v.lines.map(x => (x === null ? 'null' : x)).join(', ')}] },`).join('\n');
const matchBody = Object.entries(matches).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => `  ${JSON.stringify(key)}: ${v},`).join('\n');
const file = `// Generado por scripts/playalong-timing.mjs: no editar a mano.
// Cuántos pulsos dura cada línea cantada de la hoja en la grabación (null: sin medir), los
// que suenan antes de cantar (lead) y entre dos líneas (breaks), y el ritmo de canto en
// sílabas por pulso. Medido con las letras sincronizadas de LRCLIB (lrclib.net); aquí solo
// hay números, ninguna letra.

export const PLAYALONG_TIMING = Object.freeze({
${body}
});

// Porcentaje de la letra de la hoja que aparece en la grabación, en orden. Una hoja por
// debajo de 80 lleva versos que no son de la canción.
export const LYRICS_MATCH = Object.freeze({
${matchBody}
});

export function timingKey(song) {
  const clean = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  return \`\${clean(song?.title)}|\${clean(song?.artist)}\`;
}

/** Datos de ritmo real de una canción del catálogo, o null. */
export function timingFor(song) {
  const entry = PLAYALONG_TIMING[timingKey(song)];
  return entry ? { syllablesPerBeat: entry.spb, lineBeats: entry.lines, leadBeats: entry.lead ?? null, breakBeats: entry.breaks || {}, lineCount: entry.lineCount, tempo: entry.tempo } : null;
}
`;
fs.writeFileSync(path.join(root, 'src/data/catalog/PlayAlongTiming.js'), file);
console.log(`Ritmo real para ${Object.keys(out).length} de ${songs.length} canciones.`);
