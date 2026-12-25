/**
 * @file SongsView.js
 * @description Canciones: buscar entre todas, las listas ya hechas y las más conocidas. Encima se abren
 * una lista, un artista, «con los acordes que sabes» o el karaoke.
 */
import { events } from '../../core/EventBus.js';
import { songs } from '../../data/SongSearch.js';
import { SessionRecovery } from '../../data/SessionRecovery.js';
import { SONG_LISTS, listSongs, listsForToday } from '../../data/SongLists.js';
import { ASK_IDEAS, readAsk } from '../../data/AskSongs.js';
import { LEARNED, playableChords, readKnownChords, saveKnownChords } from '../../data/KnownChords.js';
import { normalizeSongText as plain } from '../../data/catalog/SongIdentity.js';
import { ChordProParser } from '../lyrics/ChordProParser.js';
import { PlacedView } from '../PlacedView.js';
import { appHistory } from '../AppHistory.js';
import { glyph } from '../Glyphs.js';
import { openSong, savedSong, showSong } from '../OpenSong.js';
import { toggleRow } from '../Controls.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { openAddSong } from './AddSong.js';
import { KeepBar } from '../lists/KeepBar.js';
import { KaraokeList } from './KaraokeList.js';
import { RecentSearches } from './RecentSearches.js';
import { CHIPS, describeFilters, genreName, hiddenFilters, isFiltering, NO_FILTERS, openFilters, readWishes } from './SongFilters.js';
import { notation, SongList } from './SongList.js';

const TYPING_MS = 90;
const number = value => value.toLocaleString('es');
const plural = (count, one, many) => `${number(count)} ${count === 1 ? one : many}`;
const instrument = () => { try { return localStorage.getItem('app_instrument') || 'guitar'; } catch { return 'guitar'; } };
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'];

export class SongsView extends PlacedView {
  constructor(container) {
    super(container, 'explore');
    this.query = ''; this.filters = { ...NO_FILTERS };
    this.recents = new RecentSearches();
    this.render();
    this.registerUnsub(events.on('songs:changed', () => { if (!this.isReady) void this.start(); }));
    const online = () => this.showConnection();
    addEventListener('online', online); addEventListener('offline', online);
    this.registerUnsub(() => { removeEventListener('online', online); removeEventListener('offline', online); clearTimeout(this.typing); this.list.destroy(); this.pageList?.destroy(); });
    // «Atrás» con una búsqueda puesta la quita antes de cambiar de pantalla.
    const guard = () => (appHistory.here.tab === this.tab && !this.place && this.isSearching ? (this.reset(), true) : false);
    appHistory.guards.add(guard); this.registerUnsub(() => appHistory.guards.delete(guard));
  }

  arrive(event) {
    super.arrive(event);
    if (!event.place) this.showResume();
  }

  get isSearching() { return Boolean(this.query.trim()) || isFiltering(this.filters); }

  render() {
    this.home.innerHTML = `
      <header class="songs-head">
        <h1 tabindex="-1">Tabs <em>&amp;</em> Chords</h1>
        <button type="button" class="icon-button" id="btnAddSong" aria-haspopup="dialog" aria-label="Añadir una canción">${glyph('plus', 24)}</button>
      </header>
      <div class="songs-search" role="search">
        <div class="search-field">
          ${glyph('search', 22)}
          <input type="search" id="exploreSearchInput" aria-label="Buscar una canción o un artista" placeholder="Canción o artista" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
          <button type="button" class="icon-button" id="btnClearSearch" aria-label="Borrar la búsqueda" hidden>${glyph('close', 20)}</button>
        </div>
        <div class="song-chips" role="group" aria-label="Filtros">
          ${CHIPS.map(({ id, text }) => `<button type="button" class="chip" data-chip="${id}" aria-pressed="false">${text}</button>`).join('')}
          <button type="button" class="chip" id="btnSongFilters" aria-haspopup="dialog">${glyph('filters', 18)}<span>Filtros</span></button>
        </div>
      </div>
      <div class="recent-searches" hidden></div>
      <div class="songs-start">
        <div class="resume"></div>
        <h2 class="sr-only">Listas</h2>
        <div class="notebooks" role="list"></div>
        <nav class="more-ways" aria-label="Otras formas de buscar">
          ${this.way('known', 'chord', 'Con los acordes que sabes', 'Elígelos y salen las canciones que ya puedes tocar')}
          ${this.way('karaoke', 'voice', 'Para cantar', 'Karaoke con grabación, con vídeo o con la melodía escrita')}
          ${this.way('genres', 'record', 'Por género', 'Rock, pop, latina, metal, folk…')}
          ${this.way('artists', 'list', 'Artistas', 'De la A a la Z')}
        </nav>
      </div>
      <section class="songs-found" aria-labelledby="songsFoundTitle">
        <div class="found-head"><h2 id="songsFoundTitle">Las más conocidas</h2><p id="songsStatus" role="status"></p></div>
        <p class="songs-legend"></p>
        <div class="found-shortcuts"></div>
        <div class="found-list"><p class="list-wait">Abriendo la biblioteca…</p></div>
        <div class="found-end"></div>
      </section>`;
    const find = selector => this.home.querySelector(selector);
    this.input = find('#exploreSearchInput'); this.clear = find('#btnClearSearch'); this.begin = find('.songs-start'); this.shortcuts = find('.found-shortcuts'); this.end = find('.found-end');
    this.list = new SongList(find('.found-list'), { onOpen: () => this.recents.add(this.query, this.total) });
    this.input.addEventListener('input', () => { this.query = this.input.value; this.clear.hidden = !this.query; this.showRecents(false); clearTimeout(this.typing); this.typing = setTimeout(() => this.search(), TYPING_MS); });
    this.input.addEventListener('focus', () => this.showRecents(!this.query));
    this.input.addEventListener('keydown', event => this.typed(event));
    this.home.addEventListener('click', event => void this.clicked(event));
    this.showResume(); this.showNotebooks(); this.showConnection();
    if (songs.isOpen) void this.start();
  }

  way(place, icon, title, about) {
    return `<button type="button" class="way" data-place='${JSON.stringify({ [place]: true })}'>${glyph(icon, 24)}<span><strong>${title}</strong><small>${about}</small></span>${glyph('next', 20)}</button>`;
  }

  /** La biblioteca ya está leída: la primera lista y las pantallas que la estaban esperando. */
  start() {
    this.isReady = true;
    this.input.placeholder = `Busca entre ${number(songs.catalogue.size)} canciones`;
    this.search();
    // «Para cantar» no usa la biblioteca: ya está abierta y puede que se esté eligiendo algo en ella.
    if (this.place && !this.place.karaoke) this.openPage(this.place);
  }

  failed() {
    this.home.querySelector('.found-list').innerHTML = '<div class="empty"><p>No se ha podido abrir la biblioteca. Comprueba la conexión: solo hace falta la primera vez.</p><button type="button" class="tc-button" data-retry>Intentarlo otra vez</button></div>';
  }

  // ---------- Buscar ----------

  options(filters = this.filters) { return { query: this.query, instrument: instrument(), ...filters }; }

  search() {
    clearTimeout(this.typing);
    if (!this.isReady) return;
    const { isSearching } = this; let corrected;
    this.begin.hidden = isSearching;
    this.total = this.list.show(limit => { const found = songs.search({ ...this.options(), limit }); corrected = found.corrected; return found; });
    // Ninguna se llama así, pero se entiende lo que se pide: se enseña directamente.
    const ask = !this.total && this.query.trim() ? readAsk(this.query) : null; const isAsked = Boolean(ask && !ask.rest && !ask.like);
    if (isAsked) this.total = this.list.show(limit => songs.search({ ...this.options({ ...this.filters, ...ask.change }), query: '', limit }));
    this.home.querySelector('#songsFoundTitle').textContent = !isSearching ? 'Las más conocidas' : isAsked && this.total ? describeFilters(ask.change) : corrected ? `Canciones con «${corrected}»` : this.query.trim() ? 'Canciones' : 'Con estos filtros';
    this.home.querySelector('#songsStatus').textContent = isSearching ? (this.total ? plural(this.total, 'canción', 'canciones') : 'No hay ninguna') : '';
    this.showChips(); this.showShortcuts(corrected); this.showEnd();
  }

  /** Lo primero que se ofrece al buscar: el artista y los filtros que piden las palabras. */
  showShortcuts(corrected) {
    const query = this.query.trim(); const artists = query ? songs.matchArtists(corrected || query) : [];
    this.shortcuts.innerHTML = [
      ...(query ? readWishes(query) : []).map(({ text, change, place }) => `<button type="button" class="way is-short" ${place ? 'data-place' : 'data-wish'}='${escapeHTML(JSON.stringify(place || change))}'>${glyph('filters', 20)}<span><strong>${escapeHTML(text)}</strong></span>${glyph('next', 20)}</button>`),
      ...artists.map(({ name, count }) => `<button type="button" class="way is-short" data-artist="${escapeHTML(name)}">${glyph('list', 20)}<span><strong>${escapeHTML(name)}</strong><small>${plural(count, 'canción', 'canciones')}</small></span>${glyph('next', 20)}</button>`),
    ].join('');
  }

  /** Al final de una búsqueda, o cuando no hay nada: quitar filtros o poner la canción a mano. */
  showEnd() {
    const query = this.query.trim(); const filtering = isFiltering(this.filters);
    if (!this.isSearching || (this.total > 20 && !filtering)) { this.end.innerHTML = ''; return; }
    this.end.innerHTML = `
      ${this.total ? '' : `<p>${query ? `No hay ninguna canción con «${escapeHTML(query)}»${filtering ? ' y esos filtros' : ''}.` : 'Ninguna canción cumple esos filtros.'}</p>`}
      <div>${filtering ? '<button type="button" class="tc-button" data-clear-filters>Quitar los filtros</button>' : ''}${query ? '<button type="button" class="tc-button" data-add>Añadirla yo</button>' : ''}</div>`;
  }

  showChips() {
    for (const { id, on } of CHIPS) this.home.querySelector(`[data-chip="${id}"]`).setAttribute('aria-pressed', String(on(this.filters)));
    const count = hiddenFilters(this.filters); const button = this.home.querySelector('#btnSongFilters');
    button.classList.toggle('is-on', count > 0); button.querySelector('span').textContent = count ? `Filtros · ${count}` : 'Filtros';
  }

  typed(event) {
    if (event.key === 'Enter') {
      event.preventDefault(); this.search(); this.recents.add(this.query, this.total);
      if (matchMedia('(pointer: coarse)').matches) this.input.blur(); else this.list.focusFirst();
    } else if (event.key === 'ArrowDown') { event.preventDefault(); this.list.focusFirst(); }
    else if (event.key === 'Escape' && this.query) { event.preventDefault(); event.stopPropagation(); this.setQuery(''); }
  }

  setQuery(query) {
    this.query = query; this.input.value = query; this.clear.hidden = !query;
    this.search();
  }

  setFilters(change) {
    this.filters = { ...this.filters, ...change };
    this.search();
  }

  reset() {
    this.filters = { ...NO_FILTERS };
    this.setQuery(''); this.input.blur();
    this.container.scrollTop = 0;
  }

  async clicked(event) {
    const hit = selector => event.target.closest(selector);
    const chip = hit('[data-chip]');
    if (chip) { const { change } = CHIPS.find(({ id }) => id === chip.dataset.chip); this.setFilters(change(chip.getAttribute('aria-pressed') !== 'true')); return; }
    if (hit('#btnSongFilters')) { openFilters({ filters: this.filters, count: filters => songs.search({ ...this.options(filters), limit: 0 }).total, onChange: filters => this.setFilters(filters), returnFocus: () => this.home.querySelector('#btnSongFilters') }); return; }
    if (hit('#btnClearSearch')) { this.setQuery(''); this.input.focus(); return; }
    if (hit('#btnAddSong') || hit('[data-add]')) { openAddSong({ title: hit('[data-add]') ? this.query.trim() : '' }); return; }
    if (hit('[data-clear-filters]')) { this.setFilters({ ...NO_FILTERS }); return; }
    if (hit('[data-retry]')) { void songs.open().catch(() => this.failed()); return; }
    if (hit('[data-resume]')) { await this.resume(); return; }
    if (hit('[data-forget-searches]')) { this.recents.clear(); this.showRecents(false); this.input.focus(); return; }
    const recent = hit('[data-query]'); if (recent) { this.setQuery(recent.dataset.query); this.showRecents(false); return; }
    const wish = hit('[data-wish]'); if (wish) { this.query = ''; this.input.value = ''; this.clear.hidden = true; this.setFilters(JSON.parse(wish.dataset.wish)); return; }
    const artist = hit('[data-artist]'); if (artist) { this.recents.add(this.query, this.total); this.go({ artist: artist.dataset.artist }); return; }
    const place = hit('[data-place]'); if (place) this.go(JSON.parse(place.dataset.place));
  }

  /** Al tocar el buscador vacío: lo buscado hace poco y, para dar ideas, lo que se le puede pedir. */
  showRecents(visible) {
    const list = visible ? this.recents.read() : []; const host = this.home.querySelector('.recent-searches'); const chip = query => `<button type="button" class="chip" data-query="${escapeHTML(query)}">${escapeHTML(query)}</button>`;
    host.hidden = !visible; if (!visible) { host.innerHTML = ''; return; }
    host.innerHTML = `${list.length ? `<h2>Buscado hace poco</h2><div>${list.map(({ query }) => chip(query)).join('')}<button type="button" class="text-button" data-forget-searches>Borrar</button></div>` : ''}
      <h2>O pídelo con tus palabras</h2><div>${ASK_IDEAS.map(chip).join('')}</div>`;
  }

  showConnection() {
    this.home.querySelector('.songs-legend').innerHTML = navigator.onLine === false
      ? `Sin conexión: las canciones con ${glyph('cloud', 16)}<span class="sr-only">nube</span> se abren con sus acordes y sin letra.`
      : `${glyph('cloud', 16)}<span class="sr-only">Nube:</span> la letra se descarga la primera vez que abres la canción. Los acordes ya están en el dispositivo.`;
  }

  // ---------- La portada ----------

  /** Seguir por donde se dejó la última canción. */
  showResume() {
    this.session = new SessionRecovery().read(); const song = this.session?.song;
    this.home.querySelector('.resume').innerHTML = song ? `
      <button type="button" class="way" data-resume>${glyph(this.session.performanceMode === 'sing' ? 'voice' : 'play', 24)}<span><small>${this.session.performanceMode === 'sing' ? 'Sigue cantando' : 'Sigue tocando'}</small><strong>${escapeHTML(song.title)}</strong></span><span class="way-end">${escapeHTML(song.artist || '')}</span></button>` : '';
  }

  async resume() {
    const { session } = this; const { song } = session;
    // Las canciones de karaoke traen su grabación aparte: se abren con lo que se guardó de ellas.
    if (/^(practice|vocal|online-karaoke)-/.test(String(song.id)) || song.contentSource === 'youtube_ai') { showSong({ ...song, _practiceRecovery: session }); return; }
    // Si ya no está guardada (se borró, o no había sitio), se sigue con la copia de la última vez.
    if (song.lyricsChords && await savedSong(song).catch(() => song) === null) { showSong({ ...song, _practiceRecovery: session }); return; }
    await openSong({ id: song.id, title: song.title, artist: song.artist, recovery: session });
  }

  showNotebooks() {
    this.home.querySelector('.notebooks').innerHTML = listsForToday().map(({ id, name, songs: titles }) => `
      <div role="listitem"><button type="button" class="notebook" data-place='${JSON.stringify({ list: id })}'>
        <strong>${escapeHTML(name)}</strong>${titles.slice(0, 4).map(([title]) => `<span>${escapeHTML(title)}</span>`).join('')}
      </button></div>`).join('');
  }

  // ---------- Pantallas de dentro ----------

  openPage(place) {
    this.keep?.destroy(); this.keep = null;
    this.pageList?.destroy(); this.pageList = null;
    if (place.karaoke) { this.pageList = new KaraokeList(this.page, this.head('Para cantar')); return; }
    if (!this.isReady) { this.page.innerHTML = `${this.head('Un momento')}<p class="list-wait">Abriendo la biblioteca…</p>`; return; }
    if (place.list) this.openList(place.list);
    else if (place.artist) this.openArtist(place.artist);
    else if (place.like) this.openLike(place.like, place.by);
    else if (place.genre) this.openGenre(place.genre);
    else if (place.genres) this.openGenres();
    else if (place.artists) this.openArtists();
    else if (place.known) this.openKnown();
  }

  closePage() {
    this.keep?.destroy(); this.keep = null;
    this.pageList?.destroy(); this.pageList = null; this.letter = '';
    super.closePage();
  }

  keepBar(id, list) { this.keep = new KeepBar(this.page.querySelector('[data-keep-bar]'), id, list); }

  openList(id) {
    const list = SONG_LISTS.find(other => other.id === id);
    this.page.innerHTML = `${this.head(list.name, `${list.about} ${plural(listSongs(id).total, 'canción', 'canciones')}.`)}<div data-keep-bar></div><div class="found-list"></div>`;
    this.keepBar(`list-${id}`, () => listSongs(id, 200).songs);
    this.pageList = new SongList(this.page.querySelector('.found-list'));
    this.pageList.show(limit => listSongs(id, limit));
  }

  /** Canciones que se parecen a una. */
  openLike(title, artist) {
    const song = songs.find(title, artist); this.page.innerHTML = `${this.head(`Parecidas a ${title}`, 'Del mismo género, con acordes y ritmo parecidos')}<div class="found-list"></div>`;
    this.pageList = new SongList(this.page.querySelector('.found-list')); if (song) this.pageList.show(limit => songs.similar(song, limit)); else this.pageList.empty('Esa canción no está en la biblioteca.');
  }

  /** Todos los géneros, con el que más canciones tiene primero. */
  openGenres() {
    const list = songs.genres().filter(({ name }) => name).sort((a, b) => b.count - a.count);
    this.page.innerHTML = `${this.head('Por género')}
      <ul class="artist-list" role="list">${list.map(({ name, count }) => `<li><button type="button" class="artist-row" data-genre="${escapeHTML(name)}"><strong>${escapeHTML(genreName(name))}</strong><span>${number(count)}</span></button></li>`).join('')}</ul>`;
    this.page.onclick = event => { const row = event.target.closest('[data-genre]'); if (row) this.go({ genre: row.dataset.genre }); };
  }

  /** Las canciones de un género, de la más conocida a la menos, con los mismos filtros rápidos que en la portada. */
  openGenre(genre) {
    let filters = { ...NO_FILTERS, genre };
    this.page.innerHTML = `${this.head(genreName(genre), '<span data-genre-count></span>')}<div class="song-chips">${CHIPS.map(({ id, text }) => `<button type="button" class="chip" data-genre-chip="${id}" aria-pressed="false">${text}</button>`).join('')}</div><div class="found-list"></div>`;
    this.pageList = new SongList(this.page.querySelector('.found-list'));
    const show = () => { const { total } = songs.search({ ...filters, limit: 1 }); this.page.querySelector('[data-genre-count]').textContent = plural(total, 'canción', 'canciones'); if (total) this.pageList.show(limit => songs.search({ ...filters, limit })); else this.pageList.empty('Ninguna con esos filtros.'); };
    this.page.onclick = event => { const chip = event.target.closest('[data-genre-chip]'); if (!chip) return; const { on, change } = CHIPS.find(({ id }) => id === chip.dataset.genreChip); const next = !on(filters); filters = { ...filters, ...change(next) }; chip.setAttribute('aria-pressed', String(next)); show(); };
    show();
  }

  openArtist(artist) {
    const { count = 0, withChords = 0 } = songs.artists()[songs.catalogue.artistNumber(artist)] || {};
    const silent = count - withChords;
    this.page.innerHTML = `${this.head(artist, `${plural(count, 'canción', 'canciones')}${silent ? `, ${number(silent)} solo con la letra` : ''}`)}<div data-keep-bar></div><div class="found-list"></div>`;
    this.keepBar(`artist-${artist}`, () => songs.search({ artist, limit: 200 }).songs);
    this.pageList = new SongList(this.page.querySelector('.found-list'), { showsArtist: false });
    this.pageList.show(limit => songs.search({ artist, limit }));
  }

  openArtists() {
    this.page.innerHTML = `
      ${this.head('Artistas', plural(songs.catalogue.artists.length, 'artista', 'artistas'))}
      <div class="letters" role="group" aria-label="Por qué letra empieza"><button type="button" class="chip" data-letter="" aria-pressed="true">Más conocidos</button>${LETTERS.map(letter => `<button type="button" class="chip" data-letter="${letter}" aria-pressed="false">${letter}</button>`).join('')}</div>
      <ul class="artist-list" role="list"></ul><button type="button" class="song-list-more" hidden>Ver más</button>`;
    const list = this.page.querySelector('.artist-list'); const more = this.page.querySelector('.song-list-more');
    let chosen = []; let shown = 0;
    const grow = () => {
      list.insertAdjacentHTML('beforeend', chosen.slice(shown, shown + 120).map(({ name, count }) => `<li><button type="button" class="artist-row" data-artist="${escapeHTML(name)}"><strong>${escapeHTML(name)}</strong><span>${number(count)}</span></button></li>`).join(''));
      shown = Math.min(chosen.length, shown + 120); more.hidden = shown >= chosen.length;
    };
    // «The Beatles» está en la B y «Los Rodríguez» en la R.
    const inOrder = songs.artists().map(artist => ({ ...artist, sort: plain(artist.name).replace(/^(the|los|las|el|la) (?=.)/, '') }));
    const initial = ({ sort }) => (/^[a-z]/.test(sort) ? sort[0].toUpperCase() : '#');
    const show = letter => {
      this.letter = letter;
      chosen = letter ? inOrder.filter(artist => initial(artist) === letter).sort((a, b) => (a.sort < b.sort ? -1 : 1)) : [...inOrder].sort((a, b) => b.popularity - a.popularity || b.count - a.count).slice(0, 240);
      list.innerHTML = ''; shown = 0; grow();
      this.page.querySelectorAll('[data-letter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.letter === letter)));
    };
    this.page.onclick = event => {
      const letter = event.target.closest('[data-letter]'); const artist = event.target.closest('[data-artist]');
      if (letter) show(letter.dataset.letter); else if (artist) this.go({ artist: artist.dataset.artist }); else if (event.target === more) grow();
    };
    // Al volver de un artista se sigue en la misma letra.
    show(this.letter || '');
  }

  /** «Con los acordes que sabes»: se marcan y la lista cambia al momento. */
  openKnown() {
    const known = readKnownChords(); const names = notation();
    this.page.innerHTML = `
      ${this.head('Con los acordes que sabes', 'Marca los que ya te salen y abajo quedan las canciones que puedes tocar enteras.')}
      <div class="known-chords">${LEARNED.map(([title, chords]) => `<fieldset><legend>${title}</legend><div>${chords.map(chord => `<button type="button" class="chip" data-chord="${chord}" aria-pressed="${known.names.includes(chord)}">${escapeHTML(ChordProParser.formatChordDisplay(chord, names))}</button>`).join('')}</div></fieldset>`).join('')}</div>
      ${toggleRow('knownLoose', 'Contar también los parecidos', 'Un Dsus4 o un D/F# valen si sabes hacer D', known.isLoose)}
      <div class="found-head"><h2>Puedes tocar</h2><p role="status" data-known-count></p></div>
      <div class="found-list"></div>`;
    this.pageList = new SongList(this.page.querySelector('.found-list'));
    const everyName = [...new Set(songs.catalogue.chords.flatMap(line => line.split(' ')))].filter(Boolean);
    const show = () => {
      const playable = playableChords(known, everyName);
      const total = this.pageList.show(limit => (known.names.length ? songs.search({ known: playable, limit }) : { songs: [], total: 0 }));
      this.page.querySelector('[data-known-count]').textContent = known.names.length ? plural(total, 'canción', 'canciones') : 'Marca al menos un acorde';
    };
    this.page.onclick = event => {
      const chord = event.target.closest('[data-chord]'); const loose = event.target.closest('#knownLoose');
      if (chord) { const on = chord.getAttribute('aria-pressed') !== 'true'; chord.setAttribute('aria-pressed', String(on)); known.names = on ? [...known.names, chord.dataset.chord] : known.names.filter(name => name !== chord.dataset.chord); }
      else if (loose) { known.isLoose = !known.isLoose; loose.setAttribute('aria-checked', String(known.isLoose)); } else return;
      saveKnownChords(known); show();
    };
    show();
  }
}
