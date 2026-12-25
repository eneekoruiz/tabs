/**
 * @file ImportSongs.js
 * @description Traer las canciones de otro sitio: se elige el archivo o se pega la lista, se ve cuántas están en la biblioteca
 * y se guardan como repertorio o como favoritas.
 */
import { matchSongs, readSongs } from '../../data/SongImport.js';
import { setlistManager } from '../../data/SetlistManager.js';
import { songs } from '../../data/SongSearch.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { appHistory } from '../AppHistory.js';
import { segmented } from '../Controls.js';
import { savedSong, toggleFavorite } from '../OpenSong.js';
import { Sheet } from '../Sheet.js';
import { toast } from '../Toast.js';

const number = value => value.toLocaleString('es');
const HOW = `
  <details class="import-how"><summary>Cómo sacar tu lista</summary><ul>
    <li><b>Spotify</b>: con Exportify (web gratuita) descargas cada lista en CSV. El historial entero se pide en tu cuenta, en Privacidad, y llega en JSON.</li>
    <li><b>Apple Music, YouTube Music, Deezer, Tidal o Amazon</b>: con TuneMyMusic o Soundiiz, elige «archivo CSV» como destino.</li>
    <li><b>Shazam</b>: en su web, tu biblioteca se descarga en CSV.</li>
    <li><b>Cualquier otra</b>: pega una canción por línea, «Artista - Título».</li>
  </ul></details>`;

export function openImportSongs({ returnFocus } = {}) {
  const sheet = new Sheet({ id: 'importSongs', className: 'import-songs', title: 'Traer canciones', subtitle: 'Tus favoritas, listas o historial de Spotify, Apple Music, YouTube Music, Shazam…', closeLabel: 'Cerrar', returnFocus });
  const { body } = sheet; let isBusy = false; let name = '';
  const start = (problem = '') => {
    body.innerHTML = `
      ${problem ? `<p class="import-problem" role="alert">${problem}</p>` : ''}
      <button type="button" class="tc-button is-primary" data-files>Elegir archivos</button><input type="file" accept=".csv,.tsv,.txt,.json,.m3u,.m3u8,.xml" multiple hidden aria-label="Archivos con canciones">
      <label class="field">O pega aquí la lista<textarea rows="5" placeholder="Oasis - Wonderwall&#10;The Beatles - Hey Jude" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea></label>
      <button type="button" class="tc-button" data-text disabled>Buscar estas canciones</button>${HOW}`;
  };
  const review = rows => {
    if (!rows.length) { start('Ahí no se ve ninguna canción. Tiene que haber al menos el título y el artista.'); return; }
    const { found, missing } = matchSongs(rows, (title, artist) => songs.find(title, artist)); found.sort((a, b) => b.plays - a.plays);
    if (!found.length) { start(`Ninguna de las ${number(rows.length)} está en la biblioteca.`); return; }
    const kept = found.slice(0, 1000);
    body.innerHTML = `
      <p class="import-count"><strong>${number(found.length)}</strong> de ${number(rows.length)} están en la biblioteca</p>
      ${segmented('importAs', 'Guardarlas como', [['setlist', 'Repertorio'], ['favorites', 'Favoritas']], 'setlist')}
      <label class="field" data-name>Nombre<input type="text" maxlength="60" value="${escapeHTML(name || 'Mis canciones')}" autocomplete="off"></label>
      <button type="button" class="tc-button is-primary" data-save>Guardar ${number(kept.length)} canciones</button>
      ${missing.length ? `<details class="import-how"><summary>${missing.length === 1 ? '1 que no está' : `${number(missing.length)} que no están`}</summary><ul>${missing.slice(0, 200).map(({ title, artist }) => `<li>${escapeHTML(title)} · ${escapeHTML(artist)}</li>`).join('')}</ul></details>` : ''}`;
    body.querySelector('[data-save]').addEventListener('click', event => void save(kept.map(({ song }) => song), event.currentTarget));
  };
  const save = async (list, button) => {
    if (isBusy) return; isBusy = true; button.disabled = true;
    const asFavorites = body.querySelector('[name="importAs"]:checked').value === 'favorites'; const title = body.querySelector('[data-name] input').value.trim() || 'Mis canciones'; const ids = []; let failed = 0;
    for (const [i, song] of list.entries()) {
      if (!sheet.isOpen) break; if (i % 5 === 0) button.textContent = `Guardando ${number(i + 1)} de ${number(list.length)}…`;
      try {
        const saved = await savedSong(song); if (!saved) { failed += 1; continue; }
        if (!asFavorites) ids.push(saved.id); else if (!saved.isFavorite) await toggleFavorite({ id: saved.id });
      } catch { failed += 1; }
    }
    const wasClosed = !sheet.isOpen; if (ids.length) await setlistManager.createSetlist(title, ids, { silent: true });
    isBusy = false; if (!wasClosed) { sheet.close({ restoreFocus: false }); appHistory.go('library'); }
    toast.show(failed ? `Guardadas ${number(list.length - failed)}. Las otras ${number(failed)} necesitan conexión: vuelve a traerlas luego.` : asFavorites ? `${number(list.length)} canciones en Favoritas` : `«${title}» está en tus repertorios`, failed ? 'info' : 'success');
  };
  body.addEventListener('click', event => {
    if (event.target.closest('[data-files]')) body.querySelector('input[type="file"]').click();
    if (event.target.closest('[data-text]')) review(readSongs(body.querySelector('textarea').value));
  });
  body.addEventListener('input', event => { if (event.target.matches('textarea')) body.querySelector('[data-text]').disabled = !event.target.value.trim(); });
  body.addEventListener('change', async event => {
    if (event.target.name === 'importAs') body.querySelector('[data-name]').hidden = event.target.value === 'favorites';
    if (event.target.type !== 'file' || !event.target.files.length) return;
    const files = [...event.target.files]; name = files.length === 1 ? files[0].name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() : 'Mis canciones'; const rows = [];
    for (const file of files) rows.push(...readSongs(await file.text(), file.name));
    review(rows);
  });
  start(); void songs.open().catch(() => {});
  return sheet;
}
