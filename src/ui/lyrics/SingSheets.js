/**
 * @file SingSheets.js
 * @description Todos los ajustes de cantar en una hoja con tres pestañas: la música (tono, velocidad, volumen y cómo
 * toca la banda o qué grabación suena), la letra y las notas, y el micrófono. No guarda nada: lee el motor en
 * `sync()` y le pide los cambios.
 */
import { vocalCoachEngine } from '../../audio/VocalCoachEngine.js';
import { BAND_CHANNELS } from '../../audio/band/BandArranger.js';
import { BAND_STYLES, STYLE_IDS, suggestStyle } from '../../audio/band/BandStyles.js';
import { microphone } from '../../audio/AudioSession.js';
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

const PANELS = [['music', 'Música'], ['lyrics', 'Letra y notas'], ['voice', 'Micrófono']];

export class SingSheet {
  constructor(stage) { this.stage = stage; this.sheet = null; this.panel = 'music'; }
  get engine() { return this.stage.engine; }
  get isOpen() { return Boolean(this.sheet?.isOpen); }

  /** @param {'music'|'lyrics'|'voice'} [panel] la pestaña con la que se abre; si no se dice, la última */
  open(panel = this.panel) {
    if (this.isOpen || !this.stage.song) return;
    this.panel = panel;
    this.sheet = new Sheet({
      id: 'singSettings', className: 'sing-sheet', title: 'Ajustes', subtitle: this.stage.song.title || '', closeId: 'btnCloseSingSettings', closeLabel: 'Cerrar ajustes',
      returnFocus: () => this.stage.$('#btnSingSettings'), onClose: () => { this.sheet = null; },
    });
    this.draw();
  }

  draw() {
    const { body } = this.sheet;
    body.innerHTML = `${segmented('singPanel', 'Qué quieres cambiar', PANELS, this.panel)}<div class="sing-panel">${this[`${this.panel}Markup`]()}</div>`;
    this.on('[data-segmented="singPanel"]', 'change', event => { this.panel = event.target.value; this.draw(); this.$(`[name="singPanel"][value="${this.panel}"]`).focus({ preventScroll: true }); });
    this[`${this.panel}Bind`]();
    body.scrollTop = 0;
    this.sync();
  }

  close() { this.sheet?.close({ restoreFocus: false }); }
  $(selector) { return this.sheet.body.querySelector(selector); }
  on(selector, type, action) { this.$(selector)?.addEventListener(type, action); }
  put(name, value, hint) {
    const field = this.$(`[data-field="${name}"]`); if (!field) return;
    if (field.textContent !== value) field.textContent = value;
    this.$(`[data-hint="${name}"]`).textContent = hint;
  }
  check(selector, on) { this.$(selector)?.setAttribute('aria-checked', String(on)); }
  /** Cierra la hoja y hace otra cosa. */
  leaveTo(action) { this.sheet.close(); action(); }

  // ── Música ────────────────────────────────────────────────────────────────

  musicMarkup() {
    const { engine } = this; const { song } = this.stage; const { usesBand } = engine; const own = engine.base === 'voiceless'; const pack = !own && !usesBand && song.practicePackId;
    return `
      <div class="song-steps ${usesBand ? '' : 'is-one'}">
        ${usesBand ? stepper({ label: 'Tono', name: 'key', down: ['btnSingKeyDown', 'Bajar un semitono'], up: ['btnSingKeyUp', 'Subir un semitono'], value: 'lblSingKey' }) : ''}
        ${stepper({ label: 'Velocidad', name: 'speed', down: ['btnSingSlower', 'Más despacio'], up: ['btnSingFaster', 'Más deprisa'], value: 'lblSingSpeed' })}
      </div>
      ${usesBand || !engine.media ? '' : `<p class="sing-file" id="singTakeName"></p>`}
      ${own && engine.media ? segmented('singGuide', 'Qué suena', [['off', 'Solo la música'], ['on', 'Con la voz']], engine.guide ? 'on' : 'off') : ''}
      ${pack && song.practiceHasInstrumental !== false ? segmented('practiceAudio', 'Qué suena', [['instrumental', 'Solo la música'], ['original', 'Con la voz']], /instrumental/i.test(song.versionId || '') ? 'instrumental' : 'original') : ''}
      <div class="sing-group" data-group="volume">
        ${slider({ id: 'karaokeVolume', label: 'Volumen de la música', value: engine.volume })}
        <p class="sing-hint" id="karaokeVolumeHint" hidden>En el iPhone, el volumen de una grabación se cambia con los botones del lateral.</p>
      </div>
      ${usesBand ? this.bandMarkup() : this.takeMarkup({ own, pack })}`;
  }

  bandMarkup() {
    const { engine } = this; this.fits = suggestStyle(engine.song, engine.model);
    const playing = new Set((engine.band?.score?.events || []).map(event => event.ch)); const channels = BAND_CHANNELS.filter(channel => !playing.size || channel.of.some(name => playing.has(name)));
    return `
      <div class="tc-switches">${toggleRow('btnToggleVocalComfort', 'Deja sitio a mi voz', 'La banda baja un poco donde suena la voz')}</div>
      <details class="sing-more"><summary>Volumen de cada músico</summary>
        ${channels.map(channel => slider({ id: `bandLevel-${channel.id}`, label: channel.label, max: 1.5, step: .05, value: engine.bandLevels[channel.id], data: `data-level="${channel.id}"` })).join('')}
      </details>
      <fieldset class="sing-styles"><legend>Cómo toca la banda</legend>
        ${STYLE_IDS.map(id => `
          <label><input type="radio" name="bandStyle" value="${id}">
            <span><strong>${escapeHTML(BAND_STYLES[id].label)}${id === this.fits ? ' <em>la que le va</em>' : ''}</strong><small>${escapeHTML(BAND_STYLES[id].hint)}</small></span></label>`).join('')}
      </fieldset>`;
  }

  takeMarkup({ own, pack }) {
    const { song } = this.stage; const url = song.referenceInfo?.sourceUrl || ''; const source = /^https:\/\/github\.com\/UltraStar-Deluxe\/songs\//.test(url) ? url : 'https://github.com/UltraStar-Deluxe/songs';
    return `
      ${pack ? `<p class="sing-hint">${song.practiceHasInstrumental === false ? 'Esta grabación trae la voz de quien la canta. ' : ''}<a href="${escapeHTML(source)}" target="_blank" rel="noopener noreferrer">${escapeHTML(song.artist)} · ${escapeHTML(song.referenceInfo?.license || 'licencia en el paquete')}</a></p>` : ''}
      <div class="song-action-list">
        ${row(own ? 'btnReplaceOriginal' : 'btnImportKaraokeBacking', 'file', own ? 'Elegir otra grabación' : 'Elegir otro archivo')}
        ${pack ? '' : row('btnRemoveKaraokeBacking', 'trash', 'Borrarla de este dispositivo')}
      </div>`;
  }

  musicBind() {
    const { engine, stage } = this; const { view } = stage;
    const key = step => () => view.setTranspose(view.transposeSemitones + step);
    this.on('#btnSingKeyDown', 'click', key(-1));
    this.on('#btnSingKeyUp', 'click', key(1));
    const speed = step => () => {
      const next = Math.min(SPEEDS[1], Math.max(SPEEDS[0], Math.round((engine.playbackRate + step) / SPEED_STEP) * SPEED_STEP));
      engine.setTempoBpm(engine.baseTempoBpm * next); stage.practice.usualTempo = engine.tempoBpm;
      void engine.saveSettings();
    };
    this.on('#btnSingSlower', 'click', speed(-SPEED_STEP));
    this.on('#btnSingFaster', 'click', speed(SPEED_STEP));
    this.on('#karaokeVolume', 'input', event => engine.setVolume(Number(event.currentTarget.value)));
    this.on('#karaokeVolume', 'change', () => void engine.saveSettings());
    this.on('#btnToggleVocalComfort', 'click', () => engine.setVocalComfortMode());
    this.on('.sing-styles', 'change', event => void engine.setBandStyle(event.target.value));
    this.sheet.body.querySelectorAll('[data-level]').forEach(input => input.addEventListener('input', () => engine.setBandLevel(input.dataset.level, Number(input.value))));
    this.on('[data-segmented="practiceAudio"]', 'change', event => this.leaveTo(() => void stage.view.openPracticePack(event.target.value === 'instrumental')));
    this.on('[data-segmented="singGuide"]', 'change', event => void engine.setGuide(event.target.value === 'on').then(() => stage.reload()));
    for (const [button, input] of [['btnImportKaraokeBacking', 'karaokeBackingFile'], ['btnReplaceOriginal', 'originalSongFile']]) this.on(`#${button}`, 'click', () => this.leaveTo(() => stage.pick(input)));
    this.on('#btnRemoveKaraokeBacking', 'click', () => this.leaveTo(async () => { if (await engine.removeFile()) { stage.reload(); toast.show('Borrada. Los tiempos de la letra se conservan.'); } }));
  }

  // ── Letra y notas ─────────────────────────────────────────────────────────

  lyricsMarkup() {
    const { engine } = this; const { usesBand } = engine;
    return `
      <div class="song-steps ${usesBand ? 'is-one' : ''}">
        ${stepper({ label: 'Tamaño de la letra', name: 'size', down: ['btnSingFontDown', 'Letra más pequeña'], up: ['btnSingFontUp', 'Letra más grande'], value: 'lblSingFont' })}
        ${usesBand ? '' : stepper({ label: 'La letra entra', name: 'offset', down: ['btnLyricsEarlier', 'Adelantar la letra'], up: ['btnLyricsLater', 'Retrasar la letra'], value: 'karaokeOffset' })}
      </div>
      <div class="tc-switches">${engine.notes.length ? toggleRow('btnToggleGuide', 'Que suene la melodía', 'Un piano la toca por debajo para no perderla') : ''}</div>
      <div class="song-action-list">
        ${!usesBand && engine.media && engine.timingFrom !== 'pack' && engine.words.length ? row('btnMarkLyrics', 'metronome', 'Marcar la letra mientras suena') : ''}
        ${!usesBand && engine.timingFrom === 'marks' ? row('btnForgetMarks', 'undo', 'Olvidar mis marcas') : ''}
        ${usesBand ? '' : row('btnImportKaraokeLyrics', 'note', 'Poner una letra con tiempos (.lrc)')}
        ${row('btnImportVocalReference', 'chart', 'Poner una melodía para puntuar (UltraStar)')}
        <div id="publicReferenceOptions"></div>
      </div>
      <p class="sing-hint" id="karaokeTimingNote"></p>`;
  }

  lyricsBind() {
    const { engine, stage } = this; const { view } = stage;
    this.on('#btnSingFontDown', 'click', () => { view.setFontSizeScale(-10); this.sync(); });
    this.on('#btnSingFontUp', 'click', () => { view.setFontSizeScale(10); this.sync(); });
    const offset = step => () => { engine.setOffsetMs(Math.round((engine.offsetMs + step) / 100) * 100); stage.seek(engine.currentTimeMs); void engine.saveSettings(); };
    this.on('#btnLyricsEarlier', 'click', offset(-100));
    this.on('#btnLyricsLater', 'click', offset(100));
    this.on('#btnToggleGuide', 'click', () => stage.setGuideNotes(!stage.guideNotes));
    this.on('#btnMarkLyrics', 'click', () => this.leaveTo(() => void stage.marker.open()));
    this.on('#btnForgetMarks', 'click', () => this.leaveTo(async () => { if (await engine.saveMarks(null)) stage.reload(); }));
    for (const [button, input] of [['btnImportKaraokeLyrics', 'karaokeLyricsFile'], ['btnImportVocalReference', 'vocalReferenceFile']]) this.on(`#${button}`, 'click', () => this.leaveTo(() => stage.pick(input)));
    if (!engine.usesBand) void this.findReferences();
  }

  /** Melodías que ha escrito la comunidad para esta canción: sirven si la grabación es la misma. */
  async findReferences() {
    const { song } = this.stage;
    if (song.vocalMelody?.length) return;
    const found = await findPublicVocalReferences(song).catch(() => []);
    const host = this.isOpen && this.panel === 'lyrics' && this.$('#publicReferenceOptions');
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

  // ── Micrófono ─────────────────────────────────────────────────────────────

  voiceMarkup() {
    return `
      ${segmented('singMargin', 'Margen para dar por buena una nota', MARGINS, vocalCoachEngine.centsTolerance)}
      <div class="tc-switches">
        ${toggleRow('btnToggleListen', 'Escucharme al cantar', 'El micrófono se enciende con la música y se suelta al parar')}
        ${toggleRow('btnToggleSmartPause', 'Pausa si dejo de cantar', 'Tras unos segundos sin oírte')}
      </div>
      <div class="song-steps sing-single">
        ${stepper({ label: 'Retraso del micrófono', name: 'latency', down: ['btnMicEarlier', 'Menos retraso'], up: ['btnMicLater', 'Más retraso'], value: 'karaokeMicLatency' })}
      </div>
      <p class="sing-hint">Canta con auriculares: por el altavoz, el micrófono oye también la música. Si tus entradas salen tarde aunque entres bien, sube el retraso.</p>
      <div class="song-action-list">${row('btnOpenRangeFinder', 'voice', 'Encontrar mi rango de voz')}${microphone.asksEveryLaunch || microphone.isDenied ? row('btnMicHelp', 'settings', microphone.isDenied ? 'El micrófono está bloqueado: cómo permitirlo' : 'Que el iPhone no lo pregunte cada vez') : ''}</div>`;
  }

  voiceBind() {
    const { stage } = this;
    this.on('[data-segmented="singMargin"]', 'change', event => {
      if (!vocalCoachEngine.setTolerance(Number(event.target.value))) return;
      vocalCoachEngine.resetSessionStats(); stage.lane?.resetScore();
    });
    this.on('#btnToggleListen', 'click', () => { stage.listenAlways(!stage.wantsMic); if (!stage.wantsMic) vocalCoachEngine.stop(); stage.sync(); });
    this.on('#btnToggleSmartPause', 'click', () => stage.setSmartPause(!stage.smartPause));
    const latency = step => () => {
      vocalCoachEngine.inputLatencyMs = Math.max(0, Math.min(500, vocalCoachEngine.inputLatencyMs + step));
      vocalCoachEngine.resetSessionStats();
      this.sync();
    };
    this.on('#btnMicEarlier', 'click', latency(-20));
    this.on('#btnMicLater', 'click', latency(20));
    this.on('#btnMicHelp', 'click', () => this.leaveTo(() => void import('../MicrophoneWelcome.js').then(({ openMicrophoneHelp }) => openMicrophoneHelp())));
    this.on('#btnOpenRangeFinder', 'click', () => this.leaveTo(() => import('./VocalRangeFinder.js')
      .then(({ VocalRangeFinder }) => VocalRangeFinder.open({ vocalCoachEngine }))
      .catch(() => toast.show('No se ha podido abrir la prueba de rango vocal', 'warning'))));
  }

  // ── Lo que se ve ahora ────────────────────────────────────────────────────

  sync() {
    if (!this.isOpen) return;
    const { engine } = this; const { view } = this.stage;
    if (this.panel === 'music') this.musicSync(engine, view);
    else if (this.panel === 'lyrics') this.lyricsSync(engine, view);
    else {
      this.check('#btnToggleListen', this.stage.wantsMic); this.check('#btnToggleSmartPause', this.stage.smartPause);
      const late = vocalCoachEngine.inputLatencyMs; this.put('latency', `${late} ms`, late ? '' : 'sin corregir');
      this.$('#btnMicEarlier').disabled = late <= 0; this.$('#btnMicLater').disabled = late >= 500;
    }
  }

  musicSync(engine, view) {
    const { usesBand } = engine; const shift = view.transposeSemitones;
    if (usesBand !== Boolean(this.$('#btnSingKeyDown'))) { this.draw(); return; }
    if (usesBand) {
      this.put('key', view.keyNames().sounding || signed(shift), shift ? `${signed(shift)} ${Math.abs(shift) === 1 ? 'semitono' : 'semitonos'}` : 'el de la hoja');
      this.$('#btnSingKeyDown').disabled = shift <= -12; this.$('#btnSingKeyUp').disabled = shift >= 12;
      const style = engine.currentStyle || this.fits; this.sheet.body.querySelectorAll('[name="bandStyle"]').forEach(input => { input.checked = input.value === style; });
      this.check('#btnToggleVocalComfort', engine.vocalComfortMode);
    } else {
      const name = this.$('#singTakeName'); if (name) name.textContent = engine.take?.name || 'Sin grabación';
      const guide = this.$(`[name="singGuide"][value="${engine.guide ? 'on' : 'off'}"]`); if (guide) guide.checked = true;
    }
    this.sheet.setTitle('Ajustes', engine.tuning !== null ? `Afinando los instrumentos… ${Math.round(engine.tuning * 100)} %` : this.stage.song?.title || '');
    const rate = Math.round(engine.playbackRate * 100); this.put('speed', `${rate} %`, rate === 100 ? 'la original' : rate < 100 ? 'más despacio' : 'más deprisa');
    this.$('#btnSingSlower').disabled = rate <= SPEEDS[0] * 100; this.$('#btnSingFaster').disabled = rate >= SPEEDS[1] * 100;
    const volume = this.$('#karaokeVolume'); if (document.activeElement !== volume) volume.value = String(engine.volume);
    const fixed = !usesBand && !canSetVolume(); volume.closest('label').hidden = fixed; this.$('#karaokeVolumeHint').hidden = !fixed;
  }

  lyricsSync(engine, view) {
    this.put('size', `${view.fontSizeScale} %`, view.fontSizeScale === 100 ? 'la normal' : '');
    this.$('#btnSingFontDown').disabled = view.fontSizeScale <= 80; this.$('#btnSingFontUp').disabled = view.fontSizeScale >= 180;
    this.check('#btnToggleGuide', this.stage.guideNotes);
    const { offsetMs } = engine; this.put('offset', offsetMs ? seconds(Math.abs(offsetMs)) : 'A tiempo', offsetMs > 0 ? 'más tarde' : offsetMs < 0 ? 'antes' : '');
    const { song } = this.stage; const { usesBand } = engine;
    const lyrics = usesBand ? 'La letra va con los compases de la banda.' : engine.timeline?.timingIsEstimated ? 'La letra avanza por cálculo: márcala o pon un archivo .lrc y va exacta.'
      : engine.timingFrom === 'marks' ? `La letra va como la has marcado${engine.fitted ? ', arrimada a la voz de la grabación' : ''}.`
      : engine.timingFrom === 'net' ? (engine.fitted ? 'La letra es de LRCLIB y está colocada escuchando tu grabación.' : 'La letra y sus tiempos son de LRCLIB: si tu versión es otra, ajústala arriba.')
        : 'La letra lleva sus tiempos.';
    const melody = !engine.notes.length ? 'De esta canción no tenemos la melodía: te digo si afinas y si la nota va con el acorde, pero no se puntúa.'
      : engine.melodyIsHeard ? 'Las notas son las que canta la voz original: puede haber alguna mal.'
        : song.referenceInfo?.sourceType === 'community_transcription' ? 'La melodía es de la comunidad: comprueba que sea de la misma versión.' : 'Con melodía: se puntúa nota a nota.';
    this.$('#karaokeTimingNote').textContent = `${lyrics} ${melody}`;
  }
}
