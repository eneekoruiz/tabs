/**
 * @file SingStage.js
 * @description La pantalla de cantar, la única que hay: la abren «Cantar» en una canción, «Para cantar» y «Aprender».
 * Arriba, con qué se canta (la banda, el original sin voz o un karaoke). En medio, las notas de la frase y la letra,
 * que avanza sola. Abajo, lo que se le va diciendo a quien canta y los mandos, a mano del pulgar.
 */
import { events } from '../../core/EventBus.js';
import { state as appState } from '../../core/State.js';
import { vocalCoachEngine } from '../../audio/VocalCoachEngine.js';
import { SingCoach } from '../../audio/SingCoach.js';
import { describeMicrophoneProblem, microphone } from '../../audio/AudioSession.js';
import { KaraokeBackingEngine } from '../../audio/KaraokeBackingEngine.js';
import { voiceJobs } from '../../audio/voice/VoiceJobs.js';
import { BAND_STYLES } from '../../audio/band/BandStyles.js';
import { buildKaraokeProviderSearch } from '../../data/OnlineKaraokeCatalog.js';
import { extractYouTubeVideoId } from './YouTubeCompanion.js';
import { OnlineKaraokePlayer } from './OnlineKaraokePlayer.js';
import { LyricMarker } from './LyricMarker.js';
import { PitchLaneCanvas } from './PitchLaneCanvas.js';
import { SungLyrics } from './SungLyrics.js';
import { PhrasePractice } from './PhrasePractice.js';
import { SingSheet } from './SingSheets.js';
import { segmented } from '../Controls.js';
import { glyph } from '../Glyphs.js';
import { toast } from '../Toast.js';
import { escapeHTML } from '../../utils/sanitize.js';

const NAMES = { band: 'La banda', voiceless: 'Original sin voz', karaoke: 'Karaoke' };
const SMART_PAUSE_MS = 4500;
const SMART_PAUSE_KEY = 'tc_smart_pause';
const LISTEN_KEY = 'tc_sing_listen';
const GUIDE_KEY = 'tc_sing_guide';
/** En pausa, el micrófono se suelta solo pasado este rato. */
const MIC_REST_MS = 40000;
/** Señal de cada consejo: se entiende de reojo, sin leer. */
const MARKS = { up: 'up', down: 'down', good: 'check', loud: 'wave', breath: 'breath', wait: 'voice', key: 'warning', steady: 'wave', listen: 'ear', sing: 'voice', fair: 'loop', low: 'loop' };
const saved = key => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, String(value)); } catch { /* solo se pierde la preferencia */ } };
// Medio segundo de voz sostenida: con menos no hay nada que resumir.
const HEARD_FRAMES = 25;
// Un trozo sin letra más largo se puede saltar.
const SKIP_MS = 11000;
const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(Math.max(0, ms) / 1000) % 60).padStart(2, '0')}`;
const lower = text => text.charAt(0).toLowerCase() + text.slice(1);
const timeLeft = seconds => (seconds < 1.5 ? 'casi está' : seconds < 55 ? `quedan unos ${Math.ceil(seconds)} s` : seconds < 90 ? 'queda cerca de 1 min' : `quedan unos ${Math.round(seconds / 60)} min`);
/** Cómo va lo de quitar la voz, en palabras. */
const jobText = ({ phase, done, secondsLeft }) => ({
  queue: 'Espera a que termine la canción anterior',
  load: done > 0 && done < 1 ? `Preparando la herramienta, solo la primera vez… ${Math.round(done * 100)} %` : 'Preparando la herramienta…',
  open: 'Abriendo la canción…',
  work: `${Math.round(done * 100)} %${secondsLeft === null ? '' : ` · ${timeLeft(secondsLeft)}`}`,
  save: 'Guardando la música…',
  listen: 'Escuchando la voz para poner la letra a tiempo…',
}[phase]);
const put = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };

export class SingStage {
  /** @param {import('../LyricsChordsView.js').LyricsChordsView} view */
  constructor(view) {
    this.view = view;
    this.engine = new KaraokeBackingEngine({ onChange: () => this.sync(), onEnded: () => this.finished() });
    this.root = null;
    this.lane = null;
    this.lyrics = null;
    this.player = null;
    this.micProblem = '';
    this.voiceText = '';
    this.smartPause = saved(SMART_PAUSE_KEY) === 'true';
    /** Escuchar mientras se canta: lo normal, salvo que se haya apagado a propósito. */
    this.wantsMic = saved(LISTEN_KEY) !== 'false';
    /** Que un piano toque la melodía por debajo. */
    this.guideNotes = saved(GUIDE_KEY) === 'true';
    this.coach = new SingCoach({ margin: () => vocalCoachEngine.centsTolerance || 50 });
    this.practice = new PhrasePractice(this);
    this.settings = new SingSheet(this);
    this.marker = new LyricMarker(this);
    this.unsubs = [
      events.on('vocalCoach:pitch', pitch => this.heard(pitch)),
      events.on('vocalCoach:silence', () => this.heard(null)),
      events.on('vocalCoach:error', error => { if (this.root) { this.micProblem = describeMicrophoneProblem(error); this.sync(); } }),
      voiceJobs.subscribe((job, event, result) => this.voiceJobChanged(job, event, result)),
    ];
  }

  get song() { return this.view.currentSong; }
  get mounted() { return Boolean(this.root?.isConnected); }
  /** Un karaoke en vídeo lleva su propia letra y su propio play. */
  get video() {
    const { engine, song } = this;
    if (engine.base !== 'karaoke' || engine.record?.blob || engine.loading) return null;
    const id = extractYouTubeVideoId(song?.karaokeVideoId || '');
    return id ? { id, by: song.onlineKaraokeSource?.channel || song.onlineKaraokeSource?.brand || '' } : null;
  }
  get notes() { return this.engine.notes; }
  get playing() { return this.engine.playing; }

  // ── Pantalla ──────────────────────────────────────────────────────────────

  render() {
    const { base } = this.engine;
    return `
      <section class="sing-stage" id="singStageWorkspace" aria-label="Cantar">
        <div class="sing-top">
          ${segmented('singBase', 'Con qué cantas', ['band', 'voiceless', 'karaoke'].map(id => [id, NAMES[id]]), base)}
          <p class="sing-error" id="karaokeBackingError" role="alert" hidden></p>
        </div>

        <div class="sing-main">
          <div class="sing-lane" id="singLane" hidden>
            <canvas id="pitchLaneCanvas" aria-hidden="true"></canvas>
            <p class="sing-score" id="singScoreBox" hidden><span class="sr-only">Notas acertadas: </span><strong id="singLiveScore"></strong></p>
          </div>
          <div class="sing-view">
            <div class="sing-body">
              <div class="sing-setup" id="singSetup" hidden></div>
              <div class="sing-lyrics" id="singLyrics" role="group" aria-label="Letra de la canción">
                <div class="sing-intro">
                  <p><span id="singBaseStatus" role="status"></span> <button type="button" class="sing-link" id="btnSingMusic" aria-haspopup="dialog">Cambiar</button></p>
                  <p id="singGuess" hidden><span></span> <button type="button" class="sing-link" id="btnMarkLyricsNow" aria-haspopup="dialog">Ponerla a tiempo</button></p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="sing-coach" id="singVoice" hidden>
          <span class="sing-coach-mark" id="singCoachMark" aria-hidden="true"></span>
          <p class="sing-coach-text" id="singerPitchNoteLabel"></p>
          <span class="sing-cents" aria-hidden="true"><i id="singCentsNeedle"></i></span>
          <strong class="sing-note" id="singNote" aria-hidden="true"></strong>
          <div class="sing-coach-actions" id="singCoachActions" hidden>
            <button type="button" class="sing-round" id="btnPhraseAgain" aria-label="Repetir la frase" title="Repetir la frase">${glyph('undo', 20)}</button>
            <button type="button" class="sing-round" id="btnPhraseNext" aria-label="Siguiente frase" title="Siguiente frase">${glyph('next', 20)}</button>
          </div>
          <button type="button" class="sing-pill" id="btnFinishVocalSession" hidden>Ver cómo vas</button>
          <button type="button" class="sing-pill is-primary" id="btnMicInvite" hidden>Encender</button>
        </div>
        <p class="sr-only" id="karaokeMicStatus" role="status"></p>

        <div class="sing-transport" role="group" aria-label="Controles de canto">
          <div class="sing-time">
            <button type="button" id="btnSingRestart" aria-label="Volver al principio">${glyph('restart', 20)}</button>
            <output id="karaokeTime">0:00</output>
            <input type="range" id="karaokeSeek" aria-label="Posición en la canción" min="0" max="1" step="0.1" value="0">
            <span id="karaokeLength">0:00</span>
            <button type="button" class="sing-skip" id="btnSingSkip" aria-label="Saltar a la letra" hidden>Saltar</button>
          </div>
          <div class="sing-buttons">
            <button type="button" id="btnSingPhrases" class="sing-button" aria-pressed="false">${glyph('loop', 24)}<span>Por frases</span></button>
            <button type="button" id="btnKaraokeMic" class="sing-button" aria-pressed="false">${glyph('voice', 24)}<span>Micrófono</span></button>
            <button type="button" id="btnSingPlayPause" class="sing-play" aria-label="Reproducir"></button>
            <button type="button" id="btnSingKey" class="sing-button" aria-haspopup="dialog"><b id="singKeyName"></b><span>Tono</span></button>
            <button type="button" id="btnSingSettings" class="sing-button" aria-haspopup="dialog">${glyph('sliders', 24)}<span>Ajustes</span></button>
          </div>
        </div>
        <input type="file" id="karaokeBackingFile" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" hidden>
        <input type="file" id="originalSongFile" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" hidden>
        <input type="file" id="karaokeLyricsFile" accept=".lrc,text/plain" hidden>
        <input type="file" id="vocalReferenceFile" accept=".txt,.json,text/plain,application/json" hidden>
      </section>`;
  }

  $(selector) { return this.root?.querySelector(selector); }

  mount(container) {
    this.root = container.querySelector('.sing-stage');
    if (!this.root) return;
    this.shown = null; this.setupKey = null; this.second = -1; this.previewing = false; this.skipping = false; this.advice = null; this.verdict = null;
    this.coach.reset();
    this.lyrics = new SungLyrics(this.$('#singLyrics'), { onJump: line => this.jumpTo(line), head: this.$('.sing-intro') });
    this.lane = new PitchLaneCanvas(this.$('#pitchLaneCanvas'), {
      clock: () => this.engine.lyricTimeMs,
      rate: () => this.engine.playbackRate,
      noteLabel: name => this.view.chordLabel(name),
      onScore: summary => this.showScore(summary),
      onHeard: heard => this.advise(heard),
      onPhrase: phrase => this.phraseDone(phrase),
      onFrame: ms => this.frame(ms),
    });
    this.lane.setTranspose(this.engine.effectiveTranspose);
    this.bind();
    this.sync();
    this.lane.start();
    this.lane.seek(this.engine.lyricTimeMs);
    if (this.playing) this.lane.play();
    window.__PITCH_LANE_INSTANCE__ = this.lane;
    window.__ACTIVE_LYRICS_VIEW__ = this.view;
    void this.warmUp();
  }

  /** Suelta la pantalla. La música y el micrófono los para `stop()`. */
  unmount() {
    this.practice.leave();
    this.lane?.stop(); this.lyrics?.destroy(); this.player?.destroy();
    this.lane = this.lyrics = this.player = this.root = null;
  }

  bind() {
    const { engine } = this;
    const on = (selector, type, action) => this.$(selector).addEventListener(type, action);
    this.root.querySelector('[data-segmented="singBase"]').addEventListener('change', event => void this.setBase(event.target.value));
    on('#btnSingMusic', 'click', () => this.settings.open('music'));
    on('#btnSingSettings', 'click', () => this.settings.open());
    on('#btnMarkLyricsNow', 'click', () => void this.marker.open());
    on('#btnSingKey', 'click', () => this.settings.open('music'));
    on('#btnSingPhrases', 'click', () => void this.practice.toggle());
    on('#btnPhraseAgain', 'click', () => void this.practice.again());
    on('#btnPhraseNext', 'click', () => void this.practice.forward());
    on('#btnMicInvite', 'click', () => void this.toggleMic());
    on('#btnSingPlayPause', 'click', () => void this.playPause());
    on('#btnSingRestart', 'click', () => this.restart());
    on('#btnKaraokeMic', 'click', () => void this.toggleMic());
    on('#btnFinishVocalSession', 'click', () => { this.pause(); this.showSummary(); });
    on('#btnSingSkip', 'click', () => { const { line } = this.lyrics.wait(engine.lyricTimeMs); if (line) this.jumpTo(line); });
    const drop = () => { if (this.previewing) this.seek(Number(this.$('#karaokeSeek').value) * 1000); };
    on('#karaokeSeek', 'input', event => this.preview(Number(event.currentTarget.value) * 1000));
    for (const type of ['change', 'pointerup', 'touchend', 'blur']) on('#karaokeSeek', type, drop);
    on('#karaokeBackingFile', 'change', event => void this.takeFile(event.currentTarget, file => engine.importFile(file), 'Guardada para esta canción'));
    on('#originalSongFile', 'change', event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file) void this.stripVoice(file);
    });
    on('#karaokeLyricsFile', 'change', event => void this.takeFile(event.currentTarget, file => engine.importLyrics(file), 'Letra con tiempos guardada'));
    on('#vocalReferenceFile', 'change', event => void this.takeFile(event.currentTarget, file => engine.importReference(file), 'Melodía guardada: ya se puede puntuar'));
    on('#singSetup', 'click', event => {
      const action = event.target.closest('[data-sing]')?.dataset.sing;
      if (action === 'file') this.pick('karaokeBackingFile');
      else if (action === 'song') this.pick('originalSongFile');
      else if (action === 'strip') void this.stripVoice();
      else if (action === 'cancel') { engine.cancelStrip(); this.$('#singSetup [data-sing]')?.focus({ preventScroll: true }); }
      else if (action === 'instrumental') void this.view.openPracticePack(true);
      else if (action === 'legacy') void engine.useLegacyRecording();
      else if (action === 'band') void this.setBase('band');
    });
  }

  pick(id) { this.$(`#${id}`)?.click(); }

  async takeFile(input, action, done) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const ok = await action(file);
    if (ok) vocalCoachEngine.resetSessionStats();
    this.reload();
    toast.show(ok ? done : this.engine.error || 'No se ha podido abrir el archivo', ok ? 'success' : 'warning');
  }

  /** Le quita la voz a un archivo o, sin él, a la grabación que ya hay. */
  async stripVoice(file = null) {
    vocalCoachEngine.resetSessionStats();
    await this.engine.stripVoice(file);
    this.reload();
  }

  voiceJobChanged(job, event, result) {
    const here = this.mounted && job.key === this.engine.songKey && this.engine.base === 'voiceless';
    if (event === 'progress') { if (here) this.showJob(); return; }
    if (event === 'cancel' || here) return;
    const { title } = job.song;
    if (event === 'error') { toast.show(`«${title}»: ${lower(result.message)}`, 'error'); return; }
    toast.show(`«${title}» ya está sin voz`, 'success', { action: { label: 'Cantar', onClick: () => void this.openVoiceless(job) } });
  }

  /** Va a cantar una canción que acaba de quedarse sin voz, esté donde esté en la app. */
  async openVoiceless({ key, song }) {
    if (key !== this.engine.songKey) {
      song._practiceRecovery = { performanceMode: 'sing', karaokePositionMs: 0 };
      appState.set('activeSong', song);
      events.emit('ui:loadLyricsSong', song);
    } else if (!this.mounted) this.view.setPerformanceMode('sing');
    events.emit('ui:switchTab', 'player');
    await this.engine.songLoadPromise;
    if (key === this.engine.songKey) await this.setBase('voiceless');
  }

  /** Vuelve a pintar la letra y las notas: han cambiado los tiempos, la melodía o la base. */
  reload() {
    this.shown = null;
    this.sync();
    this.lane?.seek(this.engine.lyricTimeMs);
  }

  // ── Estado ────────────────────────────────────────────────────────────────

  /** Pone en pantalla lo que diga el motor. */
  sync() {
    this.settings.sync(); this.marker.sync();
    if (!this.mounted) return;
    const { engine, root, video } = this;
    const ready = engine.ready && !video;
    root.classList.toggle('is-video', Boolean(video));
    root.classList.toggle('is-playing', engine.playing || this.practice.isRunning);
    root.classList.toggle('has-key', engine.usesBand);
    root.classList.toggle('is-wordless', ready && this.notes.length > 0 && !engine.timeline?.lyricLines.length);

    for (const { id, why } of engine.bases) {
      const input = root.querySelector(`input[name="singBase"][value="${id}"]`);
      input.checked = id === engine.base;
      // Lo que esta canción no puede hacer no se ofrece, salvo que ya se esté en ello: entonces se explica debajo.
      input.parentElement.hidden = Boolean(why) && id !== engine.base;
    }
    const status = this.$('#singBaseStatus');
    // Mientras se afina el porcentaje cambia a cada momento: en voz alta solo se lee el final.
    status.setAttribute('aria-busy', String(engine.loading || engine.tuning !== null));
    put(status, this.statusText());
    status.parentElement.hidden = !status.textContent;
    status.parentElement.classList.toggle('is-busy', ready && engine.tuning !== null && engine.starting);
    this.$('#btnSingMusic').hidden = !ready || engine.tuning !== null;
    const error = this.$('#karaokeBackingError');
    error.hidden = !engine.error;
    put(error, engine.error);

    // Con una grabación propia y sin tiempos, la letra va a ojo: se dice, y cómo arreglarlo.
    const guess = this.$('#singGuess');
    guess.hidden = !ready || engine.usesBand || engine.playing || !engine.timeline?.timingIsEstimated || !engine.words.length;
    put(guess.firstElementChild, engine.seekingLyrics ? 'Buscando los tiempos de la letra…' : 'La letra avanza por cálculo.');
    guess.lastElementChild.hidden = engine.seekingLyrics;

    this.showLyrics(ready);
    this.showSetup(ready);

    const play = this.$('#btnSingPlayPause');
    const state = engine.starting ? 'starting' : engine.playing || this.practice.isRunning ? 'playing' : 'paused';
    play.disabled = !ready;
    if (play.dataset.state !== state) {
      play.dataset.state = state;
      play.innerHTML = state === 'paused' ? glyph('play', 34) : state === 'playing' ? glyph('pause', 34) : '<i class="sing-spinner" aria-hidden="true"></i>';
      play.setAttribute('aria-label', state === 'paused' ? 'Reproducir' : state === 'playing' ? 'Pausar' : 'Preparando: tocar para cancelar');
    }
    this.$('#btnSingRestart').disabled = !ready;
    const seek = this.$('#karaokeSeek');
    seek.disabled = !ready;
    seek.max = String(Math.max(1, engine.durationMs / 1000));
    put(this.$('#karaokeLength'), clock(engine.durationMs));
    this.second = -1;
    this.showTime();

    const shift = engine.transposeSemitones;
    put(this.$('#singKeyName'), this.view.keyNames().sounding.split(' ')[0] || (shift > 0 ? `+${shift}` : String(shift)));
    this.$('#btnSingKey').setAttribute('aria-label', `Tono: ${this.view.keyNames().sounding || 'original'}${shift ? `, ${shift > 0 ? '+' : ''}${shift} semitonos` : ''}`);
    this.lane?.setTranspose(engine.effectiveTranspose);
    this.showMic();
    // Se ha venido a aprenderla: en cuanto hay frases, se prepara la primera.
    if (this.wantsPhrases && ready && !engine.loading && this.practice.phrases.length) { this.wantsPhrases = false; this.practice.arm(); }
  }

  /** Entra ya en «Por frases», a falta de darle al play. */
  learnByPhrases() { this.wantsPhrases = true; this.sync(); }

  statusText() {
    const { engine, video } = this;
    if (engine.loading) return 'Abriendo la grabación…';
    if (engine.tuning !== null && engine.usesBand) return `Afinando los instrumentos… ${Math.round(engine.tuning * 100)} %`;
    if (video) return video.by ? `Vídeo de ${video.by}. Necesita internet.` : 'Vídeo de internet.';
    if (!engine.ready) return '';
    // El título y el artista ya están arriba: de una canción preparada basta con decir qué suena.
    if (this.song?.practicePackId && engine.base === 'karaoke') return /instrumental/.test(this.song.versionId) ? 'Grabación sin voz' : 'Grabación con la voz original';
    if (engine.base === 'voiceless') return engine.guide ? 'La grabación con su voz, para aprenderla' : 'La grabación original, sin la voz';
    if (!engine.usesBand) return engine.take?.name || 'Grabación guardada en este dispositivo';
    const style = BAND_STYLES[engine.currentStyle];
    return style ? `${style.label}: ${lower(style.hint)}` : 'La banda está leyendo los acordes…';
  }

  showLyrics(ready) {
    const { engine } = this;
    const host = this.$('#singLyrics');
    host.hidden = Boolean(this.video);
    this.$('#singLane').hidden = !ready || !this.notes.length;
    // Sin música la letra se queda: se puede leer y cantar a capela mientras se elige una base.
    const timeline = engine.timeline || engine.recordingLine;
    const key = [timeline, this.notes, engine.base, ready];
    if (this.video || (this.shown && key.every((part, i) => part === this.shown[i] || (Array.isArray(part) && !part.length && !this.shown[i]?.length)))) return;
    this.shown = key;
    if (!ready) { this.lyrics.show(timeline, { still: true }); return; }
    this.lane.setNotes(this.notes, timeline?.lyricLines);
    this.practice.changed();
    this.lyrics.show(timeline, {
      notes: this.lane.targetBlocks.filter(block => !block.isInterlude),
      noteState: block => this.lane.noteState(block),
      beatMs: 60000 / engine.baseTempoBpm,
      empty: this.notes.length ? (navigator.onLine === false ? 'Sin conexión no podemos traer la letra. Las notas sí son las de la canción.' : 'No tenemos la letra de esta canción, pero sí sus notas.') : 'Esta canción no trae la letra. La música suena igual.',
    });
    this.lyrics.jumped(engine.lyricTimeMs);
  }

  /** Lo que falta para poder cantar con la base elegida y cómo conseguirlo. */
  showSetup(ready) {
    const { engine, song, video } = this;
    const host = this.$('#singSetup');
    const offline = navigator.onLine === false;
    const job = engine.base === 'voiceless' ? engine.job : null;
    const key = ready || engine.loading ? '' : [engine.base, video?.id, offline, Boolean(engine.legacyRecord), engine.songKey, Boolean(job), Boolean(engine.original), Boolean(engine.record?.blob)].join('|');
    host.hidden = !key;
    this.root.classList.toggle('is-setup', Boolean(key));
    if (key === this.setupKey) return;
    this.setupKey = key;
    this.jobPainted = '';
    this.player?.destroy(); this.player = null;
    if (!key) { host.replaceChildren(); return; }
    const button = (action, text, primary = true) => `<button type="button" class="tc-button ${primary ? 'is-primary' : ''}" data-sing="${action}">${text}</button>`;
    const message = (title, text, actions = '') => `<h2>${escapeHTML(title)}</h2><p>${escapeHTML(text)}</p>${actions ? `<div class="sing-setup-actions">${actions}</div>` : ''}`;
    const legacy = engine.legacyRecord && engine.base === 'karaoke' ? button('legacy', 'Usar la que ya tenía guardada', false) : '';
    const band = engine.bases[0].ready ? button('band', 'Cantar con la banda', false) : '';
    if (engine.base === 'band') host.innerHTML = message('La banda necesita acordes', 'Esta canción solo tiene la letra, así que no sabría qué tocar. Prueba con otra base.');
    else if (engine.base === 'voiceless') { host.innerHTML = this.voicelessSetup({ job, button, message }); this.showJob(); }
    else if (video && offline) host.innerHTML = message('Ahora no hay conexión', 'El karaoke de esta canción es un vídeo de internet.', band + button('file', 'Usar una pista mía', false));
    else if (video) {
      host.innerHTML = `
        <div class="sing-video">
          <iframe id="onlineKaraokeIframe" title="Karaoke de ${escapeHTML(song.title)}" src="https://www.youtube-nocookie.com/embed/${video.id}?autoplay=0&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
        </div>
        <p id="onlineKaraokeStatus" role="status">Conectando con YouTube…</p>
        <div class="sing-setup-actions">
          <a class="tc-button" href="https://www.youtube.com/watch?v=${video.id}" target="_blank" rel="noopener noreferrer">Abrir en YouTube</a>
          ${button('file', 'Usar una pista mía', false)}
        </div>`;
      this.player = new OnlineKaraokePlayer(host.querySelector('iframe'), host.querySelector('#onlineKaraokeStatus'));
    } else {
      host.innerHTML = message('No hay karaoke grabado de esta canción', 'Si tienes la pista, elígela y se queda guardada en este dispositivo.',
        button('file', 'Elegir la pista') + legacy + `<a class="tc-button" href="${escapeHTML(song?.onlineKaraokeSource?.sourceUrl || buildKaraokeProviderSearch(song))}" target="_blank" rel="noopener noreferrer">Buscarla en internet</a>`);
    }
  }

  voicelessSetup({ job, button, message }) {
    const { engine, song } = this;
    if (job) {
      return `
        <h2>Quitando la voz</h2>
        <div class="sing-job">
          <div class="sing-job-track" id="voiceJobTrack" role="progressbar" aria-label="Quitando la voz" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
          <p id="voiceJobText"></p>
        </div>
        <p>Se hace aquí mismo, sin subir la canción a ningún sitio. Puedes seguir usando la app: te aviso al terminar.</p>
        <div class="sing-setup-actions">${button('cancel', 'Cancelar', false)}</div>`;
    }
    const { why } = engine.bases[1];
    if (why) return message('Este navegador no puede quitar la voz', 'Hace falta uno más nuevo: Safari desde iOS 16.4, o un Chrome, Edge o Firefox al día.', engine.bases[0].ready ? button('band', 'Cantar con la banda') : '');
    if (engine.original) return message('Falta quitarle la voz', `«${engine.original.name}» está guardada, pero todavía con la voz.`, button('strip', 'Quitar la voz') + button('song', 'Elegir otra', false));
    if (song?.practicePackId && song.practiceHasInstrumental) return message('Esta ya viene sin voz', 'La grabación trae su propia pista sin voz: se oye mejor que quitándosela aquí.', button('instrumental', 'Ponerla') + button('song', 'Usar otra grabación', false));
    if (song?.practicePackId && engine.record?.blob) return message('Quítale la voz a la grabación', 'Se hace aquí mismo y se queda guardada para cantar sin conexión.', button('strip', 'Quitar la voz') + button('song', 'Usar otra grabación', false));
    return message('Quítale la voz a la canción', 'Elige el archivo de la canción. La voz se quita aquí mismo, sin subirlo a ningún sitio, y se queda guardado para cantar sin conexión.', button('song', 'Elegir la canción'));
  }

  /** La barra avanza a menudo: solo se toca lo que cambia. */
  showJob() {
    const track = this.$('#voiceJobTrack');
    const { job } = this.engine;
    if (!track || !job) return;
    const text = jobText(job);
    const percent = job.phase === 'work' ? Math.round(job.done * 100) : job.phase === 'save' || job.phase === 'listen' ? 100 : 0;
    if (`${percent}|${text}` === this.jobPainted) return;
    this.jobPainted = `${percent}|${text}`;
    put(this.$('#voiceJobText'), text);
    track.setAttribute('aria-valuenow', String(percent));
    track.setAttribute('aria-valuetext', text);
    track.firstElementChild.style.transform = `scaleX(${percent / 100})`;
    track.classList.toggle('is-waiting', !percent && job.phase !== 'work');
  }

  // ── Reloj ─────────────────────────────────────────────────────────────────

  frame(ms) {
    if (this.marker.isOpen) { this.marker.tick(ms); return; }
    if (!this.mounted || this.video || !this.engine.ready || this.previewing) return;
    this.lyrics.update(ms, { playing: this.playing });
    this.practice.tick(ms);
    if (this.playing && (this.guideNotes || this.practice.isListening)) this.practice.guide(ms);
    this.showTime();
    // En un trozo largo sin letra, el final de la barra se cambia por un botón para saltárselo.
    const skip = this.playing && !this.practice.on && this.lyrics.wait(ms).ms > SKIP_MS * this.engine.playbackRate;
    if (skip !== this.skipping) { this.skipping = skip; this.$('#btnSingSkip').hidden = !skip; this.$('#karaokeLength').hidden = skip; }
  }

  /** Mientras se arrastra la barra se ve por dónde se va; la música salta al soltarla. */
  preview(ms) {
    this.previewing = true;
    this.paintTime(ms);
    this.lyrics?.jumped(ms - (this.engine.usesBand ? 0 : this.engine.offsetMs));
  }

  showTime() {
    if (this.previewing) return;
    const ms = this.engine.currentTimeMs;
    const quarter = Math.floor(ms / 250);
    if (quarter === this.second) return;
    this.second = quarter;
    this.$('#karaokeSeek').value = String(Math.round(ms / 100) / 10);
    this.paintTime(ms);
  }

  paintTime(ms) {
    put(this.$('#karaokeTime'), clock(ms));
    const seek = this.$('#karaokeSeek');
    seek.style.setProperty('--done', `${Math.min(100, ms / Math.max(1, this.engine.durationMs) * 100)}%`);
    seek.setAttribute('aria-valuetext', `${clock(ms)} de ${clock(this.engine.durationMs)}`);
  }

  // ── Música ────────────────────────────────────────────────────────────────

  /** Con pocos datos no se bajan los instrumentos hasta que se pulse el play. */
  async warmUp() {
    if (navigator.connection?.saveData || !this.mounted) return;
    await this.engine.songLoadPromise;
    if (this.mounted && this.engine.usesBand) await this.engine.warmUp();
  }

  async setBase(base) {
    this.pause();
    vocalCoachEngine.resetSessionStats();
    const changing = this.engine.setBase(base);
    void this.warmUp();
    await changing;
    this.reload();
  }

  async play() {
    if (!this.mounted || this.video) return;
    const { lane } = this;
    clearTimeout(this.micTimer);
    // El micrófono antes que la música: el iPhone cambia de modo de audio una sola vez y no se corta la entrada.
    if (this.wantsMic && microphone.isAllowed && !vocalCoachEngine.isRunning) { this.engine.wake(); await this.startMic(); if (this.lane !== lane) return; }
    this.coach.reset(); this.advice = null; this.verdict = null;
    if (await this.engine.play()) {
      if (this.lane !== lane) { this.engine.pause(); return; }
      lane.seek(this.engine.lyricTimeMs);
      lane.play();
      this.summaryShown = false;
    }
    this.sync();
  }

  /** Por frases, el micrófono es lo que permite corregir: si aún no se ha contestado, se pide al empezar. */
  async listenForPhrases() { if (this.wantsMic && !microphone.isDenied && !vocalCoachEngine.isRunning) { this.engine.wake(); await this.startMic(); } }

  /** El botón grande. */
  playPause() {
    if (this.practice.on) return this.practice.playPause();
    if (this.playing || this.engine.starting) { this.pause(); return null; }
    return this.play();
  }

  pause() {
    this.engine.pause();
    this.lane?.pause();
    vocalCoachEngine.setPlaybackActive(false);
    clearTimeout(this.smartTimer); this.smartTimer = null;
    this.advice = null;
    this.restMic();
    this.showVoice();
  }

  /** En pausa no hace falta escuchar: si se alarga, el micrófono se suelta y vuelve solo con el play. */
  restMic() {
    clearTimeout(this.micTimer);
    if (vocalCoachEngine.isRunning) this.micTimer = setTimeout(() => { if (!this.playing && vocalCoachEngine.isRunning) { vocalCoachEngine.stop(); this.sync(); } }, MIC_REST_MS);
  }

  seek(ms) {
    this.previewing = false;
    this.engine.seek(ms);
    this.lane?.seek(this.engine.lyricTimeMs);
    this.lyrics?.jumped(this.engine.lyricTimeMs);
    this.second = -1;
    this.showTime();
  }

  restart() {
    this.practice.leave();
    vocalCoachEngine.resetSessionStats();
    this.summaryShown = false;
    this.seek(0);
    this.sync();
  }

  /** Al tocar una línea, la música entra un compás antes: da tiempo a coger aire y tono. */
  jumpTo(line) {
    if (this.practice.on) { void this.practice.goTo(line.startTime); return; }
    const { engine } = this;
    const bar = engine.usesBand ? engine.bandLine.beatMs * engine.bandLine.beatsPerBar : 60000 / engine.baseTempoBpm * 4;
    this.seek(line.startTime - bar + (engine.usesBand ? 0 : engine.offsetMs));
  }

  finished() {
    this.pause();
    if (this.practice.on) { this.practice.ended(); return; }
    if (this.marker.isOpen) { this.marker.finished(); return; }
    if (this.heardEnough) this.showSummary();
    this.sync();
  }

  /** Pausa y suelta el micrófono sin irse de la pantalla: la app queda tapada o se va a ver el resumen. */
  rest() {
    this.practice.halt();
    this.pause();
    clearTimeout(this.micTimer);
    vocalCoachEngine.stop();
    this.sync();
  }

  /** Para todo: se sale de cantar o de la canción. */
  stop() {
    this.settings.close(); void this.marker.close();
    this.rest();
    vocalCoachEngine.setTargetNote(null);
    this.micProblem = ''; this.advice = null; this.verdict = null; this.wantsPhrases = false;
    this.unmount();
  }

  // ── Voz ───────────────────────────────────────────────────────────────────

  get heardEnough() { return (vocalCoachEngine.sessionStats.totalSingingFrames || 0) >= HEARD_FRAMES; }

  /** Encender o apagar el micrófono se recuerda: a partir de ahí se escucha, o no, siempre que se cante. */
  async toggleMic() {
    if (vocalCoachEngine.isRunning) { this.listenAlways(false); vocalCoachEngine.stop(); this.advice = null; this.sync(); return; }
    this.listenAlways(true);
    await this.startMic();
    this.restMic();
  }

  listenAlways(on) { this.wantsMic = on; save(LISTEN_KEY, on); }

  async startMic() {
    const { song } = this;
    this.micProblem = '';
    const pending = vocalCoachEngine.start();
    this.sync();
    const ok = await pending;
    if (!this.mounted || song !== this.song) return false;
    this.sync();
    return ok;
  }

  showMic() {
    const on = vocalCoachEngine.isRunning; const waiting = Boolean(vocalCoachEngine.starting); const mic = this.$('#btnKaraokeMic');
    mic.disabled = waiting;
    mic.setAttribute('aria-pressed', String(on));
    mic.setAttribute('aria-label', waiting ? 'Esperando permiso del micrófono' : on ? 'Apagar el micrófono' : 'Encender el micrófono');
    put(mic.querySelector('span'), waiting ? 'Esperando' : on ? 'Te oigo' : 'Micrófono');
    put(this.$('#karaokeMicStatus'), waiting ? 'Esperando permiso del micrófono' : on ? 'Micrófono encendido' : this.micProblem ? '' : 'Micrófono apagado');
    // La invitación sale hasta que se enciende una vez o se dice que no; después ya se sabe que está ahí.
    const invites = !on && !waiting && !this.micProblem && this.wantsMic && !microphone.isAllowed && this.engine.ready && !this.practice.on;
    const bar = this.$('#singVoice');
    bar.hidden = !on && !this.micProblem && !invites && !this.practice.on;
    bar.classList.toggle('has-problem', Boolean(this.micProblem) && !on);
    bar.classList.toggle('is-invite', invites);
    this.$('#btnMicInvite').hidden = !invites;
    this.$('#btnFinishVocalSession').hidden = this.playing || !this.heardEnough || this.practice.on;
    this.$('#btnSingPhrases').setAttribute('aria-pressed', String(this.practice.on));
    this.$('#btnSingPhrases').disabled = !this.engine.ready || !this.practice.phrases.length;
    this.showVoice();
  }

  /** Lo que se oye: la nota y cuánto se desvía de la que toca o, sin melodía, de la más cercana. */
  heard(pitch) {
    if (!this.mounted) return;
    if (pitch) { clearTimeout(this.smartTimer); this.smartTimer = null; } else this.watchSilence();
    this.pitch = this.playing || this.video || !this.engine.ready || !this.lane?.hasMelody ? pitch : null;
    this.showVoice();
  }

  /** En cada fotograma, con la música en marcha: qué decirle a quien canta. */
  advise({ time, note, sung, level, rest }) {
    if (this.practice.isListening) return;
    const { hasMelody } = this.lane; const wait = hasMelody ? rest : this.lyrics.wait(time).ms / this.engine.playbackRate;
    const tip = this.coach.hear({ now: performance.now(), note, singing: hasMelody ? Boolean(note) : this.lyrics.singing, rest: wait, sung, level, fits: hasMelody ? null : midi => this.engine.fits(midi, time) });
    if (tip === this.advice) return;
    this.advice = tip;
    if (note || this.lyrics.singing) this.verdict = null;
    this.showVoice();
  }

  /** Una frase que acaba de terminar. Si no da tiempo a leerlo antes de la siguiente, no se dice nada. */
  phraseDone({ notes, lateMs, side, rest }) {
    const verdict = SingCoach.phrase(notes, { lateMs, side });
    if (this.practice.on) { this.practice.judged(verdict); return; }
    if (!verdict || rest < 900) return;
    this.verdict = { ...verdict, until: performance.now() + Math.min(2800, rest - 250) };
    this.showVoice();
  }

  showVoice() {
    if (!this.mounted || this.$('#singVoice').hidden) return;
    const reference = Boolean(this.lane?.hasMelody);
    // Entre nota y nota no hay con qué comparar: la aguja descansa.
    const isIdle = this.playing && (reference ? !this.lane.heardNow().note : !this.lyrics.singing); const pitch = vocalCoachEngine.isRunning && !isIdle ? this.pitch : null;
    const cents = pitch ? Math.max(-50, Math.min(50, reference ? pitch.centsOffset ?? 0 : pitch.cents ?? 0)) : 0;
    const margin = reference ? vocalCoachEngine.centsTolerance || 50 : 15; const tuned = Boolean(pitch) && Math.abs(reference ? pitch.centsOffset ?? 0 : cents) <= margin;
    put(this.$('#singNote'), pitch ? `${this.view.chordLabel(pitch.note)}` : '');
    const needle = this.$('#singCentsNeedle');
    needle.style.left = `${50 + cents}%`;
    needle.parentElement.classList.toggle('is-active', Boolean(pitch));
    needle.parentElement.classList.toggle('is-tuned', tuned);
    const { tone, text } = this.voiceMessage(pitch, { cents, tuned, reference }); const bar = this.$('#singVoice'); const actions = this.$('#singCoachActions');
    actions.hidden = !this.practice.on;
    if (bar.dataset.tone !== tone) { bar.dataset.tone = tone; this.$('#singCoachMark').innerHTML = MARKS[tone] ? glyph(MARKS[tone], 24) : ''; }
    // Fuera de los consejos, el texto cambia como mucho dos veces por segundo: más deprisa no hay quien lo lea.
    const now = performance.now();
    if (text !== this.voiceText && (now - (this.voiceAt || 0) > 450 || !pitch || tone)) { this.voiceText = text; this.voiceAt = now; put(this.$('#singerPitchNoteLabel'), text); }
  }

  voiceMessage(pitch, { cents, tuned, reference }) {
    if (this.practice.on) { const said = this.practice.message; if (said) return said; if (this.practice.phase === 'sing' && !(vocalCoachEngine.isRunning && (this.advice || this.verdict))) return { tone: 'sing', text: `Canta · ${this.practice.index + 1} de ${this.practice.phrases.length}` }; }
    if (!vocalCoachEngine.isRunning) return { tone: '', text: this.micProblem || (this.practice.on ? '' : 'Con el micrófono te voy diciendo cómo mejorar') };
    if (this.verdict && performance.now() < this.verdict.until) return this.verdict;
    if (this.playing) return this.advice || { tone: '', text: pitch ? '' : 'Te escucho' };
    if (!pitch) return { tone: '', text: this.video ? 'Canta: aquí sale tu nota' : reference ? 'Dale al play y canta' : 'Prueba tu voz: canta una nota' };
    if (tuned) return { tone: 'good', text: reference ? 'En la nota' : 'Afinada' };
    const near = Math.abs(cents) <= 30 ? 'Un pelín ' : '';
    return cents < 0 ? { tone: 'up', text: near ? `${near}baja` : 'Baja' } : { tone: 'down', text: near ? `${near}alta` : 'Alta' };
  }

  /** Pausa sola si se deja de cantar, para quien ensaya con el móvil lejos. */
  watchSilence() {
    if (!this.smartPause || !this.playing || this.smartTimer) return;
    this.smartTimer = setTimeout(() => {
      this.smartTimer = null;
      if (!this.smartPause || !this.playing) return;
      this.pause(); this.sync();
      toast.show('En pausa: hace un rato que no se oye tu voz');
    }, SMART_PAUSE_MS);
  }

  setGuideNotes(on) { this.guideNotes = Boolean(on); save(GUIDE_KEY, this.guideNotes); if (on) this.practice.wakeGuide(); else this.practice.hush(); this.sync(); }

  setSmartPause(on) {
    this.smartPause = Boolean(on);
    save(SMART_PAUSE_KEY, this.smartPause);
    this.sync();
  }

  /** La parte de la melodía que se lleva acertada. Hasta que no se canta algo, no hay nada que enseñar. */
  showScore({ hasMelody, listening, percent }) {
    if (!this.mounted) return;
    const box = this.$('#singScoreBox'); box.hidden = !hasMelody || percent == null || (!listening && this.playing) || this.practice.on;
    put(this.$('#singLiveScore'), percent == null ? '' : `${percent} %`);
    box.classList.toggle('is-good', (percent ?? 0) >= 70);
  }

  async showSummary({ onClose } = {}) {
    const { VocalScorecardModal } = await import('./VocalScorecardModal.js');
    this.summaryShown = true;
    VocalScorecardModal.show({
      songTitle: this.song?.title || '', artist: this.song?.artist || '',
      sessionStats: vocalCoachEngine.sessionStats,
      hasMelodyReference: !this.video && Boolean(this.lane?.hasMelody),
      centsTolerance: vocalCoachEngine.centsTolerance,
      noteSummary: this.lane?.getScoreSummary() || null,
      feedback: this.lane?.getFeedbackSummary() || null,
      onClose,
      onRetry: () => { this.pause(); this.restart(); this.lane?.resetScore(); void this.play(); },
    });
  }

  destroy() {
    this.stop();
    this.unsubs.forEach(off => off());
    this.engine.destroy();
  }
}

export default SingStage;
