/**
 * @file Library.js
 * @description Las canciones que vienen con la app. El índice (títulos, artistas, acordes) se lee al
 * arrancar; las hojas van repartidas por artista en archivos pequeños y se leen al abrir una canción,
 * así la app no carga diez mil letras para enseñar una. `scripts/library/index.mjs` rehace el índice.
 */
import { searchText, songKey } from './catalog/SongIdentity.js';

const ROOT = new URL('../../assets/data/library/', import.meta.url);
export const SHARDS = 128;
const KEPT = 8;

/** FNV-1a: corto y estable. De él salen los identificadores que ya están guardados en los dispositivos. */
export function hash(text) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

export const shardOf = artist => hash(searchText(artist)) % SHARDS;
export const shardName = number => `${String(number).padStart(3, '0')}.json`;
export const songId = ({ title, artist }) => `catalog_${hash(`${searchText(artist)}::${searchText(title)}:repository-sheet`).toString(36)}`;

async function readJson(name) {
  const response = await fetch(new URL(name, ROOT));
  if (!response.ok) throw new Error(`No se ha podido leer la biblioteca (${response.status}).`);
  return response.json();
}

export class Library {
  constructor({ read = readJson } = {}) {
    this.read = read;
    this.songs = [];
    this.byId = new Map();
    this.shards = new Map();
  }

  /** Lee el índice una sola vez. Si falla, se puede volver a intentar. */
  open() {
    this.opening ||= this.readIndex().catch(error => { this.opening = null; throw error; });
    return this.opening;
  }

  async readIndex() {
    const { artists, genres, songs } = await this.read('index.json');
    this.songs = songs.map(([id, title, artist, genre, chords, key, levels, tempo, meter, popularity]) => ({
      id: `catalog_${id}`, title, artist: artists[artist || 0], genre: genres[genre || 0], chords: chords || '',
      key: key || '', levels: { guitar: Math.floor((levels || 0) / 3), ukulele: (levels || 0) % 3 }, tempo: tempo || null, timeSignature: meter || null, popularity: popularity || 0,
      isCatalogEntry: true, versionId: 'repository-sheet', contentSource: 'repository_unverified',
    }));
    this.byId = new Map(this.songs.map(song => [song.id, song]));
    this.byKey = null;
    return this;
  }

  /** La canción con ese título y ese artista, sin mirar mayúsculas, tildes, signos ni un «The» delante. */
  find(title, artist) {
    const key = song => songKey(song.title, String(song.artist).replace(/^the\s+/i, ''));
    this.byKey ||= new Map(this.songs.map(song => [key(song), song]));
    return this.byKey.get(key({ title, artist })) || null;
  }

  /**
   * La hoja de una canción: `{ sheet, credit?, license?, harmonySource? }`.
   * @returns {Promise<object|null>} null si no está. Falla si aún no se ha descargado y no hay conexión.
   */
  async sheet({ id, artist }) {
    const number = shardOf(artist);
    if (!this.shards.has(number)) {
      const reading = this.read(shardName(number)).then(rows => new Map(rows.map(row => [row.id, row])));
      this.shards.set(number, reading);
      reading.catch(() => this.shards.delete(number));
      if (this.shards.size > KEPT) this.shards.delete(this.shards.keys().next().value);
    }
    return (await this.shards.get(number)).get(id) || null;
  }
}

export const library = new Library();
