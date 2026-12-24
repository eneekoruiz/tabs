/**
 * Lo que hace que la app se abra y funcione sin conexión.
 *
 * La lista de archivos, por paquetes, la pone `scripts/build-static.mjs` al publicar (y `scripts/serve.mjs` al
 * probar). Cada archivo se guarda con el principio del SHA-256 de su contenido en la dirección: al actualizar solo
 * se baja lo que ha cambiado, y nunca se mezclan dos versiones.
 *
 * Para instalarse solo hace falta el paquete `app`. Los demás los va pidiendo la página (`src/data/OfflinePacks.js`),
 * que sigue donde lo dejó si se corta: Safari para enseguida un service worker que trabaja por su cuenta.
 */
const PACKS = {};

const STORE = 'tabs-chords';
const OLD_STORES = /^tabs-chords-pro-/;
const scope = self.registration.scope;
const pathOf = url => decodeURIComponent(url.pathname).slice(new URL(scope).pathname.length) || 'index.html';
const keyOf = (path, hash) => `${scope}${path.split('/').map(encodeURIComponent).join('/')}?v=${hash}`;
/** ruta → versión que toca. */
const VERSIONS = new Map(Object.values(PACKS).flat().map(([path, hash]) => [path, hash]));

async function fingerprint(body) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  return Array.from(digest.subarray(0, 6), byte => byte.toString(16).padStart(2, '0')).join('');
}

const headersFor = (response, body) => ({ 'Content-Type': response.headers.get('Content-Type') || 'application/octet-stream', 'Content-Length': String(body.byteLength) });

/** El mismo archivo guardado por la versión anterior de la app, para no volver a bajarlo. */
async function fromOldStores(path, hash) {
  for (const name of await caches.keys()) {
    if (!OLD_STORES.test(name)) continue;
    const old = await (await caches.open(name)).match(new URL(path, scope), { ignoreSearch: true });
    if (!old) continue;
    const body = await old.arrayBuffer();
    if (await fingerprint(body) === hash) return new Response(body, { headers: headersFor(old, body) });
  }
  return null;
}

/** Baja un archivo y comprueba que es el que toca: durante una publicación el servidor puede dar todavía el de antes. */
async function download(path, hash) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(keyOf(path, hash), { cache: 'no-cache', credentials: 'same-origin' });
      if (!response.ok) throw new Error(`${response.status}`);
      const body = await response.arrayBuffer();
      if (await fingerprint(body) !== hash) throw new Error('es otra versión');
      return new Response(body, { headers: headersFor(response, body) });
    } catch (error) {
      if (attempt === 3) throw new Error(`${path}: ${error.message}`);
      await new Promise(resolve => setTimeout(resolve, 400 * attempt));
    }
  }
}

const saving = new Map();
/** Guarda un archivo si no lo está ya. Dos que lo pidan a la vez comparten la descarga. */
function save(path) {
  const hash = VERSIONS.get(path); const key = keyOf(path, hash);
  if (!saving.has(key)) {
    saving.set(key, (async () => {
      const store = await caches.open(STORE);
      if (await store.match(key)) return;
      await store.put(key, await fromOldStores(path, hash) || await download(path, hash));
    })().finally(() => saving.delete(key)));
  }
  return saving.get(key);
}

async function inTurns(items, width, action) {
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (next < items.length) await action(items[next++]); }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await inTurns(PACKS.app || [], 6, ([path]) => save(path));
    // Lo que ya tenía guardado de los demás paquetes sigue valiendo si no ha cambiado.
    if (!(await caches.keys()).some(name => OLD_STORES.test(name))) return;
    const store = await caches.open(STORE);
    for (const [path, hash] of Object.entries(PACKS).flatMap(([id, files]) => (id === 'app' ? [] : files))) {
      const key = keyOf(path, hash);
      if (await store.match(key)) continue;
      const old = await fromOldStores(path, hash);
      if (old) await store.put(key, old);
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(name => OLD_STORES.test(name)).map(name => caches.delete(name)));
    const store = await caches.open(STORE); const kept = await store.keys(); const current = new Set([...VERSIONS].map(([path, hash]) => keyOf(path, hash)));
    const ready = new Set(kept.filter(({ url }) => current.has(url)).map(({ url }) => pathOf(new URL(url))));
    // Lo antiguo se borra cuando ya está lo nuevo; mientras, sin conexión, vale más una hoja de ayer que ninguna.
    await Promise.all(kept.filter(({ url }) => { const path = pathOf(new URL(url)); return !current.has(url) && (ready.has(path) || !VERSIONS.has(path)); }).map(request => store.delete(request)));
    await self.clients.claim();
  })());
});

/** Safari pide el sonido a trozos y no lo toca si no se le contesta con un trozo. */
async function slice(response, range) {
  const body = await response.blob(); const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(range) || [];
  if (from === undefined || (from === '' && to === '')) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${body.size}` } });
  const start = from === '' ? Math.max(0, body.size - Number(to)) : Number(from);
  const end = from === '' || to === '' ? body.size - 1 : Math.min(Number(to), body.size - 1);
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${body.size}` } });
  return new Response(body.slice(start, end + 1), { status: 206, headers: { 'Content-Type': response.headers.get('Content-Type'), 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${body.size}`, 'Accept-Ranges': 'bytes' } });
}

async function answer(request, path) {
  const store = await caches.open(STORE); const hash = VERSIONS.get(path); const range = request.headers.get('Range');
  const saved = hash && await store.match(keyOf(path, hash));
  if (saved) return range ? slice(saved, range) : saved;
  try {
    // El karaoke grabado se oye según llega; guardarlo es cosa de quien lo pida.
    if (!hash || range || PACKS.karaoke?.some(([file]) => file === path)) return await fetch(request);
    await save(path);
    return await store.match(keyOf(path, hash));
  } catch (error) {
    const older = await store.match(keyOf(path, hash), { ignoreSearch: true });
    if (older) return range ? slice(older, range) : older;
    // El servidor ya tiene otra versión: mejor esa que nada, y se busca la nueva para que se ponga cuanto antes.
    const newer = await fetch(request).catch(() => null);
    if (newer?.ok) { self.registration.update().catch(() => {}); return newer; }
    return new Response('', { status: 503, statusText: 'Sin conexion' });
  }
}

self.addEventListener('fetch', event => {
  const { request } = event; const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(scope)) return;
  const path = request.mode === 'navigate' ? 'index.html' : pathOf(url);
  if (!VERSIONS.has(path)) return;
  if (request.headers.has('X-Save')) event.respondWith(save(path).then(() => new Response(null, { status: 204 }), error => new Response(error.message, { status: 504 })));
  else event.respondWith(answer(request, path));
});

self.addEventListener('message', event => {
  const { type } = event.data || {}; const reply = event.ports?.[0];
  if (type === 'files') reply?.postMessage({ packs: PACKS, store: STORE });
  if (type === 'update') void self.skipWaiting();
  // Una página recargada a la fuerza se queda sin service worker hasta que se vuelve a abrir.
  if (type === 'claim') event.waitUntil(self.clients.claim());
});
