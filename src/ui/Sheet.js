/**
 * Hoja modal: en el móvil sube desde abajo y se cierra arrastrándola; en pantallas
 * anchas sale centrada. Vive en <body>, fuera de la vista: dentro de un contenedor con
 * desplazamiento o transform propio, iOS recorta los elementos con position: fixed.
 */
import { trapModalFocus } from './ModalFocus.js';
import { glyph } from './Glyphs.js';

const CLOSE_MS = 180;

export class Sheet {
  constructor({ id = '', className = '', title = '', subtitle = '', closeId = '', closeLabel = 'Cerrar', returnFocus = null, onClose = null } = {}) {
    this.onClose = onClose;
    this.isOpen = true;
    const titleId = `${id || 'tcSheet'}Title`;
    const root = document.createElement('div');
    root.className = `tc-sheet-overlay ${className}`.trim();
    // Si se vuelve a abrir mientras la anterior se está yendo, que no queden dos con el mismo id.
    if (id) { document.getElementById(id)?.remove(); root.id = id; }
    root.innerHTML = `
      <section class="tc-sheet" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
        <header class="tc-sheet-head">
          <span class="tc-sheet-grip" aria-hidden="true"></span>
          <div class="tc-sheet-titles"><h2 id="${titleId}"></h2><p></p></div>
          <button type="button" class="tc-sheet-close" ${closeId ? `id="${closeId}"` : ''} aria-label="${closeLabel}">${glyph('close', 20)}</button>
        </header>
        <div class="tc-sheet-body"></div>
      </section>`;
    this.root = root;
    this.panel = root.querySelector('.tc-sheet');
    this.body = root.querySelector('.tc-sheet-body');
    this.setTitle(title, subtitle);

    root.addEventListener('click', event => { if (event.target === root) this.close(); });
    root.querySelector('.tc-sheet-close').addEventListener('click', () => this.close());
    this.bindDrag(root.querySelector('.tc-sheet-head'));

    document.body.append(root);
    // El resto de la página deja de recibir toques, foco y lector de pantalla.
    this.silenced = [...document.body.children].filter(node => node !== root && !node.inert && !node.matches('script, style, link, #toast-container'));
    this.silenced.forEach(node => { node.inert = true; });
    this.releaseFocus = trapModalFocus(this.panel, {
      onClose: () => this.close(),
      returnFocus,
      initialFocus: root.querySelector('.tc-sheet-close'),
    });
    void this.panel.offsetHeight; // Safari se salta la animación si no la ha pintado antes cerrada.
    root.classList.add('is-open');
  }

  setTitle(title, subtitle = '') {
    this.root.querySelector('h2').textContent = title;
    const small = this.root.querySelector('.tc-sheet-titles p');
    small.textContent = subtitle;
    small.hidden = !subtitle;
  }

  bindDrag(handle) {
    let start = null;
    const move = event => {
      if (!start) return;
      start.distance = Math.max(0, event.clientY - start.y);
      this.panel.style.transform = `translateY(${start.distance}px)`;
    };
    const end = () => {
      if (!start) return;
      const { distance, time } = start; start = null;
      this.panel.classList.remove('is-dragging');
      const speed = distance / Math.max(1, performance.now() - time);
      if (distance > 110 || (distance > 30 && speed > 0.6)) this.close();
      else this.panel.style.transform = '';
    };
    handle.addEventListener('pointerdown', event => {
      if (event.target.closest('button') || matchMedia('(min-width: 681px)').matches) return;
      start = { y: event.clientY, time: performance.now(), distance: 0 };
      this.panel.classList.add('is-dragging');
      handle.setPointerCapture?.(event.pointerId);
    });
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  close({ restoreFocus = true } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.silenced.forEach(node => { node.inert = false; });
    this.releaseFocus(restoreFocus);
    this.root.classList.remove('is-open');
    this.root.classList.add('is-closing');
    this.panel.style.transform = '';
    // Al cerrarse ya no cuenta como contenido: que ningún lector ni prueba lo vea.
    this.root.setAttribute('aria-hidden', 'true');
    setTimeout(() => this.root.remove(), CLOSE_MS);
    this.onClose?.();
  }
}

export default Sheet;
