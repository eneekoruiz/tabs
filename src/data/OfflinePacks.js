/**
 * @file OfflinePacks.js
 * @description Lo que la app tiene guardado en el dispositivo para funcionar sin conexión, y cómo se baja lo que
 * falta. Quien escribe en el almacén es `sw.js`; aquí se le va pidiendo archivo a archivo desde la página, porque
 * Safari para enseguida un service worker que trabaja por su cuenta. Si se corta, sigue donde lo dejó.
 */
import { events } from '../core/EventBus.js';
import { PACKS } from './OfflinePackList.js';

const AT_ONCE = 4;
const ROOT = new URL('../../', import.meta.url);

export class OfflineError extends Error {
  /** @param {'offline'|'incomplete'|'unsupported'} code */
  constructor(code, message) { super(message); this.name = 'OfflineError'; this.code = code; }
}

const clean = path => String(path).replace(/^\.?\//, '').split('?')[0];
const inTurns = async (items, action) => { let next = 0; await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < items.length) await action(items[next++]); })); };

export class OfflinePacks {
  constructor({ workers = globalThis.navigator?.serviceWorker, stores = globalThis.caches } = {}) {
    this.workers = workers; this.stores = stores;
    /** Lo que se está bajando: paquete → { saved, bytes, promise, watchers }. */
    this.running = new Map();
  }

  /** Falso en las ventanas privadas de algunos navegadores y sin https. */
  get isSupported() { return Boolean(this.workers && this.stores); }

  /**
   * Pone en marcha el service worker y espera a que atienda esta página.
   * @returns {Promise<ServiceWorkerRegistration>}
   */
  start() {
    if (!this.isSupported) return Promise.reject(new OfflineError('unsupported', 'Este navegador no deja guardar la app.'));
    this.starting ||= (async () => {
      const registration = await this.workers.register(new URL('sw.js', ROOT), { updateViaCache: 'none' });
      const { active } = await this.workers.ready;
      if (!this.workers.controller) await this.changeOf(() => active.postMessage({ type: 'claim' }));
      this.known = await this.ask(this.workers.controller, 1500).catch(() => null) || await this.replaceOld(registration);
      return registration;
    })().catch(error => { this.starting = null; throw error; });
    return this.starting;
  }

  /** Hace algo que cambia quién atiende esta página y espera a que pase. */
  changeOf(action) {
    return new Promise(resolve => { this.workers.addEventListener('controllerchange', resolve, { once: true }); action(); });
  }

  /** El service worker de antes de esta versión no contesta: en cuanto el nuevo está listo, ocupa su sitio. */
  async replaceOld(registration) {
    const next = registration.installing || registration.waiting;
    if (!next) throw new OfflineError('unsupported', 'La app se está actualizando. Prueba dentro de un momento.');
    if (next.state === 'installing') await new Promise((resolve, reject) => next.addEventListener('statechange', () => (next.state === 'redundant' ? reject(new OfflineError('incomplete', 'No se ha podido guardar la app.')) : resolve()), { once: true }));
    if (next.state === 'installed') await this.changeOf(() => next.postMessage({ type: 'update' }));
    return this.ask(this.workers.controller, 5000);
  }

  /** Pregunta a un service worker qué archivos tiene su versión. */
  async ask(worker, patience) {
    const { packs, store } = await new Promise((resolve, reject) => {
      const { port1, port2 } = new MessageChannel(); const late = setTimeout(() => { port1.close(); reject(new OfflineError('unsupported', 'La app se está actualizando. Prueba dentro de un momento.')); }, patience);
      port1.onmessage = ({ data }) => { clearTimeout(late); port1.close(); resolve(data); };
      worker.postMessage({ type: 'files' }, [port2]);
    });
    const byPath = new Map(Object.entries(packs).flatMap(([pack, files]) => files.map(([path, hash, bytes]) => [path, { path, pack, bytes, key: new URL(`${path.split('/').map(encodeURIComponent).join('/')}?v=${hash}`, ROOT).href }])));
    return { worker, packs, store, byPath };
  }

  /** La lista de archivos de la versión que atiende esta página. */
  async files() {
    await this.start();
    if (this.known.worker !== this.workers.controller) this.known = await this.ask(this.workers.controller, 5000);
    return this.known;
  }

  async savedKeys() { const { store } = await this.files(); return new Set((await (await this.stores.open(store)).keys()).map(({ url }) => url)); }

  /** @returns {Promise<Array<{id, name, about, isOptional, bytes, saved, state: 'saved'|'saving'|'partial'|'missing'}>>} Vacía si no se puede guardar nada. */
  async list() {
    if (!this.isSupported) return [];
    const { packs, byPath } = await this.files(); const keys = await this.savedKeys();
    return PACKS.filter(({ id }) => packs[id]?.length).map(pack => {
      let bytes = 0; let saved = 0; let left = 0;
      for (const [path, , size] of packs[pack.id]) { bytes += size; if (keys.has(byPath.get(path).key)) saved += size; else left += 1; }
      return { isOptional: false, ...pack, bytes, saved, state: !left ? 'saved' : this.running.has(pack.id) ? 'saving' : saved ? 'partial' : 'missing' };
    });
  }

  /**
   * Baja lo que falte de un paquete. Si ya se está bajando, se suma a esa descarga.
   * @param {string} id @param {{onProgress?: (state: {saved: number, bytes: number}) => void, signal?: AbortSignal}} [options]
   */
  async save(id, { onProgress = () => {}, signal } = {}) {
    const { packs } = await this.files();
    const run = this.running.get(id) || this.begin(id, packs[id].map(([path]) => path));
    run.watchers.add(onProgress); onProgress(run.state);
    const leave = () => { run.watchers.delete(onProgress); if (!run.watchers.size) run.stop.abort(); };
    signal?.addEventListener('abort', leave, { once: true });
    try { await run.promise; } finally { signal?.removeEventListener('abort', leave); run.watchers.delete(onProgress); }
  }

  begin(id, paths) {
    const run = { state: { saved: 0, bytes: 0 }, watchers: new Set(), stop: new AbortController() };
    run.promise = this.download(paths, { signal: run.stop.signal, onProgress: state => { run.state = state; run.watchers.forEach(watch => watch(state)); events.emit('offline:changed', { id, ...state }); } })
      .finally(() => { this.running.delete(id); events.emit('offline:changed', { id }); });
    this.running.set(id, run);
    return run;
  }

  /** Lo mismo con unos archivos sueltos, como las grabaciones de una canción. */
  async saveFiles(paths, { onProgress = () => {}, signal } = {}) {
    try { await this.download(paths.map(clean), { onProgress, signal }); } finally { events.emit('offline:changed', {}); }
  }

  async download(paths, { onProgress, signal }) {
    const { byPath } = await this.files(); const keys = await this.savedKeys(); const all = paths.map(path => byPath.get(path)).filter(Boolean);
    const bytes = all.reduce((sum, file) => sum + file.bytes, 0); const wanted = all.filter(({ key }) => !keys.has(key));
    let saved = bytes - wanted.reduce((sum, file) => sum + file.bytes, 0); let failed = 0;
    onProgress({ saved, bytes });
    await inTurns(wanted, async file => {
      // Con varios fallos seguidos no hay conexión: no se insiste con los mil que faltan.
      if (signal?.aborted || failed > 5) return;
      try {
        const response = await fetch(new URL(file.path, ROOT), { headers: { 'X-Save': '1' }, signal });
        if (response.status !== 204) throw new Error(String(response.status));
        saved += file.bytes; failed = 0; onProgress({ saved, bytes });
      } catch (error) { if (error.name !== 'AbortError') failed += 1; }
    });
    if (signal?.aborted) throw signal.reason || new DOMException('Cancelado', 'AbortError');
    if (saved < bytes) throw new OfflineError(navigator.onLine === false ? 'offline' : 'incomplete', navigator.onLine === false ? 'No hay conexión. Lo que falta se baja cuando vuelva.' : 'No se ha podido bajar todo. Prueba otra vez.');
  }

  async removeFiles(paths) {
    const { byPath, store } = await this.files(); const cache = await this.stores.open(store);
    await Promise.all(paths.map(path => byPath.get(clean(path))).filter(Boolean).map(({ key }) => cache.delete(key)));
    events.emit('offline:changed', {});
  }

  /** Quita un paquete opcional. Los demás volverían a bajarse solos. */
  async remove(id) {
    if (!PACKS.find(pack => pack.id === id)?.isOptional) return;
    this.running.get(id)?.stop.abort();
    await this.running.get(id)?.promise.catch(() => {});
    await this.removeFiles((await this.files()).packs[id].map(([path]) => path));
  }

  /** ¿Están guardados todos estos archivos? */
  async isSaved(paths) {
    if (!this.isSupported) return false;
    const { byPath } = await this.files(); const keys = await this.savedKeys();
    return [paths].flat().every(path => keys.has(byPath.get(clean(path))?.key));
  }

  async sizeOf(paths) {
    if (!this.isSupported) return 0;
    const { byPath } = await this.files();
    return [paths].flat().reduce((sum, path) => sum + (byPath.get(clean(path))?.bytes || 0), 0);
  }

  /** Lo que ocupa la app entera, con las grabaciones y bases que se hayan guardado. */
  async storage() {
    const manager = globalThis.navigator?.storage; if (!manager?.estimate) return null;
    const { usage, quota } = await manager.estimate();
    return { used: usage, quota, persisted: await manager.persisted?.() || false };
  }

  /** Pide al navegador que no borre lo guardado si le falta sitio. */
  async keepStorage() { return await globalThis.navigator?.storage?.persist?.() || false; }

  /**
   * Baja por su cuenta los paquetes que no son opcionales, de uno en uno, y sigue cuando vuelve la conexión.
   * Con el ahorro de datos del móvil puesto, solo si se pide.
   */
  async keepUp() {
    if (this.isKeepingUp || !this.isSupported || globalThis.navigator?.connection?.saveData) return;
    this.isKeepingUp = true;
    try {
      for (const { id, state, isOptional } of await this.list()) if (!isOptional && state !== 'saved') await this.save(id);
    } catch (error) {
      if (!(error instanceof OfflineError)) console.warn('[Sin conexión]', error);
      this.waitForNetwork ||= (addEventListener('online', () => setTimeout(() => void this.keepUp(), 1500)), true);
    } finally { this.isKeepingUp = false; }
  }
}

export const offlinePacks = new OfflinePacks();
export default offlinePacks;
