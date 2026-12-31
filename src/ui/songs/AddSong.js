/**
 * @file AddSong.js
 * @description Poner una canción propia, escrita, pegada o desde un archivo, y corregirla después.
 */
import { db } from '../../data/Database.js';
import { SCORE_FILES } from '../../score/ScoreFiles.js';
import { normalizeImportedSheet } from '../lyrics/SheetFormats.js';
import { showSong } from '../OpenSong.js';
import { receiveFiles, TEXT_FILES } from './ReceiveFiles.js';
import { Sheet } from '../Sheet.js';
import { glyph } from '../Glyphs.js';
import { toast } from '../Toast.js';
import { escapeHTML } from '../../utils/sanitize.js';

const NOTES = {
  chordpro: 'ChordPro reconocido: secciones y datos convertidos.',
  'chords-over-lyrics': 'Los acordes que iban encima de la letra ya están cada uno en su sílaba.',
  plain: 'No hay acordes. Ponlos entre corchetes delante de su sílaba: [G]Hola.',
};

/**
 * @param {object} [options]
 * @param {string} [options.title] lo que se estaba buscando
 * @param {string} [options.artist]
 * @param {string} [options.text] una letra que ya se tiene: se convierte y se revisa
 * @param {object} [options.song] una canción propia que se quiere corregir
 */
export function openAddSong({ title = '', artist: by = '', text = '', song = null } = {}) {
  const back = document.activeElement;
  const sheet = new Sheet({ id: 'addSong', className: 'add-song', title: song ? 'Corregir la canción' : 'Añadir una canción', subtitle: 'Se guarda en este dispositivo y funciona sin conexión', closeId: 'btnCloseImporter', returnFocus: () => back });
  const start = { title: song?.title || title, artist: song?.artist || by, tempo: song?.tempo || '', timeSignature: song?.timeSignature || '', lyricsChords: song?.lyricsChords || '', sourceUrl: song?.sourceUrl || '', pianoRight: song?.pianoPiece?.right || '', pianoLeft: song?.pianoPiece?.left || '', guitarTab: song?.guitarPiece?.tab || (typeof song?.guitarPiece === 'string' ? song.guitarPiece : ''), capo: song?.guitarPiece?.capo || '' };
  sheet.body.innerHTML = `
    <form id="songImporterForm">
      ${song ? '' : `<label class="song-action-row is-file">${glyph('score', 24)}<span><strong>Abrir un archivo</strong><small>Guitar Pro, MusicXML, ChordPro o texto. Puedes elegir varios</small></span><input type="file" id="importFile" multiple accept="${[...SCORE_FILES, ...TEXT_FILES].join(',')},text/plain"></label>`}
      <label class="field">Título<input type="text" id="importTitle" required maxlength="200" autocomplete="off" value="${escapeHTML(start.title)}"></label>
      <label class="field">Artista<input type="text" id="importArtist" maxlength="200" autocomplete="off" value="${escapeHTML(start.artist)}"></label>
      <label class="field">Letra y acordes<textarea id="importLyrics" rows="9" spellcheck="false" autocapitalize="sentences" placeholder="Pégala tal como la tengas: con los acordes encima de la letra o entre corchetes.">${escapeHTML(start.lyricsChords)}</textarea></label>
      <label class="field">Vídeo de esta versión (URL, opcional)<input type="url" id="importSourceUrl" inputmode="url" maxlength="500" placeholder="https://…" value="${escapeHTML(start.sourceUrl)}"></label>
      <details class="field"><summary>Aprenderla nota a nota (opcional)</summary>
        <label class="field">Piano, mano derecha<textarea id="importPianoRight" rows="3" spellcheck="false" placeholder="E4 E4 F4/.5 -/2 | C3+E3/4">${escapeHTML(start.pianoRight)}</textarea></label>
        <label class="field">Piano, mano izquierda<textarea id="importPianoLeft" rows="3" spellcheck="false" placeholder="C3/4 | G2/4">${escapeHTML(start.pianoLeft)}</textarea></label>
        <label class="field">Guitarra, tablatura<textarea id="importGuitarTab" rows="6" spellcheck="false" placeholder="e|----8----|
B|----9----|">${escapeHTML(start.guitarTab)}</textarea></label>
        <label class="field">Cejilla (traste)<input type="number" id="importCapo" inputmode="numeric" min="0" max="12" value="${escapeHTML(start.capo)}"></label>
        <p class="field-note">Con notas o tablatura, la canción entra en «Aprender piano» o «Aprender guitarra» tal cual la escribas. La letra puede ir vacía si traes notas.</p>
      </details>
      <p id="importFormatStatus" class="field-note" role="status"></p>
      <div class="field-pair">
        <label class="field">Pulsaciones por minuto<input type="number" id="importTempo" inputmode="numeric" min="40" max="260" value="${escapeHTML(start.tempo)}"></label>
        <label class="field">Compás<select id="importMeter"><option value="">Sin poner</option>${['4/4', '3/4', '6/8', '12/8', '2/4'].map(meter => `<option ${meter === start.timeSignature ? 'selected' : ''}>${meter}</option>`).join('')}</select></label>
      </div>
      <div class="sheet-foot"><button type="submit" class="tc-button is-primary" id="btnSubmitImport">${song ? 'Guardar' : 'Guardar y abrir'}</button></div>
    </form>`;
  const field = id => sheet.body.querySelector(`#${id}`);
  const [name, artist, sheetText, tempo, meter, status] = ['importTitle', 'importArtist', 'importLyrics', 'importTempo', 'importMeter', 'importFormatStatus'].map(field);
  const [sourceUrl, pianoRight, pianoLeft, guitarTab, capo] = ['importSourceUrl', 'importPianoRight', 'importPianoLeft', 'importGuitarTab', 'importCapo'].map(field);

  /** Pasa lo pegado al formato de la app y rellena lo que esté vacío con los datos que traiga. */
  const read = written => {
    const result = normalizeImportedSheet(written); const { meta } = result;
    if (!name.value.trim() && meta.title) name.value = meta.title;
    if (!artist.value.trim() && meta.artist) artist.value = meta.artist;
    const beats = parseInt(meta.tempo, 10); if (!tempo.value && beats >= 40 && beats <= 260) tempo.value = String(beats);
    if (!meter.value && [...meter.options].some(option => option.value === meta.timeSignature)) meter.value = meta.timeSignature;
    if (result.format === 'chordpro' || result.format === 'chords-over-lyrics') sheetText.value = result.lyricsChords;
    status.textContent = result.lyricsChords ? NOTES[result.format] || '' : '';
    return result.lyricsChords;
  };
  const fill = (content, fallback) => { sheetText.value = content; read(content); if (!name.value.trim()) name.value = fallback; };
  if (text) { name.value = ''; fill(text, title); }
  // Al pegar se convierte en el acto: lo que se ve es lo que se guarda.
  sheetText.addEventListener('paste', () => setTimeout(() => read(sheetText.value), 0));

  field('importFile')?.addEventListener('change', async event => {
    const files = [...event.target.files]; event.target.value = '';
    if (!files.length) return;
    let isText = false;
    const isDone = await receiveFiles(files, { onText: (content, fileName) => { isText = true; fill(content, fileName); } });
    if (isDone && !isText) sheet.close({ restoreFocus: false });
  });

  let isSaving = false;
  field('songImporterForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (isSaving) return;
    const lyricsChords = read(sheetText.value).trim();
    const pianoPiece = pianoRight.value.trim() || pianoLeft.value.trim()
      ? { tempo: Number(tempo.value) || null, right: pianoRight.value.trim() || null, left: pianoLeft.value.trim() || null } : null;
    const guitarPiece = guitarTab.value.trim()
      ? { tempo: Number(tempo.value) || null, capo: Number(capo.value) || 0, tab: guitarTab.value.trim() } : null;
    if (!name.value.trim() || (!lyricsChords && !pianoPiece && !guitarPiece)) { toast.show('Faltan el título o la letra', 'warning'); return; }
    const url = sourceUrl.value.trim();
    if (url && !/^https?:\/\//i.test(url)) { toast.show('La URL del vídeo tiene que empezar por http', 'warning'); return; }
    const changed = { title: name.value.trim(), artist: artist.value.trim(), tempo: Number(tempo.value) || null, timeSignature: meter.value || null, lyricsChords, sourceUrl: url || null, pianoPiece, guitarPiece };
    isSaving = true;
    try {
      const saved = { isFavorite: false, addedAt: Date.now(), data: null, contentSource: 'user', ...song, ...changed, timing: song && song.lyricsChords === lyricsChords ? song.timing : undefined };
      saved.id = await db.saveSong(saved);
      sheet.close({ restoreFocus: false });
      showSong(saved);
      toast.show(`«${saved.title}» guardada`, 'success');
    } catch (error) {
      isSaving = false;
      console.error('[AddSong]', error);
      toast.show('No se ha podido guardar. Puede que el dispositivo esté lleno.', 'error');
    }
  });
  return sheet;
}
