/**
 * @file SongSearch.js
 * @description Una sola lista con las canciones de la biblioteca y las de cada persona, y la búsqueda
 * en ella. Al abrir una canción de la biblioteca se guarda una copia en el dispositivo (para sus
 * favoritas, sus repertorios y sus ajustes); aquí esa copia y su original son la misma canción.
 */
import { events } from '../core/EventBus.js';
import { db, songMetadata } from './Database.js';
import { library } from './Library.js';
import { normalizeSongText as plain, songKey } from './catalog/SongIdentity.js';
import { songLevel } from '../tools/chord/ChordLevel.js';

/** Palabras que la gente pone o quita al escribir un título: no deciden nada. */
const OPTIONAL = new Set(['the', 'and', 'y', 'n', 'a', 'el', 'la', 'los', 'las', 'de']);
/** Lo que guardaban las versiones anteriores de la app al copiar una canción de la biblioteca. */
const COPIED = /^(repository_unverified|curated_lyrics|generated_chord_guide|metadata_only)$/;
const FEW = 8;

/** Letras que hay que cambiar para ir de una palabra a otra; `limit + 1` si son más de `limit`. */
export function distance(left, right, limit) {
  if (Math.abs(left.length - right.length) > limit) return limit + 1;
  let before = []; let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row]; let least = row;
    for (let i = 1; i <= right.length; i += 1) {
      const same = left[row - 1] === right[i - 1];
      let cost = Math.min(previous[i] + 1, current[i - 1] + 1, previous[i - 1] + (same ? 0 : 1));
      // Dos letras cambiadas de sitio («wodnerwall») son una sola errata.
      if (row > 1 && i > 1 && left[row - 1] === right[i - 2] && left[row - 2] === right[i - 1]) cost = Math.min(cost, before[i - 2] + 1);
      current[i] = cost; least = Math.min(least, cost);
    }
    if (least > limit) return limit + 1;
    before = previous; previous = current;
  }
  return previous[right.length];
}

export class SongSearch {
  constructor({ catalogue = library, store = db } = {}) {
    this.catalogue = catalogue;
    this.store = store;
    this.own = new Map();
    this.copies = new Map();
    this.added = [];
    events.on('db:songSaved', record => this.update(record));
    events.on('db:songDeleted', id => { if (this.own.delete(Number(id) || id)) this.arrange(); });
    events.on('db:batchSaved', () => { void this.readOwn(); });
  }

  /** Lee la biblioteca y las canciones propias. Se puede llamar siempre: solo trabaja la primera vez. */
  open() {
    this.opening ||= Promise.all([this.catalogue.open(), this.readOwn()]).then(() => { this.isOpen = true; this.arrange(); return this; })
      .catch(error => { this.opening = null; throw error; });
    return this.opening;
  }

  async readOwn() {
    this.own = new Map((await this.store.getAllSongsMetadata()).map(song => [song.id, song]));
    this.arrange();
  }

  update(record) {
    if (!record?.id) return;
    this.own.set(record.id, songMetadata(record));
    this.arrange();
  }

  /** De qué canción de la biblioteca es copia una guardada; null si es de la persona. */
  originalOf(song) {
    if (!song?.catalogOriginId && !COPIED.test(song?.contentSource || '')) return null;
    return this.catalogue.byId.get(song.catalogOriginId) || this.catalogue.find(song.title, song.artist);
  }

  arrange() {
    if (!this.isOpen) return;
    this.copies.clear(); this.added = [];
    for (const song of this.own.values()) {
      const original = this.originalOf(song);
      if (!original) { this.added.push({ ...song, isOwn: !song.catalogOriginId }); continue; }
      const other = this.copies.get(original.id);
      if (!other || (song.isFavorite && !other.isFavorite) || (song.isFavorite === other.isFavorite && song.id > other.id)) this.copies.set(original.id, song);
    }
    this.added.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    events.emit('songs:changed');
  }

  /** Una canción de la biblioteca tal como la tiene la persona: con su copia, si la abrió alguna vez. */
  view(song) {
    const copy = this.copies.get(song.id);
    return copy ? { ...song, id: copy.id, catalogId: song.id, isFavorite: copy.isFavorite, addedAt: copy.addedAt } : { ...song, catalogId: song.id };
  }

  find(title, artist) {
    const key = songKey(title, artist);
    const own = this.added.find(song => songKey(song.title, song.artist) === key);
    if (own) return own;
    const song = this.catalogue.find(title, artist);
    return song && this.view(song);
  }

  favorites() {
    return [...this.added.filter(song => song.isFavorite), ...[...this.copies].filter(([, copy]) => copy.isFavorite).map(([id]) => this.view(this.catalogue.byId.get(id)))]
      .sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base', numeric: true }));
  }

  artists() {
    if (!this.artistList) {
      const found = new Map();
      for (const song of this.catalogue.songs) {
        const artist = found.get(song.artist) || { name: song.artist, count: 0, withChords: 0, popularity: 0 };
        artist.count += 1; artist.withChords += song.chords ? 1 : 0; artist.popularity = Math.max(artist.popularity, song.popularity);
        found.set(song.artist, artist);
      }
      this.artistList = [...found.values()];
    }
    return this.artistList;
  }

  genres() {
    const found = new Map();
    for (const song of this.catalogue.songs) found.set(song.genre, (found.get(song.genre) || 0) + 1);
    return [...found].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }

  /** Lo que se busca de cada canción, sin tildes ni mayúsculas. Se prepara una vez, al buscar por primera vez. */
  textOf(song) {
    this.texts ||= new WeakMap();
    let text = this.texts.get(song);
    if (!text) { text = { title: plain(song.title), artist: this.artistText(song.artist) }; this.texts.set(song, text); }
    return text;
  }

  artistText(name) {
    this.artistTexts ||= new Map();
    if (!this.artistTexts.has(name)) this.artistTexts.set(name, plain(name));
    return this.artistTexts.get(name);
  }

  /** Dificultad de los acordes: la de la biblioteca viene calculada en el índice. */
  levelOf(song, instrument = 'guitar') {
    return song.levels?.[instrument] ?? songLevel(song.chords, instrument);
  }

  /** Lo conocida que es: medido si hay dato y, si no, algo menos que la media de su artista. */
  fame(song) {
    if (song.popularity) return song.popularity;
    if (!this.fameOf) {
      const sums = new Map();
      for (const { artist, popularity } of this.catalogue.songs) if (popularity) { const sum = sums.get(artist) || [0, 0]; sum[0] += popularity; sum[1] += 1; sums.set(artist, sum); }
      this.fameOf = new Map([...sums].map(([artist, [total, n]]) => [artist, (total / n) * .8]));
    }
    return this.fameOf.get(song.artist) || 20;
  }

  /** Cuánto se parece a lo buscado. 0 si le falta alguna palabra. */
  score(song, query, words) {
    const { title, artist } = this.textOf(song); const inTitle = ` ${title}`; const inArtist = ` ${artist}`;
    let score = 0;
    for (const word of words) {
      const start = ` ${word}`;
      if (inTitle.includes(start)) score += `${inTitle} `.includes(`${start} `) ? 14 : 10;
      else if (inArtist.includes(start)) score += `${inArtist} `.includes(`${start} `) ? 12 : 8;
      else if (word.length > 2 && (title.includes(word) || artist.includes(word))) score += 3;
      else if (!OPTIONAL.has(word)) return 0;
    }
    if (!score) return 0;
    if (title === query) score += 120; else if (artist === query) score += 100;
    else if (title.startsWith(query)) score += 70; else if (artist.startsWith(query)) score += 60;
    else if (inTitle.includes(` ${query}`)) score += 40;
    return score;
  }

  /** Cambia las palabras que no existen en ninguna canción por las más parecidas que sí. */
  correct(words) {
    this.vocabulary ||= new Set(this.catalogue.songs.concat(this.added).flatMap(song => { const { title, artist } = this.textOf(song); return `${title} ${artist}`.split(' '); }));
    return words.map(word => {
      if (word.length < 4 || this.vocabulary.has(word)) return word;
      let best = word; let least = word.length < 6 ? 2 : 3;
      for (const known of this.vocabulary) {
        if (known.length < 3) continue;
        // La palabra puede estar a medio escribir: también vale el principio de una más larga.
        const cost = Math.min(distance(word, known, least - 1), known.length > word.length ? distance(word, known.slice(0, word.length), least - 1) + .5 : Infinity);
        if (cost < least) { least = cost; best = known; }
      }
      return best;
    });
  }

  /** Como `score`, pero una palabra que falta puede ser casi igual a otra («knocking» y «knockin»). */
  nearScore(song, query, words) {
    const { title, artist } = this.textOf(song); const text = ` ${title} ${artist}`; const missing = words.filter(word => !text.includes(` ${word}`));
    if (missing.length * 2 > words.length) return 0;
    const own = text.trim().split(' ');
    const same = missing.map(word => own.find(other => distance(word, other, word.length < 6 ? 1 : 2) <= (word.length < 6 ? 1 : 2)));
    if (same.includes(undefined)) return 0;
    const fixed = words.map(word => (missing.includes(word) ? same[missing.indexOf(word)] : word));
    return this.score(song, fixed.join(' '), fixed) * .8;
  }

  /**
   * @param {object} options
   * @param {string} [options.query]
   * @param {boolean} [options.chords] solo las que tienen acordes
   * @param {boolean} [options.favorites]
   * @param {number} [options.level] dificultad máxima de sus acordes (0 fácil, 1 media, 2 difícil)
   * @param {string} [options.genre]
   * @param {string} [options.key] tono, p. ej. "G" o "Em"
   * @param {string} [options.artist]
   * @param {(song: object) => boolean} [options.only] cualquier otra condición
   * @returns {{songs: object[], total: number, corrected?: string}}
   */
  search({ query = '', chords = false, favorites = false, level = null, instrument = 'guitar', genre = '', key = '', artist = '', only = null, limit = 60 } = {}) {
    if (!this.isOpen) return { songs: [], total: 0 };
    const accepts = song => (!chords || song.chords) && (!genre || song.genre === genre) && (!key || song.key === key) && (!artist || song.artist === artist)
      && (level === null || (song.chords && this.levelOf(song, instrument) <= level)) && (!only || only(song))
      && (!favorites || song.isFavorite || this.copies.get(song.id)?.isFavorite);
    const wanted = plain(query);
    if (!wanted) {
      const songs = [...this.added.filter(accepts), ...this.inOrder().filter(accepts)];
      return { songs: songs.slice(0, limit).map(song => (song.isCatalogEntry ? this.view(song) : song)), total: songs.length };
    }
    const pool = [...this.added, ...this.catalogue.songs].filter(accepts);
    const look = (text, words) => pool.map(song => [this.score(song, text, words), song]).filter(([score]) => score);
    const words = wanted.split(' '); let found = look(wanted, words); let corrected;
    if (found.length < FEW) {
      const fixed = this.correct(words);
      if (fixed.join(' ') !== wanted) {
        const others = look(fixed.join(' '), fixed); const seen = new Set(found.map(([, song]) => song));
        if (others.length && !found.length) corrected = fixed.join(' ');
        found.push(...others.filter(([, song]) => !seen.has(song)).map(([score, song]) => [score * .6, song]));
      }
      if (words.length > 1 && !found.length) found = pool.map(song => [this.nearScore(song, wanted, words), song]).filter(([score]) => score);
    }
    // A igual parecido, primero lo que se puede tocar y lo más conocido.
    const weight = song => (song.chords ? 14 : 0) + this.fame(song) * .3 + (song.isCatalogEntry ? (this.copies.has(song.id) ? 8 : 0) : 20);
    const songs = found.map(([score, song]) => [score + weight(song), song]).sort((a, b) => b[0] - a[0]).map(([, song]) => song);
    return { songs: songs.slice(0, limit).map(song => (song.isCatalogEntry ? this.view(song) : song)), total: songs.length, corrected };
  }

  /** La biblioteca, de la más a la menos conocida, con ventaja para las que traen acordes. */
  inOrder() {
    this.ordered ||= [...this.catalogue.songs].map(song => [this.fame(song) + (song.chords ? 60 : 0), song]).sort((a, b) => b[0] - a[0]).map(([, song]) => song);
    return this.ordered;
  }
}

export const songs = new SongSearch();
