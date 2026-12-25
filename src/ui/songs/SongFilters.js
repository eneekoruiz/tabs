/**
 * @file SongFilters.js
 * @description Los filtros de Canciones: los que caben a la vista como botones y los demás en una hoja.
 */
import { songs } from '../../data/SongSearch.js';
import { readAsk } from '../../data/AskSongs.js';
import { normalizeSongText as plain } from '../../data/catalog/SongIdentity.js';
import { Sheet } from '../Sheet.js';
import { segmented, toggleRow } from '../Controls.js';
import { escapeHTML } from '../../utils/sanitize.js';

export const NO_FILTERS = Object.freeze({ level: null, spanish: false, offline: false, favorites: false, measured: false, genre: '', key: '', pace: '', few: false });

/** Los que se encienden sin abrir la hoja. */
export const CHIPS = [
  { id: 'easy', text: 'Fáciles', on: filters => filters.level === 0, change: on => ({ level: on ? 0 : null }) },
  { id: 'spanish', text: 'En español', on: filters => filters.spanish, change: spanish => ({ spanish }) },
  { id: 'offline', text: 'Sin conexión', on: filters => filters.offline, change: offline => ({ offline }) },
  { id: 'favorites', text: 'Favoritas', on: filters => filters.favorites, change: favorites => ({ favorites }) },
];

const GENRES = {
  Rock: 'Rock', Pop: 'Pop', Indie: 'Indie', Latin: 'Música latina', Metal: 'Metal', Punk: 'Punk', Folk: 'Folk', Country: 'Country', Blues: 'Blues', Jazz: 'Jazz',
  'R&B': 'R&B y soul', Rap: 'Rap', Reggae: 'Reggae', Electronic: 'Electrónica', Acoustic: 'Acústica', Soundtrack: 'Bandas sonoras', Worship: 'Música cristiana',
};
const NOTES = { C: 'Do', 'C#': 'Do#', Db: 'Reb', D: 'Re', 'D#': 'Re#', Eb: 'Mib', E: 'Mi', F: 'Fa', 'F#': 'Fa#', Gb: 'Solb', G: 'Sol', 'G#': 'Sol#', Ab: 'Lab', A: 'La', 'A#': 'La#', Bb: 'Sib', B: 'Si' };
const number = value => value.toLocaleString('es');

export const genreName = genre => GENRES[genre] || genre;
/** «Sol mayor» o «Mi menor». */
export const keyName = key => `${NOTES[key.replace(/m$/, '')] || key} ${key.endsWith('m') ? 'menor' : 'mayor'}`;
export const isFiltering = filters => Object.keys(NO_FILTERS).some(name => filters[name] !== NO_FILTERS[name]);
/** Los que solo se ven al abrir la hoja: el botón dice cuántos hay puestos. */
export const hiddenFilters = filters => [filters.genre, filters.key, filters.measured, filters.pace, filters.few, filters.level === 1].filter(Boolean).length;

const ALTERED = { sostenido: '#', '#': '#', '♯': '#', bemol: 'b', b: 'b', '♭': 'b' };
const LATIN = { do: 'C', re: 'D', mi: 'E', fa: 'F', sol: 'G', la: 'A', si: 'B' };
const SAME = { 'D#': 'Eb', 'A#': 'Bb', Gb: 'F#', Cb: 'B', 'B#': 'C', Fb: 'E', 'E#': 'F' };

/** El tono que se ha escrito: «en sol», «mi menor», «F#m»… Una nota suelta no basta: «la» también es «La Flaca». */
export function readKey(text) {
  const match = String(text).trim().toLowerCase().match(/^(en |tono (?:de )?)?(do|re|mi|fa|sol|la|si|[a-g])\s*(#|♯|b|♭|sostenido|bemol)?\s*(mayor|menor|min|m)?$/);
  if (!match || (!match[1] && !match[3] && !match[4])) return '';
  const [, , note, altered, mode] = match; const minor = mode && mode !== 'mayor' ? 'm' : '';
  const root = `${LATIN[note] || note.toUpperCase()}${altered ? ALTERED[altered] : ''}`; const { keys } = songs.catalogue;
  return [root, SAME[root], { 'C#': 'Db', 'G#': 'Ab', Db: 'C#', Ab: 'G#' }[root]].filter(Boolean).map(name => name + minor).find(name => keys?.includes(name)) || '';
}

/** «Rock · fáciles · en español»: lo que piden unos filtros, en palabras. */
export function describeFilters(filters) {
  const parts = [filters.genre && genreName(filters.genre), filters.level === 0 && 'fáciles', filters.level === 1 && 'dificultad media o menos', filters.pace === 'slow' && 'lentas', filters.pace === 'fast' && 'rápidas', filters.spanish && 'en español', filters.key && `en ${keyName(filters.key)}`, filters.few && 'cuatro acordes o menos', filters.offline && 'sin conexión', filters.measured && 'para tocar con la banda', filters.favorites && 'favoritas'].filter(Boolean);
  const text = parts.join(' · '); return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Filtros que piden las palabras escritas: buscar «fáciles», «en mi menor» o «reggae» también es buscar. */
export function readWishes(query) {
  const text = plain(query).replace(/^canciones /, ''); const wishes = [];
  if (/^facil(es)?$/.test(text)) wishes.push({ text: 'Ver las canciones fáciles', change: { level: 0 } });
  if (/^(en )?(espanol|castellano)$/.test(text)) wishes.push({ text: 'Ver las canciones en español', change: { spanish: true } });
  const key = readKey(query); if (key) wishes.push({ text: `Ver las canciones en ${keyName(key)}`, change: { key } });
  const genre = Object.keys(GENRES).find(name => plain(name) === text || plain(GENRES[name]) === text);
  if (genre) wishes.push({ text: `Ver todo el género ${genreName(genre)}`, change: { genre } });
  // Lo pedido con palabras: si se entiende entero, sale arriba con todo lo que ha entendido.
  const ask = wishes.length ? null : readAsk(query);
  if (ask?.like) { const { songs: [song] } = songs.search({ query: ask.like, limit: 1 }); if (song) wishes.push({ text: `Parecidas a ${song.title}, de ${song.artist}`, place: { like: song.title, by: song.artist } }); }
  else if (ask && !ask.rest && (!ask.change.key || songs.catalogue.keys?.includes(ask.change.key))) wishes.push({ text: describeFilters(ask.change), change: ask.change });
  return wishes;
}

/**
 * @param {object} options
 * @param {object} options.filters los de ahora
 * @param {(filters: object) => number} options.count cuántas canciones quedan con unos filtros
 * @param {(filters: object) => void} options.onChange
 */
export function openFilters({ filters, count, onChange, returnFocus }) {
  let now = { ...filters };
  const sheet = new Sheet({ id: 'songFilters', className: 'song-filters', title: 'Filtros', closeLabel: 'Cerrar los filtros', returnFocus });
  const keys = songs.catalogue.keys.filter(Boolean); const order = key => Object.keys(NOTES).indexOf(key.replace(/m$/, ''));
  const options = (list, current, text) => list.map(value => `<option value="${escapeHTML(value)}" ${value === current ? 'selected' : ''}>${escapeHTML(text(value))}</option>`).join('');
  const counts = new Map(songs.genres().map(({ name, count: total }) => [name, total]));
  sheet.body.innerHTML = `
    ${segmented('filterLevel', 'Dificultad de los acordes', [['', 'Todas'], [1, 'Media o menos'], [0, 'Fáciles']], now.level ?? '')}
    <div class="filter-selects">
      <label class="field">Género<select name="genre"><option value="">Todos</option>${options(Object.keys(GENRES).filter(name => counts.has(name)), now.genre, name => `${genreName(name)} (${number(counts.get(name))})`)}</select></label>
      <label class="field">Tono<select name="key"><option value="">Todos</option>
        <optgroup label="Mayores">${options(keys.filter(key => !key.endsWith('m')).sort((a, b) => order(a) - order(b)), now.key, key => `${keyName(key)} · ${key}`)}</optgroup>
        <optgroup label="Menores">${options(keys.filter(key => key.endsWith('m')).sort((a, b) => order(a) - order(b)), now.key, key => `${keyName(key)} · ${key}`)}</optgroup></select></label>
    </div>
    ${segmented('filterPace', 'Ritmo', [['', 'Todas'], ['slow', 'Lentas'], ['fast', 'Rápidas']], now.pace)}
    ${toggleRow('filterFew', 'Cuatro acordes o menos', '', now.few)}
    ${toggleRow('filterSpanish', 'En español', '', now.spanish)}
    ${toggleRow('filterOffline', 'Completas sin conexión', 'La letra y los acordes ya están en el dispositivo', now.offline)}
    ${toggleRow('filterMeasured', 'Para tocar con la banda', 'Se sabe cuánto dura cada acorde en el disco', now.measured)}
    ${toggleRow('filterFavorites', 'Favoritas', '', now.favorites)}
    <div class="sheet-foot"><button type="button" class="tc-button" data-clear>Quitar filtros</button><button type="button" class="tc-button is-primary" data-done></button></div>`;
  const { body } = sheet; const field = name => body.querySelector(`[name="${name}"]`);
  const show = () => {
    body.querySelector('[data-done]').textContent = `Ver ${number(count(now))} canciones`;
    body.querySelector('[data-clear]').disabled = !isFiltering(now);
  };
  const set = change => { now = { ...now, ...change }; onChange(now); show(); };
  const switches = { filterFew: 'few', filterSpanish: 'spanish', filterOffline: 'offline', filterMeasured: 'measured', filterFavorites: 'favorites' };
  body.addEventListener('change', event => {
    const { name, value } = event.target;
    if (name === 'filterPace') set({ pace: value }); else if (name === 'filterLevel') set({ level: value === '' ? null : Number(value) }); else if (name) set({ [name]: value });
  });
  body.addEventListener('click', event => {
    const row = event.target.closest('.tc-switch-row');
    if (row) { const on = row.getAttribute('aria-checked') !== 'true'; row.setAttribute('aria-checked', String(on)); set({ [switches[row.id]]: on }); return; }
    if (event.target.closest('[data-done]')) sheet.close();
    if (!event.target.closest('[data-clear]')) return;
    set({ ...NO_FILTERS });
    field('genre').value = ''; field('key').value = ''; body.querySelectorAll('[name="filterLevel"][value=""], [name="filterPace"][value=""]').forEach(input => { input.checked = true; });
    body.querySelectorAll('.tc-switch-row').forEach(other => other.setAttribute('aria-checked', 'false'));
  });
  show();
  return sheet;
}
