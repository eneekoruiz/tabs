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
 *
 * Y una cuarta, solo en las apps de la pantalla de inicio: iOS olvida el permiso del micrófono al cerrar la app y,
 * con ella abierta, vuelve a preguntar si hace más de un minuto que no se usa (errores 215884 y 327237 de WebKit).
 * Por eso ahí el micrófono no se suelta del todo entre canción y canción: se queda callado, sin que nadie lo oiga, y
 * se suelta al salir de la app, al rato de no usarlo o en cuanto hace falta sonar sin él.
 */

const openStreams = new Set();
const ALLOWED_KEY = 'tc_mic_allowed';
/** Cuánto se guarda callado el micrófono en una app de la pantalla de inicio. */
const KEEP_MS = 5 * 60_000;
/** El que está callado, a la espera: `{ stream, key, timer }`. */
let resting = null;

const isHomeScreenApp = () => globalThis.navigator?.standalone === true;
const remember = value => { try { localStorage.setItem(ALLOWED_KEY, value); } catch { /* modo privado: se vuelve a preguntar */ } };

/** Lo que se sabe del permiso del micrófono en este dispositivo. */
export const microphone = {
  get answer() { try { return localStorage.getItem(ALLOWED_KEY); } catch { return null; } },
  /** Ya se dio permiso alguna vez: se puede abrir sin explicar para qué es. */
  get isAllowed() { return this.answer === 'yes'; },
  get isDenied() { return this.answer === 'no'; },
  get isSupported() { return Boolean(globalThis.navigator?.mediaDevices?.getUserMedia); },
  /** En estas apps, iOS lo pregunta en cada arranque diga lo que diga la app. */
  get asksEveryLaunch() { return isHomeScreenApp(); },
  /** Pide el permiso sin usar todavía el micrófono. */
  async ask() { const stream = await openMicrophone({ audio: VOICE }); closeMicrophone(stream); return true; },
};
/** Para cantar: que no se oiga a sí misma la música del altavoz. */
export const VOICE = Object.freeze({ echoCancellation: true, autoGainControl: true, noiseSuppression: true, latency: 0 });

function dropResting() {
  if (!resting) return;
  const { stream, timer } = resting; resting = null; clearTimeout(timer);
  stream.getTracks().forEach(track => { try { track.stop(); } catch { /* ya parada */ } });
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') dropResting(); });

function setSessionType(type) {
  try {
    const session = globalThis.navigator?.audioSession;
    if (session && session.type !== type) session.type = type;
  } catch { /* API reciente: si el navegador la rechaza, se sigue como siempre */ }
}

export function isMicrophoneOpen() {
  for (const stream of openStreams) {
    if (stream.getTracks().every(track => track.readyState === 'ended')) openStreams.delete(stream);
  }
  return openStreams.size > 0;
}

/** Deja la sesión lista para que se oiga la música, también con el móvil en silencio. */
export function preparePlayback() {
  const isOpen = isMicrophoneOpen();
  // Con el micrófono a la espera, el iPhone suena más bajo y peor: si nadie lo usa, la música va primero.
  if (!isOpen) dropResting();
  setSessionType(isOpen ? 'play-and-record' : 'playback');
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
  const key = JSON.stringify(constraints); const kept = resting; resting = null; clearTimeout(kept?.timer);
  if (kept && kept.key === key && kept.stream.getAudioTracks().every(track => track.readyState === 'live')) {
    kept.stream.getTracks().forEach(track => { track.enabled = true; }); openStreams.add(kept.stream); keys.set(kept.stream, key);
    return kept.stream;
  }
  try {
    // Con otro que ya está abierto iOS no pregunta: el que esperaba se suelta después de tener el nuevo.
    const stream = await devices.getUserMedia(constraints);
    if (typeof stream?.getTracks === 'function') { openStreams.add(stream); keys.set(stream, key); }
    remember('yes');
    return stream;
  } catch (error) {
    if (error?.name === 'NotAllowedError') remember('no');
    preparePlayback();
    throw error;
  } finally { kept?.stream.getTracks().forEach(track => track.stop()); }
}
/** Con qué se pidió cada uno: uno callado solo vale para lo mismo. */
const keys = new WeakMap();

/** Suelta el micrófono y devuelve el volumen normal a la música que siga sonando. */
export function closeMicrophone(stream) {
  const isLast = openStreams.delete(stream) && !isMicrophoneOpen();
  if (isLast && isHomeScreenApp() && document.visibilityState === 'visible' && stream.getAudioTracks().some(track => track.readyState === 'live')) {
    dropResting(); stream.getTracks().forEach(track => { track.enabled = false; });
    resting = { stream, key: keys.get(stream), timer: setTimeout(dropResting, KEEP_MS) };
    return;
  }
  stream?.getTracks?.().forEach(track => { try { track.stop(); } catch { /* ya parada */ } });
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
  // Un toque cualquiera no suelta el micrófono que espera: eso lo hace la música cuando arranca.
  const touched = () => { if (!resting) preparePlayback(); };
  document.addEventListener('pointerdown', touched, { capture: true, passive: true });
  document.addEventListener('keydown', touched, { capture: true, passive: true });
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
