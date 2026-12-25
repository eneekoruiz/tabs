/**
 * @file KaraokeBackingEngine.js
 * @description La música con la que se canta. Cada canción tiene hasta tres bases:
 *
 *  - `band`: la banda toca los acordes de la hoja. Funciona sin conexión, en cualquier tono y a
 *    cualquier velocidad.
 *  - `voiceless`: la grabación original sin la voz, hecha en este dispositivo con el archivo de
 *    quien canta.
 *  - `karaoke`: una pista de karaoke grabada, propia o de las que trae la app.
 *
 * Los tiempos de fuera van en milisegundos de la canción a su velocidad original.
 */
import { KaraokeBackingStore, karaokeSongKey } from '../data/KaraokeBackingStore.js';
import { buildKaraokeTimeline, parseLrc, getKaraokeTempo } from './KaraokeTimeline.js';
import { parseVocalReference, withoutHolds } from './VocalReference.js';
import { preparePlayback } from './AudioSession.js';
import { BandPlayer } from './band/BandPlayer.js';
import { bandModel, bandTimeline } from './band/BandSong.js';
import { bandFromMelody } from './band/MelodyBand.js';
import { fitMelody, followVoice, isGoodFit, spellNotes } from './MelodyFit.js';
import { findMelody } from '../data/PublicVocalReferences.js';
import { fetchTiming, measuredModel, storedTiming } from '../playalong/SongTiming.js';
import { findSyncedLyrics } from '../data/SyncedLyrics.js';
import { fitLines, snapLines } from './voice/LyricSync.js';
import { notesWithin } from './voice/VoiceAnalysis.js';
import { voiceJobs } from './voice/VoiceJobs.js';
import { canRemoveVoice } from './voice/VoiceRemover.js';
import { mod12, parseChord } from '../tools/chord/ChordTheory.js';
import { sheetKey } from '../data/catalog/HarmonyCheck.js';

export const BASES = Object.freeze(['band', 'voiceless', 'karaoke']);

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const VOLUME = 0.65;
const MIX_KEY = 'tc_band_mix';
const DIP_KEY = 'tc_voice_dip';

const WORDS = /[\p{L}\p{N}]/u;

/** Las notas de otra versión, movidas con la línea a la que pertenecen. */
function moveNotes(notes, from, to) {
  const sung = from.filter(line => WORDS.test(line.text));
  let i = 0, ends = 0;
  return notes.map(note => {
    while (i + 1 < sung.length && sung[i + 1].startTime <= note.startTime + 60) i += 1;
    const startTime = Math.max(ends, note.startTime + (to[i]?.startTime ?? 0) - (sung[i]?.startTime ?? 0));
    ends = startTime + note.duration;
    return { ...note, startTime };
  });
}

/** La línea de otra base que toca donde se iba. Cada una puede traer la letra partida a su manera. */
function sameLine(from, index, to) {
  const text = plain(from[index].text), at = index / Math.max(1, from.length - 1) * (to.length - 1);
  let best = to[Math.round(at)], far = Infinity;
  to.forEach((line, i) => { if (plain(line.text) === text && Math.abs(i - at) < far) { best = line; far = Math.abs(i - at); } });
  return best;
}

const plain = text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Los tiempos de la letra que se trajo de internet para la hoja: con ellos se canta sin conexión. */
const keptLines = kept => { try { return kept?.synced ? parseLrc(kept.synced, kept.seconds * 1000) : null; } catch { return null; } };
const bounded = (value, min, max, fallback = min) => Number.isFinite(Number(value))
  ? Math.min(max, Math.max(min, Number(value))) : fallback;
const stored = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* modo privado */ } };

export class KaraokeBackingEngine {
  constructor({ store = new KaraokeBackingStore(), jobs = voiceJobs, findLyrics = findSyncedLyrics, seekMelody = findMelody, onChange = () => {}, onEnded = () => {}, createBand = hooks => new BandPlayer(hooks) } = {}) {
    this.store = store;
    this.jobs = jobs;
    this.findLyrics = findLyrics;
    this.seekMelody = seekMelody;
    this.leaveJobs = jobs.subscribe((job, event, result) => { if (job.key === this.songKey) void this.jobChanged(event, result); });
    this.onChange = onChange;
    this.onEnded = onEnded;
    this.createBand = createBand;
    this.base = 'karaoke';
    this.guide = false;
    this.notes = [];
    this.volume = VOLUME;
    this.offsetMs = 0;
    this.record = null;
    this.legacyRecord = null;
    this.media = null;
    this.model = null;
    this.generation = 0;
    this.transportGeneration = 0;
    this.playing = false;
    this.starting = false;
    this.loading = false;
    this.tuning = null;
    this.error = '';
    this.baseTempoBpm = 72;
    this.tempoBpm = 72;
    this.transposeSemitones = 0;
    this.bandStyle = null;
    this.bandLevels = { guitar: 1, bass: 1, drums: 1, keys: 1, ...stored(MIX_KEY, {}) };
    this.vocalComfortMode = stored(DIP_KEY, true) !== false;
  }

  get usesBand() { return this.base === 'band'; }
  get ready() { return !this.loading && (this.usesBand ? Boolean(this.model) : Boolean(this.media)); }
  get playbackRate() { return this.tempoBpm / this.baseTempoBpm; }
  /** La banda toca en el tono que se pida; una grabación se queda en el suyo. */
  get effectiveTranspose() { return this.usesBand ? this.transposeSemitones : 0; }
  get timeline() { return this.usesBand ? this.bandLine : this.recordingLine; }
  get chords() { return this.timeline?.chords || []; }
  get durationMs() {
    if (this.usesBand) return this.bandLine?.durationMs || 0;
    return this.media ? this.media.audio.duration * 1000 : 0;
  }
  get currentTimeMs() { return this.usesBand ? Math.max(0, this.bandTimeMs) : this.mediaClockMs(); }
  /** El reproductor de la banda ya descuenta lo que tardan los auriculares. */
  get bandTimeMs() { return this.band && this.bandLine ? this.band.position * this.bandLine.beatMs : 0; }
  /** Momento de la canción que se está oyendo: con él se mueven la letra y la pista de voz. */
  get lyricTimeMs() { return this.usesBand ? this.bandTimeMs : this.currentTimeMs - this.offsetMs; }

  /** Qué bases tiene la canción y, si falta alguna, por qué. */
  get bases() {
    return [
      { id: 'band', ready: Boolean(this.model), why: this.model ? '' : 'Esta canción no tiene acordes: la banda no sabría qué tocar.' },
      { id: 'voiceless', ready: Boolean(this.record?.voiceless?.blob), why: this.record?.voiceless?.blob || canRemoveVoice() ? '' : 'Este navegador no puede quitar la voz.' },
      { id: 'karaoke', ready: Boolean(this.record?.blob), why: '' },
    ];
  }

  /** Grabación que suena con la base elegida. */
  get take() {
    if (this.usesBand || !this.record) return null;
    if (this.base === 'karaoke') return this.record.blob ? { blob: this.record.blob, name: this.record.name } : null;
    if (!this.record.voiceless?.blob) return null;
    return this.guide && this.original ? this.original : this.record.voiceless;
  }

  /** La canción con su voz, para oírla de guía o para quitársela. De un paquete no se guarda otra copia. */
  get original() {
    const { original, blob } = this.record || {};
    if (original?.blob) return original;
    return original && blob ? { blob, name: original.name } : null;
  }

  /** Cómo va la canción a la que se le está quitando la voz: `{ phase, done, secondsLeft }`. */
  get job() { return this.songKey ? this.jobs.of(this.songKey)?.state || null : null; }

  /**
   * Posición de una grabación. WebKit mueve audio.currentTime a saltos, y la letra y la pista
   * de voz temblaban en el iPhone: entre salto y salto se proyecta con el reloj (como mucho
   * 250 ms por delante) y nunca retrocede unos milisegundos cuando llega el valor nuevo.
   */
  mediaClockMs() {
    const audio = this.media?.audio;
    if (!audio) return 0;
    const raw = (audio.currentTime || 0) * 1000;
    const now = globalThis.performance?.now?.() ?? Date.now();
    const running = this.playing && !audio.paused && !audio.seeking && audio.readyState >= 3;
    const anchor = this.mediaAnchor;
    if (!running) {
      this.mediaAnchor = null;
      this.mediaLast = null;
      return raw;
    }
    if (!anchor || anchor.raw !== raw) this.mediaAnchor = { raw, at: now };
    const { raw: base, at } = this.mediaAnchor;
    let value = base + Math.min(250, Math.max(0, now - at) * (audio.playbackRate || 1));
    if (this.mediaLast != null && value < this.mediaLast && this.mediaLast - value < 60) value = this.mediaLast;
    this.mediaLast = value;
    return Math.min(value, this.durationMs || value);
  }
  notify() { this.onChange(this); }

  // ── Canción ───────────────────────────────────────────────────────────────

  loadSong(song) {
    const key = karaokeSongKey(song);
    if (this.songKey === key && this.song === song) return this.songLoadPromise || Promise.resolve();
    this.songLoadPromise = this.loadSongData(song, key);
    return this.songLoadPromise;
  }

  async loadSongData(song, key) {
    const token = ++this.generation;
    this.pause();
    this.cancelCandidate?.();
    this.releaseMedia();
    Object.assign(this, {
      song, songKey: key, record: null, legacyRecord: null, offsetMs: 0, volume: VOLUME, transposeSemitones: 0,
      bandStyle: null, bandLoaded: null, tuning: null, guide: false, lateLyrics: false, lateSheet: false, seekingLyrics: false, loading: true, error: '', found: null, wordTimes: null,
    });
    this.readSheet();
    this.tempoBpm = this.baseTempoBpm;
    this.base = this.model ? 'band' : 'karaoke';
    this.notify();
    try {
      const record = await this.store.get(song);
      if (token !== this.generation) return;
      if (!record) {
        const legacy = await this.store.getLegacy?.(song);
        if (token !== this.generation) return;
        if (legacy?.blob || legacy?.lyricCues?.length) this.legacyRecord = legacy;
      } else this.applyRecord(record);
      await this.bringMelody(token);
      await this.openTake(token);
    } catch (error) {
      if (token === this.generation && error.name !== 'AbortError') {
        this.error = 'No se ha podido abrir la grabación guardada. Prueba a volver a elegir el archivo.';
      }
    } finally {
      if (token === this.generation) { this.loading = false; this.notify(); }
    }
  }

  /** Compases y tiempos de la hoja. Si se conoce la melodía, la banda y sus notas van a la vez. */
  readSheet() {
    const { song } = this; const sheet = bandModel(song); const tuned = this.withMelody(sheet);
    this.model = tuned?.model || sheet;
    this.bandLine = tuned?.timeline || (this.model ? bandTimeline(this.model) : null);
    this.bandNotes = tuned?.notes || [];
    this.baseTempoBpm = this.model?.tempo || getKaraokeTempo(song?.tempo);
    this.readRecording();
  }

  /** La melodía escrita: la de quien canta, si ha puesto una, o la que haya escrito la comunidad. */
  get writtenMelody() { return this.song?.vocalMelody?.length ? this.song.vocalMelody : this.found?.notes || []; }

  /** Busca si alguien ha escrito la melodía de esta canción. Las preparadas ya la traen. */
  async bringMelody(token = this.generation) {
    const { song } = this; if (!song?.title || song.vocalMelody?.length) return;
    const found = await this.seekMelody(song).catch(() => null); if (!found || token !== this.generation) return;
    const { playbackRate } = this; this.found = found; this.readSheet(); this.tempoBpm = this.boundTempo(this.baseTempoBpm * playbackRate);
    if (this.model && this.base === 'karaoke' && !this.record?.blob) this.base = 'band';
    void this.bringWordTimes(token);
  }

  /** Con la letra puesta en los tiempos de la grabación, cada palabra cae en su nota. Si no llega o ya se está cantando, vale la de la hoja. */
  async bringWordTimes(token) {
    const { song } = this; if (keptLines(song.fetchedLyrics) || globalThis.navigator?.onLine === false) return;
    const last = this.found.notes.at(-1); const lyrics = await this.findLyrics(song, (last.startTime + last.duration) / 1000 + 8).catch(() => null);
    if (token !== this.generation || !lyrics?.lines?.length || lyrics.lines.length < 6 || this.playing || this.starting) return;
    const { playbackRate } = this; this.wordTimes = lyrics.lines; this.readSheet(); this.tempoBpm = this.boundTempo(this.baseTempoBpm * playbackRate); this.notify();
  }

  /** La banda y la melodía en el mismo compás: sobre la hoja, si se sabe lo que dura cada acorde; si no, a la medida de la melodía. */
  withMelody(sheet) {
    const { song, writtenMelody: notes } = this; if (!notes.length || song.practicePackId) return null;
    const lyrics = keptLines(song.fetchedLyrics) || this.wordTimes; const key = [sheet && song.lyricsChords, notes, lyrics?.length, this.wordTimes]; if (this.tuned?.key.every((part, i) => part === key[i])) return this.tuned.result;
    const timed = lyrics?.length && lyrics.every(({ startTime }) => Number.isFinite(startTime)) ? lyrics : null; const fit = sheet?.exact ? fitMelody(notes, sheet, timed) : null;
    const result = isGoodFit(fit) ? { model: sheet, timeline: this.lineUp(bandTimeline(sheet), fit.lines), notes: fit.notes }
      : bandFromMelody(notes, { model: sheet, tempo: Number(song.tempo) || null, timeSignature: song.timeSignature, lines: lyrics?.length ? lyrics : sheet ? bandTimeline(sheet).lyricLines : [], linesFromSheet: !lyrics?.length });
    this.tuned = { key, result };
    return result;
  }

  /** Las líneas que han encontrado sus notas empiezan y acaban con ellas, no con el compás. */
  lineUp(timeline, sung) {
    const lyricLines = timeline.lyricLines.map((line, i) => sung.get(i) || line).sort((a, b) => a.startTime - b.startTime);
    lyricLines.forEach((line, i) => { const next = lyricLines[i + 1]; if (next && line.startTime + line.duration > next.startTime) lyricLines[i] = { ...line, duration: Math.max(200, next.startTime - line.startTime) }; });
    return { ...timeline, lyricLines };
  }

  /**
   * Letra y melodía de una grabación. Una canción preparada trae las suyas, exactas. En las demás, los
   * tiempos vienen de un archivo o de internet, de una versión que puede no ser esta: si se ha
   * escuchado la voz de la grabación, se encajan con ella. Las notas, si nadie las ha escrito, son
   * las que canta esa voz.
   */
  readRecording() {
    const { song, record } = this;
    // En una canción preparada los tiempos son exactos, salvo que se haya puesto otra grabación.
    const pack = Boolean(song?.practicePackId) && !(this.base === 'voiceless' && record?.original?.blob);
    const heard = this.base === 'voiceless' && !pack ? record?.voiceless : null;
    const activity = heard?.activity ? Float32Array.from(heard.activity, value => value / 255) : null;
    const { [this.base]: marks, ...others } = record?.marks || {};
    // Lo marcado a mano vale para la grabación en la que se marcó. A otra le sirve de punto de partida.
    const mine = marks && this.media && Math.abs(marks.durationMs - this.durationMs) < 1500 ? marks.lines : null;
    const own = song?.lyricCues?.length ? song.lyricCues : null;
    const net = record?.cues?.lines?.length ? record.cues.lines : null;
    const kept = own || net ? null : keptLines(song?.fetchedLyrics);
    const given = own || net || Object.values(others).find(Boolean)?.lines || kept || [];
    const fit = !mine && given.length && activity ? fitLines(given, activity) : null;
    this.fitted = Boolean(mine ? activity : fit && fit.sure > .7);
    this.timingFrom = mine ? 'marks' : pack ? 'pack' : given === net || given === kept ? 'net' : given.length ? 'own' : '';
    const lines = mine ? (activity ? snapLines(mine, activity) : mine) : this.fitted ? fit.lines : given.filter(line => line.text);
    const written = song?.vocalMelody || [], from = mine ? own || [] : given;
    // La melodía de la comunidad va sobre la voz que se oye, si es la misma versión: está más limpia que la que se deduce de la grabación.
    const heardNotes = () => followVoice(this.found?.notes, heard?.notes) || notesWithin(heard?.notes || [], lines);
    if (!song) this.notes = [];
    else if (this.usesBand) this.notes = this.bandNotes || [];
    else if (!written.length) this.notes = heardNotes();
    else if (!mine && !this.fitted) this.notes = written;
    // Una melodía escrita para otra versión se mueve con sus líneas; si no son las mismas, valen más las que se oyen.
    else this.notes = from.filter(line => WORDS.test(line.text)).length === lines.length ? moveNotes(written, from, lines) : heardNotes();
    // Las que se oyen en la voz no traen letra: se les pone, para que se encienda palabra a palabra.
    this.melodyIsHeard = this.notes.length > 0 && !this.usesBand && !this.notes.some(({ text }) => text);
    if (this.melodyIsHeard && lines.length) this.notes = spellNotes(this.notes, lines);
    // Sin tiempos, la letra avanza al ritmo medido de la canción.
    this.recordingLine = lines.length || !this.model ? buildKaraokeTimeline({ ...song, lyricCues: lines, vocalMelody: this.notes }) : bandTimeline(measuredModel(song));
  }

  /** Las líneas que se cantan en una grabación, en orden: con las de la hoja no siempre está la letra entera. */
  get words() {
    const { recordingLine, record } = this;
    const lines = recordingLine?.timingIsEstimated && record?.cues?.text?.length ? record.cues.text : (recordingLine?.lyricLines || []).map(line => line.text);
    return lines.filter(text => WORDS.test(text));
  }

  /**
   * Guarda los tiempos marcados a mano sobre la grabación abierta, o los olvida.
   * @param {Array<{startTime:number, duration:number, text:string}>|null} lines
   */
  async saveMarks(lines) {
    if (!this.song || this.usesBand || !this.media) return false;
    const { song } = this;
    const marks = { ...this.record?.marks, [this.base]: lines?.length ? { durationMs: Math.round(this.durationMs), lines } : null };
    try { await this.store.updateSettings(song, { marks }); }
    catch { this.error = 'No se han podido guardar los tiempos. Vuelve a intentarlo.'; this.notify(); return false; }
    if (this.song !== song) return true;
    this.error = '';
    this.record = { ...this.record, marks };
    this.readRecording();
    this.notify();
    return true;
  }

  /** Busca los tiempos de la letra para la grabación abierta, si no los trae y hay conexión. */
  async seekLyrics() {
    const { song, record } = this;
    if (this.usesBand || !this.media || !song || song.lyricCues?.length || song.practicePackId || record?.cues || this.asked === song || globalThis.navigator?.onLine === false) return false;
    this.asked = song;
    this.seekingLyrics = true;
    this.notify();
    let cues;
    try { cues = await this.findLyrics(song, this.durationMs / 1000) || { lines: [] }; } catch { return false; } finally { if (this.song === song) { this.seekingLyrics = false; this.notify(); } }
    await this.store.updateSettings(song, { cues }).catch(() => {});
    if (this.song !== song) return false;
    this.record = { ...this.record, cues };
    if (!cues.lines.length) { this.notify(); return false; }
    // A media canción no se cambia la letra a quien está cantando: entra en la primera pausa.
    if (this.playing) { this.lateLyrics = true; return true; }
    this.readRecording();
    this.notify();
    return true;
  }

  applyRecord(record) {
    const { song } = this;
    this.record = record;
    this.volume = bounded(record.volume, 0, 1, VOLUME);
    this.bandStyle = record.bandStyle || null;
    const clean = list => list.map(item => (String(item.text).includes('~') ? { ...item, text: withoutHolds(item.text) } : item));
    if (record.vocalMelody?.length) song.vocalMelody = clean(record.vocalMelody);
    if (record.referenceInfo) song.referenceInfo = record.referenceInfo;
    if (record.lyricCues?.length) { song.lyricCues = clean(record.lyricCues); this.readSheet(); }
    // Las sesiones antiguas guardaban pulsos por minuto contados sobre el tempo de la ficha.
    const rate = Number(record.rate) || (Number(record.tempoBpm) ? record.tempoBpm / getKaraokeTempo(song.tempo) : 1);
    this.tempoBpm = this.boundTempo(this.baseTempoBpm * rate);
    this.base = this.preferredBase(record);
  }

  /** La que se eligió la última vez; si no, lo que haya grabado, y si no hay nada, la banda. */
  preferredBase(record) {
    const has = { band: Boolean(this.model), voiceless: Boolean(record?.voiceless?.blob), karaoke: Boolean(record?.blob) };
    // Si se quedó a medias, se vuelve ahí para terminar.
    if (has[record?.base] || (record?.base === 'voiceless' && record.original)) return record.base;
    return has.karaoke ? 'karaoke' : has.voiceless ? 'voiceless' : has.band ? 'band' : 'karaoke';
  }

  /** Abre la grabación de la base elegida, si la hay. */
  async openTake(token = this.generation) {
    this.releaseMedia();
    this.offsetMs = this.base === 'karaoke' ? bounded(this.record?.offsetMs, -600000, 600000, 0) : bounded(this.record?.offsets?.[this.base], -600000, 600000, 0);
    const { take } = this;
    if (!take) { this.readRecording(); return; }
    const media = await this.prepareMedia(take.blob);
    if (token !== this.generation || this.take?.blob !== take.blob) { this.releaseMedia(media); return; }
    this.media = media;
    this.attachMedia();
    this.readRecording();
    void this.seekLyrics();
  }

  /**
   * Abre un audio. Algunas versiones de Safari no saben leer del almacén un archivo grande (no dicen cuánto dura, o no
   * contestan): entonces se copia a la memoria y se vuelve a intentar.
   */
  async prepareMedia(blob) {
    try { return await this.openAudio(blob, 5000); }
    catch (error) {
      if (error.name === 'AbortError') throw error;
      const token = this.generation; const copy = new Blob([await blob.arrayBuffer()], { type: blob.type });
      if (token !== this.generation) throw new DOMException('Carga cancelada', 'AbortError');
      return this.openAudio(copy, 15000);
    }
  }

  openAudio(blob, patience) {
    return new Promise((resolve, reject) => {
      const audio = new Audio();
      const media = { audio, url: URL.createObjectURL(blob) };
      let settled = false;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        audio.onloadedmetadata = audio.onerror = null;
        if (this.cancelCandidate === cancel) this.cancelCandidate = null;
        if (error) { this.releaseMedia(media); reject(error); }
        else resolve(media);
      };
      const cancel = () => finish(new DOMException('Carga cancelada', 'AbortError'));
      this.cancelCandidate = cancel;
      const timer = setTimeout(() => finish(new Error('El audio no responde. Prueba otro archivo.')), patience);
      audio.preload = 'auto';
      audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) && audio.duration > 0
        ? null : new Error('El archivo no contiene una pista de audio reproducible.'));
      audio.onerror = () => finish(new Error('Este archivo no se puede reproducir aquí. Prueba con MP3 o WAV.'));
      audio.src = media.url;
      audio.load();
    });
  }

  attachMedia() {
    const audio = this.media.audio;
    audio.volume = this.volume;
    audio.preservesPitch = true;
    audio.playbackRate = this.playbackRate;
    audio.onended = () => { this.pause(); this.onEnded(); };
    // El sistema puede parar la grabación por su cuenta (una llamada, los auriculares, la
    // pantalla bloqueada del iPhone): se enseña parada en vez de sonando con el reloj quieto.
    audio.onpause = () => { if (this.playing && !audio.ended) { this.playing = false; this.notify(); } };
    audio.onerror = () => { this.pause(); this.error = 'No se puede reproducir esta grabación. Vuelve a elegir el archivo.'; this.notify(); };
  }

  // ── Elegir base ───────────────────────────────────────────────────────────

  /** Cambia de base y sigue en la misma línea de la letra. */
  async setBase(base) {
    if (!BASES.includes(base) || !this.song || base === this.base) return this.ready;
    if (this.loading) await this.songLoadPromise;
    this.pause();
    const lines = this.timeline?.lyricLines || [], line = this.lineAt(this.lyricTimeMs);
    const token = ++this.generation;
    this.cancelCandidate?.();
    this.base = base;
    this.error = '';
    this.loading = !this.usesBand;
    this.notify();
    try {
      await this.openTake(token);
      if (token !== this.generation) return false;
    } catch (error) {
      if (token === this.generation && error.name !== 'AbortError') this.error = error.message;
    } finally { if (token === this.generation) { this.loading = false; } }
    if (token !== this.generation) return false;
    const start = line > 0 ? sameLine(lines, line, this.timeline?.lyricLines || [])?.startTime : 0;
    this.seek(start ? start + (this.usesBand ? 0 : this.offsetMs) : 0);
    void this.saveSettings();
    return this.ready;
  }

  /** Dentro del toque, deja el audio despierto: después de esperar al micrófono, el iPhone no dejaría empezar a sonar. */
  wake() { if (this.usesBand) this.prepareBand()?.wake(); }

  /** Si una nota cabe en el acorde que suena o en el tono de la canción. */
  fits(midi, ms) {
    const { chords } = this; if (!chords.length) return true;
    let low = 0; let high = chords.length; while (low < high) { const mid = (low + high) >> 1; if (chords[mid].time <= ms) low = mid + 1; else high = mid; }
    const pitch = mod12(midi - this.effectiveTranspose); const { pitches = [], bassPc = null } = parseChord(chords[Math.max(0, low - 1)].chord) || {};
    return this.scale.has(pitch) || pitches.includes(pitch) || pitch === bassPc || !pitches.length;
  }

  /** Las notas del tono de la hoja; en menor, también la sensible. */
  get scale() {
    const text = this.song?.lyricsChords || ''; if (this.scaleOf?.text === text) return this.scaleOf.notes;
    const key = sheetKey(text); const steps = !key ? [...Array(12).keys()] : key.mode === 'minor' ? [0, 2, 3, 5, 7, 8, 10, 11] : [0, 2, 4, 5, 7, 9, 11];
    this.scaleOf = { text, notes: new Set(steps.map(step => mod12(step + (key?.tonic || 0)))) };
    return this.scaleOf.notes;
  }

  /** Línea de la letra que toca en un momento: la última que ha empezado (−1 antes de la primera). */
  lineAt(ms) {
    const lines = this.timeline?.lyricLines || [];
    let index = -1;
    while (index + 1 < lines.length && lines[index + 1].startTime <= ms + 1) index += 1;
    return index;
  }

  // ── Banda ─────────────────────────────────────────────────────────────────

  /** Le da a la banda la canción abierta. No hace esperar: lo que falte se carga por detrás. */
  prepareBand() {
    if (!this.model) return null;
    this.band ||= this.createBand({
      onEnded: () => { this.pause(); this.onEnded(); },
      onInterrupted: () => { this.playing = false; this.notify(); },
      onProgress: part => { this.tuning = part < 1 ? part : null; this.notify(); },
    });
    const { band } = this;
    if (this.bandLoaded !== this.model) {
      this.bandLoaded = this.model;
      band.load(this.model, { song: this.song, style: this.bandStyle }).then(() => this.notify(), () => { this.bandLoaded = null; });
      band.setRate(this.playbackRate);
      band.setTranspose(this.transposeSemitones);
      band.setVolume(this.bandVolume);
      band.setVoiceDip(this.vocalComfortMode);
      for (const [id, level] of Object.entries(this.bandLevels)) band.setLevel(id, level);
    }
    return band;
  }

  /** Afina los instrumentos antes de que se pulse el play, y mide la canción si nunca se midió. */
  async warmUp() {
    if (!this.usesBand || !this.model) return false;
    const { song } = this;
    if (!storedTiming(song)) void fetchTiming(song).then(timing => { if (timing && this.song === song) this.followRecording(); });
    try { return await this.prepareBand().tune(); }
    catch { this.tuning = null; this.notify(); return false; }
  }

  /** Acaba de llegar el ritmo de la grabación: se rehacen los compases, salvo que ya se esté cantando. */
  followRecording() {
    if (this.playing || this.starting || this.currentTimeMs > 0) return;
    const rate = this.playbackRate;
    this.readSheet();
    this.tempoBpm = this.boundTempo(this.baseTempoBpm * rate);
    if (this.usesBand) void this.prepareBand().tune().catch(() => {});
    this.notify();
  }

  /** Acaba de llegar la letra de la canción abierta. A quien está cantando no se le cambia: entra en la primera pausa. */
  sheetChanged() {
    if (this.playing || this.starting) { this.lateSheet = true; return; }
    const rate = this.playbackRate;
    this.lateSheet = false;
    this.readSheet();
    this.tempoBpm = this.boundTempo(this.baseTempoBpm * rate);
    if (this.usesBand && this.band) void this.prepareBand().tune().catch(() => {});
    this.notify();
  }

  /** Un volumen a la mitad se oye a la mitad: el oído no va en línea recta. */
  get bandVolume() { return Math.sqrt(this.volume); }

  /** Estilo con el que toca: el elegido o el que le va a la canción. */
  get currentStyle() { return this.bandStyle || this.band?.style || null; }

  async setBandStyle(style) {
    if (!this.model) return false;
    this.bandStyle = style;
    const band = this.prepareBand();
    const changed = await band.setStyle(style).catch(() => false);
    if (changed && !this.playing && this.bandStyle === style) await band.tune().catch(() => false);
    this.tuning = null;
    this.notify();
    void this.saveSettings();
    return changed;
  }

  setBandLevel(id, value) {
    if (!(id in this.bandLevels)) return;
    this.bandLevels[id] = bounded(value, 0, 1.5, 1);
    keep(MIX_KEY, this.bandLevels);
    this.band?.setLevel(id, this.bandLevels[id]);
    this.notify();
  }

  /** Quita de la música un poco de las frecuencias de la voz, para que se oiga a quien canta. */
  setVocalComfortMode(enabled = !this.vocalComfortMode) {
    this.vocalComfortMode = Boolean(enabled);
    keep(DIP_KEY, this.vocalComfortMode);
    this.band?.setVoiceDip(this.vocalComfortMode);
    this.notify();
    return this.vocalComfortMode;
  }

  // ── Archivos ──────────────────────────────────────────────────────────────

  async useLegacyRecording() {
    if (!this.legacyRecord || this.loading || !this.song) return false;
    const song = this.song;
    const token = this.generation;
    this.pause(); this.loading = true; this.notify();
    try {
      // La copia antigua, sin versión, se conserva por si acaso.
      await this.store.updateSettings(song, this.legacyRecord);
      if (token !== this.generation) return false;
      const transpose = this.transposeSemitones;
      await this.loadSongData(song, this.songKey);
      if (this.song !== song) return false;
      this.setTranspose(transpose);
      return !this.error;
    } catch (_) {
      if (token === this.generation) this.error = 'No se ha podido usar la grabación anterior. El archivo se conserva.';
      return false;
    } finally {
      if (this.song === song) { this.loading = false; this.notify(); }
    }
  }

  /** Guarda una pista de karaoke propia y la deja puesta. */
  async importFile(file) {
    if (!this.song || this.loading) return false;
    if (!(file instanceof Blob) || !file.size || file.size > MAX_FILE_BYTES) {
      this.error = 'Elige un archivo de audio de hasta 100 MB.';
      this.notify();
      return false;
    }
    this.pause();
    const token = ++this.generation;
    const song = this.song;
    this.loading = true;
    this.error = '';
    this.notify();
    let media;
    try {
      media = await this.prepareMedia(file);
      if (token !== this.generation) return false;
      const settings = { blob: file, name: file.name || 'Pista propia', hasVoice: false, base: 'karaoke', volume: this.volume, offsetMs: 0, ...this.speedSettings(),
        lyricCues: song.lyricCues || [], vocalMelody: song.vocalMelody || [], referenceInfo: song.referenceInfo || null };
      await this.store.updateSettings(song, settings);
      if (token !== this.generation) return false;
      this.releaseMedia();
      this.media = media;
      media = null;
      this.record = { ...this.record, ...settings };
      this.base = 'karaoke';
      this.offsetMs = 0;
      this.attachMedia();
      this.readRecording();
      void this.seekLyrics();
      return true;
    } catch (error) {
      if (token === this.generation && error.name !== 'AbortError') {
        this.error = error.name === 'QuotaExceededError'
          ? 'No queda espacio en el dispositivo. Lo que ya tenías guardado sigue ahí.' : error.message;
      }
      return false;
    } finally {
      if (media) this.releaseMedia(media);
      if (token === this.generation) { this.loading = false; this.notify(); }
    }
  }

  // ── Original sin voz ──────────────────────────────────────────────────────

  /**
   * Quita la voz a una canción: la de un archivo o, sin él, la grabación que ya hay. Se hace por
   * detrás y se guarda sola al terminar, aunque se cambie de canción; `job` dice cómo va.
   */
  async stripVoice(file = null) {
    if (!this.song || this.loading) return false;
    const { song, record } = this;
    if (file && !(file instanceof Blob && file.size && file.size <= MAX_FILE_BYTES)) {
      this.error = 'Elige un archivo de audio de hasta 100 MB.';
      this.notify();
      return false;
    }
    const original = file ? { blob: file, name: file.name || 'Canción' }
      : record?.original?.blob ? record.original : record?.blob ? { from: 'karaoke', name: String(record.name || 'Canción').replace(/ · original con voz$/, '') } : null;
    if (!original) return false;
    const source = original.blob ? original : { blob: record.blob, name: original.name };
    this.pause();
    this.jobs.cancel(this.songKey);
    const token = ++this.generation;
    const settings = { original, voiceless: null, offsets: { ...record?.offsets, voiceless: 0 }, base: 'voiceless' };
    Object.assign(this, { loading: true, error: '', guide: false });
    this.notify();
    try {
      // Primero el original: si se cierra la app a medias, no hay que volver a buscarlo.
      await this.store.updateSettings(song, settings);
      this.jobs.add(song, source);
      if (token !== this.generation) return true;
      this.releaseMedia();
      this.record = { ...this.record, ...settings };
      this.base = 'voiceless';
      this.offsetMs = 0;
      return true;
    } catch (error) {
      if (token === this.generation) this.error = error.name === 'QuotaExceededError' ? 'No queda espacio en el dispositivo. Lo que ya tenías guardado sigue ahí.' : 'No se ha podido guardar la canción. Vuelve a intentarlo.';
      return false;
    } finally { if (token === this.generation) { this.loading = false; this.notify(); } }
  }

  cancelStrip() { return this.jobs.cancel(this.songKey); }

  async jobChanged(event, result) {
    const { songKey } = this;
    if (event === 'error') this.error = result?.message || 'No se ha podido quitar la voz. Vuelve a intentarlo.';
    if (event !== 'done') { this.notify(); return; }
    // Puede acabar justo mientras se abre la canción: se espera para no pisar lo que se está leyendo.
    await this.songLoadPromise;
    if (this.songKey !== songKey) return;
    this.record = { ...this.record, ...result };
    this.error = '';
    if (this.base === 'voiceless') await this.reopen(0);
    else this.notify();
  }

  /** Con la voz original de fondo, para aprenderse la canción, o sin ella. Sigue por donde iba. */
  async setGuide(on) {
    if (Boolean(on) === this.guide || this.base !== 'voiceless' || !this.original || this.loading) return;
    const { playing, currentTimeMs } = this;
    this.pause();
    this.guide = Boolean(on);
    await this.reopen(currentTimeMs);
    if (playing) await this.play();
  }

  /** Vuelve a abrir la grabación que toca y se pone en su sitio. */
  async reopen(position) {
    const token = ++this.generation;
    this.cancelCandidate?.();
    this.loading = true;
    this.notify();
    try { await this.openTake(token); }
    catch (error) { if (token === this.generation && error.name !== 'AbortError') this.error = error.message; }
    if (token !== this.generation) return;
    this.loading = false;
    this.seek(position);
  }

  /** Borra la grabación de la base elegida. Los tiempos de la letra se conservan. */
  async removeFile() {
    if (!this.song || this.loading) return false;
    this.pause();
    if (this.base === 'voiceless') this.jobs.cancel(this.songKey);
    const token = ++this.generation;
    const settings = this.base === 'voiceless' ? { original: null, voiceless: null, offsets: { ...this.record?.offsets, voiceless: 0 } } : { blob: null, name: null, offsetMs: 0 };
    this.loading = true;
    this.notify();
    try {
      await this.store.updateSettings(this.song, settings);
      if (token !== this.generation) return false;
      this.releaseMedia();
      this.record = this.record ? { ...this.record, ...settings } : null;
      this.offsetMs = 0;
      this.error = '';
      return true;
    } catch (error) { if (token === this.generation) this.error = error.message; return false; }
    finally { if (token === this.generation) { this.loading = false; this.notify(); } }
  }

  // ── Velocidad, tono y volumen ─────────────────────────────────────────────

  boundTempo(value) { return Math.round(bounded(value, 40, 220, this.baseTempoBpm) * 100) / 100; }

  setTempoBpm(value) {
    const next = this.boundTempo(bounded(value, 40, 220, this.tempoBpm));
    if (next === this.tempoBpm) return;
    this.tempoBpm = next;
    if (this.media) this.media.audio.playbackRate = this.playbackRate;
    this.band?.setRate(this.playbackRate);
    this.notify();
  }

  setTranspose(value) {
    const next = Math.round(bounded(value, -12, 12, this.transposeSemitones));
    if (next === this.transposeSemitones) return;
    this.transposeSemitones = next;
    this.band?.setTranspose(next);
    this.notify();
  }

  setVolume(value) {
    this.volume = bounded(value, 0, 1, this.volume);
    if (this.media) this.media.audio.volume = this.volume;
    this.band?.setVolume(this.bandVolume);
    this.notify();
  }

  setOffsetMs(value) { this.offsetMs = bounded(value, -600000, 600000); this.notify(); }

  speedSettings() { return { tempoBpm: this.tempoBpm, rate: this.playbackRate }; }
  async saveSettings() {
    if (!this.song) return;
    const token = this.generation;
    const settings = { volume: this.volume, base: this.base, bandStyle: this.bandStyle, ...this.speedSettings() };
    if (this.base === 'karaoke') settings.offsetMs = this.offsetMs;
    else if (this.base === 'voiceless') settings.offsets = { ...this.record?.offsets, voiceless: this.offsetMs };
    try {
      await this.store.updateSettings(this.song, settings);
      if (token === this.generation) this.record = { ...this.record, ...settings };
    } catch (_) { if (token === this.generation) { this.error = 'No se ha podido guardar el ajuste para la próxima vez.'; this.notify(); } }
  }

  // ── Reproducción ──────────────────────────────────────────────────────────

  async play() {
    if (!this.ready) return false;
    if (this.playing) return true;
    this.error = '';
    if (this.currentTimeMs >= this.durationMs) this.seek(0);
    const token = ++this.transportGeneration;
    this.starting = true;
    this.notify();
    try {
      // Nada de esperas antes de esta línea: Safari solo deja empezar a sonar dentro del toque.
      preparePlayback();
      const started = this.usesBand ? await this.prepareBand().play() : (await this.media.audio.play(), true);
      if (token !== this.transportGeneration) return false;
      if (!started) return false;
      this.playing = true;
      this.notify();
      return true;
    } catch (error) {
      if (token !== this.transportGeneration) return false;
      this.pause();
      this.error = error.name === 'NotAllowedError' ? 'Pulsa el play otra vez para dejar que suene.'
        : this.usesBand ? 'No se han podido cargar los instrumentos. Conéctate una vez y se quedan guardados.'
          : 'No se ha podido empezar. Vuelve a intentarlo.';
      this.notify();
      return false;
    } finally {
      if (token === this.transportGeneration) { this.starting = false; this.tuning = null; this.notify(); }
    }
  }

  pause() {
    this.transportGeneration++;
    this.playing = false;
    this.starting = false;
    this.media?.audio.pause();
    this.band?.pause();
    if (this.lateSheet) this.sheetChanged();
    if (this.lateLyrics) { this.lateLyrics = false; this.readRecording(); }
    this.notify();
  }

  seek(ms) {
    const position = bounded(ms, 0, this.durationMs);
    if (this.usesBand) this.prepareBand()?.seek(position / this.bandLine.beatMs);
    else if (this.media) this.media.audio.currentTime = position / 1000;
    this.notify();
  }

  // ── Letra y melodía aportadas ─────────────────────────────────────────────

  async importLyrics(file) {
    if (!this.song || this.loading) return false;
    const song = this.song;
    const token = this.generation;
    this.loading = true;
    this.notify();
    try {
      if (!file?.size || file.size > 1024 * 1024) throw new Error('Elige un archivo LRC no vacío de hasta 1 MB.');
      const lyricCues = parseLrc(await file.text(), this.usesBand ? 0 : this.durationMs);
      if (token !== this.generation) return false;
      await this.store.updateSettings(song, { lyricCues });
      if (token !== this.generation) return false;
      this.pause();
      song.lyricCues = lyricCues;
      this.readSheet();
      this.error = '';
      return true;
    } catch (error) {
      if (token === this.generation) this.error = error.message;
      return false;
    } finally {
      if (token === this.generation) { this.loading = false; this.notify(); }
    }
  }

  async importReference(file) {
    if (!this.song || this.loading) return false;
    const song = this.song, token = this.generation;
    this.loading = true; this.error = ''; this.notify();
    try {
      if (!file?.size || file.size > 1024 * 1024) throw new Error('Elige una melodía en TXT o JSON de hasta 1 MB.');
      const reference = parseVocalReference(await file.text());
      if (token !== this.generation) return false;
      const settings = { vocalMelody: reference.vocalMelody, referenceSource: reference.source, referenceInfo: reference.referenceInfo };
      if (reference.lyricCues) settings.lyricCues = reference.lyricCues;
      await this.store.updateSettings(song, settings);
      if (token !== this.generation) return false;
      this.pause(); Object.assign(song, settings);
      this.readSheet();
      return true;
    } catch (error) { if (token === this.generation) this.error = error.message; return false; }
    finally { if (token === this.generation) { this.loading = false; this.notify(); } }
  }

  releaseMedia(media = this.media) {
    if (!media) return;
    media.audio.onended = media.audio.onerror = media.audio.onloadedmetadata = media.audio.onpause = null;
    media.audio.pause();
    media.audio.removeAttribute('src');
    media.audio.load();
    URL.revokeObjectURL(media.url);
    if (this.media === media) this.media = null;
  }

  destroy() {
    this.generation++;
    this.leaveJobs();
    this.pause();
    this.cancelCandidate?.();
    this.releaseMedia();
    this.band?.destroy();
    this.band = null;
    this.store.close();
    this.onChange = this.onEnded = () => {};
  }
}
