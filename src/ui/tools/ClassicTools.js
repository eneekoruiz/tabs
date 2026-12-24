/**
 * @file ClassicTools.js
 * @description Las herramientas que se pintan de una vez y se vuelven a pintar enteras al cambiar una opción. Aquí se
 * les da la forma que espera `ToolsView`: `open(host, { onDone })` y `close()`. Cada una se carga al abrirla.
 */
import { events } from '../../core/EventBus.js';
import { toolAudio } from '../../audio/ToolAudio.js';
import { chordEngine } from '../../tools/ChordEngine.js';
import { foldControls } from '../ProgressiveDisclosure.js';

const HOST = '#toolModalHost';
const HEADERS = ['tool-modal', 'vocal', 'transcriber', 'stems-modal', 'smartband-modal', 'pedalboard-modal', 'stage'].map(name => `.${name}-header`).join(', ');
const MAKERS = {
  metronome: async () => new (await import('./MetronomeTool.js')).MetronomeTool(toolAudio),
  tuner: async () => new (await import('./TunerTool.js')).TunerTool(toolAudio),
  dictionary: async () => new (await import('./ChordDictionaryTool.js')).ChordDictionaryTool(),
  vocal: async () => new (await import('./VocalCoachTool.js')).VocalCoachTool(toolAudio),
  ear: async () => new (await import('./EarTrainerTool.js')).EarTrainerTool(),
  capo: async () => new (await import('./CapoCalculatorTool.js')).CapoCalculatorTool(),
  circle: async () => new (await import('./CircleOfFifthsTool.js')).CircleOfFifthsTool(),
  transcriber: async () => new (await import('./AudioTranscriberTool.js')).AudioTranscriberTool(toolAudio),
  stems: async () => (await import('./StemSeparatorTool.js')).stemSeparatorTool,
  smart_band: async () => (await import('./SmartBandTool.js')).smartBandTool,
  pedalboard: async () => (await import('./PedalboardTool.js')).pedalboardTool,
  stage: async () => (await import('./StageAutomationTool.js')).stageAutomationTool,
};

class ClassicTool {
  constructor(name, tool) { this.name = name; this.tool = tool; }

  open(root, { onDone = () => {}, title = '' } = {}) {
    this.root = root; this.title = title; root.innerHTML = '<div id="toolModalHost" class="inline-tool-host"></div>'; this.host = root.firstElementChild;
    this.host.addEventListener('click', event => { if (event.target.closest('#btnCloseToolModal, .btn-close-modal, [id^="btnClose"]')) onDone(); });
    this.paint();
  }

  /** También cuando cambia una opción: se vuelve a pintar entera y el foco se queda donde estaba. */
  paint() {
    const { host, name, tool } = this; this.watch?.disconnect();
    const focused = host.contains(document.activeElement) ? document.activeElement.id : null;
    const bind = { metronome: this.bindMetronomeEvents, tuner: this.bindTunerEvents, dictionary: this.bindDictEvents, ear: this.bindEarEvents, capo: this.bindCapoEvents, circle: this.bindCircleEvents }[name];
    if (bind) { host.innerHTML = tool.renderModal(); bind.call(this); } else if (name === 'vocal') { host.innerHTML = tool.renderModal(); tool.attachListeners(this.root); } else tool.open(HOST);
    if (name === 'ear') tool.startTest(this.root);
    if (!host.firstElementChild) return;
    this.arrange(host, name);
    this.watch = new MutationObserver(() => this.arrange(host, name)); this.watch.observe(host, { childList: true, subtree: true });
    if (focused) host.querySelector(`#${CSS.escape(focused)}`)?.focus({ preventScroll: true });
  }

  /** Para lo que esté sonando o escuchando. */
  close() {
    this.watch?.disconnect(); this.watch = null; const { name, tool } = this;
    if (name === 'metronome') tool.stop(this.root);
    else if (name === 'tuner') { tool.stopMicrophone(this.root); tool.stopTone(); } else tool.close?.(this.host);
  }

  arrange(host, name) {
    // El nombre y «volver» ya los pone la pantalla.
    host.querySelectorAll(HEADERS).forEach(header => { header.hidden = true; });
    host.querySelectorAll('[aria-modal], [role="dialog"]').forEach(node => {
      node.removeAttribute('aria-modal');
      if (node.getAttribute('role') === 'dialog') node.setAttribute('role', 'region');
    });
    const panel = host.firstElementChild;
    if (!panel) return;
    panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', this.title);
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
      metronome:['.tool-panoramic-side','.tool-panoramic-layout','Compás, subdivisión y sonido',this.tool],
      tuner:['.tool-panoramic-side','.tool-panoramic-layout','Guía y ajustes',this.tool],
      dictionary:['.dict-group','.tool-panoramic-layout','Botones de notas y tipos',this.tool],
      vocal:['.metrics-card, .vocal-coach-advice-box, .vocal-target-selector-bar, .vocal-mode-pills','.vocal-coach-container-card','Ejercicios y más mediciones',this.tool],
      ear:['.tool-panoramic-side','.tool-panoramic-layout','Guía para reconocer acordes',this.tool],
      capo:['.tool-panoramic-side','.tool-panoramic-layout','Tabla de transposición',this.tool],
      circle:['.tool-panoramic-side','.tool-panoramic-layout','Guía de armonía',this.tool],
      pedalboard:['.pedals-rack-container','.modal-pedalboard-card','Ajustar cada efecto',this.tool],
      smart_band:['.quick-progressions-row, .band-channel-box, .styles-grid','.smartband-modal-body','Progresiones y mezcla',this.tool],
      stems:['.stems-quick-presets','.stems-modal-body','Preajustes de las bandas',this.tool]
    };
    const config = options[name];
    if (config) {
      const [selector,parent,label,owner] = config;
      foldControls(host, [...host.querySelectorAll(selector)], {id:'toolAdvanced',label,owner,parent:host.querySelector(parent)||panel});
    }
  }

  bindMetronomeEvents() {
    const { host } = this;

    host.querySelector('#btnToggleMetronome')?.addEventListener('click', () => {
      this.tool.toggle(this.root);
    });

    host.querySelector('#btnTapTempo')?.addEventListener('click', () => {
      this.tool.handleTapTempo(this.root);
    });

    host.querySelectorAll('.btn-bpm-step').forEach(btn => {
      btn.addEventListener('click', () => {
        const delta = parseInt(btn.dataset.delta, 10);
        this.tool.setBpm(this.tool.bpm + delta, this.root);
      });
    });

    host.querySelector('#rngMetronomeBpm')?.addEventListener('input', (e) => {
      this.tool.setBpm(parseInt(e.target.value, 10), this.root);
    });

    host.querySelectorAll('.metro-pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const param = btn.dataset.param;
        const val = btn.dataset.val;
        if (param) this.tool[param] = val;
        this.paint();
      });
    });
  }

  bindTunerEvents() {
    const { host } = this;

    host.querySelector('#btnToggleMicTuner')?.addEventListener('click', () => {
      this.tool.toggleMicrophone(this.root);
    });

    host.querySelectorAll('.tuner-mode-tab-btn').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.mode === 'manual') this.tool.stopMicrophone(this.root);
        else this.tool.stopTone();
        this.tool.mode = button.dataset.mode || 'auto';
        this.paint();
      });
    });

    host.querySelector('#selTuningPreset')?.addEventListener('change', (e) => {
      this.tool.selectedTuning = e.target.value;
      this.paint();
    });

    host.querySelectorAll('.tuner-string-card').forEach(card => {
      card.addEventListener('click', () => {
        const freq = parseFloat(card.dataset.freq);
        const note = card.dataset.note;
        this.tool.playPitch(freq, note);
      });
    });
  }

  bindDictEvents() {
    const { host } = this;

    for (const [id, property] of [['selDictRoot','root'], ['selDictQuality','quality']]) host.querySelector('#' + id)?.addEventListener('change', event => { this.tool[property] = event.target.value; this.paint(); });

    host.querySelectorAll('.dict-inst-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.tool.instrument = btn.dataset.inst;
        this.paint();
      });
    });

    host.querySelectorAll('.btn-dict-accidental').forEach(btn => {
      btn.addEventListener('click', () => {
        const pref = btn.dataset.accidental;
        localStorage.setItem('app_accidental_preference', pref);
        events.emit('settings:accidentalsChanged', pref);
        this.paint();
      });
    });

    host.querySelectorAll('.dict-pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type;
        const val = btn.dataset.val;
        if (type === 'root') this.tool.root = val;
        if (type === 'quality') this.tool.quality = val;
        this.paint();
      });
    });

    host.querySelector('#btnDictAudition')?.addEventListener('click', (e) => {
      const chord = e.currentTarget.dataset.chord;
      chordEngine.auditionChord(chord, this.tool.instrument);
    });
  }

  bindEarEvents() {
    const { host } = this;

    host.querySelectorAll('.ear-diff-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.tool.difficulty = btn.dataset.diff;
        this.paint();
      });
    });

    host.querySelector('#btnPlayEarChord')?.addEventListener('click', () => {
      this.tool.playCurrentChord(this.root);
    });
  }

  bindCapoEvents() {
    const { host } = this;

    host.querySelectorAll('.dict-pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type;
        const val = btn.dataset.val;
        if (type === 'targetKey') this.tool.targetKey = val;
        if (type === 'openShape') this.tool.openShape = val;
        this.tool.updateUI(this.root);
        this.paint();
      });
    });
  }

  bindCircleEvents() {
    const { host } = this;

    host.querySelectorAll('.circle-key-sector, .circle-minor-sector').forEach(sector => {
      sector.addEventListener('click', () => {
        const key = sector.dataset.key;
        if (key) {
          this.tool.key = key;
          this.tool.updateUI(this.root);
        }
      });
    });
  }
}

const made = new Map();
/** La misma cada vez: se acuerda de lo último que se eligió en ella. */
export async function classicTool(name) {
  if (!made.has(name)) made.set(name, new ClassicTool(name, await MAKERS[name]()));
  return { tool: made.get(name) };
}
