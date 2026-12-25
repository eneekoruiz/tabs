/**
 * @file ScoreEngine.js
 * @description Las partituras de Guitar Pro y MusicXML: las dibuja y las toca alphaTab. Con sus sonidos pesa
 * varios megas, así que se carga la primera vez que se abre una y no al arrancar la app.
 */
import { events } from '../core/EventBus.js';
import { preparePlayback } from '../audio/AudioSession.js';
import { printPage } from '../utils/printPage.js';

const HOME = new URL('../../assets/vendor/alphatab/1.8.4/', import.meta.url).href;
export const SPEEDS = { min: .25, max: 1.5, step: .05 };
/** El título y el artista se escriben aparte: arriba en la pantalla y en la cabecera de la hoja. */
const untitled = ({ NotationElement }) => ({ elements: new Map([[NotationElement.ScoreTitle, false], [NotationElement.ScoreArtist, false]]) });
/** Los colores del tema de la app con los que se dibuja la partitura. */
const INKS = { mainGlyphColor: '--tc-ink', secondaryGlyphColor: '--tc-ink-3', scoreInfoColor: '--tc-ink', barSeparatorColor: '--tc-ink-3', staffLineColor: '--tc-ink-3', barNumberColor: '--tc-pencil' };
/** En las que escribe la app sobran los matices, el nombre de la pista y el tempo, que ya está abajo: así caben más compases por línea. */
const extras = ({ NotationElement }) => [NotationElement.EffectDynamics, NotationElement.EffectTempo, NotationElement.TrackNames];
const between = (low, value, high) => Math.max(low, Math.min(high, value));
/** Avisos de alphaTab cuando la partitura no está a la vista: es lo normal al volver a la letra. */
const HARMLESS = /AlphaTab (?:skipped rendering because of width=0|container was invisible while autosizing)/;

/** Recién abierta, la partitura se enseña desde el principio: hasta que se toca no se busca el compás. */
const STILL = { forceScrollTo() {}, onBeatCursorUpdating() {} };

let loading = null;

/** La biblioteca alphaTab, descargándola si hace falta. */
export function loadAlphaTab() {
  loading ||= new Promise((resolve, reject) => {
    if (globalThis.alphaTab) { resolve(globalThis.alphaTab); return; }
    const { warn } = console;
    console.warn = (...args) => { if (!HARMLESS.test(String(args[0])) && !HARMLESS.test(String(args[1]))) warn.apply(console, args); };
    const script = document.createElement('script');
    script.src = `${HOME}alphaTab.min.js`;
    script.onload = () => resolve(globalThis.alphaTab);
    script.onerror = () => { loading = null; script.remove(); reject(new Error('No se ha podido descargar el lector de partituras.')); };
    document.head.append(script);
  });
  return loading;
}

async function contentOf(data) {
  if (typeof data === 'string') return data;
  if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(data);
}

/**
 * Lee una partitura: Guitar Pro 3 a 8, MusicXML y Capella, o un texto en alphaTex.
 * @param {ArrayBuffer|ArrayBufferView|Blob|string} data
 * @returns {Promise<object>} la partitura de alphaTab. Falla si no es ninguno de esos formatos.
 */
export async function readScore(data, settings) {
  const [{ importer, Settings }, content] = await Promise.all([loadAlphaTab(), contentOf(data)]);
  const { ScoreLoader } = importer;
  return typeof content === 'string' ? ScoreLoader.loadAlphaTex(content, settings || new Settings()) : ScoreLoader.loadScoreFromBytes(content, settings || new Settings());
}

/** Una partitura ya leída, como archivo MIDI. @returns {Uint8Array} */
export function midiOf(score, settings = new globalThis.alphaTab.Settings()) {
  const { midi } = globalThis.alphaTab;
  const file = new midi.MidiFile(); file.format = midi.MidiFileFormat.SingleTrackMultiChannel;
  new midi.MidiFileGenerator(score, settings, new midi.AlphaSynthMidiFileHandler(file, true)).generate();
  return file.toBinary();
}

export class ScoreEngine {
  constructor() {
    this.api = null;
    this.score = null;
    this.tracks = [];
    this.track = 0;
    this.speed = 1;
    this.isPlaying = false;
    this.hasMetronome = false;
    this.hasCountIn = false;
    this.turn = 0;
  }

  /** Dónde se dibuja y qué se desplaza mientras suena. */
  place(container, scroller) {
    this.container = container;
    this.scroller = scroller;
  }

  get isReady() { return Boolean(this.score && this.api?.isReadyForPlayback); }

  /** Dibuja una partitura; si mientras se lee se pide otra, gana la última. */
  /** @param {{track?: number, isWritten?: boolean}} [options] `isWritten`: la ha escrito la app */
  async open(data, { track, isWritten = false } = {}) {
    const turn = ++this.turn;
    this.close();
    const alphaTab = await loadAlphaTab();
    this.api ||= this.start(alphaTab);
    this.isWritten = isWritten; this.track = track ?? 0; this.fit(alphaTab);
    const score = await readScore(data, this.api.settings);
    return turn === this.turn ? this.show(score, track) : null;
  }

  /** Cuánto se aprieta la música en la línea. */
  fit(alphaTab) {
    const { settings } = this.api; const narrow = (this.container.clientWidth || innerWidth) < 600; const { isWritten } = this;
    settings.display.scale = narrow ? (isWritten ? .72 : .8) : 1; settings.display.stretchForce = isWritten && this.track ? .7 : 1; // la primera lleva la letra, que necesita su sitio
    for (const element of extras(alphaTab)) if (isWritten) settings.notation.elements.set(element, false); else settings.notation.elements.delete(element);
    this.api.updateSettings();
  }

  /** Los colores de ahora. */
  inks() {
    const style = getComputedStyle(this.container);
    return Object.fromEntries(Object.entries(INKS).map(([part, name]) => [part, style.getPropertyValue(name).trim()]).filter(([, color]) => /^#[\da-f]{6}$/i.test(color)));
  }

  /** Vuelve a dibujarla si ha cambiado el tema de la app. */
  dress() {
    const inks = this.inks(); if (!this.score || JSON.stringify(inks) === JSON.stringify(this.drawnWith)) return;
    this.drawnWith = inks;
    this.api.settings.fillFromJson({ display: { resources: inks } }); this.api.updateSettings(); this.api.render();
  }

  show(score, track = null) {
    this.score = score;
    this.tracks = score.tracks.map((track, index) => ({ index, name: track.name?.trim() || `Pista ${index + 1}`, isTab: track.staves.some(staff => staff.isStringed && !staff.isPercussion), volume: 1, isMuted: false, isSolo: false }));
    // La que se abre es la primera con tablatura, no la voz ni la batería.
    this.track = track ?? Math.max(0, this.tracks.findIndex(({ isTab }) => isTab));
    this.api.customScrollHandler = STILL;
    this.api.renderScore(score, [this.track]);
    events.emit('score:loaded', { score, tracks: this.tracks });
    return score;
  }

  /** Deja de tocar la que hay y la suelta. */
  close() {
    if (!this.score) return;
    this.stop(); this.clearLoop(); this.setSpeed(1);
    this.score = null; this.tracks = []; this.track = 0;
    events.emit('score:closed');
  }

  start(alphaTab) {
    const narrow = (this.container.clientWidth || innerWidth) < 600;
    this.drawnWith = this.inks();
    const api = new alphaTab.AlphaTabApi(this.container, {
      core: { fontDirectory: `${HOME}font/`, logLevel: alphaTab.LogLevel.Warning, includeNoteBounds: true },
      display: { layoutMode: alphaTab.LayoutMode.Page, staveProfile: alphaTab.StaveProfile.Default, scale: narrow ? .8 : 1, resources: this.drawnWith },
      notation: untitled(alphaTab),
      player: { enablePlayer: true, soundFont: `${HOME}soundfont/sonivox.sf2`, scrollElement: this.scroller, scrollMode: alphaTab.ScrollMode.Continuous, scrollOffsetY: -90 },
    });
    const { Playing } = alphaTab.synth.PlayerState;
    const ready = () => { if (this.isReady) { this.applyMix(); events.emit('score:ready'); } };
    api.playerReady.on(ready);
    api.midiLoaded.on(ready);
    api.soundFontLoad.on(({ loaded, total }) => events.emit('score:sounds', total ? loaded / total : 0));
    api.playerStateChanged.on(({ state }) => { this.isPlaying = state === Playing; events.emit('playback:state', { state: this.isPlaying ? 'playing' : 'paused' }); });
    api.playerPositionChanged.on(() => events.emit('playback:time', this.position));
    // Al llegar al final; repitiendo un trozo, en cada vuelta.
    api.playerFinished.on(() => events.emit('score:finished', { isLoop: Boolean(this.loop) }));
    api.error.on(error => { console.warn('[ScoreEngine]', error); events.emit('score:error', error); });
    return api;
  }

  // ---------- Sonar ----------

  /** Tiene que llamarse dentro del toque: en el iPhone el sonido no arranca de otra forma. */
  play() {
    if (!this.isReady) return;
    preparePlayback(); this.api.customScrollHandler = undefined;
    this.api.play();
  }

  pause() { this.api?.pause(); }

  stop() { if (this.api?.score) this.api.stop(); }

  toggle() { if (this.isPlaying) this.pause(); else this.play(); }

  /** Los compases en el orden en que suenan, con sus repeticiones. */
  get bars() { return this.api?.tickCache?.masterBars || []; }

  /** En qué sitio de `bars` se está. */
  get barIndex() {
    const { bars } = this; const tick = this.api?.tickPosition || 0;
    let low = 0; let high = bars.length - 1;
    while (low < high) { const middle = (low + high + 1) >> 1; if (bars[middle].start <= tick) low = middle; else high = middle - 1; }
    return low;
  }

  /** `bar`, el compás de la partitura que suena; `done`, cuánto se lleva, de 0 a 1. */
  get position() {
    const { bars, barIndex, api } = this; const end = api?.endTick || bars.at(-1)?.end || 0;
    return { bar: bars.length ? bars[barIndex].masterBar.index + 1 : 1, bars: this.score?.masterBars.length || 0, done: end ? between(0, api.tickPosition / end, 1) : 0 };
  }

  seek(done) {
    if (this.isReady) this.moveTo(Math.round(between(0, done, 1) * this.api.endTick));
  }

  /** Adelante o atrás, de compás en compás. */
  step(count) {
    const { bars } = this;
    if (this.isReady && bars.length) this.moveTo(bars[between(0, this.barIndex + count, bars.length - 1)].start);
  }

  moveTo(tick) { this.api.customScrollHandler = undefined; this.api.tickPosition = tick; }

  setSpeed(speed) {
    this.speed = between(SPEEDS.min, Math.round(speed * 100) / 100, SPEEDS.max);
    if (this.api) this.api.playbackSpeed = this.speed;
    events.emit('playback:speedChanged', this.speed);
  }

  setMetronome(on) {
    this.hasMetronome = on;
    if (this.api) this.api.metronomeVolume = on ? 1 : 0;
  }

  /** Un compás de aviso antes de empezar. */
  setCountIn(on) {
    this.hasCountIn = on;
    if (this.api) this.api.countInVolume = on ? 1 : 0;
  }

  /** Repite del compás `first` al `last`, contando desde uno. */
  setLoop(first, last) {
    const lookup = number => this.bars.find(bar => bar.masterBar.index === number - 1);
    const from = lookup(first); const to = lookup(last);
    if (!from || !to) return false;
    this.api.playbackRange = Object.assign(new globalThis.alphaTab.synth.PlaybackRange(), { startTick: from.start, endTick: to.end });
    this.api.isLooping = true;
    this.loop = { first, last };
    events.emit('score:loop', this.loop);
    return true;
  }

  clearLoop() {
    this.loop = null;
    if (!this.api) return;
    this.api.playbackRange = null; this.api.isLooping = false;
    events.emit('score:loop', null);
  }

  // ---------- Pistas ----------

  /** Cambia la pista que se ve; suenan todas las que no estén en silencio. */
  setTrack(index) {
    if (!this.tracks[index]) return;
    this.track = index; if (this.isWritten) this.fit(globalThis.alphaTab);
    this.api.renderTracks([this.score.tracks[index]]);
  }

  /** @param {{volume?:number, isMuted?:boolean, isSolo?:boolean}} change */
  setMix(index, change) {
    const track = this.tracks[index]; if (!track) return;
    Object.assign(track, change);
    this.applyMix(track);
  }

  applyMix(only) {
    for (const { index, volume, isMuted, isSolo } of only ? [only] : this.tracks) {
      const track = [this.score.tracks[index]];
      this.api.changeTrackVolume(track, volume); this.api.changeTrackMute(track, isMuted); this.api.changeTrackSolo(track, isSolo);
    }
    if (only) return;
    this.api.playbackSpeed = this.speed;
    this.setMetronome(this.hasMetronome); this.setCountIn(this.hasCountIn);
  }

  // ---------- Fuera de la app ----------

  /** La partitura entera como archivo MIDI, con sus notas, sus pistas y sus cambios de tempo. */
  toMidi() { return new Blob([midiOf(this.score, this.api.settings)], { type: 'audio/midi' }); }

  /**
   * Lo que se ve en pantalla se dibuja según se pasa: para el papel se dibuja entera, aparte y en negro.
   * @param {{title?: string, artist?: string}} heading
   */
  async print({ title = '', artist = '' } = {}) {
    const { AlphaTabApi, LayoutMode, LogLevel } = globalThis.alphaTab;
    const page = document.createElement('div'); page.className = 'print-score';
    page.innerHTML = '<h1></h1><p></p><div></div>'; page.children[0].textContent = title; page.children[1].textContent = artist;
    document.body.append(page);
    const api = new AlphaTabApi(page.lastElementChild, {
      core: { fontDirectory: `${HOME}font/`, logLevel: LogLevel.Warning, enableLazyLoading: false },
      display: { layoutMode: LayoutMode.Page, scale: .8, stretchForce: this.isWritten ? .65 : .8, resources: Object.fromEntries(Object.keys(INKS).map(part => [part, '#000000'])) },
      notation: { elements: new Map([...untitled(globalThis.alphaTab).elements, ...(this.isWritten ? extras(globalThis.alphaTab).map(element => [element, false]) : [])]) },
      player: { enablePlayer: false },
    });
    const drop = () => { api.destroy(); page.remove(); };
    try {
      await new Promise((resolve, reject) => { api.postRenderFinished.on(resolve); api.error.on(reject); api.renderScore(this.score, [this.track]); });
    } catch (error) { drop(); throw error; }
    printPage(page, drop);
  }
}

export const scoreEngine = new ScoreEngine();
