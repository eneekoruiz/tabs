/** Controles que se repiten en hojas y ajustes. El aspecto está en `sheet.css`. */
import { escapeHTML } from '../utils/sanitize.js';
import { glyph } from './Glyphs.js';

/**
 * Subir y bajar un valor de uno en uno.
 * @param {{label:string, name:string, down:[string,string], up:[string,string], value:string, hint?:string}} options
 *   `down` y `up`: id del botón y cómo se lee; `value`: id del valor.
 */
export const stepper = ({ label, name, down, up, value, hint = '' }) => `
  <div class="song-step" role="group" aria-label="${escapeHTML(label)}">
    <span class="song-step-label">${escapeHTML(label)}</span>
    <div class="song-step-row">
      <button type="button" id="${down[0]}" aria-label="${escapeHTML(down[1])}">${glyph('minus', 22)}</button>
      <output id="${value}" data-field="${name}" aria-live="polite"></output>
      <button type="button" id="${up[0]}" aria-label="${escapeHTML(up[1])}">${glyph('plus', 22)}</button>
    </div>
    <span class="song-step-hint" data-hint="${name}">${escapeHTML(hint)}</span>
  </div>`;

/** Lo que va de un extremo a otro: volumen, mezcla… */
export const slider = ({ id, label, min = 0, max = 1, step = .01, value = 0, data = '' }) => `
  <label class="tc-slider"><span>${escapeHTML(label)}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" ${data}></label>`;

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
