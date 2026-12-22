/**
 * Cancionero para imprimir o guardar en PDF: portada, índice y cada canción con los
 * acordes sobre la letra, en el tono y con la cejilla que usas tú.
 * Se imprime desde la propia página: las ventanas emergentes se bloquean en el móvil.
 */
import { chordEvents, estimateKey } from '../data/catalog/HarmonyCheck.js';
import { karaokeSongKey } from '../data/KaraokeBackingStore.js';
import { chordEngine } from '../tools/ChordEngine.js';
import { describeKey } from '../tools/chord/ChordDegrees.js';
import { escapeHTML } from '../utils/sanitize.js';
import { ChordProParser } from './lyrics/ChordProParser.js';

const limit = (value, min, max) => Math.max(min, Math.min(max, Math.round(Number(value)) || 0));

/** Tono, cejilla y cifrado con los que se dejó la canción la última vez. */
function savedSettings(song) {
  try {
    const saved = JSON.parse(localStorage.getItem(`tabs_practice_session_${karaokeSongKey(song)}`)) || {};
    return { semitones: limit(saved.transpose, -12, 12), capoFret: limit(saved.capo, 0, 7), notation: saved.notation };
  } catch { return { semitones: 0, capoFret: 0 }; }
}

/** Lo que hace falta para imprimir una canción. Sin acordes no se inventa un tono. */
function describeSong(song, { capo = null, notation, instrument }) {
  const sheet = typeof song.lyricsChords === 'string' ? song.lyricsChords : '';
  const settings = savedSettings(song);
  const capoFret = capo ?? settings.capoFret;
  const names = (notation || settings.notation) === 'latin' ? 'latin' : 'anglo';
  const { events } = chordEvents(sheet);
  const key = events.length > 1 ? estimateKey(events) : null;
  return {
    title: song.title || 'Sin título',
    artist: song.artist === 'Artista desconocido' ? '' : song.artist || '',
    key: key ? describeKey(key, { notation: names, semitones: settings.semitones }) : '',
    capoFret,
    tempo: Number(song.tempo) > 0 ? Math.round(song.tempo) : null,
    chords: ChordProParser.extractUniqueChords(sheet, settings.semitones, capoFret)
      .map(chord => ({ name: ChordProParser.formatChordDisplay(chord, names), svg: chordEngine.renderChordSVG(chord, { instrument, bare: true, displayName: ChordProParser.formatChordDisplay(chord, names) }) })),
    hasScore: Boolean(song.data),
    sheet: sheet.trim() ? ChordProParser.parseToHtml(sheet, { semitones: settings.semitones, capoFret, notation: names }) : '',
  };
}

/**
 * @param {{ title: string, songs: Object[], author?: string, instrument?: string, notation?: string }} songbook
 *   Cada canción puede traer `capo`, la cejilla apuntada en el repertorio.
 */
export function songbookHTML({ title, songs, author = '', instrument = 'guitar', notation }) {
  const entries = songs.map(song => describeSong(song, { capo: song.setlistCapo ?? null, notation, instrument }));
  const date = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  const facts = ({ artist, key, capoFret, tempo }) => [artist, key && `Tono: ${key}`, capoFret > 0 && `Cejilla ${capoFret}`, tempo && `${tempo} BPM`]
    .filter(Boolean).map(text => `<span>${escapeHTML(text)}</span>`).join('');
  return `
    <header class="songbook-cover">
      <h1>${escapeHTML(title)}</h1>
      <p>${songs.length} ${songs.length === 1 ? 'canción' : 'canciones'}</p>
      <p>${author ? `${escapeHTML(author)}, ` : ''}${date}</p>
    </header>
    <ol class="songbook-index">${entries.map(entry => `<li><strong>${escapeHTML(entry.title)}</strong> ${facts({ ...entry, tempo: null })}</li>`).join('')}</ol>
    ${entries.map((entry, index) => `
      <article class="songbook-song">
        <h2>${index + 1}. ${escapeHTML(entry.title)}</h2>
        <p class="songbook-facts">${facts(entry)}</p>
        ${entry.chords.length ? `<div class="songbook-chords">${entry.chords.map(({ name, svg }) => `<figure>${svg}<figcaption>${escapeHTML(name)}</figcaption></figure>`).join('')}</div>` : ''}
        ${entry.sheet || `<p class="songbook-note">${entry.hasScore ? 'Esta canción solo tiene partitura. Imprímela aparte, desde la propia canción.' : 'Esta canción todavía no tiene letra ni acordes guardados.'}</p>`}
      </article>`).join('')}`;
}

/** Quita el cancionero de la página, para que «Imprimir» vuelva a sacar lo que hay en pantalla. */
export function clearSongbook() {
  document.body.classList.remove('prints-songbook');
  document.getElementById('songbookPrint')?.remove();
}

export function printSongbook(songbook) {
  clearSongbook();
  const node = document.createElement('div');
  node.id = 'songbookPrint';
  node.innerHTML = songbookHTML(songbook);
  document.body.append(node);
  document.body.classList.add('prints-songbook');
  // En iOS, print() vuelve antes de dibujar la hoja: se retira al volver a tocar la app.
  const done = () => { clearSongbook(); for (const type of ['pointerdown', 'keydown']) document.removeEventListener(type, done, true); };
  setTimeout(() => {
    window.print();
    for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, done, true);
  }, 60);
  return node;
}

/** Imprime un repertorio con las canciones en su orden y la cejilla apuntada en cada una. */
export async function printSetlist(setlistId, options = {}) {
  const [{ setlistManager }, { db }] = await Promise.all([import('../data/SetlistManager.js'), import('../data/Database.js')]);
  const setlist = setlistManager.getSetlist(setlistId);
  if (!setlist) return null;
  const songs = [];
  for (const id of setlist.songIds) {
    const song = await db.getSong(id);
    if (song) songs.push({ ...song, setlistCapo: setlistManager.getSongMetadata(setlistId, id).capo });
  }
  if (!songs.length) return null;
  return printSongbook({
    title: setlist.name,
    songs,
    author: localStorage.getItem('user_name') || '',
    instrument: localStorage.getItem('app_instrument') || 'guitar',
    notation: localStorage.getItem('app_notation') || undefined,
    ...options,
  });
}
