/**
 * @file LearnTool.js
 * @description Aprender: qué pieza, con qué instrumento y con qué dificultad. De cualquier canción sale una clase de
 * piano, de guitarra, de ukelele y de canto; además hay lecciones de piano y se pueden abrir archivos propios. Al
 * elegir una se abre su ficha y, desde ella, la pantalla de la clase. Cantar se aprende en la pantalla de cantar.
 */
import { songs } from '../../data/SongSearch.js';
import { findPublicVocalReferences, loadPublicVocalReference } from '../../data/PublicVocalReferences.js';
import { bringLyrics } from '../../data/MissingLyrics.js';
import { parseVocalReference } from '../../audio/VocalReference.js';
import { readMidi } from '../../audio/midi/MidiFile.js';
import { measuredModel } from '../../playalong/SongTiming.js';
import { LEVELS, PIANO_LESSONS } from '../../learn/Lessons.js';
import { fromChords, fromLesson, fromMelody, fromMidi, fromStrums, simplify } from '../../learn/Piece.js';
import { progressOf, recentPieces } from '../../learn/Progress.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { segmented, toggleRow } from '../Controls.js';
import { glyph } from '../Glyphs.js';
import { openSong, songAndPage } from '../OpenSong.js';
import { LearnStage } from '../learn/LearnStage.js';
import { sungId } from '../lyrics/PhrasePractice.js';

const INPUT_KEY = 'piano_input'; const HEADPHONES_KEY = 'learn_headphones'; const WITH_KEY = 'learn_with'; const TYPING_MS = 120;
const FILES = '.mid,.midi,.kar,.xml,.musicxml,.mxl,.gp,.gp3,.gp4,.gp5,.gpx';
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* dura lo que la visita */ } };

const WITH = [['piano', 'Piano'], ['guitar', 'Guitarra'], ['ukulele', 'Ukelele'], ['voice', 'Cantar']];
const ICONS = { piano: 'keyboard', guitar: 'chord', ukulele: 'chord', voice: 'voice' };
const LEVEL_NAMES = { easy: 'Fácil', normal: 'Normal', hard: 'Difícil', melody: 'Melodía' };
const ABOUT = {
  piano: { easy: 'Una mano y acordes de tres notas.', normal: 'El bajo con la izquierda y los acordes con la derecha.', hard: 'La izquierda en arpegio y la derecha con ritmo.', melody: 'Lo que canta la voz, nota a nota.' },
  strings: { easy: 'Acordes sencillos, un golpe por compás.', normal: 'Los acordes de la canción, con sus cambios.', hard: 'Con el rasgueo entero.' },
  voice: { melody: 'Suena una frase, la cantas y te digo cómo ha ido: si vas alto, bajo o tarde. Luego, la siguiente.', chords: 'La melodía de esta canción no la tenemos escrita. La banda toca cada frase, la cantas encima y te digo si encaja con los acordes.' },
};
const MIC = { piano: 'Mi piano', guitar: 'Mi guitarra', ukulele: 'Mi ukelele' };
const NOTES = { touch: 'Para probar vale, pero con el instrumento se aprende de verdad.', mic: 'Pon el móvil cerca del instrumento. Lo que oye se analiza aquí y no se envía a ningún sitio.', midi: 'Con el teclado enchufado por USB. Es la forma más precisa.' };

/** Las de los archivos abiertos: duran lo que la visita. */
const files = new Map();

export class LearnTool {
  open(host, { place = { tool: 'learn' }, go = () => {} } = {}) {
    this.host = host; this.go = go; this.turn = (this.turn || 0) + 1; this.made = new Map();
    this.names = read('app_notation') === 'anglo' ? 'anglo' : 'latin'; this.headphones = read(HEADPHONES_KEY) === 'true';
    this.input = ['touch', 'mic', 'midi'].includes(read(INPUT_KEY)) ? read(INPUT_KEY) : 'mic';
    host.onclick = event => this.clicked(event); host.onchange = event => this.changed(event.target); host.oninput = event => { if (event.target.id === 'pianoSearch') this.typed(event.target.value); };
    if (place.lesson || place.song || place.file) void this.openPiece(place); else this.renderHome();
  }

  close() { this.turn += 1; clearTimeout(this.typing); this.stage?.close(); this.stage = null; if (this.host) this.host.onclick = this.host.onchange = this.host.oninput = null; }

  renderHome() {
    const recent = recentPieces(4); const row = ({ attributes, icon, title, about, end = '' }) => `<button type="button" class="way" ${attributes}>${glyph(icon, 24)}<span><strong>${escapeHTML(title)}</strong><small>${escapeHTML(about)}</small></span>${end || glyph('next', 20)}</button>`;
    const end = saved => (saved?.total ? `<span class="way-end">${saved.done === saved.total ? 'Aprendida' : `${saved.done} de ${saved.total}`}</span>` : '');
    this.recent = recent;
    this.host.innerHTML = `
      <div class="piano-home">
        <label class="piano-search">${glyph('search', 20)}<span class="sr-only">Buscar una canción para aprenderla</span><input type="search" id="pianoSearch" placeholder="¿Qué canción quieres aprender?" autocomplete="off" enterkeyhint="search"></label>
        <div id="pianoFound" aria-live="polite"></div>
        <p class="piano-intro">Con el piano, la guitarra, el ukelele o la voz. Vamos por frases y despacio; según te salga, el profesor acelera o te pone un ejercicio con lo que se atasca.</p>
        ${recent.length ? `<section class="tool-group"><h2>Seguir</h2>${recent.map((piece, i) => row({ attributes: `data-recent="${i}"`, icon: ICONS[piece.kind] || 'keyboard', title: piece.title, about: [WITH.find(([id]) => id === piece.kind)?.[1], piece.artist].filter(Boolean).join(' · '), end: end(piece) })).join('')}</section>` : ''}
        <section class="tool-group"><h2>Tus archivos</h2>
          ${row({ attributes: 'data-file', icon: 'file', title: 'Abrir un archivo para piano', about: 'MIDI, MusicXML o Guitar Pro' })}
          <input type="file" id="pianoFile" accept="${FILES}" aria-label="Archivo MIDI, MusicXML o Guitar Pro" hidden>
          <p class="field-note" id="pianoProblem" role="alert"></p>
        </section>
        ${Object.entries(LEVELS).map(([level, name]) => `<section class="tool-group"><h2>Piano: ${name.toLowerCase()}</h2>${PIANO_LESSONS.filter(lesson => lesson.level === Number(level)).map(lesson => row({ attributes: `data-lesson="${lesson.id}"`, icon: 'note', title: lesson.title, about: lesson.about, end: end(progressOf(`lesson:${lesson.id}`)) })).join('')}</section>`).join('')}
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
      box.innerHTML = this.found.length ? this.found.map((song, i) => `<button type="button" class="way is-short" data-song="${i}">${glyph('note', 22)}<span><strong>${escapeHTML(song.title)}</strong><small>${escapeHTML(song.artist || '')}</small></span>${glyph('next', 20)}</button>`).join('') : '<p class="field-note">No hay ninguna con acordes que se llame así.</p>';
    }, TYPING_MS);
  }

  clicked(event) {
    const button = event.target.closest('button'); if (!button) return; const { lesson, recent, song, mode } = button.dataset;
    if (lesson) this.go({ lesson });
    if (recent) this.go(this.recent[recent].place);
    if (song) { const { id, title, artist = '' } = this.found[song]; this.go({ song: { id, title, artist } }); }
    if ('file' in button.dataset) this.host.querySelector('#pianoFile').click();
    if (button.id === 'learnHeadphones') { this.headphones = !this.headphones; button.setAttribute('aria-checked', String(this.headphones)); write(HEADPHONES_KEY, this.headphones); }
    if (button.dataset.sing) void openSong({ ...this.place.song, recovery: { performanceMode: 'sing', byPhrases: button.dataset.sing === 'phrases' } });
    if (mode) this.play(mode);
  }

  changed(field) {
    if (field.name === 'learnWith') { this.with = field.value; write(WITH_KEY, field.value); this.choose(); }
    if (field.name === 'learnLevel') { this.level = field.value; this.choose(); }
    if (field.name === 'pianoInput') { this.input = field.value; write(INPUT_KEY, field.value); this.choose(); }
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
    } catch (error) { console.warn('[Aprender]', error); if (turn === this.turn) problem.textContent = `«${file.name}» no se puede leer o no tiene notas de piano.`; }
  }

  async openPiece(place) {
    const { turn } = this; this.place = place;
    this.host.innerHTML = '<p class="boot-note" role="status">Preparando la clase…</p>';
    try {
      if (place.song) this.source = await this.fromSong(place.song);
      else {
        const piece = place.lesson ? fromLesson(PIANO_LESSONS.find(lesson => lesson.id === place.lesson)) : files.get(place.file);
        if (!piece) { this.failed('Vuelve a abrir el archivo desde «Aprender»: no se queda guardado.'); return; }
        const easy = simplify(piece);
        this.source = { ways: { piano: easy.notes.length < piece.notes.length * .9 ? ['easy', 'normal'] : ['normal'] }, make: (_, level) => (level === 'easy' ? easy : piece) };
      }
      if (turn !== this.turn) return;
      const ways = Object.keys(this.source.ways); if (!ways.length) { this.failed('De esta canción solo tenemos la letra: no hay acordes ni melodía con que preparar la clase.'); return; }
      const wanted = place.with || read(WITH_KEY) || read('app_instrument'); this.with = ways.includes(wanted) ? wanted : ways[0]; this.level = place.level || 'normal';
      this.choose();
    } catch (error) {
      console.error('[Aprender]', error); if (turn === this.turn) this.failed(navigator.onLine === false ? 'Esta canción todavía no está en el dispositivo. Ábrela cuando tengas conexión.' : 'No se ha podido preparar la clase.');
    }
  }

  failed(text) { this.host.innerHTML = `<div class="empty" role="alert"><p>${escapeHTML(text)}</p></div>`; }

  /** Lo que se puede aprender de una canción: con sus acordes, todo; la melodía, si se conoce nota a nota. */
  async fromSong(target) {
    const [{ song, page }, melodies] = await Promise.all([songAndPage(target), findPublicVocalReferences(target).catch(() => [])]); let model = null; let melody = null;
    // La letra ayuda a no perderse: si falta se pide, y la próxima vez ya estará.
    if (song && page) void bringLyrics(song, page);
    if (song?.lyricsChords) { const made = measuredModel(song); if (made.bars.some(bar => bar.slots.some(({ chord }) => chord))) model = made; }
    if (model) try { fromChords(song, model, 'easy'); } catch { model = null; }
    if (melodies[0]) try { melody = { id: melodies[0].id, title: target.title, artist: target.artist, notes: parseVocalReference(await (await loadPublicVocalReference(melodies[0])).text()).vocalMelody }; } catch (error) { console.warn('[Aprender] Sin melodía:', error); }
    const ways = {
      ...(model || melody ? { piano: [...(model ? ['easy', 'normal', 'hard'] : []), ...(melody ? ['melody'] : [])] } : {}),
      ...(model ? { guitar: ['easy', 'normal', 'hard'], ukulele: ['easy', 'normal', 'hard'] } : {}),
      ...(model || melody ? { voice: [] } : {}),
    };
    return {
      ways, hasMelody: Boolean(melody), isSong: true,
      make: (instrument, level) => {
        if (instrument === 'piano') return level === 'melody' ? fromMelody(melody) : fromChords(song, model, level);
        return fromStrums(song, model, instrument, level);
      },
    };
  }

  /** Prepara la pieza de lo que se ha elegido y pinta su ficha. */
  choose() {
    if (this.with === 'voice') { this.showVoice(); return; }
    const levels = this.source.ways[this.with]; const level = levels.includes(this.level) ? this.level : levels.includes('normal') ? 'normal' : levels[0]; const key = `${this.with}:${level}`;
    if (!this.made.has(key)) this.made.set(key, this.source.make(this.with, level));
    const focused = document.activeElement?.name; this.showPiece(this.made.get(key), level);
    if (focused) this.host.querySelector(`input[name="${CSS.escape(focused)}"]:checked`)?.focus({ preventScroll: true });
  }

  /** Con qué se aprende: lo que permite cada canción. */
  get instruments() { return WITH.filter(([id]) => this.source.ways[id]); }

  /** Cantar se aprende en la misma pantalla en que se canta. */
  showVoice() {
    const { title, artist = '' } = this.place.song; const saved = progressOf(sungId({ title, artist })); const focused = document.activeElement?.name;
    this.host.innerHTML = `
      <div class="piano-piece">
        <h2>${escapeHTML(title)}</h2><p>${escapeHTML(artist)}</p>
        ${saved?.total ? `<p class="piano-saved">Te sabes ${saved.done} de ${saved.total} frases</p>` : ''}
        ${this.instruments.length > 1 ? segmented('learnWith', 'Con qué', this.instruments, this.with) : ''}
        <p class="field-note">${ABOUT.voice[this.source.hasMelody ? 'melody' : 'chords']}</p>
        <button type="button" class="tc-button is-primary piano-learn" data-sing="phrases">${saved?.done && saved.done < saved.total ? 'Seguir frase a frase' : 'Aprenderla frase a frase'}</button>
        <div class="piano-buttons"><button type="button" class="tc-button" data-sing="whole">Cantarla entera</button></div>
      </div>`;
    if (focused) this.host.querySelector(`input[name="${CSS.escape(focused)}"]:checked`)?.focus({ preventScroll: true });
  }

  showPiece(piece, level) {
    this.piece = piece; this.shownLevel = level; const { ways, isSong } = this.source; const { instruments } = this; const levels = ways[this.with];
    const saved = progressOf(piece.id); const seconds = String(Math.round(piece.length % 60)).padStart(2, '0'); const isStrings = this.with === 'guitar' || this.with === 'ukulele';
    const facts = [`${piece.phrases.length} ${piece.phrases.length === 1 ? 'frase' : 'frases'}`, `${Math.floor(piece.length / 60)}:${seconds}`, piece.capo ? `cejilla en el ${piece.capo}` : ''];
    const inputs = [['mic', MIC[this.with], `${MIC[this.with]}, por el micrófono`], ...(navigator.requestMIDIAccess && !isStrings ? [['midi', 'Teclado USB', 'Teclado MIDI']] : []), ['touch', isStrings ? 'Tocando aquí' : 'La pantalla']];
    this.chosen = inputs.some(([id]) => id === this.input) ? this.input : 'mic';
    const chords = piece.chords?.slice(0, 8).map(({ shape }) => shape).join(' · ');
    this.host.innerHTML = `
      <div class="piano-piece">
        <h2>${escapeHTML(piece.title)}</h2><p>${escapeHTML([piece.artist, ...facts].filter(Boolean).join(' · '))}</p>
        ${saved?.total ? `<p class="piano-saved">Te sabes ${saved.done} de ${saved.total} frases</p>` : ''}
        ${instruments.length > 1 ? segmented('learnWith', 'Con qué', instruments, this.with) : ''}
        ${levels.length > 1 ? segmented('learnLevel', 'Dificultad', levels.map(id => [id, LEVEL_NAMES[id]]), level) : ''}
        ${isSong ? `<p class="field-note">${ABOUT[isStrings ? 'strings' : this.with][level]}${chords ? ` ${escapeHTML(chords)}${piece.chords.length > 8 ? '…' : ''}` : ''}</p>` : ''}
        ${segmented('pianoInput', 'Dónde tocas', inputs, this.chosen)}<p class="field-note" id="pianoInputNote">${NOTES[this.chosen]}</p>
        ${this.chosen === 'mic' && (isSong || piece.hands.length > 1) ? toggleRow('learnHeadphones', 'Llevo auriculares', 'Así suena el acompañamiento sin que el micrófono lo oiga', this.headphones) : ''}
        <button type="button" class="tc-button is-primary piano-learn" data-mode="coach">${saved?.done ? 'Seguir con el profesor' : 'Aprenderla con el profesor'}</button>
        <div class="piano-buttons"><button type="button" class="tc-button" data-mode="free">Tocar a mi aire</button><button type="button" class="tc-button" data-mode="listen">Escucharla</button></div>
      </div>`;
  }

  play(mode) {
    const { piece, shownLevel } = this; const place = this.place.file ? null : { ...this.place, with: this.with, level: shownLevel };
    this.stage?.close();
    this.stage = new LearnStage(piece, { mode, input: this.chosen, headphones: this.headphones, place, names: this.names, onClose: () => { this.stage = null; this.showPiece(piece, shownLevel); this.host.querySelector(`[data-mode="${mode}"]`)?.focus({ preventScroll: true }); } });
  }
}

export const tool = new LearnTool();
