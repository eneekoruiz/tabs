/** «Guardar sin conexión» de una lista: cuántas letras faltan, un botón para traerlas y por dónde va. */
import { events } from '../../core/EventBus.js';
import { AT_ONCE } from '../../data/LyricsKeeper.js';
import { songAndPage } from '../OpenSong.js';
import { LyricsKeeper } from '../../data/LyricsKeeper.js';
import { glyph } from '../Glyphs.js';

export const lyricsKeeper = new LyricsKeeper({ open: songAndPage });
const number = value => value.toLocaleString('es');
const STOPPED = { offline: 'Se ha ido la conexión. Lo que ya estaba se queda guardado.', failed: 'Quien tiene las letras no responde. Prueba dentro de un rato.', cancelled: '' };

export class KeepBar {
  /** @param {Element} host @param {string} id @param {() => object[]} songs las de la lista, como están ahora */
  constructor(host, id, songs) {
    Object.assign(this, { host, id, songs }); host.classList.add('keep-bar'); this.problem = '';
    this.unsubs = [events.on('lyrics:kept', change => { if (change.id === id || change.isOver) this.show(); }), events.on('songs:changed', () => { if (lyricsKeeper.running?.id !== id) this.show(); })];
    this.click = event => { const button = event.target.closest('button'); if (button) void this.act(button.dataset.keep); };
    host.addEventListener('click', this.click); this.show();
  }

  show() {
    const run = lyricsKeeper.running?.id === this.id ? lyricsKeeper.running : null;
    if (run) { this.host.innerHTML = `<p role="status">Guardando letras: ${number(run.done)} de ${number(run.total)}</p><button type="button" class="tc-button" data-keep="stop">Parar</button>`; return; }
    const all = this.songs(); const left = lyricsKeeper.missing(all).length; if (!all.length) { this.host.innerHTML = ''; return; }
    if (!left) { this.host.innerHTML = `<p role="status">${glyph('check', 18)}Completas sin conexión</p>`; return; }
    this.host.innerHTML = `<p role="status">${this.problem || `${left === 1 ? 'Falta 1 letra' : `Faltan ${number(left)} letras`} por guardar. Los acordes ya están.`}</p><button type="button" class="tc-button" data-keep="save">${left > AT_ONCE ? `Guardar ${AT_ONCE}` : 'Guardar sin conexión'}</button>`;
  }

  async act(what) {
    if (what === 'stop') { lyricsKeeper.cancel(this.id); return; }
    this.problem = ''; const { stopped } = await lyricsKeeper.save(this.songs(), this.id); this.problem = STOPPED[stopped] || ''; if (!this.isGone) this.show();
  }

  destroy() { this.isGone = true; this.unsubs.forEach(unsub => unsub()); this.host.removeEventListener('click', this.click); }
}
