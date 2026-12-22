/**
 * @file BandKit.js
 * @description Los instrumentos de la banda: grabaciones reales nota a nota, un archivo por
 * instrumento (assets/band). Carga solo los que la canción necesita y dice qué trozo suena en
 * cada golpe.
 */
const BASE = new URL('../../../assets/band/', import.meta.url);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

let dataPromise = null;
/** Índice de instrumentos y tomas de los músicos. Se pide una vez por página. */
export function loadBandData() {
  dataPromise ||= Promise.all(['kit.json', 'patterns.json'].map(async name => {
    const response = await fetch(new URL(name, BASE));
    if (!response.ok) throw new Error('No se han podido cargar los instrumentos.');
    return response.json();
  })).then(([kit, patterns]) => ({ kit, patterns })).catch(error => { dataPromise = null; throw error; });
  return dataPromise;
}

/** Direcciones de los archivos de unos instrumentos, para guardarlos sin conexión. */
export const bandFileUrls = (kit, instruments = Object.keys(kit.instruments)) => ['kit.json', 'patterns.json', ...instruments.map(name => kit.instruments[name].file)].map(file => new URL(file, BASE).href);

// Fuerza (dB a fuerza 100) y curva de cada pieza de la batería: un charles varía menos que una caja.
const CURVE = { kick: 1.35, snare: 1.7, stick: 1.2, closed: 1.35, loose: 1.2, half: 1.2, open: 1.1, pedal: 1, ride: 1.25, bell: 1, crash: 1.1, tom1: 1.4, tom2: 1.4, tom3: 1.4, shakerD: 1.3, shakerU: 1.3, tamb: 1.4 };
// Intensidades grabadas: a partir de qué fuerza se usa cada capa.
const LAYERS = { 5: [42, 66, 88, 108], 4: [50, 74, 98], 3: [58, 92], 2: [78] };

export class BandKit {
  constructor(context, { kit, patterns }) {
    this.context = context;
    this.kit = kit;
    this.patterns = patterns;
    this.buffers = new Map();
    this.loading = new Map();
    this.turn = new Map();
    this.jitter = 0;
  }

  has(name) { return this.buffers.has(name); }

  /** @param {string[]} names @param {(done:number,total:number)=>void} onProgress en bytes */
  async load(names, onProgress = () => {}) {
    const wanted = names.filter(name => this.kit.instruments[name]);
    const total = wanted.reduce((sum, name) => sum + this.kit.instruments[name].bytes, 0);
    let done = 0;
    await Promise.all(wanted.map(async name => { await this.loadOne(name); done += this.kit.instruments[name].bytes; onProgress(done, total); }));
  }

  /** Suelta los instrumentos que la canción no usa cuando entre todos ocupan demasiado. */
  trim(keep, limitBytes = 130e6) {
    const size = name => { const { buffer } = this.buffers.get(name); return buffer.length * buffer.numberOfChannels * 4; };
    const pending = keep.filter(name => !this.has(name)).reduce((sum, name) => { const info = this.kit.instruments[name]; return sum + (info ? info.seconds * info.channels * this.context.sampleRate * 4 : 0); }, 0);
    let total = pending + [...this.buffers.keys()].reduce((sum, name) => sum + size(name), 0);
    for (const name of [...this.buffers.keys()]) { if (total <= limitBytes) break; if (keep.includes(name)) continue; total -= size(name); this.buffers.delete(name); }
  }

  loadOne(name) {
    if (this.buffers.has(name)) return Promise.resolve();
    if (!this.loading.has(name)) this.loading.set(name, (async () => {
      const response = await fetch(new URL(this.kit.instruments[name].file, BASE));
      if (!response.ok) throw new Error('No se ha podido cargar un instrumento.');
      const buffer = await this.decode(await response.arrayBuffer());
      this.buffers.set(name, { buffer, shift: markShift(buffer, this.kit.mark) });
    })().finally(() => this.loading.delete(name)));
    return this.loading.get(name);
  }

  // Safari antiguo solo admite la forma con funciones.
  decode(data) {
    return new Promise((resolve, reject) => { const result = this.context.decodeAudioData(data, resolve, reject); result?.then?.(resolve, reject); });
  }

  /** Golpe de batería: capa según la fuerza y cada vez una grabación distinta. */
  hit(instrument, piece, velocity) {
    const store = this.buffers.get(instrument); const zones = this.kit.instruments[instrument]?.hits?.[piece];
    if (!store || !zones?.length) return null;
    const layers = zones.at(-1)[2] + 1;
    const layer = layers > 1 ? LAYERS[layers].filter(limit => velocity >= limit).length : 0;
    const zone = this.next(`${instrument}/${piece}/${layer}`, zones.filter(z => z[2] === layer));
    return { buffer: store.buffer, offset: zone[0] + store.shift, duration: zone[1], rate: 1 + this.wobble() * .006, gain: Math.pow(clamp(velocity, 1, 127) / 100, CURVE[piece] || 1.3) };
  }

  /** Nota de un instrumento afinado: la grabación más cercana, movida lo justo para afinar. */
  note(instrument, midi, velocity, { part = null, seat = 0, string = null } = {}) {
    const store = this.buffers.get(instrument); const info = this.kit.instruments[instrument];
    if (!store || !info?.zones) return null;
    const layers = info.layers ||= [...new Set(info.zones.map(z => z[3]))].length;
    let zones = info.zones;
    if (instrument === 'strings') zones = zones.filter(z => z[3] === (part ?? (midi < 57 ? 0 : 1)));
    else if (layers > 1) { const layer = LAYERS[layers].filter(limit => velocity >= limit).length; zones = zones.filter(z => z[3] === layer); }
    // En la eléctrica hay varias cuerdas con la misma nota: se prefiere la que está tocando.
    const far = z => Math.abs(z[2] - midi) + (string !== null && z.length === 5 && z[4] !== string ? .6 : 0);
    const sorted = [...zones].sort((a, b) => far(a) - far(b));
    const near = far(sorted[0]);
    // Repetir siempre la misma grabación es lo que delata a una máquina: se alterna con la vecina.
    const options = sorted.filter((z, i) => i < 4 && far(z) <= near + (layers > 1 ? .4 : 2.2) && far(z) < 4.5);
    const zone = options.length > 1 ? this.next(`${instrument}/${Math.round(midi)}/${seat}`, options, seat) : sorted[0];
    const loop = zone.length === 6 ? [zone[0] + zone[4] + store.shift, zone[0] + zone[5] + store.shift] : null;
    return { buffer: store.buffer, offset: zone[0] + store.shift, duration: zone[1], rate: Math.pow(2, (midi - zone[2] + this.wobble() * .035) / 12), loop };
  }

  next(key, list, start = 0) { const i = this.turn.get(key) ?? start; this.turn.set(key, i + 1); return list[i % list.length]; }
  /** −1…1, siempre la misma serie: la canción suena igual cada vez. */
  wobble() { this.jitter = (this.jitter * 1103515245 + 12345) & 0x7fffffff; return this.jitter / 0x3fffffff - 1; }
  rewind() { this.turn.clear(); this.jitter = 7; }
}

/**
 * Cada navegador añade su propio silencio al abrir un MP3. El archivo empieza con un pitido en un
 * sitio conocido: donde aparezca dice cuánto se ha movido todo.
 */
export function markShift(buffer, mark) {
  const data = buffer.getChannelData(0); const end = Math.min(data.length, Math.floor(buffer.sampleRate * .11));
  let peak = 0; let at = 0;
  for (let i = 0; i < end; i += 1) { const v = Math.abs(data[i]); if (v > peak) { peak = v; at = i; } }
  return peak > .2 ? at / buffer.sampleRate - mark : 0;
}
