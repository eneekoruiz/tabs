/** El teclado de la pantalla: solo el trozo que hace falta, con todo el ancho. Se toca con varios dedos a la vez. */
import { isBlack, noteName } from '../../learn/Piece.js';

const LETTERS = 'awsedftgyhujkolpñ';

export class PianoKeys {
  /** @param {Element} host @param {{onPress: (midi: number) => void, onRelease?: (midi: number) => void, names?: string}} options */
  constructor(host, { onPress, onRelease = () => {}, names = 'latin' }) {
    Object.assign(this, { host, onPress, onRelease, names }); this.fingers = new Map(); this.held = new Map();
    host.addEventListener('pointerdown', event => { const key = event.target.closest('[data-midi]'); if (!key) return; event.preventDefault(); this.press(Number(key.dataset.midi), event.pointerId); });
    const up = event => { const midi = this.fingers.get(event.pointerId); if (midi === undefined) return; this.fingers.delete(event.pointerId); this.release(midi); };
    this.up = up; for (const kind of ['pointerup', 'pointercancel']) addEventListener(kind, up);
    // Con un lector de pantalla o con Intro no hay dedo: se toca y se suelta.
    host.addEventListener('click', event => { const key = event.target.closest('[data-midi]'); if (!key || event.detail) return; const midi = Number(key.dataset.midi); this.press(midi, 'click'); setTimeout(() => this.release(midi), 250); });
    host.addEventListener('contextmenu', event => event.preventDefault());
  }

  destroy() { for (const kind of ['pointerup', 'pointercancel']) removeEventListener(kind, this.up); }

  show({ low, high }) {
    this.low = low; this.high = high; const whites = []; for (let midi = low; midi <= high; midi += 1) if (!isBlack(midi)) whites.push(midi);
    this.whites = whites; this.places = new Map(); const wide = 1 / whites.length;
    whites.forEach((midi, i) => this.places.set(midi, { left: i * wide, width: wide }));
    for (let midi = low; midi <= high; midi += 1) if (isBlack(midi)) this.places.set(midi, { left: (this.places.get(midi - 1)?.left ?? -wide) + wide * .69, width: wide * .62 });
    const key = midi => { const { left, width } = this.places.get(midi); const name = noteName(midi, this.names); return `<button type="button" tabindex="-1" class="pk ${isBlack(midi) ? 'is-black' : 'is-white'}" data-midi="${midi}" style="left:${left * 100}%;width:${width * 100}%" aria-label="${name} ${Math.floor(midi / 12) - 1}">${isBlack(midi) ? '' : `<span aria-hidden="true">${name}</span>`}</button>`; };
    this.host.innerHTML = [...this.places.keys()].sort((a, b) => isBlack(a) - isBlack(b) || a - b).map(key).join('');
    this.host.classList.toggle('is-tight', whites.length > 16); this.held.clear();
  }

  key(midi) { return this.host.querySelector(`[data-midi="${midi}"]`); }
  press(midi, finger) { this.fingers.set(finger, midi); this.key(midi)?.classList.add('is-down'); this.onPress(midi); }
  release(midi) { this.key(midi)?.classList.remove('is-down'); this.onRelease(midi); }

  /** Con el teclado del ordenador: la fila del centro son las blancas y la de arriba, las negras. */
  letter(event, isDown, near) {
    const step = LETTERS.indexOf(event.key.toLowerCase()); if (step < 0 || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (isDown) {
      if (event.repeat || this.held.has(step)) return true;
      const base = Math.max(24, (near ?? 60) - (near ?? 60) % 12); const midi = base + step;
      this.held.set(step, midi); this.press(midi, `letter${step}`);
    } else { const midi = this.held.get(step); this.held.delete(step); if (midi !== undefined) { this.fingers.delete(`letter${step}`); this.release(midi); } }
    return true;
  }

  /** Marca lo que toca ahora: qué teclas y de qué mano. */
  point(notes, _next, fingers = null) {
    this.host.querySelectorAll('[data-next]').forEach(key => { delete key.dataset.next; delete key.dataset.finger; });
    for (const { id, midi, hand } of notes) { const key = this.key(midi); if (key) { key.dataset.next = hand; key.dataset.finger = fingers?.get(id) || ''; } }
  }

  flash(midi, kind) { const key = this.key(midi); if (!key) return; key.dataset.flash = kind; clearTimeout(key.timer); key.timer = setTimeout(() => { delete key.dataset.flash; }, 320); }
}
