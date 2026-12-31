/**
 * @file AppHistory.js
 * @description El botón de atrás del teléfono y el gesto de volver desde el borde. Cada pantalla es una
 * entrada del historial del navegador: así «atrás» vuelve a la de antes en vez de salir de la app.
 *
 * Una pantalla es una pestaña (`explore`, `library`, `tools`, `settings` o `player`) y, dentro de ella, un
 * sitio: una lista, un artista, un repertorio, una herramienta. Al cambiar de pantalla se emite `app:place`.
 */
import { events } from '../core/EventBus.js';
import { closeTopModal } from './ModalFocus.js';

const HOME = 'explore';
const KEY = 'tabsAndChords';
const WAIT_MS = 1000;

const same = (a, b) => a.tab === b.tab && JSON.stringify(a.place) === JSON.stringify(b.place);

export class AppHistory {
  constructor() {
    this.browser = null;
    /** Las pantallas por las que se ha pasado; la última es la que se ve. */
    this.stack = [{ tab: HOME, place: null }];
    /** Lo que se cierra con «atrás» antes de cambiar de pantalla: cada una devuelve true si ha cerrado algo. */
    this.guards = new Set([closeTopModal]);
    events.on('ui:switchTab', tab => { if (!this.telling) this.record({ tab, place: null }); });
  }

  get here() { return this.stack.at(-1); }

  /** Dentro de otra página (el portfolio la enseña incrustada) su botón de atrás es de esa página: el camino se lleva aparte. */
  start({ browser = window.self === window.top ? window.history : null, target = window } = {}) {
    this.browser = browser;
    if (!browser) return;
    target.addEventListener('popstate', event => this.arrived(event.state?.[KEY]));
    // Al recargar se empieza por la primera pantalla.
    const before = browser.state?.[KEY]?.length || 1;
    if (before > 1) this.travel(1 - before);
    else browser.replaceState({ [KEY]: this.stack }, '');
  }

  /** Va a una pantalla. */
  go(tab, place = null) {
    this.tell(tab);
    this.record({ tab, place });
  }

  /** Vuelve a la anterior; si no hay, a la primera. */
  back() {
    // Hasta que el navegador responde, otro toque sería otro paso atrás: con varios se saldría de la app.
    if (this.leaving) return;
    if (this.stack.length < 2) this.go(HOME);
    else if (this.browser) { this.leaving = setTimeout(() => { this.leaving = null; }, WAIT_MS); this.browser.back(); }
    else this.arrived(this.stack.slice(0, -1));
  }

  tell(tab) {
    this.telling = true;
    try { events.emit('ui:switchTab', tab); } finally { this.telling = false; }
  }

  /** Apunta la pantalla nueva. Volver a una pestaña ya abierta es desandar; entre pestañas no se acumulan pasos. */
  record(next) {
    const { here } = this;
    if (!same(here, next)) {
      const isTab = !next.place && next.tab !== 'player';
      const visited = isTab ? this.stack.findIndex(screen => same(screen, next)) : -1;
      if (visited >= 0) { const steps = visited + 1 - this.stack.length; this.stack = this.stack.slice(0, visited + 1); this.travel(steps); }
      else {
        const replaces = isTab && !here.place && here.tab !== 'player' && here.tab !== HOME;
        this.stack = [...(replaces ? this.stack.slice(0, -1) : this.stack), next];
        this.write(replaces);
      }
    }
    events.emit('app:place', { ...next, again: same(here, next) });
  }

  write(replaces) {
    if (!this.browser) return;
    // Con un «atrás» propio en camino, lo que se escribiera ahora quedaría en la entrada equivocada.
    if (this.traveling) { this.waiting = () => this.write(replaces); return; }
    this.browser[replaces ? 'replaceState' : 'pushState']({ [KEY]: this.stack }, '');
  }

  travel(steps) {
    if (!this.browser || !steps) return;
    if (this.traveling) { this.waiting = () => this.travel(steps); return; }
    this.traveling = setTimeout(() => this.landed(), WAIT_MS);
    this.browser.go(steps);
  }

  landed() {
    clearTimeout(this.traveling); this.traveling = null;
    const { waiting } = this; this.waiting = null; waiting?.();
  }

  /** El navegador ha cambiado de entrada: por un paso propio o porque la persona ha ido atrás o adelante. */
  arrived(stack) {
    clearTimeout(this.leaving); this.leaving = null;
    if (this.traveling) { this.landed(); return; }
    const next = stack?.length ? stack : [{ tab: HOME, place: null }];
    if (next.length < this.stack.length && [...this.guards].reverse().some(guard => guard())) { this.write(false); return; }
    this.stack = next;
    this.tell(this.here.tab);
    events.emit('app:place', { ...this.here, again: false, returned: true });
  }
}

export const appHistory = new AppHistory();
export default appHistory;
