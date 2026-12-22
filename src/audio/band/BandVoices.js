/**
 * @file BandVoices.js
 * @description Pone en el reloj de audio cada nota de la banda: elige la grabación, la fuerza, el
 * final y quién la corta. Lo usan igual el reproductor y el volcado a archivo de las pruebas.
 */
// Cuánto tarda en apagarse cada instrumento cuando se suelta la nota (segundos).
const RELEASE = { bass: .035, bassrock: .03, steel: .045, strat: .035, nylon: .04, ukulele: .04, crunch: .025, piano: .09, strings: .22, organ: .035 };
const NOTE_LEVEL = { bass: 1, bassrock: .9, steel: 1, strat: .92, nylon: 1.05, ukulele: 1, crunch: 1, piano: 1, strings: .95, organ: .5 };
const CUTS = { closed: 'hat', pedal: 'hat', loose: 'hat', half: 'hat', open: 'hat' };

/** Fuerza → ganancia. Las tomas de guitarra guardan decibelios reales: 2,2 pasos por dB, algo comprimidos. */
export function noteGain(event) {
  const level = (NOTE_LEVEL[event.inst] ?? 1) * (event.g ?? 1);
  if (event.ch === 'guitar') return level * Math.pow(10, ((event.v - 88) / 2.2) * .55 / 20);
  if (event.ch === 'bass') return level * Math.pow(event.v / 100, 1.1);
  if (event.ch.startsWith('crunch')) return level * Math.pow(event.v / 100, 1.2) * (event.mute ? .8 : 1);
  if (event.inst === 'piano') return level * Math.pow(event.v / 90, 1.5);
  return level * Math.pow(event.v / 80, 1.2);
}

export class BandVoices {
  constructor(context, kit, mixer) {
    Object.assign(this, { context, kit, mixer });
    this.active = new Map();
    this.sounding = new Set();
  }

  /**
   * @param {object} event nota del arreglista
   * @param {number} when segundo del reloj de audio
   * @param {number} secondsPerBeat
   */
  play(event, when, secondsPerBeat, semitones = 0) {
    const drum = event.p !== undefined;
    const sample = drum ? this.kit.hit(event.inst, event.p, event.v)
      : this.kit.note(event.inst, event.n + semitones, event.v, { part: event.part ?? null, seat: event.seat || 0, string: event.s ?? null });
    if (!sample) return null;
    const { context } = this;
    const source = context.createBufferSource(); source.buffer = sample.buffer; source.playbackRate.value = sample.rate;
    const gain = context.createGain(); const level = drum ? sample.gain * (event.soft ? .62 : 1) : noteGain(event);
    const natural = sample.loop ? Infinity : sample.duration / sample.rate;
    const release = drum ? .03 : RELEASE[event.inst] ?? .05;
    const length = event.len === undefined ? natural : Math.min(natural, Math.max(.03, event.len * secondsPerBeat));
    if (event.inst === 'strings') { gain.gain.setValueAtTime(0, when); gain.gain.linearRampToValueAtTime(level, when + .16); } else gain.gain.setValueAtTime(level, when);
    // Palma en las cuerdas: la nota se apaga sola en una décima.
    if (event.mute) gain.gain.setTargetAtTime(0, when + .02, .07);
    const tone = drum ? 2 : event.ch.startsWith('crunch') ? (event.mute ? 0 : 2) : event.ch === 'guitar' ? (event.v < 66 ? 0 : event.v < 84 ? 1 : 2) : 2;
    source.connect(gain); gain.connect(this.mixer.input(event.ch, { pan: event.pan || 0, tone }));
    if (sample.loop) { source.loop = true; [source.loopStart, source.loopEnd] = sample.loop; source.start(when, sample.offset); } else source.start(when, sample.offset, sample.duration);
    const voice = { source, gain, when, level, end: Infinity, key: drum ? CUTS[event.p] && `${event.inst}/${CUTS[event.p]}` : event.k && `${event.inst}/${event.k}` };
    if (voice.key) { const before = this.active.get(voice.key); if (before && before.end > when) this.stop(before, when, drum ? .018 : Math.min(release, .02)); this.active.set(voice.key, voice); }
    if (length < natural) this.stop(voice, when + length, release);
    this.sounding.add(voice);
    source.onended = () => { this.sounding.delete(voice); if (this.active.get(voice.key) === voice) this.active.delete(voice.key); source.disconnect(); gain.disconnect(); };
    return voice;
  }

  stop(voice, when, release = .04) {
    if (when >= voice.end) return;
    voice.end = when;
    try { voice.gain.gain.cancelScheduledValues(when); } catch { /* sin valores */ }
    voice.gain.gain.setTargetAtTime(0, when, release);
    try { voice.source.stop(when + release * 7); } catch { /* ya parada */ }
  }

  /** Quita lo que aún no ha empezado y apaga las notas tenidas; lo demás se extingue solo. */
  cutAfter(time) {
    for (const voice of this.sounding) {
      if (voice.when >= time) { this.drop(voice); this.sounding.delete(voice); if (this.active.get(voice.key) === voice) this.active.delete(voice.key); }
      else if (voice.source.loop) { voice.end = Infinity; this.stop(voice, time, .06); }
    }
  }

  drop(voice) { try { voice.source.stop(); } catch { /* sin empezar */ } voice.source.disconnect(); voice.gain.disconnect(); }

  /** Calla todo lo que suena y lo que estaba por sonar. */
  silence(release = .02) {
    const now = this.context.currentTime;
    for (const voice of this.sounding) {
      if (voice.when > now + .005) { this.drop(voice); continue; }
      voice.end = Infinity; this.stop(voice, now, release);
    }
    this.sounding.clear(); this.active.clear();
  }
}
