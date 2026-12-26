/**
 * @file PianoTool.js
 * @description Aprender piano: qué pieza se toca. Las lecciones de la app, los acordes o la melodía de cualquier
 * canción, o un archivo propio. Al elegir una se abre su ficha y, desde ella, la pantalla de tocar.
 */
import { songs } from '../../data/SongSearch.js';
import { findPublicVocalReferences, loadPublicVocalReference } from '../../data/PublicVocalReferences.js';
import { parseVocalReference } from '../../audio/VocalReference.js';
import { readMidi } from '../../audio/midi/MidiFile.js';
import { measuredModel } from '../../playalong/SongTiming.js';
import { LEVELS, PIANO_LESSONS } from '../../piano/PianoLessons.js';
import { fromChords, fromLesson, fromMelody, fromMidi, fromNotes } from '../../piano/PianoPiece.js';
import { progressOf, recentPieces } from '../../piano/PianoProgress.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { segmented } from '../Controls.js';
import { glyph } from '../Glyphs.js';
import { savedSong } from '../OpenSong.js';
import { PianoStage } from '../piano/PianoStage.js';

const INPUT_KEY = 'piano_input'; const TYPING_MS = 120;
const FILES = '.mid,.midi,.kar,.xml,.musicxml,.mxl,.gp,.gp3,.gp4,.gp5,.gpx';
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const NOTES = { touch: 'Para probar vale, pero con un piano o un teclado se aprende de verdad.', mic: 'Pon el móvil encima del piano o al lado. Lo que oye se analiza aquí y no se envía a ningún sitio.', midi: 'Con el teclado enchufado por USB. Es la forma más precisa.' };

/** Las de los archivos abiertos: duran lo que la visita. */
const files = new Map();

export class PianoTool {
  open(host, { place = { tool: 'piano' }, go = () => {} } = {}) {
    this.host = host; this.go = go; this.turn = (this.turn || 0) + 1;
    this.names = read('app_notation') === 'anglo' ? 'anglo' : 'latin';
    this.input = ['touch', 'mic', 'midi'].includes(read(INPUT_KEY)) && (read(INPUT_KEY) !== 'midi' || navigator.requestMIDIAccess) ? read(INPUT_KEY) : 'mic';
    host.onclick = event => this.clicked(event); host.onchange = event => this.changed(event.target); host.oninput = event => { if (event.target.id === 'pianoSearch') this.typed(event.target.value); };
    if (place.lesson || place.song || place.file) void this.openPiece(place); else this.renderHome();
  }

  close() { this.turn += 1; clearTimeout(this.typing); this.stage?.close(); this.stage = null; if (this.host) this.host.onclick = this.host.onchange = this.host.oninput = null; }

  renderHome() {
    const recent = recentPieces(); const row = ({ attributes, icon, title, about, end = '' }) => `<button type="button" class="way" ${attributes}>${glyph(icon, 24)}<span><strong>${escapeHTML(title)}</strong><small>${escapeHTML(about)}</small></span>${end || glyph('next', 20)}</button>`;
    const end = saved => (saved?.total ? `<span class="way-end">${saved.done === saved.total ? 'Aprendida' : `${saved.done} de ${saved.total}`}</span>` : '');
    this.recent = recent;
    this.host.innerHTML = `
      <div class="piano-home">
        <p class="piano-intro">Elige una pieza. Empezamos por una frase, despacio y con una mano; según cómo la toques, el profesor baja el ritmo, la acelera o te pone un ejercicio con lo que se atasca.</p>
        ${recent.length ? `<section class="tool-group"><h2>Seguir</h2>${recent.map((piece, i) => row({ attributes: `data-recent="${i}"`, icon: 'keyboard', title: piece.title, about: piece.artist || 'Tu archivo', end: end(piece) })).join('')}</section>` : ''}
        <section class="tool-group"><h2>Con tus canciones</h2>
          <label class="piano-search">${glyph('search', 20)}<span class="sr-only">Buscar una canción para tocarla al piano</span><input type="search" id="pianoSearch" placeholder="Busca una canción" autocomplete="off" enterkeyhint="search"></label>
          <div id="pianoFound" aria-live="polite"></div>
          ${row({ attributes: 'data-file', icon: 'file', title: 'Abrir un archivo', about: 'MIDI, MusicXML o Guitar Pro' })}
          <input type="file" id="pianoFile" accept="${FILES}" aria-label="Archivo MIDI, MusicXML o Guitar Pro" hidden>
          <p class="field-note" id="pianoProblem" role="alert"></p>
        </section>
        ${Object.entries(LEVELS).map(([level, name]) => `<section class="tool-group"><h2>${name}</h2>${PIANO_LESSONS.filter(lesson => lesson.level === Number(level)).map(lesson => row({ attributes: `data-lesson="${lesson.id}"`, icon: 'note', title: lesson.title, about: lesson.about, end: end(progressOf(`lesson:${lesson.id}`)) })).join('')}</section>`).join('')}
      </div>`;
  }

  typed(query) {
    clearTimeout(this.typing);
    this.typing = setTimeout(async () => {
      const turn = this.turn; const box = this.host.querySelector('#pianoFound');
      if (!query.trim()) { box.innerHTML = ''; return; }
      try { await songs.open(); } catch { if (turn === this.turn) box.innerHTML = '<p class="field-note">No se ha podido abrir el cancionero. Prueba con conexión.</p>'; return; }
      if (turn !== this.turn || this.host.querySelector('#pianoSearch')?.value !== query) return;
      this.found = songs.search({ query, chords: true, limit: 6 }).songs;
      box.innerHTML = this.found.length ? this.found.map((song, i) => `<button type="button" class="way is-short" data-song="${i}">${glyph('keyboard', 22)}<span><strong>${escapeHTML(song.title)}</strong><small>${escapeHTML(song.artist || '')}</small></span>${glyph('next', 20)}</button>`).join('') : '<p class="field-note">No hay ninguna con acordes que se llame así.</p>';
    }, TYPING_MS);
  }

  clicked(event) {
    const button = event.target.closest('button'); if (!button) return; const { lesson, recent, song, mode } = button.dataset;
    if (lesson) this.go({ lesson });
    if (recent) this.go(this.recent[recent].place);
    if (song) { const { id, title, artist = '' } = this.found[song]; this.go({ song: { id, title, artist } }); }
    if ('file' in button.dataset) this.host.querySelector('#pianoFile').click();
    if (mode) this.play(mode);
  }

  changed(field) {
    if (field.name === 'pianoInput') { this.input = field.value; try { localStorage.setItem(INPUT_KEY, field.value); } catch { /* dura lo que la visita */ } this.host.querySelector('#pianoInputNote').textContent = NOTES[field.value]; }
    if (field.name === 'pianoPart') this.showPiece(this.parts[field.value].piece, field.value);
    if (field.id === 'pianoFile' && field.files?.[0]) void this.openFile(field.files[0]).finally(() => { field.value = ''; });
  }

  async openFile(file) {
    const { turn } = this; const problem = this.host.querySelector('#pianoProblem'); problem.textContent = '';
    try {
      const { isScoreFile, readFileName } = await import('../../score/ScoreFiles.js'); let data = await file.arrayBuffer(); let { title, artist } = readFileName(file.name);
      if (isScoreFile(file)) {
        const { midiOf, readScore } = await import('../../score/ScoreEngine.js'); const score = await readScore(data);
        title = score.title?.trim() || title; artist = score.artist?.trim() || artist; data = midiOf(score);
      }
      const piece = fromMidi(readMidi(data), { title, artist }); if (turn !== this.turn) return;
      files.set(piece.id, piece); this.go({ file: piece.id });
    } catch (error) { console.warn('[Piano]', error); if (turn === this.turn) problem.textContent = `«${file.name}» no se puede leer o no tiene notas de piano.`; }
  }

  async openPiece(place) {
    const { turn } = this; this.place = place;
    this.host.innerHTML = '<p class="boot-note" role="status">Preparando la pieza…</p>';
    try {
      this.parts = {};
      if (place.lesson) this.parts.lesson = { piece: fromLesson(PIANO_LESSONS.find(lesson => lesson.id === place.lesson)) };
      else if (place.file) { const piece = files.get(place.file); if (!piece) { this.failed('Vuelve a abrir el archivo desde «Aprender piano»: no se queda guardado.'); return; } this.parts.file = { piece }; } else Object.assign(this.parts, await this.partsOf(place.song));
      if (turn !== this.turn) return;
      const [first] = Object.keys(this.parts); if (!first) { this.failed('De esta canción no hay acordes ni melodía que tocar.'); return; }
      this.showPiece(this.parts[first].piece, first);
    } catch (error) {
      console.error('[Piano]', error); if (turn === this.turn) this.failed(navigator.onLine === false ? 'Esta canción todavía no está en el dispositivo. Ábrela cuando tengas conexión.' : 'No se ha podido preparar la pieza.');
    }
  }

  failed(text) { this.host.innerHTML = `<div class="empty" role="alert"><p>${escapeHTML(text)}</p></div>`; }

  /** De una canción se toca primero su versión nota a nota si la trae; si no, su partitura guardada, sus acordes a dos manos y su melodía si se conoce. */
  async partsOf(target) {
    const [song, melodies] = await Promise.all([savedSong(target), findPublicVocalReferences(target).catch(() => [])]); const parts = {};
    if (song?.pianoPiece?.right || song?.pianoPiece?.left) try { parts.notes = { name: 'La versión nota a nota', piece: fromNotes(song) }; } catch (error) { console.warn('[Piano] Sin notas:', error); }
    if (song?.data) try {
      const { isScoreFile } = await import('../../score/ScoreFiles.js');
      let data = song.data instanceof Blob ? await song.data.arrayBuffer()
        : ArrayBuffer.isView(song.data) ? song.data.buffer.slice(song.data.byteOffset, song.data.byteOffset + song.data.byteLength) : song.data;
      if (isScoreFile({ name: song.fileName || '' })) { const { midiOf, readScore } = await import('../../score/ScoreEngine.js'); data = midiOf(await readScore(data)); }
      parts.score = { name: 'La partitura', piece: fromMidi(readMidi(data), { title: song.title, artist: song.artist || '' }) };
    } catch (error) { console.warn('[Piano] Sin partitura:', error); }
    if (song?.lyricsChords) { const model = measuredModel(song); if (model.bars.some(bar => bar.slots.length)) try { parts.chords = { name: 'Los acordes', piece: fromChords(song, model) }; } catch (error) { console.warn('[Piano] Sin acordes:', error); } }
    if (melodies[0]) try {
      const { vocalMelody } = parseVocalReference(await (await loadPublicVocalReference(melodies[0])).text());
      parts.melody = { name: 'La melodía', piece: fromMelody({ id: melodies[0].id, title: target.title, artist: target.artist, notes: vocalMelody }) };
    } catch (error) { console.warn('[Piano] Sin melodía:', error); }
    return parts;
  }

  showPiece(piece, part) {
    this.piece = piece; const saved = progressOf(piece.id); const options = Object.entries(this.parts); const minutes = Math.floor(piece.length / 60); const seconds = String(Math.round(piece.length % 60)).padStart(2, '0');
    const facts = [piece.hands.length > 1 ? 'Dos manos' : 'Una mano', `${piece.phrases.length} ${piece.phrases.length === 1 ? 'frase' : 'frases'}`, `${minutes}:${seconds}`];
    const inputs = [['mic', 'Mi piano', 'Mi piano, por el micrófono'], ...(navigator.requestMIDIAccess ? [['midi', 'Teclado USB', 'Teclado MIDI']] : []), ['touch', 'La pantalla']];
    this.host.innerHTML = `
      <div class="piano-piece">
        <h2>${escapeHTML(piece.title)}</h2><p>${escapeHTML([piece.artist, ...facts].filter(Boolean).join(' · '))}</p>
        ${saved?.total ? `<p class="piano-saved">Te sabes ${saved.done} de ${saved.total} frases</p>` : ''}
        ${piece.sourceUrl ? `<p><a href="${escapeHTML(piece.sourceUrl)}" target="_blank" rel="noopener noreferrer">Ver el vídeo del que salió esta versión</a></p>` : ''}
        ${options.length > 1 ? segmented('pianoPart', 'Qué tocas', options.map(([id, { name }]) => [id, name]), part) : ''}
        ${segmented('pianoInput', 'Con qué tocas', inputs, this.input)}
        <p class="field-note" id="pianoInputNote">${NOTES[this.input]}</p>
        <button type="button" class="tc-button is-primary piano-learn" data-mode="coach">${saved?.done ? 'Seguir con el profesor' : 'Aprenderla con el profesor'}</button>
        <div class="piano-buttons"><button type="button" class="tc-button" data-mode="free">Tocar a mi aire</button><button type="button" class="tc-button" data-mode="listen">Escucharla</button></div>
      </div>`;
  }

  play(mode) {
    const { place, piece } = this; const part = Object.entries(this.parts).find(([, option]) => option.piece === piece)?.[0];
    this.stage?.close();
    this.stage = new PianoStage(piece, { mode, input: this.input, place: place.file ? null : place, names: this.names, onClose: () => { this.stage = null; this.showPiece(piece, part); this.host.querySelector(`[data-mode="${mode}"]`)?.focus({ preventScroll: true }); } });
  }
}

export const tool = new PianoTool();
