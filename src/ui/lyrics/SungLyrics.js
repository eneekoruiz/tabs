/**
 * @file SungLyrics.js
 * @description La letra mientras se canta. Se mueve sola y la línea de ahora queda siempre a la
 * misma altura; tocar otra salta a ella. Si se mueve con el dedo, espera a que se suelte y vuelve.
 * Antes de cada entrada tras un trozo instrumental, unos puntos marcan los pulsos que faltan.
 */

// Altura a la que se lee: un poco por encima del centro, con más por venir que ya cantado.
const READ_AT = .3;
const HANDS_OFF_MS = 3000;
// Un hueco más corto es una respiración, no un trozo instrumental.
const GAP_MS = 3000;
const NOTE_CLASS = { now: 'is-now', 'now-hit': 'is-now is-hit', hit: 'is-hit', miss: 'is-miss', sung: 'is-sung' };

/**
 * Hasta cuándo se canta una línea. Un archivo de tiempos solo dice cuándo empieza cada una: si la
 * siguiente tarda mucho más de lo que se tarda en cantar esta, en medio hay música.
 */
export function sungUntil(line, next) {
  const end = line.startTime + line.duration;
  const words = line.text.split(/\s+/).length;
  const needs = Math.max(4000, words * 900);
  return next && line.duration - needs > 5000 ? line.startTime + needs : end;
}

export class SungLyrics {
  /**
   * @param {HTMLElement} host lista con desplazamiento propio
   * @param {{onJump?: (line: object, index: number) => void}} hooks
   */
  constructor(host, { onJump = () => {} } = {}) {
    this.host = host;
    this.items = [];
    this.focus = -1;
    this.singing = false;
    this.handsAt = -Infinity;
    this.abort = new AbortController();
    const { signal } = this.abort;
    const hands = () => { this.handsAt = performance.now(); this.away = true; };
    for (const type of ['wheel', 'touchmove']) host.addEventListener(type, hands, { passive: true, signal });
    host.addEventListener('keydown', event => { if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End)$/.test(event.key)) hands(); }, { signal });
    host.addEventListener('click', event => {
      const index = Number(event.target.closest('.sing-line')?.dataset.line ?? -1);
      const item = this.items[index];
      if (!item) return;
      this.away = false;
      onJump(item.line, index);
    }, { signal });
    // Se mide el hueco y no la lista: su relleno sale de esta medida, y midiéndose a sí misma no encogía.
    const room = host.parentElement;
    this.observer = new ResizeObserver(() => { host.style.setProperty('--sing-height', `${room.clientHeight}px`); this.follow(false); });
    this.observer.observe(room);
  }

  /**
   * @param {{lyricLines:Array, beatMs?:number, beatsPerBar?:number}} timeline
   * @param {{notes?:Array, noteState?:Function, beatMs?:number, empty?:string, still?:boolean}} options
   *   `notes`: sílabas con su nota; `still`: solo para leerla, sin música que la mueva
   */
  show(timeline, { notes = [], noteState = () => '', beatMs = 600, empty = '', still = false } = {}) {
    const lines = (timeline?.lyricLines || []).filter(line => String(line.text || '').trim());
    this.beatMs = timeline?.beatMs || beatMs;
    this.noteState = noteState;
    this.still = still;
    const perBar = timeline?.beatsPerBar || 4;
    // Con dos pulsos por compás se cuentan dos compases: con uno no da tiempo.
    this.count = perBar < 3 ? perBar * 2 : perBar;
    let before = 0;
    this.items = lines.map((line, index) => {
      const end = sungUntil(line, lines[index + 1]);
      const item = { line, start: line.startTime, end, gap: line.startTime - before >= GAP_MS, notes: notes.filter(n => n.startTime >= line.startTime - 40 && n.startTime < line.startTime + line.duration) };
      before = end;
      return item;
    });
    this.host.replaceChildren(...this.items.map((item, index) => this.draw(item, index)));
    if (!this.items.length && empty) { const p = document.createElement('p'); p.className = 'sing-lyrics-empty'; p.textContent = empty; this.host.append(p); }
    this.focus = -1; this.away = false; this.lit = 0;
    this.host.scrollTop = 0;
  }

  draw(item, index) {
    const node = document.createElement(this.still ? 'p' : 'button');
    if (!this.still) { node.type = 'button'; node.dataset.line = index; }
    node.className = 'sing-line';
    if (item.gap && !this.still) {
      const dots = document.createElement('span');
      dots.className = 'sing-dots';
      dots.setAttribute('aria-hidden', 'true');
      dots.append(...Array.from({ length: this.count }, () => document.createElement('i')));
      node.append(dots);
      item.dots = [...dots.children];
    }
    item.text = document.createElement('span');
    item.text.className = 'sing-words';
    item.text.textContent = item.line.text;
    node.append(item.text);
    item.node = node;
    return node;
  }

  /** Línea que toca en un momento: la que se está cantando o, en un trozo instrumental, la que viene. */
  at(ms) {
    const { items } = this;
    let low = 0; let high = items.length;
    while (low < high) { const mid = (low + high) >> 1; if (items[mid].start <= ms + 1) low = mid + 1; else high = mid; }
    const index = low - 1;
    if (index < 0) return { index: 0, singing: false };
    const singing = ms < items[index].end;
    return singing || index === items.length - 1 ? { index, singing } : { index: index + 1, singing: false };
  }

  /** Cuánto falta para volver a cantar (0 si ya toca) y la línea que viene. */
  wait(ms) {
    if (!this.items.length || this.still) return { ms: 0, line: null };
    const { index, singing } = this.at(ms);
    const item = this.items[index];
    return singing || item.start <= ms ? { ms: 0, line: null } : { ms: item.start - ms, line: item.line };
  }

  /** Se llama en cada fotograma. */
  update(ms, { playing = false } = {}) {
    if (!this.items.length || this.still) return;
    const { index, singing } = this.at(ms);
    if (index !== this.focus || singing !== this.singing) this.mark(index, singing);
    const item = this.items[index];
    if (item.dots) this.countIn(item, singing ? -1 : (item.start - ms) / this.beatMs);
    if (item.notes.length) this.colour(item);
    // La última sílaba de una línea termina a veces cuando ya ha empezado la siguiente.
    const before = this.items[index - 1];
    if (before?.syllables && !before.settled) { this.colour(before); before.settled = ms > before.line.startTime + before.line.duration + 1000; }
    if (this.away && playing && performance.now() - this.handsAt > HANDS_OFF_MS) { this.away = false; this.follow(); }
  }

  mark(index, singing) {
    const moved = index !== this.focus;
    const jumped = Math.abs(index - this.focus) > 1;
    this.focus = index; this.singing = singing;
    this.items.forEach(({ node }, i) => {
      node.classList.toggle('is-done', i < index);
      node.classList.toggle('is-now', i === index && singing);
      node.classList.toggle('is-next', i === index && !singing);
      if (i === index && singing) node.setAttribute('aria-current', 'true'); else node.removeAttribute('aria-current');
    });
    if (moved && !this.away) this.follow(!jumped);
  }

  /** Un punto más encendido en cada pulso, y el último da la entrada. */
  countIn(item, beatsLeft) {
    const { count } = this;
    const lit = beatsLeft < 0 || beatsLeft > count ? 0 : Math.min(count, Math.floor(count - beatsLeft + .02) + 1);
    if (lit === item.lit) return;
    item.lit = lit;
    item.dots.forEach((dot, i) => dot.classList.toggle('is-lit', i < lit));
  }

  /** Con melodía de referencia, cada sílaba enseña cómo ha salido. */
  colour(item) {
    if (!item.syllables) {
      item.syllables = item.notes.map(note => { const el = document.createElement('span'); el.className = 'tc-syl'; el.textContent = note.text; return { note, el, state: '' }; });
      item.text.replaceChildren(...item.syllables.map(s => s.el));
    }
    for (const syllable of item.syllables) {
      const state = this.noteState(syllable.note);
      if (state === syllable.state) continue;
      syllable.state = state;
      syllable.el.className = `tc-syl ${NOTE_CLASS[state] || ''}`.trim();
    }
  }

  /** Al saltar, lo que se va a cantar otra vez vuelve a estar en blanco. */
  jumped(ms) {
    this.away = false;
    for (const item of this.items) {
      if (item.syllables && item.end > ms) { item.text.textContent = item.line.text; item.syllables = null; item.settled = false; }
      if (item.dots) this.countIn(item, -1);
    }
    this.focus = -1;
    this.update(ms);
  }

  follow(smooth = true) {
    const node = this.items[this.focus]?.node;
    if (!node || !this.host.clientHeight) return;
    const top = node.offsetTop - this.host.clientHeight * READ_AT;
    const calm = !smooth || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.host.scrollTo({ top: Math.max(0, top), behavior: calm ? 'auto' : 'smooth' });
  }

  destroy() { this.abort.abort(); this.observer.disconnect(); this.items = []; }
}
