/** Las notas que caen hacia el teclado: cada una, encima de su tecla y tan larga como dura. */
import { isBlack, noteName } from '../../learn/Piece.js';

const AHEAD = 3.4;

export class PianoRoll {
  /** @param {HTMLCanvasElement} canvas @param {{names?: string}} [options] */
  constructor(canvas, { names = 'latin' } = {}) { this.canvas = canvas; this.names = names; this.ink = canvas.getContext('2d'); this.watch = new ResizeObserver(() => this.measure()); this.watch.observe(canvas); this.measure(); }
  destroy() { this.watch.disconnect(); }

  measure() {
    const { clientWidth: width, clientHeight: height } = this.canvas; const dense = Math.min(3, devicePixelRatio || 1);
    this.width = width; this.height = height; this.canvas.width = Math.round(width * dense); this.canvas.height = Math.round(height * dense); this.ink.setTransform(dense, 0, 0, dense, 0, 0);
    const style = getComputedStyle(this.canvas); const color = name => style.getPropertyValue(name).trim();
    this.colors = { R: color('--piano-right'), L: color('--piano-left'), hit: color('--piano-hit'), miss: color('--piano-miss'), line: color('--tc-line'), strong: color('--tc-line-strong'), ghost: color('--piano-ghost'), text: color('--piano-on'), muted: color('--tc-ink-3') };
    this.font = style.fontFamily; if (this.last) this.draw(this.last);
  }

  /**
   * @param {{at: number, speed: number, notes: object[], mine: Set<object>, marks: Map<number, string>, bars: number[], places: Map<number, {left, width}>}} view
   *   `mine`, las que toca la persona; `marks`, cómo ha salido cada una: 'hit' o 'miss'; `fingers`, el dedo de cada una; `voice`, lo que se canta
   */
  draw(view) {
    this.last = view; const { ink, width, height, colors } = this; if (!width || !height) return;
    const { at, notes, mine, marks, bars, places } = view; const scale = height / (AHEAD * Math.max(.6, view.speed)); const y = time => height - (time - at) * scale;
    ink.clearRect(0, 0, width, height);
    ink.lineWidth = 1; ink.strokeStyle = colors.line; ink.beginPath();
    for (const [midi, { left }] of places) if (!isBlack(midi) && (midi % 12 === 0 || midi % 12 === 5)) { ink.moveTo(Math.round(left * width) + .5, 0); ink.lineTo(Math.round(left * width) + .5, height); }
    ink.stroke(); ink.strokeStyle = colors.strong; ink.beginPath();
    for (const bar of bars) { const top = Math.round(y(bar)) + .5; if (top > 0 && top < height) { ink.moveTo(0, top); ink.lineTo(width, top); } }
    ink.stroke();
    ink.textAlign = 'center'; ink.textBaseline = 'alphabetic';
    for (const isDark of [false, true]) for (const note of notes) {
      if (isBlack(note.midi) !== isDark) continue;
      const place = places.get(note.midi); if (!place) continue;
      const bottom = y(note.at); const tall = Math.max(9, note.length * scale - 3); if (bottom < -4 || bottom - tall > height + 4) continue;
      const left = place.left * width + 1.5; const wide = Math.max(4, place.width * width - 3); const mark = marks.get(note.id); const isMine = mine.has(note);
      ink.globalAlpha = mark === 'miss' ? .45 : 1; ink.fillStyle = !isMine ? colors.ghost : mark === 'hit' ? colors.hit : mark === 'miss' ? colors.miss : colors[note.hand];
      const round = Math.min(5, wide / 2, tall / 2);
      ink.beginPath(); ink.moveTo(left + round, bottom); ink.arcTo(left, bottom, left, bottom - tall, round); ink.arcTo(left, bottom - tall, left + wide, bottom - tall, round); ink.arcTo(left + wide, bottom - tall, left + wide, bottom, round); ink.arcTo(left + wide, bottom, left, bottom, round); ink.closePath(); ink.fill();
      if (isMine && tall > 15 && wide > 15) {
        const text = note.label ? `${note.stroke === 'U' ? '↑' : '↓'} ${note.label}` : noteName(note.midi, this.names); const finger = view.fingers?.get(note.id); const size = Math.min(13, note.label ? 15 : wide / (text.length > 2 ? 2 : 1.4));
        ink.font = `600 ${size}px ${this.font}`; ink.fillStyle = colors.text; ink.fillText(text, left + wide / 2, bottom - 5);
        if (finger && tall > 32) { ink.globalAlpha *= .8; ink.fillText(finger, left + wide / 2, bottom - 5 - size * 1.25); }
      }
      ink.globalAlpha = 1;
    }
    if (view.voice !== undefined && view.voice !== null) {
      // Lo que se está cantando, encima de la tecla a la que suena.
      const low = places.get(Math.floor(view.voice)); const high = places.get(Math.ceil(view.voice)); if (!low || !high) return;
      const middle = ({ left, width: wide }) => (left + wide / 2) * width; const part = view.voice - Math.floor(view.voice);
      ink.beginPath(); ink.arc(middle(low) * (1 - part) + middle(high) * part, height - 12, 8, 0, Math.PI * 2); ink.fillStyle = view.isInTune ? colors.hit : colors.L; ink.fill();
    }
  }
}
