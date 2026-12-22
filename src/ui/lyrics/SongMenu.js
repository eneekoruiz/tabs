/**
 * Menú de la canción (los tres puntos): una hoja modal con los ajustes a un toque.
 *
 * No guarda estado propio: lee la vista en `sync()` y le pide los cambios. Al vivir fuera
 * de ella, transponer o cambiar de cifrado repinta la letra sin cerrar ni mover el menú.
 */
import { Sheet } from '../Sheet.js';
import { glyph } from '../Glyphs.js';
import { suggestCapo } from '../../tools/chord/CapoAdvisor.js';
import { events } from '../../core/EventBus.js';
import { escapeHTML } from '../../utils/sanitize.js';

const NOTATIONS = [['anglo', 'C D E', 'Cifrado americano: C, D, E'], ['latin', 'Do Re Mi', 'Cifrado latino: Do, Re, Mi'], ['degrees', 'I IV V', 'Grados: I, IV, V']];
const INSTRUMENTS = [['guitar', 'Guitarra'], ['ukulele', 'Ukelele'], ['piano', 'Piano']];

const step = ({ label, name, down, up, value, hint = '' }) => `
  <div class="song-step" role="group" aria-label="${label}">
    <span class="song-step-label">${label}</span>
    <div class="song-step-row">
      <button type="button" id="${down[0]}" aria-label="${down[1]}">${glyph('minus', 22)}</button>
      <output id="${value}" data-field="${name}" aria-live="polite"></output>
      <button type="button" id="${up[0]}" aria-label="${up[1]}">${glyph('plus', 22)}</button>
    </div>
    <span class="song-step-hint" data-hint="${name}">${hint}</span>
  </div>`;

const segmented = (name, label, options) => `
  <fieldset class="tc-segmented" data-segmented="${name}">
    <legend>${label}</legend>
    <div class="tc-segmented-track">${options.map(([value, text, spoken]) => `<label><input type="radio" name="${name}" value="${value}" ${spoken ? `aria-label="${spoken}"` : ''}><span>${text}</span></label>`).join('')}</div>
  </fieldset>`;

const toggle = (id, title, detail) => `
  <button type="button" class="tc-switch-row" id="${id}" role="switch" aria-checked="false">
    <span><strong>${title}</strong><small>${detail}</small></span><i aria-hidden="true"></i>
  </button>`;

export class SongMenu {
  constructor(view) {
    this.view = view;
    this.sheet = null;
    this.moreOpen = false;
  }

  get isOpen() { return Boolean(this.sheet?.isOpen); }

  open() {
    if (this.isOpen || !this.view.currentSong) return;
    const { view } = this;
    this.sheet = new Sheet({
      id: 'lyricsToolsBottomSheetOverlay', className: 'song-menu', closeId: 'btnCloseToolsSheet', closeLabel: 'Cerrar el menú de la canción',
      title: view.currentSong.title || 'Canción', subtitle: view.currentSong.artist || '',
      returnFocus: () => view.container?.querySelector('#btnMoreOptions'),
      onClose: () => { this.sheet = null; view.container?.querySelector('#btnMoreOptions')?.setAttribute('aria-expanded', 'false'); },
    });
    this.sheet.body.innerHTML = this.markup();
    this.bind();
    this.sync();
    view.container?.querySelector('#btnMoreOptions')?.setAttribute('aria-expanded', 'true');
  }

  close(options) { this.sheet?.close(options); }

  /** Cierra el menú y abre otra cosa; el foco vuelve a los tres puntos al terminar. */
  leaveTo(action) { this.close(); action(); }

  actions() {
    const { view } = this;
    const tool = name => () => events.emit(name);
    return {
      main: [
        ['btnEnterStageMode', 'stand', 'Modo atril', () => view.enterStageMode()],
        ['btnSongTopMetronome', 'metronome', 'Metrónomo', () => view.openSongMetronomePanel()],
        ['btnOpenTunerQuick', 'tuner', 'Afinador', tool('tuner:open')],
        ['btnQuickRecordAction', 'record', 'Grabar', () => view.toggleRecording()],
        ['btnShareSong', 'share', 'Compartir', () => view.shareSong()],
        ['btnQuickExportPdf', 'print', 'Imprimir', () => window.print()],
      ],
      more: [
        ['Practicar', [
          ['btnOpenLooperQuick', 'loop', 'Repetir un trozo y subir la velocidad', tool('looper:open')],
          ['btnOpenSmartBandQuick', 'band', 'Acompañamiento con banda', tool('smartBand:open')],
          ['btnOpenVocalCoachQuick', 'voice', 'Entrenar la voz', () => { events.emit('ui:switchTab', 'tools'); events.emit('ui:openTool', 'vocal'); }],
          ['btnOpenArcadeQuick', 'game', 'Tocar como un juego', tool('arcade:open')],
          ['btnOpenAnalyticsQuick', 'chart', 'Mi progreso', () => events.emit('ui:openTool', 'analytics')],
        ]],
        ['Sonido', [
          ['btnOpenPedalboardQuick', 'pedal', 'Pedalera', tool('pedalboard:open')],
          ['btnOpenStemsQuick', 'sliders', 'Mezclar un audio por bandas', tool('stems:open')],
          ['btnOpenTranscriberQuick', 'wave', 'Sacar acordes de un audio', () => events.emit('ui:openTool', 'transcriber')],
        ]],
        ['Escenario', [
          ['btnToggleLiveListen', 'voice', view.isLiveListening ? 'Dejar de escuchar órdenes de voz' : 'Controlar con la voz', () => view.toggleLiveListening()],
          ['btnOpenShortcutsGuide', 'keyboard', 'Pedales y atajos de teclado', () => view.openShortcutsGuide()],
          ['btnOpenStageQuick', 'midi', 'Control MIDI', tool('stageAutomation:open')],
          ['btnOpenBandRoomQuick', 'tabs', 'Ensayo entre pestañas', tool('bandRoom:open')],
          ['btnOpenSpatialQuick', 'float', 'Vista flotante', tool('spatialXR:open')],
        ]],
        ['Exportar', [
          ['btnExportChordPro', 'file', 'ChordPro (.cho), con la transposición actual', () => view.exportChordPro()],
          ['btnExportSongbookPDF', 'book', 'Cancionero completo en PDF', () => view.exportSongbook()],
        ]],
      ],
    };
  }

  markup() {
    const { main, more } = this.actions();
    const row = ([id, icon, label]) => `<button type="button" class="song-action-row" id="${id}">${glyph(icon, 20)}<span>${escapeHTML(label)}</span></button>`;
    return `
      <div class="song-steps">
        ${step({ label: 'Tono', name: 'key', down: ['btnSongTransposeDown', 'Bajar un semitono'], up: ['btnSongTransposeUp', 'Subir un semitono'], value: 'lblSongKey' })}
        ${step({ label: 'Cejilla', name: 'capo', down: ['btnSongCapoDown', 'Bajar la cejilla un traste'], up: ['btnSongCapoUp', 'Subir la cejilla un traste'], value: 'lblSongCapo' })}
        ${step({ label: 'Letra', name: 'font', down: ['btnFontDecr', 'Reducir letra'], up: ['btnFontIncr', 'Aumentar letra'], value: 'lblFontScalePercent' })}
        ${step({ label: 'Velocidad del scroll', name: 'scroll', down: ['btnAutoScrollDecr', 'Bajar la velocidad del scroll'], up: ['btnAutoScrollIncr', 'Subir la velocidad del scroll'], value: 'lblAutoScrollPercent' })}
      </div>
      <button type="button" class="song-capo-tip" id="btnEasyCapo" hidden></button>
      ${segmented('songNotation', 'Cifrado', NOTATIONS)}
      ${segmented('songInstrument', 'Diagramas de', INSTRUMENTS)}
      <div class="tc-switches">
        ${toggle('btnToggleSimplified', 'Acordes fáciles', 'Quita séptimas, novenas y bajos')}
        ${toggle('btnToggleHideChords', 'Solo la letra', 'Oculta los acordes')}
      </div>
      <div class="song-actions">
        ${main.map(([id, icon, label]) => `<button type="button" id="${id}">${glyph(icon, 24)}<span>${label}</span></button>`).join('')}
      </div>
      <details class="song-advanced-options" ${this.moreOpen ? 'open' : ''}>
        <summary>Más herramientas</summary>
        ${more.map(([title, rows]) => `<h3>${title}</h3><div class="song-action-list">${rows.map(row).join('')}</div>`).join('')}
      </details>`;
  }

  bind() {
    const { view } = this;
    const { body } = this.sheet;
    const on = (id, action) => body.querySelector(`#${id}`)?.addEventListener('click', action);
    on('btnSongTransposeDown', () => view.setTranspose(view.transposeSemitones - 1));
    on('btnSongTransposeUp', () => view.setTranspose(view.transposeSemitones + 1));
    on('btnSongCapoDown', () => view.setCapo(view.capoFret - 1));
    on('btnSongCapoUp', () => view.setCapo(view.capoFret + 1));
    on('btnFontDecr', () => view.setFontSizeScale(-10));
    on('btnFontIncr', () => view.setFontSizeScale(10));
    on('btnAutoScrollDecr', () => view.stepScrollSpeed(-5));
    on('btnAutoScrollIncr', () => view.stepScrollSpeed(5));
    on('btnEasyCapo', () => view.setCapo(Number(body.querySelector('#btnEasyCapo').dataset.fret)));
    on('btnToggleSimplified', () => view.setSimplified(!view.isSimplified));
    on('btnToggleHideChords', () => view.setHideChords(!view.hideChordsMode));
    body.querySelector('[data-segmented="songNotation"]').addEventListener('change', event => view.setNotationSystem(event.target.value));
    body.querySelector('[data-segmented="songInstrument"]').addEventListener('change', event => view.setInstrument(event.target.value));
    body.querySelector('.song-advanced-options').addEventListener('toggle', event => { this.moreOpen = event.currentTarget.open; });
    const { main, more } = this.actions();
    for (const [id, , , action] of [...main, ...more.flatMap(([, rows]) => rows)]) on(id, () => this.leaveTo(action));
  }

  /** Pone en pantalla lo que diga la vista. */
  sync() {
    if (!this.isOpen) return;
    const { view } = this;
    const { body } = this.sheet;
    const put = (name, value, hint) => {
      const field = body.querySelector(`[data-field="${name}"]`);
      if (field.textContent !== value) field.textContent = value;
      body.querySelector(`[data-hint="${name}"]`).textContent = hint;
    };
    const shift = view.transposeSemitones;
    const names = view.keyNames();
    put('key', names.sounding || `${shift > 0 ? '+' : ''}${shift}`, shift ? `${shift > 0 ? '+' : ''}${shift} ${Math.abs(shift) === 1 ? 'semitono' : 'semitonos'}` : 'original');
    const keys = view.currentInstrument === 'piano';
    put('capo', view.capoFret ? `Traste ${view.capoFret}` : 'Sin', keys && !view.capoFret ? 'el piano no la usa' : view.capoFret && names.shapes ? `tocas en ${names.shapes}` : 'suena igual');
    put('font', `${view.fontSizeScale}%`, 'también pellizcando');
    put('scroll', `${view.autoScroller.speedPercent}%`, view.autoScroller.isRunning ? 'en marcha' : 'se pone abajo');

    const disable = (id, off) => { body.querySelector(`#${id}`).disabled = off; };
    disable('btnSongTransposeDown', shift <= -12); disable('btnSongTransposeUp', shift >= 12);
    disable('btnSongCapoDown', view.capoFret <= 0); disable('btnSongCapoUp', view.capoFret >= 7 || keys);
    disable('btnFontDecr', view.fontSizeScale <= 80); disable('btnFontIncr', view.fontSizeScale >= 180);

    for (const [name, value] of [['songNotation', view.notationSystem], ['songInstrument', view.currentInstrument]]) {
      const input = body.querySelector(`input[name="${name}"][value="${value}"]`);
      if (input) input.checked = true;
    }
    body.querySelector('#btnToggleSimplified').setAttribute('aria-checked', String(view.isSimplified));
    body.querySelector('#btnToggleHideChords').setAttribute('aria-checked', String(view.hideChordsMode));

    const recording = Boolean(view.audioRecorder.isRecording);
    const record = body.querySelector('#btnQuickRecordAction');
    record.classList.toggle('is-on', recording);
    record.innerHTML = `${glyph(recording ? 'stop' : 'record', 24)}<span>${recording ? 'Parar' : 'Grabar'}</span>`;
    body.querySelector('#btnSongTopMetronome span').textContent = `Metrónomo ${view.songMetronome.bpm}`;

    const tip = body.querySelector('#btnEasyCapo');
    const easier = suggestCapo(view.soundingChords(), { instrument: view.currentInstrument, current: view.capoFret });
    tip.hidden = !easier;
    if (easier) {
      const shapes = easier.shapes.slice(0, 5).map(chord => view.chordLabel(chord)).join(', ');
      tip.dataset.fret = String(easier.fret);
      tip.innerHTML = `${glyph('capo', 22)}<span>${easier.fret ? `Con la cejilla en el <strong>${easier.fret}</strong>` : 'Sin cejilla'} es más fácil: tocas ${escapeHTML(shapes)}${easier.shapes.length > 5 ? '…' : ''}</span><b>Poner</b>`;
    }
  }
}

export default SongMenu;
