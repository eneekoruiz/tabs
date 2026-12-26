/**
 * @file GuitarTool.js
 * @description Aprender guitarra: la tablatura nota a nota de una canción guardada, paso a paso y a
 * ritmo, con el enlace al vídeo del que salió si lo tiene. Sin tablatura, se buscan canciones con
 * acordes y se abre su ficha, donde el Play Along enseña la progresión.
 */
import { songs } from '../../data/SongSearch.js';
import { fromTab } from '../../guitar/GuitarPiece.js';
import { pianoSound } from '../../piano/PianoSound.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { glyph } from '../Glyphs.js';
import { savedSong } from '../OpenSong.js';

export class GuitarTool {
  open(host, { place = { tool: 'guitar' }, go = () => {} } = {}) {
    this.host = host; this.go = go; this.turn = (this.turn || 0) + 1;
    host.onclick = event => this.clicked(event);
    host.oninput = event => { if (event.target.id === 'guitarSearch') this.typed(event.target.value); };
    if (place.song) void this.openPiece(place.song); else this.renderHome();
  }

  close() { this.turn += 1; clearTimeout(this.typing); this.stop(); if (this.host) this.host.onclick = this.host.oninput = null; }

  renderHome() {
    this.host.innerHTML = `
      <div class="piano-home">
        <p class="piano-intro">Elige una canción con tablatura y la tocamos paso a paso, cuerda a cuerda. Si la versión salió de un vídeo, su enlace va en la ficha.</p>
        <section class="tool-group"><h2>Con tus canciones</h2>
          <label class="piano-search">${glyph('search', 20)}<span class="sr-only">Buscar una canción para tocarla a la guitarra</span><input type="search" id="guitarSearch" placeholder="Busca una canción" autocomplete="off" enterkeyhint="search"></label>
          <div id="guitarFound" aria-live="polite"></div>
        </section>
      </div>`;
  }

  typed(query) {
    clearTimeout(this.typing);
    this.typing = setTimeout(async () => {
      const turn = this.turn; const box = this.host.querySelector('#guitarFound');
      if (!query.trim()) { box.innerHTML = ''; return; }
      try { await songs.open(); } catch { if (turn === this.turn) box.innerHTML = '<p class="field-note">No se ha podido abrir el cancionero. Prueba con conexión.</p>'; return; }
      if (turn !== this.turn || this.host.querySelector('#guitarSearch')?.value !== query) return;
      this.found = songs.search({ query, chords: true, limit: 6 }).songs;
      box.innerHTML = this.found.length ? this.found.map((song, i) => `<button type="button" class="way is-short" data-song="${i}">${glyph('keyboard', 22)}<span><strong>${escapeHTML(song.title)}</strong><small>${escapeHTML(song.artist || '')}</small></span>${glyph('next', 20)}</button>`).join('') : '<p class="field-note">No hay ninguna así con acordes o tablatura.</p>';
    }, 120);
  }

  clicked(event) {
    const button = event.target.closest('button'); if (!button) return;
    const { song, mode } = button.dataset;
    if (song) { const { id, title, artist = '' } = this.found[song]; this.go({ song: { id, title, artist } }); }
    if (mode === 'play') this.play();
    if (mode === 'stop') this.stop();
  }

  async openPiece(target) {
    const { turn } = this;
    this.host.innerHTML = '<p class="boot-note" role="status">Preparando la pieza…</p>';
    try {
      const song = await savedSong(target); if (turn !== this.turn) return;
      this.piece = fromTab(song);
      this.showPiece();
    } catch (error) {
      console.warn('[Guitarra]', error);
      if (turn === this.turn) this.host.innerHTML = '<div class="empty" role="alert"><p>Esta canción no trae tablatura nota a nota. Sus acordes se aprenden desde su ficha, con el Play Along.</p></div>';
    }
  }

  showPiece() {
    const { piece } = this;
    const facts = [`${piece.steps.length} pasos`, `${piece.notes.length} notas`, `${piece.tempo} ppm`, ...(piece.capo ? [`cejilla ${piece.capo}`] : [])];
    this.host.innerHTML = `
      <div class="piano-piece">
        <h2>${escapeHTML(piece.title)}</h2><p>${escapeHTML([piece.artist, ...facts].filter(Boolean).join(' · '))}</p>
        ${piece.sourceUrl ? `<p><a href="${escapeHTML(piece.sourceUrl)}" target="_blank" rel="noopener noreferrer">Ver el vídeo del que salió esta versión</a></p>` : ''}
        <div class="piano-buttons">
          <button type="button" class="tc-button is-primary" data-mode="play">Tocarla paso a paso</button>
          <button type="button" class="tc-button" data-mode="stop">Parar</button>
        </div>
        <ol class="guitar-steps">${piece.steps.map((step, i) => `<li data-step="${i}">${step.notes.map(note => `cuerda ${note.string} · traste ${note.fret}${note.technique ? ` (${escapeHTML(note.technique)})` : ''}`).join(' + ')}</li>`).join('')}</ol>
      </div>`;
  }

  /** Suena cada paso a su tiempo y se marca en la lista; la guitarra de verdad la pone quien toca. */
  play() {
    this.stop(); pianoSound.wake();
    const started = performance.now();
    this.timers = this.piece.steps.map((step, i) => setTimeout(() => {
      this.host.querySelectorAll('[data-step]').forEach(item => item.toggleAttribute('data-next', Number(item.dataset.step) === i));
      for (const note of step.notes) pianoSound.note(note.midi, { length: .45 });
    }, Math.max(0, step.at * 1000 - (performance.now() - started))));
  }

  stop() { (this.timers || []).forEach(clearTimeout); this.timers = []; pianoSound.hush?.(); }
}

export const tool = new GuitarTool();
