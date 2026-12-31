/**
 * @file SongSearch.js
 * @description Una sola lista con las canciones de la biblioteca y las de cada persona, y la búsqueda
 * en ella. Al abrir una canción de la biblioteca se guarda una copia en el dispositivo (para sus
 * favoritas, sus repertorios y sus ajustes); aquí esa copia y su original son la misma canción.
 *
 * Para que buscar entre más de cincuenta mil canciones sea inmediato mientras se escribe, sus títulos se
 * miran como un solo texto y no se crea ningún objeto hasta saber cuáles se van a enseñar.
 */
import { events } from '../core/EventBus.js';
import { db, songMetadata } from './Database.js';
import { KIND, library, MARK } from './Library.js';
import { isVideoVersion, VIDEO_VERSION, videoCode } from './VideoLink.js';
import { aboutVersion, VideoVersions } from './VideoVersions.js';
import { normalizeSongText as plain, songKey } from './catalog/SongIdentity.js';
import { songLevel } from '../tools/chord/ChordLevel.js';

/** Palabras que la gente pone o quita al escribir un título: no deciden nada. */
const OPTIONAL = new Set(['the', 'and', 'y', 'n', 'a', 'el', 'la', 'los', 'las', 'de']);
/** Lo que guardaban las versiones anteriores de la app al copiar una canción de la biblioteca. */
const COPIED = /^(repository_unverified|curated_lyrics|generated_chord_guide|metadata_only)$/;
const FEW = 8;
const SPACE = 32;

const LINE = 10;

/** Lo que suma cada palabra encontrada (entera o empezada) y, además, lo escrito cuando va seguido. */
const POINTS = { title: [14, 10], artist: [12, 8], inside: 3 };
const PHRASE = { title: { same: 120, start: 70, begun: 60, inside: 40 }, artist: { same: 118, start: 64, begun: 54, inside: 0 } };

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

/** En qué letras se queda un carácter: ninguna (apóstrofos), la suya sin tilde, o un espacio si es un signo. */
const BASIC = Array.from({ length: 0x250 }, (_, code) => {
  const char = String.fromCharCode(code);
  return code === LINE ? LINE : char === "'" ? 0 : plain(char).charCodeAt(0) || SPACE;
});

/**
 * Muchos nombres en un solo texto, sin tildes, signos ni mayúsculas: « la flaca \n let it be \n …».
 * Buscar una palabra ahí es una sola pasada, y cada renglón es una canción (o un artista). Hace lo mismo
 * que `normalizeSongText` con cada nombre, pero de una vez: con todos los títulos tarda diez veces menos.
 */
class TextList {
  constructor(names) {
    const source = names.join('\n'); const out = new Uint16Array(source.length * 3 + names.length * 2 + 2); const others = new Map();
    this.starts = new Uint32Array(names.length + 1);
    let size = 1; let line = 0; out[0] = SPACE;
    const add = code => {
      if (code === LINE) {
        if (out[size - 1] !== SPACE) out[size++] = SPACE;
        out[size++] = LINE; this.starts[line += 1] = size; out[size++] = SPACE;
      } else if (code !== SPACE || out[size - 1] !== SPACE) out[size++] = code;
    };
    for (let i = 0; i < source.length; i += 1) {
      const code = source.charCodeAt(i);
      if (code < 0x250) { if (BASIC[code]) add(BASIC[code]); continue; }
      if (code === 0x2019) continue;
      // Los demás alfabetos, carácter a carácter: el coreano, por ejemplo, se separa en letras.
      const char = String.fromCodePoint(source.codePointAt(i)); i += char.length - 1;
      if (!others.has(char)) others.set(char, /^\p{M}$/u.test(char) ? '' : plain(char) || ' ');
      for (const letter of others.get(char).split('')) add(letter.charCodeAt(0));
    }
    if (out[size - 1] !== SPACE) out[size++] = SPACE;
    this.text = new TextDecoder('utf-16le').decode(out.subarray(0, size));
    this.starts[names.length] = size + 1;
  }

  line(i) { return this.text.slice(this.starts[i], this.starts[i + 1] - 1).trim(); }

  /** Llama a `found(renglón, posición)` en cada sitio donde está el texto; si devuelve true, pasa al renglón siguiente. */
  each(wanted, found) {
    const { text, starts } = this; let i = 0;
    for (let at = text.indexOf(wanted); at >= 0;) {
      while (starts[i + 1] <= at) i += 1;
      at = text.indexOf(wanted, found(i, at) ? starts[i + 1] : at + 1);
    }
  }

  /** Lo mejor que se encuentra una palabra en cada renglón: entera, al empezar otra o dentro de otra. */
  mark(word, [whole, start], out) {
    const { text } = this; const short = word.length < 3; const shift = short ? 1 : 0;
    this.each(short ? ` ${word}` : word, (i, at) => {
      const value = text.charCodeAt(at + shift - 1) !== SPACE ? POINTS.inside : text.charCodeAt(at + shift + word.length) === SPACE ? whole : start;
      if (value > out[i]) out[i] = value;
      return value === whole;
    });
  }

  /** Lo que suma lo escrito entero: igual que el nombre, su principio (hasta el final de una palabra o a medias) o en medio. */
  phrase(query, { same, start, begun, inside }, out) {
    const { text, starts } = this;
    this.each(` ${query}`, (i, at) => {
      // «beatles» también es el principio de «The Beatles».
      const first = at === starts[i] || (at === starts[i] + 4 && text.startsWith(' the ', starts[i])); const end = at + query.length + 1;
      const value = !first ? inside : text.charCodeAt(end) !== SPACE ? begun : end >= starts[i + 1] - 2 ? same : start;
      if (value > out[i]) out[i] = value;
      return first;
    });
  }
}

export class SongSearch {
  constructor({ catalogue = library, store = db, videos = new VideoVersions() } = {}) {
    this.videos = videos;
    /** Las copias guardadas de versiones con vídeo, por el código del vídeo, y las canciones que solo están así. */
    this.videoCopies = new Map();
    this.extras = [];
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
    // Si el navegador no deja guardar nada, por lo menos está la biblioteca.
    const own = () => this.readOwn().catch(error => console.warn('[SongSearch] Sin las canciones guardadas:', error));
    const videos = () => this.videos.open().catch(error => console.warn('[SongSearch] Sin las versiones con vídeo:', error));
    this.opening ||= Promise.all([this.catalogue.open(), own(), videos()]).then(() => { this.isOpen = true; this.arrange(); return this; })
      .catch(error => { this.opening = null; throw error; });
    return this.opening;
  }

  /** Deja hecho lo que tarda de la primera búsqueda. Conviene llamarla cuando la app no esté haciendo nada. */
  prepare() {
    if (this.titles || !this.isOpen) return;
    this.titles = new TextList(this.catalogue.titles);
    this.artistNames = new TextList(this.catalogue.artists);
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
    return this.catalogue.find(song.title, song.artist);
  }

  arrange() {
    if (!this.isOpen) return;
    this.copies.clear(); this.videoCopies.clear(); this.added = [];
    for (const song of this.own.values()) {
      if (isVideoVersion(song) && videoCode(song.sourceUrl)) { this.videoCopies.set(videoCode(song.sourceUrl), song); continue; }
      const original = this.originalOf(song);
      if (!original) { this.added.push({ ...song, isOwn: !song.catalogOriginId }); continue; }
      const other = this.copies.get(original.id);
      if (!other || (song.isFavorite && !other.isFavorite) || (song.isFavorite === other.isFavorite && song.id > other.id)) this.copies.set(original.id, { ...song, position: original.position });
    }
    this.added.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    this.newGroups ||= [...this.videos.groups.values()].filter(([{ title, artist }]) => !this.catalogue.find(title, artist));
    this.extras = this.newGroups.map(group => this.extra(group));
    events.emit('songs:changed');
  }

  /** Una canción que no está en la biblioteca y sí tiene versiones con vídeo: la primera hace de portada. */
  extra(group) {
    const copies = group.map(({ url }) => this.videoCopies.get(videoCode(url))).filter(Boolean);
    const [{ title, artist, url, instrument }] = group;
    return { id: this.videoCopies.get(videoCode(url))?.id, title, artist, genre: '', chords: group.find(version => version.chords)?.chords.join(' ') || copies.find(copy => copy.chords)?.chords || '',
      instrument, contentSource: VIDEO_VERSION, isExtra: true, code: videoCode(url), isFavorite: copies.some(copy => copy.isFavorite) };
  }

  /** Cuántas versiones hay de una canción de la lista. */
  versionCount({ title, artist, catalogId }) { return (catalogId ? 1 : 0) + this.videos.of(title, artist).length; }

  /**
   * Todas las versiones de una canción, en el orden en que se numeran: la de la biblioteca, las de los vídeos y las propias.
   * @returns {Array<{about: string, isCurrent: boolean, target: object}>} `target`, lo que hay que abrir
   */
  versionsOf(song) {
    if (!this.isOpen || !song?.title) return [];
    const code = isVideoVersion(song) ? videoCode(song.sourceUrl) : ''; const { title, artist } = (code && this.videos.ofSong(song)) || song;
    const original = this.catalogue.find(title, artist); const key = songKey(title, artist);
    const own = this.added.filter(other => other.isOwn && songKey(other.title, other.artist) === key);
    const isOwn = own.some(({ id }) => id === song.id);
    return [
      ...(original ? [{ about: original.chords ? 'Acordes' : 'Solo la letra', isCurrent: !code && !isOwn, target: { title: original.title, artist: original.artist, version: 'library' } }] : []),
      ...this.videos.of(title, artist).map(version => ({ about: aboutVersion(version), isCurrent: Boolean(code) && this.videos.byCode.get(code) === version, target: { title, artist, version: videoCode(version.url) } })),
      ...own.map(({ id }) => ({ about: 'Tuya', isCurrent: id === song.id, target: { id } })),
    ];
  }

  /** Una canción de la biblioteca tal como la tiene la persona: con su copia, si la abrió alguna vez. */
  view(song) {
    const copy = this.copies.get(song.id);
    return copy ? { ...song, id: copy.id, catalogId: song.id, isFavorite: copy.isFavorite, addedAt: copy.addedAt, hasLyrics: song.hasLyrics || copy.hasLyrics } : { ...song, catalogId: song.id };
  }

  /**
   * Cómo está ahora una canción que ya se había enseñado en una lista: null si se ha borrado y undefined si no es
   * de aquí (una melodía suelta, un karaoke).
   */
  again(song) {
    if (song.catalogId) return this.view(this.catalogue.at(song.position));
    if (song.isExtra) return this.extras.find(({ code }) => code === song.code) || null;
    return Number.isInteger(song.id) ? this.added.find(other => other.id === song.id) || [...this.videoCopies.values()].find(copy => copy.id === song.id) || null : undefined;
  }

  /** La que tiene ese número en el dispositivo, sea propia o copia de una de la biblioteca. */
  saved(id) { return this.own.get(id) || null; }

  find(title, artist) {
    const key = songKey(title, artist);
    const own = this.added.find(song => songKey(song.title, song.artist) === key);
    if (own) return own;
    const song = this.catalogue.find(title, artist);
    return song ? this.view(song) : this.extras.find(extra => songKey(extra.title, extra.artist) === key) || null;
  }

  /** La canción más conocida con el mismo título y con acordes. No tiene por qué ser la misma: solo se llama igual. */
  sameTitleWithChords({ title }) {
    const wanted = plain(title); if (!this.isOpen || !wanted) return null;
    this.prepare(); const fames = this.fames(); let best = -1;
    this.titles.each(` ${wanted} `, i => {
      if (this.titles.line(i) === wanted && this.catalogue.value('kind', i) & KIND.chords && (best < 0 || fames[i] > fames[best])) best = i;
      return true;
    });
    return best < 0 ? null : this.view(this.catalogue.at(best));
  }

  favorites() {
    return [...this.added.filter(song => song.isFavorite), ...[...this.videoCopies.values()].filter(song => song.isFavorite), ...[...this.copies.values()].filter(copy => copy.isFavorite).map(copy => this.view(this.catalogue.at(copy.position)))]
      .sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base', numeric: true }));
  }

  /** Todos los artistas de la biblioteca, con cuántas canciones tienen y cuántas de ellas con acordes. */
  artists() {
    this.artistList ||= this.catalogue.artists.map((name, artist) => {
      const { from } = this.catalogue; let withChords = 0; let popularity = 0;
      for (let i = from[artist]; i < from[artist + 1]; i += 1) { withChords += this.catalogue.value('kind', i) & KIND.chords ? 1 : 0; popularity = Math.max(popularity, this.catalogue.value('popularity', i)); }
      return { name, count: from[artist + 1] - from[artist], withChords, popularity };
    });
    return this.artistList;
  }

  /** Los artistas que se llaman como lo que se busca, o que empiezan así: primero los más conocidos. */
  matchArtists(query, limit = 2) {
    const wanted = plain(query); if (!this.isOpen || wanted.length < 2) return [];
    this.prepare();
    const points = new Uint8Array(this.catalogue.artists.length); this.artistNames.phrase(wanted, { same: 3, start: 2, begun: 1, inside: 0 }, points);
    const all = this.artists(); const found = [];
    points.forEach((value, artist) => { if (value) found.push([value, all[artist]]); });
    return found.sort(([a, one], [b, other]) => (b === 3) - (a === 3) || other.popularity - one.popularity || b - a).slice(0, limit).map(([, artist]) => artist);
  }

  genres() {
    const counts = new Array(this.catalogue.genres.length).fill(0);
    for (let i = 0; i < this.catalogue.size; i += 1) counts[this.catalogue.value('genre', i)] += 1;
    return this.catalogue.genres.map((name, i) => ({ name, count: counts[i] })).filter(({ name, count }) => name && count).sort((a, b) => b.count - a.count);
  }

  /** Dificultad de los acordes: la de la biblioteca viene calculada en el índice. */
  levelOf(song, instrument = 'guitar') {
    return song.levels?.[instrument] ?? songLevel(song.chords, instrument);
  }

  /** Lo conocida que es cada canción: medido si hay dato y, si no, algo menos que la media de su artista. */
  fames() {
    if (!this.fameList) {
      const { catalogue } = this; this.fameList = new Uint8Array(catalogue.size);
      for (let artist = 0; artist < catalogue.artists.length; artist += 1) {
        let total = 0; let known = 0;
        for (let i = catalogue.from[artist]; i < catalogue.from[artist + 1]; i += 1) { const value = catalogue.value('popularity', i); if (value) { total += value; known += 1; } this.fameList[i] = value; }
        const usual = known ? (total / known) * .8 : 20;
        for (let i = catalogue.from[artist]; i < catalogue.from[artist + 1]; i += 1) this.fameList[i] ||= usual;
      }
    }
    return this.fameList;
  }

  /** Cuánto se parecen unas canciones propias a lo buscado; 0 si les falta alguna palabra. */
  scoreOwn(list, query, words) {
    if (!list.length) return [];
    const { scores } = this.scoreList({ titles: new TextList(list.map(song => song.title)), artists: new TextList(list.map(song => song.artist || '')), artistAt: Uint32Array.from(list.keys()), from: Uint32Array.from({ length: list.length + 1 }, (_, i) => i) }, query, words);
    return list.map((song, i) => [scores[i], song]);
  }

  /** Lo mismo con toda la biblioteca: la puntuación de cada canción y cuántas palabras tiene. */
  scoreAll(query, words) {
    this.prepare();
    return this.scoreList({ titles: this.titles, artists: this.artistNames, from: this.catalogue.from }, query, words);
  }

  scoreList({ titles, artists, from }, query, words) {
    const size = titles.starts.length - 1; const scores = new Uint16Array(size); const matched = new Uint8Array(size); let needed = 0;
    const inTitle = new Uint8Array(size); const inArtist = new Uint8Array(artists.starts.length - 1);
    // Lo que se encuentra en el nombre de un artista vale para todas sus canciones.
    const withArtists = () => { inArtist.forEach((value, artist) => { if (value) for (let i = from[artist]; i < from[artist + 1]; i += 1) if (inTitle[i] < value) inTitle[i] = value; }); };
    for (const word of words) {
      const optional = OPTIONAL.has(word); if (!optional) needed += 1;
      inTitle.fill(0); inArtist.fill(0);
      titles.mark(word, POINTS.title, inTitle); artists.mark(word, POINTS.artist, inArtist); withArtists();
      for (let i = 0; i < size; i += 1) if (inTitle[i]) { scores[i] += inTitle[i]; if (!optional) matched[i] += 1; }
    }
    inTitle.fill(0); inArtist.fill(0);
    titles.phrase(query, PHRASE.title, inTitle); artists.phrase(query, PHRASE.artist, inArtist); withArtists();
    for (let i = 0; i < size; i += 1) if (scores[i]) scores[i] = matched[i] === needed ? scores[i] + inTitle[i] : 0;
    return { scores, matched };
  }

  /** Las palabras que hay en la biblioteca, por su primera letra. */
  get vocabulary() {
    if (!this.wordsByLetter) {
      this.prepare(); this.wordsByLetter = new Map();
      for (const word of new Set(`${this.titles.text} ${this.artistNames.text} ${[...this.added, ...this.extras].map(song => plain(`${song.title} ${song.artist}`)).join(' ')}`.split(/[ \n]+/))) {
        if (!word) continue;
        if (!this.wordsByLetter.has(word[0])) this.wordsByLetter.set(word[0], new Set());
        this.wordsByLetter.get(word[0]).add(word);
      }
    }
    return this.wordsByLetter;
  }

  /** Cambia las palabras que no existen en ninguna canción por las más parecidas que sí. */
  correct(words) {
    return words.map(word => {
      if (word.length < 4 || this.vocabulary.get(word[0])?.has(word)) return word;
      let best = word; let least = word.length < 6 ? 2 : 3;
      const look = list => {
        for (const known of list) {
          if (known.length < 3 || known.length < word.length - 2) continue;
          // La palabra puede estar a medio escribir: también vale el principio de una más larga.
          const cost = Math.min(distance(word, known, least - 1), known.length > word.length ? distance(word, known.slice(0, word.length), least - 1) + .5 : Infinity);
          if (cost < least) { least = cost; best = known; }
        }
      };
      // Casi nadie se equivoca en la primera letra: solo si no sale nada se mira en las demás.
      look(this.vocabulary.get(word[0]) || []);
      if (least > 1.5) for (const [letter, list] of this.vocabulary) if (letter !== word[0]) look(list);
      return best;
    });
  }

  /** Canciones con casi todas las palabras: la que falta puede ser casi igual a otra («knocking» y «knockin»). */
  nearly(words, matched, accepts) {
    const found = []; const enough = Math.ceil(words.filter(word => !OPTIONAL.has(word)).length / 2);
    for (let i = 0; i < matched.length && found.length < 300; i += 1) {
      if (matched[i] < enough || !accepts(i)) continue;
      const own = `${this.titles.line(i)} ${this.artistNames.line(this.catalogue.artistAt[i])}`.split(' '); let score = 0;
      const all = words.every(word => {
        if (own.some(other => other.startsWith(word))) { score += 10; return true; }
        const limit = word.length < 6 ? 1 : 2; if (!own.some(other => distance(word, other, limit) <= limit)) return OPTIONAL.has(word);
        score += 6; return true;
      });
      if (all) found.push([score, i]);
    }
    return found;
  }

  /** Si una canción de la biblioteca cumple los filtros; se le pasa su sitio en el índice. */
  filter({ chords, favorites, level, instrument, genre, key, artist, spanish, pack, known, measured, offline }) {
    const { catalogue } = this; const genreNumber = genre ? catalogue.genres.indexOf(genre) : 0; const keyNumber = key ? catalogue.keys.indexOf(key) : 0; const artistNumber = artist ? catalogue.artistNumber(artist) : 0;
    const marks = (spanish ? MARK.spanish : 0) | (pack ? MARK[pack] : 0); const liked = favorites ? new Set([...this.copies.values()].filter(copy => copy.isFavorite).map(copy => copy.position)) : null;
    const levels = position => { const value = catalogue.value('levels', position); return instrument === 'ukulele' ? value % 3 : Math.floor(value / 3); };
    const needsChords = chords || level !== null || known; const complete = KIND.lyrics | KIND.chords; const brought = offline ? new Set([...this.copies.values()].filter(copy => copy.hasLyrics).map(copy => copy.position)) : null;
    return position => (!needsChords || catalogue.value('kind', position) & KIND.chords) && (!genre || catalogue.value('genre', position) === genreNumber) && (!key || catalogue.value('key', position) === keyNumber)
      && (!artist || catalogue.artistAt[position] === artistNumber) && (!marks || (catalogue.value('marks', position) & marks) === marks) && (level === null || levels(position) <= level)
      && (!liked || liked.has(position)) && (!measured || catalogue.value('kind', position) & KIND.measured) && (!brought || (catalogue.value('kind', position) & complete) === complete || brought.has(position)) && (!known || catalogue.chords[position].split(' ').every(name => known.has(name)));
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
   * @param {boolean} [options.spanish] solo canciones en español
   * @param {string} [options.pack] una de las listas de `MARK`
   * @param {Set<string>} [options.known] solo las que se tocan con estos acordes
   * @param {boolean} [options.measured] solo las que tienen medido lo que dura cada acorde
   * @param {boolean} [options.offline] solo las que tienen ya letra y acordes en el dispositivo
   * @returns {{songs: object[], total: number, corrected?: string}}
   */
  search({ query = '', chords = false, favorites = false, level = null, instrument = 'guitar', genre = '', key = '', artist = '', spanish = false, pack = '', known = null, measured = false, offline = false, limit = 60 } = {}) {
    if (!this.isOpen) return { songs: [], total: 0 };
    const accepts = this.filter({ chords, favorites, level, instrument, genre, key, artist, spanish, pack, known, measured, offline });
    const wanted = plain(query);
    // Las que solo tienen vídeo salen al buscarlas; sin buscar nada taparían las más conocidas.
    const own = [...this.added, ...(wanted ? this.extras : [])].filter(song => !pack && !spanish && !measured && (!favorites || song.isFavorite) && (!genre || song.genre === genre) && (!key || song.key === key) && (!artist || song.artist === artist)
      && (!(chords || level !== null || known) || song.chords || song.hasPianoPiece || song.hasGuitarPiece || song.hasScore) && (level === null || this.levelOf(song, instrument) <= level) && (!known || String(song.chords).split(' ').every(name => known.has(name))));
    const show = position => this.view(this.catalogue.at(position));
    if (!wanted) {
      const list = this.inOrder().filter(accepts);
      return { songs: [...own, ...Array.from(list.subarray(0, Math.max(0, limit - own.length)), show)].slice(0, limit), total: own.length + list.length };
    }

    const words = wanted.split(' '); const copied = new Set([...this.copies.values()].map(copy => copy.position)); const fames = this.fames(); let corrected; let found = [];
    // A igual parecido, primero lo que se puede tocar y lo más conocido.
    // Quien escribe el título y el artista quiere esa, aunque haya otra más conocida con las mismas palabras.
    const isWhole = i => { const title = this.titles.line(i); const artist = this.artistNames.line(this.catalogue.artistAt[i]); return wanted === `${title} ${artist}` || wanted === `${artist} ${title}`; };
    /** Se quiere tocar: antes la que trae acordes y, entre dos casi iguales, la que además trae la letra. */
    const brings = i => { const kind = this.catalogue.value('kind', i); return kind & KIND.chords ? (kind & KIND.lyrics ? 17 : 14) : 0; };
    const weigh = (score, i) => score + (words.length > 1 && isWhole(i) ? 60 : 0) + brings(i) + fames[i] * .3 + (copied.has(i) ? 8 : 0);
    const take = (scores, factor = 1, seen = null) => { for (let i = 0; i < scores.length; i += 1) if (scores[i] && accepts(i) && !seen?.has(i)) found.push([weigh(scores[i] * factor, i), i]); };
    const first = this.scoreAll(wanted, words); take(first.scores);
    let mine = this.scoreOwn(own, wanted, words).filter(([score]) => score);
    if (found.length + mine.length < FEW) {
      const fixed = this.correct(words); const text = fixed.join(' ');
      if (text !== wanted) {
        const before = found.length + mine.length; const seen = new Set(found.map(([, i]) => i)); const second = this.scoreAll(text, fixed); take(second.scores, .6, seen);
        mine = [...mine, ...this.scoreOwn(own.filter(song => !mine.some(([, other]) => other === song)), text, fixed).filter(([score]) => score).map(([score, song]) => [score * .6, song])];
        if (!before && found.length + mine.length) corrected = text;
      }
      if (words.length > 1 && !found.length && !mine.length) found = this.nearly(words, first.matched, accepts).map(([score, i]) => [weigh(score, i), i]);
    }
    const all = [...mine.map(([score, song]) => [score + 26, song]), ...found].sort((a, b) => b[0] - a[0]);
    return { songs: all.slice(0, limit).map(([, item]) => (typeof item === 'number' ? show(item) : item)), total: all.length, corrected };
  }

  /** Los sitios de la biblioteca, de la canción más a la menos conocida, con ventaja para las que traen acordes. */
  inOrder() {
    if (!this.ordered) {
      const fames = this.fames(); const keys = new Float64Array(this.catalogue.size);
      for (let i = 0; i < keys.length; i += 1) keys[i] = -(fames[i] + (this.catalogue.value('kind', i) & KIND.chords ? 60 : 0)) * 1e6 + i;
      this.ordered = Uint32Array.from(keys.sort(), key => ((key % 1e6) + 1e6) % 1e6);
    }
    return this.ordered;
  }
}

export const songs = new SongSearch();
