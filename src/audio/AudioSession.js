/**
 * @file AudioSession.js
 * @description Audio y micrófono en iPhone sin sorpresas. Safari hace tres cosas que
 * Chromium no hace, y por eso no se ven al probar en un ordenador:
 *
 * 1. El audio web cuenta como «ambiente» y el interruptor de silencio lo calla. Con la
 *    sesión en 'playback' suena como en una app de música.
 * 2. Mientras el micrófono está abierto, la sesión tiene que ser 'play-and-record'.
 * 3. Si otra fuente tiene el audio (un vídeo de YouTube, una llamada, Siri), el contexto
 *    queda "interrupted" y la promesa de resume() puede no resolverse nunca. Esperarla
 *    deja el botón muerto.
 *
 * En los navegadores sin navigator.audioSession estas funciones no hacen nada.
 */

const openStreams = new Set();

function setSessionType(type) {
  try {
    const session = globalThis.navigator?.audioSession;
    if (session && session.type !== type) session.type = type;
  } catch { /* API reciente: si el navegador la rechaza, se sigue como siempre */ }
}

function microphoneOpen() {
  for (const stream of openStreams) {
    if (stream.getTracks().every(track => track.readyState === 'ended')) openStreams.delete(stream);
  }
  return openStreams.size > 0;
}

/** Deja la sesión lista para que se oiga la música, también con el móvil en silencio. */
export function preparePlayback() {
  setSessionType(microphoneOpen() ? 'play-and-record' : 'playback');
}

/**
 * Pide el micrófono. Tiene que llamarse dentro del toque del usuario y antes de cualquier
 * otra espera: si no, Safari no llega a mostrar el permiso.
 */
export async function openMicrophone(constraints) {
  const devices = globalThis.navigator?.mediaDevices;
  if (!devices?.getUserMedia) {
    throw Object.assign(new Error('Este navegador no da acceso al micrófono.'), { name: 'NotSupportedError' });
  }
  setSessionType('play-and-record');
  try {
    const stream = await devices.getUserMedia(constraints);
    if (typeof stream?.getTracks === 'function') openStreams.add(stream);
    return stream;
  } catch (error) {
    preparePlayback();
    throw error;
  }
}

/** Para las pistas y devuelve el volumen normal a la música que siga sonando. */
export function closeMicrophone(stream) {
  stream?.getTracks?.().forEach(track => { try { track.stop(); } catch { /* ya parada */ } });
  openStreams.delete(stream);
  preparePlayback();
}

/**
 * Reanuda un AudioContext esperando como mucho `timeoutMs`. Si no lo consigue, lo vuelve a
 * intentar solo cuando cambia el estado y en el siguiente toque.
 * @returns {Promise<Function>} función para dejar de intentarlo
 */
export async function resumeAudio(context, { timeoutMs = 800 } = {}) {
  const nothing = () => {};
  if (!context || context.state === 'running' || context.state === 'closed') return nothing;
  const attempt = () => { try { return Promise.resolve(context.resume()).catch(nothing); } catch { return Promise.resolve(); } };
  let timer;
  await Promise.race([attempt(), new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); })]);
  clearTimeout(timer);
  if (context.state === 'running' || context.state === 'closed' || typeof document === 'undefined') return nothing;

  const release = () => {
    context.removeEventListener?.('statechange', retry);
    document.removeEventListener('pointerdown', retry);
  };
  const retry = () => {
    if (context.state === 'running' || context.state === 'closed') release();
    else attempt();
  };
  context.addEventListener?.('statechange', retry);
  document.addEventListener('pointerdown', retry, { passive: true });
  return release;
}

/** Una vez por página: cualquier toque prepara la sesión antes de que suene nada. */
export function installAudioSession() {
  if (typeof document === 'undefined' || !globalThis.navigator?.audioSession) return;
  document.addEventListener('pointerdown', preparePlayback, { capture: true, passive: true });
  document.addEventListener('keydown', preparePlayback, { capture: true, passive: true });
}

/**
 * Por qué no se ha abierto el micrófono y qué puede hacer quien canta. En iPhone, un
 * permiso denegado no se vuelve a pedir: hay que cambiarlo en los ajustes del sitio.
 */
export function describeMicrophoneProblem(error, nav = globalThis.navigator || {}) {
  const iPhone = /iPad|iPhone|iPod/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  if (error?.name === 'NotSupportedError' || !nav.mediaDevices?.getUserMedia) return 'Este navegador no da acceso al micrófono. Abre la app en Safari o Chrome.';
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return iPhone
      ? 'Micrófono bloqueado. En la barra de direcciones: Ajustes del sitio web › Micrófono › Permitir.'
      : 'Micrófono bloqueado. Permítelo en los ajustes de este sitio y vuelve a intentarlo.';
  }
  if (error?.name === 'NotFoundError') return 'No se encuentra ningún micrófono. Conecta uno y vuelve a intentarlo.';
  if (error?.name === 'NotReadableError' || error?.name === 'AbortError') return 'Otra app está usando el micrófono. Ciérrala y vuelve a intentarlo.';
  return 'No se ha podido abrir el micrófono. Vuelve a intentarlo.';
}
