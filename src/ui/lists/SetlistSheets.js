/**
 * @file SetlistSheets.js
 * @description Las ventanas de los repertorios: crear uno, añadirle canciones, sus ajustes y los datos de
 * cada tema para el directo.
 */
import { songs } from '../../data/SongSearch.js';
import { setlistManager } from '../../data/SetlistManager.js';
import { normalizeSongText as plain } from '../../data/catalog/SongIdentity.js';
import { savedSong } from '../OpenSong.js';
import { Sheet } from '../Sheet.js';
import { segmented } from '../Controls.js';
import { glyph } from '../Glyphs.js';
import { toast } from '../Toast.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { SongList } from '../songs/SongList.js';
import { countAndTime } from './setlistText.js';

const keepFocus = () => { const back = document.activeElement; return () => (back?.isConnected ? back : document.querySelector('.active-view h1')); };

/** Un nombre y un botón: para crear un repertorio y para cambiarle el nombre. */
function askName({ id, title, value = '', button, onDone }) {
  const sheet = new Sheet({ id, title, returnFocus: keepFocus() });
  sheet.body.innerHTML = `<form><label class="field">Nombre<input type="text" id="setlistNewName" name="name" required maxlength="100" autocomplete="off" placeholder="Concierto del sábado" value="${escapeHTML(value)}"></label><div class="sheet-foot"><button type="submit" class="tc-button is-primary">${button}</button></div></form>`;
  const input = sheet.body.querySelector('input');
  let isDone = false;
  sheet.body.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault(); const name = input.value.trim(); if (!name || isDone) return;
    isDone = true;
    sheet.close({ restoreFocus: false }); await onDone(name);
  });
  input.focus(); input.select();
}

export function openNewSetlist({ onCreate = () => {} } = {}) {
  askName({ id: 'newSetlist', title: 'Nuevo repertorio', button: 'Crear', onDone: async name => onCreate(await setlistManager.createSetlist(name)) });
}

/** Guarda la canción en el dispositivo si hace falta y la añade con la cejilla y la duración que se le conozcan. */
export async function addToSetlist(setlistId, target) {
  const song = await savedSong(target);
  if (!song) { toast.show('Esta canción todavía no está en el dispositivo. Añádela cuando tengas conexión.', 'error'); return false; }
  const added = await setlistManager.addSongToSetlist(setlistId, song.id, { capo: song.capo || null, tuning: song.tuning || '', durationSeconds: song.duration || null });
  if (!added) toast.show(`Ya estaba en «${setlistManager.getSetlist(setlistId)?.name}»`);
  return added;
}

/** En qué repertorio poner una canción: vale con su número o con su título y artista. */
export function openAddToSetlist({ id, title, artist }) {
  const target = { id, title, artist };
  if (!setlistManager.setlists.length) { openNewSetlist({ onCreate: created => addToSetlist(created.id, target) }); return; }
  const sheet = new Sheet({ id: 'addToSetlist', title: 'Añadir a un repertorio', returnFocus: keepFocus() });
  sheet.body.innerHTML = `${setlistManager.setlists.map(setlist => `<button type="button" class="song-action-row" data-id="${setlist.id}">${glyph('book', 22)}<span><strong>${escapeHTML(setlist.name)}</strong><small>${countAndTime(setlist)}</small></span></button>`).join('')}
    <button type="button" class="song-action-row" data-new>${glyph('plus', 22)}<span><strong>Nuevo repertorio</strong></span></button>`;
  let isChosen = false;
  sheet.body.addEventListener('click', event => {
    const row = event.target.closest('button'); if (!row || isChosen) return;
    isChosen = true; sheet.close();
    if (row.dataset.id) void addToSetlist(Number(row.dataset.id), target);
    else openNewSetlist({ onCreate: created => addToSetlist(created.id, target) });
  });
}

/** Buscar y añadir varias canciones sin salir. */
export function openSongPicker(setlistId) {
  const { name } = setlistManager.getSetlist(setlistId);
  const isIn = song => Number.isInteger(song.id) && setlistManager.getSetlist(setlistId)?.songIds.includes(song.id);
  const sheet = new Sheet({ id: 'songPicker', className: 'song-picker', title: 'Añadir canciones', subtitle: name, closeLabel: 'Terminar', returnFocus: keepFocus(), onClose: () => list.destroy() });
  sheet.body.innerHTML = `<div class="search-field is-plain">${glyph('search', 22)}<input type="search" aria-label="Buscar canciones para añadir" placeholder="Canción o artista" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false"></div><div class="found-list"></div>`;
  const toggle = async song => {
    if (isIn(song)) await setlistManager.removeSongFromSetlist(setlistId, song.id); else await addToSetlist(setlistId, song);
    list.refreshAll();
  };
  const list = new SongList(sheet.body.querySelector('.found-list'), {
    side: { html: song => `aria-pressed="${isIn(song)}" aria-label="${isIn(song) ? 'Quitar' : 'Añadir'} ${escapeHTML(song.title)}">${glyph(isIn(song) ? 'check' : 'plus', 22)}`, click: toggle }, open: toggle,
  });
  const show = query => {
    const mine = songs.favorites();
    list.show(limit => {
      if (plain(query)) return songs.search({ query, limit });
      const others = songs.search({ limit }); return { songs: [...mine, ...others.songs.filter(song => !mine.some(other => other.id === song.id))].slice(0, limit), total: others.total };
    });
  };
  sheet.body.querySelector('input').addEventListener('input', event => show(event.target.value));
  void songs.open().then(() => show(''));
}

/** Nombre, cuenta atrás, imprimir y borrar. */
export function openSetlistOptions(setlistId) {
  const setlist = setlistManager.getSetlist(setlistId);
  const sheet = new Sheet({ id: 'setlistOptions', title: setlist.name, subtitle: countAndTime(setlist), returnFocus: keepFocus() });
  const row = (action, icon, text) => `<button type="button" class="song-action-row" data-action="${action}">${glyph(icon, 22)}<span>${text}</span></button>`;
  sheet.body.innerHTML = `
    ${segmented('setlistCountIn', 'Cuenta atrás antes de empezar', [[0, 'No'], [3, '3 s'], [5, '5 s'], [10, '10 s']], setlist.rehearsal.countInSeconds)}
    <div class="sheet-rows">${row('rename', 'edit', 'Cambiar el nombre')}${setlist.songIds.length ? row('print', 'print', 'Imprimir o guardar en PDF') : ''}${row('delete', 'trash', 'Borrar el repertorio')}</div>`;
  sheet.body.addEventListener('change', event => { void setlistManager.updateRehearsalSettings(setlistId, { countInSeconds: Number(event.target.value) }); });
  sheet.body.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action; if (!action) return;
    sheet.close();
    if (action === 'rename') askName({ id: 'renameSetlist', title: 'Cambiar el nombre', value: setlist.name, button: 'Guardar', onDone: name => setlistManager.renameSetlist(setlistId, name) });
    else if (action === 'print') void import('../Songbook.js').then(({ printSetlist }) => printSetlist(setlistId));
    else void setlistManager.deleteSetlist(setlistId);
  });
}

/** Cejilla, afinación y duración de un tema en este repertorio. Se guarda al cambiarlo. */
export function openSetlistSong(setlistId, song, index) {
  const { songIds } = setlistManager.getSetlist(setlistId); const { capo, tuning, durationSeconds } = setlistManager.getSongMetadata(setlistId, song.id);
  const sheet = new Sheet({ id: 'setlistSong', title: song.title, subtitle: song.artist || '', returnFocus: keepFocus() });
  const row = (action, icon, text, off = false) => `<button type="button" class="song-action-row" data-action="${action}" ${off ? 'disabled' : ''}>${glyph(icon, 22)}<span>${text}</span></button>`;
  sheet.body.innerHTML = `
    <form class="setlist-data">
      <div class="field-pair">
        <label class="field">Cejilla<select name="capo"><option value="">Sin apuntar</option><option value="0" ${capo === 0 ? 'selected' : ''}>Sin cejilla</option>${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${capo === i + 1 ? 'selected' : ''}>Traste ${i + 1}</option>`).join('')}</select></label>
        <label class="field">Duración<input name="duration" type="text" inputmode="numeric" placeholder="3:45" autocomplete="off" value="${durationSeconds ? `${Math.floor(durationSeconds / 60)}:${String(durationSeconds % 60).padStart(2, '0')}` : ''}"></label>
      </div>
      <label class="field">Afinación<input name="tuning" type="text" maxlength="80" autocomplete="off" placeholder="Medio tono abajo, Drop D…" value="${escapeHTML(tuning)}"></label>
    </form>
    <div class="sheet-rows">${row('up', 'up', 'Tocarla antes', index === 0)}${row('down', 'down', 'Tocarla después', index === songIds.length - 1)}${row('remove', 'trash', 'Quitar del repertorio')}</div>`;
  const form = sheet.body.querySelector('form');
  form.addEventListener('submit', event => { event.preventDefault(); sheet.close(); });
  form.addEventListener('change', () => {
    const time = form.duration.value.trim().match(/^(\d{1,3})(?:[:.' ](\d{1,2}))?/);
    if (form.duration.value.trim() && !time) { form.duration.value = ''; toast.show('Escribe la duración en minutos y segundos: 3:45', 'warning'); }
    void setlistManager.updateSongMetadata(setlistId, song.id, { capo: form.capo.value, tuning: form.tuning.value, durationSeconds: time ? Number(time[1]) * 60 + Number(time[2] || 0) : null });
  });
  sheet.body.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action; if (!action) return;
    sheet.close();
    if (action === 'remove') void setlistManager.removeSongFromSetlist(setlistId, song.id); else void setlistManager.moveSong(setlistId, index, index + (action === 'up' ? -1 : 1));
  });
}
