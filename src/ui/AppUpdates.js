/**
 * @file AppUpdates.js
 * @description Avisa cuando hay una versión nueva de la app ya bajada y la pone si se toca el aviso. Nunca recarga
 * por su cuenta: puede haber una canción sonando. Si no se hace caso, entra sola la próxima vez que se abra.
 */
import { toast } from './Toast.js';

const HOUR = 3_600_000;

/** @param {ServiceWorkerRegistration} registration */
export function watchForUpdates(registration, workers = navigator.serviceWorker) {
  let isWanted = false; let last = Date.now();
  const offer = worker => toast.show('Hay una versión nueva de la app.', { id: 'app-update', duration: 10000, action: { label: 'Actualizar', onClick: () => { isWanted = true; worker.postMessage({ type: 'update' }); } } });
  if (registration.waiting) offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && workers.controller) offer(worker); });
  });
  workers.addEventListener('controllerchange', () => { if (isWanted) location.reload(); });
  // Una app instalada en el móvil puede pasar días sin cerrarse.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < HOUR) return;
    last = Date.now(); registration.update().catch(() => {});
  });
}
