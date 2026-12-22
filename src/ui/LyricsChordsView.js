/**
 * @file LyricsChordsView.js
 * @description Vista principal de Letra con Acordes interactivos Multi-Instrumento (Guitarra, Piano, Ukelele).
 * Arquitectura modular Clean Code con SRP (Single Responsibility Principle).
 */

import { Component } from './Component.js';
import { events } from '../core/EventBus.js';
import { state } from '../core/State.js';
import { chordEngine } from '../tools/ChordEngine.js';
import { pitchDetector } from '../audio/PitchDetector.js';
import { vocalCoachEngine } from '../audio/VocalCoachEngine.js';
import { describeMicrophoneProblem, resumeAudio } from '../audio/AudioSession.js';
import { KaraokeBackingEngine } from '../audio/KaraokeBackingEngine.js';
import { karaokeSongKey } from '../data/KaraokeBackingStore.js';
import { SessionRecovery } from '../data/SessionRecovery.js';
import { PitchLaneCanvas } from './lyrics/PitchLaneCanvas.js';
import { onlineSongProvider } from '../data/OnlineSongProvider.js';
import { assessSong } from '../data/catalog/CatalogQuality.js';
import { toast } from './Toast.js';
import { ChordProParser } from './lyrics/ChordProParser.js';
import { toChordPro } from './lyrics/SheetFormats.js';
import { chordEvents, estimateKey } from '../data/catalog/HarmonyCheck.js';
import { describeKey } from '../tools/chord/ChordDegrees.js';
import { ChordDiagramRenderer } from './lyrics/ChordDiagramRenderer.js';
import { SongAutoScroller } from './lyrics/SongAutoScroller.js';
import { SongAudioRecorder } from './lyrics/SongAudioRecorder.js';
import { ChordPopoverModal } from './lyrics/ChordPopoverModal.js';
import { SongMetronomeCompanion } from './lyrics/SongMetronomeCompanion.js';
import { extractYouTubeVideoId, saveSongYouTubeVideoId, buildYouTubeSearchUrl } from './lyrics/YouTubeCompanion.js';
import { escapeHTML } from '../utils/sanitize.js';
import { Sheet } from './Sheet.js';
import { glyph } from './Glyphs.js';
import { SongMenu } from './lyrics/SongMenu.js';
import { PinchZoom } from './lyrics/PinchZoom.js';
import { StrumPractice } from './lyrics/StrumPractice.js';
import { transposeChordName } from '../tools/chord/ChordTheory.js';
import { ChordSvgRenderer } from '../tools/chord/ChordSvgRenderer.js';
import { findPublicVocalReferences, loadPublicVocalReference } from '../data/PublicVocalReferences.js';
import { loadReadyKaraoke } from '../data/ReadyKaraokePractice.js';
import { findOnlineKaraoke, buildKaraokeProviderSearch } from '../data/OnlineKaraokeCatalog.js';
import { OnlineKaraokePlayer } from './lyrics/OnlineKaraokePlayer.js';
import { buildPlayAlong, hasPlayableChords } from '../playalong/PlayAlongModel.js';

const CHORD_MARKER_RE = /\[[A-G][#b]?(?:m|min|maj|dim|aug|sus|add|[#b]?\d|\+)*(?:\/[A-G][#b]?)?\]/i;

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
    this.strumPractice = new StrumPractice();
    this.isLiveListening = false;
    this.isGeneratedChordGuide = false;
    this.wakeLock = null;
    this.pitchLane = null;
    this.backing = new KaraokeBackingEngine({
      onChange: () => this.updateKaraokeState(),
      onEnded: () => { this.pauseSinging(); this.showVocalScorecard({ reason: 'completed' }); }
    });
    this.karaokeTrackMode = 'original';
    this.micStatus = 'Micrófono desactivado';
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
        if (isRecording !== this._drawnRecording || url !== this._drawnTake) this.render();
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
      if (document.hidden) { this.stopSinging(); this.songMetronome.stop(); this.autoScroller.stop(); }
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
      this.currentSong = song;
      this.publicVocalReferences = [];
      void findPublicVocalReferences(song).then(refs => { if (this.currentSong === song) { this.publicVocalReferences = refs; this.updatePublicReferenceOptions(); } }).catch(() => {});
      this.transposeSemitones = 0;
      this.capoFret = 0;
      this.visualTheme = localStorage.getItem('app_visual_theme') || 'paper';
      this.performanceMode = 'play';
      localStorage.setItem('app_performance_mode', 'play');
      this.restorePracticeSession(song);
      this.audioRecorder.dismiss();
      this._scorecardShown = false;
      try { vocalCoachEngine.resetSessionStats(); } catch (_) {}

      try {
        // Fill missing catalog lyrics without replacing imported/user-authored content.
        const curatedLyrics = onlineSongProvider.getKnownSongLyrics(song.title, song.artist);
        if (curatedLyrics && !String(song.lyricsChords || '').trim()) {
          song.lyricsChords = curatedLyrics;
          song.contentSource = 'repository_unverified';
        }
        const hadChordMarkersBeforeLoad = CHORD_MARKER_RE.test(String(song.lyricsChords || ''));
        if (this.currentSong && (!this.currentSong.lyricsChords || this.currentSong.lyricsChords.trim().length === 0)) {
          const lyrics = await onlineSongProvider.fetchLyricsAndChords(song.title, song.artist);
          if (this.currentSong !== song) return;
          song.lyricsChords = lyrics;
          if (lyrics && !song.contentSource) song.contentSource = 'repository_unverified';
        }
        const sourceLyrics = String(song.lyricsChords || '');
        this.isGeneratedChordGuide = assessSong(song).generated;
        // Never place guessed chords into an existing song's lyrics.
        if (this.currentSong) {
          const { resolveSongMetadata } = await import('../data/catalog/SongMetadataResolver.js');
          if (this.currentSong !== song) return;
          const meta = resolveSongMetadata(this.currentSong.title, this.currentSong.artist, this.currentSong.genre);
          if (meta?.tempo && !Number(this.currentSong.tempo)) this.currentSong.tempo = meta.tempo;
          if (meta?.difficulty && !this.currentSong.difficulty) this.currentSong.difficulty = meta.difficulty;

          const { getSongYouTubeVideoId, getSongKaraokeVideoId } = await import('./lyrics/YouTubeCompanion.js');
          if (this.currentSong !== song) return;
          this.currentSong.youtubeVideoId = getSongYouTubeVideoId(this.currentSong);
          this.currentSong.karaokeVideoId = getSongKaraokeVideoId(this.currentSong);
          const online = await findOnlineKaraoke(song).catch(()=>null);
          if (this.currentSong !== song) return;
          this.currentSong.onlineKaraokeSource = online;
          if (!this.currentSong.karaokeVideoId && online?.videoId) this.currentSong.karaokeVideoId = online.videoId;
        }
      } catch (e) {
        console.warn('[LyricsChordsView] Error obteniendo acordes online:', e);
        toast.show('No se han podido cargar los acordes', 'error');
      }

      if (this.currentSong !== song) return;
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
      void this.backing.loadSong(song).then(() => {
        if (this.currentSong === song) {
          if (recovered?.karaokeMode === 'synth') this.backing.setMode('synth');
          if (Number.isFinite(recovered?.karaokePositionMs)) this.backing.seek(recovered.karaokePositionMs);
        }
        if (this.currentSong === song && this.pitchLane) {
          this.pitchLane.setTargetLyrics(song.lyricsChords, song.tempo, song);
          this.updateKaraokeState();
        }
      });
      this.backing.setTranspose(this.transposeSemitones);
      this.onlineKaraokeOpen = Boolean(song._openOnlineKaraoke && song.karaokeVideoId);
      delete song._openOnlineKaraoke;
      this.setViewMode('lyrics');
      this.render();
      this.autoScroller.writeScrollTop(this.autoScroller.readScrollMetrics(), Number.isFinite(recovered?.scrollTop) ? recovered.scrollTop : 0);
      this.syncContextualState();
    };

    this.registerUnsub(events.on('score:loaded', ({ score, isDemo }) => {
      if (isDemo) return;
      const activeSong = state.get('activeSong');
      if (activeSong) handleSongLoad(activeSong);
    }));

    this.registerUnsub(events.on('ui:loadLyricsSong', handleSongLoad));
    this.registerUnsub(events.on('ui:switchTab', tab => {
      if (tab === 'player') queueMicrotask(() => this.keepAwake());
      else {
        this.letSleep();
        this.chordPopover.close({ restoreFocus: false });
        this.savePracticeSession();
        this.stopSinging();
        this.songMetronome.stop();
        this.autoScroller.stop();
      }
    }));
    this.registerUnsub(events.on('vocalCoach:error', error => {
      if (this.performanceMode !== 'sing') return;
      this.micProblem = describeMicrophoneProblem(error);
      this.micStatus = this.micProblem;
      this.updateKaraokeState();
      if (this.onlineKaraokeOpen) this.syncOnlineKaraokeStage();
    }));
    this.registerUnsub(events.on('song:loaded', handleSongLoad));
    this.registerUnsub(events.on('settings:accidentalsChanged', () => {
      this.render();
      this.syncContextualState();
    }));

    this.registerUnsub(events.on('song:transpose', (step) => {
      this.setTranspose(this.transposeSemitones + step);
    }));

    // Órdenes de voz y de la sala de ensayo.
    this.registerUnsub(events.on('song:play', () => {
      if (this.performanceMode === 'sing') void this.playSinging();
      else if (!this.autoScroller.isRunning) this.toggleAutoScroll();
    }));
    this.registerUnsub(events.on('song:pause', () => {
      if (this.performanceMode === 'sing') this.pauseSinging();
      if (this.autoScroller.isRunning) this.toggleAutoScroll();
      if (this.songMetronome.isRunning) this.songMetronome.stop();
    }));
    this.registerUnsub(events.on('song:toStart', () => {
      if (this.performanceMode === 'sing') { this.backing?.seek(0); this.pitchLane?.seek(0); this.updateKaraokeState(); }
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

    // Pausa si dejo de cantar: solo si está activada y tras un silencio largo.
    this._smartPauseTimer = null;
    this.registerUnsub(events.on('vocalCoach:silence', () => {
      if (this.smartPauseEnabled && this.isSingingPlaying()) {
        if (!this._smartPauseTimer) {
          this._smartPauseTimer = setTimeout(() => {
            this._smartPauseTimer = null;
            if (this.smartPauseEnabled && this.isSingingPlaying()) {
              this.pauseSinging();
              this._setSingerRibbonPausedState();
              const btn = this.container?.querySelector('#btnSingPlayPause');
              if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" width="36" height="36" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
              toast.show('En pausa: hace un rato que no se oye tu voz');
            }
          }, 4500); // 4.5 segundos continuos para respetar pausas musicales naturales
        }
      }
    }));

    this.registerUnsub(events.on('vocalCoach:pitch', (pitchData) => {
      if (this._smartPauseTimer) {
        clearTimeout(this._smartPauseTimer);
        this._smartPauseTimer = null;
      }
      // Actualizar medidor de volumen (RMS) en la UI solo si la canción está reproduciendo
      const bar = this.container?.querySelector('#singMicMeterBar');
      if (bar) {
        if (!this.isSingingPlaying() && !this.onlineKaraokeOpen) {
          bar.style.width = '0%';
        } else {
          const rms = pitchData.rms || 0;
          const percent = Math.min(100, (rms / 0.1) * 100);
          bar.style.width = `${percent}%`;
          bar.classList.toggle('is-loud', percent > 80);
        }
      }
    }));

    // Vocal Coach Engine: actualizar colores y afinación SOLO cuando la canción está reproduciendo
    this.registerUnsub(events.on('vocalCoach:pitch', (pitch) => {
      if (this.performanceMode !== 'sing' || !pitch) return;
      if (this.onlineKaraokeOpen) { this._updateFreePitch(pitch); return; }
      if (!this.isSingingPlaying()) {
        this._setSingerRibbonPausedState();
        return;
      }
      this._updateSingerRibbonColor(pitch);
    }));

    this.registerUnsub(events.on('vocalCoach:silence', () => {
      if (this.onlineKaraokeOpen) { this._updateFreePitch(null); return; }
      if (!this.isSingingPlaying()) {
        this._setSingerRibbonPausedState();
        return;
      }
      const ribbon = this.container?.querySelector('#singerVocalRibbon');
      if (ribbon) {
        ribbon.classList.remove('in-tune', 'near-tune', 'out-tune');
      }
    }));
  }

  renderOnlineKaraoke() {
    const id=extractYouTubeVideoId(this.currentSong?.karaokeVideoId || '');
    if (!this.onlineKaraokeOpen || !id) return '';
    const source = this.currentSong?.onlineKaraokeSource;
    const provider = source ? escapeHTML(source.channel || source.brand || 'KaraokeNerds') : '';
    const video = `https://www.youtube-nocookie.com/embed/${id}?autoplay=0&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
    return `<section class="online-karaoke-player" aria-label="Karaoke online">
      <div class="online-karaoke-heading">
        <div>
          <strong>Karaoke online</strong>
          ${provider ? `<span class="online-karaoke-credit">Vídeo de ${provider}</span>` : ''}
        </div>
        <button type="button" id="btnCloseOnlineKaraoke" aria-label="Cerrar karaoke online">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>
      <iframe id="onlineKaraokeIframe" title="Karaoke del proveedor" width="100%" height="200" src="${video}" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
      <div class="online-karaoke-foot">
        <p id="onlineKaraokeStatus" role="status">Conectando con YouTube…</p>
        <a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener noreferrer" aria-label="Abrir en YouTube si el vídeo no se reproduce">Abrir en YouTube</a>
      </div>
    </section>`;
  }

  syncOnlineKaraokeStage() {
    const stage=this.container?.querySelector('#singStageWorkspace');
    stage?.classList.toggle('uses-online-karaoke',Boolean(this.onlineKaraokeOpen));
    if (this.onlineKaraokeOpen) {
      this.pitchLane?.stop();
      vocalCoachEngine.targetProvider=null;
      vocalCoachEngine.referenceMode=false;
      vocalCoachEngine.setTargetNote(null);
      vocalCoachEngine.setPlaybackActive(false);
      const label=this.container?.querySelector('#singerPitchNoteLabel');
      if(label)label.textContent=vocalCoachEngine.isRunning?'Afinación libre · canta una nota':this.micProblem||'Activa el micrófono para ver tu afinación';
    }
  }

  setOnlineKaraoke(open) {
    this.pauseSinging();
    vocalCoachEngine.resetSessionStats();
    this.onlineKaraokeOpen=Boolean(open);
    this.render();
    if (open) this.container?.querySelector('#btnCloseOnlineKaraoke')?.focus({preventScroll:true});
    else this.container?.querySelector('#btnOpenOnlineKaraoke')?.focus({preventScroll:true});
  }

  renderKaraokePanel() {
    const originalVideoId = this.currentSong?.youtubeVideoId || '';
    const instrumentalVideoId = this.currentSong?.karaokeVideoId || this.currentSong?.backingTrackVideoId || '';
    const videoCandidate = this.getSingModeVideoId() || originalVideoId;
    const activeVideoId = /^[A-Za-z0-9_-]{11}$/.test(videoCandidate) ? videoCandidate : '';
    const isVocalComfort = Boolean(this.backing?.vocalComfortMode);

    return `
      <section class="karaoke-audio-companion-panel tc-transport" id="karaokeAudioCompanion" aria-label="Base de canto">
        <div class="tc-transport-row karaoke-mic-row" role="group" aria-label="Controles de canto">
          <button type="button" id="btnSingRestart" class="tc-round" aria-label="Volver al inicio" title="Volver al inicio">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/></svg>
          </button>
          <button type="button" id="btnSingPlayPause" class="tc-play" aria-label="Reproducir base">▶</button>
          <button type="button" id="btnKaraokeMic" class="tc-mic" aria-pressed="false" aria-label="Activar micrófono">Micrófono</button>
          <button type="button" id="btnFinishVocalSession" class="tc-finish" aria-label="Terminar y ver resumen" title="Terminar y ver resumen">Terminar</button>
        </div>
              <div class="karaoke-online-actions">
                ${instrumentalVideoId ? '<button type="button" id="btnOpenOnlineKaraoke">Karaoke online</button>' : ''}
                <a href="${escapeHTML(this.currentSong?.onlineKaraokeSource?.sourceUrl || buildKaraokeProviderSearch(this.currentSong))}" target="_blank" rel="noopener noreferrer">${this.currentSong?.onlineKaraokeSource ? 'Más pistas del proveedor' : 'Buscar karaoke real'}</a>
              </div>
              <div class="karaoke-actions-inline">
                <button type="button" id="btnImportKaraokeBacking" ${this.backing?.loading ? 'disabled' : ''}>Importar audio</button>
                <input type="file" id="karaokeBackingFile" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" hidden>
              </div>
              <p class="karaoke-error" id="karaokeBackingError" role="alert" hidden></p>
        <div class="karaoke-timeline tc-timeline">
          <output id="karaokeTime">0:00 / 0:00</output>
          <input type="range" id="karaokeSeek" aria-label="Posición de la base" min="0" max="1" step="0.1" value="0">
        </div>
        <div class="tc-transport-status">
          <p id="karaokeBackingStatus" class="karaoke-backing-status-text" role="status">Preparando acompañamiento…</p>
          <span id="karaokeMicStatus" role="status">Micrófono desactivado</span>
        </div>
        <div id="publicReferenceOptions" class="public-reference-options"></div>
        <!-- Opciones secundarias en la misma vista -->
        <details class="karaoke-secondary-drawer" id="karaokeSecondaryDrawer" ${this._karaokeAdvancedOpen ? 'open' : ''}>
          <summary class="karaoke-drawer-summary">
            <span class="karaoke-drawer-title">Más opciones de canto</span>
            <span class="karaoke-drawer-sub">Melodía, mezcla, sincronización y vídeo</span>
          </summary>

          <div class="karaoke-drawer-content">
            <div class="karaoke-card-group tc-sing-prefs">
              <span class="karaoke-group-label">Cómo cantas</span>
              <div class="karaoke-actions-inline">
                <button type="button" id="btnToggleSmartPause" aria-pressed="${Boolean(this.smartPauseEnabled)}" title="Pausa la base si dejas de cantar">Pausa si dejo de cantar</button>
                <button type="button" id="btnToggleVocalComfort" class="karaoke-comfort-pill ${isVocalComfort ? 'active' : ''}" aria-pressed="${isVocalComfort}" title="Reduce algunas frecuencias de la base generada">Base suave: ${isVocalComfort ? 'ON' : 'OFF'}</button>
                <button type="button" class="btn-ribbon-range-finder" id="btnOpenRangeFinder" title="Encuentra tu rango vocal">Mi rango vocal</button>
              </div>
              <p class="karaoke-source-note" id="karaokeTimingNote">Letra con avance estimado. Sin melodía vocal de referencia.</p>
            </div>
            ${this.currentSong?.practicePackId ? '<div class="karaoke-actions-inline"><button type="button" data-practice-audio="original">Escuchar voz original</button>' + (this.currentSong.practiceHasInstrumental !== false ? '<button type="button" data-practice-audio="instrumental">Usar instrumental</button>' : '<span>Esta grabación incluye la voz del artista.</span>') + '<a href="' + escapeHTML(/^https:\/\/github\.com\/UltraStar-Deluxe\/songs\//.test(this.currentSong.referenceInfo?.sourceUrl || '') ? this.currentSong.referenceInfo.sourceUrl : 'https://github.com/UltraStar-Deluxe/songs') + '" target="_blank" rel="noopener noreferrer">' + escapeHTML(this.currentSong.artist) + ' · ' + escapeHTML(this.currentSong.referenceInfo?.license || 'Licencia del paquete') + '</a></div>' : ''}
            <!-- Bloque 1: Fuente y Archivo de Audio -->
            <div class="karaoke-card-group">
              <span class="karaoke-group-label">Pista y Archivo de Audio</span>
              <div class="karaoke-source-switch" role="group" aria-label="Fuente de acompañamiento">
                <label><input type="radio" name="karaokeSource" value="local" checked> Pista real</label>
                <label><input type="radio" name="karaokeSource" value="synth"> Guía de práctica</label>
              </div>
              <p class="karaoke-source-note" id="karaokeSourceNote">Audio guardado en este dispositivo.</p>
                <button type="button" id="btnRemoveKaraokeBacking" ${this.backing?.loading || !this.backing?.record ? 'disabled' : ''}>Borrar base</button>
              <button type="button" id="btnAssociateLegacyBacking" hidden>Asociar base anterior a esta versión</button>

            </div>

            <!-- Bloque 2: Mezcla y Sincronización -->
            <div class="karaoke-card-group">
              <span class="karaoke-group-label">Mezcla y Sincronización</span>
              <div class="karaoke-mixer">
                <label>Volumen de base <input type="range" id="karaokeVolume" min="0" max="1" step="0.01" value="0.65"></label>
                <label>Tempo de práctica <input type="number" id="karaokeTempo" min="40" max="220" step="1" value="${Number(this.backing?.tempoBpm || this.currentSong?.tempo) || 72}" ${this.backing?.loading ? 'disabled' : ''}></label>
                <label>Inicio de letra (s) <input type="number" id="karaokeOffset" min="-600" max="600" step="0.1" value="0" ${this.backing?.mode !== 'local' || !this.backing?.record ? 'disabled' : ''}></label>
              </div>
              <div class="karaoke-mixer">
                <label>Margen de afinación <select id="karaokeTolerance"><option value="100" ${vocalCoachEngine.centsTolerance === 100 ? 'selected' : ''}>Fácil · ±1 semitono</option><option value="50" ${vocalCoachEngine.centsTolerance === 50 ? 'selected' : ''}>Normal · ±50 cents</option><option value="25" ${vocalCoachEngine.centsTolerance === 25 ? 'selected' : ''}>Exigente · ±25 cents</option></select></label>
                <label>Retraso del micrófono (ms) <input id="karaokeMicLatency" type="number" min="0" max="500" step="10" value="${vocalCoachEngine.inputLatencyMs}"></label>
              </div>
              <p class="karaoke-source-note">Usa auriculares: el detector también puede seguir instrumentos y altavoces. Si las entradas llegan tarde, ajusta el retraso del micrófono. Importa una referencia de la misma versión del audio.</p>

            </div>

            <!-- Bloque 3: Letra LRC y Vídeo de Referencia -->
            <div class="karaoke-card-group">
              <span class="karaoke-group-label">Letra Sincronizada y Vídeo</span>
              <div class="karaoke-lyrics-import">
                <button type="button" id="btnImportKaraokeLyrics" ${this.backing?.loading ? 'disabled' : ''}>Importar letra con tiempos · LRC</button>
                <input type="file" id="karaokeLyricsFile" accept=".lrc,text/plain" hidden>
                <button type="button" id="btnImportVocalReference">Importar melodía · UltraStar / JSON</button>
                <input type="file" id="vocalReferenceFile" accept=".txt,.json,text/plain,application/json" hidden>
              </div>
              ${activeVideoId && !this.onlineKaraokeOpen ? `
                <div class="karaoke-video-block" aria-label="Referencia de vídeo">
                  <div class="karaoke-track-switch" role="group" aria-label="Fuente de vídeo de la pista">
                    <button type="button" id="btnKaraokeTrackOriginal" class="${this.karaokeTrackMode === 'original' ? 'active' : ''}" data-karaoke-track="original" ${originalVideoId ? '' : 'disabled'}>Original</button>
                    <button type="button" id="btnKaraokeTrackInstrumental" class="${this.karaokeTrackMode === 'instrumental' ? 'active' : ''}" data-karaoke-track="instrumental" ${instrumentalVideoId ? '' : 'disabled'}>Instrumental</button>
                  </div>
                  <iframe id="karaokeYouTubeIframe" loading="lazy" title="Vídeo de referencia de la canción" width="100%" height="240" referrerpolicy="strict-origin-when-cross-origin" src="https://www.youtube-nocookie.com/embed/${activeVideoId}?autoplay=0&rel=0&modestbranding=1" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
                </div>
              ` : ''}
              ${/^[A-Za-z0-9_-]{11}$/.test(this.currentSong?.youtubeVideoId || '') ? `<a class="karaoke-video-link" href="https://www.youtube.com/watch?v=${this.currentSong.youtubeVideoId}" target="_blank" rel="noopener noreferrer">Vídeo opcional en YouTube</a>` : ''}
            </div>
          </div>
        </details>
      </section>
    `;
  }

  updatePublicReferenceOptions() {
    const host = this.container?.querySelector('#publicReferenceOptions');
    if (!host) return;
    if (this.currentSong?.vocalMelody?.length) { host.innerHTML = ''; return; }
    const refs = this.publicVocalReferences || [];
    host.innerHTML = refs.length ? '<p>Melodía comunitaria disponible. Necesita el audio de la misma versión.</p>' + refs.map((ref,index) => '<button type="button" data-public-reference="' + index + '">Usar melodía disponible' + (refs.length > 1 ? ' · ' + (index+1) : '') + '</button>').join('') : '';
    host.querySelectorAll('[data-public-reference]').forEach(button => button.addEventListener('click',async () => {
      const song = this.currentSong; button.disabled = true;
      try {
        const file = await loadPublicVocalReference(refs[Number(button.dataset.publicReference)]);
        if (this.currentSong !== song) return;
        if (await this.backing.importReference(file)) {
          vocalCoachEngine.resetSessionStats(); this.pauseSinging(); this.updateKaraokeState(); this.updatePublicReferenceOptions();
          toast.show('Referencia comunitaria guardada. Comprueba que corresponde a tu grabación.', 'success', 2500);
        }
      } catch(error) { toast.show(error.message, 'error', 2500); }
      finally { if (button.isConnected) button.disabled = false; }
    }));
  }

  updateKaraokeState() {
    this.pitchLane?.setTranspose(this.backing?.effectiveTranspose || 0);
    const panel = this.container?.querySelector('#karaokeAudioCompanion');
    if (!panel || !this.backing) return;
    const engine = this.backing;
    const local = engine.mode === 'local';
    const status = engine.loading ? 'Preparando base…' : local
      ? engine.record ? `${engine.record.name} · guardada en este dispositivo` : 'Esta canción aún no tiene una base importada.'
      : 'Acompañamiento generado · no es una grabación original';
    const backingStatusEl = panel.querySelector('#karaokeBackingStatus');
    if (backingStatusEl) backingStatusEl.textContent = status;
    const sourceNoteEl = panel.querySelector('#karaokeSourceNote');
    if (sourceNoteEl) sourceNoteEl.textContent = local
      ? `Velocidad ${engine.playbackRate.toFixed(2)}× · el navegador conserva el tono. Los tiempos siguen al audio.${this.transposeSemitones ? ' El audio y la referencia vocal no se transponen; el cambio de tono solo afecta al cifrado. Usa la guía generada para ensayar en otro tono.' : ''}`
      : `${engine.chords.length ? 'Arreglo estimado del cifrado' : 'Pulso de práctica, sin acordes disponibles'} a ${Math.round(engine.tempoBpm)} BPM · tono ${engine.transposeSemitones > 0 ? '+' : ''}${engine.transposeSemitones} st. No reproduce el arreglo original.`;
    panel.querySelectorAll('[name="karaokeSource"]').forEach(input => {
      input.checked = input.value === engine.mode;
      input.disabled = engine.loading;
    });
    const error = panel.querySelector('#karaokeBackingError');
    if (error) {
      error.textContent = engine.error;
      error.hidden = !engine.error;
    }
    const importBtn = panel.querySelector('#btnImportKaraokeBacking');
    const importRow = importBtn?.closest('.karaoke-actions-inline');
    const extras = panel.querySelector('.karaoke-drawer-content');
    if(importRow && extras) {
      if(engine.record && importRow.parentElement !== extras) extras.prepend(importRow);
      else if(!engine.record && importRow.parentElement === extras) panel.insertBefore(importRow,panel.querySelector('#karaokeBackingError'));
    }
    const associate = panel.querySelector('#btnAssociateLegacyBacking');
    if (associate) { associate.hidden = !engine.legacyRecord; associate.disabled = engine.loading; }
    if (importBtn) importBtn.disabled = engine.loading;
    const lyricsImportBtn = panel.querySelector('#btnImportKaraokeLyrics');
    if (lyricsImportBtn) lyricsImportBtn.disabled = engine.loading;
    const referenceBtn = panel.querySelector('#btnImportVocalReference');
    if (referenceBtn) referenceBtn.disabled = engine.loading;
    const removeBtn = panel.querySelector('#btnRemoveKaraokeBacking');
    if (removeBtn) removeBtn.disabled = engine.loading || !engine.record;
    const volume = panel.querySelector('#karaokeVolume');
    if (volume && document.activeElement !== volume) volume.value = engine.volume;
    const offset = panel.querySelector('#karaokeOffset');
    if (offset) {
      offset.disabled = !local || !engine.record;
      if (document.activeElement !== offset) offset.value = engine.offsetMs / 1000;
    }
    const tempo = panel.querySelector('#karaokeTempo');
    if (tempo) {
      tempo.disabled = engine.loading;
      if (document.activeElement !== tempo) tempo.value = Math.round(engine.tempoBpm || this.currentSong?.tempo || 72);
    }
    const seek = panel.querySelector('#karaokeSeek');
    if (seek) {
      seek.disabled = !engine.ready;
      seek.max = Math.max(1, engine.durationMs / 1000);
      if (document.activeElement !== seek) seek.value = engine.currentTimeMs / 1000;
    }
    const format = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
    const timeEl = panel.querySelector('#karaokeTime');
    if (timeEl) timeEl.textContent = `${format(engine.currentTimeMs)} / ${format(engine.durationMs)}`;
    const micStatusEl = panel.querySelector('#karaokeMicStatus');
    if (micStatusEl) micStatusEl.textContent = this.micStatus;
    const play = this.container.querySelector('#btnSingPlayPause');
    if (play) {
      play.disabled = !engine.ready || this.onlineKaraokeOpen;
      play.setAttribute('aria-label', engine.playing ? 'Pausar canto' : 'Reproducir base');
      play.title = engine.playing ? 'Pausar canto' : 'Reproducir base';
      play.textContent = engine.playing ? 'Ⅱ' : '▶';
    }
    const ribbonMic = this.container.querySelector('#btnRibbonMic');
    if (ribbonMic) {
      // Junto a «Activa el micrófono…», debajo del vídeo: ahí es donde se mira al cantar.
      ribbonMic.hidden = !this.onlineKaraokeOpen;
      ribbonMic.disabled = Boolean(vocalCoachEngine.starting);
      ribbonMic.classList.toggle('is-on', vocalCoachEngine.isRunning);
      ribbonMic.parentElement.classList.toggle('is-listening', vocalCoachEngine.isRunning);
      ribbonMic.parentElement.classList.toggle('has-problem', Boolean(this.micProblem));
      ribbonMic.textContent = vocalCoachEngine.starting ? 'Esperando permiso…' : vocalCoachEngine.isRunning ? 'Parar' : 'Activar micrófono';
      ribbonMic.setAttribute('aria-label', vocalCoachEngine.isRunning ? 'Parar micrófono' : ribbonMic.textContent);
    }
    const mic = panel.querySelector('#btnKaraokeMic');
    if (mic) {
      mic.disabled = Boolean(vocalCoachEngine.starting);
      mic.textContent = vocalCoachEngine.isRunning ? 'Micrófono activo' : 'Micrófono';
      mic.setAttribute('aria-label', vocalCoachEngine.isRunning ? 'Desactivar micrófono' : 'Activar micrófono');
      mic.setAttribute('aria-pressed', String(vocalCoachEngine.isRunning));
    }
    const comfortBtn = panel.querySelector('#btnToggleVocalComfort');
    if (comfortBtn) {
      const active = Boolean(engine.vocalComfortMode);
      comfortBtn.classList.toggle('active', active);
      comfortBtn.setAttribute('aria-pressed', String(active));
      comfortBtn.textContent = `Base suave: ${active ? 'ON' : 'OFF'}`;
    }
    const heroLabel = this.container.querySelector('.sing-mic-label');
    if (heroLabel) heroLabel.textContent = vocalCoachEngine.isRunning ? 'Micrófono activo' : 'Micrófono apagado';
    if(this.onlineKaraokeOpen) {this.syncOnlineKaraokeStage();return;}
    const lane = this.pitchLane;
    if (!lane) return;
    if (lane._sourceCues !== this.currentSong?.lyricCues || lane._sourceMelody !== this.currentSong?.vocalMelody) {
      lane.setTargetLyrics(this.currentSong?.lyricsChords, this.currentSong?.tempo, this.currentSong || {});
      lane._sourceCues = this.currentSong?.lyricCues;
      lane._sourceMelody = this.currentSong?.vocalMelody;
    }
    const lines = lane.lyricLines || [];
    const time = this.getKaraokeClockMs();
    const index = lines.findIndex(line => time >= line.startTime && time < line.startTime + line.duration);
    const curLine = this.container?.querySelector('#karaokeCurrentLine');
    // Con melodía aportada, la pista escribe la línea sílaba a sílaba.
    if (curLine && !(lane.targetBlocks.length && lane.options.lyricHost === curLine)) {
      curLine.textContent = index >= 0 ? lines[index].text
        : time < (lines[0]?.startTime || 0) ? 'Introducción instrumental' : lines.length ? '' : 'Sin letra disponible para esta canción.';
    }
    const nextLine = this.container?.querySelector('#karaokeNextLine');
    if (nextLine && !(lane.targetBlocks.length && lane.options.nextLyricHost === nextLine)) {
      nextLine.textContent = (index >= 0 ? lines[index + 1] : lines.find(line => line.startTime > time))?.text || '';
    }
    const timingNote = panel?.querySelector('#karaokeTimingNote');
    if (timingNote) {
      timingNote.textContent = [
        lane.timingIsEstimated ? 'Letra con avance estimado.' : 'Letra con tiempos aportados.',
        lane.targetBlocks.length ? (this.currentSong?.referenceInfo?.sourceType === 'community_transcription' ? 'Referencia comunitaria; comprueba la versión del audio.' : 'Melodía vocal aportada.') : 'Afinación cromática; sin evaluación de la melodía original.'
      ].join(' ');
    }
  }

  async startSingingMicrophone() {
    const song = this.currentSong;
    this.micStatus = 'Esperando permiso del micrófono…';
    this.micProblem = '';
    const pending = vocalCoachEngine.start();
    this.updateKaraokeState();
    const ok = await pending;
    if (this.performanceMode !== 'sing' || song !== this.currentSong) return false;
    if (ok) this.micStatus = 'Micrófono activo';
    this.updateKaraokeState();
    return ok;
  }

  async playSinging() {
    if (this.onlineKaraokeOpen) return;
    if (!this.pitchLane || this.performanceMode !== 'sing') return;
    const lane = this.pitchLane;
    if (await this.backing.play()) {
      if (this.pitchLane !== lane || this.performanceMode !== 'sing') { this.backing.pause(); return; }
      lane.seek(this.backing.lyricTimeMs);
      lane.play();
      this._scorecardShown = false;
      this.container.querySelector('#singerPitchNoteLabel').textContent = vocalCoachEngine.isRunning
        ? (lane.targetBlocks.length ? 'Escuchando la señal · melodía aportada' : 'Escuchando la señal · afinación cromática') : 'Base en reproducción · micrófono desactivado';
    }
    this.updateKaraokeState();
  }

  pauseSinging() {
    this.backing?.pause();
    this.pitchLane?.pause();
    vocalCoachEngine.setPlaybackActive(false);
    clearTimeout(this._smartPauseTimer);
    this._smartPauseTimer = null;
    this._setSingerRibbonPausedState();
    this.updateKaraokeState();
  }

  stopSinging() {
    this.onlineKaraokeOpen=false;
    this.onlinePlayer?.destroy();
    this.onlinePlayer=null;
    this.container?.querySelector('#onlineKaraokeIframe')?.remove();
    this.pauseSinging();
    vocalCoachEngine.stop();
    vocalCoachEngine.setTargetNote(null);
    this.micStatus = 'Micrófono desactivado';
    this.pitchLane?.stop();
    this.pitchLane = null;
    this._songCompletedUnsub?.();
    this._songCompletedUnsub = null;
    const nav = document.getElementById('bottom-nav-container');
    if (nav) nav.style.display = '';
    this.updateKaraokeState();
  }

  async setPerformanceMode(mode) {
    if (!['play', 'sing'].includes(mode)) return;
    this.stopSinging();
    pitchDetector.stop();
    this.isLiveListening = false;
    this.performanceMode = mode;
    localStorage.setItem('app_performance_mode', mode);
    this.render();
    if (mode === 'sing') {
      vocalCoachEngine.resetSessionStats();
      await this.backing.loadSong(this.currentSong);
      this.updateKaraokeState();
    }
  }

  isSingingPlaying() {
    return Boolean(this.performanceMode === 'sing' && (this.pitchLane?.isPlaying || this.backing?.playing));
  }

  getKaraokeClockMs() {
    return Number(this.backing?.lyricTimeMs) || 0;
  }

  /** Marcador sobre la pista: porcentaje de melodía cantada y notas acertadas. */
  renderLiveScore(summary) {
    const value = this.container?.querySelector('#singLiveScore');
    const label = this.container?.querySelector('#singLiveScoreLabel');
    const box = this.container?.querySelector('#singScoreBox');
    if (!value || !label) return;
    this._lastScoreSummary = summary;
    if (!summary.hasMelody) {
      value.textContent = '♪';
      label.textContent = 'Afinación libre · sin melodía';
    } else if (!summary.listening) {
      value.textContent = '—';
      label.textContent = 'Activa el micrófono para puntuar';
    } else if (summary.percent == null) {
      value.textContent = '0%';
      label.textContent = summary.totalNotes + ' notas por cantar';
    } else {
      value.textContent = summary.percent + '%';
      label.textContent = summary.hitNotes + ' de ' + summary.passedNotes + ' notas';
    }
    box?.classList.toggle('is-good', (summary.percent ?? 0) >= 70);
  }

  /**
   * Karaoke online: qué nota suena y cuánto se desvía de la más cercana. No hay melodía
   * con la que comparar, así que no se dice si es «la» nota de la canción.
   */
  _updateFreePitch(pitch) {
    const note = this.container?.querySelector('#singFreeNote');
    const needle = this.container?.querySelector('#singCentsNeedle');
    const label = this.container?.querySelector('#singerPitchNoteLabel');
    if (!note || !needle || !label || !vocalCoachEngine.isRunning) return;
    const cents = Math.max(-50, Math.min(50, Number(pitch?.cents) || 0));
    const tuned = pitch && Math.abs(cents) <= 15;
    note.textContent = pitch ? `${pitch.note}${pitch.octave ?? ''}` : '—';
    needle.style.left = `${50 + cents}%`;
    needle.parentElement.classList.toggle('is-active', Boolean(pitch));
    needle.parentElement.classList.toggle('is-tuned', Boolean(tuned));
    const text = !pitch ? 'Afinación libre · canta una nota'
      : tuned ? 'Afinación libre · en la nota'
        : Math.abs(cents) <= 30 ? `Afinación libre · un pelín ${cents < 0 ? 'baja' : 'alta'}` : 'Afinación libre · entre dos notas';
    // Es un role="status": solo se toca cuando cambia, para no saturar al lector de pantalla.
    if (label.textContent !== text) label.textContent = text;
  }

  _setSingerRibbonPausedState() {
    const ribbon = this.container?.querySelector('#singerVocalRibbon');
    const noteEl = this.container?.querySelector('#singerNoteBig');
    const labelEl = this.container?.querySelector('#singerPitchNoteLabel');
    const freqEl = this.container?.querySelector('#singerFreqBadge');
    const scaleCursor = this.container?.querySelector('#singerScaleCursor');

    if (ribbon) {
      ribbon.classList.remove('in-tune', 'near-tune', 'out-tune');
    }
    if (noteEl) {
      noteEl.textContent = '—';
      noteEl.className = 'ribbon-note-big';
    }
    if (labelEl) {
      labelEl.textContent = 'En pausa';
    }
    if (freqEl) {
      freqEl.textContent = '0 Hz';
    }
    if (scaleCursor) {
      scaleCursor.style.top = '50%';
      scaleCursor.className = 'singer-scale-cursor';
    }
  }

  /**
   * Actualiza el color de la cinta de cantante según la afinación detectada.
   * Verde = perfecto (≤15 cents), Naranja = casi (16-35), Rojo = desafinado (>35)
   */
  _updateSingerRibbonColor(pitch) {
    const ribbon = this.container?.querySelector('#singerVocalRibbon');
    const noteEl = this.container?.querySelector('#singerNoteBig');
    const labelEl = this.container?.querySelector('#singerPitchNoteLabel');
    const freqEl = this.container?.querySelector('#singerFreqBadge');
    const scaleCursor = this.container?.querySelector('#singerScaleCursor');

    const absCents = Math.abs(pitch.centsOffset ?? pitch.cents ?? 0);
    const tolerance = vocalCoachEngine.centsTolerance || 50;
    let tuneClass = 'out-tune';
    let statusText = pitch.centsOffset < 0 ? 'baja un poco más de la cuenta' : 'sube un poco más de la cuenta';
    if (absCents <= tolerance) { tuneClass = 'in-tune'; statusText = 'en la nota'; }
    else if (absCents <= tolerance + 30) { tuneClass = 'near-tune'; statusText = pitch.centsOffset < 0 ? 'un pelín baja' : 'un pelín alta'; }

    if (ribbon) {
      ribbon.classList.remove('in-tune', 'near-tune', 'out-tune');
      ribbon.classList.add(tuneClass);
    }
    if (noteEl) {
      noteEl.textContent = pitch.note || '—';
      noteEl.className = `ribbon-note-big ${tuneClass}`;
    }
    if (labelEl) {
      labelEl.textContent = `${pitch.note}${pitch.octave ?? ''} · ${statusText}`;
    }
    if (freqEl) {
      freqEl.textContent = `${Math.round(pitch.frequency)} Hz`;
    }
    // Mover cursor en la escala vertical de notas
    if (scaleCursor && pitch.midi) {
      // Escala: C2(36) a D6(86) → mapear a 0-100% (top=agudo, bottom=grave)
      const minMidi = 36, maxMidi = 86;
      const clampedMidi = Math.max(minMidi, Math.min(maxMidi, pitch.midi));
      const pct = 100 - ((clampedMidi - minMidi) / (maxMidi - minMidi)) * 100;
      scaleCursor.style.top = `${pct}%`;
      scaleCursor.className = `singer-scale-cursor ${tuneClass}`;
    }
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
    this.render();
    if (focusedId) this.container.querySelector(`#${CSS.escape(focusedId)}`)?.focus({ preventScroll: true });
    this.syncContextualState();
  }

  setCapo(fret) {
    this.capoFret = Math.max(0, Math.min(7, fret));
    this.queuePracticeAutosave();
    this.render();
  }

  setInstrument(inst) {
    this.currentInstrument = inst;
    localStorage.setItem('app_instrument', inst);
    this.queuePracticeAutosave();
    chordEngine.setInstrument(inst);
    this.render();
  }

  /** Acordes sin séptimas, novenas ni bajos: las formas que se aprenden primero. */
  setSimplified(on) {
    this.isSimplified = Boolean(on);
    localStorage.setItem('app_simplified_chords', String(this.isSimplified));
    this.queuePracticeAutosave();
    this.render();
  }

  setHideChords(on) {
    this.hideChordsMode = Boolean(on);
    this.queuePracticeAutosave();
    this.render();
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
    return chordEvents(text).events.map(event => transposeChordName(this.isSimplified ? ChordSvgRenderer.simplifyChord(event.name) : event.name, this.transposeSemitones));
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
    const { events } = chordEvents(text);
    const key = events.length >= 2 ? estimateKey(events) : null;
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
      { semitones: this.transposeSemitones, capoFret: this.capoFret });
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
    this.render();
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
    const alphatabEl = document.getElementById('alphatab');
    const lyricsContent = this.container.querySelector('#lyricsBodyContent');
    if (this.viewMode === 'score') {
      if(this.onlineKaraokeOpen) this.stopSinging();
      if (alphatabEl) alphatabEl.style.display = 'block';
      if (lyricsContent) lyricsContent.style.display = 'none';
      // Forzar a AlphaTab a recalcular su tamaño al volverse visible
      window.dispatchEvent(new Event('resize'));
    } else {
      if (alphatabEl) alphatabEl.style.display = 'none';
      if (lyricsContent) lyricsContent.style.display = 'block';
    }
    this.render();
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
    try {
      const raw = localStorage.getItem(this.getPracticeSessionKey(song));
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (Number.isFinite(Number(saved.transpose))) this.transposeSemitones = Math.max(-12, Math.min(12, Number(saved.transpose)));
      if (Number.isFinite(Number(saved.capo))) this.capoFret = Math.max(0, Math.min(7, Number(saved.capo)));
      if (['guitar', 'piano', 'ukulele'].includes(saved.instrument)) this.currentInstrument = saved.instrument;
      if (['anglo', 'latin', 'degrees'].includes(saved.notation)) this.notationSystem = saved.notation;
      if (Number.isFinite(Number(saved.fontSize))) this.fontSizeScale = Math.max(80, Math.min(180, Number(saved.fontSize)));
      if (Number.isFinite(saved.scrollRate)) this.autoScroller.setRate(saved.scrollRate);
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
      transpose: this.transposeSemitones,
      capo: this.capoFret,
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
        performanceMode: this.performanceMode, karaokeMode:this.backing?.mode, karaokePositionMs: this.backing?.currentTimeMs || 0,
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

  render() {
    this.onlinePlayer?.destroy();
    this.onlinePlayer=null;
    if (!this.container) return;
    this._drawnRecording = this.audioRecorder.isRecording;
    this._drawnTake = this.audioRecorder.recordedUrl;

    const title = this.currentSong?.title || 'Selecciona una canción';
    const artist = this.currentSong?.artist || 'Tabs & Chords PRO';
    const tuning = this.currentSong?.tuning || 'Standard E';
    const safeTitle = escapeHTML(title);
    const safeArtist = escapeHTML(artist);
    const safeTuning = escapeHTML(tuning);
    const rawLyrics = this.currentSong?.lyricsChords || '';
    const quality = assessSong(this.currentSong || {});
    this.visualTheme = localStorage.getItem('app_visual_theme') || 'paper';

    const mapChord = this.isSimplified ? chord => ChordSvgRenderer.simplifyChord(chord) : chord => chord;
    const uniqueChords = ChordProParser.extractUniqueChords(rawLyrics, this.transposeSemitones, this.capoFret, mapChord);
    const songKey = this.songKey(rawLyrics);
    const shapeKey = songKey ? { ...songKey, tonic: (((songKey.tonic + this.transposeSemitones - this.capoFret) % 12) + 12) % 12 } : null;
    const keyLabel = songKey ? describeKey(songKey, { notation: this.notationSystem === 'latin' ? 'latin' : 'anglo', semitones: this.transposeSemitones }) : '';
    const parsedHtml = ChordProParser.parseToHtml(rawLyrics, {
      semitones: this.transposeSemitones,
      capoFret: this.capoFret,
      notation: this.notationSystem,
      hideChords: this.hideChordsMode,
      key: shapeKey,
      mapChord
    });

    this.container.innerHTML = `
      <div class="lyrics-chords-container theme-${this.visualTheme} ${this.isStageMode ? 'stage-mode-view' : ''}" role="region" aria-label="Letra y acordes de ${safeTitle}">
        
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
                <p class="lyrics-song-meta-line">
                  <span class="lyrics-song-artist">${safeArtist}</span>
                  ${keyLabel ? `<span class="lyrics-song-key" title="Tonalidad deducida de los acordes${this.transposeSemitones ? ', ya transpuesta' : ''}">Tono: ${escapeHTML(keyLabel)}</span>` : ''}
                  ${this.capoFret > 0 ? `<span>Cejilla ${this.capoFret}</span>` : ''}
                  ${/standard|est[aá]ndar/i.test(tuning) ? '' : `<span class="lyrics-song-tuning">Afinación: ${safeTuning}</span>`}
                </p>
              </div>
              <div class="song-head-tools">
                <button id="btnToggleScoreView" class="song-head-btn song-head-score ${this.viewMode === 'score' ? 'active' : ''}" type="button" ${this.currentSong?.data ? '' : 'hidden disabled'} aria-pressed="${this.viewMode === 'score'}" aria-label="${this.viewMode === 'score' ? 'Volver a letra y acordes' : 'Ver la partitura'}">${glyph('score', 22)}</button>
                <button id="btnMoreOptions" class="song-head-btn" type="button" aria-label="Ajustes y herramientas de la canción" aria-haspopup="dialog" aria-expanded="${this.songMenu.isOpen}">${glyph('more', 22)}</button>
              </div>
            </div>

            <div class="song-head-modes">
              <button id="btnPlaySingToggle" class="tc-mode-switch ${this.performanceMode === 'sing' ? 'is-sing' : 'is-play'}" type="button" role="switch" aria-checked="${this.performanceMode === 'sing'}" aria-label="Modo cantar">
                <span class="btn-mode-toggle ${this.performanceMode === 'play' ? 'active' : ''}" data-mode="play">Tocar</span>
                <span class="btn-mode-toggle ${this.performanceMode === 'sing' ? 'active' : ''}" data-mode="sing">Cantar</span>
              </button>
              ${hasPlayableChords(this.currentSong) ? `
              <button id="btnOpenPlayAlong" class="btn-open-playalong" type="button" aria-label="Abrir Play Along: sigue los acordes y el rasgueo con banda">
                <span class="pa-mini-cells" aria-hidden="true"><i></i><i></i><i></i></span>
                Play Along
              </button>` : ''}
            </div>
          </header>`}

          <!-- Singer Live Pitch Stage (Modo Cantar) - Experiencia Single-Page centrada en afinación -->
          ${this.performanceMode === 'sing' ? `
            <div class="sing-stage-workspace tc-stage ${this.currentSong?.vocalMelody?.length ? '' : 'no-melody'}" id="singStageWorkspace">
              ${this.renderOnlineKaraoke()}
              <div class="tc-stage-main">
                <div class="singer-pitch-lane-wrapper tc-lane">
                  <canvas id="pitchLaneCanvas"></canvas>
                  <div class="tc-lane-hud">
                    <div class="tc-lane-score" id="singScoreBox" aria-live="off">
                      <strong id="singLiveScore">—</strong>
                      <span id="singLiveScoreLabel">Activa el micrófono</span>
                    </div>
                    <div class="tc-lane-note singer-vocal-ribbon" id="singerVocalRibbon">
                      <span class="ribbon-note-big" id="singerNoteBig">—</span>
                      <span class="ribbon-freq-badge" id="singerFreqBadge">0 Hz</span>
                    </div>
                  </div>
                </div>
                <div class="karaoke-lyrics tc-lyrics" aria-label="Letra de canto">
                  <p id="karaokeCurrentLine"></p><p id="karaokeNextLine"></p>
                </div>
                <p class="tc-coach-tip" id="singCoachTip" role="status" aria-live="polite" hidden></p>
                <div class="tc-voice-row">
                  <span class="ribbon-live-dot" aria-hidden="true"></span>
                  <strong class="tc-free-note" id="singFreeNote" aria-hidden="true">—</strong>
                  <span class="ribbon-status-label" id="singerPitchNoteLabel" role="status">En pausa</span>
                  <span class="tc-cents" aria-hidden="true"><i id="singCentsNeedle"></i></span>
                  <span class="tc-mic-meter" aria-hidden="true"><span id="singMicMeterBar"></span></span>
                  <button type="button" id="btnRibbonMic" class="tc-ribbon-mic" hidden>Activar micrófono</button>
                </div>
                ${this.onlineKaraokeOpen ? '<p class="online-karaoke-note">La música y la letra las lleva el vídeo; aquí ves la nota que cantas. La puntuación nota a nota está en las canciones con melodía de referencia.</p>' : ''}
              </div>

              ${this.renderKaraokePanel()}

              <div class="mic-permission-warning-banner" id="micPermissionWarning" style="display: none;">
                <div class="mic-warning-content">
                  <div class="mic-warning-info">
                    <strong>Hace falta el micrófono</strong>
                    <span>Sin micrófono la base suena igual, pero no se puede ver ni puntuar tu voz.</span>
                  </div>
                </div>
                <button type="button" class="btn-request-mic-permission" id="btnRetryMicPermission">Permitir el micrófono</button>
              </div>
            </div>
          ` : ''}

          ${this.audioRecorder.recordedUrl && !this.audioRecorder.isRecording ? `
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

          ${this.performanceMode !== 'sing' && !this.hideChordsMode && !this.isStageMode ? ChordDiagramRenderer.renderGallery(uniqueChords, { instrument: this.currentInstrument, notation: this.notationSystem }) : ''}

        <!-- CUERPO DE LETRA (Oculto en modo cantar) -->
        <div id="lyricsBodyContent" style="display: ${this.viewMode === 'score' || this.performanceMode === 'sing' ? 'none' : 'block'};">
          ${this.isGeneratedChordGuide ? `
            <aside class="generated-guide-notice" role="note" aria-label="Guía armónica aproximada">
              <strong>Guía armónica aproximada</strong>
              <span>Los acordes se han colocado para ayudarte a practicar y pueden no coincidir con la grabación original.</span>
            </aside>
          ` : ''}
          ${parsedHtml}
          <footer class="song-foot" ${this.isStageMode ? 'hidden' : ''}>
          ${this.hideChordsMode ? '' : this.strumPractice.render(this.currentSong, uniqueChords)}
          <button type="button" id="btnToggleYouTube" class="youtube-companion-trigger">${glyph('video', 20)}<span>${this.currentSong?.youtubeVideoId ? 'Ver el vídeo original' : 'Añadir el vídeo original'}</span></button>
          <aside class="song-content-audit" aria-label="Estado de verificación">
            <strong>${escapeHTML(quality.label)}</strong>
            <span>${quality.hasTempo ? 'Tempo declarado, sin contrastar con la grabación.' : 'Tempo de la canción sin documentar.'} ${quality.hasChords ? 'Autenticidad y letra completa pendientes de revisión.' : 'No se añadirán acordes inventados.'}</span>
          </aside>
          </footer>
        </div>
      </div>
    `;

    this.updateFontSizeInDOM();
    this.bindEvents();
    this.songMenu.sync();
    this.bindChordStrip(uniqueChords);

    // Sincronizar estado visual (PitchLane) SIEMPRE después del render
    const globalBottomNav = document.getElementById('bottom-nav-container');
    const isPlayerActive = document.getElementById('score-viewport')?.classList.contains('active-view');

    if (this.performanceMode === 'sing') {
      if (globalBottomNav && isPlayerActive) globalBottomNav.style.display = 'none';

      const canvasEl = this.container.querySelector('#pitchLaneCanvas');
      if (canvasEl) {
        if (this.pitchLane) {
          this.pitchLane.stop();
        }
        {
          this.pitchLane = new PitchLaneCanvas(canvasEl, {
            clock: () => this.getKaraokeClockMs(),
            rate: () => this.backing.playbackRate,
            lyricHost: this.container.querySelector('#karaokeCurrentLine'),
            nextLyricHost: this.container.querySelector('#karaokeNextLine'),
            coachHost: this.container.querySelector('#singCoachTip'),
            onScore: summary => this.renderLiveScore(summary)
          });
          if (this.currentSong?.lyricsChords || this.currentSong?.title) {
            const songTempo = Number(this.currentSong?.tempo) || 72;
            this.pitchLane.setTargetLyrics(this.currentSong?.lyricsChords, songTempo, this.currentSong);
          }
          this.pitchLane.start();
          this.pitchLane.seek(this.getKaraokeClockMs());
          if (this.backing.playing) this.pitchLane.play();
          if (typeof window !== 'undefined') {
            window.__PITCH_LANE_INSTANCE__ = this.pitchLane;
            window.__ACTIVE_LYRICS_VIEW__ = this;
          }
          this._setSingerRibbonPausedState();
          this.autoScroller.stop();

          this._songCompletedUnsub?.();
          this._songCompletedUnsub = events.on('pitchLane:songCompleted', () => {
            if (this.performanceMode === 'sing' && !this._scorecardShown) {
              this._scorecardShown = true;
              this.showVocalScorecard({ reason: 'completed' });
            }
          });
        }
      }
    } else {
      if (globalBottomNav) globalBottomNav.style.display = '';

      if (this.pitchLane) {
        this.pitchLane.stop();
        this.pitchLane = null;
      }
    }
    this.updateKaraokeState();
    this.updatePublicReferenceOptions();
    this.syncOnlineKaraokeStage();
    const onlineFrame=this.container.querySelector('#onlineKaraokeIframe');
    if(onlineFrame) this.onlinePlayer=new OnlineKaraokePlayer(onlineFrame,this.container.querySelector('#onlineKaraokeStatus'));
  }

  bindEvents() {
    this.container.querySelectorAll('[data-practice-audio]').forEach(button => button.addEventListener('click',async () => {
      const previousSong=this.currentSong, position=this.backing.currentTimeMs; this.pauseSinging(); button.disabled=true;
      try { const song=await loadReadyKaraoke({instrumental:button.dataset.practiceAudio==='instrumental',packId:previousSong.practicePackId}); if(this.currentSong!==previousSong)return; song._practiceRecovery.karaokePositionMs=position;state.set('activeSong',song);events.emit('ui:loadLyricsSong',song); }
      catch(error){toast.show(error.message,'error',2500);}finally{if(button.isConnected)button.disabled=false;}
    }));
    this.container.querySelector('#karaokeSecondaryDrawer')?.addEventListener('toggle', event => { this._karaokeAdvancedOpen = event.target.open; });
    this.container.querySelector('#btnAssociateLegacyBacking')?.addEventListener('click', async () => {
      if (await this.backing.useLegacyRecording()) {
        this.pitchLane?.setTargetLyrics(this.currentSong.lyricsChords, this.currentSong.tempo, this.currentSong);
        this.updateKaraokeState();
        toast.show('Base asociada. Comprueba que sus tiempos correspondan a esta versión.', 'info', 3000);
      }
    });
    
    this.container.querySelector('#btnBackToExplore')?.addEventListener('click', () => {
      // Detener cualquier loop antes de cambiar de vista evita que el
      // auto-scroll siga moviendo el viewport mientras se navega atrás.
      this.autoScroller.stop();
      this.songMetronome?.stop('navigation');
      this.stopSinging();
      if (this.performanceMode === 'sing') {
        const frames = vocalCoachEngine.sessionStats.totalSingingFrames || 0;
        if (frames >= 25 && !this._scorecardShown) {
          this._scorecardShown = true;
          this.showVocalScorecard({
            onClose: () => {
              const globalBottomNav = document.getElementById('bottom-nav-container');
              if (globalBottomNav) globalBottomNav.style.display = '';
              events.emit('ui:switchTab', 'explore');
            }
          });
          return;
        }
      }
      const globalBottomNav = document.getElementById('bottom-nav-container');
      if (globalBottomNav) globalBottomNav.style.display = '';
      events.emit('ui:switchTab', 'explore');
    });

    this.container.querySelector('#btnOpenRangeFinder')?.addEventListener('click', () => {
      import('./lyrics/VocalRangeFinder.js').then(({ VocalRangeFinder }) => {
        VocalRangeFinder.open({ vocalCoachEngine });
      }).catch(() => toast.show('No se ha podido abrir la prueba de rango vocal', 'warning'));
    });

    // --- Toggle Real Deslizante Tocar / Cantar ---
    const handleToggleMode = async (targetMode) => {
      if (targetMode === this.performanceMode) return;
      await this.setPerformanceMode(targetMode);
    };

    this.container.querySelector('#btnOpenPlayAlong')?.addEventListener('click', async () => {
      const trigger = this.container.querySelector('#btnOpenPlayAlong');
      this.autoScroller.stop();
      this.songMetronome?.stop?.();
      const { openPlayAlong } = await import('./PlayAlongView.js');
      openPlayAlong(this.currentSong, {
        transpose: this.transposeSemitones,
        instrument: this.currentInstrument,
        onClose: () => trigger?.isConnected && trigger.focus(),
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


    // --- Toggle Directo Partitura / Letra (Activar / Desactivar) ---
    const handleScoreToggle = () => {
      const nextMode = this.viewMode === 'score' ? 'lyrics' : 'score';
      this.setViewMode(nextMode);
    };
    this.container.querySelector('#btnToggleScoreView')?.addEventListener('click', handleScoreToggle);

    this.container.querySelector('#btnToggleYouTube')?.addEventListener('click', () => this.openVideoSheet());

    this.container.querySelector('#btnDownloadRecording')?.addEventListener('click', () => this.audioRecorder.download(this.currentSong?.title));
    this.container.querySelector('#btnDismissRecording')?.addEventListener('click', () => {
      this.audioRecorder.dismiss();
      this.render();
    });

    this.container.querySelector('#btnOpenOnlineKaraoke')?.addEventListener('click',()=>this.setOnlineKaraoke(true));
    this.container.querySelector('#btnCloseOnlineKaraoke')?.addEventListener('click',()=>this.setOnlineKaraoke(false));
    this.container.querySelector('#btnImportKaraokeBacking')?.addEventListener('click', () => {
      this.container.querySelector('#karaokeBackingFile')?.click();
    });

    this.container.querySelector('#karaokeBackingFile')?.addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const ok = await this.backing.importFile(file);
      if(ok && this.onlineKaraokeOpen) this.setOnlineKaraoke(false);
      event.target.value = '';
      this.updateKaraokeState();
      toast.show(ok ? 'Base guardada para esta canción' : (this.backing.error || 'No se pudo importar la base'), ok ? 'success' : 'warning', 1800);
    });

    this.container.querySelectorAll('[name="karaokeSource"]').forEach((input) => {
      input.addEventListener('change', (event) => {
        this.backing.setMode(event.currentTarget.value);
        this.updateKaraokeState();
      });
    });

    this.container.querySelectorAll('[data-karaoke-track]').forEach((button) => {
      button.addEventListener('click', () => {
        const nextMode = button.dataset.karaokeTrack;
        if (!['original', 'instrumental'].includes(nextMode) || nextMode === this.karaokeTrackMode) return;
        this.karaokeTrackMode = nextMode;
        this.render();
      });
    });

    this.container.querySelector('#karaokeVolume')?.addEventListener('input', (event) => {
      this.backing.setVolume(Number(event.currentTarget.value));
    });
    this.container.querySelector('#karaokeVolume')?.addEventListener('change', () => void this.backing.saveSettings());

    this.container.querySelector('#karaokeOffset')?.addEventListener('input', (event) => {
      this.backing.setOffsetMs(Number(event.currentTarget.value) * 1000);
      if (this.pitchLane) this.pitchLane.seek(this.backing.lyricTimeMs);
      this.updateKaraokeState();
    });
    this.container.querySelector('#karaokeOffset')?.addEventListener('change', () => void this.backing.saveSettings());

    this.container.querySelector('#karaokeTempo')?.addEventListener('change', (event) => {
      if (!event.currentTarget.value || !event.currentTarget.validity.valid) {
        toast.show('Elige un tempo entre 40 y 220 BPM.', 'warning', 2000);
        event.currentTarget.value = this.backing.tempoBpm;
        return;
      }
      this.backing.setTempoBpm(Number(event.currentTarget.value));
      void this.backing.saveSettings();
    });

    this.container.querySelector('#btnImportVocalReference')?.addEventListener('click', () => this.container.querySelector('#vocalReferenceFile')?.click());
    this.container.querySelector('#vocalReferenceFile')?.addEventListener('change', async event => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
      if (file && await this.backing.importReference(file)) {
        vocalCoachEngine.resetSessionStats();
        this.pitchLane?.setTargetLyrics(this.currentSong.lyricsChords, this.currentSong.tempo, this.currentSong);
        this.pauseSinging(); this.updateKaraokeState(); this.updatePublicReferenceOptions();
        toast.show('Melodía de referencia guardada para esta versión.', 'success', 2200);
      }
    });
    this.container.querySelector('#karaokeTolerance')?.addEventListener('change', event => {
      const value = Number(event.currentTarget.value);
      if (vocalCoachEngine.setTolerance(value)) { vocalCoachEngine.resetSessionStats(); this.pitchLane?.resetScore(); }
    });
    this.container.querySelector('#karaokeMicLatency')?.addEventListener('change', event => {
      vocalCoachEngine.inputLatencyMs = Math.max(0, Math.min(500, Number(event.currentTarget.value) || 0));
      event.currentTarget.value = vocalCoachEngine.inputLatencyMs; vocalCoachEngine.resetSessionStats();
    });
    this.container.querySelector('#btnImportKaraokeLyrics')?.addEventListener('click', () => this.container.querySelector('#karaokeLyricsFile')?.click());
    this.container.querySelector('#karaokeLyricsFile')?.addEventListener('change', async event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (!file) return;
      if (await this.backing.importLyrics(file)) {
        this.pitchLane?.setTargetLyrics(this.currentSong.lyricsChords, this.currentSong.tempo, this.currentSong);
        this.pauseSinging();
        toast.show('Letra con tiempos guardada. Lista para ensayar.', 'success', 2200);
      }
    });

    this.container.querySelector('#karaokeSeek')?.addEventListener('input', (event) => {
      this.backing.seek(Number(event.currentTarget.value) * 1000);
      if (this.pitchLane) this.pitchLane.seek(this.backing.lyricTimeMs);
      this.updateKaraokeState();
    });

    this.container.querySelector('#btnRemoveKaraokeBacking')?.addEventListener('click', async () => {
      const removed = await this.backing.removeFile();
      this.updateKaraokeState();
      if (removed) toast.show('Base eliminada. Tus letras con tiempos se conservan.', 'info', 1800);
    });

    this.container.querySelector('#btnRibbonMic')?.addEventListener('click', async () => {
      if (vocalCoachEngine.isRunning) {
        this._updateFreePitch(null);
        vocalCoachEngine.stop();
        this.micStatus = 'Micrófono desactivado';
        this.updateKaraokeState();
      } else {
        await this.startSingingMicrophone();
      }
      this.syncOnlineKaraokeStage();
    });

    this.container.querySelector('#btnKaraokeMic')?.addEventListener('click', async () => {
      if (vocalCoachEngine.isRunning) {
        vocalCoachEngine.stop();
        this.micStatus = 'Micrófono desactivado';
        this.updateKaraokeState();
      } else {
        await this.startSingingMicrophone();
      }
      if (this.onlineKaraokeOpen) this.syncOnlineKaraokeStage();
    });

    this.container.querySelector('#btnToggleVocalComfort')?.addEventListener('click', () => {
      this.backing.setVocalComfortMode();
      this.updateKaraokeState();
    });

    // --- Canto: Controles Flotantes y Sincronización de Audio ---
    this.container.querySelector('#btnSingPlayPause')?.addEventListener('click', async () => {
      if (this.backing?.playing || this.pitchLane?.isPlaying) {
        this.pauseSinging();
        this.autoScroller.stop();
      } else {
        await this.playSinging();
      }
      this.updateKaraokeState();
    });

    this.container.querySelector('#btnSingRestart')?.addEventListener('click', () => {
      this.pauseSinging();
      this.backing?.seek(0);
      this.pitchLane?.seek(0);
      this._scorecardShown = false;
      try { vocalCoachEngine.resetSessionStats(); } catch (_) {}
      this.autoScroller.stop();
      this._setSingerRibbonPausedState();
      this.updateKaraokeState();
    });

    this.container.querySelector('#btnToggleSmartPause')?.addEventListener('click', (e) => {
      this.smartPauseEnabled = !this.smartPauseEnabled;
      const btn = e.currentTarget;
      btn.setAttribute('aria-pressed', String(this.smartPauseEnabled));
    });

    this.container.querySelector('#btnFinishVocalSession')?.addEventListener('click', () => {
      this.pauseSinging();
      this.showVocalScorecard({ reason: 'user_finish' });
    });

    this.strumPractice.mount(this.container);

    this.container.querySelector('#btnStageFontDecr')?.addEventListener('click', () => this.setFontSizeScale(-10));
    this.container.querySelector('#btnStageFontIncr')?.addEventListener('click', () => this.setFontSizeScale(10));

    this.container.querySelector('#btnMoreOptions')?.addEventListener('click', () => this.songMenu.open());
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
    if (event.target.closest('button, a, input, label, summary, audio, video, .sing-stage-workspace') || String(getSelection() || '')) return;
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
    const keys = [['← →', 'Pasar página'], ['Re Pág / Av Pág', 'Pasar página'], ['Espacio', 'Scroll en marcha o en pausa'], ['↑ ↓', 'Scroll más deprisa o más despacio; parado, pasar página'], ['Inicio', 'Volver al principio'], ['M', 'Metrónomo'], ['G', 'Modo atril'], ['A', 'Afinador'], ['Esc', 'Cerrar lo que esté abierto']];
    this.shortcutsSheet = new Sheet({
      id: 'shortcutsGuideOverlay', closeId: 'btnCloseShortcutsGuide', closeLabel: 'Cerrar atajos', title: 'Pedales y atajos',
      subtitle: 'Un pedal Bluetooth que mande teclas funciona igual.', returnFocus: () => this.container?.querySelector('#btnMoreOptions'),
      onClose: () => { this.shortcutsSheet = null; },
    });
    this.shortcutsSheet.body.innerHTML = `<dl class="song-shortcuts">${keys.map(([key, what]) => `<div><dt><kbd>${key}</kbd></dt><dd>${what}</dd></div>`).join('')}</dl>`;
  }

  getSingModeVideoId() {
    if (!this.currentSong) return null;
    if (this.karaokeTrackMode === 'instrumental') {
      return this.currentSong.karaokeVideoId || this.currentSong.backingTrackVideoId || null;
    }
    return this.currentSong.youtubeVideoId || null;
  }

  showVocalScorecard(options = {}) {
    import('./lyrics/VocalScorecardModal.js').then(({ VocalScorecardModal }) => {
      import('../audio/VocalCoachEngine.js').then(({ vocalCoachEngine }) => {
        VocalScorecardModal.show({
          songTitle: this.currentSong?.title || 'Canción Actual',
          artist: this.currentSong?.artist || '',
          sessionStats: vocalCoachEngine.sessionStats,
          hasMelodyReference: !this.onlineKaraokeOpen && Boolean(this.pitchLane?.targetBlocks.some(block => !block.isInterlude)),
          centsTolerance: vocalCoachEngine.centsTolerance,
          noteSummary: this.pitchLane?.getScoreSummary?.() || null,
          feedback: this.pitchLane?.getFeedbackSummary?.() || null,
          onClose: () => {
            this._scorecardShown = true;
            if (options.onClose) options.onClose();
          },
          onRetry: () => {
            try { vocalCoachEngine.resetSessionStats(); } catch (_) {}
            this._scorecardShown = false;
            this.pauseSinging();
            this.backing.seek(0);
            this.pitchLane?.seek(0);
            this.pitchLane?.resetScore();
            void this.playSinging();
            if (options.onRetry) options.onRetry();
          }
        });
      });
    });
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
    this.stopSinging();
    this.autoScroller.stop();
    this.pinchZoom?.destroy();
    this.songMetronome?.destroy();
    this.backing?.destroy();
    super.destroy();
  }
}

export default LyricsChordsView;
