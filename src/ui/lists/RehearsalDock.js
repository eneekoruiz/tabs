/**
 * @file RehearsalDock.js
 * @description Con un repertorio en marcha: por qué tema va y pasar al siguiente sin salir de la canción.
 * También se pasa de tema deslizando el dedo hacia los lados sobre la letra.
 */
import { events } from '../../core/EventBus.js';
import { songs } from '../../data/SongSearch.js';
import { setlistManager } from '../../data/SetlistManager.js';
import { openSong } from '../OpenSong.js';
import { glyph } from '../Glyphs.js';
import { escapeHTML } from '../../utils/sanitize.js';

export class RehearsalDock {
  constructor() {
    this.root = document.createElement('section');
    this.root.id = 'setlistRehearsalDock'; this.root.className = 'rehearsal-dock'; this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Repertorio en marcha');
    document.body.append(this.root);
    this.root.addEventListener('click', event => void this.clicked(event));
    for (const name of ['setlist:activeChanged', 'setlist:rehearsalUpdated', 'setlist:updated', 'songs:changed']) events.on(name, () => this.render());
    events.on('setlist:openSong', id => { void openSong({ id }); });
    this.render();
  }

  render() {
    const setlist = setlistManager.getActiveSetlist(); const isOn = Boolean(setlist && setlistManager.activeMode === 'rehearsal');
    document.body.classList.toggle('has-rehearsal', isOn);
    this.root.hidden = !isOn;
    if (!isOn) { this.root.innerHTML = ''; this.drawn = ''; return; }
    const i = setlistManager.activeSongIndex; const count = setlist.songIds.length; const session = setlistManager.rehearsalSession;
    const name = id => songs.saved(id)?.title || ''; const counting = session?.status === 'countdown';
    const now = counting ? `Empieza en ${session.remaining}` : name(setlist.songIds[i]) || 'Canción'; const next = setlist.songIds[i + 1];
    const under = counting ? name(setlist.songIds[i]) : `${i + 1} de ${count}${next === undefined ? ', la última' : name(next) ? `. Después: ${name(next)}` : ''}`;
    const html = `
      <button type="button" class="rehearsal-step" data-rehearsal-action="previous" aria-label="Canción anterior" ${counting || i <= 0 ? 'disabled' : ''}>${glyph('back', 26)}</button>
      <button type="button" class="rehearsal-now" data-rehearsal-action="open" aria-label="Volver a ${escapeHTML(now)}" ${counting ? 'disabled' : ''}><strong>${escapeHTML(now)}</strong><span>${escapeHTML(under)}</span></button>
      <button type="button" class="rehearsal-step" data-rehearsal-action="next" aria-label="Canción siguiente" ${counting || i >= count - 1 ? 'disabled' : ''}>${glyph('next', 26)}</button>
      <button type="button" class="rehearsal-end" data-rehearsal-action="end" aria-label="${counting ? 'Cancelar' : 'Terminar el repertorio'}">${glyph('close', 20)}</button>
      <p class="sr-only" role="status">${counting ? escapeHTML(now) : session?.status === 'awaiting-manual' ? 'Canción terminada' : ''}</p>`;
    if (html === this.drawn) return;
    const focused = this.root.contains(document.activeElement) && document.activeElement.dataset.rehearsalAction;
    this.drawn = html; this.root.innerHTML = html;
    if (focused) (this.root.querySelector(`[data-rehearsal-action="${focused}"]:not(:disabled)`) || this.root.querySelector('.rehearsal-now'))?.focus({ preventScroll: true });
  }

  async clicked(event) {
    const action = event.target.closest('[data-rehearsal-action]')?.dataset.rehearsalAction;
    if (!action || this.isBusy) return;
    if (action === 'end') { setlistManager.endRehearsal(); return; }
    this.isBusy = true;
    try {
      if (action === 'open') await openSong({ id: setlistManager.getActiveSetlist().songIds[setlistManager.activeSongIndex] });
      else if (action === 'next') await setlistManager.playNextSongInSetlist(); else await setlistManager.playPreviousSongInSetlist();
    } finally { this.isBusy = false; }
  }
}
