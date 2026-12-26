/**
 * Menú de la canción (los tres puntos): una hoja modal con los ajustes a un toque.
 *
 * No guarda estado propio: lee la vista en `sync()` y le pide los cambios. Al vivir fuera
 * de ella, transponer o cambiar de cifrado repinta la letra sin cerrar ni mover el menú.
 */
import { setlistManager } from '../../data/SetlistManager.js';
import { Sheet } from '../Sheet.js';
import { glyph } from '../Glyphs.js';
import { SCROLL_RATES, formatRate } from './SongAutoScroller.js';
import { segmented, stepper, toggleRow } from '../Controls.js';
import { suggestCapo } from '../../tools/chord/CapoAdvisor.js';
import { events } from '../../core/EventBus.js';
import { escapeHTML } from '../../utils/sanitize.js';

const NOTATIONS = [['anglo', 'C D E', 'Cifrado americano: C, D, E'], ['latin', 'Do Re Mi', 'Cifrado latino: Do, Re, Mi'], ['degrees', 'I IV V', 'Grados: I, IV, V']];
const INSTRUMENTS = [['guitar', 'Guitarra'], ['ukulele', 'Ukelele'], ['piano', 'Piano']];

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
    const tool = name => () => events.emit('ui:openTool', name);
    const setlist = setlistManager.getActiveSetlist();
    return {
      // Atril, scroll y grabar no se repiten aquí: están siempre a la vista en la barra de abajo.
      main: [
        ['btnSongTopMetronome', 'metronome', 'Metrónomo', () => view.openSongMetronomePanel()],
        ['btnOpenTunerQuick', 'tuner', 'Afinador', tool('tuner')],
        ['btnShareSong', 'share', 'Compartir', () => view.shareSong()],
        ['btnQuickExportPdf', 'print', 'Imprimir', () => window.print()],
      ],
      keep: [...(view.soundingChords().length || view.currentSong.pianoPiece?.right || view.currentSong.pianoPiece?.left || view.currentSong.data ? [['btnLearnPiano', 'keyboard', 'Aprenderla al piano', () => events.emit('ui:openTool', { tool: 'piano', song: { id: view.currentSong.id, title: view.currentSong.title, artist: view.currentSong.artist || '' } })]] : []),
        ...(view.currentSong.guitarPiece?.tab || typeof view.currentSong.guitarPiece === 'string' ? [['btnLearnGuitar', 'keyboard', 'Aprenderla a la guitarra', () => events.emit('ui:openTool', { tool: 'guitar', song: { id: view.currentSong.id, title: view.currentSong.title, artist: view.currentSong.artist || '' } })]] : []),
        ...(view.currentSong.sourceUrl ? [['btnSourceVideo', 'next', 'Ver el vídeo de esta versión', () => window.open(view.currentSong.sourceUrl, '_blank', 'noopener,noreferrer')]] : []),
        ['btnAddToSetlist', 'list', 'Añadir a un repertorio', () => events.emit('setlist:add', view.currentSong)]],
      more: [
        ['Practicar', [
          ['btnOpenLooperQuick', 'loop', 'Repetir un trozo y subir la velocidad', tool('looper')],
          ['btnOpenSmartBandQuick', 'band', 'Acompañamiento con banda', tool('smart_band')],
          ['btnOpenVocalCoachQuick', 'voice', 'Entrenar la voz', tool('vocal')],
          ['btnOpenAnalyticsQuick', 'chart', 'Mi progreso', tool('analytics')],
        ]],
        ['Sonido', [
          ['btnOpenPedalboardQuick', 'pedal', 'Pedalera', tool('pedalboard')],
          ['btnOpenStemsQuick', 'sliders', 'Subir o bajar graves y agudos de un audio', tool('stems')],
          ['btnOpenTranscriberQuick', 'wave', 'Sacar acordes de un audio', tool('transcriber')],
        ]],
        ['Escenario', [
          ['btnToggleLiveListen', 'voice', view.isLiveListening ? 'Dejar de escuchar órdenes de voz' : 'Controlar con la voz', () => view.toggleLiveListening()],
          ['btnOpenShortcutsGuide', 'keyboard', 'Pedales y atajos de teclado', () => view.openShortcutsGuide()],
          ['btnOpenStageQuick', 'midi', 'Control MIDI', tool('stage')],
        ]],
        ['Exportar', [
          ['btnExportChordPro', 'file', 'ChordPro (.cho), con la transposición actual', () => view.exportChordPro()],
          ...(setlist?.songIds.length ? [['btnExportSongbookPDF', 'book', `Repertorio «${setlist.name}» en PDF`, () => view.exportSongbook()]] : []),
        ]],
      ],
    };
  }

  markup() {
    const { main, keep, more } = this.actions();
    const row = ([id, icon, label]) => `<button type="button" class="song-action-row" id="${id}">${glyph(icon, 20)}<span>${escapeHTML(label)}</span></button>`;
    return `
      <div class="song-steps">
        ${stepper({ label: 'Tono', name: 'key', down: ['btnSongTransposeDown', 'Bajar un semitono'], up: ['btnSongTransposeUp', 'Subir un semitono'], value: 'lblSongKey' })}
        ${stepper({ label: 'Cejilla', name: 'capo', down: ['btnSongCapoDown', 'Bajar la cejilla un traste'], up: ['btnSongCapoUp', 'Subir la cejilla un traste'], value: 'lblSongCapo' })}
        ${stepper({ label: 'Letra', name: 'font', down: ['btnFontDecr', 'Reducir letra'], up: ['btnFontIncr', 'Aumentar letra'], value: 'lblFontScalePercent' })}
        ${stepper({ label: 'Velocidad del scroll', name: 'scroll', down: ['btnAutoScrollDecr', 'Bajar la velocidad del scroll'], up: ['btnAutoScrollIncr', 'Subir la velocidad del scroll'], value: 'lblAutoScrollPercent' })}
      </div>
      <button type="button" class="song-capo-tip" id="btnEasyCapo" hidden></button>
      ${segmented('songNotation', 'Cifrado', NOTATIONS)}
      ${segmented('songInstrument', 'Diagramas de', INSTRUMENTS)}
      <div class="tc-switches">
        ${toggleRow('btnToggleSimplified', 'Acordes fáciles', 'Quita séptimas, novenas y bajos')}
        ${toggleRow('btnToggleHideChords', 'Solo la letra', 'Oculta los acordes')}
      </div>
      <div class="song-actions">
        ${main.map(([id, icon, label]) => `<button type="button" id="${id}">${glyph(icon, 24)}<span>${label}</span></button>`).join('')}
      </div>
      <div class="song-action-list">
        ${this.view.currentSong.id ? `<button type="button" class="song-action-row" id="btnSongFavorite" aria-pressed="false"></button>` : ''}
        ${keep.map(row).join('')}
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
    on('btnAutoScrollDecr', () => view.autoScroller.stepRate(-1));
    on('btnAutoScrollIncr', () => view.autoScroller.stepRate(1));
    on('btnEasyCapo', () => view.setCapo(Number(body.querySelector('#btnEasyCapo').dataset.fret)));
    on('btnToggleSimplified', () => view.setSimplified(!view.isSimplified));
    on('btnToggleHideChords', () => view.setHideChords(!view.hideChordsMode));
    body.querySelector('[data-segmented="songNotation"]').addEventListener('change', event => view.setNotationSystem(event.target.value));
    body.querySelector('[data-segmented="songInstrument"]').addEventListener('change', event => view.setInstrument(event.target.value));
    body.querySelector('.song-advanced-options').addEventListener('toggle', event => { this.moreOpen = event.currentTarget.open; });
    const { main, keep, more } = this.actions();
    on('btnSongFavorite', () => void view.toggleFavorite());
    for (const [id, , , action] of [...main, ...keep, ...more.flatMap(([, rows]) => rows)]) on(id, () => this.leaveTo(action));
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
    put('capo', view.capoFret ? String(view.capoFret) : 'Sin', keys && !view.capoFret ? 'el piano no la usa' : view.capoFret && names.shapes ? `tocas en ${names.shapes}` : 'al aire');
    put('font', `${view.fontSizeScale}%`, matchMedia('(pointer: coarse)').matches ? 'o con dos dedos' : '');
    const { rate } = view.autoScroller;
    put('scroll', formatRate(rate), rate === 1 ? 'al ritmo de la canción' : rate > 1 ? 'más deprisa' : 'más despacio');

    const disable = (id, off) => { body.querySelector(`#${id}`).disabled = off; };
    disable('btnSongTransposeDown', shift <= -12); disable('btnSongTransposeUp', shift >= 12);
    disable('btnSongCapoDown', view.capoFret <= 0); disable('btnSongCapoUp', view.capoFret >= 7 || keys);
    disable('btnFontDecr', view.fontSizeScale <= 80); disable('btnFontIncr', view.fontSizeScale >= 180);
    disable('btnAutoScrollDecr', rate <= SCROLL_RATES[0]); disable('btnAutoScrollIncr', rate >= SCROLL_RATES.at(-1));

    for (const [name, value] of [['songNotation', view.notationSystem], ['songInstrument', view.currentInstrument]]) {
      const input = body.querySelector(`input[name="${name}"][value="${value}"]`);
      if (input) input.checked = true;
    }
    body.querySelector('#btnToggleSimplified').setAttribute('aria-checked', String(view.isSimplified));
    body.querySelector('#btnToggleHideChords').setAttribute('aria-checked', String(view.hideChordsMode));

    const favorite = body.querySelector('#btnSongFavorite'); const isFavorite = Boolean(view.currentSong.isFavorite);
    if (favorite) { favorite.setAttribute('aria-pressed', String(isFavorite)); favorite.innerHTML = `${glyph(isFavorite ? 'starred' : 'star', 20)}<span>Favorita</span>`; }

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
