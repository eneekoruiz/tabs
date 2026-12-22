/**
 * @file VoiceRemover.js
 * @description Quita la voz a una canción en el propio dispositivo, sin subirla a ningún sitio. La
 * parte en trozos de 12 segundos que se pisan un poco, los reparte entre uno o dos hilos y va
 * guardando la música en MP3 según sale. Devuelve también la voz sola, para saber cuándo y qué se
 * canta.
 *
 * La red es Spleeter, de Deezer; cómo está hecha, en scripts/voice.
 */

const RATE = 44100;
const HOP = 1024;
const SPAN = 512 * HOP;
const OVERLAP = 64 * HOP;
const STEP = SPAN - OVERLAP;
const PAD = 2048;
/** La voz sola sale con una de cada cuatro muestras. */
export const VOICE_RATE = RATE / 4;
export const MAX_MINUTES = 12;

const ASSETS = new URL('../../../assets/voice/', import.meta.url);
const WORKER = new URL('./voice-worker.js', import.meta.url);
// Un módulo de siete instrucciones que solo es válido si el navegador sabe hacer cuentas de cuatro en cuatro.
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

let supported;
/** Safari 16.4 o posterior, y cualquier Chrome, Edge o Firefox desde 2021. */
export function canRemoveVoice() {
  if (supported === undefined) {
    try { supported = typeof Worker === 'function' && typeof OfflineAudioContext === 'function' && WebAssembly.validate(SIMD); } catch { supported = false; }
  }
  return supported;
}

/** Los fallos que puede entender quien usa la app llevan su explicación en `message`. */
const problem = (message, name = 'VoiceError') => Object.assign(new Error(message), { name });
const aborted = () => new DOMException('Cancelado', 'AbortError');

/** Un hilo que contesta a cada mensaje. */
class Thread {
  constructor(createWorker) {
    this.worker = createWorker();
    this.waiting = new Map();
    this.next = 0;
    this.worker.onmessage = ({ data }) => {
      const { id, error, ...result } = data;
      const { resolve, reject } = this.waiting.get(id) || {};
      this.waiting.delete(id);
      if (error) reject?.(Object.assign(new Error(error.message), { name: error.name })); else resolve?.(result);
    };
    this.worker.onerror = event => { event.preventDefault?.(); this.fail(new Error(event.message || 'El hilo se ha parado')); };
  }
  ask(message, transfer = []) {
    return new Promise((resolve, reject) => {
      if (!this.worker) { reject(aborted()); return; }
      const id = ++this.next;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ ...message, id }, transfer);
    });
  }
  fail(error) { for (const { reject } of this.waiting.values()) reject(error); this.waiting.clear(); }
  end() { this.worker?.terminate(); this.worker = null; this.fail(aborted()); }
}

/** Baja lo que hace falta. Con el service worker ya está en el dispositivo y no tarda nada. */
async function loadAssets(fetchFile, signal, onLoad) {
  const names = ['voice.wasm', 'voice.bin', 'mp3.wasm'];
  try {
    const answers = await Promise.all(names.map(async name => {
      const answer = await fetchFile(new URL(name, ASSETS), { signal });
      if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
      return answer;
    }));
    const [wasm, bin, mp3] = answers;
    const total = Number(bin.headers.get('content-length')) || 0;
    const reader = total && !bin.headers.get('content-encoding') ? bin.body?.getReader?.() : null;
    let weights;
    if (reader) {
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); size += value.length;
        onLoad(Math.min(1, size / total));
      }
      weights = await new Blob(chunks).arrayBuffer();
    } else weights = await bin.arrayBuffer();
    return { wasm: await wasm.arrayBuffer(), weights, mp3: await mp3.arrayBuffer() };
  } catch (error) {
    if (signal?.aborted) throw aborted();
    throw problem('Para quitar la voz la primera vez hace falta conexión. Conéctate e inténtalo otra vez.', 'NetworkError');
  }
}

async function decodeSong(blob) {
  let audio;
  try { audio = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await blob.arrayBuffer()); }
  catch { throw problem('No se puede leer este archivo. Prueba con un MP3, M4A o WAV; las canciones compradas o de una suscripción pueden ir protegidas.'); }
  return audio;
}

const clamp = value => (value > 32767 ? 32767 : value < -32768 ? -32768 : value);

/**
 * @param {Blob} blob la canción, en cualquier formato que lea el navegador
 * @param {{signal?:AbortSignal, onProgress?:(state:{phase:'load'|'open'|'work'|'save',done:number,secondsLeft:number|null})=>void}} [options]
 * @returns {Promise<{blob:Blob, seconds:number, voice:Float32Array}>} música en MP3 y voz sola, en mono a 11.025 Hz
 */
export async function removeVoice(blob, {
  signal, onProgress = () => {}, threads = (globalThis.navigator?.hardwareConcurrency || 2) >= 4 ? 2 : 1,
  fetchFile = (...args) => fetch(...args), decode = decodeSong, createWorker = () => new Worker(WORKER),
} = {}) {
  const check = () => { if (signal?.aborted) throw aborted(); };
  const tell = (phase, done = 0, secondsLeft = null) => { if (!signal?.aborted) onProgress({ phase, done, secondsLeft }); };
  const open = [];
  const stop = () => open.splice(0).forEach(thread => thread.end());
  const start = async setup => {
    const thread = new Thread(createWorker);
    open.push(thread);
    await thread.ask(setup);
    return thread;
  };
  check();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    tell('load');
    const assets = await loadAssets(fetchFile, signal, done => tell('load', done));
    check();
    tell('open');
    const song = await decode(blob);
    check();
    const frames = song.length;
    if (frames < RATE) throw problem('El archivo dura menos de un segundo.');
    if (frames > MAX_MINUTES * 60 * RATE) throw problem(`La canción dura más de ${MAX_MINUTES} minutos. Prueba con una más corta.`);
    const sides = [song.getChannelData(0), song.getChannelData(Math.min(1, song.numberOfChannels - 1))];
    const count = Math.max(1, Math.ceil((frames - OVERLAP) / STEP));

    const mp3 = await start({ role: 'mp3', wasm: assets.mp3, rate: RATE, frames });
    // Compilado una sola vez para todos los hilos: si no, cada uno tarda lo suyo en coger velocidad.
    const wasm = await WebAssembly.compile(assets.wasm);
    const voiceSetup = () => ({ role: 'voice', wasm, weights: assets.weights });
    const workers = [await start(voiceSetup())];
    // Si el dispositivo no puede con un segundo hilo, se sigue con uno.
    if (threads > 1 && count > 2) { try { workers.push(await start(voiceSetup())); } catch { check(); } }
    assets.weights = null;
    check();

    // Con un pie en cada trozo: lo que sale en desorden espera a que llegue el anterior.
    const voice = new Float32Array(Math.ceil(frames / 4));
    const waiting = new Map();
    let tail = null, written = 0, encoding = Promise.resolve();
    const join = index => {
      const { music, voice: sung } = waiting.get(index);
      waiting.delete(index);
      const from = index * STEP;
      if (tail) for (let i = 0; i < tail.length; i++) music[i] = clamp(music[i] + tail[i]);
      const last = index === count - 1;
      tail = last ? null : music.slice(STEP * 2);
      const pcm = music.slice(0, (last ? frames - from : STEP) * 2);
      encoding = Promise.all([encoding, mp3.ask({ pcm, end: last }, [pcm.buffer])]).then(([, result]) => result);
      encoding.catch(() => {});
      for (let i = 0, at = from / 4; i < sung.length && at < voice.length; i++, at++) voice[at] += sung[i];
      written += 1;
    };

    let next = 0, began = 0;
    const piece = (side, from) => {
      const part = new Float32Array(SPAN + 2 * PAD);
      const start = from - PAD;
      part.set(side.subarray(Math.max(0, start), Math.min(frames, start + part.length)), Math.max(0, -start));
      return part;
    };
    const run = async thread => {
      while (next < count) {
        const index = next++;
        const [left, right] = sides.map(side => piece(side, index * STEP));
        const result = await thread.ask({ left, right, first: index === 0, final: index === count - 1 }, [left.buffer, right.buffer]);
        check();
        waiting.set(index, result);
        while (waiting.has(written)) join(written);
        const ready = written + waiting.size;
        // Los primeros trozos van más lentos (el navegador aún está calentando): no se cuentan.
        if (!began && ready >= workers.length) began = { at: performance.now(), ready };
        const pace = began && ready > began.ready ? (performance.now() - began.at) / (ready - began.ready) : null;
        tell('work', ready / count, pace ? pace * (count - ready) / 1000 : null);
      }
    };
    tell('work');
    await Promise.all(workers.map(run));
    tell('save', 1);
    const { file } = await encoding;
    check();
    if (!file?.byteLength) throw new Error('El codificador no ha devuelto nada');
    return { blob: new Blob([file], { type: 'audio/mpeg' }), seconds: frames / RATE, voice };
  } catch (error) {
    if (signal?.aborted) throw aborted();
    if (error instanceof RangeError || /memory/i.test(error?.message || '')) throw problem('El dispositivo se ha quedado sin memoria. Cierra otras aplicaciones y vuelve a intentarlo.');
    if (error?.name === 'VoiceError' || error?.name === 'NetworkError') throw error;
    throw problem('No se ha podido quitar la voz. Vuelve a intentarlo.');
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
  }
}
