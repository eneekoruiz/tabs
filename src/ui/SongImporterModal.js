/**
 * @file SongImporterModal.js
 * @description Modal interactivo para Importar y Añadir CUALQUIER Canción con Letra y Acordes.
 * Permite buscar canciones o pegar letras con acordes en formato libre/ChordPro y guardarlas en la app.
 */

import { Component } from './Component.js';
import { events } from '../core/EventBus.js';
import { db } from '../data/Database.js';
import { searchEngine } from '../data/SearchEngine.js';
import { toast } from './Toast.js';
import { escapeHTML as escapeHtml } from '../utils/sanitize.js';
import { foldControls } from './ProgressiveDisclosure.js';
import { trapModalFocus } from './ModalFocus.js';
import { normalizeImportedSheet } from './lyrics/SheetFormats.js';

export class SongImporterModal extends Component {
  constructor(container) {
    super(container);
    this.isOpen = false;

    this.initEvents();
  }

  initEvents() {
    this.registerUnsub(
      events.on('ui:openSongImporter', (initialTitle = '') => {
        this.open(initialTitle);
      })
    );
  }

  open(initialTitle = '') {
    this.isOpen = true;
    this.render(initialTitle);
  }

  close() {
    this.isOpen = false;
    this._focusCleanup?.(); this._focusCleanup = null;
    if (this.container) this.container.innerHTML = '';
  }

  render(initialTitle = '') {
    if (!this.container || !this.isOpen) return;

    this.container.innerHTML = `
      <div class="importer-backdrop" role="dialog" aria-modal="true" aria-label="Añadir nueva canción con letra y acordes">
        <div class="importer-modal-card">
          <div class="importer-header">
            <h2 class="importer-title">Añadir canción</h2>
            <button class="btn-close-importer" id="btnCloseImporter" aria-label="Cerrar ventana">✕</button>
          </div>

          <p class="importer-description">
            Escribe el título, artista y pega la letra con los acordes (ej. <code>[G] [D] [Em] [C]</code> o letra con acordes encima). Guárdala para practicar aquí.
          </p>

          <form id="songImporterForm" class="importer-form">
            <div class="importer-row">
              <div class="importer-field">
                <label for="importTitle">Título de la Canción *</label>
                <input type="text" id="importTitle" required placeholder="Ej. Despacito, Creep, La Flaca..." value="${escapeHtml(initialTitle)}">
              </div>
              <div class="importer-field">
                <label for="importArtist">Artista / Grupo *</label>
                <input type="text" id="importArtist" required placeholder="Ej. Luis Fonsi, Radiohead, Jarabe de Palo...">
              </div>
            </div>

            <div class="importer-row">
              <div class="importer-field">
                <label for="importGenre">Género</label>
                <select id="importGenre">
                  <option value="Rock">Rock</option>
                  <option value="Pop" selected>Pop</option>
                  <option value="Acoustic">Acústico</option>
                  <option value="Metal">Metal</option>
                  <option value="Blues">Blues</option>
                  <option value="Jazz">Jazz</option>
                  <option value="Classical">Clásica</option>
                </select>
              </div>
              <div class="importer-field">
                <label for="importTempo">Tempo (BPM)</label>
                <input type="number" id="importTempo" min="40" max="260" value="110">
              </div>
            </div>

            <div class="importer-field">
              <label for="importLyrics">Letra con Acordes (Formato ChordPro o texto con acordes) *</label>
              <textarea id="importLyrics" rows="8" required placeholder="[Verse 1]
[G]Pega aquí la letra de tu canción favorita
[D]Los acordes entre corchetes [Em]aparecerán interactivos [C]sobre cada palabra..."></textarea>
              <div class="importer-format-row">
                <button type="button" class="importer-file-btn" id="btnImportFile">Abrir archivo .cho / .txt</button>
                <input type="file" id="importFile" accept=".cho,.chopro,.chordpro,.crd,.pro,.txt,text/plain" hidden>
                <span id="importFormatStatus" class="importer-format-status" role="status" aria-live="polite">Acepta ChordPro, acordes en línea o acordes encima de la letra (copiados de Ultimate Guitar o Cifra Club).</span>
              </div>
            </div>

            <div class="importer-actions">
              <button type="button" class="btn btn-secondary" id="btnCancelImport">Cancelar</button>
              <button type="submit" class="btn btn-primary" id="btnSubmitImport">🎸 Guardar y Abrir Canción</button>
            </div>
          </form>
        </div>
      </div>
    `;

    foldControls(this.container, [this.container.querySelector('#importGenre')?.closest('.importer-row')], { id: 'importerAdvanced', label: 'Género y tempo', parent: this.container.querySelector('#songImporterForm'), before: this.container.querySelector('.importer-actions') });
    this.bindEvents();
    this._focusCleanup = trapModalFocus(this.container.querySelector('.importer-backdrop'), { onClose: () => this.close() });
  }

  /**
   * Convierte lo pegado o abierto al formato de la app y rellena los campos
   * vacíos con los metadatos del ChordPro ({title}, {artist}, {tempo}…).
   */
  applySheet(text) {
    const field = this.container.querySelector('#importLyrics');
    const status = this.container.querySelector('#importFormatStatus');
    if (!field) return null;
    const result = normalizeImportedSheet(text);
    const fill = (selector, value) => {
      const input = this.container.querySelector(selector);
      if (input && value && !input.value.trim()) input.value = value;
    };
    fill('#importTitle', result.meta.title);
    fill('#importArtist', result.meta.artist);
    const tempo = parseInt(result.meta.tempo, 10);
    if (tempo >= 40 && tempo <= 260) this.container.querySelector('#importTempo').value = String(tempo);
    if (/^\d+\/\d+$/.test(result.meta.timeSignature || '')) this._importTimeSignature = result.meta.timeSignature;
    if (result.format === 'chordpro' || result.format === 'chords-over-lyrics') {
      field.value = result.lyricsChords;
      if (status) status.textContent = result.format === 'chordpro'
        ? 'ChordPro reconocido: secciones y datos convertidos.'
        : 'Acordes encima de la letra convertidos a acordes en línea, cada uno sobre su sílaba.';
    } else if (status && result.format === 'plain' && result.lyricsChords) {
      status.textContent = 'No se han encontrado acordes: añádelos entre corchetes, p. ej. [G]Hola.';
    }
    return result;
  }

  bindEvents() {
    const lyricsField = this.container.querySelector('#importLyrics');
    // Al pegar se convierte en el acto: lo que se ve es lo que se guarda.
    lyricsField?.addEventListener('paste', () => setTimeout(() => this.applySheet(lyricsField.value), 0));
    this.container.querySelector('#btnImportFile')?.addEventListener('click', () => this.container.querySelector('#importFile')?.click());
    this.container.querySelector('#importFile')?.addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (file.size > 512 * 1024) { toast.show('El archivo es demasiado grande para un cifrado', 'warning'); return; }
      const text = await file.text();
      if (lyricsField) lyricsField.value = text;
      this.applySheet(text);
      if (!this.container.querySelector('#importTitle').value.trim()) {
        this.container.querySelector('#importTitle').value = file.name.replace(/\.[^.]+$/, '');
      }
    });
    this.container.querySelector('#btnCloseImporter')?.addEventListener('click', () => this.close());
    this.container.querySelector('#btnCancelImport')?.addEventListener('click', () => this.close());

    this.container.querySelector('#songImporterForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();

      const title = this.container.querySelector('#importTitle').value.trim();
      const artist = this.container.querySelector('#importArtist').value.trim();
      const genre = this.container.querySelector('#importGenre').value;
      const tempo = parseInt(this.container.querySelector('#importTempo').value, 10) || 120;
      const lyricsChords = (this.applySheet(this.container.querySelector('#importLyrics').value)?.lyricsChords
        ?? this.container.querySelector('#importLyrics').value).trim();

      if (!title || !artist || !lyricsChords) {
        toast.show('Por favor completa el título, artista y letra con acordes', 'warning');
        return;
      }

      const newSong = {
        title,
        artist,
        genre,
        difficulty: 'Intermedio',
        tuning: 'Standard E',
        tempo,
        timeSignature: this._importTimeSignature || '4/4',
        tracksCount: 3,
        lyricsChords,
        data: null,
        isFavorite: false,
        addedAt: Date.now(),
      };

      try {
        const id = await db.saveSong(newSong);
        newSong.id = id;
        await searchEngine.reloadIndex();

        toast.show(`🎉 Canción "${title}" añadida con éxito!`, 'success');
        this.close();

        // Cargar inmediatamente la canción importada en el reproductor
        events.emit('ui:loadLyricsSong', newSong);
        events.emit('ui:switchTab', 'player');
      } catch (err) {
        console.error('[SongImporter] Error guardando canción:', err);
        toast.show('Error al guardar la canción: ' + err.message, 'error');
      }
    });
  }
}

export default SongImporterModal;
