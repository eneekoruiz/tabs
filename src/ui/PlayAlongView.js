// Vista Play Along: sigue la canción compás a compás. Arriba los acordes (con su diagrama),
// en el centro las celdas de rasgueo coloreadas por acorde con la letra debajo, abajo las
// secciones y el transporte. El motor (PlayAlongEngine) toca de verdad lo que se ve.
import { buildPlayAlong, chordAtCell, patternsForMeter, suggestPattern } from '../playalong/PlayAlongModel.js';
import { PlayAlongEngine } from '../playalong/PlayAlongEngine.js';
import { timingFor } from '../data/catalog/PlayAlongTiming.js';
import { feelFor } from '../data/catalog/PlayAlongFeel.js';
import { measureTiming, toTiming } from '../playalong/RecordingTiming.js';
import { chordEngine } from '../tools/ChordEngine.js';
import { escapeHTML } from '../utils/sanitize.js';
import { trapModalFocus } from './ModalFocus.js';

const PREFS_KEY = 'playalong_prefs_v1';
// Lo que el usuario ajusta en una canción (tempo marcado, patrón) es de esa canción:
// no debe cambiar cómo arrancan las demás.
const SONG_PREFS_KEY = 'playalong_song_prefs_v1';
const songKey = song => `${song?.title || ''}|${song?.artist || ''}`.trim().toLowerCase();
function loadSongPrefs(song) {
  try { return JSON.parse(localStorage.getItem(SONG_PREFS_KEY) || '{}')[songKey(song)] || {}; } catch { return {}; }
}
// Ritmo medido con la grabación para canciones que no son del catálogo: se mide una vez
// con conexión y queda guardado para tocar sin ella.
const TIMING_CACHE_KEY = 'playalong_recording_timing_v1';
function loadRecordingTiming(song) {
  try { return JSON.parse(localStorage.getItem(TIMING_CACHE_KEY) || '{}')[songKey(song)] || null; } catch { return null; }
}
function saveRecordingTiming(song, timing) {
  try {
    const all = JSON.parse(localStorage.getItem(TIMING_CACHE_KEY) || '{}');
    all[songKey(song)] = timing;
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - 200))) delete all[old];
    localStorage.setItem(TIMING_CACHE_KEY, JSON.stringify(all));
  } catch { /* modo privado o sin espacio */ }
}

function saveSongPrefs(song, partial) {
  try {
    const all = JSON.parse(localStorage.getItem(SONG_PREFS_KEY) || '{}');
    all[songKey(song)] = { ...(all[songKey(song)] || {}), ...partial };
    localStorage.setItem(SONG_PREFS_KEY, JSON.stringify(all));
  } catch { /* modo privado */ }
}
const SPEEDS = [0.5, 0.6, 0.75, 0.9, 1, 1.1, 1.25];

const ARROW_DOWN = '<svg viewBox="0 0 16 24" aria-hidden="true"><path d="M8 3v15m-5-5 5 6 5-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ARROW_UP = '<svg viewBox="0 0 16 24" aria-hidden="true"><path d="M8 21V6m-5 5 5-6 5 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICONS = {
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  restart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14M19 5.5v13L9 12z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  loop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a5 5 0 0 1 5-5h9m-3-3 3 3-3 3M20 12a5 5 0 0 1-5 5H6m3 3-3-3 3-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  tune: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};

function loadPrefs() {
  try { return { ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return {}; }
}

export class PlayAlongView {
  /**
   * @param {object} song canción con lyricsChords, tempo y timeSignature
   * @param {{transpose?:number, instrument?:string, onClose?:Function}} options
   */
  constructor(song, { transpose = 0, instrument = 'guitar', onClose = () => {} } = {}) {
    this.song = song;
    this.onCloseCb = onClose;
    const prefs = loadPrefs();
    this.prefs = {
      speed: SPEEDS.includes(prefs.speed) ? prefs.speed : 1,
      barsPerChord: [1, 2].includes(prefs.barsPerChord) ? prefs.barsPerChord : 1,
      countIn: prefs.countIn !== false,
      trainer: prefs.trainer === true,
      mix: { guitar: true, bass: true, drums: true, click: false, ...(prefs.mix || {}) },
      instrument: ['guitar', 'ukulele', 'piano'].includes(instrument) ? instrument : 'guitar',
    };
    this.transpose = Number.isInteger(transpose) ? transpose : 0;
    this.songPrefs = loadSongPrefs(song);
    this.recordingTiming = timingFor(song) || loadRecordingTiming(song);
    this.tempoOverride = Number.isFinite(this.songPrefs.tempo) ? this.songPrefs.tempo : null;
    this.loopOn = false;
    this.loopSection = null;
    this.activeBar = -1;
    this.activeRow = -1;
    this.userScrolledAt = 0;
    this.engine = new PlayAlongEngine({
      onEnded: () => this._onEnded(),
      onInterrupted: () => {
        this._syncPlayButton();
        const status = this.root?.querySelector('#paStatus');
        if (status) status.textContent = 'El sistema ha pausado el audio. Pulsa reproducir para seguir desde aquí.';
      },
      onSpeedChange: speed => this._showSpeed(speed, true),
    });
    this._raf = null;
    this._taps = [];
  }

  _savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...this.prefs, instrument: undefined })); } catch { /* modo privado */ }
  }

  _build() {
    const song = this.tempoOverride ? { ...this.song, tempo: this.tempoOverride } : this.song;
    // Las canciones del catálogo traen cuánto dura cada línea en la grabación.
    this.model = buildPlayAlong(song, { transpose: this.transpose, barsPerChord: this.prefs.barsPerChord, timing: this._usableTiming() });
    this.patterns = patternsForMeter(this.model.meter);
    const saved = this.songPrefs.pattern;
    this.pattern = this.patterns.find(p => p.id === saved) || suggestPattern(this.model.meter, this.model.tempo, { ...this.song, feel: feelFor(this.song) });
    const wasCell = this.engine.isPlaying ? this.engine.position() : this.engine.cursorCell;
    const wasPlaying = this.engine.isPlaying;
    this.engine.load(this.model, { instrument: this.prefs.instrument });
    this.engine.setPattern(this.pattern.cells);
    this.engine.setSpeed(this.prefs.speed);
    this.engine.setMix(this.prefs.mix);
    this.engine.setCountIn(this.prefs.countIn);
    this._applyTrainer();
    this.engine.cursorCell = Math.max(0, Math.min(this.model.totalCells - 1, Math.floor(wasCell || 0)));
    return wasPlaying;
  }

  open() {
    this._build();
    const root = document.createElement('div');
    root.className = 'pa-overlay';
    root.id = 'playAlongView';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'paTitle');
    document.body.appendChild(root);
    document.body.classList.add('pa-open');
    this.root = root;
    root.playAlong = this; // acceso para pruebas y depuración
    this._render();
    this._releaseFocus = trapModalFocus(root, { onClose: () => this.close(), initialFocus: root.querySelector('#paPlay') });
    this._onKey = event => this._handleKey(event);
    root.addEventListener('keydown', this._onKey);
    this._loop();
    if (!this.recordingTiming) this._measureRecording();
    return this;
  }

  // Una medida solo vale para la hoja con la que se hizo.
  _usableTiming() {
    const timing = this.recordingTiming;
    if (!timing) return null;
    const lines = buildPlayAlong(this.song).lyricLines.length;
    return timing.lineCount === lines ? timing : null;
  }

  async _measureRecording() {
    const { title, artist } = this.song || {};
    if (!title || !artist || !navigator.onLine || typeof fetch !== 'function') return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const url = `https://lrclib.net/api/get?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return;
      const data = await response.json();
      if (!data?.syncedLyrics || !this.root) return;
      const timing = toTiming(measureTiming(this.song, { synced: data.syncedLyrics, duration: data.duration }));
      if (!timing) return;
      saveRecordingTiming(this.song, timing);
      this.recordingTiming = timing;
      if (this.engine.isPlaying) { this._timingPending = true; return; }
      this._rebuild(false);
      const status = this.root.querySelector('#paStatus');
      if (status) status.textContent = 'Ritmo ajustado a la grabación original.';
    } catch { /* sin conexión o sin letra sincronizada: se queda la estimación */ }
    finally { clearTimeout(timer); }
  }

  close() {
    if (!this.root) return;
    cancelAnimationFrame(this._raf);
    this.engine.destroy();
    this.root.removeEventListener('keydown', this._onKey);
    this._releaseFocus?.();
    this.root.remove();
    this.root = null;
    document.body.classList.remove('pa-open');
    this.onCloseCb();
  }

  // ---------- Render ----------

  _render() {
    const m = this.model;
    const song = this.song;
    const tempoLabel = `${Math.round(m.tempo)} BPM${m.tempoKnown || this.tempoOverride ? '' : m.tempoSource === 'duration' ? ' (según la duración)' : ' (sin dato)'}`;
    this.root.innerHTML = `
      <div class="pa-shell">
        <header class="pa-head">
          <button class="pa-icon-btn" id="paClose" type="button" aria-label="Cerrar Play Along">${ICONS.close}</button>
          <div class="pa-head-text">
            <p class="pa-kicker">Play Along</p>
            <h2 id="paTitle">${escapeHTML(song.title || 'Canción')}</h2>
            <p class="pa-meta">${escapeHTML(song.artist || '')} · <span id="paTempoLabel">${tempoLabel}</span> · ${m.meter.label}${this.transpose ? ` · tono ${this.transpose > 0 ? '+' : ''}${this.transpose}` : ''}</p>
          </div>
          <button class="pa-icon-btn" id="paSettingsBtn" type="button" aria-label="Ajustes de Play Along" aria-expanded="false" aria-controls="paSettings">${ICONS.tune}</button>
        </header>

        <section class="pa-chords" aria-label="Acordes de la canción">
          <div class="pa-chord-strip" role="list">
            ${m.chords.map(chord => `
              <button class="pa-chord-card" role="listitem" type="button" data-chord="${escapeHTML(chord)}" style="--chord:${m.colorOf[chord]}" aria-label="Escuchar ${escapeHTML(chord)}">
                <span class="pa-chord-name">${escapeHTML(chord)}</span>
                <span class="pa-chord-diagram">${this._diagram(chord)}</span>
              </button>`).join('')}
          </div>
        </section>

        <div class="pa-now" aria-live="polite">
          <div class="pa-now-chord" id="paNowChord" style="--chord:${m.colorOf[m.chords[0]] || 'var(--tc-ink)'}">${escapeHTML(m.chords[0] || '')}</div>
          <div class="pa-now-side">
            <span class="pa-now-next" id="paNextChord"></span>
            <span class="pa-beats" id="paBeats" aria-hidden="true">${Array.from({ length: m.meter.beatsPerBar }, () => '<i></i>').join('')}</span>
          </div>
          <div class="pa-countin" id="paCountIn" aria-hidden="true"></div>
        </div>

        <main class="pa-sheet" id="paSheet" tabindex="0" aria-label="Compases con rasgueo y letra">
          ${this._sheetHtml()}
        </main>

        <nav class="pa-sections" aria-label="Secciones">
          ${m.sections.map(s => `<button type="button" class="pa-section-chip" data-section="${s.index}">${escapeHTML(s.label)}</button>`).join('')}
        </nav>

        <footer class="pa-transport">
          <button class="pa-pattern-btn" id="paPatternBtn" type="button" aria-label="Patrón de rasgueo: ${escapeHTML(this.pattern.label)}">
            <span class="pa-pattern-label">Rasgueo</span>
            <strong id="paPatternName">${escapeHTML(this.pattern.label)}</strong>
          </button>
          <button class="pa-icon-btn" id="paRestart" type="button" aria-label="Volver al principio">${ICONS.restart}</button>
          <button class="pa-play" id="paPlay" type="button" aria-label="Reproducir" aria-pressed="false">${ICONS.play}</button>
          <button class="pa-icon-btn" id="paLoop" type="button" aria-pressed="false" aria-label="Repetir la sección actual">${ICONS.loop}</button>
          <label class="pa-speed">
            <span class="pa-pattern-label">Velocidad</span>
            <select id="paSpeed" aria-label="Velocidad">
              ${SPEEDS.map(s => `<option value="${s}" ${s === this.prefs.speed ? 'selected' : ''}>${s}×</option>`).join('')}
            </select>
          </label>
        </footer>
        <p class="pa-status" id="paStatus" role="status">${this._statusText()}</p>
      </div>
      ${this._settingsHtml()}
    `;
    this._bind();
    this._cacheNodes();
    this._paintPosition(this.engine.cursorCell, true);
  }

  _diagram(chord) {
    try { return chordEngine.renderChordSVG(chord, { bare: true, instrument: this.prefs.instrument, displayName: '' }); } catch { return ''; }
  }

  _sheetHtml() {
    const m = this.model;
    const cpb = m.meter.cellsPerBar;
    let html = '';
    let lastSection = -1;
    m.rows.forEach((row, rowIndex) => {
      const first = m.bars[row[0]];
      if (first.section !== lastSection) {
        lastSection = first.section;
        const s = m.sections[first.section];
        html += `<h3 class="pa-section-title" data-section-title="${first.section}">${escapeHTML(s?.label || '')}</h3>`;
      }
      html += `<div class="pa-row" data-row="${rowIndex}">`;
      for (const barIndex of row) {
        const bar = m.bars[barIndex];
        html += `<div class="pa-bar" data-bar="${barIndex}" style="--cells:${cpb}">`;
        html += '<div class="pa-bar-chords">';
        for (const slot of bar.slots) {
          html += `<span class="pa-slot-name${slot.held ? ' is-held' : ''}" style="grid-column:${slot.startCell + 1} / ${slot.endCell + 1};--chord:${m.colorOf[slot.chord]}">${slot.held ? '' : escapeHTML(slot.chord)}</span>`;
        }
        html += '</div><div class="pa-cells">';
        for (let c = 0; c < cpb; c += 1) {
          const slot = bar.slots.find(s => c >= s.startCell && c < s.endCell) || bar.slots.at(-1);
          const stroke = this.pattern.cells[c % this.pattern.cells.length];
          const changeHere = slot && c === slot.startCell && !slot.held;
          const glyph = stroke === 'B' || stroke === 'T' ? '<b class="pa-finger" aria-hidden="true">p</b>' : stroke === 'P' ? '<b class="pa-finger is-treble" aria-hidden="true">i·m</b>' : stroke === 'D' || (stroke === '.' && changeHere) ? ARROW_DOWN : stroke === 'U' ? ARROW_UP : '<i class="pa-hold" aria-hidden="true"></i>';
          const beat = c % m.meter.cellsPerBeat === 0;
          html += `<span class="pa-cell${beat ? ' is-beat' : ''}${stroke === '.' && !changeHere ? ' is-rest' : ''}" data-cell="${c}" style="--chord:${slot ? m.colorOf[slot.chord] : 'var(--tc-line)'}">${glyph}</span>`;
        }
        html += '</div><div class="pa-lyrics">';
        for (const item of bar.lyrics) {
          html += `<span class="pa-word" data-cell="${item.cell}" data-span="${item.span}" style="flex:${item.span} 1 0">${escapeHTML(item.text)}</span>`;
        }
        html += '</div><span class="pa-playhead" aria-hidden="true"></span></div>';
      }
      html += '</div>';
    });
    if (!m.bars.length) html = '<p class="pa-empty">Esta versión no tiene acordes que seguir.</p>';
    return html;
  }

  _settingsHtml() {
    const p = this.prefs;
    const m = this.model;
    const toggle = (key, label) => `<button type="button" class="pa-toggle" data-mix="${key}" aria-pressed="${p.mix[key]}">${label}</button>`;
    return `
      <aside class="pa-settings" id="paSettings" hidden aria-label="Ajustes">
        <div class="pa-settings-card">
          <div class="pa-settings-head"><h3>Ajustes</h3><button class="pa-icon-btn" id="paSettingsClose" type="button" aria-label="Cerrar ajustes">${ICONS.close}</button></div>
          <fieldset class="pa-field"><legend>Patrón de rasgueo</legend>
            <div class="pa-pattern-list">
              ${this.patterns.map(pt => `
                <button type="button" class="pa-pattern-option" data-pattern="${pt.id}" aria-pressed="${pt.id === this.pattern.id}">
                  <strong>${escapeHTML(pt.label)}</strong>
                  <span class="pa-pattern-preview" aria-hidden="true">${[...pt.cells].map(ch => ch === 'D' ? '↓' : ch === 'U' ? '↑' : ch === 'B' || ch === 'T' ? 'p' : ch === 'P' ? 'i' : '·').join('')}</span>
                  <small>${escapeHTML(pt.hint)}</small>
                </button>`).join('')}
            </div>
          </fieldset>
          <fieldset class="pa-field"><legend>Qué suena</legend>
            <div class="pa-toggle-row">${toggle('guitar', this.prefs.instrument === 'piano' ? 'Piano' : this.prefs.instrument === 'ukulele' ? 'Ukelele' : 'Guitarra')}${toggle('bass', 'Bajo')}${toggle('drums', 'Batería')}${toggle('click', 'Clic')}</div>
            <p class="pa-help">Quita tu instrumento para tocar tú encima de la banda.</p>
          </fieldset>
          <fieldset class="pa-field"><legend>Instrumento</legend>
            <div class="pa-toggle-row">
              ${['guitar', 'ukulele', 'piano'].map(inst => `<button type="button" class="pa-toggle" data-inst="${inst}" aria-pressed="${p.instrument === inst}">${inst === 'guitar' ? 'Guitarra' : inst === 'ukulele' ? 'Ukelele' : 'Piano'}</button>`).join('')}
            </div>
          </fieldset>
          <fieldset class="pa-field pa-field-grid"><legend>Ritmo y tono</legend>
            <div class="pa-stepper"><span>Tempo</span><button type="button" id="paTempoDown" aria-label="Bajar tempo">−</button><output id="paTempoOut">${Math.round(m.tempo)}</output><button type="button" id="paTempoUp" aria-label="Subir tempo">+</button><button type="button" class="pa-tap" id="paTap">Marcar</button></div>
            <div class="pa-stepper"><span>Tono</span><button type="button" id="paKeyDown" aria-label="Bajar un semitono">−</button><output id="paKeyOut">${this.transpose > 0 ? '+' : ''}${this.transpose}</output><button type="button" id="paKeyUp" aria-label="Subir un semitono">+</button></div>
            <div class="pa-toggle-row">
              <button type="button" class="pa-toggle" id="paBars1" aria-pressed="${p.barsPerChord === 1}">1 compás por acorde</button>
              <button type="button" class="pa-toggle" id="paBars2" aria-pressed="${p.barsPerChord === 2}">2 compases</button>
              <button type="button" class="pa-toggle" id="paCountInToggle" aria-pressed="${p.countIn}">Cuenta atrás</button>
              <button type="button" class="pa-toggle" id="paTrainerToggle" aria-pressed="${p.trainer}">Subir tempo al repetir</button>
            </div>
            <p class="pa-help">Con «Subir tempo al repetir» y una sección en bucle, cada vuelta va un 5 % más rápida hasta el tempo original.</p>
            <p class="pa-help">${this.tempoOverride ? 'Tempo guardado para esta canción.' : m.tempoKnown ? 'El tempo viene de la ficha de la canción.' : m.tempoSource === 'duration' ? 'Tempo calculado con la duración de la grabación: si no cuadra, pulsa «Marcar» al ritmo del original y se recordará.' : 'Esta canción no trae tempo: pulsa «Marcar» al ritmo del original y se recordará.'} ${m.timed ? 'Cada línea dura lo mismo que en la grabación original.' : 'Cada línea dura lo que se tarda en cantarla; los cambios de acorde salen de la letra.'}</p>
          </fieldset>
        </div>
      </aside>`;
  }

  _applyTrainer() {
    const target = Math.max(1, this.prefs.speed);
    this.engine.setTrainer(this.prefs.trainer ? { step: 0.05, target } : null);
  }

  /** Refleja la velocidad que suena en el selector (el entrenador la mueve en pasos de 5 %). */
  _showSpeed(speed, fromTrainer = false) {
    const select = this.root?.querySelector('#paSpeed');
    if (!select) return;
    select.querySelector('option[data-live]')?.remove();
    if (!SPEEDS.includes(speed)) {
      const option = document.createElement('option');
      option.value = String(speed);
      option.dataset.live = 'true';
      option.textContent = `${speed}×`;
      select.append(option);
    }
    select.value = String(speed);
    if (fromTrainer) {
      const status = this.root.querySelector('#paStatus');
      if (status) status.textContent = speed >= (this.engine.trainer?.target ?? 1)
        ? `Tempo original alcanzado (${speed}×). ¡Buen trabajo!`
        : `Siguiente vuelta a ${Math.round(speed * 100)} % del tempo.`;
    }
  }

  _statusText() {
    const loop = this.loopOn && this.loopSection !== null ? ` · repitiendo ${this.model.sections[this.loopSection]?.label || ''}` : '';
    return `${this.model.bars.length} compases · ${this.pattern.label}${loop}`;
  }

  _cacheNodes() {
    this.barNodes = [...this.root.querySelectorAll('.pa-bar')];
    this.rowNodes = [...this.root.querySelectorAll('.pa-row')];
    this.chordCards = [...this.root.querySelectorAll('.pa-chord-card')];
    this.sectionChips = [...this.root.querySelectorAll('.pa-section-chip')];
    this.nowChord = this.root.querySelector('#paNowChord');
    this.nextChord = this.root.querySelector('#paNextChord');
    this.beatDots = [...this.root.querySelectorAll('#paBeats i')];
    this.countInNode = this.root.querySelector('#paCountIn');
    this.sheet = this.root.querySelector('#paSheet');
    this.playBtn = this.root.querySelector('#paPlay');
    this.rowOfBar = new Map();
    this.model.rows.forEach((row, i) => row.forEach(b => this.rowOfBar.set(b, i)));
    this.activeBar = -1; this.activeRow = -1; this.activeCellNode = null; this.activeWord = null;
  }

  // ---------- Eventos ----------

  _bind() {
    const $ = sel => this.root.querySelector(sel);
    $('#paClose').addEventListener('click', () => this.close());
    $('#paPlay').addEventListener('click', () => this.togglePlay());
    $('#paRestart').addEventListener('click', () => {
      const start = this.loopOn && this.loopSection !== null ? this.model.sections[this.loopSection].startBar : 0;
      this.engine.seekBar(start);
      this._paintPosition(this.engine.position(), true);
    });
    $('#paLoop').addEventListener('click', () => this._toggleLoop());
    $('#paSpeed').addEventListener('change', event => {
      this.prefs.speed = Number(event.target.value);
      this.engine.setSpeed(this.prefs.speed);
      this._applyTrainer();
      this._showSpeed(this.prefs.speed);
      this._savePrefs();
    });
    $('#paPatternBtn').addEventListener('click', () => this._cyclePattern());
    $('#paSettingsBtn').addEventListener('click', () => this._toggleSettings(true));
    $('#paSettingsClose').addEventListener('click', () => this._toggleSettings(false));
    $('#paSettings').addEventListener('click', event => { if (event.target.id === 'paSettings') this._toggleSettings(false); });

    this.root.querySelectorAll('.pa-chord-card').forEach(card => card.addEventListener('click', () => this.engine.audition(card.dataset.chord)));
    this.root.querySelectorAll('.pa-section-chip').forEach(chip => chip.addEventListener('click', () => {
      const index = Number(chip.dataset.section);
      const section = this.model.sections[index];
      if (this.loopOn) this._setLoopSection(index);
      this.engine.seekBar(section.startBar);
      this.userScrolledAt = 0;
      this._paintPosition(this.engine.position(), true);
    }));
    $('#paSheet').addEventListener('click', event => {
      const bar = event.target.closest('.pa-bar');
      if (!bar) return;
      this.engine.seekBar(Number(bar.dataset.bar));
      this.userScrolledAt = 0;
      this._paintPosition(this.engine.position(), true);
    });
    const markScroll = () => { this.userScrolledAt = performance.now(); };
    $('#paSheet').addEventListener('wheel', markScroll, { passive: true });
    $('#paSheet').addEventListener('touchmove', markScroll, { passive: true });

    this.root.querySelectorAll('.pa-pattern-option').forEach(btn => btn.addEventListener('click', () => this._setPattern(btn.dataset.pattern)));
    this.root.querySelectorAll('[data-mix]').forEach(btn => btn.addEventListener('click', () => {
      const key = btn.dataset.mix;
      this.prefs.mix[key] = !this.prefs.mix[key];
      btn.setAttribute('aria-pressed', String(this.prefs.mix[key]));
      this.engine.setMix({ [key]: this.prefs.mix[key] });
      this._savePrefs();
    }));
    this.root.querySelectorAll('[data-inst]').forEach(btn => btn.addEventListener('click', () => {
      this.prefs.instrument = btn.dataset.inst;
      this.engine.setInstrument(this.prefs.instrument);
      this._rebuild(true);
    }));
    $('#paTempoDown').addEventListener('click', () => this._setTempo(Math.round(this.model.tempo) - 2));
    $('#paTempoUp').addEventListener('click', () => this._setTempo(Math.round(this.model.tempo) + 2));
    $('#paTap').addEventListener('click', () => this._tap());
    $('#paKeyDown').addEventListener('click', () => { this.transpose = Math.max(-11, this.transpose - 1); this._rebuild(true); });
    $('#paKeyUp').addEventListener('click', () => { this.transpose = Math.min(11, this.transpose + 1); this._rebuild(true); });
    $('#paBars1').addEventListener('click', () => { this.prefs.barsPerChord = 1; this._savePrefs(); this._rebuild(true); });
    $('#paBars2').addEventListener('click', () => { this.prefs.barsPerChord = 2; this._savePrefs(); this._rebuild(true); });
    $('#paTrainerToggle').addEventListener('click', event => {
      this.prefs.trainer = !this.prefs.trainer;
      event.currentTarget.setAttribute('aria-pressed', String(this.prefs.trainer));
      this._applyTrainer();
      this._savePrefs();
      const status = this.root.querySelector('#paStatus');
      if (status) status.textContent = !this.prefs.trainer ? this._statusText()
        : this.loopOn ? 'Entrenador de tempo activo: cada vuelta, un 5 % más rápido.'
          : 'Entrenador de tempo listo: activa repetir sección para que empiece a subir.';
    });
    $('#paCountInToggle').addEventListener('click', event => {
      this.prefs.countIn = !this.prefs.countIn;
      event.currentTarget.setAttribute('aria-pressed', String(this.prefs.countIn));
      this.engine.setCountIn(this.prefs.countIn);
      this._savePrefs();
    });
  }

  _handleKey(event) {
    if (event.target.closest?.('select, input')) return;
    if (event.key === ' ' && !event.target.closest?.('button')) { event.preventDefault(); this.togglePlay(); }
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      if (event.target.closest?.('.pa-settings')) return;
      event.preventDefault();
      const bar = Math.max(0, Math.floor(this.engine.position() / this.model.meter.cellsPerBar) + (event.key === 'ArrowRight' ? 1 : -1));
      this.engine.seekBar(Math.min(this.model.bars.length - 1, bar));
      this.userScrolledAt = 0;
      this._paintPosition(this.engine.position(), true);
    }
  }

  _toggleSettings(open) {
    const panel = this.root.querySelector('#paSettings');
    panel.hidden = !open;
    this.root.querySelector('#paSettingsBtn').setAttribute('aria-expanded', String(open));
    if (open) panel.querySelector('.pa-pattern-option[aria-pressed="true"]')?.focus();
    else this.root.querySelector('#paSettingsBtn').focus();
  }

  async togglePlay() {
    await this.engine.toggle();
    this._syncPlayButton();
  }

  _syncPlayButton() {
    const playing = this.engine.isPlaying;
    this.playBtn.innerHTML = playing ? ICONS.pause : ICONS.play;
    this.playBtn.setAttribute('aria-label', playing ? 'Pausar' : 'Reproducir');
    this.playBtn.setAttribute('aria-pressed', String(playing));
    this.root.classList.toggle('is-playing', playing);
    // La medida de la grabación llegó mientras sonaba: se aplica al parar, sin saltos.
    if (!playing && this._timingPending) { this._timingPending = false; this._rebuild(false); }
  }

  _onEnded() {
    this._syncPlayButton();
    this._paintPosition(0, true);
    const status = this.root?.querySelector('#paStatus');
    if (status) status.textContent = 'Fin de la canción. Dale otra vez o elige una sección para repetirla.';
  }

  _toggleLoop() {
    this.loopOn = !this.loopOn;
    if (this.loopOn) {
      const bar = Math.max(0, Math.floor(this.engine.position() / this.model.meter.cellsPerBar));
      this._setLoopSection(this.model.bars[bar]?.section ?? 0);
    } else {
      this.loopSection = null;
      this.engine.setLoop(null);
      this.sectionChips.forEach(chip => chip.classList.remove('is-looped'));
    }
    const btn = this.root.querySelector('#paLoop');
    btn.setAttribute('aria-pressed', String(this.loopOn));
    this.root.querySelector('#paStatus').textContent = this._statusText();
  }

  _setLoopSection(index) {
    const section = this.model.sections[index];
    if (!section) return;
    this.loopSection = index;
    this.engine.setLoop({ startBar: section.startBar, endBar: section.endBar });
    this.sectionChips.forEach(chip => chip.classList.toggle('is-looped', Number(chip.dataset.section) === index));
    this.root.querySelector('#paLoop').setAttribute('aria-label', `Repitiendo ${section.label}. Pulsa para dejar de repetir`);
    this.root.querySelector('#paStatus').textContent = this._statusText();
  }

  _cyclePattern() {
    const i = this.patterns.findIndex(p => p.id === this.pattern.id);
    this._setPattern(this.patterns[(i + 1) % this.patterns.length].id);
  }

  _setPattern(id) {
    const next = this.patterns.find(p => p.id === id);
    if (!next) return;
    this.pattern = next;
    this.songPrefs.pattern = id;
    saveSongPrefs(this.song, { pattern: id });
    this.engine.setPattern(next.cells);
    // Solo cambian las flechas: rehacer las celdas sin perder la posición.
    const settingsOpen = !this.root.querySelector('#paSettings').hidden;
    this._rerenderKeepingState(settingsOpen);
  }

  _setTempo(value) {
    const tempo = Math.max(40, Math.min(240, Math.round(value)));
    this.tempoOverride = tempo;
    saveSongPrefs(this.song, { tempo });
    this._rebuild(true);
  }

  _tap() {
    const now = performance.now();
    this._taps = this._taps.filter(t => now - t < 2500);
    this._taps.push(now);
    if (this._taps.length >= 3) {
      const gaps = this._taps.slice(1).map((t, i) => t - this._taps[i]);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      this._setTempo(60000 / avg);
      this.root.querySelector('#paTap')?.focus();
    }
  }

  _rebuild(keepSettingsOpen) {
    const wasPlaying = this._build();
    this.loopOn = false; this.loopSection = null;
    this._rerenderKeepingState(keepSettingsOpen);
    if (wasPlaying) this.engine.play({ countIn: false }).then(() => this._syncPlayButton());
  }

  _rerenderKeepingState(keepSettingsOpen) {
    const focusId = document.activeElement?.id;
    const focusPattern = document.activeElement?.dataset?.pattern;
    const focusInst = document.activeElement?.dataset?.inst;
    const loopSection = this.loopOn ? this.loopSection : null;
    this._render();
    if (loopSection !== null) { this.loopOn = true; this._setLoopSection(loopSection); this.root.querySelector('#paLoop').setAttribute('aria-pressed', 'true'); }
    this._syncPlayButton();
    if (keepSettingsOpen) {
      this.root.querySelector('#paSettings').hidden = false;
      this.root.querySelector('#paSettingsBtn').setAttribute('aria-expanded', 'true');
    }
    const target = focusPattern ? this.root.querySelector(`[data-pattern="${focusPattern}"]`)
      : focusInst ? this.root.querySelector(`[data-inst="${focusInst}"]`)
        : focusId ? this.root.querySelector(`#${focusId}`) : null;
    target?.focus({ preventScroll: true });
  }

  // ---------- Animación ----------

  _loop() {
    const frame = () => {
      if (!this.root) return;
      this._paintPosition(this.engine.position(), false);
      this._raf = requestAnimationFrame(frame);
    };
    this._raf = requestAnimationFrame(frame);
  }

  _paintPosition(pos, force) {
    const m = this.model;
    if (!m.bars.length) return;
    const cpb = m.meter.cellsPerBar;
    const counting = pos < 0;
    this.countInNode.textContent = counting ? String(Math.ceil(-pos / m.meter.cellsPerBeat)) : '';
    this.root.classList.toggle('is-counting', counting);
    const p = Math.max(0, pos);
    const barIndex = Math.min(m.bars.length - 1, Math.floor(p / cpb));
    const cellF = p - barIndex * cpb;
    const cell = Math.min(cpb - 1, Math.floor(cellF));

    if (barIndex !== this.activeBar || force) {
      this.barNodes[this.activeBar]?.classList.remove('is-now');
      const node = this.barNodes[barIndex];
      node?.classList.add('is-now');
      this.barNodes.forEach((b, i) => b.classList.toggle('is-past', i < barIndex));
      this.activeBar = barIndex;
      const section = m.bars[barIndex]?.section ?? 0;
      this.sectionChips.forEach(chip => {
        const on = Number(chip.dataset.section) === section;
        chip.classList.toggle('is-now', on);
        if (on) chip.setAttribute('aria-current', 'true'); else chip.removeAttribute('aria-current');
      });
      const row = this.rowOfBar.get(barIndex);
      if (row !== this.activeRow || force) {
        this.activeRow = row;
        const recentlyScrolled = performance.now() - this.userScrolledAt < 2500;
        if (!recentlyScrolled) this._scrollRowIntoView(this.rowNodes[row], force);
        this.sectionChips.find(c => c.classList.contains('is-now'))?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: force ? 'auto' : 'smooth' });
      }
    }

    const barNode = this.barNodes[barIndex];
    if (barNode) {
      barNode.style.setProperty('--head', String(cellF / cpb));
      const cellNode = barNode.children[1]?.children[cell];
      if (cellNode !== this.activeCellNode) {
        this.activeCellNode?.classList.remove('is-now');
        cellNode?.classList.add('is-now');
        this.activeCellNode = cellNode;
      }
      const word = [...barNode.querySelectorAll('.pa-word')].find(w => cell >= Number(w.dataset.cell) && cell < Number(w.dataset.cell) + Number(w.dataset.span));
      if (word !== this.activeWord) {
        this.activeWord?.classList.remove('is-now');
        word?.classList.add('is-now');
        this.activeWord = word;
      }
    }

    const absolute = barIndex * cpb + cell;
    const slot = chordAtCell(m, absolute);
    if (slot && this.nowChord.textContent !== slot.chord) {
      this.nowChord.textContent = slot.chord;
      this.nowChord.style.setProperty('--chord', m.colorOf[slot.chord]);
      this.chordCards.forEach(card => card.classList.toggle('is-now', card.dataset.chord === slot.chord));
      this.root.querySelector('.pa-chord-strip .is-now')?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
    // Próximo cambio de acorde: avisa con tiempo para preparar la mano.
    let next = null; let cellsAway = 0;
    for (let c = absolute + 1; c < Math.min(m.totalCells, absolute + cpb * 2); c += 1) {
      const s = chordAtCell(m, c);
      if (s && s.chord !== slot?.chord) { next = s.chord; cellsAway = c - absolute; break; }
    }
    const nextText = next ? `luego ${next}` : '';
    if (this.nextChord.textContent !== nextText) this.nextChord.textContent = nextText;
    this.nextChord.classList.toggle('is-soon', Boolean(next) && cellsAway <= m.meter.cellsPerBeat * 2);
    const beat = Math.floor(cell / m.meter.cellsPerBeat);
    this.beatDots.forEach((dot, i) => dot.classList.toggle('is-on', !counting && i === beat));
  }

  _scrollRowIntoView(rowNode, instant) {
    if (!rowNode || !this.sheet) return;
    const sheetRect = this.sheet.getBoundingClientRect();
    const rowRect = rowNode.getBoundingClientRect();
    const target = this.sheet.scrollTop + rowRect.top - sheetRect.top - sheetRect.height * 0.28;
    this.sheet.scrollTo({ top: Math.max(0, target), behavior: instant ? 'auto' : 'smooth' });
  }
}

export function openPlayAlong(song, options) {
  return new PlayAlongView(song, options).open();
}
