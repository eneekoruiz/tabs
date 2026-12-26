/**
 * @file ToolsView.js
 * @description Herramientas: la portada con todas y, encima, la que se abre en su propia pantalla. Al salir de
 * ella (con «atrás», cambiando de pestaña o abriendo una canción) se para el micrófono y lo que esté sonando.
 *
 * Cada herramienta es un módulo de `tools/`, que se carga al abrirla, con un `tool` que tiene dos funciones:
 * `open(host, { onDone, place, go })`, que la pinta dentro de `host` y llama a `onDone` si termina ella sola, y
 * `close()`, que lo para todo. Las que tienen pantallas propias, como el piano, las abren con `go(place)`. La cabecera, con su nombre y «volver», la pone esta pantalla.
 */
import { events } from '../core/EventBus.js';
import { appHistory } from './AppHistory.js';
import { PlacedView } from './PlacedView.js';
import { glyph } from './Glyphs.js';
import { Sheet } from './Sheet.js';
import { toast } from './Toast.js';

const classic = name => async () => (await import('./tools/ClassicTools.js')).classicTool(name);
const MODULES = {
  piano: () => import('./tools/PianoTool.js'),
  guitar: () => import('./tools/GuitarTool.js'),
  looper: () => import('./tools/SmartLooperTool.js'),
  analytics: () => import('./tools/PracticeAnalyticsTool.js'),
  ...Object.fromEntries(['metronome', 'tuner', 'dictionary', 'vocal', 'smart_band', 'ear', 'capo', 'circle', 'transcriber', 'stems', 'pedalboard', 'stage'].map(name => [name, classic(name)])),
};

/** Aprender a tocar no es una utilidad más: va la primera y a todo lo ancho. */
const PIANO_ART = '<svg viewBox="0 0 96 64" class="tc-tool-art" aria-hidden="true"><g fill="var(--tc-blue)"><rect x="19" y="4" width="10" height="16" rx="2.500"/><rect x="43" y="10" width="10" height="20" rx="2.500"/></g><rect x="67" y="2" width="10" height="24" rx="2.500" fill="var(--tc-pencil)"/><g fill="none" stroke="currentColor" stroke-width="2"><path d="M6 36h84v25H6z" stroke-linejoin="round"/><path d="M18 36v25M30 36v25M42 36v25M54 36v25M66 36v25M78 36v25"/></g><g fill="currentColor"><path d="M14.500 36h7v14h-7zM26.500 36h7v14h-7zM50.500 36h7v14h-7zM62.500 36h7v14h-7zM74.500 36h7v14h-7z"/></g></svg>';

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

const TITLES = new Map([['piano', 'Aprender piano'], ['guitar', 'Aprender guitarra'], ...MAIN.map(([id, name]) => [id, id === 'dictionary' ? 'Diccionario de acordes' : id === 'vocal' ? 'Entrenar la voz' : name]), ...GROUPS.flatMap(([, tools]) => tools.map(([id, , name]) => [id, name]))]);

export class ToolsView extends PlacedView {
  constructor(container) {
    super(container, 'tools');
    /** La que está abierta: `{ name, host, tool }`; `tool` falta mientras se carga. */
    this.active = null;
    this.render();
    this.registerUnsub(events.on('ui:openTool', wanted => (typeof wanted === 'string' ? this.open(wanted) : this.open(wanted.tool, wanted))));
    const leaveWithEscape = event => {
      if (event.key === 'Escape' && this.active && !this.sheet && !event.defaultPrevented) { event.preventDefault(); this.exit(); }
    };
    document.addEventListener('keydown', leaveWithEscape);
    this.registerUnsub(() => document.removeEventListener('keydown', leaveWithEscape));
  }

  destroy() { this.stop(); super.destroy(); }

  /**
   * En la pestaña de herramientas, cada una es una pantalla; desde una canción se abre encima, sin salir de ella.
   * @param {string} name @param {object} [place] por dónde abrirla
   */
  open(name, place = { tool: name }) {
    if (!MODULES[name]) return;
    // «Mi progreso» ya es una ventana.
    if (name === 'analytics') { void this.start(name, null); return; }
    // El piano ocupa la pantalla entera: también desde una canción, y «atrás» vuelve a ella.
    if (name === 'piano' || appHistory.here.tab === this.tab) { this.go(place); return; }
    this.stop();
    const sheet = new Sheet({ id: 'toolSheet', className: 'tool-sheet', title: TITLES.get(name), onClose: () => { if (this.sheet === sheet) { this.sheet = null; this.stop(); } } });
    this.sheet = sheet;
    void this.start(name, sheet.body);
  }

  /** Cuando la herramienta termina ella sola o se pulsa Escape. */
  exit() { if (this.sheet) this.sheet.close(); else appHistory.back(); }

  openPage(place) {
    const { tool: name } = place; this.stop();
    this.page.innerHTML = `${this.head(TITLES.get(name) || 'Herramienta')}<div class="tool-host"></div>`;
    void this.start(name, this.page.lastElementChild, place);
  }

  closePage() { this.stop(); super.closePage(); }

  /** Con otra pestaña delante no se queda nada sonando ni escuchando; al volver se abre otra vez. */
  leave() { if (this.active && !this.sheet) { this.closePage(); this.key = 'cerrada'; } }

  async start(name, host, place = { tool: name }) {
    const active = { name, host }; if (host) this.active = active;
    try {
      const { tool } = await MODULES[name]();
      if (host && this.active !== active) return; // Mientras se cargaba se ha cerrado o se ha abierto otra.
      active.tool = tool;
      tool.open(host, { onDone: () => this.exit(), title: TITLES.get(name), place, go: next => this.go({ ...next, tool: name }) });
    } catch (error) {
      console.error(`[Herramientas] ${name}:`, error);
      if (!host) { toast.show('No se ha podido abrir. Prueba otra vez con conexión.', 'error'); return; }
      if (this.active !== active) return;
      host.innerHTML = '<div class="empty" role="alert"><p>Esta herramienta no se ha podido abrir. Si es la primera vez que la usas, hace falta conexión.</p><button type="button" class="tc-button">Volver a intentarlo</button></div>';
      host.querySelector('button').addEventListener('click', () => void this.start(name, host, place));
    }
  }

  /** Para lo que esté sonando o escuchando y vacía el sitio. */
  stop() {
    const active = this.active; this.active = null;
    if (!active) return;
    try { active.tool?.close(); } catch (error) { console.error(`[Herramientas] Al cerrar ${active.name}:`, error); }
    active.host.innerHTML = '';
  }

  render() {
    this.home.innerHTML = `
      <header class="songs-head"><h1 tabindex="-1">Herramientas</h1></header>
      <button type="button" class="main-tool is-piano" data-tool="piano">${PIANO_ART}<span><strong>Aprender piano</strong><small>Un profesor que te escucha y va a tu paso, con tus canciones</small></span></button>
      <button type="button" class="main-tool is-piano" data-tool="guitar">${PIANO_ART}<span><strong>Aprender guitarra</strong><small>La tablatura de tus canciones, paso a paso</small></span></button>
      <div class="main-tools">${MAIN.map(([id, name, art]) => `<button type="button" class="main-tool" data-tool="${id}">${art}<strong>${name}</strong></button>`).join('')}</div>
      ${GROUPS.map(([title, tools]) => `
        <section class="tool-group"><h2>${title}</h2>
          ${tools.map(([id, icon, name, about]) => `<button type="button" class="way" data-tool="${id}">${glyph(icon, 24)}<span><strong>${name}</strong><small>${about}</small></span>${glyph('next', 20)}</button>`).join('')}
        </section>`).join('')}`;
    this.home.addEventListener('click', event => { const tool = event.target.closest('[data-tool]'); if (tool) this.open(tool.dataset.tool); });
  }
}

export default ToolsView;
