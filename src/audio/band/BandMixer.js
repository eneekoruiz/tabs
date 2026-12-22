/**
 * @file BandMixer.js
 * @description La mesa de mezclas: un canal por músico con su ecualización y su sitio en el
 * estéreo, una sala común, la distorsión de las guitarras y el compresor final.
 */
import { seeded } from './BandArranger.js';

const LEVELS = { drums: 1.18, perc: .85, bass: .98, guitar: .42, crunchL: .15, crunchR: .15, keys: .34, pad: .33 };
const SEND = { drums: .1, perc: .16, bass: 0, guitar: .16, crunchL: .1, crunchR: .1, keys: .2, pad: .34 };

/** Respuesta de una sala: primeras reflexiones y una cola que pierde agudos al apagarse. */
export function roomImpulse(context, seconds = 1.7) {
  const rate = context.sampleRate; const length = Math.floor(rate * seconds); const buffer = context.createBuffer(2, length, rate);
  const rnd = seeded('sala');
  for (let c = 0; c < 2; c += 1) {
    const data = buffer.getChannelData(c); let low = 0; let slow = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / rate; const white = rnd.next() * 2 - 1;
      const cut = .08 + .5 * Math.exp(-t * 5); low += (white - low) * cut; slow += (low - slow) * .02;
      data[i] = t < .012 ? 0 : (low - slow) * Math.exp(-t * 6.9 / seconds) * (1 - Math.exp(-(t - .012) * 90));
    }
    for (let k = 0; k < 9; k += 1) { const at = Math.floor(rate * (.009 + rnd.next() * .06)); data[at] += (rnd.chance(.5) ? 1 : -1) * .5 * Math.exp(-at / rate * 22); }
    let energy = 0; for (let i = 0; i < length; i += 1) energy += data[i] * data[i];
    const scale = 1 / Math.sqrt(energy); for (let i = 0; i < length; i += 1) data[i] *= scale;
  }
  return buffer;
}

function driveCurve() {
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i += 1) { const x = i / 2048 - 1; const y = x + .12; curve[i] = Math.tanh(y * 3.4) * .82 + Math.tanh(y * 1.1) * .18 - .37; }
  return curve;
}

export class BandMixer {
  constructor(context, destination = context.destination) {
    this.context = context;
    this.nodes = [];
    const gain = value => { const node = context.createGain(); node.gain.value = value; this.nodes.push(node); return node; };
    const filter = (type, frequency, value = 0, q = .7) => { const node = context.createBiquadFilter(); node.type = type; node.frequency.value = frequency; node.Q.value = q; node.gain.value = value; this.nodes.push(node); return node; };
    const chain = (...nodes) => { nodes.reduce((a, b) => (a.connect(b), b)); return nodes; };

    this.volume = gain(1);
    this.master = gain(1);
    const glue = context.createDynamicsCompressor(); glue.threshold.value = -16; glue.knee.value = 10; glue.ratio.value = 2.4; glue.attack.value = .018; glue.release.value = .16;
    const limit = context.createDynamicsCompressor(); limit.threshold.value = -4; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = .001; limit.release.value = .08;
    this.voiceDip = filter('peaking', 2200, 0, .9);
    chain(this.master, this.voiceDip, glue, limit, gain(.92), this.volume, destination);
    this.nodes.push(glue, limit);

    const room = context.createConvolver(); room.normalize = false; room.buffer = roomImpulse(context);
    const wet = gain(.9); chain(room, filter('highpass', 220), wet, this.master); this.room = room; this.nodes.push(room);

    this.channels = {}; this.pans = new Map(); this.gains = {};
    for (const [name, level] of Object.entries(LEVELS)) {
      const input = gain(1); const fader = gain(level); let tail = input;
      const eq = {
        drums: [filter('lowshelf', 70, 1.5), filter('peaking', 380, -2, .8), filter('highshelf', 7500, 1.5)],
        perc: [filter('highpass', 400)],
        // Un punto de saturación: en el altavoz de un móvil, lo que se oye del bajo son sus armónicos.
        bass: [filter('highpass', 32), filter('lowshelf', 80, 4), filter('peaking', 240, -4, .7), this.warmth(), filter('peaking', 330, -5, .7), filter('peaking', 1300, 5, .7), filter('lowpass', 5200)],
        guitar: [filter('highpass', 150), filter('peaking', 225, -6.5, .7), filter('peaking', 560, -4, .7), filter('highshelf', 3000, 7)],
        keys: [filter('highpass', 70), filter('peaking', 330, -3, .7), filter('highshelf', 3000, 2.5)],
        pad: [filter('highpass', 170), filter('peaking', 300, -3, .8)],
      }[name] || this.amp(filter, gain);
      for (const node of eq) { tail.connect(node); tail = node; }
      tail.connect(fader);
      const out = name === 'crunchL' || name === 'crunchR' ? this.panner(name === 'crunchL' ? -.78 : .78) : null;
      if (out) { fader.connect(out); out.connect(this.master); this.nodes.push(out); } else fader.connect(this.master);
      if (SEND[name]) { const send = gain(SEND[name]); fader.connect(send); send.connect(room); }
      this.channels[name] = input; this.gains[name] = fader;
    }
  }

  /** Válvula suave para el bajo: deja el volumen como está y añade armónicos. */
  warmth() {
    const shaper = this.context.createWaveShaper(); const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i += 1) { const x = i / 1024 - 1; curve[i] = (Math.tanh(2 * (x + .06)) - Math.tanh(2 * .06)) / 1.6; }
    shaper.curve = curve; shaper.oversample = '2x'; this.nodes.push(shaper); return shaper;
  }

  /** Amplificador: aprieta los graves, satura la suma de las cuerdas y pasa por un altavoz de guitarra. */
  amp(filter, gain) {
    const shaper = this.context.createWaveShaper(); shaper.curve = driveCurve(); shaper.oversample = '4x'; this.nodes.push(shaper);
    return [filter('highpass', 110), filter('peaking', 750, 4, .7), gain(4.2), shaper, filter('highpass', 115), filter('peaking', 380, -5, .7), filter('peaking', 2700, 5, .8), filter('lowpass', 5200, 0, .8), filter('lowpass', 6400, 0, .6)];
  }

  panner(value) {
    if (this.context.createStereoPanner) { const node = this.context.createStereoPanner(); node.pan.value = value; return node; }
    const node = this.context.createPanner(); node.panningModel = 'equalpower'; node.setPosition(value, 0, 1 - Math.abs(value)); return node;
  }

  /**
   * Entrada de un canal. `pan` coloca al músico; `tone` (0 suave, 1 normal, 2 fuerte) quita brillo
   * a los golpes flojos, como pasa en el instrumento de verdad.
   */
  input(channel, { pan = 0, tone = 2 } = {}) {
    if (!pan && tone > 1) return this.channels[channel];
    const key = `${channel}/${pan}/${tone}`;
    if (!this.pans.has(key)) {
      let node = this.context.createGain(); this.nodes.push(node); const entry = node;
      if (tone < 2) { const soft = this.context.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = channel.startsWith('crunch') ? 700 : tone ? 6800 : 3400; soft.Q.value = .5; node.connect(soft); node = soft; this.nodes.push(soft); }
      if (pan) { const place = this.panner(pan); node.connect(place); node = place; this.nodes.push(place); }
      node.connect(this.channels[channel]); this.pans.set(key, entry);
    }
    return this.pans.get(key);
  }

  setLevel(channel, value, seconds = .03) { this.gains[channel]?.gain.setTargetAtTime(LEVELS[channel] * value, this.context.currentTime, seconds); }
  setVolume(value) { this.volume.gain.setTargetAtTime(value, this.context.currentTime, .02); }
  /** Hueco para la voz de quien canta. */
  setVoiceDip(on) { this.voiceDip.gain.setTargetAtTime(on ? -3.5 : 0, this.context.currentTime, .03); }
  dispose() { this.nodes.forEach(node => { try { node.disconnect(); } catch { /* ya suelto */ } }); this.pans.clear(); }
}
