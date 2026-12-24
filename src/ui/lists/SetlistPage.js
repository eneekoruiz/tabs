/**
 * @file SetlistPage.js
 * @description Un repertorio: sus canciones en orden, con lo que hay que preparar entre una y otra.
 * El orden se cambia arrastrando o, con el teclado, con las flechas sobre el asa.
 */
import { db } from '../../data/Database.js';
import { setlistManager } from '../../data/SetlistManager.js';
import { appHistory } from '../AppHistory.js';
import { openSong } from '../OpenSong.js';
import { glyph } from '../Glyphs.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { openSetlistOptions, openSetlistSong, openSongPicker } from './SetlistSheets.js';
import { songs as library } from '../../data/SongSearch.js';
import { KeepBar } from './KeepBar.js';
import { clock, countAndTime } from './setlistText.js';

const capoText = capo => (capo ? `cejilla ${capo}` : '');

export class SetlistPage {
  /**
   * @param {import('./ListsView.js').ListsView} view
   * @param {number} id
   */
  constructor(view, id) {
    this.view = view; this.id = id; this.page = view.page;
    this.songs = new Map();
    this.page.innerHTML = '<div class="setlist-page"></div>'; this.host = this.page.firstElementChild;
    this.host.addEventListener('click', event => void this.clicked(event));
    this.host.addEventListener('keydown', event => this.moved(event));
    this.host.addEventListener('pointerdown', event => { const grip = event.target.closest('.setlist-grip'); if (grip) this.drag(event, grip.closest('li')); });
    void this.refresh();
  }

  async refresh() {
    const setlist = setlistManager.getSetlist(this.id);
    if (!setlist) { if (!this.gone && this.view.place?.setlist === this.id) appHistory.back(); this.gone = true; return; }
    const missing = setlist.songIds.filter(id => !this.songs.has(id));
    await Promise.all(missing.map(async id => this.songs.set(id, await db.getSong(id).catch(() => null))));
    if (!this.gone && !this.dragging) this.render(setlist);
  }

  render(setlist) {
    const focused = this.host.contains(document.activeElement) ? document.activeElement : null; const kept = focused?.dataset.key;
    const count = setlist.songIds.length; const active = setlistManager.activeSetlistId === this.id;
    this.host.innerHTML = `
      ${this.view.head(setlist.name, countAndTime(setlist), `<button type="button" class="icon-button" data-act="options" data-key="options" aria-haspopup="dialog" aria-label="Opciones del repertorio">${glyph('more', 24)}</button>`)}
      ${count ? `<div class="setlist-actions">
        <button type="button" class="tc-button is-primary" data-act="start" data-key="start">${glyph('play', 20)}${active ? 'Empezar de nuevo' : 'Empezar'}</button>
        <button type="button" class="tc-button" data-act="add" data-key="add" aria-haspopup="dialog">${glyph('plus', 20)}Añadir canciones</button>
      </div>
      <div data-keep-bar></div>
      <ol class="setlist-songs">${setlist.songIds.map((id, i) => this.row(setlist, id, i)).join('')}</ol>
      <p class="sr-only" id="setlistHelp">Con las flechas arriba y abajo se cambia el orden.</p>`
      : `<div class="empty"><p>Todavía no tiene canciones. Se tocan en el orden en que las pongas y luego puedes moverlas.</p><button type="button" class="tc-button is-primary" data-act="add" data-key="add" aria-haspopup="dialog">${glyph('plus', 20)}Añadir canciones</button></div>`}
      <p class="sr-only" role="status" data-status></p>`;
    this.keep?.destroy(); this.keep = count ? new KeepBar(this.host.querySelector('[data-keep-bar]'), `setlist-${this.id}`, () => [...this.songs.values()].map(song => song && library.isOpen && library.find(song.title, song.artist)).filter(Boolean)) : null;
    if (kept) this.host.querySelector(`[data-key="${kept}"]`)?.focus({ preventScroll: true });
  }

  row(setlist, id, i) {
    const song = this.songs.get(id); const { capo, tuning, durationSeconds } = setlistManager.getSongMetadata(this.id, id);
    const title = song?.title || 'Canción borrada'; const isNow = setlistManager.activeSetlistId === this.id && setlistManager.activeSongIndex === i;
    const facts = [capoText(capo), tuning, durationSeconds && clock(durationSeconds)].filter(Boolean);
    const warnings = setlistManager.getTransitionWarnings(this.id, i, this.songs);
    return `
      <li data-i="${i}" ${isNow ? 'aria-current="true"' : ''}>
        ${warnings.length ? `<p class="setlist-change">${warnings.map(escapeHTML).join('. ')}</p>` : ''}
        <div class="setlist-row">
          <button type="button" class="setlist-grip" data-key="grip-${id}" aria-describedby="setlistHelp" aria-label="Mover ${escapeHTML(title)}, la ${i + 1} de ${setlist.songIds.length}">${glyph('grip', 22)}</button>
          <button type="button" class="song-row-open" data-act="open" data-key="open-${id}" ${song ? '' : 'disabled'}>
            <span class="setlist-number" aria-hidden="true">${i + 1}</span>
            <span class="song-row-names"><strong>${escapeHTML(title)}</strong> <span>${escapeHTML(song?.artist || '')}</span></span>
            ${facts.length ? `<span class="setlist-facts">${facts.map(fact => `<span>${escapeHTML(fact)}</span>`).join('')}</span>` : ''}
          </button>
          <button type="button" class="song-row-side" data-act="song" data-key="song-${id}" aria-haspopup="dialog" aria-label="Opciones de ${escapeHTML(title)}">${glyph('more', 22)}</button>
        </div>
      </li>`;
  }

  async clicked(event) {
    const button = event.target.closest('[data-act]'); if (!button) return;
    const i = Number(button.closest('li')?.dataset.i); const setlist = setlistManager.getSetlist(this.id); const id = setlist?.songIds[i];
    switch (button.dataset.act) {
      case 'options': openSetlistOptions(this.id); break;
      case 'add': openSongPicker(this.id); break;
      case 'song': openSetlistSong(this.id, this.songs.get(id) || { id, title: 'Canción borrada' }, i); break;
      case 'open': await openSong({ id }); break;
      case 'start': {
        const ready = await setlistManager.startRehearsal(this.id);
        if (ready) await openSong({ id: ready.songId });
        break;
      }
      default:
    }
  }

  moved(event) {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]; const grip = event.target.closest('.setlist-grip');
    if (!step || !grip) return;
    event.preventDefault(); const i = Number(grip.closest('li').dataset.i); void this.move(i, i + step);
  }

  async move(from, to) {
    if (!await setlistManager.moveSong(this.id, from, to)) return;
    const setlist = setlistManager.getSetlist(this.id);
    this.host.querySelector('[data-status]').textContent = `${this.songs.get(setlist.songIds[to])?.title || 'La canción'} pasa a la posición ${to + 1}`;
  }

  /** La fila sigue al dedo y las demás le hacen sitio. */
  drag(event, item) {
    if (event.button) return;
    event.preventDefault();
    const list = item.parentElement; const items = [...list.children]; const from = items.indexOf(item);
    const scroller = this.view.container; const boxes = items.map(other => other.getBoundingClientRect()); const top = scroller.scrollTop; const start = event.clientY; let y = start; let to = from; let frame = 0;
    this.dragging = true; item.classList.add('is-dragging'); list.setPointerCapture?.(event.pointerId);
    const place = () => {
      const shift = y - start + scroller.scrollTop - top; const middle = boxes[from].top + boxes[from].height / 2 + shift;
      to = boxes.reduce((count, box, i) => count + (i !== from && box.top + box.height / 2 < middle ? 1 : 0), 0);
      item.style.transform = `translateY(${shift}px)`;
      items.forEach((other, i) => { if (i !== from) other.style.transform = i > from && i <= to ? `translateY(${-boxes[from].height}px)` : i < from && i >= to ? `translateY(${boxes[from].height}px)` : ''; });
    };
    // Cerca del borde de la pantalla la lista se desplaza sola.
    const scroll = () => {
      const { top: up, bottom } = scroller.getBoundingClientRect(); const push = y < up + 80 ? y - up - 80 : y > bottom - 120 ? y - bottom + 120 : 0;
      if (push) { scroller.scrollTop += Math.max(-14, Math.min(14, push / 6)); place(); }
      frame = requestAnimationFrame(scroll);
    };
    const move = change => { y = change.clientY; place(); };
    const end = done => {
      cancelAnimationFrame(frame); list.removeEventListener('pointermove', move); list.removeEventListener('pointerup', end); list.removeEventListener('pointercancel', end);
      item.classList.remove('is-dragging'); items.forEach(other => { other.style.transform = ''; }); this.dragging = false;
      if (done.type === 'pointerup' && to !== from) { items[to].insertAdjacentElement(to > from ? 'afterend' : 'beforebegin', item); void this.move(from, to); }
    };
    list.addEventListener('pointermove', move); list.addEventListener('pointerup', end); list.addEventListener('pointercancel', end);
    frame = requestAnimationFrame(scroll);
  }

  destroy() { this.gone = true; this.keep?.destroy(); }
}
