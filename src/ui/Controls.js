/** Controles que se repiten en hojas y ajustes. El aspecto está en `sheet.css`. */
import { escapeHTML } from '../utils/sanitize.js';

/**
 * Elegir una opción entre varias, todas a la vista.
 * @param {string} name nombre del grupo de radios
 * @param {string} label
 * @param {Array<[string|number, string, string?]>} options valor, texto y, si hace falta, cómo se lee en voz alta
 * @param {string|number} [current]
 */
export function segmented(name, label, options, current) {
  return `
    <fieldset class="tc-segmented" data-segmented="${name}">
      <legend>${escapeHTML(label)}</legend>
      <div class="tc-segmented-track">${options.map(([value, text, spoken]) => `<label><input type="radio" name="${name}" value="${escapeHTML(value)}" ${String(value) === String(current) ? 'checked' : ''} ${spoken ? `aria-label="${escapeHTML(spoken)}"` : ''}><span>${escapeHTML(text)}</span></label>`).join('')}</div>
    </fieldset>`;
}

/** Encender o apagar algo; se toca la fila entera. */
export function toggleRow(id, title, detail = '', on = false) {
  return `
    <button type="button" class="tc-switch-row" id="${id}" role="switch" aria-checked="${on}">
      <span><strong>${escapeHTML(title)}</strong>${detail ? `<small>${escapeHTML(detail)}</small>` : ''}</span><i aria-hidden="true"></i>
    </button>`;
}
