// Web Audio de mentira para las pruebas sin navegador: apunta cuándo empieza cada sonido y deja
// mover el reloj a mano.
import fs from 'node:fs/promises';

export class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'running';
    this.outputLatency = 0;
    this.starts = [];
    this.listeners = {};
    this.destination = this.node();
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn); }
  setState(state) { this.state = state; for (const fn of this.listeners.statechange || []) fn(); }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
  async close() { this.state = 'closed'; }
  param(value = 0) {
    const same = () => param;
    const param = { value, setValueAtTime: same, linearRampToValueAtTime: same, exponentialRampToValueAtTime: same, cancelScheduledValues: same, setTargetAtTime(v) { param.value = v; return param; } };
    return param;
  }
  node(extra = {}) {
    const param = v => this.param(v);
    return {
      gain: param(1), frequency: param(440), Q: param(1), pan: param(0), playbackRate: param(1), delayTime: param(0),
      threshold: param(0), knee: param(0), ratio: param(1), attack: param(0), release: param(0),
      connect(target) { return target || this; }, disconnect() {}, ...extra,
    };
  }
  createGain() { return this.node(); }
  createDynamicsCompressor() { return this.node(); }
  createBiquadFilter() { return this.node(); }
  createConvolver() { return this.node(); }
  createWaveShaper() { return this.node(); }
  createStereoPanner() { return this.node(); }
  createBufferSource() {
    const { starts } = this;
    return this.node({ start(at = 0) { this.sound = { at, rate: this.playbackRate.value, tag: this.buffer?.tag, stopped: null }; starts.push(this.sound); }, stop(at = 0) { if (this.sound) this.sound.stopped = at; } });
  }
  createBuffer(channels, length) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { duration: length / this.sampleRate, length, numberOfChannels: channels, getChannelData: c => data[c] }; }
}

/** Instrumentos de mentira: cada nota lleva escrito qué es. `gate` deja la carga a medias hasta que se quiera. */
export function fakeRoom({ gate = null } = {}) {
  const context = new FakeAudioContext(); const loaded = new Set(); const asked = [];
  const sample = (tag, rate = 1) => ({ buffer: { tag }, offset: 0, duration: 4, rate, gain: 1 });
  return {
    context, asked, users: new Set(),
    kit: {
      has: name => loaded.has(name), trim() {}, rewind() {},
      async load(names, onProgress = () => {}) { asked.push(...names.filter(n => !loaded.has(n))); if (gate) await gate(names); names.forEach((name, i) => { loaded.add(name); onProgress(i + 1, names.length); }); },
      hit: (instrument, piece) => sample(`${instrument}/${piece}`),
      note: (instrument, midi) => sample(instrument, 2 ** ((midi - 60) / 12)),
    },
    async open() { return this; }, busy(user) { this.users.add(user); }, idle(user) { this.users.delete(user); },
  };
}

/** Los temporizadores no corren solos: la prueba llama a schedule() cuando toca. */
export function freezeTimers(t) {
  const real = [globalThis.setInterval, globalThis.clearInterval];
  globalThis.setInterval = () => 1; globalThis.clearInterval = () => {};
  t.after(() => { [globalThis.setInterval, globalThis.clearInterval] = real; });
}

/** Deja que fetch lea del disco los archivos de la app. */
export function serveFiles() {
  globalThis.fetch = async url => { const body = await fs.readFile(new URL(url)); return { ok: true, json: async () => JSON.parse(body), arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) }; };
}

export const memoryStore = (record = undefined) => ({
  get: async () => record, put: async (_, value) => { record = structuredClone(value); },
  updateSettings: async (_, value) => { record = { ...record, ...structuredClone(value) }; }, close() {}, read: () => record,
});
