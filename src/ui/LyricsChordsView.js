/**
 * @file LyricsChordsView.js
 * @description Vista principal de Letra con Acordes interactivos Multi-Instrumento (Guitarra, Piano, Ukelele).
 * Arquitectura modular Clean Code con SRP (Single Responsibility Principle).
 */

import { Component } from './Component.js';
import { events } from '../core/EventBus.js';
import { appHistory } from './AppHistory.js';
import { state } from '../core/State.js';
import { chordEngine } from '../tools/ChordEngine.js';
import { pitchDetector } from '../audio/PitchDetector.js';
import { vocalCoachEngine } from '../audio/VocalCoachEngine.js';
import { karaokeSongKey } from '../data/KaraokeBackingStore.js';
import { SessionRecovery } from '../data/SessionRecovery.js';
import { SingStage } from './lyrics/SingStage.js';
import { chordsNotice, lacksChords, lyricsNotice, sheetSources, videoNotice } from './lyrics/SheetNotes.js';
import { mountVersionSwitch, versionSwitch } from './lyrics/VersionSwitch.js';
import { openAddSong } from './songs/AddSong.js';
import { library } from '../data/Library.js';
import { songs } from '../data/SongSearch.js';
import { retryLyrics } from '../data/MissingLyrics.js';
import { completeSheet } from '../data/SongLyrics.js';
import { toast } from './Toast.js';
import { ChordProParser } from './lyrics/ChordProParser.js';
import { toChordPro } from './lyrics/SheetFormats.js';
import { chordEvents, sheetKey } from '../data/catalog/HarmonyCheck.js';
import { describeKey } from '../tools/chord/ChordDegrees.js';
import { ChordDiagramRenderer } from './lyrics/ChordDiagramRenderer.js';
import { SongAutoScroller } from './lyrics/SongAutoScroller.js';
import { SongAudioRecorder } from './lyrics/SongAudioRecorder.js';
import { ChordPopoverModal } from './lyrics/ChordPopoverModal.js';
import { SongMetronomeCompanion } from './lyrics/SongMetronomeCompanion.js';
import { extractYouTubeVideoId, getSongKaraokeVideoId, getSongYouTubeVideoId, saveSongYouTubeVideoId, buildYouTubeSearchUrl } from './lyrics/YouTubeCompanion.js';
import { escapeHTML } from '../utils/sanitize.js';
import { Sheet } from './Sheet.js';
import { glyph } from './Glyphs.js';
import { SongMenu } from './lyrics/SongMenu.js';
import { ScorePlayer } from './ScorePlayer.js';
import { toggleFavorite } from './OpenSong.js';
import { PinchZoom } from './lyrics/PinchZoom.js';
import { StrumPractice } from './lyrics/StrumPractice.js';
import { ChordSvgRenderer } from '../tools/chord/ChordSvgRenderer.js';
import { loadReadyKaraoke } from '../data/ReadyKaraokePractice.js';
import { findOnlineKaraoke } from '../data/OnlineKaraokeCatalog.js';
import { buildPlayAlong, hasPlayableChords } from '../playalong/PlayAlongModel.js';

const STAGE_LIGHT_KEY = 'tc_stage_light';
const STAGE_HINT_KEY = 'tc_stage_hint';
const STAGE_QUIET_MS = 2500;
const storedStageLight = () => { try { return localStorage.getItem(STAGE_LIGHT_KEY) === 'true'; } catch { return false; } };

export class LyricsChordsView extends Component {
  constructor(container) {
    super(container);
    this.currentSong = null;
    this.transposeSemitones = 0;
    this.capoFret = 0;
    this.fontSizeScale = parseInt(localStorage.getItem('lyrics_font_scale'), 10) || 100;
    this.viewMode = 'lyrics';
    this.currentInstrument = localStorage.getItem('app_instrument') || 'guitar';
    this.visualTheme = localStorage.getItem('app_visual_theme') || 'paper';
    this.notationSystem = localStorage.getItem('app_notation') || 'anglo';
    this.performanceMode = localStorage.getItem('app_performance_mode') || 'play';
    this.isSimplified = localStorage.getItem('app_simplified_chords') === 'true';
    this.hideChordsMode = false;
    this.isStageMode = false;
    this.songMenu = new SongMenu(this);
    this.scorePlayer = new ScorePlayer('#scorePlayer');
    this.strumPractice = new StrumPractice();
    this.isLiveListening = false;
    this.wakeLock = null;
    this.sing = new SingStage(this);
    this._sessionSaveTimer = null;
    this.sessionRecovery = new SessionRecovery();
    this.songMetronome = new SongMetronomeCompanion({
      onStateChange: (metronome) => {
        events.emit('song:stateChanged', { metronome });
        this.updateSongMetronomeDOM();
      },
      onBeat: (beat) => events.emit('song:metronomeBeat', beat)
    });

    // Submódulos desacoplados SRP
    this.autoScroller = new SongAutoScroller({
      getSongSeconds: () => this.songSeconds(),
      onStateChange: ({ reason }) => {
        this.syncContextualState();
        this.quietStage();
        this.songMenu?.sync();
        if (reason === 'cabe') toast.show('La letra cabe entera en la pantalla: no hace falta scroll', 'info', { id: 'scroll' });
      },
      onEnd: () => events.emit('song:finished'),
    });

    this.audioRecorder = new SongAudioRecorder({
      onStateChange: ({ isRecording, url }) => {
        this.syncContextualState();
        this.songMenu?.sync();
        // Mientras graba solo corre el reloj: la letra se queda como está.
        if (isRecording !== this._drawnRecording || url !== this._drawnTake) this.refresh();
      }
    });

    this.chordPopover = new ChordPopoverModal({
      onOpen: () => this.autoScroller.hold('acorde'),
      onClose: () => { this._chordClosedAt = performance.now(); this.autoScroller.release('acorde'); },
    });

    this.pinchZoom = new PinchZoom(this.container, {
      read: () => this.fontSizeScale,
      write: size => { this.fontSizeScale = size; this.updateFontSizeInDOM(); },
      commit: () => this.setFontSizeScale(0),
      scroller: () => this.autoScroller.readScrollMetrics().target,
    });

    chordEngine.setInstrument(this.currentInstrument);
    this.initEvents();
    this.initFullscreenListeners();
  }

  /** La música con la que se canta y la pista de voz son de la pantalla de cantar. */
  get backing() { return this.sing.engine; }
  get pitchLane() { return this.sing.lane; }

  /** La pantalla no se apaga con una canción abierta. El sistema suelta el bloqueo al salir de la app: hay que volver a pedirlo. */
  async keepAwake() {
    if (!('wakeLock' in navigator) || document.hidden || this.wakeLock || !document.getElementById('score-viewport')?.classList.contains('active-view')) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      this.wakeLock = lock;
      lock.addEventListener('release', () => { if (this.wakeLock === lock) this.wakeLock = null; });
    } catch { /* Con poca batería el sistema puede negarse: la pantalla se apagará como siempre. */ }
  }

  letSleep() {
    void this.wakeLock?.release();
    this.wakeLock = null;
  }

  initFullscreenListeners() {
    const onFullscreen = () => {
      if (!document.fullscreenElement && this.isStageMode) {
        this.exitStageMode();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreen);
    this.registerUnsub(() => document.removeEventListener('fullscreenchange', onFullscreen));
    const onHidden = () => {
      this.savePracticeSession();
      if (document.hidden) { this.sing.rest(); this.songMetronome.stop(); this.autoScroller.stop(); this.scorePlayer.pause(); }
      else void this.keepAwake();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onHidden);
    this.registerUnsub(() => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onHidden);
    });
  }

  /**
   * Inicializa la escucha de eventos globales (EventBus).
   * Mantiene el acoplamiento débil (SOLID: Inversión de Dependencias).
   * @private
   */
  initEvents() {
    /**
     * Carga una canción y extrae su letra/acordes si es necesario.
     * @param {Object} song - Modelo de canción activo.
     */
    const handleSongLoad = async (song) => {
      if (!song || song.isDemo) return;
      
      const isSameSong = this.currentSong === song && this.currentSong.lyricsChords;

      if (isSameSong) {
        this.render();
        return;
      }

      this.savePracticeSession();
      clearTimeout(this._sessionSaveTimer);
      this.stopSinging();
      this.scorePlayer.forget();
      this.currentSong = song;
      this.transposeSemitones = 0;
      this.capoFret = this.defaultCapo();
      this.visualTheme = localStorage.getItem('app_visual_theme') || 'paper';
      this.performanceMode = 'play';
      localStorage.setItem('app_performance_mode', 'play');
      this.restorePracticeSession(song);
      this.audioRecorder.dismiss();
      vocalCoachEngine.resetSessionStats();

      // Una partitura importada no trae letra: si la canción está en la biblioteca, se usa la suya.
      if (!String(song.lyricsChords || '').trim()) {
        try {
          await library.open();
          const known = library.find(song.title, song.artist);
          const page = known && await library.sheet(known);
          if (this.currentSong !== song) return;
          if (page) Object.assign(song, completeSheet(page), { tempo: song.tempo || known.tempo });
        } catch (error) { console.warn('[LyricsChordsView] Sin letra para la partitura:', error); }
        if (this.currentSong !== song) return;
      }
      song.youtubeVideoId = getSongYouTubeVideoId(song);
      song.karaokeVideoId = getSongKaraokeVideoId(song);
      const recovered = song._practiceRecovery;
      if (recovered) {
        this.performanceMode = recovered.performanceMode === 'sing' ? 'sing' : 'play';
        if (Number.isFinite(recovered.transposeSemitones)) this.transposeSemitones = Math.max(-12, Math.min(12, Math.round(recovered.transposeSemitones)));
        if (Number.isFinite(recovered.capoFret)) this.capoFret = Math.max(0, Math.min(7, Math.round(recovered.capoFret)));
        if (Number.isFinite(recovered.fontSizeScale)) this.fontSizeScale = Math.max(80, Math.min(180, recovered.fontSizeScale));
        if (['guitar', 'piano', 'ukulele'].includes(recovered.instrument)) this.currentInstrument = recovered.instrument;
        if (['anglo', 'latin', 'degrees'].includes(recovered.notationSystem)) this.notationSystem = recovered.notationSystem;
        if (Number.isFinite(recovered.autoScroll?.rate)) this.autoScroller.setRate(recovered.autoScroll.rate);
        this.hideChordsMode = Boolean(recovered.hideChordsMode);
        this.isSimplified = Boolean(recovered.isSimplified);
        chordEngine.setInstrument(this.currentInstrument);
        delete song._practiceRecovery;
      }
      this.songMetronome.setSong(song);
      const { _openOnlineKaraoke: wantsVideo } = song;
      delete song._openOnlineKaraoke;
      // Los karaokes en vídeo están en otro índice: la canción no espera por ellos.
      const online = findOnlineKaraoke(song).catch(() => null).then(found => {
        song.onlineKaraokeSource = found;
        song.karaokeVideoId ||= found?.videoId || '';
        if (this.currentSong === song && this.sing.mounted) this.sing.sync();
      });
      void Promise.all([this.backing.loadSong(song), online]).then(async () => {
        if (this.currentSong !== song) return;
        if (wantsVideo && song.karaokeVideoId) await this.sing.setBase('karaoke');
        // El sitio en el que se estaba solo vale para la misma base: cada una tiene sus tiempos.
        if (recovered?.karaokePositionMs > 0 && recovered.karaokeBase === this.backing.base) this.sing.seek(recovered.karaokePositionMs);
      });
      this.backing.setTranspose(this.transposeSemitones);
      this.setViewMode(this.firstView(song, recovered));
      this.autoScroller.writeScrollTop(this.autoScroller.readScrollMetrics(), Number.isFinite(recovered?.scrollTop) ? recovered.scrollTop : 0);
      this.syncContextualState();
    };

    this.registerUnsub(events.on('ui:loadLyricsSong', handleSongLoad));
    this.registerUnsub(events.on('ui:switchTab', tab => {
      if (tab === 'player') {
        queueMicrotask(() => this.keepAwake());
        if (this.currentSong && (this.performanceMode === 'sing' ? !this.sing.mounted : this.showsScore)) this.render();
      } else {
        this.scorePlayer.hide();
        this.letSleep();
        this.chordPopover.close({ restoreFocus: false });
        this.savePracticeSession();
        this.stopSinging();
        this.songMetronome.stop();
        this.autoScroller.stop();
      }
    }));
    // «Atrás» en el atril sale del atril, no de la canción.
    const leaveStage = () => (appHistory.here.tab === 'player' && this.isStageMode ? (this.exitStageMode(), true) : false);
    appHistory.guards.add(leaveStage); this.registerUnsub(() => appHistory.guards.delete(leaveStage));
    this.registerUnsub(events.on('song:lyrics', song => { if (song === this.currentSong) this.sheetChanged(); }));
    this.registerUnsub(events.on('settings:accidentalsChanged', () => {
      this.refresh();
      this.syncContextualState();
    }));

    this.registerUnsub(events.on('song:transpose', (step) => {
      this.setTranspose(this.transposeSemitones + step);
    }));

    // Órdenes de voz y de la sala de ensayo.
    this.registerUnsub(events.on('song:play', () => {
      if (this.performanceMode === 'sing') void this.sing.play();
      else if (!this.autoScroller.isRunning) this.toggleAutoScroll();
    }));
    this.registerUnsub(events.on('song:pause', () => {
      if (this.performanceMode === 'sing') this.pauseSinging();
      if (this.autoScroller.isRunning) this.toggleAutoScroll();
      if (this.songMetronome.isRunning) this.songMetronome.stop();
    }));
    this.registerUnsub(events.on('song:toStart', () => {
      if (this.performanceMode === 'sing') this.sing.restart();
      else this.autoScroller.toStart();
    }));
    this.registerUnsub(events.on('handsFree:permissionDenied', () => {
      this.isLiveListening = false;
      toast.show('El navegador no deja usar el micrófono para escuchar órdenes. Permítelo en los ajustes de la página.', 'warning');
      this.songMenu.sync();
    }));

    this.registerUnsub(events.on('song:toggleAutoScroll', () => {
      this.toggleAutoScroll();
    }));

    this.registerUnsub(events.on('ui:closeAllOverlays', () => {
      if (this.isStageMode && !document.querySelector('.tc-sheet-overlay, .chord-card')) this.exitStageMode();
      this.songMenu.close({ restoreFocus: false });
      [this.shortcutsSheet, this.metronomeSheet, this.videoSheet].forEach(sheet => sheet?.close({ restoreFocus: false }));
      const scoreModal = document.getElementById('vocalScorecardModal');
      if (scoreModal) scoreModal.remove();
    }));
    this.registerUnsub(events.on('song:stepScrollRate', direction => this.autoScroller.stepRate(direction)));
    this.registerUnsub(events.on('song:page', direction => this.autoScroller.page(direction)));
    // Arriba y abajo: con el scroll en marcha, su velocidad; parado, pasar página como un pedal.
    const upDown = direction => (this.autoScroller.isRunning ? this.autoScroller.stepRate(-direction) : this.autoScroller.page(direction));
    this.registerUnsub(events.on('song:down', () => upDown(1)));
    this.registerUnsub(events.on('song:up', () => upDown(-1)));
    this.registerUnsub(events.on('song:toggleStageMode', () => this.setStageMode(!this.isStageMode)));

    this.registerUnsub(events.on('song:toggleMetronome', () => this.songMetronome.toggle()));
    this.registerUnsub(events.on('song:stepMetronomeBpm', (delta) => this.songMetronome.stepBpm(delta)));
    this.registerUnsub(events.on('song:tapMetronome', () => this.songMetronome.handleTapTempo()));
    this.registerUnsub(events.on('song:openMetronomePanel', () => this.openSongMetronomePanel()));

    this.registerUnsub(events.on('song:toggleRecording', (opts) => {
      this.toggleRecording(opts?.video || false);
    }));

    this.registerUnsub(events.on('song:enterStageMode', () => {
      this.enterStageMode();
    }));

    this.registerUnsub(events.on('song:exitStageMode', () => {
      this.exitStageMode();
    }));
    const wake = () => { if (document.body.classList.contains('is-stage-quiet')) this.quietStage(); };
    document.addEventListener('mousemove', wake, { passive: true });
    this.registerUnsub(() => document.removeEventListener('mousemove', wake));

  }

  /** Lo que se ve es la partitura y no la letra. */
  get showsScore() { return this.viewMode === 'score' && this.performanceMode === 'play' && Boolean(this.currentSong?.data); }

  /** Una partitura se abre como partitura, salvo que la última vez se dejara en la letra. */
  firstView(song, recovered) {
    if (!song.data) return 'lyrics';
    const last = recovered?.viewMode || this.lastView;
    return last === 'lyrics' && song.lyricsChords ? 'lyrics' : 'score';
  }

  /** Ha llegado la letra de la canción abierta, o se sabe que no la hay. */
  sheetChanged() {
    this.backing.sheetChanged();
    this.refresh();
  }

  pauseSinging() { this.sing.pause(); }

  stopSinging() {
    this.sing.stop();
    const nav = document.getElementById('bottom-nav-container');
    if (nav) nav.style.display = '';
  }

  isSingingPlaying() { return this.performanceMode === 'sing' && this.backing.playing; }

  async setPerformanceMode(mode) {
    if (!['play', 'sing'].includes(mode)) return;
    this.stopSinging();
    pitchDetector.stop();
    this.isLiveListening = false;
    this.performanceMode = mode;
    localStorage.setItem('app_performance_mode', mode);
    if (mode === 'sing') {
      vocalCoachEngine.resetSessionStats();
      this.autoScroller.stop();
      void this.backing.loadSong(this.currentSong);
    }
    this.render();
  }

  /** De la pista sola a la grabación con voz, y al revés, en una canción preparada. */
  async openPracticePack(instrumental) {
    const previous = this.currentSong;
    const position = this.backing.currentTimeMs;
    this.pauseSinging();
    try {
      const song = await loadReadyKaraoke({ instrumental, packId: previous.practicePackId });
      if (this.currentSong !== previous) return;
      Object.assign(song._practiceRecovery, { karaokePositionMs: position, karaokeBase: 'karaoke' });
      state.set('activeSong', song);
      events.emit('ui:loadLyricsSong', song);
    } catch (error) { toast.show(error.message, 'error'); }
  }

  syncContextualState() {
    this.queuePracticeAutosave();
    events.emit('song:stateChanged', {
      transpose: this.transposeSemitones,
      isAutoScrolling: this.autoScroller.isRunning,
      scrollRate: this.autoScroller.rate,
      isRecording: this.audioRecorder.isRecording,
      isStageMode: this.isStageMode
    });
  }

  setTranspose(semitones) {
    if (!Number.isFinite(Number(semitones))) return;
    this.transposeSemitones = Math.max(-12, Math.min(12, Math.round(Number(semitones))));
    const focusedId = this.container?.contains(document.activeElement) ? document.activeElement.id : null;
    this.backing.setTranspose(this.transposeSemitones);
    this.queuePracticeAutosave();
    this.refresh();
    if (focusedId) this.container.querySelector(`#${CSS.escape(focusedId)}`)?.focus({ preventScroll: true });
    this.syncContextualState();
  }

  setCapo(fret) {
    this.capoFret = Math.max(0, Math.min(7, fret));
    this.queuePracticeAutosave();
    this.refresh();
  }

  /** La cejilla con la que salen en la guitarra las posturas de la canción. */
  defaultCapo() { return this.currentInstrument === 'guitar' ? Math.max(0, Math.min(7, Number(this.currentSong?.capo) || 0)) : 0; }

  setInstrument(inst) {
    const untouched = this.capoFret === this.defaultCapo();
    this.currentInstrument = inst;
    if (untouched) this.capoFret = this.defaultCapo();
    localStorage.setItem('app_instrument', inst);
    this.queuePracticeAutosave();
    chordEngine.setInstrument(inst);
    this.refresh();
  }

  /** Acordes sin séptimas, novenas ni bajos: las formas que se aprenden primero. */
  setSimplified(on) {
    this.isSimplified = Boolean(on);
    localStorage.setItem('app_simplified_chords', String(this.isSimplified));
    this.queuePracticeAutosave();
    this.refresh();
  }

  setHideChords(on) {
    this.hideChordsMode = Boolean(on);
    this.queuePracticeAutosave();
    this.refresh();
  }

  /**
   * Segundos que dura la canción como se va a tocar: los de sus compases, al tempo que
   * marque el metrónomo si se ha cambiado para practicarla más despacio.
   */
  songSeconds() {
    const song = this.currentSong;
    if (!song?.lyricsChords) return 0;
    if (this._length?.text !== song.lyricsChords || this._length.declared !== song.tempo) {
      const { durationSeconds, tempo } = buildPlayAlong(song);
      this._length = { text: song.lyricsChords, declared: song.tempo, seconds: durationSeconds, tempo };
    }
    const declared = Number(song.tempo) || 0;
    const { bpm } = this.songMetronome;
    const changed = declared ? declared / bpm : bpm === 120 ? 1 : this._length.tempo / bpm;
    return this._length.seconds * changed;
  }

  /** Acordes tal como suenan (con la transposición, sin la cejilla), uno por aparición. */
  soundingChords() {
    const text = typeof this.currentSong?.lyricsChords === 'string' ? this.currentSong.lyricsChords : '';
    const key = this.songKey(text);
    return chordEvents(text).events.map(event => ChordProParser.transposeChord(this.isSimplified ? ChordSvgRenderer.simplifyChord(event.name) : event.name, this.transposeSemitones, 0, key));
  }

  chordLabel(chord) {
    return ChordProParser.formatChordDisplay(chord, this.notationSystem === 'latin' ? 'latin' : 'anglo');
  }

  /** Nombre del tono que suena y del tono en que se colocan los dedos. */
  keyNames() {
    const key = this.songKey(this.currentSong?.lyricsChords);
    const notation = this.notationSystem === 'latin' ? 'latin' : 'anglo';
    return {
      sounding: key ? describeKey(key, { notation, semitones: this.transposeSemitones }) : '',
      shapes: key ? describeKey(key, { notation, semitones: this.transposeSemitones - this.capoFret }) : '',
    };
  }

  /** Tonalidad deducida del cifrado original (memorizada por texto). */
  songKey(rawLyrics) {
    const text = typeof rawLyrics === 'string' ? rawLyrics : '';
    if (this._keyCache?.text === text) return this._keyCache.key;
    const key = sheetKey(text);
    this._keyCache = { text, key };
    return key;
  }

  /** Descarga la canción en ChordPro tal como se ve (transposición y cejilla). */
  exportChordPro() {
    const song = this.currentSong;
    if (!song?.lyricsChords || typeof song.lyricsChords !== 'string') {
      toast.show('Esta canción no tiene cifrado para exportar', 'warning');
      return;
    }
    const key = this.songKey(song.lyricsChords);
    const text = toChordPro({ ...song, key: key ? describeKey(key, { semitones: this.transposeSemitones - this.capoFret }) : '' },
      { semitones: this.transposeSemitones, capoFret: this.capoFret, tone: key });
    const blob = new Blob([text], { type: 'application/x-chordpro;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${String(song.title || 'cancion').replace(/[\\/:*?"<>|]+/g, '').trim() || 'cancion'}.cho`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast.show('Guardado en ChordPro: se abre en OnSong, SongbookPro o cualquier editor', 'success');
  }

  setNotationSystem(notation) {
    this.notationSystem = notation;
    localStorage.setItem('app_notation', notation);
    this.queuePracticeAutosave();
    this.refresh();
  }

  toggleAutoScroll() {
    this.autoScroller.toggle();
  }

  /** En el atril, la barra se aparta sola con el scroll en marcha y vuelve al parar o mover el ratón. */
  quietStage() {
    clearTimeout(this._quietTimer);
    document.body.classList.remove('is-stage-quiet');
    if (!this.isStageMode || !this.autoScroller.isRunning) return;
    this._quietTimer = setTimeout(() => document.body.classList.add('is-stage-quiet'), STAGE_QUIET_MS);
    if (localStorage.getItem(STAGE_HINT_KEY)) return;
    localStorage.setItem(STAGE_HINT_KEY, '1');
    toast.show('Toca la letra para parar o seguir', 'info', { id: 'atril' });
  }

  toggleRecording(wantVideo = false) {
    this.audioRecorder.toggle(this.currentSong?.title || 'Ensayo', wantVideo);
  }

  enterStageMode() { this.setStageMode(true); }

  exitStageMode() { this.setStageMode(false); }

  setStageMode(on) {
    if (this.isStageMode === on) return;
    this.isStageMode = on;
    if (on) void document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    // Al cambiar de tamaño de pantalla, que siga arriba la misma línea que se estaba leyendo.
    const anchor = this.lineAtTop();
    document.body.classList.toggle('is-stage', on);
    document.body.classList.toggle('is-stage-light', on && storedStageLight());
    events.emit('ui:stageMode', on);
    this.render();
    this.container.querySelectorAll('.lyrics-line')[anchor]?.scrollIntoView({ block: 'start' });
    this.quietStage();
    this.syncContextualState();
  }

  /** Índice de la primera línea a la vista, o -1 si se está al principio de la hoja. */
  lineAtTop() {
    const { target, scrollTop } = this.autoScroller.readScrollMetrics();
    if (scrollTop < 40 || target === window) return -1;
    const top = target.getBoundingClientRect().top;
    return [...this.container.querySelectorAll('.lyrics-line')].findIndex(line => line.getBoundingClientRect().bottom > top);
  }

  toggleStageLight() {
    const light = !document.body.classList.contains('is-stage-light');
    try { localStorage.setItem(STAGE_LIGHT_KEY, String(light)); } catch { /* solo se pierde la preferencia */ }
    document.body.classList.toggle('is-stage-light', light);
    this.container.querySelector('#btnStageLight')?.setAttribute('aria-pressed', String(light));
  }

  setViewMode(mode) {
    if (mode === 'score' && !this.currentSong?.data) return;
    this.viewMode = mode;
    this.queuePracticeAutosave();
    if (mode === 'score') { this.autoScroller.stop(); this.songMetronome.stop(); }
    this.render();
  }

  async toggleFavorite() {
    const song = this.currentSong; if (!song?.id) return;
    song.isFavorite = await toggleFavorite({ id: song.id });
    this.songMenu.sync();
  }

  setFontSizeScale(delta) {
    this.fontSizeScale = Math.max(80, Math.min(180, this.fontSizeScale + delta));
    localStorage.setItem('lyrics_font_scale', this.fontSizeScale);
    this.queuePracticeAutosave();
    this.updateFontSizeInDOM();
    this.songMenu.sync();
  }

  updateFontSizeInDOM() {
    const container = this.container?.querySelector('.lyrics-chords-container');
    const scale = this.fontSizeScale / 100;
    if (container) {
      container.style.setProperty('--lyrics-font-scale', String(scale));
      container.style.setProperty('--lyrics-font-size', `${1.12 * scale}rem`);
    }
  }

  getPracticeSessionKey(song = this.currentSong) {
    if (!song) return '';
    return `tabs_practice_session_${karaokeSongKey(song)}`;
  }

  restorePracticeSession(song) {
    // Cada canción tiene su velocidad: la nueva no hereda la de la anterior.
    this.autoScroller.setRate(1);
    this.lastView = '';
    try {
      const raw = localStorage.getItem(this.getPracticeSessionKey(song));
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (Number.isFinite(Number(saved.transpose))) this.transposeSemitones = Math.max(-12, Math.min(12, Number(saved.transpose)));
      if (['guitar', 'piano', 'ukulele'].includes(saved.instrument)) this.currentInstrument = saved.instrument;
      // Un cero guardado por una versión anterior no es una elección: entonces no había otra.
      const chosen = saved.capo !== null && Number.isFinite(Number(saved.capo)) && (saved.version > 1 || Number(saved.capo) > 0);
      this.capoFret = chosen ? Math.max(0, Math.min(7, Number(saved.capo))) : this.defaultCapo();
      if (['anglo', 'latin', 'degrees'].includes(saved.notation)) this.notationSystem = saved.notation;
      if (Number.isFinite(Number(saved.fontSize))) this.fontSizeScale = Math.max(80, Math.min(180, Number(saved.fontSize)));
      if (Number.isFinite(saved.scrollRate)) this.autoScroller.setRate(saved.scrollRate);
      this.lastView = saved.viewMode;
      chordEngine.setInstrument(this.currentInstrument);
    } catch (_) {
      // A damaged preference must never prevent a song from opening.
    }
  }

  queuePracticeAutosave() {
    if (!this.currentSong) return;
    clearTimeout(this._sessionSaveTimer);
    this._sessionSaveTimer = setTimeout(() => this.savePracticeSession(), 180);
  }

  savePracticeSession() {
    clearTimeout(this._sessionSaveTimer);
    if (!this.currentSong) return;
    const session = {
      id: this.currentSong.id || null,
      title: this.currentSong.title || '',
      artist: this.currentSong.artist || '',
      version: 2,
      transpose: this.transposeSemitones,
      capo: this.capoFret === this.defaultCapo() ? null : this.capoFret,
      instrument: this.currentInstrument,
      notation: this.notationSystem,
      fontSize: this.fontSizeScale,
      viewMode: this.viewMode,
      scrollRate: this.autoScroller.rate,
      savedAt: Date.now()
    };
    try {
      localStorage.setItem(this.getPracticeSessionKey(), JSON.stringify(session));
      localStorage.setItem('tabs_last_session', JSON.stringify(session));
      const saved = this.sessionRecovery.flush({ song: this.currentSong,
        transposeSemitones: this.transposeSemitones, capoFret: this.capoFret,
        fontSizeScale: this.fontSizeScale, instrument: this.currentInstrument,
        notationSystem: this.notationSystem, visualTheme: this.visualTheme,
        hideChordsMode: this.hideChordsMode, isSimplified: this.isSimplified, viewMode: this.viewMode,
        scrollTop: this.autoScroller.readScrollMetrics().scrollTop,
        performanceMode: this.performanceMode, karaokeBase: this.backing.base, karaokePositionMs: this.backing.currentTimeMs || 0,
        autoScroll: { rate: this.autoScroller.rate } });
      if (!saved) throw new Error('Session storage unavailable');
      this._saveWarningShown = false;
    } catch (_) {
      if (!this._saveWarningShown) {
        toast.show('No se pudo guardar la sesión completa en este navegador. Puedes seguir practicando.', 'warning', 3500);
        this._saveWarningShown = true;
      }
    }
  }

  /** Tono, cejilla y afinación, debajo del título. */
  metaLine() {
    const { sounding } = this.keyNames();
    const tuning = this.currentSong?.tuning || 'Standard E';
    return `
      <span class="lyrics-song-artist">${escapeHTML(this.currentSong?.artist || 'Tabs & Chords PRO')}</span>
      ${sounding ? `<span class="lyrics-song-key" title="Tonalidad deducida de los acordes${this.transposeSemitones ? ', ya transpuesta' : ''}">Tono: ${escapeHTML(sounding)}</span>` : ''}
      ${this.capoFret > 0 ? `<span>Cejilla ${this.capoFret}</span>` : ''}
      ${/standard|est[aá]ndar/i.test(tuning) ? '' : `<span class="lyrics-song-tuning">Afinación: ${escapeHTML(tuning)}</span>`}`;
  }

  /** Repinta la letra. Cantando no: la música, la línea y la nota siguen donde estaban. */
  refresh() {
    if (!this.sing.mounted) { this.render(); return; }
    this.container.querySelector('.song-head .lyrics-song-meta-line')?.replaceChildren(...new DOMParser().parseFromString(this.metaLine(), 'text/html').body.childNodes);
    this.sing.sync();
  }

  render() {
    if (!this.container) return;
    this.sing.unmount();
    const singing = this.performanceMode === 'sing'; const scoring = this.showsScore;
    this._sameTitle = !singing && !scoring && lacksChords(this.currentSong) ? songs.sameTitleWithChords(this.currentSong) : null;
    this._drawnRecording = this.audioRecorder.isRecording;
    this._drawnTake = this.audioRecorder.recordedUrl;

    const title = this.currentSong?.title || 'Selecciona una canción';
    const artist = this.currentSong?.artist || 'Tabs & Chords PRO';
    const safeTitle = escapeHTML(title);
    const safeArtist = escapeHTML(artist);
    const rawLyrics = this.currentSong?.lyricsChords || '';
    this.visualTheme = localStorage.getItem('app_visual_theme') || 'paper';

    const mapChord = this.isSimplified ? chord => ChordSvgRenderer.simplifyChord(chord) : chord => chord;
    const songKey = this.songKey(rawLyrics);
    const uniqueChords = ChordProParser.extractUniqueChords(rawLyrics, this.transposeSemitones, this.capoFret, mapChord, songKey);
    const keyLabel = songKey ? describeKey(songKey, { notation: this.notationSystem === 'latin' ? 'latin' : 'anglo', semitones: this.transposeSemitones }) : '';
    const parsedHtml = singing || scoring ? '' : ChordProParser.parseToHtml(rawLyrics, {
      semitones: this.transposeSemitones,
      capoFret: this.capoFret,
      notation: this.notationSystem,
      hideChords: this.hideChordsMode,
      key: songKey,
      mapChord
    });

    this.container.innerHTML = `
      <div class="lyrics-chords-container theme-${this.visualTheme} ${this.isStageMode ? 'stage-mode-view' : ''} ${singing ? 'is-singing' : ''}" role="region" aria-label="Letra y acordes de ${safeTitle}">
        
${this.isStageMode ? `
          <header class="stage-head">
            <div>
              <h1 class="lyrics-song-title">${safeTitle}</h1>
              <p class="lyrics-song-meta-line"><span>${safeArtist}</span>${keyLabel ? `<span>Tono: ${escapeHTML(keyLabel)}</span>` : ''}${this.capoFret > 0 ? `<span>Cejilla ${this.capoFret}</span>` : ''}</p>
            </div>
            <div class="stage-head-tools" role="group" aria-label="Aspecto del atril">
              <button type="button" id="btnStageFontDecr" aria-label="Letra más pequeña"><small>A</small></button>
              <button type="button" id="btnStageFontIncr" aria-label="Letra más grande">A</button>
              <button type="button" id="btnStageLight" aria-pressed="${storedStageLight()}" aria-label="Fondo claro">${glyph('contrast', 22)}</button>
            </div>
          </header>` : `
          <header class="song-head">
            <div class="song-head-bar">
              <button class="song-head-btn" id="btnBackToExplore" type="button" aria-label="Volver a explorar">${glyph('back', 22)}</button>
              <div class="song-head-titles">
                <h1 class="lyrics-song-title">${safeTitle}</h1>
                <p class="lyrics-song-meta-line">${this.metaLine()}</p>
              </div>
              <div class="song-head-tools">
                <button id="btnMoreOptions" class="song-head-btn" type="button" aria-label="Ajustes y herramientas de la canción" aria-haspopup="dialog" aria-expanded="${this.songMenu.isOpen}">${glyph('more', 22)}</button>
              </div>
            </div>

            <div class="song-head-modes" ${scoring && !rawLyrics.trim() ? 'hidden' : ''}>
              ${this.currentSong?.data && !singing ? `<button id="btnToggleScoreView" class="btn-open-playalong" type="button">${glyph(scoring ? 'file' : 'score', 20)}${scoring ? 'Letra y acordes' : 'Partitura'}</button>` : ''}
              ${scoring ? '' : `<button id="btnPlaySingToggle" class="tc-mode-switch ${this.performanceMode === 'sing' ? 'is-sing' : 'is-play'}" type="button" role="switch" aria-checked="${this.performanceMode === 'sing'}" aria-label="Modo cantar">
                <span class="btn-mode-toggle ${this.performanceMode === 'play' ? 'active' : ''}" data-mode="play">Tocar</span>
                <span class="btn-mode-toggle ${this.performanceMode === 'sing' ? 'active' : ''}" data-mode="sing">Cantar</span>
              </button>`}
              ${!singing && !scoring && hasPlayableChords(this.currentSong) ? `
              <button id="btnOpenPlayAlong" class="btn-open-playalong" type="button" aria-label="Abrir Play Along: sigue los acordes y el rasgueo con banda">
                <span class="pa-mini-cells" aria-hidden="true"><i></i><i></i><i></i></span>
                Play Along
              </button>` : ''}
            </div>
          </header>`}

          ${singing ? this.sing.render() : ''}

          ${!singing && this.audioRecorder.recordedUrl && !this.audioRecorder.isRecording ? `
            <section class="song-take" aria-label="Última toma grabada">
              <strong>Última toma</strong>
              ${this.audioRecorder.recordWithCamera
                ? `<video controls playsinline src="${this.audioRecorder.recordedUrl}"></video>`
                : `<audio controls src="${this.audioRecorder.recordedUrl}"></audio>`}
              <div class="song-take-actions">
                <button type="button" class="tc-button" id="btnDownloadRecording">Guardar</button>
                <button type="button" class="tc-button" id="btnDismissRecording">Descartar</button>
              </div>
            </section>
          ` : ''}

          ${!singing && !scoring && !this.hideChordsMode && !this.isStageMode ? ChordDiagramRenderer.renderGallery(uniqueChords, { instrument: this.currentInstrument, notation: this.notationSystem }) : ''}

        <div id="lyricsBodyContent" ${scoring || singing ? 'hidden' : ''}>${scoring || singing ? '' : `
          ${this.isStageMode ? '' : versionSwitch(this.currentSong)}${lyricsNotice(this.currentSong)}${videoNotice(this.currentSong)}${chordsNotice(this.currentSong, this._sameTitle)}
          ${parsedHtml}
          <footer class="song-foot" ${this.isStageMode ? 'hidden' : ''}>
          ${this.hideChordsMode ? '' : this.strumPractice.render(this.currentSong, uniqueChords)}
          <button type="button" id="btnToggleYouTube" class="youtube-companion-trigger">${glyph('video', 20)}<span>${this.currentSong?.youtubeVideoId ? 'Ver el vídeo original' : 'Añadir el vídeo original'}</span></button>
          ${sheetSources(this.currentSong)}
          </footer>`}
        </div>
      </div>
    `;

    this.updateFontSizeInDOM();
    this.bindEvents();
    this.songMenu.sync();
    this.bindChordStrip(uniqueChords);

    const nav = document.getElementById('bottom-nav-container');
    const onScreen = Boolean(document.getElementById('score-viewport')?.classList.contains('active-view'));
    if (nav) nav.style.display = (singing || scoring) && onScreen ? 'none' : '';
    this.container.classList.toggle('is-singing', singing);
    // La partitura necesita su sitio a la vista antes de dibujarse.
    document.getElementById('score-viewport')?.classList.toggle('shows-score', scoring);
    document.getElementById('alphatab')?.toggleAttribute('hidden', !scoring);
    if (scoring && onScreen) this.scorePlayer.show(this.currentSong); else this.scorePlayer.hide();
    if (singing) { this.autoScroller.stop(); this.sing.mount(this.container); }
  }

  bindEvents() {
    this.container.querySelector('#btnBackToExplore')?.addEventListener('click', () => {
      // Detener cualquier loop antes de cambiar de vista evita que el
      // auto-scroll siga moviendo el viewport mientras se navega atrás.
      this.autoScroller.stop();
      this.songMetronome?.stop('navigation');
      const leave = () => { this.stopSinging(); appHistory.back(); };
      if (this.sing.heardEnough && this.sing.mounted && !this.sing.summaryShown) {
        this.sing.rest();
        void this.sing.showSummary({ onClose: leave });
      } else leave();
    });

    // --- Toggle Real Deslizante Tocar / Cantar ---
    const handleToggleMode = async (targetMode) => {
      if (targetMode === this.performanceMode) return;
      await this.setPerformanceMode(targetMode);
    };

    this.container.querySelector('#btnOpenPlayAlong')?.addEventListener('click', async () => {
      this.autoScroller.stop();
      this.songMetronome?.stop?.();
      const { openPlayAlong } = await import('./PlayAlongView.js');
      openPlayAlong(this.currentSong, {
        transpose: this.transposeSemitones,
        instrument: this.currentInstrument,
        // Con la ventana abierta la canción se ha podido volver a pintar: el botón es otro.
        onClose: () => this.container?.querySelector('#btnOpenPlayAlong')?.focus({ preventScroll: true }),
      });
    });
    const playSingToggle = this.container.querySelector('#btnPlaySingToggle');
    playSingToggle?.addEventListener('click', (e) => {
      const labelClicked = e.target.closest('[data-mode]');
      let nextMode;
      if (labelClicked) {
        const clickedMode = labelClicked.dataset.mode;
        // If clicking the currently active mode, toggle to the other mode
        nextMode = clickedMode === this.performanceMode 
          ? (this.performanceMode === 'play' ? 'sing' : 'play')
          : clickedMode;
      } else {
        nextMode = this.performanceMode === 'play' ? 'sing' : 'play';
      }
      handleToggleMode(nextMode);
    });


    this.container.querySelector('#btnToggleScoreView')?.addEventListener('click', () => {
      this.setViewMode(this.viewMode === 'score' ? 'lyrics' : 'score');
      this.container.querySelector('#btnToggleScoreView')?.focus({ preventScroll: true });
    });

    this.container.querySelector('#btnToggleYouTube')?.addEventListener('click', () => this.openVideoSheet());

    this.container.querySelector('#btnDownloadRecording')?.addEventListener('click', () => this.audioRecorder.download(this.currentSong?.title));
    this.container.querySelector('#btnDismissRecording')?.addEventListener('click', () => {
      this.audioRecorder.dismiss();
      this.render();
    });

    this.strumPractice.mount(this.container);
    this.container.querySelector('[data-lyrics-retry]')?.addEventListener('click', () => void retryLyrics(this.currentSong));
    this.container.querySelector('[data-edit-version]')?.addEventListener('click', () => openAddSong({ song: this.currentSong }));
    mountVersionSwitch(this.container, this.currentSong, target => events.emit('song:open', target));
    this.container.querySelector('[data-same-title]')?.addEventListener('click', () => events.emit('song:open', this._sameTitle));
    this.container.querySelector('[data-add-chords]')?.addEventListener('click', () => openAddSong({ title: this.currentSong.title, artist: this.currentSong.artist, text: this.currentSong.lyricsChords }));

    this.container.querySelector('#btnStageFontDecr')?.addEventListener('click', () => this.setFontSizeScale(-10));
    this.container.querySelector('#btnStageFontIncr')?.addEventListener('click', () => this.setFontSizeScale(10));

    this.container.querySelector('#btnMoreOptions')?.addEventListener('click', () => {
      if (this.showsScore) this.scorePlayer.openMenu(() => this.container.querySelector('#btnMoreOptions')); else this.songMenu.open();
    });
    this.container.querySelector('#btnStageLight')?.addEventListener('click', () => this.toggleStageLight());
    
    // Tocar un acorde, en la letra o en la tira, enseña cómo se pone; un diagrama ya visible suena.
    this.container.querySelector('.lyrics-chords-container')?.addEventListener('click', event => {
      const badge = event.target.closest('.chord-badge');
      const card = event.target.closest('.song-chord-visual-card');
      // En el atril, con la letra andando, tocar es parar aunque el dedo caiga en un acorde.
      if (badge && this.isStageMode && this.autoScroller.isRunning) { this.autoScroller.stop('toque'); return; }
      if (!badge && !card) { this.handlePageTap(event); return; }
      event.stopPropagation();
      if (card) chordEngine.auditionChord(card.dataset.chord, this.currentInstrument);
      else this.chordPopover.show(badge.dataset.chord || badge.dataset.originalChord, badge, this.currentInstrument, this.notationSystem);
    });
  }

  /** Un toque en la letra para el scroll; en el atril también lo arranca: es el botón más grande que hay. */
  handlePageTap(event) {
    if (event.target.closest('button, a, input, label, summary, audio, video, .sing-stage') || String(getSelection() || '')) return;
    // El toque que cierra la ficha de un acorde solo cierra la ficha.
    if (performance.now() - (this._chordClosedAt || -1000) < 500) return;
    if (this.autoScroller.isRunning) this.autoScroller.stop('toque');
    else if (this.isStageMode) this.autoScroller.start();
  }

  bindChordStrip(chords) {
    const strip = this.container.querySelector('.song-chords');
    strip?.querySelector('#btnToggleDiagrams').addEventListener('click', event => {
      const on = !ChordDiagramRenderer.showsDiagrams;
      ChordDiagramRenderer.showsDiagrams = on;
      strip.classList.toggle('is-diagrams', on);
      event.currentTarget.setAttribute('aria-pressed', String(on));
      const row = strip.querySelector('.song-chords-row');
      row.innerHTML = ChordDiagramRenderer.renderChords(chords, { instrument: this.currentInstrument, notation: this.notationSystem });
      row.scrollLeft = 0;
    });
  }

  async shareSong() {
    const { title = 'Canción', artist = '' } = this.currentSong || {};
    const data = { title, text: `Estoy practicando ${title}${artist ? ` de ${artist}` : ''} en Tabs & Chords.`, url: window.location.href };
    try {
      if (typeof navigator.share === 'function') { await navigator.share(data); return; }
      if (!navigator.clipboard?.writeText) throw new Error('Portapapeles no disponible');
      await navigator.clipboard.writeText(`${data.text} ${data.url}`);
      toast.show('Enlace copiado', 'success');
    } catch (error) {
      if (error?.name !== 'AbortError') toast.show('No se ha podido compartir. Copia el enlace de la barra del navegador.', 'warning');
    }
  }

  /** Imprime el repertorio abierto, con el instrumento y el cifrado de ahora. */
  async exportSongbook() {
    const [{ printSetlist }, { setlistManager }] = await Promise.all([import('./Songbook.js'), import('../data/SetlistManager.js')]);
    await printSetlist(setlistManager.activeSetlistId, { instrument: this.currentInstrument, notation: this.notationSystem });
  }

  async toggleLiveListening() {
    const { handsFreeController, VOICE_HELP } = await import('../ai/HandsFreeController.js');
    if (handsFreeController.isListening) {
      handsFreeController.stop();
      this.isLiveListening = false;
      toast.show('Ya no escucho órdenes de voz');
    } else if (handsFreeController.start()) {
      this.isLiveListening = true;
      toast.show(`Te escucho. Di ${VOICE_HELP}`, 'success', 7000);
    } else {
      toast.show('Este navegador no entiende órdenes de voz. En el iPhone, ábrelo en Safari; en Android, en Chrome.', 'warning');
    }
  }

  openShortcutsGuide() {
    const keys = [['← →', 'Pasar página'], ['Re Pág / Av Pág', 'Pasar página'], ['Espacio', 'Scroll en marcha o en pausa'], ['↑ ↓', 'Scroll más deprisa o más despacio; parado, pasar página'], ['Inicio', 'Volver al principio'], ['M', 'Metrónomo'], ['G', 'Modo atril'], ['N', 'Tema siguiente del repertorio'], ['A', 'Afinador'], ['/', 'Buscar otra canción'], ['Esc', 'Cerrar lo que esté abierto']];
    this.shortcutsSheet = new Sheet({
      id: 'shortcutsGuideOverlay', closeId: 'btnCloseShortcutsGuide', closeLabel: 'Cerrar atajos', title: 'Pedales y atajos',
      subtitle: 'Un pedal Bluetooth que mande teclas funciona igual.', returnFocus: () => this.container?.querySelector('#btnMoreOptions'),
      onClose: () => { this.shortcutsSheet = null; },
    });
    this.shortcutsSheet.body.innerHTML = `<dl class="song-shortcuts">${keys.map(([key, what]) => `<div><dt><kbd>${key}</kbd></dt><dd>${what}</dd></div>`).join('')}</dl>`;
  }

  openSongMetronomePanel() {
    if (!this.currentSong || this.metronomeSheet) return;
    const m = this.songMetronome;
    const choices = (label, name, options) => `
      <fieldset class="tc-segmented"><legend>${label}</legend><div class="tc-segmented-track">
        ${options.map(([value, text]) => `<button type="button" class="metro-option" data-metro-${name}="${value}">${text}</button>`).join('')}
      </div></fieldset>`;
    this.metronomeSheet = new Sheet({
      id: 'songMetronomeOverlay', className: 'song-metronome', closeId: 'btnCloseSongMetronome', closeLabel: 'Cerrar metrónomo',
      title: 'Metrónomo', subtitle: this.currentSong.title || '',
      onClose: () => { this.metronomeSheet = null; },
    });
    const { body } = this.metronomeSheet;
    body.innerHTML = `
      <div class="metro-tempo">
        <button type="button" id="songMetroMinus" aria-label="Reducir 1 BPM">${glyph('minus', 24)}</button>
        <p><strong id="songMetroBpmDisplay"></strong><span>BPM · <em id="songMetroTempoName"></em></span></p>
        <button type="button" id="songMetroPlus" aria-label="Aumentar 1 BPM">${glyph('plus', 24)}</button>
      </div>
      <input id="songMetroBpmRange" type="range" min="30" max="280" aria-label="Tempo del metrónomo">
      <div class="metro-actions">
        <button type="button" class="tc-button" id="songMetroTap">Marcar a golpes</button>
        <button type="button" class="tc-button is-primary" id="btnSongMetroToggle"></button>
      </div>
      ${choices('Compás', 'signature', ['2/4', '3/4', '4/4', '6/8', '12/8'].map(ts => [ts, ts]))}
      ${choices('Compases de entrada', 'countin', [[0, 'Sin'], [1, '1'], [2, '2'], [4, '4']])}`;
    const on = (id, type, action) => body.querySelector(id).addEventListener(type, action);
    on('#songMetroTap', 'click', () => m.handleTapTempo());
    on('#songMetroMinus', 'click', () => m.stepBpm(-1));
    on('#songMetroPlus', 'click', () => m.stepBpm(1));
    on('#songMetroBpmRange', 'input', event => m.setBpm(event.target.value));
    on('#btnSongMetroToggle', 'click', () => m.toggle());
    body.querySelectorAll('[data-metro-signature]').forEach(button => button.addEventListener('click', () => m.setTimeSignature(button.dataset.metroSignature)));
    body.querySelectorAll('[data-metro-countin]').forEach(button => button.addEventListener('click', () => m.setCountIn(button.dataset.metroCountin)));
    this.updateSongMetronomeDOM();
  }

  closeSongMetronomePanel() { this.metronomeSheet?.close(); }

  /** Vídeo de referencia de la canción: se ve aquí mismo y se puede cambiar el enlace. */
  openVideoSheet() {
    if (!this.currentSong || this.videoSheet) return;
    const song = this.currentSong;
    const saved = () => (/^[A-Za-z0-9_-]{11}$/.test(song.youtubeVideoId || '') ? song.youtubeVideoId : '');
    const sheet = this.videoSheet = new Sheet({
      id: 'youtubeCompanion', className: 'youtube-companion', closeId: 'btnCloseYouTube', closeLabel: 'Cerrar vídeo',
      title: 'Vídeo original', subtitle: song.title || '',
      returnFocus: () => this.container?.querySelector('#btnToggleYouTube'),
      onClose: () => { this.videoSheet = null; },
    });
    sheet.body.innerHTML = `
      <div class="youtube-frame" hidden></div>
      <form id="youtubeCompanionForm" novalidate>
        <label for="youtubeCompanionUrl">Enlace de YouTube</label>
        <div><input id="youtubeCompanionUrl" type="url" inputmode="url" value="${saved() ? `https://youtu.be/${saved()}` : ''}" placeholder="https://youtu.be/…" autocomplete="off" aria-describedby="youtubeCompanionStatus"><button type="submit" class="tc-button is-primary">Guardar</button></div>
        <p id="youtubeCompanionStatus" role="status"></p>
        <a class="tc-button" id="btnOpenYouTubeSearch" href="${escapeHTML(buildYouTubeSearchUrl(song))}" target="_blank" rel="noopener noreferrer">Buscar en YouTube</a>
      </form>`;
    const frame = sheet.body.querySelector('.youtube-frame');
    const input = sheet.body.querySelector('#youtubeCompanionUrl');
    const status = sheet.body.querySelector('#youtubeCompanionStatus');
    const show = () => {
      frame.hidden = !saved();
      frame.innerHTML = saved() ? `<iframe title="Vídeo original de ${escapeHTML(song.title || 'la canción')}" referrerpolicy="strict-origin-when-cross-origin" src="https://www.youtube-nocookie.com/embed/${saved()}?autoplay=0&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>` : '';
    };
    show();
    if (!saved()) input.focus({ preventScroll: true });
    sheet.body.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const videoId = extractYouTubeVideoId(input.value);
      input.setAttribute('aria-invalid', String(!videoId));
      if (!videoId) { status.textContent = 'Introduce un enlace válido de YouTube.'; return; }
      song.youtubeVideoId = saveSongYouTubeVideoId(song, videoId) || videoId;
      status.textContent = 'Guardado para esta canción.';
      show();
      const trigger = this.container?.querySelector('#btnToggleYouTube span');
      if (trigger) trigger.textContent = 'Ver el vídeo original';
    });
  }

  updateSongMetronomeDOM() {
    this.songMenu?.sync();
    const root = this.metronomeSheet?.body;
    if (!root) return;
    const m = this.songMetronome;
    const bpm = root.querySelector('#songMetroBpmDisplay');
    const tempo = root.querySelector('#songMetroTempoName');
    const range = root.querySelector('#songMetroBpmRange');
    const toggle = root.querySelector('#btnSongMetroToggle');
    if (bpm) bpm.textContent = String(m.bpm);
    if (tempo) tempo.textContent = m.getTempoName();
    if (range) range.value = String(m.bpm);
    if (toggle) toggle.textContent = m.isRunning ? 'Pausar metrónomo' : 'Iniciar metrónomo';
    const mark = (button, on) => { button.classList.toggle('active', on); button.setAttribute('aria-pressed', String(on)); };
    root.querySelectorAll('[data-metro-signature]').forEach(button => mark(button, button.dataset.metroSignature === m.timeSignature));
    root.querySelectorAll('[data-metro-countin]').forEach(button => mark(button, Number(button.dataset.metroCountin) === m.countInMeasures));
  }

  destroy() {
    this.letSleep();
    this.chordPopover.close({ restoreFocus: false });
    this.songMenu.close({ restoreFocus: false });
    [this.shortcutsSheet, this.metronomeSheet, this.videoSheet].forEach(sheet => sheet?.close({ restoreFocus: false }));
    this.strumPractice.stop();
    this.savePracticeSession();
    this.autoScroller.stop();
    this.pinchZoom?.destroy();
    this.songMetronome?.destroy();
    this.sing.destroy();
    super.destroy();
  }
}

export default LyricsChordsView;
