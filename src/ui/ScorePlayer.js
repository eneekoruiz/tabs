/**
 * @file ScorePlayer.js
 * @description Los mandos de una partitura, abajo, donde las demás canciones tienen los suyos: tocarla, por qué
 * compás va, a qué velocidad y qué pistas se oyen. Lo que se usa menos está en los tres puntos.
 */
import { events } from '../core/EventBus.js';
import { scoreEngine, SPEEDS } from '../score/ScoreEngine.js';
import { smartLooperEngine } from '../audio/SmartLooperEngine.js';
import { findMelody } from '../data/PublicVocalReferences.js';
import { writeSongScore } from '../score/SongScore.js';
import { saveFile } from '../utils/saveFile.js';
import { escapeHTML } from '../utils/sanitize.js';
import { segmented, slider, stepper, toggleRow } from './Controls.js';
import { glyph } from './Glyphs.js';
import { Sheet } from './Sheet.js';
import { toast } from './Toast.js';

const QUICK = [.5, .6, .7, .8, .9, 1];
const percent = value => `${Math.round(value * 100)} %`;
const put = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };

export class ScorePlayer {
  constructor(host, engine = scoreEngine) {
    this.host = typeof host === 'string' ? document.querySelector(host) : host;
    this.engine = engine;
    this.song = null;
    this.unsubs = [
      events.on('score:sounds', part => { if (!this.engine.isReady) this.say(part < 1 ? `Cargando los sonidos, solo la primera vez… ${percent(part)}` : ''); }),
      events.on('score:ready', () => { this.say(''); this.sync(); }),
      events.on('score:loop', () => this.sync()),
      events.on('playback:state', () => this.sync()),
      events.on('playback:time', position => this.move(position)),
      events.on('playback:speedChanged', () => this.sync()),
    ];
  }

  destroy() { this.unsubs.forEach(off => off()); this.hide(); }

  get isShown() { return !this.host.hidden; }

  /** Enseña los mandos y abre la partitura, si no es la que ya está. */
  show(song) {
    if (!this.host.childElementCount) this.render();
    this.host.hidden = false;
    if (this.song !== song) void this.open(song); else this.engine.dress();
    this.sync();
  }

  pause() { if (this.engine.isPlaying) this.engine.pause(); }

  hide() {
    this.host.hidden = true;
    this.pause();
    this.sheet?.close({ restoreFocus: false });
  }

  /** Otra canción: la partitura anterior no se queda sonando ni ocupando memoria. */
  forget() {
    this.hide(); this.song = null;
    smartLooperEngine.toggleLooper(false);
    this.engine.close();
  }

  async open(song) {
    this.song = song;
    const paper = document.getElementById('alphatab');
    paper.querySelector('.score-problem')?.remove();
    this.engine.place(paper, document.getElementById('score-viewport'));
    this.say('Abriendo la partitura…');
    try {
      // Sin archivo, la escribe la app con los acordes de la canción y, si la hay, su melodía.
      const written = song.data ? null : writeSongScore(song, { melody: song.vocalMelody?.length ? song.vocalMelody : (await findMelody(song).catch(() => null))?.notes });
      if (!song.data && !written) throw new Error('Sin acordes no hay partitura.');
      if (this.song !== song) return;
      this.written = written; await this.engine.open(song.data || written.tex, written ? { track: 0, isWritten: true } : undefined);
      if (this.song === song && !this.engine.isReady) this.say('Preparando el sonido…');
    } catch (error) {
      console.warn('[ScorePlayer]', error);
      if (this.song !== song) return;
      this.say('');
      const isOffline = navigator.onLine === false && !globalThis.alphaTab;
      paper.insertAdjacentHTML('afterbegin', `<div class="score-problem empty"><p>${isOffline ? 'El lector de partituras todavía no está en este dispositivo. Ábrela una vez con conexión.' : 'Este archivo no se puede leer. Puede que esté dañado o que sea de un formato que la app no conoce.'}</p></div>`);
    }
    this.sync();
  }

  render() {
    this.host.innerHTML = `
      <section class="score-player" aria-label="Controles de la partitura">
        <p class="score-status" id="scoreStatus" role="status" hidden></p>
        <div class="sing-time score-time">
          <output id="scoreBar">Compás 1</output>
          <input type="range" id="scoreSeek" aria-label="Posición en la partitura" min="0" max="1000" step="1" value="0">
          <span id="scoreBars"></span>
        </div>
        <div class="sing-buttons">
          <button type="button" id="btnScoreStart" class="sing-button">${glyph('restart', 24)}<span>Al inicio</span></button>
          <button type="button" id="btnScoreLoop" class="sing-button" aria-haspopup="dialog">${glyph('loop', 24)}<span>Repetir</span></button>
          <button type="button" id="btnScorePlay" class="sing-play" aria-label="Tocar"></button>
          <button type="button" id="btnScoreSpeed" class="sing-button" aria-haspopup="dialog"><b id="scoreSpeed"></b><span>Velocidad</span></button>
          <button type="button" id="btnScoreTracks" class="sing-button" aria-haspopup="dialog">${glyph('sliders', 24)}<span>Pistas</span></button>
        </div>
      </section>`;
    const on = (id, action) => this.$(id).addEventListener('click', action);
    on('#btnScoreStart', () => { this.engine.seek(0); this.move(); });
    on('#btnScorePlay', () => this.engine.toggle());
    on('#btnScoreLoop', () => events.emit('ui:openTool', 'looper'));
    on('#btnScoreSpeed', () => this.openSpeed());
    on('#btnScoreTracks', () => this.openTracks());
    const seek = this.$('#scoreSeek');
    seek.addEventListener('input', () => { this.isSeeking = true; seek.style.setProperty('--done', `${seek.value / 10}%`); });
    seek.addEventListener('change', () => { this.isSeeking = false; this.engine.seek(seek.value / 1000); this.move(); });
  }

  $(selector) { return this.host.querySelector(selector); }

  say(text) {
    const status = this.$('#scoreStatus'); if (!status) return;
    status.hidden = !text; put(status, text);
  }

  move({ bar, bars, done } = this.engine.position) {
    if (!this.isShown || !this.$('#scoreBar')) return;
    put(this.$('#scoreBar'), `Compás ${bar}`); put(this.$('#scoreBars'), bars ? `de ${bars}` : '');
    if (this.isSeeking) return;
    const seek = this.$('#scoreSeek'); seek.value = String(Math.round(done * 1000)); seek.style.setProperty('--done', `${done * 100}%`);
    seek.setAttribute('aria-valuetext', `Compás ${bar} de ${bars}`);
  }

  sync() {
    if (!this.host.childElementCount) return;
    const { isReady, isPlaying, speed, score } = this.engine; const play = this.$('#btnScorePlay');
    play.disabled = !isReady; play.setAttribute('aria-label', isPlaying ? 'Parar' : 'Tocar');
    const icon = isPlaying ? 'pause' : 'play';
    if (play.dataset.icon !== icon) { play.dataset.icon = icon; play.innerHTML = glyph(icon, 30); }
    for (const id of ['#btnScoreStart', '#btnScoreLoop', '#scoreSeek']) this.$(id).disabled = !isReady;
    this.$('#btnScoreTracks').disabled = !score;
    this.$('#btnScoreLoop').setAttribute('aria-pressed', String(Boolean(this.engine.loop)));
    put(this.$('#scoreSpeed'), percent(speed));
    this.move();
  }

  openSheet(options) {
    this.sheet?.close({ restoreFocus: false });
    const sheet = this.sheet = new Sheet({ ...options, onClose: () => { if (this.sheet === sheet) this.sheet = null; } });
    return sheet;
  }

  openSpeed() {
    const { engine } = this;
    const { body } = this.openSheet({ id: 'scoreSpeedSheet', title: 'Velocidad', subtitle: 'El tono no cambia', returnFocus: () => this.$('#btnScoreSpeed') });
    body.innerHTML = `
      ${stepper({ label: 'De la partitura', name: 'speed', down: ['btnScoreSlower', 'Más despacio'], up: ['btnScoreFaster', 'Más deprisa'], value: 'lblScoreSpeed' })}
      ${segmented('scoreSpeedQuick', 'O directamente', QUICK.map(value => [value, String(value * 100), percent(value)]))}`;
    const show = () => {
      const { speed, score } = engine; const beats = score?.tempo ? Math.round(score.tempo * speed) : 0;
      put(body.querySelector('#lblScoreSpeed'), percent(speed)); put(body.querySelector('[data-hint="speed"]'), beats ? `${beats} pulsaciones por minuto` : '');
      body.querySelectorAll('[name="scoreSpeedQuick"]').forEach(input => { input.checked = Number(input.value) === speed; });
      body.querySelector('#btnScoreSlower').disabled = speed <= SPEEDS.min; body.querySelector('#btnScoreFaster').disabled = speed >= SPEEDS.max;
    };
    const set = speed => { engine.setSpeed(speed); show(); };
    body.querySelector('#btnScoreSlower').addEventListener('click', () => set(engine.speed - SPEEDS.step));
    body.querySelector('#btnScoreFaster').addEventListener('click', () => set(engine.speed + SPEEDS.step));
    body.querySelector('[data-segmented="scoreSpeedQuick"]').addEventListener('change', event => set(Number(event.target.value)));
    show();
  }

  openTracks() {
    const { engine } = this;
    const { body } = this.openSheet({ id: 'scoreTracksSheet', className: 'score-tracks', title: 'Pistas', subtitle: this.written ? `Elige cuál se ve y cuáles se oyen. ${this.written.hasMelody ? 'La melodía la ha escrito la comunidad; el piano y la guitarra son un arreglo de la app.' : 'Es un arreglo de la app con los acordes de la canción.'}` : 'Elige cuál se ve y cuáles se oyen', returnFocus: () => this.$('#btnScoreTracks') });
    body.innerHTML = engine.tracks.map(({ index, name, volume }) => `
      <fieldset class="score-track" data-track="${index}">
        <legend class="sr-only">${escapeHTML(name)}</legend>
        <label class="score-track-name"><input type="radio" name="scoreTrack" value="${index}"><span>${escapeHTML(name)}</span></label>
        <button type="button" class="chip" data-mix="isMuted">Silenciar</button>
        <button type="button" class="chip" data-mix="isSolo">Sola</button>
        ${slider({ id: `scoreVolume${index}`, label: 'Volumen', value: volume })}
      </fieldset>`).join('');
    const show = () => body.querySelectorAll('[data-track]').forEach(row => {
      const track = engine.tracks[row.dataset.track]; const silent = track.isMuted || (!track.isSolo && engine.tracks.some(other => other.isSolo));
      row.classList.toggle('is-silent', silent);
      row.querySelector('[type="radio"]').checked = track.index === engine.track;
      row.querySelectorAll('[data-mix]').forEach(button => button.setAttribute('aria-pressed', String(track[button.dataset.mix])));
      const volume = row.querySelector('[type="range"]'); volume.style.setProperty('--done', `${volume.value * 100}%`);
    });
    const at = event => Number(event.target.closest('[data-track]').dataset.track);
    body.addEventListener('click', event => { const { mix } = event.target.dataset; if (mix) { engine.setMix(at(event), { [mix]: !engine.tracks[at(event)][mix] }); show(); } });
    body.addEventListener('input', event => { if (event.target.type === 'range') { engine.setMix(at(event), { volume: Number(event.target.value) }); show(); } });
    body.addEventListener('change', event => { if (event.target.type === 'radio') { engine.setTrack(at(event)); show(); } });
    show();
  }

  /** Los tres puntos de la canción cuando lo que se ve es la partitura. */
  openMenu(returnFocus) {
    const { engine, song } = this;
    const { body } = this.openSheet({ id: 'scoreMenu', className: 'song-menu', title: song.title, subtitle: song.artist || 'Partitura', returnFocus });
    const row = (id, icon, title, detail = '') => `<button type="button" class="song-action-row" id="${id}">${glyph(icon, 24)}<span><strong>${title}</strong>${detail ? `<small>${detail}</small>` : ''}</span></button>`;
    body.innerHTML = `
      <div class="tc-switches">
        ${toggleRow('btnScoreMetronome', 'Metrónomo', 'Suena con la partitura', engine.hasMetronome)}
        ${toggleRow('btnScoreCountIn', 'Compás de entrada', 'Unos golpes de aviso antes de empezar', engine.hasCountIn)}
      </div>
      <div class="song-action-list">
        ${row('btnScoreTuner', 'tuner', 'Afinador')}
        ${row('btnScoreSetlist', 'list', 'Añadir a un repertorio')}
        ${row('btnScorePrint', 'print', 'Imprimir', 'La pista que estás viendo')}
        ${row('btnScoreMidi', 'midi', 'Guardar como MIDI', 'Todas las pistas, para abrirla en otro programa')}
      </div>`;
    const on = (id, action) => body.querySelector(id).addEventListener('click', action);
    const flip = (event, action) => { const isOn = event.currentTarget.getAttribute('aria-checked') !== 'true'; event.currentTarget.setAttribute('aria-checked', String(isOn)); action(isOn); };
    const leave = action => () => { this.sheet?.close(); action(); };
    on('#btnScoreMetronome', event => flip(event, isOn => engine.setMetronome(isOn)));
    on('#btnScoreCountIn', event => flip(event, isOn => engine.setCountIn(isOn)));
    on('#btnScoreTuner', leave(() => events.emit('ui:openTool', 'tuner')));
    on('#btnScoreSetlist', leave(() => events.emit('setlist:add', song)));
    on('#btnScorePrint', leave(() => void engine.print(song).catch(error => { console.warn('[ScorePlayer]', error); toast.show('No se ha podido preparar la partitura para imprimir', 'error'); })));
    on('#btnScoreMidi', leave(() => void this.saveMidi()));
    for (const id of ['#btnScorePrint', '#btnScoreMidi']) body.querySelector(id).disabled = !engine.score;
  }

  async saveMidi() {
    try {
      if (await saveFile(this.engine.toMidi(), `${this.song.title}.mid`)) toast.show('MIDI guardado', 'success');
    } catch (error) {
      console.warn('[ScorePlayer]', error);
      toast.show('No se ha podido crear el MIDI', 'error');
    }
  }
}

export default ScorePlayer;
