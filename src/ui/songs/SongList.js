/**
 * @file SongList.js
 * @description Una lista de canciones: cada fila se toca entera para abrirla. Se pinta por tandas según se
 * baja, así que da igual que haya diez o cincuenta mil.
 */
import { events } from '../../core/EventBus.js';
import { songs } from '../../data/SongSearch.js';
import { openSong, toggleFavorite } from '../OpenSong.js';
import { ChordProParser } from '../lyrics/ChordProParser.js';
import { glyph } from '../Glyphs.js';
import { escapeHTML } from '../../utils/sanitize.js';

const STEP = 60;
/** Acordes a la vista en cada fila; en pantallas muy estrechas, uno menos. */
const SHOWN = 4;

export const notation = () => { try { return localStorage.getItem('app_notation') === 'latin' ? 'latin' : 'anglo'; } catch { return 'anglo'; } };

/** Los acordes de una canción, en el orden en que salen: los primeros y cuántos quedan. */
export function chordNames(chords, names = notation()) {
  const list = String(chords || '').split(' ').filter(Boolean);
  if (!list.length) return '<span class="song-row-chords is-empty">solo letra</span>';
  const rest = list.length - SHOWN;
  return `<span class="song-row-chords"><span class="sr-only">Acordes: </span>${list.slice(0, SHOWN).map(chord => `<b>${escapeHTML(ChordProParser.formatChordDisplay(chord, names))}</b>`).join(' ')}${rest > 0 ? ` <i>+${rest}</i>` : ''}${rest > -1 ? ` <i class="is-narrow">+${rest + 1}</i>` : ''}</span>`;
}

/** El botón de la derecha de cada fila: la estrella, si no se pide otro. */
const STAR = {
  html: song => `aria-pressed="${Boolean(song.isFavorite)}" aria-label="Favorita: ${escapeHTML(song.title)}">${glyph(song.isFavorite ? 'starred' : 'star', 22)}`,
  click: song => toggleFavorite(song),
};
/** @param {(song: object) => void} click abre las opciones de la canción */
export const optionsButton = click => ({ html: song => `aria-haspopup="dialog" aria-label="Opciones de ${escapeHTML(song.title)}">${glyph('more', 22)}`, click });

/** La letra de estas canciones no viene con la app: se descarga la primera vez que se abren. */
const cloud = song => (song.hasLyrics || song.hasScore || !song.catalogId ? '' : `<span class="song-row-cloud">${glyph('cloud', 15)}<span class="sr-only">, la letra se descarga al abrirla</span></span>`);

const versionsText = count => (count > 1 ? `${count} versiones` : '');

export class SongList {
  /**
   * @param {HTMLElement} host
   * @param {object} [options]
   * @param {{html: (song: object) => string, click: (song: object) => unknown}|null} [options.side] el botón de la derecha
   * @param {boolean} [options.showsArtist]
   * @param {(song: object) => void} [options.onOpen] avisa antes de abrir una
   * @param {(song: object) => Promise<unknown>} [options.open]
   */
  constructor(host, { side = STAR, showsArtist = true, onOpen = null, open = song => openSong({ id: song.id, title: song.title, artist: song.artist }) } = {}) {
    Object.assign(this, { host, side, showsArtist, onOpen, open, shown: [] });
    this.click = event => void this.clicked(event); this.key = event => this.moved(event);
    host.addEventListener('click', this.click); host.addEventListener('keydown', this.key);
    this.forget = events.on('songs:changed', () => this.refresh());
  }

  /** @param {(limit: number) => {songs: object[], total: number}} source las primeras `limit` canciones de la lista */
  show(source) {
    this.source = source; this.shown = [];
    this.host.innerHTML = '<ul class="song-list" role="list"></ul><button type="button" class="song-list-more" hidden>Ver más</button>';
    this.list = this.host.firstElementChild; this.sentinel = this.host.lastElementChild;
    return this.grow();
  }

  /** En vez de canciones, por qué no hay ninguna. */
  empty(text) {
    this.shown = []; this.list = null; this.observer?.disconnect();
    this.host.innerHTML = `<div class="empty"><p>${escapeHTML(text)}</p></div>`;
  }

  /** Añade la tanda siguiente. */
  grow() {
    const { songs: all, total } = this.source(this.shown.length + STEP);
    const from = this.shown.length; const fresh = all.slice(from);
    this.shown.push(...fresh);
    this.list.insertAdjacentHTML('beforeend', fresh.map((song, i) => this.row(song, from + i)).join(''));
    this.sentinel.hidden = !fresh.length || this.shown.length >= total;
    this.watch();
    return total;
  }

  /** La tanda siguiente se pide antes de llegar al final; sin observador, queda el botón. */
  watch() {
    this.observer?.disconnect();
    if (this.sentinel.hidden || !('IntersectionObserver' in globalThis)) return;
    this.observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) this.grow(); }, { root: this.host.closest('.view-container'), rootMargin: '900px' });
    this.observer.observe(this.sentinel);
  }

  row(song, i) {
    const under = [this.showsArtist ? song.artist || 'Sin artista' : '', song.isOwn ? 'tuya' : '', song.isExtra || song.catalogId ? versionsText(songs.versionCount(song)) : ''].filter(Boolean).map(escapeHTML).join(' · ');
    return `
      <li class="song-row" data-i="${i}">
        <button type="button" class="song-row-open">
          <span class="song-row-names"><strong>${escapeHTML(song.title)}</strong> <span>${under}${cloud(song)}</span></span>
          ${song.note ? `<span class="song-row-chords is-empty">${escapeHTML(song.note)}</span>` : song.sourceUrl && !song.chords || song.isExtra && !song.chords ? '<span class="song-row-chords is-empty">vídeo</span>' : song.hasScore && !song.chords ? '<span class="song-row-chords is-empty">partitura</span>' : chordNames(song.chords)}
        </button>
        ${this.side ? `<button type="button" class="song-row-side" ${this.side.html(song)}</button>` : ''}
      </li>`;
  }

  async clicked(event) {
    if (event.target === this.sentinel) { this.grow(); return; }
    const row = event.target.closest('.song-row'); if (!row) return;
    const song = this.shown[Number(row.dataset.i)];
    if (event.target.closest('.song-row-side')) {
      // Lo que tarda en guardarse, los demás toques no cuentan: si no, la estrella acabaría como empezó.
      if (row.dataset.sideBusy) return;
      row.dataset.sideBusy = 'true';
      try { await this.side.click(song); } finally { delete row.dataset.sideBusy; }
      return;
    }
    if (!event.target.closest('.song-row-open') || row.getAttribute('aria-busy') === 'true') return;
    this.onOpen?.(song);
    row.setAttribute('aria-busy', 'true');
    try { await this.open(song); } finally { row.removeAttribute('aria-busy'); }
  }

  /** Con el teclado, las flechas van de una canción a otra. */
  moved(event) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const row = event.target.closest('.song-row'); if (!row) return;
    const other = event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
    if (!other) return;
    event.preventDefault(); other.querySelector(`.${event.target.className.split(' ')[0]}`)?.focus();
  }

  /** Pone al día las filas que ya se ven, sin moverlas: favoritas, letras que ya están y canciones borradas. */
  refresh() {
    if (!this.list) return;
    for (const row of [...this.list.children]) {
      const i = Number(row.dataset.i); const before = this.shown[i]; const now = songs.again(before);
      if (now === undefined) continue;
      if (!now) { row.remove(); continue; }
      if (now.id === before.id && now.isFavorite === before.isFavorite && now.hasLyrics === before.hasLyrics && now.title === before.title) continue;
      this.shown[i] = { ...before, ...now };
      this.redraw(row, i);
    }
  }

  /** Vuelve a pintar todas las filas: cuando lo que cambia es el botón de la derecha y no la canción. */
  refreshAll() { for (const row of this.list ? [...this.list.children] : []) this.redraw(row, Number(row.dataset.i)); }

  redraw(row, i) {
    const focused = row.contains(document.activeElement) && document.activeElement.className;
    row.outerHTML = this.row(this.shown[i], i);
    if (focused) this.list.querySelector(`[data-i="${i}"] .${focused}`)?.focus({ preventScroll: true });
  }

  focusFirst() { this.list?.querySelector('.song-row-open')?.focus(); }

  destroy() {
    this.observer?.disconnect(); this.forget();
    this.host.removeEventListener('click', this.click); this.host.removeEventListener('keydown', this.key);
  }
}
