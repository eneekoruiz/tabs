/**
 * @file LyricMarker.js
 * @description Poner la letra a tiempo a mano: suena la grabación y se toca cuando empieza cada
 * línea. Para las canciones cuyos tiempos no están en internet. Con el original separado, los toques
 * se arriman luego a la voz (`snapLines`), así que no hace falta afinar.
 */
import { vocalCoachEngine } from '../../audio/VocalCoachEngine.js';
import { trapModalFocus } from '../ModalFocus.js';
import { glyph } from '../Glyphs.js';
import { toast } from '../Toast.js';
import { escapeHTML } from '../../utils/sanitize.js';

/** Dos toques más juntos que esto son un rebote del dedo. */
const BOUNCE_MS = 200;
/** Quien toca va algo por detrás de lo que oye, y una letra adelantada se canta mejor que una retrasada. */
const EARLY_MS = 120;
/** Al deshacer, la música vuelve un poco antes de la línea, para tocarla otra vez. */
const RUN_UP_MS = 3000;
const SLOW = .75;
const READ_AT = .34;
const size = text => text.split(/\s+/).length;

export class LyricMarker {
  /** @param {import('./SingStage.js').SingStage} stage pone la música y el reloj */
  constructor(stage) { this.stage = stage; this.root = null; }

  get engine() { return this.stage.engine; }
  get isOpen() { return Boolean(this.root); }
  /** No queda nada que marcar: se han acabado las líneas o la canción. */
  get done() { return this.ended || this.next >= this.words.length; }
  get armed() { return this.engine.playing && !this.done; }

  async open() {
    const { engine } = this;
    if (this.isOpen || engine.usesBand || !engine.ready || !engine.words.length) return;
    this.stage.pause();
    // Solo hay que escuchar: con el micrófono abierto, el iPhone baja la música.
    vocalCoachEngine.stop(); vocalCoachEngine.resetSessionStats();
    Object.assign(this, { words: engine.words, marks: [], next: 0, rate: engine.playbackRate, guide: engine.guide, ended: false });
    this.build();
    // Sin oír la voz no se sabe cuándo entra.
    if (engine.base === 'voiceless') await engine.setGuide(true);
    if (this.isOpen) { engine.seek(0); this.sync(); }
  }

  build() {
    const root = document.createElement('div');
    root.className = 'lyric-marker';
    root.id = 'lyricMarker';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'markerTitle');
    root.innerHTML = `
      <header class="marker-head">
        <div><h2 id="markerTitle">Pon la letra a tiempo</h2><p id="markerCount" role="status"></p></div>
        <button type="button" class="sing-link" id="btnMarkerClose">Salir</button>
        <button type="button" class="tc-button is-primary" id="btnMarkerSave" disabled>Guardar</button>
      </header>
      <ol class="marker-lines" id="markerLines" aria-label="Letra">${this.words.map((text, i) => `<li><button type="button" class="sing-line" data-line="${i}"><span>${escapeHTML(text)}</span><time></time></button></li>`).join('')}</ol>
      <div class="marker-foot">
        <p class="sing-hint" id="markerHint"></p>
        <div class="marker-bar" aria-hidden="true"><i></i></div>
        <div class="marker-side">
          <button type="button" class="sing-button" id="btnMarkerUndo" disabled>${glyph('undo', 24)}<span>Deshacer</span></button>
          <button type="button" class="sing-button" id="btnMarkerPause" disabled><i></i><span></span></button>
          <button type="button" class="sing-button" id="btnMarkerSlow" aria-pressed="false"><b>¾</b><span>Más lento</span></button>
        </div>
        <button type="button" class="marker-tap" id="btnMark"><strong></strong><span></span></button>
      </div>`;
    document.body.append(root);
    this.root = root;
    this.lines = [...root.querySelectorAll('.sing-line')];
    this.pad = this.$('#btnMark');
    this.release = trapModalFocus(root, { onClose: () => this.close(), initialFocus: this.pad, returnFocus: () => this.stage.$('#btnSingPlayPause') });

    const on = (selector, action) => this.$(selector).addEventListener('click', () => { action(); if (this.isOpen) this.pad.focus({ preventScroll: true }); });
    on('#btnMarkerClose', () => this.close());
    on('#btnMarkerSave', () => void this.save());
    on('#btnMarkerUndo', () => this.undo());
    on('#btnMarkerPause', () => (this.stage.playing ? this.stage.pause() : void this.stage.play()));
    on('#btnMarkerSlow', () => { this.slow = !this.slow; this.setRate(this.slow ? SLOW : 1); this.sync(); });
    this.$('#markerLines').addEventListener('click', event => {
      const line = event.target.closest('[data-line]');
      if (line) { this.next = Number(line.dataset.line); this.paint(); this.pad.focus({ preventScroll: true }); }
    });
    // Se marca al apoyar el dedo: el «click» llega al levantarlo, una décima más tarde. Lo demás espera a
    // ese «click», que es cuando Safari deja que empiece a sonar.
    this.pad.addEventListener('pointerdown', event => { this.pressed = !event.button && this.armed; if (this.pressed) this.mark(); });
    this.pad.addEventListener('click', () => { if (this.pressed) this.pressed = false; else this.tap(); });
    root.addEventListener('keydown', event => {
      if (event.key === 'Backspace') { event.preventDefault(); this.undo(); }
      if ((event.key === ' ' || event.key === 'Enter') && document.activeElement === this.pad) { event.preventDefault(); if (!event.repeat) this.tap(); }
    });
    this.slow = false;
    this.paint(false);
  }

  $(selector) { return this.root.querySelector(selector); }

  setRate(rate) { this.engine.setTempoBpm(this.engine.baseTempoBpm * rate); }

  /** El botón grande: arranca, marca o guarda, según por dónde se vaya. */
  tap() {
    if (this.pad.disabled) return;
    if (this.armed) this.mark();
    else if (!this.done) void this.stage.play();
    // Un toque de más tras la última línea no guarda todavía.
    else if (performance.now() - this.markedAt > 900) void this.save();
  }

  mark() {
    const at = this.engine.lyricTimeMs, last = this.marks.at(-1);
    if (last && at - last.at < BOUNCE_MS) return;
    this.marks.push({ line: this.next, at });
    this.next += 1;
    this.markedAt = performance.now();
    navigator.vibrate?.(8);
    this.pad.classList.remove('is-hit'); void this.pad.offsetWidth; this.pad.classList.add('is-hit');
    this.paint();
  }

  undo() {
    const last = this.marks.pop();
    if (!last) return;
    this.next = last.line;
    this.ended = false;
    this.stage.seek(Math.max(0, last.at - RUN_UP_MS) + this.engine.offsetMs);
    this.paint();
  }

  /** La canción ha llegado al final. */
  finished() { this.ended = this.marks.length > 1; if (!this.ended) this.engine.seek(0); this.sync(); }

  /** Líneas marcadas, y dónde va cada una. */
  paint(smooth = true) {
    const times = new Map(this.marks.map(({ line, at }) => [line, at]));
    this.lines.forEach((node, i) => {
      const at = times.get(i), now = i === this.next;
      node.classList.toggle('is-now', now);
      node.classList.toggle('is-marked', at !== undefined && !now);
      if (now) node.setAttribute('aria-current', 'true'); else node.removeAttribute('aria-current');
      node.lastElementChild.textContent = at === undefined || now ? '' : `${Math.floor(at / 60000)}:${String(Math.floor(at / 1000) % 60).padStart(2, '0')}`;
    });
    const host = this.$('#markerLines'), node = this.lines[Math.min(this.next, this.lines.length - 1)];
    const calm = !smooth || matchMedia('(prefers-reduced-motion: reduce)').matches;
    host.scrollTo({ top: Math.max(0, node.offsetTop - host.clientHeight * READ_AT), behavior: calm ? 'auto' : 'smooth' });
    this.sync();
  }

  /** Lo que dicen los botones. Lo llama también la pantalla de cantar cuando cambia la música. */
  sync() {
    if (!this.isOpen) return;
    const { engine, marks, words } = this, { playing } = engine;
    const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    const { armed, done } = this;
    put(this.$('#markerCount'), `${new Set(marks.map(mark => mark.line)).size} de ${words.length} líneas`);
    put(this.$('#markerHint'), engine.error || (marks.length < 2 ? 'Suena la canción y tocas el botón justo cuando se empiece a cantar cada línea.' : '¿Se repite una línea o se salta alguna? Tócala arriba y será la siguiente.'));
    this.$('#btnMarkerSave').disabled = marks.length < 2;
    this.$('#btnMarkerUndo').disabled = !marks.length;
    this.$('#btnMarkerSlow').setAttribute('aria-pressed', String(this.slow));
    const pause = this.$('#btnMarkerPause'), icon = playing ? 'pause' : 'play';
    pause.disabled = !engine.ready || (!playing && !marks.length);
    if (pause.dataset.icon !== icon) { pause.dataset.icon = icon; pause.innerHTML = `${glyph(icon, 24)}<span>${playing ? 'Pausa' : 'Seguir'}</span>`; }
    this.pad.disabled = !engine.ready || engine.starting;
    put(this.pad.firstElementChild, engine.loading ? 'Abriendo la canción…' : done ? 'Guardar' : armed ? 'Ahora' : marks.length ? 'Seguir' : 'Empezar');
    put(this.pad.lastElementChild, done ? 'ya está: a cantarla' : armed ? 'cuando empiece la línea señalada' : 'suena la música y vas tocando');
    this.pad.classList.toggle('is-armed', armed);
  }

  /** En cada fotograma: por dónde va la canción. */
  tick(ms) { if (this.isOpen) this.$('.marker-bar i').style.transform = `scaleX(${Math.min(1, ms / Math.max(1, this.engine.durationMs)).toFixed(4)})`; }

  /** Las líneas con su momento. Si se ha dejado a medias, las que faltan siguen al paso que se llevaba. */
  timed() {
    const { marks, words } = this, end = this.engine.durationMs, last = marks.at(-1);
    const lines = marks.map(({ line, at }) => ({ startTime: Math.max(0, Math.round(at - EARLY_MS)), text: words[line] }));
    const paces = marks.slice(1).map((mark, i) => (mark.at - marks[i].at) / size(words[marks[i].line])).sort((a, b) => a - b);
    if (!this.ended && last.line === Math.max(...marks.map(mark => mark.line))) {
      for (let line = last.line + 1, { at } = last; line < words.length; line++) {
        at += paces[paces.length >> 1] * size(words[line - 1]);
        if (at > end - 1500) break;
        lines.push({ startTime: Math.round(at), text: words[line] });
      }
    }
    return lines.map((line, i) => ({ ...line, duration: Math.max(50, Math.round((lines[i + 1]?.startTime ?? Math.min(end, line.startTime + 6000)) - line.startTime)) }));
  }

  async save() {
    if (this.marks.length < 2 || this.saving) return;
    const { stage, engine } = this, lines = this.timed();
    this.saving = true;
    stage.pause();
    const ok = await engine.saveMarks(lines);
    this.saving = false;
    if (!ok) { this.sync(); return; }
    this.marks = [];
    await this.close();
    stage.reload();
    stage.seek(0);
    toast.show('Letra a tiempo. Dale al play y pruébala.', 'success');
  }

  async close() {
    if (!this.isOpen) return;
    const { stage, engine, marks, root } = this;
    stage.pause();
    const lines = marks.length > 1 ? this.timed() : null, { song, base } = engine;
    const same = () => engine.song === song && engine.base === base;
    this.root = null;
    this.release();
    root.remove();
    this.setRate(this.rate);
    if (lines) toast.show(`Has salido sin guardar ${marks.length} líneas marcadas`, 'info', { action: { label: 'Guardarlas', onClick: async () => { if (same() && await engine.saveMarks(lines)) { stage.reload(); toast.show('Guardadas', 'success'); } } } });
    if (base === 'voiceless') await engine.setGuide(this.guide);
    if (same() && stage.mounted) stage.seek(0);
  }
}
