/** Lo plegado dentro de un <details> conserva su caja en Chrome, pero no puede recibir el foco. */
function isFolded(element) {
  for (let details = element.closest('details:not([open])'); details; details = details.parentElement?.closest('details:not([open])')) {
    if (element.parentElement !== details || element.localName !== 'summary') return true;
  }
  return false;
}

/** De un grupo de radios, el tabulador solo para en el marcado. */
function isSkippedRadio(element, root) {
  return element.type === 'radio' && !element.checked
    && Boolean(root.querySelector(`input[type="radio"][name="${CSS.escape(element.name)}"]:checked`));
}

/** Las ventanas abiertas, de la primera a la que está encima. */
const opened = [];

/** Cierra la ventana que está encima. Devuelve false si no hay ninguna. */
export function closeTopModal() {
  while (opened.length) {
    const { root, onClose } = opened.at(-1);
    if (onClose && root.isConnected && root.getClientRects().length) { onClose(); return true; }
    opened.pop();
  }
  return false;
}

/**
 * Keep keyboard navigation inside a dialog and restore its trigger.
 * `isScreen`: tiene su propia entrada en el historial, así que «atrás» ya la cierra.
 */
export function trapModalFocus(root, { onClose, returnFocus, initialFocus, isScreen = false } = {}) {
  const previous = document.activeElement;
  const modal = { root, onClose };
  if (!isScreen) opened.push(modal);
  const focusable = () => [...root.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, iframe, [tabindex]:not([tabindex="-1"])')]
    .filter(element => element.getClientRects().length && !element.closest('[hidden], [inert]') && !isFolded(element) && !isSkippedRadio(element, root));
  const onKeyDown = event => {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); onClose?.();
    } else if (event.key === 'Tab') {
      const elements = focusable();
      const first = elements[0], last = elements.at(-1);
      if (!first) { event.preventDefault(); root.focus(); }
      else if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    }
  };
  // Al volver a pintarse, lo que tenía el foco desaparece y las teclas ya no llegan a la ventana.
  const onLostKey = event => {
    if (event.defaultPrevented || opened.at(-1) !== modal || (document.activeElement && document.activeElement !== document.body)) return;
    if (event.key === 'Tab') { event.preventDefault(); (focusable()[0] || root).focus(); } else onKeyDown(event);
  };
  root.tabIndex = -1;
  root.addEventListener('keydown', onKeyDown);
  document.addEventListener('keydown', onLostKey);
  (initialFocus || focusable()[0] || root)?.focus?.({ preventScroll: true });
  return (restore = true) => {
    root.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keydown', onLostKey);
    if (opened.includes(modal)) opened.splice(opened.indexOf(modal), 1);
    const target = typeof returnFocus === 'function' ? returnFocus() : returnFocus || previous;
    if (restore && target?.isConnected) target?.focus?.({ preventScroll: true });
  };
}
