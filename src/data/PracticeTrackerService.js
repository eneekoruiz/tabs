/**
 * Cuánto se ha practicado de verdad: segundos por día y por canción, guardados en este
 * dispositivo. Cuenta el tiempo con una canción abierta en pantalla. Tras diez minutos sin
 * tocarla, sin scroll y sin metrónomo, se da por hecho que nadie está tocando.
 */
import { events } from '../core/EventBus.js';

const KEY = 'tc_practice_v2';
const OLD_KEYS = { stats: 'agy_practice_stats_v1', sessions: 'agy_practice_sessions_v1', milestones: 'agy_practice_milestones_v1' };
const TICK_MS = 5000;
const SAVE_MS = 30_000;
const IDLE_MS = 10 * 60_000;
/** Con un minuto, el día ya cuenta para la racha. */
const DAY_COUNTS = 60;

const pad = number => String(number).padStart(2, '0');
/** El día en la hora de quien toca: de madrugada, en UTC todavía es ayer. */
export const dayKey = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const dayDate = key => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day, 12); };
const addDays = (key, count) => { const date = dayDate(key); date.setDate(date.getDate() + count); return dayKey(date); };
const songKey = ({ title, artist }) => `${title}|${artist}`.toLowerCase();

/** 45 min · 1 h · 1 h 20 min */
export function formatMinutes(minutes) {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  return `${Math.floor(total / 60)} h${total % 60 ? ` ${total % 60} min` : ''}`;
}

/** Días seguidos hasta hoy (o hasta ayer, si hoy aún no se ha tocado) y la mejor racha. */
export function streaksOf(days, today = dayKey()) {
  const played = new Set(Object.keys(days).filter(day => days[day] >= DAY_COUNTS));
  const run = (day, step) => { let count = 0; for (let at = day; played.has(at); at = addDays(at, step)) count++; return count; };
  const best = [...played].filter(day => !played.has(addDays(day, -1))).reduce((longest, day) => Math.max(longest, run(day, 1)), 0);
  return { current: run(played.has(today) ? today : addDays(today, -1), -1), best };
}

/**
 * Las versiones anteriores traían práctica inventada de fábrica: siete días, tres canciones
 * y dos minutos por cada canción abierta. Se quita eso y se conserva lo que se tocó.
 */
export function fromVersion1({ stats, sessions } = {}) {
  const practice = { days: {}, songs: {} };
  const list = Array.isArray(sessions) ? sessions.filter(item => /^\d{4}-\d\d-\d\d$/.test(item?.date) && Number.isFinite(item.minutes)) : [];
  const isSeed = item => item.song === 'Práctica diaria';
  const seededToday = list.filter(isSeed).map(item => item.date).sort().at(-1);
  for (const item of list) {
    const minutes = !isSeed(item) ? item.minutes : item.date === seededToday ? item.minutes - 25 : 0;
    if (minutes > 0) practice.days[item.date] = minutes * 60;
  }
  const seeds = { Blackbird: 45, 'Dust in the Wind': 32, Wonderwall: 68 };
  for (const [title, info] of Object.entries(stats?.songsPracticed || {})) {
    const minutes = Number(info?.totalMinutes) - (seeds[title] ?? 2);
    if (!(minutes > 0)) continue;
    const song = { title, artist: info.artist === 'Desconocido' ? '' : String(info.artist || '') };
    practice.songs[songKey(song)] = { ...song, seconds: minutes * 60, last: stats.lastPracticeDate || dayKey() };
  }
  return practice;
}

const readJson = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };

export class PracticeTrackerService {
  constructor() {
    this.song = null;
    this.onSongScreen = false;
    this.isBusy = false;
    this.isSinging = false;
    this.lastTouch = performance.now();
    this.unsaved = 0;
    this.load();
    this.initEvents();
  }

  load() {
    const saved = readJson(KEY);
    this.practice = { days: { ...saved?.days }, songs: { ...saved?.songs } };
    if (saved) return;
    const old = { stats: readJson(OLD_KEYS.stats), sessions: readJson(OLD_KEYS.sessions) };
    if (old.stats || old.sessions) { this.practice = fromVersion1(old); this.save(); }
    try { Object.values(OLD_KEYS).forEach(key => localStorage.removeItem(key)); } catch { /* sin almacenamiento no hay nada que limpiar */ }
  }

  save() {
    this.unsaved = 0;
    try { localStorage.setItem(KEY, JSON.stringify(this.practice)); } catch { /* lleno o en modo privado: se pierde la cuenta, no la canción */ }
  }

  initEvents() {
    const onSong = song => { if (song?.title) this.song = { title: song.title, artist: song.artist || '' }; };
    events.on('song:loaded', onSong);
    events.on('ui:loadLyricsSong', onSong);
    events.on('ui:switchTab', tab => { this.onSongScreen = tab === 'player'; this.update(); });
    events.on('song:stateChanged', ({ isAutoScrolling, isRecording, metronome }) => { this.isBusy = Boolean(isAutoScrolling || isRecording || metronome?.isRunning); });
    events.on('vocalCoach:started', () => { this.isSinging = true; this.update(); });
    events.on('vocalCoach:stopped', () => { this.isSinging = false; this.update(); });
    const touched = () => { this.lastTouch = performance.now(); };
    ['pointerdown', 'keydown', 'wheel'].forEach(type => addEventListener(type, touched, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', () => this.update());
    addEventListener('pagehide', () => { this.tick(); this.save(); });
  }

  get shouldCount() { return !document.hidden && (this.onSongScreen || this.isSinging); }

  /** Arranca o para el reloj según lo que haya en pantalla. */
  update() {
    if (this.shouldCount === Boolean(this.timer)) return;
    if (this.timer) {
      this.tick();
      clearInterval(this.timer);
      this.timer = null;
      this.save();
      return;
    }
    this.lastTouch = this.lastTick = performance.now();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  tick() {
    if (!this.timer) return;
    const now = performance.now();
    // Con el móvil bloqueado el reloj se congela: al volver, ese hueco no es práctica.
    const elapsed = Math.min(now - this.lastTick, TICK_MS * 2);
    this.lastTick = now;
    if (!this.isBusy && !this.isSinging && now - this.lastTouch > IDLE_MS) return;
    this.add(elapsed / 1000, this.onSongScreen ? this.song : null);
    this.unsaved += elapsed;
    if (this.unsaved >= SAVE_MS) this.save();
  }

  add(seconds, song = null) {
    const today = dayKey();
    this.practice.days[today] = (this.practice.days[today] || 0) + seconds;
    if (!song?.title) return;
    const key = songKey(song);
    const known = this.practice.songs[key] || { title: song.title, artist: song.artist || '', seconds: 0 };
    this.practice.songs[key] = { ...known, seconds: known.seconds + seconds, last: today };
  }

  /** Tiempo de una herramienta que no está en la pantalla de la canción, como el bucle. */
  recordSession({ songTitle, artist = '', minutes = 0 } = {}) {
    if (this.timer || !(minutes > 0)) return;
    this.add(minutes * 60, songTitle ? { title: songTitle, artist } : null);
    this.save();
  }

  getSummary() {
    this.tick();
    const { days, songs } = this.practice;
    const minutesOf = list => Math.round(list.reduce((sum, day) => sum + (days[day] || 0), 0) / 60);
    const today = dayKey();
    const { current, best } = streaksOf(days, today);
    return {
      totalMinutes: minutesOf(Object.keys(days)),
      weekMinutes: minutesOf(Array.from({ length: 7 }, (_, index) => addDays(today, -index))),
      todayMinutes: minutesOf([today]),
      currentStreak: current,
      bestStreak: best,
      songs: Object.keys(songs).length,
    };
  }

  /** Los últimos días, del más antiguo a hoy. */
  getDays(count = 14) {
    const today = dayKey();
    return Array.from({ length: count }, (_, index) => {
      const day = addDays(today, index - count + 1);
      return { day, minutes: Math.round((this.practice.days[day] || 0) / 60), isToday: day === today };
    });
  }

  getTopSongs(limit = 5) {
    return Object.values(this.practice.songs)
      .filter(song => song.seconds >= DAY_COUNTS)
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, limit)
      .map(song => ({ ...song, minutes: Math.round(song.seconds / 60) }));
  }

  exportData() { return JSON.parse(JSON.stringify({ version: 2, ...this.practice })); }

  /** Junta la copia con lo que haya: de cada día y canción se queda lo mayor, así restaurar dos veces no suma doble. */
  importData(data) {
    if (!data) return false;
    const incoming = data.version === 2 ? data : fromVersion1(data);
    const { days, songs } = this.practice;
    for (const [day, seconds] of Object.entries(incoming.days || {})) {
      if (/^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(seconds)) days[day] = Math.max(days[day] || 0, seconds);
    }
    for (const song of Object.values(incoming.songs || {})) {
      if (typeof song?.title !== 'string' || !Number.isFinite(song.seconds)) continue;
      const entry = { title: song.title, artist: String(song.artist || ''), seconds: song.seconds, last: String(song.last || dayKey()) };
      const key = songKey(entry);
      if (!songs[key] || songs[key].seconds < entry.seconds) songs[key] = entry;
    }
    this.save();
    return true;
  }
}

export const practiceTrackerService = new PracticeTrackerService();
