/**
 * Scroll automático de la letra. La velocidad 1× es la de la canción: la letra entera pasa
 * en lo que dura la canción, así que la línea que se toca queda siempre a la misma altura.
 *
 * Tocar la pantalla lo para. Arrastrar solo lo recoloca: sigue desde ahí al soltar.
 */
export const SCROLL_RATES = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

const DEFAULT_SECONDS = 210;
const SETTLED_FRAMES = 8;
const TAP_PX = 10;
const TAP_MS = 350;
const WHEEL_MS = 260;

export const formatRate = rate => `${String(rate).replace('.', ',')}×`;

/** La velocidad más parecida de las que hay. */
export const nearestRate = value => SCROLL_RATES.reduce((best, rate) => (Math.abs(rate - value) < Math.abs(best - value) ? rate : best), 1);

export class SongAutoScroller {
  /**
   * @param {{getSongSeconds?: () => number, onStateChange?: Function, onEnd?: Function}} [options]
   */
  constructor({ getSongSeconds = () => 0, onStateChange = () => {}, onEnd = () => {} } = {}) {
    this.getSongSeconds = getSongSeconds;
    this.onStateChange = onStateChange;
    this.onEnd = onEnd;
    this.rate = 1;
    this.isRunning = false;
    this.rafId = null;
    this.lastTime = null;
    // La posición se lleva aquí con decimales: Safari redondea scrollTop y, sumando menos
    // de un píxel por fotograma, a velocidad lenta no se movería nunca.
    this.position = null;
    this.holds = new Set();
    this.touch = null;
    this.onTouchStart = event => this.startTouch(event);
    this.onTouchMove = event => this.moveTouch(event);
    this.onTouchEnd = event => this.endTouch(event);
    this.onWheel = () => {
      this.hold('rueda');
      clearTimeout(this.wheelTimer);
      this.wheelTimer = setTimeout(() => this.settle('rueda'), WHEEL_MS);
    };
    // Al recorrer los controles con el teclado, la página no puede escaparse por debajo.
    this.onFocus = event => {
      const { target } = this.readScrollMetrics();
      if (target.contains?.(event.target) && !event.target.closest('.chord-badge')) this.stop('foco');
    };
  }

  setRate(rate) {
    this.rate = nearestRate(Number(rate) || 1);
    this.emitState('velocidad');
  }

  stepRate(direction) {
    const index = SCROLL_RATES.indexOf(this.rate) + Math.sign(direction);
    this.setRate(SCROLL_RATES[Math.max(0, Math.min(SCROLL_RATES.length - 1, index))]);
  }

  toggle() {
    if (this.isRunning) this.stop();
    else this.start();
  }

  start() {
    if (this.isRunning) return;
    const metrics = this.readScrollMetrics();
    const end = this.endOf(metrics);
    if (end < 1) { this.emitState('cabe'); return; }
    // Al final de la canción, empezar es volver a empezar.
    if (metrics.scrollTop >= end - 1) this.writeScrollTop(metrics, 0);
    this.isRunning = true;
    this.holds.clear();
    this.position = this.lastTime = null;
    this.speed = null;
    const passive = { passive: true };
    document.addEventListener('touchstart', this.onTouchStart, passive);
    document.addEventListener('touchmove', this.onTouchMove, passive);
    document.addEventListener('touchend', this.onTouchEnd, passive);
    document.addEventListener('touchcancel', this.onTouchEnd, passive);
    document.addEventListener('wheel', this.onWheel, passive);
    document.addEventListener('focusin', this.onFocus);
    this.rafId = requestAnimationFrame(time => this.step(time));
    this.emitState('inicio');
  }

  stop(reason = 'pausa') {
    if (!this.isRunning) return;
    this.isRunning = false;
    cancelAnimationFrame(this.rafId);
    clearTimeout(this.wheelTimer);
    this.rafId = this.touch = this.settling = null;
    ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel', 'focusin'].forEach((type, i) => {
      document.removeEventListener(type, [this.onTouchStart, this.onTouchMove, this.onTouchEnd, this.onTouchEnd, this.onWheel, this.onFocus][i]);
    });
    this.nudge(0);
    this.emitState(reason);
  }

  /** Espera sin apagarse: mientras se arrastra, se mira un acorde o se abre una hoja. */
  hold(reason) { this.holds.add(reason); }

  release(reason) {
    if (!this.holds.delete(reason)) return;
    this.position = this.lastTime = null;
  }

  /** Suelta cuando la página deja de moverse por su cuenta (la inercia de iOS). */
  settle(reason) { this.settling = { reason, top: null, frames: 0 }; }

  startTouch(event) {
    if (event.touches.length > 1) { this.touch = null; return; }
    const { clientX, clientY } = event.touches[0];
    this.touch = { x: clientX, y: clientY, time: performance.now(), moved: false };
    this.settling = null;
    this.hold('dedo');
  }

  moveTouch(event) {
    if (!this.touch) return;
    const { clientX, clientY } = event.touches[0];
    if (Math.hypot(clientX - this.touch.x, clientY - this.touch.y) > TAP_PX) this.touch.moved = true;
  }

  endTouch(event) {
    if (event.touches.length) return;
    const { touch } = this;
    this.touch = null;
    const isTap = touch && !touch.moved && performance.now() - touch.time < TAP_MS;
    // Un toque en la letra para; en un botón, un acorde o la barra hace lo suyo y sigue.
    if (isTap && !event.target.closest?.('button, a, input, label, summary, [role="dialog"], [role="toolbar"]')) { this.stop('toque'); return; }
    this.settle('dedo');
  }

  step(time) {
    if (!this.isRunning) return;
    this.rafId = requestAnimationFrame(next => this.step(next));
    const metrics = this.readScrollMetrics();
    if (this.settling) {
      const { settling } = this;
      settling.frames = settling.top === metrics.scrollTop ? settling.frames + 1 : 0;
      settling.top = metrics.scrollTop;
      if (settling.frames >= SETTLED_FRAMES) { this.settling = null; this.release(settling.reason); }
    }
    if (this.holds.size) { this.nudge(0); this.lastTime = null; return; }

    // Si algo la ha movido (un pedal, "volver al principio"), se sigue desde donde esté.
    if (this.position === null || Math.abs(this.position - metrics.scrollTop) > 2) { this.position = metrics.scrollTop; this.speed = null; }
    this.speed ??= this.naturalSpeed(metrics);
    const elapsed = this.lastTime === null ? 0 : Math.max(0, Math.min(64, time - this.lastTime));
    this.lastTime = time;

    const end = this.endOf(metrics);
    this.position = Math.min(end, this.position + (this.speed * this.rate * elapsed) / 1000);
    const whole = Math.floor(this.position);
    if (whole !== Math.round(metrics.scrollTop)) this.writeScrollTop(metrics, whole);
    this.nudge(this.position - whole);
    if (this.position >= end - 0.5) this.finishAtEnd();
  }

  /** Lo que falta para el píxel siguiente, en píxeles físicos: el texto avanza sin saltos y sin verse borroso. */
  nudge(fraction) {
    const body = document.getElementById('lyricsBodyContent');
    const ratio = window.devicePixelRatio || 1;
    const offset = Math.round(fraction * ratio) / ratio;
    if (body) body.style.transform = offset ? `translate3d(0, ${-offset}px, 0)` : '';
  }

  /** Píxeles por segundo a los que la letra dura lo que la canción. */
  naturalSpeed({ target }) {
    const height = document.getElementById('lyricsBodyContent')?.offsetHeight || (target.scrollHeight ?? 0);
    const seconds = Number(this.getSongSeconds()) || DEFAULT_SECONDS;
    return Math.max(3, Math.min(90, height / Math.max(45, Math.min(900, seconds))));
  }

  /** Se acaba con la última línea a media pantalla, no al pasar de largo el pie. */
  endOf({ target, scrollTop, maxScrollTop }) {
    const body = document.getElementById('lyricsBodyContent');
    if (!body || target === window) return maxScrollTop;
    const bottom = body.getBoundingClientRect().bottom - target.getBoundingClientRect().top + scrollTop;
    return Math.max(0, Math.min(maxScrollTop, bottom - target.clientHeight * 0.45));
  }

  finishAtEnd() {
    this.stop('final');
    this.onEnd();
  }

  readScrollMetrics() {
    const target = document.getElementById('score-viewport');
    if (target) return { target, scrollTop: target.scrollTop, maxScrollTop: Math.max(0, target.scrollHeight - target.clientHeight) };
    const root = document.scrollingElement || document.documentElement;
    return { target: window, scrollTop: window.scrollY || root.scrollTop || 0, maxScrollTop: Math.max(0, root.scrollHeight - window.innerHeight) };
  }

  writeScrollTop({ target }, top) {
    if (target === window) window.scrollTo({ top, behavior: 'auto' });
    else target.scrollTop = top;
  }

  /** Pasa una página dejando a la vista las últimas líneas, para no perder el hilo. */
  page(direction) {
    const { target } = this.readScrollMetrics();
    const height = target === window ? innerHeight : target.clientHeight;
    this.position = null;
    target.scrollBy({ top: direction * height * 0.72, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    // Mientras dura el paso de página, el scroll automático no tira del texto.
    if (this.isRunning) { this.hold('página'); this.settle('página'); }
  }

  toStart() {
    const { target } = this.readScrollMetrics();
    this.position = null;
    target.scrollTo({ top: 0, behavior: 'smooth' });
    if (this.isRunning) { this.hold('página'); this.settle('página'); }
  }

  emitState(reason) { this.onStateChange({ isRunning: this.isRunning, rate: this.rate, reason }); }
}

export default SongAutoScroller;
