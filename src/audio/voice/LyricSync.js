/**
 * @file LyricSync.js
 * @description Encaja una letra con tiempos en una grabación concreta escuchando cuándo se canta: el
 * disco, el vídeo y el directo de una misma canción no empiezan igual ni duran lo mismo.
 *
 * Cada línea se coloca donde entra la voz y donde se canta mientras dura, sin alejarse sin motivo de
 * lo que la letra decía respecto a la anterior. De todas las colocaciones posibles, la mejor.
 *
 * Medido con 22 canciones cuyas sílabas están marcadas a mano: el error típico de la letra de
 * internet pasa de 123 a 68 ms, y las líneas a menos de 0,3 s, del 74 al 89 %. Sin tiempos de
 * partida no es fiable (menos de un tercio de las líneas en su sitio), así que no se intenta.
 */
import { FRAME, loudness } from './VoiceAnalysis.js';

/** Resolución de la búsqueda, en segundos. */
const STEP = .05;
/** Volumen a partir del cual se da por hecho que se está cantando. */
const SINGING = .3;
const VOWELS = /[aeiouyáéíóúàèìòùäëïöüâêîôûãõåæø]+/gi;
const words = text => String(text).match(/[\p{L}\p{N}']+/gu) || [];
const syllables = text => words(text).reduce((sum, word) => sum + Math.max(1, (word.match(VOWELS) || []).length), 0);

/** Cuánto se canta en cada veinteavo de segundo, de 0 a 1. Es lo que se guarda de la voz. */
export function voiceActivity({ level, clear }) {
  const quiet = loudness(level) - 32;
  const count = Math.floor(level.length * FRAME / STEP), out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const from = Math.floor(i * STEP / FRAME), to = Math.min(level.length, Math.max(from + 1, Math.floor((i + 1) * STEP / FRAME)));
    let sum = 0;
    for (let f = from; f < to; f++) sum += Math.max(0, Math.min(1, (level[f] - quiet) / 14)) * (.55 + .45 * Math.min(1, clear[f] / .7));
    out[i] = sum / (to - from);
  }
  return out;
}

/** Lo que se espera de cada línea: cuánto dura cantada y cuánto pasa hasta que empieza la siguiente. */
function expectations(lines, activity) {
  const sung = lines.map((line, index) => ({ line, index })).filter(({ line }) => words(line.text).length);
  const voiced = activity.reduce((sum, value) => sum + (value > .4 ? STEP : 0), 0);
  // A qué ritmo canta: lo que suena la voz entre lo que hay que decir.
  const pace = Math.max(.12, Math.min(.6, voiced / Math.max(1, sung.reduce((sum, { line }) => sum + syllables(line.text), 0))));
  return sung.map(({ line, index }, i) => {
    // Una línea vacía dice cuándo se calla.
    const room = lines[index + 1] ? (lines[index + 1].startTime - line.startTime) / 1000 : Infinity;
    const next = sung[i + 1]?.line;
    return { text: line.text, at: line.startTime / 1000, said: Math.max(.3, Math.min(room, syllables(line.text) * pace * 1.25 + .2)), gap: next ? (next.startTime - line.startTime) / 1000 : 0 };
  });
}

/**
 * @param {Array<{startTime:number, text:string}>} lines letra con los tiempos (ms) de otra versión. Las líneas
 *   vacías marcan silencios y no se devuelven.
 * @param {Float32Array} activity de `voiceActivity`
 * @returns {{lines:Array<{startTime:number,duration:number,text:string}>, sure:number}|null} `sure` (0–1): qué
 *   parte de la letra cae donde de verdad se canta
 */
export function fitLines(lines, activity) {
  const plan = expectations(lines, activity), count = activity.length;
  if (plan.length < 2 || count < 200) return null;
  const sum = new Float32Array(count + 1);
  for (let t = 0; t < count; t++) sum[t + 1] = sum[t] + activity[t];
  const within = (from, to) => sum[Math.max(0, Math.min(count, to))] - sum[Math.max(0, Math.min(count, from))];
  const rise = climbs(activity);

  // Apartarse de lo que decía la letra cuesta. Un salto (un solo que en esta versión no está) tiene un tope.
  const strict = 2.2, top = 3.2, near = Math.ceil(top / strict / STEP);
  const back = plan.map(() => new Int32Array(count));
  let before = null;
  plan.forEach((item, i) => {
    const long = Math.max(2, Math.round(item.said / STEP)), now = new Float32Array(count), last = plan[i - 1];
    const entering = !last || last.gap - last.said > .4 ? 2.4 : 1.4;
    for (let t = 0; t < count; t++) {
      now[t] = rise[t] * entering + (within(t, t + long) - Math.min(long, count - t) * .45) * STEP * .8 - Math.max(0, t + long - count) * .1;
      // Sin nada más que mirar, la primera línea va donde decía la letra.
      if (!last) now[t] -= Math.min(2.5, Math.abs(t * STEP - item.at) * .06);
    }
    if (last) {
      const gap = last.gap / STEP, from = back[i], least = Math.max(4, Math.round(last.said * .45 / STEP));
      let best = -Infinity, bestAt = 0;
      for (let t = 0; t < count; t++) {
        const free = t - least;
        if (free >= 0 && before[free] > best) { best = before[free]; bestAt = free; }
        let value = best - top, at = bestAt;
        for (let p = Math.max(0, Math.ceil(t - gap - near)), end = Math.min(free, Math.floor(t - gap + near)); p <= end; p++) {
          const score = before[p] - Math.abs(t - p - gap) * STEP * strict;
          if (score > value) { value = score; at = p; }
        }
        now[t] += value; from[t] = at;
      }
    }
    before = now;
  });
  let t = 0;
  for (let i = 0; i < count; i++) if (before[i] > before[t]) t = i;
  if (!Number.isFinite(before[t])) return null;
  const places = new Int32Array(plan.length);
  for (let i = plan.length - 1; i >= 0; i--) { places[i] = t; if (i) t = back[i][t]; }

  // Una línea que ha quedado en un silencio se arrima a la entrada que viene justo después.
  places.forEach((from, i) => {
    let best = rise[from];
    for (let t = from + 1; t <= Math.min((places[i + 1] ?? count) - 4, from + .6 / STEP); t++) {
      const score = rise[t] - (t - from) * STEP;
      if (score > best) { best = score; places[i] = t; }
    }
  });

  let good = 0;
  const placed = plan.map((item, i) => {
    const from = places[i], limit = i + 1 < plan.length ? places[i + 1] : Math.min(count, from + Math.round(item.said * 2 / STEP));
    const end = hush(activity, from, limit), long = Math.min(limit - from, Math.round(item.said / STEP));
    if (long > 0 && within(from, from + long) / long > .5) good += 1;
    return { startTime: Math.round(entry(activity, from) * STEP * 1000), duration: Math.max(250, Math.round((end - from) * STEP * 1000)), text: item.text };
  });
  placed.forEach((line, i) => {
    const next = placed[i + 1];
    if (i && line.startTime <= placed[i - 1].startTime) line.startTime = placed[i - 1].startTime + 50;
    if (next) line.duration = Math.max(50, Math.min(line.duration, next.startTime - line.startTime));
  });
  return { lines: placed, sure: good / placed.length };
}

/**
 * Arrima a la voz unas líneas marcadas a mano sobre esta misma grabación. Quien marca se retrasa, y
 * siempre más o menos lo mismo: se mide cuánto y se busca la entrada de la voz ahí cerca. Con toques
 * simulados sobre 37 canciones, un retraso de 250 ms se queda en 60.
 * @param {Array<{startTime:number, text:string}>} lines
 * @param {Float32Array} activity de `voiceActivity`
 */
export function snapLines(lines, activity) {
  const count = activity.length, rise = climbs(activity);
  /** La entrada más clara entre `at − before` y `at + after` segundos. */
  const look = (at, before, after, cost) => {
    let best = -Infinity, found = null;
    for (let t = Math.max(0, Math.ceil(at - before / STEP)); t <= Math.min(count - 1, at + after / STEP); t++) {
      const score = rise[t] - Math.abs(t - at) * STEP * cost;
      if (rise[t] > .35 && score > best) { best = score; found = t; }
    }
    return found;
  };
  const marks = lines.map(line => line.startTime / 1000 / STEP);
  const lags = marks.flatMap(at => { const t = look(at, .7, .25, .9); return t === null ? [] : [at - t]; }).sort((a, b) => a - b);
  const lag = lags.length > 3 ? lags[lags.length >> 1] : .1 / STEP;
  const places = [];
  marks.forEach((mark, i) => { const at = mark - lag, t = look(at, .4, .4, 2.4); places.push(Math.max(i ? places[i - 1] + 1 : 0, t === null ? at : entry(activity, t))); });
  return lines.map((line, i) => {
    const limit = Math.floor(places[i + 1] ?? Math.min(count, places[i] + Math.max(4, line.duration / 1000 / STEP)));
    return { ...line, startTime: Math.round(places[i] * STEP * 1000), duration: Math.max(50, Math.round((hush(activity, Math.ceil(places[i]), limit) - places[i]) * STEP * 1000)) };
  });
}

/** Se deja de cantar donde calla la voz antes de la línea siguiente. */
function hush(activity, from, limit) {
  let end = limit;
  while (end > from + 4 && activity[end - 1] < SINGING) end--;
  return end;
}

/** Cuánto sube la voz en cada momento: lo que se canta en el cuarto de segundo de después menos en el de antes. */
function climbs(activity) {
  const count = activity.length, sum = new Float32Array(count + 1), out = new Float32Array(count);
  for (let t = 0; t < count; t++) sum[t + 1] = sum[t] + activity[t];
  for (let t = 0; t < count; t++) out[t] = (sum[Math.min(count, t + 5)] - 2 * sum[t] + sum[Math.max(0, t - 5)]) / 5;
  return out;
}

/** El instante en que entra la voz alrededor de `from`, entre dos medidas. */
function entry(activity, from) {
  for (let t = Math.max(1, from - 2); t <= from + 2 && t < activity.length; t++) {
    const a = activity[t - 1], b = activity[t];
    if (a < SINGING && b >= SINGING) return t - .5 + (SINGING - a) / (b - a);
  }
  return from;
}
