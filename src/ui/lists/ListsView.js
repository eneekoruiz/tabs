/**
 * @file ListsView.js
 * @description Listas: las favoritas, las recientes, las que ha añadido cada persona y los repertorios para
 * ensayar o tocar en directo. Cada una se abre en su propia pantalla.
 */
import { events } from '../../core/EventBus.js';
import { db } from '../../data/Database.js';
import { songs } from '../../data/SongSearch.js';
import { setlistManager } from '../../data/SetlistManager.js';
import { normalizeSongText as plain } from '../../data/catalog/SongIdentity.js';
import { appHistory } from '../AppHistory.js';
import { PlacedView } from '../PlacedView.js';
import { Sheet } from '../Sheet.js';
import { glyph } from '../Glyphs.js';
import { toast } from '../Toast.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { openAddSong } from '../songs/AddSong.js';
import { optionsButton, SongList } from '../songs/SongList.js';
import { openAddToSetlist, openNewSetlist } from './SetlistSheets.js';
import { openImportSongs } from './ImportSongs.js';
import { KeepBar } from './KeepBar.js';
import { SetlistPage } from './SetlistPage.js';
import { countAndTime } from './setlistText.js';

const number = value => value.toLocaleString('es');
/** A partir de cuántas canciones hace falta buscar dentro de una lista. */
const MANY = 15;

/** Lo último que se ha abierto, como está ahora en la biblioteca. */
function recentSongs() {
  const seen = new Set();
  return db.getRecentVisitedSongs().map(visit => songs.find(visit.title, visit.artist)).filter(song => song && !seen.has(song.id) && seen.add(song.id));
}

const LISTS = {
  favorites: { name: 'Favoritas', icon: 'star', songs: () => songs.favorites(), empty: 'Toca la estrella de una canción y la tendrás aquí.' },
  recent: { name: 'Recientes', icon: 'clock', songs: recentSongs, empty: 'Aquí salen las canciones que vas abriendo.' },
  own: { name: 'Añadidas por ti', icon: 'edit', songs: () => songs.added, empty: 'Puedes escribir una canción, pegarla de internet o abrir un archivo de Guitar Pro.' },
};

export class ListsView extends PlacedView {
  constructor(container) {
    super(container, 'library');
    this.render();
    this.registerUnsub(events.on('songs:changed', () => this.refresh()));
    this.registerUnsub(events.on('setlist:updated', () => { this.showSetlists(); this.setlist?.refresh(); }));
    this.registerUnsub(events.on('setlist:activeChanged', () => this.setlist?.refresh()));
    this.registerUnsub(events.on('lists:open', list => this.go({ list })));
    this.registerUnsub(() => this.closePage());
  }

  render() {
    this.home.innerHTML = `
      <header class="songs-head"><h1 tabindex="-1">Listas</h1><button type="button" class="icon-button" id="btnAddOwnSong" aria-haspopup="dialog" aria-label="Añadir una canción">${glyph('plus', 24)}</button></header>
      <nav class="more-ways" aria-label="Tus canciones">${Object.entries(LISTS).map(([id, { name, icon }]) => `<button type="button" class="way is-short" data-list="${id}">${glyph(icon, 24)}<span><strong>${name}</strong></span><span class="way-end" data-count="${id}"></span>${glyph('next', 20)}</button>`).join('')}</nav>
      <section aria-labelledby="setlistsTitle">
        <div class="found-head"><h2 id="setlistsTitle">Repertorios</h2></div>
        <p class="lists-about">Las canciones de un concierto o un ensayo, en orden y con su cejilla a mano.</p>
        <div class="more-ways setlists"></div>
        <div class="lists-actions"><button type="button" class="tc-button" id="btnCreateSetlist" aria-haspopup="dialog">${glyph('plus', 20)}Nuevo repertorio</button>
        <button type="button" class="tc-button" id="btnImportSongs" aria-haspopup="dialog">${glyph('import', 20)}Traer canciones de otro sitio</button></div>
      </section>`;
    this.home.addEventListener('click', event => {
      const list = event.target.closest('[data-list]'); const setlist = event.target.closest('[data-setlist]');
      if (list) this.go({ list: list.dataset.list });
      else if (setlist) this.go({ setlist: Number(setlist.dataset.setlist) });
      else if (event.target.closest('#btnAddOwnSong')) openAddSong();
      else if (event.target.closest('#btnImportSongs')) openImportSongs({ returnFocus: event.target.closest('button') });
      else if (event.target.closest('#btnCreateSetlist')) openNewSetlist({ onCreate: created => this.go({ setlist: created.id }) });
    });
    this.refresh(); this.showSetlists();
  }

  arrive(event) {
    super.arrive(event);
    this.refresh();
  }

  refresh() {
    if (!songs.isOpen) return;
    for (const [id, list] of Object.entries(LISTS)) this.home.querySelector(`[data-count="${id}"]`).textContent = number(list.songs().length);
    // Una lista vacía deja de estarlo sin salir de ella: al añadir una canción o deshacer un borrado.
    if (this.waiting || this.isEmpty) this.openPage(this.place);
  }

  showSetlists() {
    this.home.querySelector('.setlists').innerHTML = setlistManager.setlists.map(setlist => `
      <button type="button" class="way" data-setlist="${setlist.id}">${glyph('book', 24)}<span><strong>${escapeHTML(setlist.name)}</strong><small>${countAndTime(setlist)}</small></span>${glyph('next', 20)}</button>`).join('');
  }

  openPage(place) {
    this.closePage();
    if (!place) return;
    if (place.setlist) { this.setlist = new SetlistPage(this, place.setlist); return; }
    const { name, empty } = LISTS[place.list];
    this.waiting = !songs.isOpen;
    if (this.waiting) { this.page.innerHTML = `${this.head(name)}<p class="list-wait">Abriendo la biblioteca…</p>`; void songs.open().catch(() => {}); return; }
    const all = LISTS[place.list].songs(); this.isEmpty = !all.length;
    this.page.innerHTML = `
      ${this.head(name, all.length ? `${number(all.length)} ${all.length === 1 ? 'canción' : 'canciones'}` : '', place.list === 'own' ? `<button type="button" class="icon-button" data-add aria-haspopup="dialog" aria-label="Añadir una canción">${glyph('plus', 24)}</button>` : '')}
      ${all.length > MANY ? `<div class="search-field is-plain">${glyph('search', 22)}<input type="search" id="libSearchInput" aria-label="Buscar en ${name}" placeholder="Buscar en ${name}" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false"></div>` : ''}
      <div data-keep-bar></div>
      <div class="found-list"></div>`;
    if (all.length) this.keep = new KeepBar(this.page.querySelector('[data-keep-bar]'), place.list, () => LISTS[place.list].songs());
    this.list = new SongList(this.page.querySelector('.found-list'), place.list === 'own' ? { side: optionsButton(song => this.openOptions(song)) } : {});
    if (this.isEmpty) {
      this.list.empty(empty);
      this.page.querySelector('.empty').insertAdjacentHTML('beforeend', place.list === 'own' ? '<button type="button" class="tc-button is-primary" data-add>Añadir una canción</button>' : '<button type="button" class="tc-button is-primary" data-browse>Ver canciones</button>');
    } else this.show(all, '');
    this.page.oninput = event => { if (event.target.id === 'libSearchInput') this.show(LISTS[place.list].songs(), event.target.value); };
    this.page.onclick = event => {
      if (event.target.closest('[data-add]')) openAddSong();
      else if (event.target.closest('[data-browse]')) appHistory.go('explore');
    };
  }

  show(all, query) {
    const words = plain(query).split(' ').filter(Boolean);
    const found = words.length ? all.filter(song => { const text = plain(`${song.title} ${song.artist}`); return words.every(word => text.includes(word)); }) : all;
    if (found.length) this.list.show(limit => ({ songs: found.slice(0, limit), total: found.length })); else this.list.empty('Ninguna con esas palabras.');
  }

  closePage() {
    this.keep?.destroy(); this.keep = null;
    this.list?.destroy(); this.list = null; this.setlist?.destroy(); this.setlist = null; this.waiting = false; this.isEmpty = false;
    super.closePage();
  }

  /** Lo que se puede hacer con una canción propia. */
  openOptions(song) {
    const back = document.activeElement;
    const sheet = new Sheet({ id: 'songOptions', title: song.title, subtitle: song.artist || '', returnFocus: () => (back?.isConnected ? back : this.page.querySelector('.song-row-side')) });
    const row = (action, icon, text) => `<button type="button" class="song-action-row" data-action="${action}">${glyph(icon, 22)}<span>${text}</span></button>`;
    sheet.body.innerHTML = row('favorite', song.isFavorite ? 'starred' : 'star', song.isFavorite ? 'Quitar de favoritas' : 'Marcar como favorita') + row('setlist', 'book', 'Añadir a un repertorio') + (song.chords || song.hasLyrics ? row('edit', 'edit', 'Corregir la letra o los acordes') : '') + row('delete', 'trash', 'Borrar');
    sheet.body.addEventListener('click', async event => {
      const action = event.target.closest('[data-action]')?.dataset.action; if (!action) return;
      sheet.close({ restoreFocus: action !== 'edit' && action !== 'setlist' });
      if (action === 'favorite') await db.toggleFavorite(song.id);
      else if (action === 'setlist') openAddToSetlist({ id: song.id });
      else if (action === 'edit') openAddSong({ song: await db.getSong(song.id) });
      else if (action === 'delete') {
        const record = await db.getSong(song.id); await db.deleteSong(song.id);
        toast.show(`«${song.title}» borrada`, { action: { label: 'Deshacer', onClick: () => { if (record) void db.saveSong(record); } } });
      }
    });
  }
}
