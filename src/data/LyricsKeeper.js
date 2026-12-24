/**
 * @file LyricsKeeper.js
 * @description Trae las letras que faltan de muchas canciones, para tenerlas sin conexión: las de una lista cuando se
 * pide y, sin pedirlo, las de las favoritas y los repertorios. LRCLIB es gratis y de todos: se le pregunta de una en
 * una, con una pausa en medio y nunca más de cien canciones seguidas.
 */
import { events } from '../core/EventBus.js';
import { bringLyrics, lyricsState } from './MissingLyrics.js';
import { lacksLyrics } from './SongLyrics.js';

export const AT_ONCE = 100;
const PAUSE_MS = 350; const TRIED_KEY = 'lyrics_not_found_v1'; const AGAIN_AFTER = 30 * 86_400_000; const GIVE_UP = 4;
const wait = (ms, signal) => new Promise(resolve => { const timer = setTimeout(resolve, ms); signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true }); });
const nameOf = song => `${song.title}|${song.artist || ''}`.toLowerCase();

export class LyricsKeeper {
  /** @param {{open: (target: object) => Promise<{song, page}>}} options `open`, cómo se consigue una canción con su hoja */
  constructor({ open, pause = PAUSE_MS, bring = bringLyrics } = {}) { Object.assign(this, { open, pause, bring }); this.running = null; }

  /** Las que LRCLIB no tiene o son instrumentales: no se vuelve a preguntar en un mes. */
  get tried() { try { return JSON.parse(localStorage.getItem(TRIED_KEY)) || {}; } catch { return {}; } }
  remember(song) {
    const all = Object.fromEntries(Object.entries({ ...this.tried, [nameOf(song)]: Date.now() }).filter(([, when]) => Date.now() - when < AGAIN_AFTER).slice(-3000));
    try { localStorage.setItem(TRIED_KEY, JSON.stringify(all)); } catch { /* se preguntará otra vez */ }
  }

  /** Las de una lista a las que todavía les falta la letra. */
  missing(songs) { const { tried } = this; return songs.filter(song => song && !song.hasLyrics && song.catalogId && !(Date.now() - tried[nameOf(song)] < AGAIN_AFTER)); }

  /**
   * @param {object[]} songs como las da `SongSearch` @param {string} id de qué lista son
   * @returns {Promise<{done: number, total: number, stopped: ''|'offline'|'failed'|'cancelled'}>}
   */
  async save(songs, id = '') {
    if (this.running) { this.running.stop.abort(); await this.running.promise; }
    const wanted = this.missing(songs).slice(0, AT_ONCE); const run = { id, done: 0, total: wanted.length, stop: new AbortController() };
    this.running = run; run.promise = this.work(run, wanted).finally(() => { if (this.running === run) this.running = null; events.emit('lyrics:kept', { id, done: run.done, total: run.total, isOver: true }); });
    return run.promise;
  }

  async work(run, wanted) {
    const { signal } = run.stop; let failed = 0; const tell = () => events.emit('lyrics:kept', { id: run.id, done: run.done, total: run.total, isOver: false }); tell();
    for (const target of wanted) {
      if (signal.aborted) return { ...run, stopped: 'cancelled' };
      if (globalThis.navigator?.onLine === false) return { ...run, stopped: 'offline' };
      try {
        const { song, page } = await this.open({ id: target.id, title: target.title, artist: target.artist });
        if (song && lacksLyrics(page)) {
          await this.bring(song, page); const state = lyricsState(song);
          if (state === 'failed' || state === 'offline') throw new Error(state);
          if (state !== 'found') this.remember(target);
        }
        failed = 0;
      } catch (error) { failed += 1; console.warn('[Letras]', target.title, error.message); if (failed >= GIVE_UP) return { ...run, stopped: globalThis.navigator?.onLine === false ? 'offline' : 'failed' }; }
      run.done += 1; tell(); await wait(this.pause * (1 + failed * 4), signal);
    }
    return { ...run, stopped: '' };
  }

  cancel(id) { if (this.running && (id === undefined || this.running.id === id)) this.running.stop.abort(); }

  /** Las favoritas y los repertorios se completan solos, si no se está ahorrando datos ni guardando otra lista. */
  keepUp(songs) { if (!this.running && globalThis.navigator?.onLine !== false && !globalThis.navigator?.connection?.saveData && this.missing(songs).length) void this.save(songs, 'solas'); }
}
