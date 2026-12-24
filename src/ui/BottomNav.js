/**
 * @file BottomNav.js
 * @description La barra de abajo: las cuatro pestañas de la app o, dentro de una canción, sus controles.
 */

import { Component } from './Component.js';
import { events } from '../core/EventBus.js';
import { audioFeedback } from '../audio/AudioFeedback.js';
import { glyph } from './Glyphs.js';
import { Sheet } from './Sheet.js';
import { formatRate } from './lyrics/SongAutoScroller.js';
import { gigRecorder } from '../audio/GigRecorder.js';

const TABS = [['explore', 'search', 'Canciones'], ['library', 'list', 'Listas'], ['tools', 'tools', 'Herramientas'], ['settings', 'settings', 'Ajustes']];
const VIEWS = { explore: 'explore-view-container', library: 'library-container', tools: 'tools-view-container', settings: 'settings-view-container', player: 'score-viewport' };

export class BottomNav extends Component {
  constructor(container) {
    super(container);
    this.activeTab = 'explore'; // 'explore' | 'library' | 'tools' | 'settings' | 'player'
    this.currentTranspose = 0;
    this.isAutoScrolling = false;
    this.scrollRate = 1;
    this.isStageMode = false;
    this.isRecording = false;
    this.isRecordingPending = false;
    this.isMetronomeRunning = false;
    this.metronomeBpm = 120;
    this.recordingSheet = null;
    this.recordingSurface = null;
    this.recordingTime = '00:00';

    this.ensureRecordingStyles();
    this.initEvents();
    this.render();
  }

  ensureRecordingStyles() {
    if (document.querySelector('link[data-recording-preview-styles]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('../../assets/css/components/recording-preview.css', import.meta.url).href;
    link.dataset.recordingPreviewStyles = 'true';
    document.head.appendChild(link);
  }

  initEvents() {
    this.registerUnsub(
      events.on('ui:switchTab', (tabName) => {
        this.setActiveTab(tabName);
      })
    );

    this.registerUnsub(
      events.on('song:stateChanged', ({ transpose, isAutoScrolling, scrollRate, isRecording, metronome, isStageMode }) => {
        if (transpose !== undefined) this.currentTranspose = transpose;
        if (isAutoScrolling !== undefined) this.isAutoScrolling = isAutoScrolling;
        if (scrollRate !== undefined) this.scrollRate = scrollRate;
        if (isStageMode !== undefined) this.isStageMode = isStageMode;
        if (isRecording !== undefined) this.isRecording = isRecording;
        if (metronome !== undefined) {
          this.isMetronomeRunning = Boolean(metronome.isRunning);
          this.metronomeBpm = Number(metronome.bpm) || 120;
        }
        if (this.activeTab === 'player') this.render();
      })
    );

    this.registerUnsub(
      events.on('song:metronomeBeat', ({ beat, isAccent }) => {
        this.flashMetronomeBeat(beat, isAccent);
      })
    );

    this.registerUnsub(
      events.on('recorder:requesting', ({ isVideo } = {}) => {
        this.isRecordingPending = true;
        this.showRecordingSurface({
          phase: 'requesting',
          isVideo: Boolean(isVideo),
          status: isVideo ? 'Solicitando cámara y micrófono' : 'Solicitando micrófono'
        });
      })
    );

    this.registerUnsub(
      events.on('recorder:streamReady', ({ stream, isVideo } = {}) => {
        this.showRecordingSurface({
          phase: 'preparing',
          isVideo: Boolean(isVideo),
          stream,
          status: 'Preparando grabación'
        });
      })
    );

    this.registerUnsub(
      events.on('recorder:started', ({ stream, isVideo } = {}) => {
        this.isRecordingPending = false;
        this.isRecording = true;
        this.recordingTime = '00:00';
        this.syncRecordingButton();
        // Con solo audio basta el botón de la barra, que cuenta el tiempo: una caja flotante taparía la letra.
        const inDock = !isVideo && this.container?.querySelector('#btnBottomToggleRecord')?.offsetParent;
        if (inDock) this.removeRecordingSurface();
        else this.showRecordingSurface({ phase: 'recording', isVideo: Boolean(isVideo), stream, status: isVideo ? 'Grabando vídeo' : 'Grabando audio' });
      })
    );

    this.registerUnsub(
      events.on('recorder:finished', () => {
        this.isRecordingPending = false;
        this.isRecording = false;
        this.removeRecordingSurface({ restoreFocus: true });
        this.syncRecordingButton();
      })
    );

    this.registerUnsub(
      events.on('recorder:tick', ({ formatted } = {}) => {
        const time = formatted || '00:00';
        const timer = this.recordingSurface?.querySelector('[data-recording-timer]');
        if (timer) timer.textContent = time;
        this.recordingTime = time;
        const label = this.container?.querySelector('.recording-active [data-recording-button-label]');
        if (label) label.textContent = time;
      })
    );

    this.registerUnsub(
      events.on('recorder:stopping', () => {
        this.updateRecordingStatus('Finalizando grabación');
        const stopButton = this.recordingSurface?.querySelector('[data-recording-stop]');
        if (stopButton) stopButton.disabled = true;
      })
    );

    const clearRecordingUi = () => {
      this.isRecordingPending = false;
      this.isRecording = false;
      this.removeRecordingSurface({ restoreFocus: true });
      this.syncRecordingButton();
    };

    this.registerUnsub(events.on('recorder:cancelled', clearRecordingUi));
    this.registerUnsub(events.on('recorder:error', clearRecordingUi));
  }

  openRecordingDialog() {
    if (this.recordingSheet || this.isRecordingPending || this.isRecording) return;
    const option = (kind, icon, title, detail) => `<button type="button" class="song-action-row" data-recording-choice="${kind}">${glyph(icon, 24)}<span><strong>${title}</strong><small>${detail}</small></span></button>`;
    const sheet = this.recordingSheet = new Sheet({
      id: 'recordingChoice', className: 'recording-choice', title: 'Grabar una toma', subtitle: 'Se queda en este dispositivo hasta que la guardes', closeLabel: 'Cancelar la grabación',
      returnFocus: () => document.getElementById('btnBottomToggleRecord'),
      onClose: () => { this.recordingSheet = null; },
    });
    sheet.body.innerHTML = option('audio', 'voice', 'Solo audio', 'Con el micrófono') + option('video', 'video', 'Vídeo y audio', 'Con la cámara delantera');
    sheet.body.addEventListener('click', event => {
      const choice = event.target.closest('[data-recording-choice]')?.dataset.recordingChoice;
      if (!choice) return;
      sheet.close({ restoreFocus: false });
      this.beginRecordingRequest(choice === 'video');
    });
  }

  beginRecordingRequest(withVideo) {
    this.isRecordingPending = true;
    this.showRecordingSurface({
      phase: 'requesting',
      isVideo: withVideo,
      status: withVideo ? 'Solicitando cámara y micrófono' : 'Solicitando micrófono'
    });
    events.emit('song:toggleRecording', { video: withVideo });
  }

  showRecordingSurface({ phase, isVideo, stream = null, status }) {
    if (!this.recordingSurface) {
      const surface = document.createElement('section');
      surface.className = 'recording-preview';
      surface.setAttribute('aria-label', 'Estado de grabación');
      surface.innerHTML = '<div class="recording-preview__media" data-recording-media hidden></div>' +
        '<div class="recording-preview__status-row">' +
          '<span class="recording-preview__dot" aria-hidden="true"></span>' +
          '<span class="recording-preview__status" role="status" aria-live="polite"></span>' +
          '<output class="recording-preview__timer" data-recording-timer aria-label="Duración">00:00</output>' +
        '</div>' +
        '<button type="button" class="recording-preview__stop" data-recording-stop></button>';
      document.body.appendChild(surface);
      this.recordingSurface = surface;
      surface.querySelector('[data-recording-stop]')?.addEventListener('click', () => {
        if (this.isRecordingPending && !this.isRecording) {
          gigRecorder.cancelPendingRecording();
          return;
        }
        events.emit('song:toggleRecording', { video: false });
      });
    }

    const surface = this.recordingSurface;
    surface.dataset.phase = phase;
    surface.setAttribute('aria-busy', String(phase !== 'recording'));
    surface.classList.toggle('recording-preview--video', Boolean(isVideo));
    surface.classList.toggle('recording-preview--audio', !isVideo);

    const media = surface.querySelector('[data-recording-media]');
    const currentVideo = media?.querySelector('video');
    if (isVideo && stream) {
      const video = currentVideo || document.createElement('video');
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.setAttribute('aria-label', 'Vista previa de tu cámara');
      if (!currentVideo) media.appendChild(video);
      if (video.srcObject !== stream) video.srcObject = stream;
      media.hidden = false;
      video.play().catch(() => {});
    } else if (media) {
      if (currentVideo) {
        currentVideo.pause();
        currentVideo.srcObject = null;
        currentVideo.remove();
      }
      media.hidden = true;
    }

    this.updateRecordingStatus(status);
    const timer = surface.querySelector('[data-recording-timer]');
    if (timer) timer.hidden = phase !== 'recording';
    const stopButton = surface.querySelector('[data-recording-stop]');
    if (stopButton) {
      stopButton.disabled = false;
      stopButton.textContent = phase === 'recording' ? 'Detener' : 'Cancelar';
      stopButton.setAttribute(
        'aria-label',
        phase === 'recording' ? 'Detener y guardar grabación' : 'Cancelar solicitud de grabación'
      );
    }
  }

  updateRecordingStatus(message) {
    const status = this.recordingSurface?.querySelector('.recording-preview__status');
    if (status) status.textContent = message || '';
  }

  removeRecordingSurface({ restoreFocus = false } = {}) {
    const video = this.recordingSurface?.querySelector('video');
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    this.recordingSurface?.remove();
    this.recordingSurface = null;
    if (restoreFocus) queueMicrotask(() => this.restoreRecordingFocus());
  }

  restoreRecordingFocus() {
    document.getElementById('btnBottomToggleRecord')?.focus({ preventScroll: true });
  }

  syncRecordingButton() {
    if (this.activeTab !== 'player') return;
    const button = this.container?.querySelector('#btnBottomToggleRecord');
    if (!button) return;
    button.classList.toggle('recording-active', this.isRecording);
    button.setAttribute('aria-pressed', String(this.isRecording));
    button.setAttribute(
      'aria-label',
      this.isRecording ? 'Detener y guardar grabación' : 'Grabar toma de ensayo'
    );
    const icon = button.querySelector('.dock-record-icon');
    if (icon) icon.innerHTML = glyph(this.isRecording ? 'stop' : 'record', 24);
    const label = button.querySelector('[data-recording-button-label]');
    if (label) label.textContent = this.isRecording ? this.recordingTime || '00:00' : 'Grabar';
  }

  flashMetronomeBeat(beat, isAccent) {
    if (this.activeTab !== 'player') return;
    const dot = this.container?.querySelector('#bottomMetronomeBeatDot');
    if (dot) {
      dot.classList.remove('beat-pulse', 'beat-accent');
      void dot.offsetWidth;
      dot.classList.add(isAccent ? 'beat-accent' : 'beat-pulse');
    }
  }

  syncMetronomeButton() {
    if (this.activeTab !== 'player') return;
    const button = this.container?.querySelector('#btnBottomMetronomePlay');
    if (button) {
      button.classList.toggle('active', this.isMetronomeRunning);
      button.setAttribute('aria-pressed', String(this.isMetronomeRunning));
      button.setAttribute(
        'aria-label',
        this.isMetronomeRunning ? 'Pausar metrónomo' : 'Iniciar metrónomo'
      );
      const icon = button.querySelector('.dock-metro-icon');
      if (icon) icon.innerHTML = glyph(this.isMetronomeRunning ? 'pause' : 'metronome', 24);
      const label = button.querySelector('.dock-bpm b');
      if (label) label.textContent = `${this.metronomeBpm} BPM`;
    }
    const bpmLabel = this.container?.querySelector('#lblBottomMetronomeBpm');
    if (bpmLabel) bpmLabel.textContent = String(this.metronomeBpm);
    const openBtn = this.container?.querySelector('#btnBottomMetronomeOpen');
    if (openBtn) openBtn.setAttribute('aria-label', `Ajustes del metrónomo (${this.metronomeBpm} BPM)`);
    const dot = this.container?.querySelector('#bottomMetronomeBeatDot');
    if (dot) dot.classList.toggle('active', this.isMetronomeRunning);
  }

  destroy() {
    this.recordingSheet?.close({ restoreFocus: false });
    this.removeRecordingSurface();
    super.destroy();
  }

  setActiveTab(tabName) {
    this.activeTab = tabName;
    // Cantando se esconde la barra: al salir de la canción tiene que volver.
    if (this.container) this.container.style.display = '';
    for (const [tab, id] of Object.entries(VIEWS)) document.getElementById(id)?.classList.toggle('active-view', tab === tabName);
    document.getElementById(VIEWS.player)?.classList.toggle('active-player-view', tabName === 'player');
    this.render();
  }

  render() {
    if (!this.container) return;
    const focusedControl = this.container.contains(document.activeElement) ? document.activeElement : null;
    const focusedId = focusedControl?.id;
    const focusedTab = focusedControl?.dataset.tab;

    if (this.activeTab === 'player') {
      this.container.innerHTML = `
        <nav class="bottom-nav-bar song-dock ${this.isAutoScrolling ? 'is-scrolling' : ''} ${this.isStageMode ? 'is-stage-dock' : ''}" role="toolbar" aria-label="${this.isStageMode ? 'Controles del atril' : 'Controles de la canción'}">
          ${this.isStageMode ? '' : `
          <div class="dock-tone" role="group" aria-label="Tono">
            <button type="button" class="dock-step" id="btnBottomTransposeDown" aria-label="Bajar un semitono">${glyph('minus', 22)}</button>
            <span class="dock-value"><b id="lblBottomTranspose">${this.currentTranspose > 0 ? '+' : ''}${this.currentTranspose}</b><small>Tono</small></span>
            <button type="button" class="dock-step" id="btnBottomTransposeUp" aria-label="Subir un semitono">${glyph('plus', 22)}</button>
          </div>`}

          <div class="dock-scroll" role="group" aria-label="Scroll automático">
            <button type="button" class="dock-btn ${this.isAutoScrolling ? 'active' : ''}" id="btnBottomToggleAutoScroll" aria-label="${this.isAutoScrolling ? 'Parar el scroll' : 'Empezar el scroll'}" aria-pressed="${this.isAutoScrolling}">
              ${glyph(this.isAutoScrolling ? 'pause' : 'scroll', 24)}<span>${this.isAutoScrolling ? 'Parar' : 'Scroll'}</span>
            </button>
            <div class="dock-more" role="group" aria-label="Velocidad del scroll">
              <button type="button" class="dock-step" id="btnBottomScrollSpeedDecr" aria-label="Más despacio">${glyph('minus', 22)}</button>
              <span class="dock-value"><b id="lblBottomScrollSpeed">${formatRate(this.scrollRate)}</b><small>Velocidad</small></span>
              <button type="button" class="dock-step" id="btnBottomScrollSpeedIncr" aria-label="Más deprisa">${glyph('plus', 22)}</button>
            </div>
          </div>

          <div class="dock-metro" role="group" aria-label="Metrónomo">
            <button type="button" class="dock-btn ${this.isMetronomeRunning ? 'active' : ''}" id="btnBottomMetronomePlay" aria-label="${this.isMetronomeRunning ? 'Pausar metrónomo' : 'Iniciar metrónomo'}" aria-pressed="${this.isMetronomeRunning}">
              <span class="dock-metro-icon">${glyph(this.isMetronomeRunning ? 'pause' : 'metronome', 24)}</span>
              <span class="dock-bpm"><b>${this.metronomeBpm} BPM</b><small>Metrónomo</small></span>
              <i class="dock-beat ${this.isMetronomeRunning ? 'active' : ''}" id="bottomMetronomeBeatDot" aria-hidden="true"></i>
            </button>
            <div class="dock-more" role="group" aria-label="Tempo del metrónomo">
              <button type="button" class="dock-step" id="btnBottomMetronomeMinus" aria-label="Reducir 1 BPM">${glyph('minus', 22)}</button>
              <button type="button" class="dock-value" id="btnBottomMetronomeOpen" aria-label="Ajustes del metrónomo (${this.metronomeBpm} BPM)"><b id="lblBottomMetronomeBpm">${this.metronomeBpm}</b><small>Ajustes</small></button>
              <button type="button" class="dock-step" id="btnBottomMetronomePlus" aria-label="Aumentar 1 BPM">${glyph('plus', 22)}</button>
              <button type="button" class="dock-step dock-tap" id="btnBottomMetronomeTap" aria-label="Marcar el tempo a golpes">Tap</button>
            </div>
          </div>

          <button type="button" class="dock-btn dock-record ${this.isRecording ? 'recording-active' : ''}" id="btnBottomToggleRecord" aria-label="${this.isRecording ? 'Detener y guardar grabación' : 'Grabar toma de ensayo'}" aria-pressed="${this.isRecording}">
            <span class="dock-record-icon">${glyph(this.isRecording ? 'stop' : 'record', 24)}</span><span data-recording-button-label>${this.isRecording ? this.recordingTime || '00:00' : 'Grabar'}</span>
          </button>

          ${this.isStageMode
            ? `<button type="button" class="dock-btn" id="btnExitStageMode" aria-label="Salir del modo atril">${glyph('close', 24)}<span>Salir</span></button>`
            : `<button type="button" class="dock-btn" id="btnBottomEnterStage" aria-label="Modo atril a pantalla completa">${glyph('stand', 24)}<span>Atril</span></button>`}
        </nav>
      `;
    } else {
      this.container.innerHTML = `
        <nav class="bottom-nav-bar" aria-label="Secciones">
          ${TABS.map(([tab, icon, name]) => `<button type="button" class="nav-tab-btn ${this.activeTab === tab ? 'active' : ''}" data-tab="${tab}" ${this.activeTab === tab ? 'aria-current="page"' : ''}>${glyph(icon, 24)}<span>${name}</span></button>`).join('')}
        </nav>`;
    }

    this.bindEvents();
    if (focusedControl) {
      const replacement = focusedId ? document.getElementById(focusedId) : this.container.querySelector(`[data-tab="${focusedTab}"]`);
      (replacement || this.container.querySelector('[aria-current="page"]'))?.focus({ preventScroll: true });
    }
  }

  bindEvents() {
    if (this.activeTab === 'player') {
      this.container.querySelector('#btnBottomTransposeDown')?.addEventListener('click', () => {
        events.emit('song:transpose', -1);
      });

      this.container.querySelector('#btnBottomTransposeUp')?.addEventListener('click', () => {
        events.emit('song:transpose', 1);
      });

      this.container.querySelector('#btnBottomToggleAutoScroll')?.addEventListener('click', () => {
        events.emit('song:toggleAutoScroll');
      });

      this.container.querySelector('#btnBottomScrollSpeedDecr')?.addEventListener('click', () => {
        events.emit('song:stepScrollRate', -1);
      });

      this.container.querySelector('#btnBottomScrollSpeedIncr')?.addEventListener('click', () => {
        events.emit('song:stepScrollRate', 1);
      });

      this.container.querySelector('#btnBottomMetronomePlay')?.addEventListener('click', () => {
        events.emit('song:toggleMetronome');
      });

      this.container.querySelector('#btnBottomMetronomeMinus')?.addEventListener('click', () => {
        events.emit('song:stepMetronomeBpm', -1);
      });

      this.container.querySelector('#btnBottomMetronomePlus')?.addEventListener('click', () => {
        events.emit('song:stepMetronomeBpm', 1);
      });

      this.container.querySelector('#btnBottomMetronomeTap')?.addEventListener('click', () => {
        events.emit('song:tapMetronome');
      });

      this.container.querySelector('#btnBottomMetronomeOpen')?.addEventListener('click', () => {
        events.emit('song:openMetronomePanel');
      });

      this.container.querySelector('#btnBottomToggleRecord')?.addEventListener('click', () => {
        if (this.isRecording) events.emit('song:toggleRecording', { video: false });
        else this.openRecordingDialog();
      });

      this.container.querySelector('#btnBottomEnterStage')?.addEventListener('click', () => {
        events.emit('song:enterStageMode');
      });
      this.container.querySelector('#btnExitStageMode')?.addEventListener('click', () => events.emit('song:exitStageMode'));
    } else {
      this.container.querySelectorAll('.nav-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          audioFeedback.playTabSwitch();
          events.emit('ui:switchTab', btn.dataset.tab);
        });
      });
    }
  }
}

export default BottomNav;
