/**
 * @file Library.js
 * @description Las canciones que vienen con la app. El índice (títulos, artistas, acordes) se lee al
 * arrancar; las hojas van repartidas por artista en archivos pequeños y se leen al abrir una canción.
 *
 * Son más de cincuenta mil, así que el índice va por columnas (todos los títulos juntos, todos los
 * tonos juntos…): se lee de una vez y cada canción solo se convierte en objeto cuando hay que enseñarla.
 * `scripts/library/index.mjs` lo rehace a partir de las hojas.
 */
import { readPacked } from './Packed.js';
import { normalizeSongText, searchText } from './catalog/SongIdentity.js';

const ROOT = new URL('../../assets/data/library/', import.meta.url);
export const SHARDS = 256;
const KEPT = 8;

/** Qué trae la hoja de una canción (se suman). */
export const KIND = Object.freeze({ lyrics: 1, chords: 2, placed: 4, measured: 8 });
/** En qué listas está una canción (se suman). */
export const MARK = Object.freeze({ spanish: 1, fogata: 2, acustico: 4, piano: 8, clasicos: 16, navidad: 32 });
/** Los datos de una letra o cifra van en un carácter: este es el que significa cero. */
export const ZERO = 35;

/** FNV-1a: corto y estable. De él salen los identificadores que ya están guardados en los dispositivos. */
export function hash(text) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

export const shardOf = artist => hash(searchText(artist)) % SHARDS;
export const shardName = number => `${String(number).padStart(3, '0')}.json`;
export const songId = ({ title, artist }) => `catalog_${hash(`${searchText(artist)}::${searchText(title)}:repository-sheet`).toString(36)}`;

/** Un artista escrito de varias maneras: «The Clash» y «Clash», «Fito & Fitipaldis» y «Fito y Fitipaldis». */
export function artistKey(name) {
  const full = normalizeSongText(name);
  return full.replace(/^the /, '').split(' ').filter(word => !/^(and|y|e|et|n)$/.test(word)).join(' ') || full;
}

async function readJson(name) {
  // Las hojas van comprimidas; el índice hace falta entero nada más abrir.
  if (name !== 'index.json') return readPacked(new URL(name, ROOT));
  const response = await fetch(new URL(name, ROOT));
  if (!response.ok) throw new Error(`No se ha podido leer la biblioteca (${response.status}).`);
  return response.json();
}

export class Library {
  constructor({ read = readJson } = {}) {
    this.read = read;
    this.size = 0;
    this.shards = new Map();
  }

  /** Lee el índice una sola vez. Si falla, se puede volver a intentar. */
  open() {
    this.opening ||= this.readIndex().catch(error => { this.opening = null; throw error; });
    return this.opening;
  }

  async readIndex() {
    const index = await this.read('index.json');
    this.titles = index.titles ? index.titles.split('\n') : [];
    this.chords = index.chords.split('\n');
    this.size = this.titles.length;
    this.artists = index.artists;
    this.genres = index.genres;
    this.keys = index.keys;
    this.meters = index.meters;
    this.columns = index.columns;
    // Las canciones van por artista: con cuántas tiene cada uno se sabe dónde empiezan las suyas.
    this.from = new Uint32Array(this.artists.length + 1);
    this.artistAt = new Uint32Array(this.size);
    index.counts.forEach((count, artist) => {
      this.from[artist + 1] = this.from[artist] + count;
      this.artistAt.fill(artist, this.from[artist], this.from[artist + 1]);
    });
    this.made = new Array(this.size);
    this.artistsByKey = null;
    return this;
  }

  /** El dato de una columna: `genre`, `key`, `levels`, `kind`, `tempo`, `meter`, `popularity` o `marks`. */
  value(column, at) {
    return this.columns[column].charCodeAt(at) - ZERO;
  }

  /** La canción que está en ese sitio del índice. */
  at(position) {
    if (!(position >= 0 && position < this.size)) return null;
    let song = this.made[position];
    if (!song) {
      const title = this.titles[position]; const artist = this.artists[this.artistAt[position]]; const levels = this.value('levels', position);
      const kind = this.value('kind', position);
      song = {
        id: songId({ title, artist }), title, artist, genre: this.genres[this.value('genre', position)] || '', chords: this.chords[position],
        key: this.keys[this.value('key', position)] || '', levels: { guitar: Math.floor(levels / 3), ukulele: levels % 3 },
        tempo: this.value('tempo', position) || null, timeSignature: this.meters[this.value('meter', position)] || null, popularity: this.value('popularity', position),
        hasLyrics: Boolean(kind & KIND.lyrics), isMeasured: Boolean(kind & KIND.measured), marks: this.value('marks', position), position,
        isCatalogEntry: true, versionId: 'repository-sheet', contentSource: 'repository_unverified',
      };
      this.made[position] = song;
    }
    return song;
  }

  /** El número de un artista, escrito como sea; -1 si no está. */
  artistNumber(name) {
    this.artistsByKey ||= new Map(this.artists.map((artist, i) => [artistKey(artist), i]));
    return this.artistsByKey.get(artistKey(name)) ?? -1;
  }

  /** La canción con ese título y ese artista, sin mirar mayúsculas, tildes, signos ni un «The» delante. */
  find(title, artist) {
    const number = this.artistNumber(artist); if (number < 0) return null;
    const wanted = normalizeSongText(title);
    for (let i = this.from[number]; i < this.from[number + 1]; i += 1) if (normalizeSongText(this.titles[i]) === wanted) return this.at(i);
    return null;
  }

  /**
   * La hoja de una canción: `{ sheet, kind, timing?, capo?, lyrics?, … }`.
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
