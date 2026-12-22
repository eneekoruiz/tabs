/**
 * Pellizcar para cambiar el tamaño de la letra. No es el zoom del navegador: la letra se
 * recoloca y cada acorde sigue encima de su sílaba.
 */
const MIN = 80; const MAX = 180;

export class PinchZoom {
  /** @param {HTMLElement} host elemento que recibe los toques (sobrevive a los repintados) */
  constructor(host, { read, write, commit, scroller }) {
    this.host = host;
    this.read = read; this.write = write; this.commit = commit; this.scroller = scroller;
    this.start = null;
    this.frame = 0;
    this.onStart = event => this.begin(event);
    this.onMove = event => this.move(event);
    this.onEnd = event => { if (this.start && event.touches.length < 2) this.finish(); };
    // Safari además lanza sus propios gestos: si no se frenan, amplía toda la página.
    this.onGesture = event => { if (this.inside(event.target)) event.preventDefault(); };
    host.addEventListener('touchstart', this.onStart, { passive: true });
    host.addEventListener('touchmove', this.onMove, { passive: false });
    host.addEventListener('touchend', this.onEnd);
    host.addEventListener('touchcancel', this.onEnd);
    host.addEventListener('gesturestart', this.onGesture);
  }

  inside(target) { return Boolean(target?.closest?.('#lyricsBodyContent')); }

  static distance([a, b]) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }

  begin(event) {
    if (event.touches.length !== 2 || !this.inside(event.target)) return;
    const y = (event.touches[0].clientY + event.touches[1].clientY) / 2;
    const line = document.elementFromPoint((event.touches[0].clientX + event.touches[1].clientX) / 2, y)?.closest('.lyrics-line');
    this.start = { distance: Math.max(1, PinchZoom.distance(event.touches)), size: this.read(), line, top: line?.getBoundingClientRect().top ?? 0, value: this.read() };
  }

  move(event) {
    if (!this.start || event.touches.length !== 2) return;
    event.preventDefault();
    const ratio = PinchZoom.distance(event.touches) / this.start.distance;
    this.start.value = Math.round(Math.max(MIN, Math.min(MAX, this.start.size * ratio)));
    if (!this.frame) this.frame = requestAnimationFrame(() => this.paint());
  }

  paint() {
    this.frame = 0;
    if (!this.start) return;
    this.write(this.start.value);
    // El verso que está entre los dedos no se mueve de su sitio.
    const { line, top } = this.start;
    if (line?.isConnected) this.scroller().scrollTop += line.getBoundingClientRect().top - top;
  }

  finish() {
    cancelAnimationFrame(this.frame); this.frame = 0;
    const { value } = this.start;
    this.write(value);
    this.start = null;
    this.commit(value);
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.host.removeEventListener('touchstart', this.onStart);
    this.host.removeEventListener('touchmove', this.onMove);
    this.host.removeEventListener('touchend', this.onEnd);
    this.host.removeEventListener('touchcancel', this.onEnd);
    this.host.removeEventListener('gesturestart', this.onGesture);
  }
}

export default PinchZoom;
