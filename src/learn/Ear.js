/**
 * @file Ear.js
 * @description El oído del profesor: reconoce por el micrófono las teclas que se tocan en un piano de verdad.
 *
 * No intenta transcribir lo que oiga: sabe qué notas tocan ahora y comprueba si acaban de empezar a sonar. Así
 * distingue acordes enteros con un micrófono de móvil. Lo que suena y no se esperaba solo se da por fallo cuando
 * es una nota clara y sola. Todo se analiza en el dispositivo.
 */
import { PitchDetector } from '../../assets/vendor/pitchy/4.1.0/pitchy.js';
import { closeMicrophone, openMicrophone, resumeAudio } from '../audio/AudioSession.js';

/** Muestras que se miran cada vez: unas 170 ms, lo justo para separar las notas graves. */
export const WINDOW = 8192;
const EVERY_MS = 30;
/** Cuánto se tarda en reconocer una nota desde que suena: se le resta al tiempo para juzgar el ritmo. */
export const DELAY = .06;
const LOW = 33; const HIGH = 98;
const LOOK_BACK = 6;
const frequencyOf = midi => 440 * 2 ** ((midi - 69) / 12);

/** Transformada de Fourier de una señal real; devuelve las magnitudes. */
export class Spectrum {
  constructor(size) {
    this.size = size; this.re = new Float64Array(size); this.im = new Float64Array(size); this.out = new Float32Array(size / 2);
    this.hann = Float64Array.from({ length: size }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / size));
    this.cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos(2 * Math.PI * i / size)); this.sin = Float64Array.from({ length: size / 2 }, (_, i) => Math.sin(2 * Math.PI * i / size));
    const bits = Math.log2(size); this.order = Uint32Array.from({ length: size }, (_, i) => { let r = 0; for (let b = 0; b < bits; b += 1) if (i & (1 << b)) r |= 1 << (bits - 1 - b); return r; });
  }

  of(samples) {
    const { size, re, im, cos, sin, order, hann, out } = this;
    for (let i = 0; i < size; i += 1) { re[order[i]] = samples[i] * hann[i]; im[i] = 0; }
    for (let half = 1; half < size; half *= 2) {
      const step = size / half / 2;
      for (let start = 0; start < size; start += half * 2) for (let k = 0; k < half; k += 1) {
        const a = start + k; const b = a + half; const c = cos[k * step]; const s = -sin[k * step];
        const x = re[b] * c - im[b] * s; const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
    for (let i = 0; i < size / 2; i += 1) out[i] = Math.hypot(re[i], im[i]) * 4 / size;
    return out;
  }
}

/** Lo que se oye en cada momento y qué notas acaban de empezar. No toca el micrófono: se le dan las muestras. */
export class NoteListener {
  constructor(sampleRate, size = WINDOW) {
    this.rate = sampleRate; this.size = size; this.spectrum = new Spectrum(size); this.bin = sampleRate / size;
    this.past = []; this.quiet = new Map(); this.lone = null; this.frame = 0;
  }

  /** La magnitud más alta cerca de una frecuencia. */
  peak(magnitudes, frequency, cents = 40) {
    const spread = Math.max(this.bin * .75, frequency * (2 ** (cents / 1200) - 1));
    const from = Math.max(1, Math.round((frequency - spread) / this.bin)); const to = Math.min(magnitudes.length - 2, Math.round((frequency + spread) / this.bin));
    let top = 0; for (let i = from; i <= to; i += 1) if (magnitudes[i] > top) top = magnitudes[i];
    return top;
  }

  /** Cuánto suena una nota: sus primeros armónicos. En las graves el primero casi no llega al micrófono de un móvil. */
  strength(magnitudes, midi) {
    const first = frequencyOf(midi); const parts = [1, 2, 3, 4].map(k => (first * k < this.rate * .45 ? this.peak(magnitudes, first * k * Math.sqrt(1 + .0004 * k * k)) : 0));
    return { parts, total: midi < 52 ? parts[0] * .6 + parts[1] + parts[2] * .8 + parts[3] * .5 : parts[0] + parts[1] * .5 + parts[2] * .25 };
  }

  /**
   * @param {Float32Array} samples las últimas `size` muestras @param {number[]} expected las notas que se esperan
   * @returns {{heard: number[], wrong: number|null, level: number}}
   */
  listen(samples, expected = []) {
    this.frame += 1;
    let power = 0; for (let i = samples.length - 2048; i < samples.length; i += 1) power += samples[i] * samples[i];
    const level = Math.sqrt(power / 2048); const magnitudes = this.spectrum.of(samples);
    const now = new Float32Array(HIGH + 13); const firsts = new Float32Array(HIGH + 13); let loudest = 0;
    for (let midi = LOW - 12; midi <= HIGH + 12; midi += 1) { const { parts, total } = this.strength(magnitudes, midi); now[midi] = total; firsts[midi] = midi < 52 ? Math.max(parts[0], parts[1], parts[2]) : parts[0]; if (total > loudest) loudest = total; }
    // Lo más flojo que ha sonado cada nota hace un momento: si ahora suena bastante más, se acaba de tocar.
    const before = midi => this.past.reduce((least, frame) => Math.min(least, frame[midi]), Infinity);
    const rise = midi => (this.past.length ? now[midi] / Math.max(before(midi), .0004) : 0);
    this.floor = this.floor === undefined ? loudest : loudest < this.floor ? loudest : this.floor * 1.004;
    const loudEnough = level > .003 && loudest > Math.max(.002, this.floor * 1.5);
    const heard = []; let wrong = null;
    if (loudEnough && this.past.length >= 2) {
      for (const midi of expected) {
        if (midi < LOW || midi > HIGH || this.frame < (this.quiet.get(midi) || 0)) continue;
        if (rise(midi) > 1.7 && firsts[midi] > loudest * .07 && this.isTop(now, midi) && !this.isOvertone(magnitudes, midi, expected)) { heard.push(midi); this.quiet.set(midi, this.frame + LOOK_BACK + 3); }
      }
      wrong = heard.length ? null : this.stranger(magnitudes, now, rise, expected);
      if (heard.length) this.lone = null;
    } else this.lone = null;
    this.past.push(now); if (this.past.length > LOOK_BACK) this.past.shift();
    return { heard, wrong, level };
  }

  /** Suena más que las teclas de al lado: si no, es una de ellas. */
  isTop(now, midi) { return now[midi] >= now[midi - 1] * 1.05 && now[midi] >= now[midi + 1] * 1.05; }

  /** ¿Es solo un armónico de una nota más grave que nadie esperaba? Entonces entre medias también suena algo. */
  isOvertone(magnitudes, midi, expected) {
    const own = this.peak(magnitudes, frequencyOf(midi));
    for (const [interval, others] of [[12, [.5, 1.5]], [19, [1 / 3, 2 / 3]], [24, [.25, .5, .75]]]) {
      if (expected.some(note => note === midi - interval) || midi - interval < 28) continue;
      if (others.every(ratio => { const f = frequencyOf(midi) * ratio; return expected.some(note => Math.abs(12 * Math.log2(f / frequencyOf(note))) < .6) ? false : this.peak(magnitudes, f, 30) > own * .35; })) return true;
    }
    return false;
  }

  /** Una nota clara, recién tocada y que no tiene que ver con las que tocan. Tiene que durar dos miradas. */
  stranger(magnitudes, now, rise, expected) {
    let best = 0; let most = 0;
    for (let midi = 40; midi <= 91; midi += 1) {
      if (!this.isTop(now, midi)) continue;
      const parts = [1, 2, 3, 4, 5].map(k => this.peak(magnitudes, frequencyOf(midi) * k, 30));
      // Media geométrica con sus armónicos: una octava por debajo de la buena se queda sin la mitad.
      const score = (parts[0] + .5 * parts[1] + .33 * parts[2]) * Math.sqrt(Math.min(1, parts[0] * 6 / Math.max(...parts)));
      if (score > most) { most = score; best = midi; }
    }
    const isRelated = expected.some(note => [12, 19, 24, 28, 31, 36].includes(Math.abs(best - note)) || (best - note) % 12 === 0);
    if (!best || isRelated || rise(best) < 2.2 || this.frame < (this.quiet.get(best) || 0)) { this.lone = null; return null; }
    if (this.lone?.midi !== best) { this.lone = { midi: best, count: 1 }; return null; }
    this.lone.count += 1; if (this.lone.count < 2) return null;
    this.quiet.set(best, this.frame + 9); this.lone = null;
    return best;
  }
}

const RISE = 1.5;
/** Los acordes de una guitarra o un ukelele: cuándo se da un golpe y a cuál de los de la canción suena. */
export class ChordListener {
  constructor(sampleRate, size = WINDOW) { this.rate = sampleRate; this.size = size; this.spectrum = new Spectrum(size); this.loud = []; this.frame = 0; this.struck = null; this.ready = 0; }

  /** Cuánto suena cada una de las doce notas, sin importar la octava. */
  chroma(samples) {
    const magnitudes = this.spectrum.of(samples); const found = new Float32Array(12); const bin = this.rate / this.size;
    for (let i = Math.ceil(75 / bin); i * bin < 1300; i += 1) {
      const here = magnitudes[i]; if (here <= magnitudes[i - 1] || here < magnitudes[i + 1]) continue;
      // El pico de verdad está entre dos casillas: en las graves, medio semitono son menos de una.
      const [a, b, c] = [magnitudes[i - 1], here, magnitudes[i + 1]].map(value => Math.log(value + 1e-9)); const shift = (a - c) / (2 * (a - 2 * b + c)) || 0;
      const midi = 69 + 12 * Math.log2((i + shift) * bin / 440); const near = Math.round(midi);
      found[(near + 120) % 12] += Math.sqrt(here) * Math.max(0, 1 - Math.abs(midi - near) * 2) / (1 + (i * bin / 600) ** 2);
    }
    const most = Math.max(...found, 1e-9); return found.map(value => value / most);
  }

  /** Lo que se parece lo que suena a un acorde: sus notas, altas, y las demás, calladas. */
  static fit(chroma, pitches) {
    const own = new Set(pitches.map(pitch => pitch % 12)); let inside = 0; let outside = 0;
    chroma.forEach((value, pitch) => { if (own.has(pitch)) inside += value; else outside += value; });
    return inside / own.size - outside / (12 - own.size) * 1.6;
  }

  /**
   * @param {Float32Array} samples @param {Array<{id: number, pitches: number[]}>} chords los de la canción @param {number[]} expected
   * @returns {{strum: number|null, level: number}} `strum`, el acorde al que suena el golpe que se acaba de dar
   */
  listen(samples, chords, expected = []) {
    this.frame += 1;
    // Un golpe se nota en los agudos: el chasquido de la púa o de la uña. Las graves, al apagarse, suben y bajan solas.
    const recent = 1440; let power = 0; let snap = 0;
    for (let i = samples.length - recent; i < samples.length; i += 1) { const edge = samples[i] - 1.6 * samples[i - 1] + .7 * samples[i - 2]; power += samples[i] * samples[i]; snap += edge * edge; }
    const level = Math.sqrt(power / recent); const now = Math.sqrt(snap / recent); const least = this.loud.length ? Math.max(1e-6, Math.min(...this.loud)) : now; this.loud.push(now); if (this.loud.length > 3) this.loud.shift();
    this.top = Math.max(now, (this.top || 0) * .985);
    if (!this.struck && this.frame > this.ready && level > .005 && now > least * RISE && now > this.top * .25) this.struck = this.frame;
    // Se espera a que suene el acorde entero: el rasgueo tarda, y al principio aún se oye el de antes.
    if (!this.struck || this.frame < this.struck + 4) return { strum: null, level };
    this.struck = null; this.ready = this.frame + 1;
    const chroma = this.chroma(samples.subarray(samples.length - WINDOW)); const scores = chords.map(({ id, pitches }) => [id, ChordListener.fit(chroma, pitches)]).sort((a, b) => b[1] - a[1]);
    const [best, most] = scores[0] || []; if (best === undefined || most < .22) return { strum: null, level };
    const wanted = scores.find(([id, score]) => expected.includes(id) && score > most - .16 && score > .22);
    return { strum: wanted ? wanted[0] : best, level };
  }
}

const constraints = { audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } };

/** El micrófono abierto y escuchando. De qué esté pendiente depende de lo que se aprende. */
class OpenEar {
  constructor(options) { Object.assign(this, options); }

  get isOpen() { return Boolean(this.stream); }

  /** Hay que llamarlo dentro del toque. @param {AudioContext} context */
  async open(context) {
    const turn = this.turn = (this.turn || 0) + 1;
    const stream = await openMicrophone(constraints);
    if (turn !== this.turn) { closeMicrophone(stream); return false; }
    this.stream = stream; await resumeAudio(context);
    if (turn !== this.turn) return false;
    this.source = context.createMediaStreamSource(stream); this.analyser = context.createAnalyser(); this.analyser.fftSize = this.window || WINDOW;
    this.source.connect(this.analyser); this.begin(context.sampleRate);
    const samples = new Float32Array(this.analyser.fftSize);
    this.timer = setInterval(() => { if (this.isDeaf) return; this.analyser.getFloatTimeDomainData(samples); this.hear(samples); }, EVERY_MS);
    return true;
  }

  close() {
    this.turn = (this.turn || 0) + 1; clearInterval(this.timer); this.source?.disconnect();
    if (this.stream) closeMicrophone(this.stream);
    this.stream = null; this.source = null; this.analyser = null;
  }
}

/** Opciones: `expected()`, las notas que se esperan; `onNote(midi)`; `onWrong(midi)`. */
export class PianoEar extends OpenEar {
  begin(rate) { this.listener = new NoteListener(rate); }
  hear(samples) { const { heard, wrong } = this.listener.listen(samples, this.expected()); heard.forEach(midi => this.onNote(midi)); if (wrong !== null) this.onWrong(wrong); }
}

/** Opciones: `expected()`, `onNote(acorde)` y `chords`. */
export class StrumEar extends OpenEar {
  begin(rate) { this.listener = new ChordListener(rate); }
  hear(samples) { const { strum } = this.listener.listen(samples, this.chords, this.expected()); if (strum !== null) this.onNote(strum); }
}
/** Lo que tarda en saberse a qué acorde suena un golpe. */
export const STRUM_DELAY = .16;

/** Opciones: `onVoice(semitonos | null)`, a cada mirada. */
export class VoiceEar extends OpenEar {
  get window() { return 2048; }
  begin(rate) { this.rate = rate; this.detector = PitchDetector.forFloat32Array(2048); this.detector.minVolumeDecibels = -45; this.recent = []; }
  hear(samples) {
    const [frequency, clarity] = this.detector.findPitch(samples, this.rate); const isVoice = clarity > .86 && frequency > 70 && frequency < 1100;
    // La mediana de tres quita los saltos de octava sueltos.
    this.recent.push(isVoice ? 69 + 12 * Math.log2(frequency / 440) : null); if (this.recent.length > 3) this.recent.shift();
    const sung = this.recent.filter(value => value !== null).sort((a, b) => a - b); this.onVoice(sung.length > 1 ? sung[sung.length >> 1] : null);
  }
}
