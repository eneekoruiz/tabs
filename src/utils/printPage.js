/**
 * @file printPage.js
 * @description Imprime desde la propia página algo distinto de lo que se ve (un cancionero, una partitura entera):
 * las ventanas emergentes se bloquean en el móvil.
 */
const TOUCHES = ['pointerdown', 'keydown'];
let clear = null;

/** Quita lo preparado para el papel, para que «Imprimir» vuelva a sacar lo que hay en pantalla. */
export function clearPrintPage() { clear?.(); }

/**
 * @param {HTMLElement} page lo que sale en el papel
 * @param {() => void} [onClear] al quitarlo de la página
 */
export function printPage(page, onClear = () => {}) {
  clearPrintPage();
  page.id = 'printPage';
  if (!page.isConnected) document.body.append(page);
  document.body.classList.add('prints-page');
  // En iOS, print() vuelve antes de dibujar la hoja: se retira al volver a tocar la app.
  clear = () => {
    clear = null; TOUCHES.forEach(type => document.removeEventListener(type, clearPrintPage, true));
    document.body.classList.remove('prints-page'); page.remove(); onClear();
  };
  setTimeout(() => { window.print(); if (clear) TOUCHES.forEach(type => document.addEventListener(type, clearPrintPage, true)); }, 60);
  return page;
}
