/**
 * @file SingSheets.js
 * @description Las dos hojas de la pantalla de cantar: los ajustes de quien canta (tono, velocidad,
 * volumen, micrófono) y la música (cómo toca la banda o qué grabación suena). No guardan nada: leen
 * el motor en `sync()` y le piden los cambios.
 */
import { vocalCoachEngine } from '../../audio/VocalCoachEngine.js';
import { BAND_CHANNELS } from '../../audio/band/BandArranger.js';
import { BAND_STYLES, STYLE_IDS, suggestStyle } from '../../audio/band/BandStyles.js';
import { findPublicVocalReferences, loadPublicVocalReference } from '../../data/PublicVocalReferences.js';
import { Sheet } from '../Sheet.js';
import { segmented, slider, stepper, toggleRow } from '../Controls.js';
import { glyph } from '../Glyphs.js';
import { toast } from '../Toast.js';
import { escapeHTML } from '../../utils/sanitize.js';

const SPEED_STEP = .05;
const SPEEDS = [.5, 1.5];
const MARGINS = [[100, 'Amplio', 'Amplio: un semitono arriba o abajo'], [50, 'Normal', 'Normal: medio semitono'], [25, 'Exigente', 'Exigente: un cuarto de semitono']];
const signed = value => `${value > 0 ? '+' : ''}${value}`;
const seconds = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
const row = (id, icon, label) => `<button type="button" class="song-action-row" id="${id}">${glyph(icon, 20)}<span>${escapeHTML(label)}</span></button>`;

/** El iPhone no deja que una página cambie el volumen de un audio: solo valen sus botones. */
let volumeWorks;
function canSetVolume() {
  if (volumeWorks === undefined) { const probe = new Audio(); probe.volume = .5; volumeWorks = Math.abs(probe.volume - .5) < .01; }
  return volumeWorks;
}

class SingSheet {
  constructor(stage) { this.stage = stage; this.sheet = null; }
  get engine() { return this.stage.engine; }
  get isOpen() { return Boolean(this.sheet?.isOpen); }

  show(options) {
    this.sheet = new Sheet({ className: 'sing-sheet', subtitle: this.stage.song?.title || '', onClose: () => { this.sheet = null; }, ...options });
    this.sheet.body.innerHTML = this.markup();
    this.bind();
    this.sync();
  }

  close() { this.sheet?.close({ restoreFocus: false }); }
  $(selector) { return this.sheet.body.querySelector(selector); }
  on(selector, type, action) { this.$(selector)?.addEventListener(type, action); }
  put(name, value, hint) {
    const field = this.$(`[data-field="${name}"]`);
    if (field.textContent !== value) field.textContent = value;
    this.$(`[data-hint="${name}"]`).textContent = hint;
  }
  /** Cierra la hoja y hace otra cosa. */
  leaveTo(action) { this.sheet.close(); action(); }
}

export class SingSettingsSheet extends SingSheet {
  open() {
    if (this.isOpen || !this.stage.song) return;
    this.show({ id: 'singSettings', title: 'Ajustes de canto', closeId: 'btnCloseSingSettings', closeLabel: 'Cerrar ajustes', returnFocus: () => this.stage.$('#btnSingSettings') });
  }

  markup() {
    return `
      <div class="song-steps">
        ${stepper({ label: 'Tono', name: 'key', down: ['btnSingKeyDown', 'Bajar un semitono'], up: ['btnSingKeyUp', 'Subir un semitono'], value: 'lblSingKey' })}
        ${stepper({ label: 'Velocidad', name: 'speed', down: ['btnSingSlower', 'Más despacio'], up: ['btnSingFaster', 'Más deprisa'], value: 'lblSingSpeed' })}
      </div>
      <div class="sing-group" data-group="volume">
        ${slider({ id: 'karaokeVolume', label: 'Volumen de la música', value: this.engine.volume })}
        <p class="sing-hint" id="karaokeVolumeHint" hidden>En el iPhone, el volumen de una grabación se cambia con los botones del lateral.</p>
      </div>
      ${segmented('singMargin', 'Margen para dar por buena una nota', MARGINS, vocalCoachEngine.centsTolerance)}
      <div class="tc-switches">
        ${toggleRow('btnToggleVocalComfort', 'Deja sitio a mi voz', 'La banda baja un poco donde suena la voz')}
        ${toggleRow('btnToggleSmartPause', 'Pausa si dejo de cantar', 'Tras unos segundos sin oírte')}
      </div>
      <div class="song-steps sing-single">
        ${stepper({ label: 'Retraso del micrófono', name: 'latency', down: ['btnMicEarlier', 'Menos retraso'], up: ['btnMicLater', 'Más retraso'], value: 'karaokeMicLatency' })}
      </div>
      <p class="sing-hint">Canta con auriculares: por el altavoz, el micrófono oye también la música. Si tus entradas salen tarde aunque entres bien, sube el retraso.</p>
      <div class="song-action-list">${row('btnOpenRangeFinder', 'voice', 'Encontrar mi rango de voz')}</div>`;
  }

  bind() {
    const { engine, stage } = this;
    const { view } = stage;
    const key = step => () => view.setTranspose(view.transposeSemitones + step);
    this.on('#btnSingKeyDown', 'click', key(-1));
    this.on('#btnSingKeyUp', 'click', key(1));
    const speed = step => () => {
      const next = Math.min(SPEEDS[1], Math.max(SPEEDS[0], Math.round((engine.playbackRate + step) / SPEED_STEP) * SPEED_STEP));
      engine.setTempoBpm(engine.baseTempoBpm * next);
      void engine.saveSettings();
    };
    this.on('#btnSingSlower', 'click', speed(-SPEED_STEP));
    this.on('#btnSingFaster', 'click', speed(SPEED_STEP));
    this.on('#karaokeVolume', 'input', event => engine.setVolume(Number(event.currentTarget.value)));
    this.on('#karaokeVolume', 'change', () => void engine.saveSettings());
    this.on('[data-segmented="singMargin"]', 'change', event => {
      if (!vocalCoachEngine.setTolerance(Number(event.target.value))) return;
      vocalCoachEngine.resetSessionStats(); stage.lane?.resetScore();
    });
    this.on('#btnToggleVocalComfort', 'click', () => engine.setVocalComfortMode());
    this.on('#btnToggleSmartPause', 'click', () => stage.setSmartPause(!stage.smartPause));
    const latency = step => () => {
      vocalCoachEngine.inputLatencyMs = Math.max(0, Math.min(500, vocalCoachEngine.inputLatencyMs + step));
      vocalCoachEngine.resetSessionStats();
      this.sync();
    };
    this.on('#btnMicEarlier', 'click', latency(-20));
    this.on('#btnMicLater', 'click', latency(20));
    this.on('#btnOpenRangeFinder', 'click', () => this.leaveTo(() => import('./VocalRangeFinder.js')
      .then(({ VocalRangeFinder }) => VocalRangeFinder.open({ vocalCoachEngine }))
      .catch(() => toast.show('No se ha podido abrir la prueba de rango vocal', 'warning'))));
  }

  sync() {
    if (!this.isOpen) return;
    const { engine } = this;
    const { view } = this.stage;
    const shift = view.transposeSemitones;
    this.put('key', !engine.usesBand ? '—' : view.keyNames().sounding || signed(shift), !engine.usesBand ? 'solo con la banda' : shift ? `${signed(shift)} ${Math.abs(shift) === 1 ? 'semitono' : 'semitonos'}` : 'el de la hoja');
    this.$('#btnSingKeyDown').disabled = !engine.usesBand || shift <= -12;
    this.$('#btnSingKeyUp').disabled = !engine.usesBand || shift >= 12;
    const rate = Math.round(engine.playbackRate * 100);
    this.put('speed', `${rate} %`, rate === 100 ? 'la original' : rate < 100 ? 'más despacio' : 'más deprisa');
    this.$('#btnSingSlower').disabled = rate <= SPEEDS[0] * 100;
    this.$('#btnSingFaster').disabled = rate >= SPEEDS[1] * 100;
    const volume = this.$('#karaokeVolume');
    if (document.activeElement !== volume) volume.value = String(engine.volume);
    const fixed = !engine.usesBand && !canSetVolume();
    volume.closest('label').hidden = fixed;
    this.$('#karaokeVolumeHint').hidden = !fixed;
    this.$('#btnToggleVocalComfort').hidden = !engine.usesBand;
    this.$('#btnToggleVocalComfort').setAttribute('aria-checked', String(engine.vocalComfortMode));
    this.$('#btnToggleSmartPause').setAttribute('aria-checked', String(this.stage.smartPause));
    const late = vocalCoachEngine.inputLatencyMs;
    this.put('latency', `${late} ms`, late ? '' : 'sin corregir');
    this.$('#btnMicEarlier').disabled = late <= 0;
    this.$('#btnMicLater').disabled = late >= 500;
  }
}

export class SingMusicSheet extends SingSheet {
  open() {
    if (this.isOpen || !this.stage.song) return;
    this.references = null;
    this.show({ id: 'singMusic', title: { band: 'La banda', voiceless: 'Original sin voz', karaoke: 'La grabación' }[this.engine.base], closeId: 'btnCloseSingMusic', closeLabel: 'Cerrar', returnFocus: () => this.stage.$('#btnSingMusic') });
  }

  markup() { return this.engine.usesBand ? this.bandMarkup() : this.takeMarkup(); }

  bandMarkup() {
    const { engine } = this;
    this.fits = suggestStyle(engine.song, engine.model);
    const playing = new Set((engine.band?.score?.events || []).map(event => event.ch));
    const channels = BAND_CHANNELS.filter(channel => !playing.size || channel.of.some(name => playing.has(name)));
    return `
      <fieldset class="sing-styles"><legend>Cómo toca</legend>
        ${STYLE_IDS.map(id => `
          <label><input type="radio" name="bandStyle" value="${id}">
            <span><strong>${escapeHTML(BAND_STYLES[id].label)}${id === this.fits ? ' <em>la que le va</em>' : ''}</strong><small>${escapeHTML(BAND_STYLES[id].hint)}</small></span></label>`).join('')}
      </fieldset>
      <div class="sing-group"><h3>Volumen de cada músico</h3>
        ${channels.map(channel => slider({ id: `bandLevel-${channel.id}`, label: channel.label, max: 1.5, step: .05, value: engine.bandLevels[channel.id], data: `data-level="${channel.id}"` })).join('')}
      </div>`;
  }

  takeMarkup() {
    const { engine } = this;
    const { song } = this.stage;
    const own = engine.base === 'voiceless';
    const pack = !own && song.practicePackId;
    const source = /^https:\/\/github\.com\/UltraStar-Deluxe\/songs\//.test(song.referenceInfo?.sourceUrl || '') ? song.referenceInfo.sourceUrl : 'https://github.com/UltraStar-Deluxe/songs';
    return `
      <p class="sing-file" id="singTakeName"></p>
      ${own ? segmented('singGuide', 'Qué suena', [['off', 'Solo la música'], ['on', 'Con la voz']], engine.guide ? 'on' : 'off') : ''}
      ${pack && song.practiceHasInstrumental !== false ? segmented('practiceAudio', 'Qué suena', [['instrumental', 'Solo la música'], ['original', 'Con la voz']], /instrumental/i.test(song.versionId || '') ? 'instrumental' : 'original') : ''}
      ${pack ? `<p class="sing-hint">${song.practiceHasInstrumental === false ? 'Esta grabación trae la voz de quien la canta. ' : ''}<a href="${escapeHTML(source)}" target="_blank" rel="noopener noreferrer">${escapeHTML(song.artist)} · ${escapeHTML(song.referenceInfo?.license || 'licencia en el paquete')}</a></p>` : ''}
      <div class="song-steps sing-single">
        ${stepper({ label: 'La letra entra', name: 'offset', down: ['btnLyricsEarlier', 'Adelantar la letra'], up: ['btnLyricsLater', 'Retrasar la letra'], value: 'karaokeOffset' })}
      </div>
      <div class="song-action-list">
        ${engine.timingFrom !== 'pack' && engine.words.length ? row('btnMarkLyrics', 'metronome', 'Marcar la letra mientras suena') : ''}
        ${engine.timingFrom === 'marks' ? row('btnForgetMarks', 'undo', 'Olvidar mis marcas') : ''}
        ${row(own ? 'btnReplaceOriginal' : 'btnImportKaraokeBacking', 'file', own ? 'Elegir otra grabación' : 'Elegir otro archivo')}
        ${row('btnImportKaraokeLyrics', 'note', 'Poner una letra con tiempos (.lrc)')}
        ${row('btnImportVocalReference', 'chart', 'Poner una melodía para puntuar (UltraStar)')}
        <div id="publicReferenceOptions"></div>
        ${pack ? '' : row('btnRemoveKaraokeBacking', 'trash', 'Borrarla de este dispositivo')}
      </div>
      <p class="sing-hint" id="karaokeTimingNote"></p>`;
  }

  bind() {
    const { engine, stage } = this;
    this.on('.sing-styles', 'change', event => void engine.setBandStyle(event.target.value));
    this.sheet.body.querySelectorAll('[data-level]').forEach(input => input.addEventListener('input', () => engine.setBandLevel(input.dataset.level, Number(input.value))));
    this.on('[data-segmented="practiceAudio"]', 'change', event => this.leaveTo(() => void stage.view.openPracticePack(event.target.value === 'instrumental')));
    this.on('[data-segmented="singGuide"]', 'change', event => void engine.setGuide(event.target.value === 'on').then(() => stage.reload()));
    const offset = step => () => { engine.setOffsetMs(Math.round((engine.offsetMs + step) / 100) * 100); stage.seek(engine.currentTimeMs); void engine.saveSettings(); };
    this.on('#btnLyricsEarlier', 'click', offset(-100));
    this.on('#btnLyricsLater', 'click', offset(100));
    for (const [button, input] of [['btnImportKaraokeBacking', 'karaokeBackingFile'], ['btnReplaceOriginal', 'originalSongFile'], ['btnImportKaraokeLyrics', 'karaokeLyricsFile'], ['btnImportVocalReference', 'vocalReferenceFile']]) this.on(`#${button}`, 'click', () => this.leaveTo(() => stage.pick(input)));
    this.on('#btnMarkLyrics', 'click', () => this.leaveTo(() => void stage.marker.open()));
    this.on('#btnForgetMarks', 'click', () => this.leaveTo(async () => { if (await engine.saveMarks(null)) stage.reload(); }));
    this.on('#btnRemoveKaraokeBacking', 'click', () => this.leaveTo(async () => { if (await engine.removeFile()) { stage.reload(); toast.show('Borrada. Los tiempos de la letra se conservan.'); } }));
    if (!engine.usesBand) void this.findReferences();
  }

  /** Melodías que ha escrito la comunidad para esta canción: sirven si la grabación es la misma. */
  async findReferences() {
    const { song } = this.stage;
    if (song.vocalMelody?.length) return;
    const found = await findPublicVocalReferences(song).catch(() => []);
    const host = this.isOpen && this.$('#publicReferenceOptions');
    if (!host || !found.length) return;
    host.innerHTML = found.map((_, i) => row(`publicReference${i}`, 'wave', `Usar la melodía de la comunidad${found.length > 1 ? ` (${i + 1})` : ''}`)).join('');
    found.forEach((reference, i) => host.querySelector(`#publicReference${i}`).addEventListener('click', () => this.leaveTo(async () => {
      try {
        const file = await loadPublicVocalReference(reference);
        if (this.stage.song !== song || !await this.engine.importReference(file)) return;
        this.stage.reload();
        toast.show('Melodía puesta. Si no cuadra con tu grabación, es de otra versión.', 'success');
      } catch (error) { toast.show(error.message, 'error'); }
    })));
  }

  sync() {
    if (!this.isOpen) return;
    const { engine } = this;
    if (engine.usesBand) {
      const style = engine.currentStyle || this.fits;
      this.sheet.body.querySelectorAll('[name="bandStyle"]').forEach(input => { input.checked = input.value === style; });
      this.sheet.setTitle('La banda', engine.tuning !== null ? `Afinando los instrumentos… ${Math.round(engine.tuning * 100)} %` : this.stage.song?.title || '');
      return;
    }
    this.$('#singTakeName').textContent = engine.take?.name || 'Sin grabación';
    const guide = this.$(`[name="singGuide"][value="${engine.guide ? 'on' : 'off'}"]`);
    if (guide) guide.checked = true;
    const { offsetMs } = engine;
    this.put('offset', offsetMs ? seconds(Math.abs(offsetMs)) : 'A tiempo', offsetMs > 0 ? 'más tarde' : offsetMs < 0 ? 'antes' : '');
    const { song } = this.stage;
    const lyrics = engine.timeline?.timingIsEstimated ? 'La letra avanza por cálculo: márcala o pon un archivo .lrc y va exacta.'
      : engine.timingFrom === 'marks' ? `La letra va como la has marcado${engine.fitted ? ', arrimada a la voz de la grabación' : ''}.`
      : engine.timingFrom === 'net' ? (engine.fitted ? 'La letra es de LRCLIB y está colocada escuchando tu grabación.' : 'La letra y sus tiempos son de LRCLIB: si tu versión es otra, ajústala arriba.')
        : 'La letra lleva sus tiempos.';
    const melody = !engine.notes.length ? 'Sin melodía: se ve tu nota, pero no se puntúa.'
      : engine.melodyIsHeard ? 'Las notas son las que canta la voz original: puede haber alguna mal.'
        : song.referenceInfo?.sourceType === 'community_transcription' ? 'La melodía es de la comunidad: comprueba que sea de la misma versión.' : 'Con melodía: se puntúa nota a nota.';
    this.$('#karaokeTimingNote').textContent = `${lyrics} ${melody}`;
  }
}
