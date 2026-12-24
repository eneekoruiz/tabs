/**
 * @file ScoreFiles.js
 * @description Partituras que se añaden desde archivos: Guitar Pro, MusicXML y Capella. El título, el artista y
 * el tempo salen de la propia partitura; si no los trae, del nombre del archivo. Lo que no diga ninguno de los
 * dos se queda en blanco.
 */
import { db } from '../data/Database.js';
import { readScore } from './ScoreEngine.js';

export const SCORE_FILES = ['.gp', '.gp3', '.gp4', '.gp5', '.gpx', '.xml', '.musicxml', '.mxl', '.cap', '.capx'];
export const isScoreFile = file => SCORE_FILES.some(extension => file.name.toLowerCase().endsWith(extension));

/** «Metallica - One (solo).gp5» → artista y título. */
export function readFileName(name) {
  const text = name.replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const [, artist, title] = text.match(/^(.+?)\s+[-–—]\s+(.+)$/) || [];
  return title ? { artist, title } : { artist: '', title: text };
}

/** Lo que cuenta de sí misma una partitura ya leída. */
export function describeScore(score) {
  const [first] = score.masterBars;
  return {
    title: score.title?.trim() || '', artist: (score.artist || score.music || '').trim(), tempo: Math.round(score.tempo) || null,
    timeSignature: first ? `${first.timeSignatureNumerator}/${first.timeSignatureDenominator}` : null, tracksCount: score.tracks.length,
  };
}

/**
 * Guarda las partituras en el dispositivo. Las que no se pueden leer se quedan fuera.
 * @param {Iterable<File>} files
 * @returns {Promise<{songs: object[], unreadable: string[]}>}
 */
export async function importScores(files) {
  const songs = []; const unreadable = [];
  for (const file of files) {
    const data = await file.arrayBuffer(); const named = readFileName(file.name);
    let about = {};
    try { about = describeScore(await readScore(data)); } catch (error) {
      // Sin el lector no se sabe si está bien: se guarda y se verá al abrirla.
      if (globalThis.alphaTab) { console.warn('[ScoreFiles]', file.name, error); unreadable.push(file.name); continue; }
    }
    const song = { ...about, title: about.title || named.title, artist: about.artist || named.artist, fileName: file.name, data, contentSource: 'user_supplied', addedAt: Date.now() };
    song.id = await db.saveSong(song);
    songs.push(song);
  }
  return { songs, unreadable };
}
