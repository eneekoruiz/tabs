/**
 * @file VoiceJobs.js
 * @description Las canciones a las que se les está quitando la voz, una detrás de otra. No depende de
 * ninguna pantalla: se puede cambiar de canción o irse a otra parte de la app, y al terminar cada
 * una se guarda en su sitio, con lo que se ha aprendido de su voz: qué notas canta y cuándo.
 */
import { KaraokeBackingStore, karaokeSongKey } from '../../data/KaraokeBackingStore.js';
import { findSyncedLyrics } from '../../data/SyncedLyrics.js';
import { voiceActivity } from './LyricSync.js';
import { listen, sungNotes } from './VoiceAnalysis.js';
import { removeVoice } from './VoiceRemover.js';

/** Qué se canta y cuándo. La voz no se guarda: ocupa mucho y con esto basta. */
export async function studyVoice(voice, options) {
  const heard = await listen(voice, options);
  return { notes: sungNotes(heard), activity: Uint8Array.from(voiceActivity(heard), value => Math.round(value * 255)) };
}

/** Que el móvil no se apague a medias: al bloquearse la pantalla, el navegador para el trabajo. */
function keepAwake() {
  let lock = null, over = false;
  const ask = () => {
    if (over || document.hidden) return;
    globalThis.navigator?.wakeLock?.request('screen').then(got => { if (over) void got.release(); else lock = got; }, () => {});
  };
  if (typeof document === 'undefined') return () => {};
  ask();
  document.addEventListener('visibilitychange', ask);
  return () => { over = true; document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => {}); };
}

const DONE_KEY = 'tc_voiceless';
/** Las canciones a las que ya se les ha quitado la voz en este dispositivo, de la última a la primera. */
export const voicelessSongs = () => { try { const list = JSON.parse(localStorage.getItem(DONE_KEY)); return Array.isArray(list) ? list : []; } catch { return []; } };
function keepDone({ title, artist = '' }) { try { localStorage.setItem(DONE_KEY, JSON.stringify([{ title, artist }, ...voicelessSongs().filter(song => song.title !== title || song.artist !== artist)].slice(0, 500))); } catch { /* sin almacenamiento, solo se pierde la lista */ } }

export class VoiceJobs {
  constructor({ store = new KaraokeBackingStore(), remove = removeVoice, study = studyVoice, findLyrics = findSyncedLyrics } = {}) {
    Object.assign(this, { store, remove, study, findLyrics });
    this.queue = [];
    this.running = null;
    this.listeners = new Set();
  }

  /**
   * @param {(job:object, event:'progress'|'done'|'error'|'cancel', result?:object)=>void} listener
   * @returns {()=>void} para dejar de escuchar
   */
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  tell(job, event, result) { for (const listener of [...this.listeners]) listener(job, event, result); }

  /** El trabajo pendiente de una canción, si lo hay. */
  of(key) { return this.queue.find(job => job.key === key) || null; }

  /** @param {{blob:Blob,name:string}} source la canción con su voz */
  add(song, source) {
    const key = karaokeSongKey(song);
    this.cancel(key);
    const { title, artist, id, recordingId, versionId, versionIndex } = song;
    const job = {
      key, song, source, place: { title, artist, id, recordingId, versionId, versionIndex },
      state: { phase: 'queue', done: 0, secondsLeft: null }, controller: new AbortController(),
    };
    // Es algo suyo y ha costado hacerlo: que el navegador no lo borre por su cuenta si falta espacio.
    void globalThis.navigator?.storage?.persist?.().catch(() => {});
    this.queue.push(job);
    this.tell(job, 'progress');
    void this.next();
    return job;
  }

  cancel(key) {
    const job = this.of(key);
    if (!job) return false;
    this.queue = this.queue.filter(other => other !== job);
    job.controller.abort();
    this.tell(job, 'cancel');
    return true;
  }

  async next() {
    if (this.running || !this.queue.length) return;
    const job = this.queue[0];
    const { signal } = job.controller;
    const release = keepAwake();
    this.running = job;
    let event = 'done', result;
    try {
      const step = state => { job.state = state; this.tell(job, 'progress'); };
      const { blob, seconds, voice } = await this.remove(job.source.blob, { signal, onProgress: step });
      step({ phase: 'listen', done: 1, secondsLeft: null });
      // La música ya está: si algo de esto falla, se canta igual, con la letra por cálculo y sin puntuar.
      const [heard, cues] = await Promise.all([
        this.study(voice, { signal }).catch(() => ({})),
        job.song.lyricCues?.length ? undefined : this.findLyrics(job.song, seconds).catch(() => undefined),
      ]);
      if (signal.aborted) throw new DOMException('Cancelado', 'AbortError');
      result = { voiceless: { blob, name: job.source.name, seconds, ...heard }, ...(cues === undefined ? {} : { cues: cues || { lines: [] } }) };
      await this.store.updateSettings(job.place, result); keepDone(job.song);
    } catch (error) {
      event = 'error';
      result = error?.name === 'QuotaExceededError'
        ? new Error('No queda espacio en el dispositivo para guardar la canción sin voz.') : error;
    }
    release();
    this.running = null;
    if (!signal.aborted) {
      this.queue = this.queue.filter(other => other !== job);
      this.tell(job, event, result);
    }
    void this.next();
  }
}

/** La cola de la app: una sola, la usan todas las pantallas. */
export const voiceJobs = new VoiceJobs();
