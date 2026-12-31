/**
 * Un trabajo que ya está en marcha no se empieza otra vez: quien lo pida mientras tanto recibe el mismo resultado.
 * Es lo que hace que veinte toques en un botón guarden una sola cosa.
 */
const running = new Map();

export function once(key, action) {
  if (!running.has(key)) running.set(key, Promise.resolve().then(action).finally(() => running.delete(key)));
  return running.get(key);
}
