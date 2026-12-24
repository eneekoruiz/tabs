/** Para guitarra y ukelele, el sitio del teclado: el acorde de ahora y el que viene, con los dedos puestos. */
import { ChordSvgRenderer } from '../../tools/chord/ChordSvgRenderer.js';
import { escapeHTML } from '../../utils/sanitize.js';

const isLeftHanded = () => { try { return localStorage.getItem('app_lefthanded') === 'true'; } catch { return false; } };

export class ChordBoard {
  /** @param {Element} host @param {{instrument: 'guitar'|'ukulele', onPress: () => void}} options `onPress`, un golpe dado en la pantalla */
  constructor(host, { instrument, onPress }) {
    Object.assign(this, { host, instrument, onPress }); host.classList.add('is-board'); this.whites = [];
    this.press = event => { if (event.type === 'click' && event.detail) return; event.preventDefault(); onPress(); };
    host.addEventListener('pointerdown', this.press); host.addEventListener('click', this.press);
  }

  destroy() { this.host.classList.remove('is-board'); }

  /** Todos los golpes caen por el mismo carril. */
  get places() { return { get: () => ({ left: .08, width: .84 }), [Symbol.iterator]: () => [][Symbol.iterator]() }; }

  show() { this.shown = ''; this.point([]); }

  /** @param {object[]} notes el golpe que toca @param {object|null} [next] el primer acorde distinto que viene */
  point([now] = [], next = null) {
    const key = `${now?.label}>${next?.label}`; if (key === this.shown) return; this.shown = key;
    const card = (note, title) => (note ? `<div><small>${title}</small><strong>${escapeHTML(note.label)}</strong>${ChordSvgRenderer.renderStrings(note.label, { instrument: this.instrument, isLeftHanded: isLeftHanded(), bare: true })}</div>` : '<div></div>');
    this.host.innerHTML = `<button type="button" class="chord-now" aria-label="Rasguear${now ? ` ${escapeHTML(now.label)}` : ''}">${card(now, 'Ahora')}</button><div class="chord-next">${card(next, 'Después')}</div>`;
  }

  flash(_, kind) { this.host.dataset.flash = kind; clearTimeout(this.timer); this.timer = setTimeout(() => { delete this.host.dataset.flash; }, 260); }
  letter() { return false; }
}
