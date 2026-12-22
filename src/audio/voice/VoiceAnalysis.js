/**
 * @file VoiceAnalysis.js
 * @description Lo que se puede saber de una canción escuchando su voz sola: cuándo se canta y qué
 * notas. Con eso la letra entra a tiempo en la grabación de cada uno y se puede puntuar cualquier
 * canción, no solo las que traen las notas escritas.
 *
 * Recibe la voz en mono a 11.025 Hz (la da VoiceRemover) y solo hace cuentas: sin DOM ni red.
 */

const RATE = 11025;
const WINDOW = 512;
const SIZE = 1024;
const HOP = 128;
/** Segundos entre una medida y la siguiente. */
export const FRAME = HOP / RATE;
const LOW_HZ = 70;
const HIGH_HZ = 1000;
const SHORTEST = Math.floor(RATE / HIGH_HZ);
const LONGEST = Math.ceil(RATE / LOW_HZ);
const midiOf = hz => 69 + 12 * Math.log2(hz / 440);

/** Transformada rápida de Fourier de 1.024 puntos, en el sitio. */
const [COS, SIN, SWAP] = (() => {
  const cos = new Float32Array(SIZE / 2), sin = new Float32Array(SIZE / 2), swap = new Uint16Array(SIZE);
  for (let i = 0; i < SIZE / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / SIZE); sin[i] = Math.sin(2 * Math.PI * i / SIZE); }
  for (let i = 0, bits = Math.log2(SIZE); i < SIZE; i++) for (let b = 0; b < bits; b++) if (i >> b & 1) swap[i] |= 1 << (bits - 1 - b);
  return [cos, sin, swap];
})();
function fourier(re, im) {
  for (let i = 0; i < SIZE; i++) {
    const j = SWAP[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let half = 1; half < SIZE; half *= 2) {
    const step = SIZE / (half * 2);
    for (let from = 0; from < SIZE; from += half * 2) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * step], s = SIN[k * step], a = from + k, b = a + half;
        const x = re[b] * c + im[b] * s, y = im[b] * c - re[b] * s;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
}

const CANDIDATES = 4;

/**
 * Escucha la voz de principio a fin. Va por partes, para no dejar la pantalla parada mientras tanto.
 * @returns {Promise<{level:Float32Array, pitch:Float32Array, clear:Float32Array}>} por medida: volumen
 *   en dB, nota (MIDI con decimales; 0 si no hay) y lo claro que está que es una nota (0–1)
 */
export async function listen(voice, { rest = () => new Promise(resolve => setTimeout(resolve)), signal } = {}) {
  const count = Math.max(0, Math.floor((voice.length - WINDOW) / HOP) + 1);
  const level = new Float32Array(count), pitch = new Float32Array(count), clear = new Float32Array(count);
  const notes = new Float32Array(count * CANDIDATES), trust = new Float32Array(count * CANDIDATES);
  const re = new Float32Array(SIZE), im = new Float32Array(SIZE), nsdf = new Float32Array(LONGEST + 2);
  let pause = performance.now() + 12;
  for (let frame = 0; frame < count; frame++) {
    if ((frame & 15) === 0 && performance.now() > pause) {
      await rest();
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      pause = performance.now() + 12;
    }
    const at = frame * HOP;
    let energy = 0;
    for (let i = 0; i < WINDOW; i++) { const x = voice[at + i]; re[i] = x; energy += x * x; }
    level[frame] = 10 * Math.log10(energy / WINDOW + 1e-10);
    if (level[frame] < -62) continue;
    // Parecido de la voz consigo misma un poco después: lo que tarda en repetirse es la nota.
    re.fill(0, WINDOW); im.fill(0);
    fourier(re, im);
    for (let i = 0; i < SIZE; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
    fourier(re, im);
    let m = 2 * energy;
    for (let lag = 0; lag <= LONGEST + 1; lag++) {
      nsdf[lag] = m > 0 ? 2 * re[lag] / SIZE / m : 0;
      m -= voice[at + lag] ** 2 + voice[at + WINDOW - 1 - lag] ** 2;
    }
    const base = frame * CANDIDATES;
    let found = 0, lag = 1;
    while (lag < SHORTEST && nsdf[lag] > 0) lag++;
    for (lag = Math.max(lag, SHORTEST); lag <= LONGEST; lag++) {
      const y = nsdf[lag];
      if (y < .4 || y < nsdf[lag - 1] || y <= nsdf[lag + 1]) continue;
      const a = nsdf[lag - 1], b = nsdf[lag + 1], bend = a - 2 * y + b, shift = bend ? (a - b) / (2 * bend) : 0;
      const top = y - (a - b) * shift / 4;
      // Los múltiplos de la nota también se repiten: a igualdad, la más aguda.
      const value = top - .015 * Math.log2(lag / SHORTEST);
      let place = found < CANDIDATES ? found++ : -1;
      if (place < 0) { place = 0; for (let c = 1; c < CANDIDATES; c++) if (trust[base + c] < trust[base + place]) place = c; if (trust[base + place] >= value) continue; }
      notes[base + place] = midiOf(RATE / (lag + shift)); trust[base + place] = value;
    }
  }
  follow(count, notes, trust, pitch, clear);
  return { level, pitch, clear };
}

/** De las notas posibles de cada momento, el camino más creíble: una voz no salta de octava y vuelve. */
function follow(count, notes, trust, pitch, clear) {
  const from = new Int8Array(count * CANDIDATES);
  let cost = new Float32Array(CANDIDATES), next = new Float32Array(CANDIDATES);
  for (let frame = 0; frame < count; frame++) {
    const base = frame * CANDIDATES, before = base - CANDIDATES;
    for (let c = 0; c < CANDIDATES; c++) {
      const here = trust[base + c] ? (1 - trust[base + c]) * 2 : c ? Infinity : 0;
      if (!frame) { next[c] = here; continue; }
      let best = Infinity;
      for (let p = 0; p < CANDIDATES; p++) {
        const jump = trust[base + c] && trust[before + p] ? Math.min(1.2, Math.abs(notes[base + c] - notes[before + p]) * .12) : 0;
        const total = cost[p] + jump;
        if (total < best) { best = total; from[base + c] = p; }
      }
      next[c] = best + here;
    }
    [cost, next] = [next, cost];
  }
  let c = 0;
  for (let i = 1; i < CANDIDATES; i++) if (cost[i] < cost[c]) c = i;
  for (let frame = count - 1; frame >= 0; frame--) {
    const at = frame * CANDIDATES + c;
    pitch[frame] = trust[at] ? notes[at] : 0; clear[frame] = Math.max(0, Math.min(1, trust[at]));
    c = from[at];
  }
}

/** El volumen al que canta esa voz cuando canta fuerte: lo demás se mide contra él. */
export function loudness(level) {
  const sorted = Float32Array.from(level).sort();
  return sorted.length ? sorted[Math.floor(sorted.length * .95)] : -100;
}

const LOWEST = 28, HIGHEST = 90, STATES = HIGHEST - LOWEST + 1, SILENCE = STATES;
const share = (value, from, to) => Math.max(0, Math.min(1, (value - from) / (to - from)));

/**
 * Notas cantadas, en el formato de las melodías de la app. Cada momento es una nota o un silencio, y
 * cambiar tiene un coste: así un vibrato o un desliz no se convierten en notas sueltas.
 *
 * Medido con 37 canciones que traen sus notas escritas a mano: cubre el 93 % de lo que se canta,
 * acierta la nota el 90 % (medio tono arriba o abajo, en cualquier octava) y le sobra un 7 %.
 * @returns {Array<{startTime:number, duration:number, midi:number, text:string}>} en milisegundos
 */
export function sungNotes({ level, pitch, clear }) {
  const CHANGE = 3, SHORTEST_MS = 90, count = level.length;
  if (!count) return [];
  const floor = loudness(level) - 27;
  // Cuánto hay que fiarse de cada medida: en una consonante o con la voz rota, poco.
  const trust = clear.map((value, frame) => (level[frame] > floor && pitch[frame] > 0 ? share(value, .3, .75) : -1));
  const from = new Uint8Array(count * (STATES + 1));
  let cost = new Float32Array(STATES + 1), next = new Float32Array(STATES + 1);
  for (let frame = 0; frame < count; frame++) {
    let best = 0;
    for (let s = 1; s <= STATES; s++) if (cost[s] < cost[best]) best = s;
    const leave = cost[best] + CHANGE, row = frame * (STATES + 1), sure = trust[frame];
    for (let s = 0; s <= STATES; s++) {
      const stay = cost[s] <= leave;
      from[row + s] = stay ? s : best;
      let here = s === SILENCE ? 0 : 1.1;
      if (sure >= 0) {
        const off = pitch[frame] - s - LOWEST;
        here = (s === SILENCE ? 1.1 : Math.min(2.2, off * off * .9)) * sure + .5 * (1 - sure);
      }
      next[s] = (stay ? cost[s] : leave) + here;
    }
    [cost, next] = [next, cost];
  }
  let state = 0;
  for (let s = 1; s <= STATES; s++) if (cost[s] < cost[state]) state = s;
  const path = new Uint8Array(count);
  for (let frame = count - 1; frame >= 0; frame--) { path[frame] = state; state = from[frame * (STATES + 1) + state]; }

  const notes = [], middle = WINDOW / 2 / RATE * 1000;
  for (let start = 0, end; start < count; start = end) {
    end = start + 1;
    while (end < count && path[end] === path[start]) end++;
    const midi = path[start] + LOWEST, duration = Math.round((end - start) * FRAME * 1000);
    if (path[start] === SILENCE || duration < SHORTEST_MS) continue;
    let clean = 0;
    for (let frame = start; frame < end; frame++) if (trust[frame] > 0 && Math.abs(pitch[frame] - midi) < .6) clean += trust[frame];
    if (clean / (end - start) < .3) continue;
    notes.push({ startTime: Math.round(start * FRAME * 1000 + middle), duration, midi, text: '' });
  }
  return notes;
}

/** Fuera de la letra no se puntúa: ahí suelen sonar coros, adornos o un instrumento que parece voz. */
export function notesWithin(notes, lines, { before = 500, after = 700 } = {}) {
  if (!lines?.length) return notes;
  let i = 0;
  return notes.filter(note => {
    while (i + 1 < lines.length && lines[i + 1].startTime - before <= note.startTime) i += 1;
    return note.startTime >= lines[i].startTime - before && note.startTime < lines[i].startTime + lines[i].duration + after;
  });
}
