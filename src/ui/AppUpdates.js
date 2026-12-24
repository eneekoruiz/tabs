/**
 * @file AppUpdates.js
 * @description Pone la versión nueva de la app en cuanto está bajada. Si no hay nada a medias, sin preguntar; si hay
 * una canción abierta o algo sonando, avisa y espera a que se toque el aviso o a que la app se quede libre.
 */
import { toast } from './Toast.js';
import { appHistory } from './AppHistory.js';
import { isMicrophoneOpen } from '../audio/AudioSession.js';

const HOUR = 3_600_000;

/** Nada que se pueda perder al recargar: la primera pantalla, sin ventanas, sin escribir y sin micrófono. */
export function isAppIdle() {
  const { tab, place } = appHistory.here; const field = document.activeElement;
  return tab === 'explore' && !place && !isMicrophoneOpen() && !document.querySelector('dialog[open], [aria-modal="true"]')
    && !(field?.matches?.('input, textarea, select') && document.hasFocus());
}

/** @param {ServiceWorkerRegistration} registration */
export function watchForUpdates(registration, { workers = navigator.serviceWorker, isIdle = isAppIdle, reload = () => location.reload() } = {}) {
  let isWanted = false; let last = Date.now();
  const put = worker => { isWanted = true; worker.postMessage({ type: 'update' }); };
  const offer = worker => {
    if (isIdle()) put(worker);
    else toast.show('Hay una versión nueva de la app.', { id: 'app-update', duration: 10000, action: { label: 'Actualizar', onClick: () => put(worker) } });
  };
  if (registration.waiting) offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && workers.controller) offer(worker); });
  });
  // Si la ha puesto otra ventana, esta seguiría con el código de antes y los archivos de ahora.
  workers.addEventListener('controllerchange', () => { if (isWanted || isIdle()) reload(); });
  // Una app instalada en el móvil puede pasar días sin cerrarse.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (registration.waiting && isIdle()) { put(registration.waiting); return; }
    if (Date.now() - last < HOUR) return;
    last = Date.now(); registration.update().catch(() => {});
  });
}
