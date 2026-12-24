/**
 * @file ToolsView.js
 * @description Herramientas: la portada con todas y, encima, la que se abre en su propia pantalla. Al salir de
 * ella (con «atrás», cambiando de pestaña o abriendo una canción) se para el micrófono y lo que esté sonando.
 */
import { events } from '../core/EventBus.js';
import { appHistory } from './AppHistory.js';
import { PlacedView } from './PlacedView.js';
import { glyph } from './Glyphs.js';
import { chordEngine } from '../tools/ChordEngine.js';
import { Sheet } from './Sheet.js';
import { foldControls } from './ProgressiveDisclosure.js';
import { MetronomeTool } from './tools/MetronomeTool.js';
import { TunerTool } from './tools/TunerTool.js';
import { ChordDictionaryTool } from './tools/ChordDictionaryTool.js';
import { EarTrainerTool } from './tools/EarTrainerTool.js';
import { CapoCalculatorTool } from './tools/CapoCalculatorTool.js';
import { CircleOfFifthsTool } from './tools/CircleOfFifthsTool.js';
import { VocalCoachTool } from './tools/VocalCoachTool.js';
import { AudioTranscriberTool } from './tools/AudioTranscriberTool.js';
import { PracticeAnalyticsTool } from './tools/PracticeAnalyticsTool.js';
import { stemSeparatorTool } from './tools/StemSeparatorTool.js';
import { pedalboardTool } from './tools/PedalboardTool.js';
import { smartLooperTool } from './tools/SmartLooperTool.js';
import { smartBandTool } from './tools/SmartBandTool.js';
import { stageAutomationTool } from './tools/StageAutomationTool.js';

/** Las cuatro de diario, con un dibujo de lo que hacen. */
const MAIN = [
  ['metronome', 'Metrónomo', '<svg viewBox="0 0 48 48" class="tc-tool-art tc-art-metronome"><path d="M17 42 22 7h4l5 35z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M14 42h20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><g class="tc-pendulum"><path d="M24 34 24 12" stroke="var(--tc-pencil)" stroke-width="2" stroke-linecap="round"/><rect x="21" y="18" width="6" height="4" rx="1" fill="var(--tc-pencil)"/></g></svg>'],
  ['tuner', 'Afinador', '<svg viewBox="0 0 48 48" class="tc-tool-art"><path d="M7 32a17 17 0 0 1 34 0" fill="none" stroke="currentColor" stroke-width="2"/><g stroke="currentColor" stroke-width="1.5"><path d="M24 15v4M12 20l2.5 2.6M36 20l-2.5 2.6M9 28h3.5M39 28h-3.5"/></g><path class="tc-needle" d="M24 32 28 17" stroke="var(--tc-pencil)" stroke-width="2.2" stroke-linecap="round"/><circle cx="24" cy="32" r="2.4" fill="currentColor"/></svg>'],
  ['dictionary', 'Acordes', '<svg viewBox="0 0 48 48" class="tc-tool-art"><path d="M12 9h24" stroke="currentColor" stroke-width="3"/><g stroke="currentColor" stroke-width="1.2"><path d="M12 9v32M16.800 9v32M21.600 9v32M26.400 9v32M31.200 9v32M36 9v32"/><path d="M12 17h24M12 25h24M12 33h24M12 41h24"/></g><circle cx="16.800" cy="21" r="3" fill="var(--tc-pencil)"/><circle cx="21.600" cy="21" r="3" fill="var(--tc-pencil)"/><circle cx="26.400" cy="13" r="3" fill="var(--tc-pencil)"/></svg>'],
  ['vocal', 'Voz', '<svg viewBox="0 0 48 48" class="tc-tool-art"><g fill="currentColor" opacity=".25"><rect x="5" y="28" width="11" height="4" rx="2"/><rect x="18" y="20" width="9" height="4" rx="2"/><rect x="30" y="14" width="13" height="4" rx="2"/></g><path d="M5 31c3-1 6 2 10-1s3-8 7-9 4 2 6-1 3-6 7-5 4 0 8-1" fill="none" stroke="var(--tc-pencil)" stroke-width="2" stroke-linecap="round"/></svg>'],
];

const GROUPS = [
  ['Practicar', [
    ['smart_band', 'band', 'Banda para ensayar', 'Bajo, batería y acordes al estilo que elijas'],
    ['ear', 'ear', 'Entrenar el oído', 'Reconocer acordes e intervalos'],
    ['looper', 'loop', 'Repetir un trozo', 'Con una partitura abierta, cada vez un poco más deprisa'],
    ['analytics', 'chart', 'Mi progreso', 'Cuánto has tocado y qué'],
  ]],
  ['Entender', [
    ['capo', 'capo', 'Cejilla y tono', 'Qué acordes salen en cada traste'],
    ['circle', 'circle', 'Círculo de quintas', 'Qué acordes van bien juntos'],
  ]],
  ['Con un audio', [
    ['transcriber', 'wave', 'Sacar los acordes de un audio', 'Una estimación, para tener por dónde empezar'],
    ['stems', 'sliders', 'Bajar o subir graves, medios y agudos', 'Para oír mejor un instrumento; no los separa'],
    ['pedalboard', 'pedal', 'Pedalera', 'Efectos para el micrófono'],
  ]],
  ['En directo', [
    ['stage', 'midi', 'Control MIDI', 'Cambiar presets de un aparato conectado'],
  ]],
];

const TITLES = new Map([...MAIN.map(([id, name]) => [id, id === 'dictionary' ? 'Diccionario de acordes' : id === 'vocal' ? 'Entrenar la voz' : name]), ...GROUPS.flatMap(([, tools]) => tools.map(([id, , name]) => [id, name]))]);

export class ToolsView extends PlacedView {
  constructor(container) {
    super(container, 'tools');
    this.audioCtx = null;
    this.activeToolModal = null;

    const getAudioCtx = () => this.getAudioContext();

    Object.assign(this, { stageAutomationTool, smartBandTool, stemSeparatorTool, pedalboardTool, smartLooperTool });
    this.transcriberTool = new AudioTranscriberTool(getAudioCtx);
    this.analyticsTool = new PracticeAnalyticsTool();
    this.vocalCoachTool = new VocalCoachTool(getAudioCtx);
    this.metronomeTool = new MetronomeTool(getAudioCtx);
    this.tunerTool = new TunerTool(getAudioCtx);
    this.chordDictTool = new ChordDictionaryTool();
    this.earTrainerTool = new EarTrainerTool();
    this.capoCalcTool = new CapoCalculatorTool();
    this.circleTool = new CircleOfFifthsTool();

    this.render();
    this.registerUnsub(events.on('ui:openTool', tool => this.open(tool)));
    this._escapeHandler = event => {
      if (event.key === 'Escape' && this.activeToolModal && !this.sheet && !event.defaultPrevented) { event.preventDefault(); this.exit(); }
    };
    document.addEventListener('keydown', this._escapeHandler);
    this.registerUnsub(() => document.removeEventListener('keydown', this._escapeHandler));
  }

  destroy() {
    this.closeModal();
    this.audioCtx?.close().catch(() => {});
    super.destroy();
  }

  getAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  /**
   * En la pestaña de herramientas, cada una es una pantalla; desde una canción se abre encima, sin salir de ella.
   * @param {string} tool
   */
  open(tool) {
    if (tool === 'analytics') this.analyticsTool.open();
    else if (appHistory.here.tab === this.tab) this.go({ tool });
    else {
      this.closeModal();
      const sheet = new Sheet({ id: 'toolSheet', className: 'tool-sheet', title: TITLES.get(tool), onClose: () => { if (this.sheet === sheet) { this.sheet = null; this.closeModal(); } } });
      this.sheet = sheet; sheet.body.innerHTML = '<div id="toolModalHost"></div>'; this.root = sheet.body;
      this.openToolModal(tool);
    }
  }

  /** El botón de cerrar de la propia herramienta. */
  exit() { if (this.sheet) this.sheet.close(); else appHistory.back(); }

  openPage({ tool }) {
    this.closeModal();
    this.page.innerHTML = `${this.head(TITLES.get(tool) || 'Herramienta')}<div id="toolModalHost"></div>`;
    this.root = this.page;
    this.openToolModal(tool);
  }

  closePage() { this.closeModal(); super.closePage(); }

  /** Con otra pestaña delante no se queda nada sonando ni escuchando; al volver se abre otra vez. */
  leave() { if (this.activeToolModal && !this.sheet) { this.closePage(); this.key = 'cerrada'; } }

  /** Pinta la herramienta en `#toolModalHost`; también cuando una de ellas cambia de opciones y se vuelve a pintar. */
  openToolModal(toolName) {
    const modalHost = this.root.querySelector('#toolModalHost');
    this._inlineObserver?.disconnect();
    this._inlineObserver = null;
    if (this._toolCloseHandler) modalHost.removeEventListener('click', this._toolCloseHandler);
    const previousFocusId = modalHost.contains(document.activeElement) ? document.activeElement.id : null;
    this.activeToolModal = toolName;
    modalHost.classList.add('inline-tool-host');

    switch (toolName) {
      case 'stage':
        this.stageAutomationTool.open('#toolModalHost');
        break;
      case 'smart_band':
        this.smartBandTool.open('#toolModalHost');
        break;
      case 'stems':
        this.stemSeparatorTool.open('#toolModalHost');
        break;
      case 'pedalboard':
        this.pedalboardTool.open('#toolModalHost');
        break;
      case 'looper':
        this.smartLooperTool.open(modalHost, { onDone: () => this.exit() });
        break;
      case 'transcriber':
        this.transcriberTool.open('#toolModalHost');
        break;
      case 'vocal':
        modalHost.innerHTML = this.vocalCoachTool.renderModal();
        this.vocalCoachTool.attachListeners(this.root);
        break;
      case 'metronome':
        modalHost.innerHTML = this.metronomeTool.renderModal();
        this.bindMetronomeEvents();
        break;
      case 'tuner':
        modalHost.innerHTML = this.tunerTool.renderModal();
        this.bindTunerEvents();
        break;
      case 'dictionary':
        modalHost.innerHTML = this.chordDictTool.renderModal();
        this.bindDictEvents();
        break;
      case 'ear':
        modalHost.innerHTML = this.earTrainerTool.renderModal();
        this.bindEarEvents();
        this.earTrainerTool.startTest(this.root);
        break;
      case 'capo':
        modalHost.innerHTML = this.capoCalcTool.renderModal();
        this.bindCapoEvents();
        break;
      case 'circle':
        modalHost.innerHTML = this.circleTool.renderModal();
        this.bindCircleEvents();
        break;
      default:
        modalHost.innerHTML = '';
        this.activeToolModal = null;
    }

    this._toolCloseHandler = event => {
      if (event.target.closest('#btnCloseToolModal, .btn-close-modal, [id^="btnClose"]')) this.exit();
    };
    modalHost.addEventListener('click', this._toolCloseHandler);
    if (!modalHost.firstElementChild) return;
    this._prepareInlineTool(modalHost, toolName);
    this._inlineObserver = new MutationObserver(() => this._prepareInlineTool(modalHost, toolName));
    this._inlineObserver.observe(modalHost, { childList: true, subtree: true });
    if (previousFocusId) modalHost.querySelector('#' + CSS.escape(previousFocusId))?.focus({ preventScroll: true });
  }

  _prepareInlineTool(host, name) {
    host.querySelectorAll('[aria-modal], [role="dialog"]').forEach(node => {
      node.removeAttribute('aria-modal');
      if (node.getAttribute('role') === 'dialog') node.setAttribute('role', 'region');
    });
    const panel = host.firstElementChild;
    if (!panel) return;
    panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', TITLES.get(name));
    if (host.querySelector('#toolAdvanced')) return;
    if (name === 'smart_band') {
      const grid = host.querySelector('.styles-grid');
      if (grid && !host.querySelector('#essentialBandStyle')) {
        const label = document.createElement('label'); label.className='dict-essential-selects'; label.textContent='Estilo';
        const select=document.createElement('select'); select.id='essentialBandStyle'; select.setAttribute('aria-label','Estilo de acompañamiento');
        grid.querySelectorAll('[data-style]').forEach(button=>{
          const option=document.createElement('option'); option.value=button.dataset.style; option.textContent=button.querySelector('strong')?.textContent || button.textContent.trim(); option.selected=button.classList.contains('active'); select.append(option);
        });
        select.addEventListener('change',()=> { host.querySelector('[data-style="'+CSS.escape(select.value)+'"]')?.click(); queueMicrotask(()=>host.querySelector('#essentialBandStyle')?.focus()); });
        label.append(select); grid.before(label);
      }
    }
    const options = {
      metronome:['.tool-panoramic-side','.tool-panoramic-layout','Compás, subdivisión y sonido',this.metronomeTool],
      tuner:['.tool-panoramic-side','.tool-panoramic-layout','Guía y ajustes',this.tunerTool],
      dictionary:['.dict-group','.tool-panoramic-layout','Botones de notas y tipos',this.chordDictTool],
      vocal:['.metrics-card, .vocal-coach-advice-box, .vocal-target-selector-bar, .vocal-mode-pills','.vocal-coach-container-card','Ejercicios y más mediciones',this.vocalCoachTool],
      ear:['.tool-panoramic-side','.tool-panoramic-layout','Guía para reconocer acordes',this.earTrainerTool],
      capo:['.tool-panoramic-side','.tool-panoramic-layout','Tabla de transposición',this.capoCalcTool],
      circle:['.tool-panoramic-side','.tool-panoramic-layout','Guía de armonía',this.circleTool],
      pedalboard:['.pedals-rack-container','.modal-pedalboard-card','Ajustar cada efecto',this.pedalboardTool],
      smart_band:['.quick-progressions-row, .band-channel-box, .styles-grid','.smartband-modal-body','Progresiones y mezcla',this.smartBandTool],
      stems:['.stems-quick-presets','.stems-modal-body','Preajustes de las bandas',this.stemSeparatorTool]
    };
    const config = options[name];
    if (config) {
      const [selector,parent,label,owner] = config;
      foldControls(host, [...host.querySelectorAll(selector)], {id:'toolAdvanced',label,owner,parent:host.querySelector(parent)||panel});
    }
  }

  /** Para lo que esté sonando o escuchando y vacía el sitio. */
  closeModal() {
    this._inlineObserver?.disconnect(); this._inlineObserver = null;
    const modalHost = this.root?.querySelector('#toolModalHost');
    if (this.activeToolModal === 'vocal') {
      this.vocalCoachTool.close(modalHost);
    } else if (this.activeToolModal === 'stage') {
      this.stageAutomationTool.close(modalHost);
    } else if (this.activeToolModal === 'smart_band') {
      this.smartBandTool.close(modalHost);
    } else if (this.activeToolModal === 'stems') {
      this.stemSeparatorTool.close(modalHost);
    } else if (this.activeToolModal === 'pedalboard') {
      this.pedalboardTool.close(modalHost);
    } else if (this.activeToolModal === 'looper') {
      this.smartLooperTool.close();
    } else if (this.activeToolModal === 'transcriber') {
      this.transcriberTool.close(modalHost);
    } else if (this.activeToolModal === 'metronome') {
      this.metronomeTool.stop(this.root);
    } else if (this.activeToolModal === 'tuner') {
      this.tunerTool.stopMicrophone(this.root);
      this.tunerTool.stopTone();
    } else if (this.activeToolModal === 'ear') {
      this.earTrainerTool.close();
    }
    this.activeToolModal = null;
    if (modalHost) modalHost.innerHTML = '';
  }

  bindMetronomeEvents() {
    const host = this.root.querySelector('#toolModalHost');
    if (!host) return;

    host.querySelector('#btnToggleMetronome')?.addEventListener('click', () => {
      this.metronomeTool.toggle(this.root);
    });

    host.querySelector('#btnTapTempo')?.addEventListener('click', () => {
      this.metronomeTool.handleTapTempo(this.root);
    });

    host.querySelectorAll('.btn-bpm-step').forEach(btn => {
      btn.addEventListener('click', () => {
        const delta = parseInt(btn.dataset.delta, 10);
        this.metronomeTool.setBpm(this.metronomeTool.bpm + delta, this.root);
      });
    });

    host.querySelector('#rngMetronomeBpm')?.addEventListener('input', (e) => {
      this.metronomeTool.setBpm(parseInt(e.target.value, 10), this.root);
    });

    host.querySelectorAll('.metro-pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const param = btn.dataset.param;
        const val = btn.dataset.val;
        if (param) this.metronomeTool[param] = val;
        this.openToolModal('metronome');
      });
    });
  }

  bindTunerEvents() {
    const host = this.root.querySelector('#toolModalHost');
    if (!host) return;

    host.querySelector('#btnToggleMicTuner')?.addEventListener('click', () => {
      this.tunerTool.toggleMicrophone(this.root);
    });

    host.querySelectorAll('.tuner-mode-tab-btn').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.mode === 'manual') this.tunerTool.stopMicrophone(this.root);
        else this.tunerTool.stopTone();
        this.tunerTool.mode = button.dataset.mode || 'auto';
        this.openToolModal('tuner');
      });
    });

    host.querySelector('#selTuningPreset')?.addEventListener('change', (e) => {
      this.tunerTool.selectedTuning = e.target.value;
      this.openToolModal('tuner');
    });

    host.querySelectorAll('.tuner-string-card').forEach(card => {
      card.addEventListener('click', () => {
        const freq = parseFloat(card.dataset.freq);
        const note = card.dataset.note;
        this.tunerTool.playPitch(freq, note);
      });
    });
  }

  bindDictEvents() {
    const host = this.root.querySelector('#toolModalHost');
    if (!host) return;

    for (const [id, property] of [['selDictRoot','root'], ['selDictQuality','quality']]) host.querySelector('#' + id)?.addEventListener('change', event => { this.chordDictTool[property] = event.target.value; this.openToolModal('dictionary'); });

    host.querySelectorAll('.dict-inst-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.chordDictTool.instrument = btn.dataset.inst;
        this.openToolModal('dictionary');
      });
    });

    host.querySelectorAll('.btn-dict-accidental').forEach(btn => {
      btn.addEventListener('click', () => {
        const pref = btn.dataset.accidental;
        localStorage.setItem('app_accidental_preference', pref);
        events.emit('settings:accidentalsChanged', pref);
        this.openToolModal('dictionary');
      });
    });

    host.querySelectorAll('.dict-pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type;
        const val = btn.dataset.val;
        if (type === 'root') this.chordDictTool.root = val;
        if (type === 'quality') this.chordDictTool.quality = val;
        this.openToolModal('dictionary');
      });
    });

    host.querySelector('#btnDictAudition')?.addEventListener('click', (e) => {
      const chord = e.currentTarget.dataset.chord;
      chordEngine.auditionChord(chord, this.chordDictTool.instrument);
    });
  }

  bindEarEvents() {
    const host = this.root.querySelector('#toolModalHost');
    if (!host) return;

    host.querySelectorAll('.ear-diff-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.earTrainerTool.difficulty = btn.dataset.diff;
        this.openToolModal('ear');
      });
    });

    host.querySelector('#btnPlayEarChord')?.addEventListener('click', () => {
      this.earTrainerTool.playCurrentChord(this.root);
    });
  }

  bindCapoEvents() {
    const host = this.root.querySelector('#toolModalHost');
    if (!host) return;

    host.querySelectorAll('.dict-pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type;
        const val = btn.dataset.val;
        if (type === 'targetKey') this.capoCalcTool.targetKey = val;
        if (type === 'openShape') this.capoCalcTool.openShape = val;
        this.capoCalcTool.updateUI(this.root);
        this.openToolModal('capo');
      });
    });
  }

  bindCircleEvents() {
    const host = this.root.querySelector('#toolModalHost');
    if (!host) return;

    host.querySelectorAll('.circle-key-sector, .circle-minor-sector').forEach(sector => {
      sector.addEventListener('click', () => {
        const key = sector.dataset.key;
        if (key) {
          this.circleTool.key = key;
          this.circleTool.updateUI(this.root);
        }
      });
    });
  }

  render() {
    this.home.innerHTML = `
      <header class="songs-head"><h1 tabindex="-1">Herramientas</h1></header>
      <div class="main-tools">${MAIN.map(([id, name, art]) => `<button type="button" class="main-tool" data-tool="${id}">${art}<strong>${name}</strong></button>`).join('')}</div>
      ${GROUPS.map(([title, tools]) => `
        <section class="tool-group"><h2>${title}</h2>
          ${tools.map(([id, icon, name, about]) => `<button type="button" class="way" data-tool="${id}">${glyph(icon, 24)}<span><strong>${name}</strong><small>${about}</small></span>${glyph('next', 20)}</button>`).join('')}
        </section>`).join('')}`;
    this.home.addEventListener('click', event => { const tool = event.target.closest('[data-tool]'); if (tool) this.open(tool.dataset.tool); });
  }
}

export default ToolsView;
