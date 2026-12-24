/**
 * @file OfflinePanel.js
 * @description En Ajustes, lo que ya funciona sin conexión: cada paquete con lo que pesa y cómo va. Lo normal se
 * guarda solo; lo que pesa mucho, si se pide, y se puede quitar.
 */
import { events } from '../core/EventBus.js';
import { songs } from '../data/SongSearch.js';
import { KeepBar } from './lists/KeepBar.js';
import { offlinePacks } from '../data/OfflinePacks.js';
import { escapeHTML } from '../utils/sanitize.js';

const size = bytes => (bytes >= 1e9 ? `${(bytes / 1e9).toLocaleString('es', { maximumFractionDigits: 1 })} GB` : `${Math.max(1, Math.round(bytes / 1e6)).toLocaleString('es')} MB`);

export class OfflinePanel {
  constructor(host, packs = offlinePacks) {
    this.host = host; this.packs = packs; this.problems = new Map();
    this.unsub = events.on('offline:changed', change => this.progress(change));
    host.addEventListener('click', event => { const button = event.target.closest('button[data-pack]'); if (button) void this.act(button.dataset.pack, button.dataset.do); });
    void this.render();
  }

  destroy() { this.keep?.destroy(); this.unsub(); this.isGone = true; }

  async render() {
    if (!this.packs.isSupported) { this.host.innerHTML = '<p>Este navegador no deja guardar la app. Suele pasar en las ventanas privadas.</p>'; return; }
    try {
      const list = await this.packs.list(); if (this.isGone) return;
      const isAll = list.every(pack => pack.isOptional || pack.state === 'saved');
      this.host.innerHTML = `<p id="offlineSummary">${isAll ? 'Todo listo: la app, el cancionero y los instrumentos funcionan sin conexión.' : 'La app se va guardando sola mientras la usas.'}</p>
        <ul class="offline-packs">${list.map(pack => this.row(pack)).join('')}</ul>
        <h3>Letras de las más conocidas</h3><p>De casi todas las canciones viene el cifrado y la letra se trae al abrirlas. Las de tus favoritas y repertorios se guardan solas; aquí puedes traer de cien en cien las quinientas más conocidas.</p><div id="offlineLyrics"></div>`;
      this.keep?.destroy(); this.keep = songs.isOpen ? new KeepBar(this.host.querySelector('#offlineLyrics'), 'conocidas', () => songs.search({ chords: true, limit: 500 }).songs) : null;
    } catch (error) { console.warn('[Sin conexión]', error); if (!this.isGone) this.host.innerHTML = `<p>${escapeHTML(error.name === 'OfflineError' ? error.message : 'No se ha podido mirar qué hay guardado.')}</p>`; }
  }

  row({ id, name, about, bytes, saved, state, isOptional }) {
    const words = { saved: `Guardado · ${size(bytes)}`, saving: `${size(saved)} de ${size(bytes)}`, partial: `${size(saved)} de ${size(bytes)}`, missing: size(bytes) };
    const button = state === 'saved' ? (isOptional ? ['remove', 'Quitar'] : null) : state === 'saving' ? null : ['save', 'Guardar'];
    return `<li data-row="${id}" data-state="${state}"><span><strong>${escapeHTML(name)}</strong><small>${escapeHTML(about)}</small><em>${words[state]}</em>${this.problems.has(id) ? `<b role="alert">${escapeHTML(this.problems.get(id))}</b>` : ''}</span>${button ? `<button type="button" class="tc-button" data-pack="${id}" data-do="${button[0]}" aria-label="${button[1]} ${escapeHTML(name)}">${button[1]}</button>` : ''}</li>`;
  }

  /** Mientras se baja solo cambia la cifra; al terminar, se vuelve a pintar. */
  progress({ id, saved, bytes } = {}) {
    const text = id && bytes ? this.host.querySelector(`[data-row="${id}"] em`) : null;
    if (text) { text.textContent = `${size(saved)} de ${size(bytes)}`; return; }
    clearTimeout(this.later); this.later = setTimeout(() => { if (!this.isGone) void this.render(); }, 60);
  }

  async act(id, what) {
    this.problems.delete(id);
    try {
      if (what === 'remove') await this.packs.remove(id);
      else { void this.packs.keepStorage(); const saving = this.packs.save(id); setTimeout(() => void this.render(), 0); await saving; }
    } catch (error) { if (error.name !== 'AbortError') this.problems.set(id, error.name === 'OfflineError' ? error.message : 'No se ha podido guardar. Puede que falte sitio en el dispositivo.'); }
    if (!this.isGone) await this.render();
  }
}
