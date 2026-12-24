/** Los instrumentos grabados de la banda, para tocar desde la pantalla, oír un ejemplo o llevar el acompañamiento. */
import { BandKit, loadBandData } from '../audio/band/BandKit.js';
import { toolAudio } from '../audio/ToolAudio.js';

export class LearnSound {
  constructor() { this.voices = new Set(); this.kit = null; }

  /** Dentro del toque: Safari solo deja sonar lo que empieza en uno. */
  wake() { this.context = toolAudio(); return this.context; }

  /** Las grabaciones se bajan una vez. Sin ellas se puede tocar igual, con un sonido más simple. */
  async load(names = ['piano']) {
    this.making ||= loadBandData().then(data => new BandKit(this.context, data)).catch(error => { this.making = null; throw error; });
    const kit = await this.making; await kit.load(names); this.kit = kit;
  }

  /** @param {number} midi @param {{length?: number, velocity?: number}} [options] @returns {() => void} la suelta */
  note(midi, { length = 0, velocity = 84, instrument = 'piano', after = 0 } = {}) {
    const { context } = this; if (!context) return () => {};
    const now = context.currentTime + after; const gain = context.createGain(); gain.connect(context.destination);
    const loud = (velocity / 100) ** 1.4; const zone = this.kit?.note(instrument, midi, velocity); let source;
    if (zone) {
      source = context.createBufferSource(); source.buffer = zone.buffer; source.playbackRate.value = zone.rate;
      gain.gain.setValueAtTime(loud * .9, now); source.connect(gain); source.start(now, zone.offset, zone.duration);
    } else {
      source = context.createOscillator(); source.type = 'triangle'; source.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(loud * .3, now + .006); gain.gain.exponentialRampToValueAtTime(.001, now + 1.6);
      source.connect(gain); source.start(now); source.stop(now + 1.7);
    }
    const voice = { source, gain }; this.voices.add(voice); source.onended = () => { this.voices.delete(voice); gain.disconnect(); };
    const release = (at = Math.max(now, context.currentTime)) => { try { gain.gain.setTargetAtTime(0, at, .09); source.stop(at + .6); } catch { /* ya había terminado */ } };
    if (length) release(now + length);
    return () => release();
  }

  /** Un rasgueo: las cuerdas, una detrás de otra, hacia abajo o hacia arriba. */
  strum(pitches, { length = 1.2, stroke = 'D', velocity = 84, instrument = 'steel' } = {}) {
    (stroke === 'U' ? [...pitches].reverse().slice(0, 4) : pitches).forEach((midi, i) => this.note(midi, { length, velocity: stroke === 'U' ? velocity - 14 : velocity, instrument, after: i * .011 }));
  }

  click(isStrong) {
    const { context } = this; if (!context) return;
    const now = context.currentTime; const tone = context.createOscillator(); const gain = context.createGain();
    tone.frequency.value = isStrong ? 2400 : 1800; gain.gain.setValueAtTime(isStrong ? .16 : .1, now); gain.gain.exponentialRampToValueAtTime(.0005, now + .03);
    tone.connect(gain).connect(context.destination); tone.start(now); tone.stop(now + .04);
  }

  hush() { for (const { source, gain } of this.voices) try { gain.gain.setTargetAtTime(0, this.context.currentTime, .03); source.stop(this.context.currentTime + .2); } catch { /* ya había terminado */ } this.voices.clear(); }
}

export const learnSound = new LearnSound();
