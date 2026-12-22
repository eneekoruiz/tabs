/**
 * Avisos. Solo para lo que no se ve ya en pantalla: algo guardado, algo que ha fallado
 * o algo que se puede deshacer. Duran lo que cuesta leerlos, se pueden apartar con el
 * dedo y no hacen ruido: aquí siempre puede estar sonando una canción.
 *
 *   toast.show('Canción quitada', { action: { label: 'Deshacer', onClick } })
 *   toast.show('No se ha podido guardar', 'error')
 */
import { events } from '../core/EventBus.js';
import { glyph } from './Glyphs.js';

const ICONS = { success: 'check', warning: 'warning', error: 'error' };
const MAX_VISIBLE = 2;
const LEAVE_MS = 220;

/** Tiempo para leer con calma un texto (unas 13 letras por segundo) con un mínimo cómodo. */
export function readingTime(text, { type = 'info', hasAction = false } = {}) {
  const base = 1400 + String(text).length * 75;
  const floor = type === 'error' || hasAction ? 5000 : 2600;
  return Math.min(10000, Math.max(floor, type === 'error' ? base * 1.3 : base));
}

/** Los mensajes traían su propio emoji delante; el icono lo pone ya el aviso. */
export function cleanMessage(message) {
  return String(message ?? '').replace(/^(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]|\s)+/u, '').trim();
}

class ToastManager {
  constructor() {
    this.items = [];
    if (typeof document === 'undefined') return;
    this.container = document.getElementById('toast-container') || document.createElement('div');
    this.container.id = 'toast-container';
    this.container.className = 'toast-container';
    // Las regiones que lee el lector de pantalla tienen que existir antes que el mensaje.
    this.container.innerHTML = '<div class="toast-list" role="region" aria-label="Avisos"></div><div class="sr-only" role="status" aria-live="polite" data-live="polite"></div><div class="sr-only" role="alert" data-live="assertive"></div>';
    this.list = this.container.querySelector('.toast-list');
    if (!this.container.isConnected) document.body.append(this.container);
    events.on('toast:show', ({ message, type, duration, ...rest }) => this.show(message, type, { duration, ...rest }));
  }

  /**
   * @param {string} message
   * @param {'info'|'success'|'warning'|'error'|object} [type] tipo, o directamente las opciones
   * @param {number|{type?:string,duration?:number,id?:string,action?:{label:string,onClick:()=>void}}} [options]
   * @returns {{close:()=>void}}
   */
  show(message, type = 'info', options = {}) {
    const settings = { ...(typeof type === 'object' ? type : { type }), ...(typeof options === 'number' ? { duration: options } : options) };
    const text = cleanMessage(message);
    if (!this.container || !text) return { close() {} };
    const { action = null } = settings;
    const kind = ICONS[settings.type] ? settings.type : 'info';
    const time = Math.max(Number(settings.duration) || 0, readingTime(text, { type: kind, hasAction: Boolean(action) }));

    const same = this.items.find(item => item.text === text && item.kind === kind && !action);
    if (same) { same.restart(time); return same; }
    // Con `id`, un aviso ocupa el sitio del anterior: «Preparando…» se convierte en «Guardado».
    if (settings.id) this.items.filter(item => item.id === settings.id).forEach(item => { this.items = this.items.filter(other => other !== item); clearTimeout(item.timer); item.el.remove(); });

    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    el.innerHTML = `${ICONS[kind] ? `<span class="toast-icon">${glyph(ICONS[kind], 20)}</span>` : ''}<p class="toast-message"></p>`;
    el.querySelector('.toast-message').textContent = text;
    const item = { id: settings.id, text, el, kind, timer: 0, close: () => this.dismiss(item), restart: ms => { clearTimeout(item.timer); item.time = ms; item.timer = setTimeout(item.close, ms); } };
    if (action) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'toast-action'; button.textContent = action.label;
      button.addEventListener('click', () => { item.close(); action.onClick(); });
      el.append(button);
    }
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'toast-close'; close.setAttribute('aria-label', 'Cerrar aviso'); close.innerHTML = glyph('close', 18);
    close.addEventListener('click', item.close);
    el.append(close);
    this.bindSwipe(item);
    // Con el dedo o el ratón encima, o el foco dentro, no se va.
    el.addEventListener('pointerenter', () => clearTimeout(item.timer));
    el.addEventListener('pointerleave', () => item.restart(1800));
    el.addEventListener('focusin', () => clearTimeout(item.timer));
    el.addEventListener('focusout', () => item.restart(1800));

    const live = this.container.querySelector(`[data-live="${kind === 'error' ? 'assertive' : 'polite'}"]`);
    live.textContent = '';
    this.items.push(item);
    while (this.items.length > MAX_VISIBLE) (this.items.find(other => other !== item && other.kind !== 'error') || this.items[0]).close();
    this.list.append(el);
    requestAnimationFrame(() => { if (el.isConnected && this.items.includes(item)) el.classList.add('toast-visible'); live.textContent = action ? `${text}. ${action.label}, disponible.` : text; });
    item.restart(time);
    return item;
  }

  bindSwipe(item) {
    const { el } = item;
    let from = null;
    el.addEventListener('pointerdown', event => {
      if (event.target.closest('button')) return;
      from = { x: event.clientX, y: event.clientY };
      el.setPointerCapture?.(event.pointerId);
    });
    el.addEventListener('pointermove', event => {
      if (!from) return;
      from.dx = event.clientX - from.x; from.dy = Math.max(0, event.clientY - from.y);
      el.style.transform = `translate(${from.dx}px, ${from.dy}px)`;
      el.style.transition = 'none';
      el.style.opacity = String(Math.max(0.2, 1 - Math.max(Math.abs(from.dx) / 220, from.dy / 120)));
    });
    const end = () => {
      if (!from) return;
      const away = Math.abs(from.dx || 0) > 70 || (from.dy || 0) > 36;
      from = null; el.style.transition = '';
      if (away) { el.style.opacity = '0'; item.close(); } else { el.style.transform = ''; el.style.opacity = ''; }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  dismiss(item) {
    clearTimeout(item.timer);
    if (!this.items.includes(item)) return;
    this.items = this.items.filter(other => other !== item);
    item.el.classList.remove('toast-visible');
    item.el.classList.add('is-leaving');
    setTimeout(() => item.el.remove(), LEAVE_MS);
  }

  clear() { [...this.items].forEach(item => item.close()); }
}

export const toast = new ToastManager();
export default toast;
