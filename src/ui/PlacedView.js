/**
 * @file PlacedView.js
 * @description Una pestaña que tiene pantallas dentro (una lista, un artista, un repertorio…). La principal
 * y la que se abre encima son elementos distintos: al volver, la principal sigue igual, en el mismo sitio y
 * con el foco donde estaba.
 */
import { Component } from './Component.js';
import { events } from '../core/EventBus.js';
import { appHistory } from './AppHistory.js';
import { glyph } from './Glyphs.js';
import { escapeHTML } from '../utils/sanitize.js';

export class PlacedView extends Component {
  /** @param {string} tab la pestaña de `AppHistory` a la que pertenece */
  constructor(container, tab) {
    super(container);
    this.tab = tab;
    /** Por dónde iba cada pantalla y qué se tocó para salir de ella. */
    this.left = new Map();
    this.key = 'null';
    this.container.innerHTML = '<div class="screen" data-screen="home"></div><div class="screen" data-screen="page" hidden></div>';
    [this.home, this.page] = this.container.children;
    const remember = change => this.left.set(this.key, { ...this.left.get(this.key), ...change });
    this.container.addEventListener('scroll', () => { if (this.container.clientHeight) remember({ top: this.container.scrollTop }); }, { passive: true });
    this.container.addEventListener('click', event => {
      if (event.target.closest('[data-back]')) { appHistory.back(); return; }
      const button = event.target.closest('button'); if (button) remember({ focus: button });
    }, true);
    this.registerUnsub(events.on('app:place', event => { if (event.tab === this.tab) this.arrive(event); else this.leave(); }));
  }

  go(place) { appHistory.go(this.tab, place); }

  /** Lo que se ve dentro de la pestaña: null es la pantalla principal. */
  get place() { return appHistory.here.tab === this.tab ? appHistory.here.place : null; }

  arrive({ place, again, returned }) {
    if (again) { this.container.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return; }
    const key = JSON.stringify(place); const isNew = key !== this.key;
    this.key = key;
    this.home.hidden = Boolean(place); this.page.hidden = !place;
    if (isNew) { this.page.onclick = null; this.page.oninput = null; if (place) this.openPage(place); else this.closePage(); }
    const before = this.left.get(key);
    this.container.scrollTop = returned || !place ? before?.top || 0 : 0;
    if (!isNew) return;
    const screen = place ? this.page : this.home;
    const target = (returned || !place) && before?.focus ? this.sameButton(before.focus, screen) : null;
    (target || screen.querySelector('h1'))?.focus({ preventScroll: true });
  }

  /** El botón que se tocó; si la pantalla se ha vuelto a pintar, el que ocupa ahora su sitio. */
  sameButton(button, screen) {
    return button.isConnected ? button : [...screen.querySelectorAll('button')].find(other => other.outerHTML === button.outerHTML);
  }

  /** La cabecera de una pantalla abierta encima: volver, su nombre y, si hace falta, un botón. */
  head(title, about = '', action = '') {
    return `
      <header class="page-head">
        <button type="button" class="icon-button" data-back aria-label="Volver">${glyph('back', 24)}</button>
        <div><h1 tabindex="-1">${escapeHTML(title)}</h1>${about ? `<p>${about}</p>` : ''}</div>
        ${action}
      </header>`;
  }

  /** A sobrescribir: pinta en `this.page` la pantalla de `place`. */
  openPage() {}

  /** A sobrescribir: se ha ido a otra pestaña. */
  leave() {}

  /** A sobrescribir: lo que haya que parar al volver a la principal. */
  closePage() { this.page.innerHTML = ''; }
}
