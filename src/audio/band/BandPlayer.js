/**
 * @file BandPlayer.js
 * @description Toca en directo lo que escribe el arreglista. Cada nota se apunta en el reloj de
 * audio un poco antes de que suene, así el pulso no depende de lo ocupada que esté la pantalla, y
 * se puede cambiar de tempo, de tono, de estilo o de volumen sin parar la música.
 *
 * Las posiciones van en pulsos desde el principio de la canción.
 */
import { arrangeBand, BAND_CHANNELS } from './BandArranger.js';
import { BAND_STYLES } from './BandStyles.js';
import { BandKit, loadBandData } from './BandKit.js';
import { BandMixer } from './BandMixer.js';
import { BandVoices } from './BandVoices.js';
import { preparePlayback, resumeAudio } from '../AudioSession.js';

const TICK_MS = 60;
const AHEAD = .25;
// Con la página tapada, el navegador deja pasar un temporizador por segundo.
const AHEAD_HIDDEN = 1.8;
// Una nota que llega más tarde que esto ya no se toca: sonaría a tropiezo.
const LATE = .05;
const IDLE_MS = 5000;
// Los músicos se adelantan hasta esta fracción de pulso.
const PICKUP = .14;
const HELD = new Set(['strings', 'organ']);

/** El contexto de audio y los instrumentos, compartidos por toda la app: en un móvil la memoria no da para dos juegos. */
class BandRoom {
  constructor() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.context = new Ctx({ latencyHint: 'playback' });
    this.kit = null;
    this.users = new Set();
  }

  async open() {
    const data = await loadBandData();
    this.kit ||= new BandKit(this.context, data);
    return this;
  }

  /** Sin nadie tocando, el audio se duerme: con él despierto el móvil gasta batería en silencio. */
  busy(user) { clearTimeout(this.sleepTimer); this.users.add(user); }
  idle(user) {
    this.users.delete(user);
    clearTimeout(this.sleepTimer);
    if (!this.users.size) this.sleepTimer = setTimeout(() => { if (!this.users.size && this.context.state === 'running') this.context.suspend?.().catch?.(() => {}); }, IDLE_MS);
  }
}

let sharedRoom = null;
export function bandRoom() {
  if (!sharedRoom || sharedRoom.context.state === 'closed') sharedRoom = new BandRoom();
  return sharedRoom;
}

export class BandPlayer {
  /**
   * @param {{onTick?:Function, onEnded?:Function, onInterrupted?:Function, onProgress?:Function, openRoom?:Function}} hooks
   */
  constructor({ onTick = () => {}, onEnded = () => {}, onInterrupted = () => {}, onProgress = () => {}, openRoom = bandRoom } = {}) {
    Object.assign(this, { onTick, onEnded, onInterrupted, onProgress, openRoom });
    this.model = null;
    this.score = null;
    this.song = {};
    this.style = null;
    this.rate = 1;
    this.semitones = 0;
    this.volume = 1;
    this.voiceDip = false;
    this.levels = Object.fromEntries(BAND_CHANNELS.map(c => [c.id, 1]));
    this.playing = false;
    this.beat = 0;
    this.progress = 0;
    this.ticket = 0;
    this.turn = 0;
  }

  get beats() { return this.model ? this.model.bars.length * this.model.meter.beatsPerBar : 0; }
  get secondsPerBeat() { return 60 / (this.model?.tempo || 100) / this.rate; }
  get tuned() { return Boolean(this.score && this.room?.kit && this.instruments.every(name => this.room.kit.has(name))); }
  /** Los del arreglo y la batería del estilo, que también marca la entrada. */
  get instruments() { return this.score ? [...new Set([...this.score.instruments, BAND_STYLES[this.score.style].kit])] : []; }

  /** Pulso que se está oyendo. Es negativo mientras los palos marcan la entrada. */
  get position() {
    if (!this.playing) return this.beat;
    const { context } = this.room;
    const heard = context.currentTime - (context.outputLatency || context.baseLatency || 0);
    return Math.min(this.beats, this.fromBeat + (heard - this.startedAt) / this.secondsPerBeat);
  }

  /** Escribe el arreglo de una canción. No carga sonidos: eso lo hace `tune` o, si no, `play`. */
  async load(model, { song = {}, style = null } = {}) {
    const ticket = ++this.ticket;
    this.stop();
    Object.assign(this, { model, song, score: null, style, beat: 0, progress: 0 });
    const { patterns } = await loadBandData();
    if (ticket !== this.ticket) return false;
    this.arrange(patterns);
    return true;
  }

  /** El arreglo con el estilo pedido o, si no se pide ninguno, el que le va a la canción. */
  arrange(patterns) {
    if (this.score) return;
    this.score = arrangeBand(this.model, patterns, { style: this.style, song: this.song });
    this.style = this.score.style;
  }

  /** Trae los instrumentos que faltan. @returns {Promise<boolean>} */
  async tune() {
    const ticket = this.ticket;
    if (!this.score) {
      if (!this.model) return false;
      const { patterns } = await loadBandData();
      if (ticket !== this.ticket) return false;
      this.arrange(patterns);
    }
    const room = this.room ||= this.openRoom();
    if (!this.tuned) {
      await room.open();
      room.kit.trim(this.instruments);
      await room.kit.load(this.instruments, (done, total) => { if (ticket === this.ticket) { this.progress = total ? done / total : 1; this.onProgress(this.progress); } });
    }
    if (ticket !== this.ticket) return false;
    if (this.mixer?.context !== room.context) {
      this.mixer?.dispose();
      this.mixer = new BandMixer(room.context);
      this.voices = new BandVoices(room.context, room.kit, this.mixer);
      this.applyMix();
      this.watch(room.context);
    }
    return true;
  }

  /** Una llamada, Siri o la pantalla bloqueada paran el audio del iPhone: se pausa donde se estaba oyendo. */
  watch(context) {
    this.unwatch?.();
    const changed = () => { if (this.playing && context.state !== 'running') { this.pause(); this.onInterrupted(); } };
    context.addEventListener?.('statechange', changed);
    this.unwatch = () => context.removeEventListener?.('statechange', changed);
  }

  /** Dentro del toque, deja el audio despierto para poder tocar después de una espera. */
  wake() { const room = this.room ||= this.openRoom(); preparePlayback(); void resumeAudio(room.context); }

  /**
   * Hay que llamarla dentro del toque: Safari solo deja crear o despertar el audio ahí, y la carga
   * de los instrumentos viene después.
   * @returns {Promise<boolean>} si ha empezado a sonar
   */
  async play({ countIn = false } = {}) {
    if (this.playing) return true;
    if (!this.model) return false;
    const turn = ++this.turn;
    const room = this.room ||= this.openRoom();
    room.busy?.(this);
    preparePlayback();
    const waking = resumeAudio(room.context);
    try {
      if (!await this.tune() || turn !== this.turn) return false;
      await waking;
      if (room.context.state !== 'running') await resumeAudio(room.context);
      if (turn !== this.turn) return false;
      if (room.context.state !== 'running') throw Object.assign(new Error('El audio sigue bloqueado'), { name: 'NotAllowedError' });
      if (this.beat >= this.beats) this.beat = 0;
      this.begin(this.beat, { countIn });
      return true;
    } finally { if (!this.playing) room.idle?.(this); }
  }

  begin(beat, { countIn = false, lead = .08 } = {}) {
    const { context, kit } = this.room;
    clearInterval(this.timer);
    kit.rewind();
    this.fromBeat = beat;
    this.startedAt = context.currentTime + lead;
    const spb = this.secondsPerBeat;
    if (countIn) {
      const N = this.model.meter.beatsPerBar; const count = N < 3 ? N * 2 : N;
      for (let i = 0; i < count; i += 1) this.voices.play({ ch: 'drums', inst: BAND_STYLES[this.style].kit, p: 'stick', v: i % N ? 96 : 112 }, this.startedAt + i * spb, spb);
      this.startedAt += count * spb;
    }
    const { events } = this.score;
    let low = 0; let high = events.length;
    while (low < high) { const mid = (low + high) >> 1; if (events[mid].t < beat - PICKUP) low = mid + 1; else high = mid; }
    this.next = low;
    // Las notas largas que ya venían sonando entran con lo que les queda.
    for (let i = 0; i < low; i += 1) { const e = events[i]; if (HELD.has(e.inst) && e.t + (e.len || 0) > beat + .3) this.voices.play({ ...e, len: e.t + e.len - beat }, this.startedAt, spb, this.shift(e)); }
    this.endsAt = this.startedAt + (this.score.beats - beat) * spb + this.score.tail;
    this.playing = true;
    this.timer = setInterval(() => this.schedule(), TICK_MS);
    this.schedule();
  }

  /** Semitonos que se mueve cada instrumento: la batería no cambia y el resto nunca se va más de media octava. */
  shift(event) { return event.p !== undefined ? 0 : ((this.semitones + 6) % 12 + 12) % 12 - 6; }

  schedule() {
    if (!this.playing) return;
    const { context } = this.room; const { events } = this.score;
    const now = context.currentTime; const spb = this.secondsPerBeat;
    const until = now + (globalThis.document?.hidden ? AHEAD_HIDDEN : AHEAD);
    while (this.next < events.length) {
      const event = events[this.next];
      const when = this.startedAt + (event.t - this.fromBeat) * spb + event.d;
      if (when > until) break;
      this.next += 1;
      if (when >= now - LATE) this.voices.play(event, Math.max(when, now), spb, this.shift(event));
      else if (HELD.has(event.inst) && when + event.len * spb > now + .3) this.voices.play({ ...event, len: event.len - (now - when) / spb }, now, spb, this.shift(event));
    }
    if (now >= this.endsAt) { this.stop(); this.beat = 0; this.onEnded(); return; }
    this.onTick();
  }

  pause() {
    if (this.playing) this.beat = Math.max(0, Math.min(this.beats, this.position));
    this.stop();
  }

  stop() {
    this.turn += 1;
    clearInterval(this.timer);
    if (this.playing) { this.playing = false; this.voices.silence(); }
    this.room?.idle?.(this);
  }

  seek(beat) {
    const target = Math.max(0, Math.min(this.beats, Number(beat) || 0));
    if (!this.playing) { this.beat = target; return; }
    this.voices.silence(); this.begin(target);
  }

  /**
   * Hace un cambio con la música en marcha: sigue en el mismo sitio con lo nuevo. `clean` calla lo
   * que suena (otro tono, otra banda); si no, se deja apagar solo.
   */
  change(apply, { clean = true } = {}) {
    if (!this.playing) { apply(); return; }
    const lead = .07; const at = this.room.context.currentTime + lead;
    const beat = Math.max(0, Math.min(this.beats, this.fromBeat + (at - this.startedAt) / this.secondsPerBeat));
    if (clean) this.voices.silence(.05); else this.voices.cutAfter(at);
    apply();
    this.begin(beat, { lead });
  }

  setRate(rate) {
    const next = Math.max(.4, Math.min(2.5, Number(rate) || 1));
    if (next === this.rate) return;
    this.change(() => { this.rate = next; }, { clean: false });
  }

  setTranspose(semitones) {
    const next = Math.round(Number(semitones) || 0);
    if (next === this.semitones) return;
    this.change(() => { this.semitones = next; });
  }

  /** Cambia de estilo sin parar: la banda de antes sigue hasta que la nueva está afinada. */
  async setStyle(style) {
    if (!BAND_STYLES[style] || style === this.style || !this.model) return false;
    const ticket = ++this.ticket;
    const { patterns } = await loadBandData();
    if (ticket !== this.ticket) return false;
    const score = arrangeBand(this.model, patterns, { style, song: this.song });
    if (this.playing) {
      const names = [...new Set([...score.instruments, BAND_STYLES[style].kit])];
      await this.room.kit.load(names, (done, total) => { if (ticket === this.ticket) this.onProgress(total ? done / total : 1); });
      if (ticket !== this.ticket) return false;
    }
    this.change(() => { this.score = score; this.style = style; });
    return true;
  }

  setLevel(id, value) {
    const channel = BAND_CHANNELS.find(c => c.id === id); if (!channel) return;
    this.levels[id] = Math.max(0, Math.min(1.5, Number(value) || 0));
    channel.of.forEach(name => this.mixer?.setLevel(name, this.levels[id]));
  }

  setVolume(value) { this.volume = Math.max(0, Math.min(1, Number(value) || 0)); this.mixer?.setVolume(this.volume); }
  setVoiceDip(on) { this.voiceDip = Boolean(on); this.mixer?.setVoiceDip(this.voiceDip); }
  applyMix() { for (const channel of BAND_CHANNELS) channel.of.forEach(name => this.mixer.setLevel(name, this.levels[channel.id], .001)); this.mixer.setVolume(this.volume); this.mixer.setVoiceDip(this.voiceDip); }

  destroy() {
    this.ticket += 1;
    this.stop();
    this.unwatch?.();
    this.mixer?.dispose();
    this.mixer = this.voices = null;
    this.onTick = this.onEnded = this.onInterrupted = this.onProgress = () => {};
  }
}
