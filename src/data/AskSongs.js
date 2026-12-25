/**
 * @file AskSongs.js
 * @description Entiende lo que se pide con palabras normales: «rock fácil en español», «lentas en sol», «con pocos acordes»
 * o «parecidas a Zombie». Lo resuelve en el dispositivo, sin preguntar a nadie.
 */
import { normalizeSongText as plain } from './catalog/SongIdentity.js';

/** Cómo se dice cada cosa. El orden importa: primero lo más largo. */
const SAYS = [
  [/\b(muy )?(faciles|facil|sencillas?|sencillos?|para principiantes|de principiantes?|para empezar)\b/, { level: 0 }],
  [/\b(de )?(dificultad media|nivel medio|intermedias?|medias)\b/, { level: 1 }],
  [/\b(en (espanol|castellano)|espanolas?|en castellano)\b/, { spanish: true }],
  [/\b(sin (conexion|internet|datos|wifi)|offline)\b/, { offline: true }],
  [/\b(de )?mis favoritas\b|\bfavoritas\b/, { favorites: true }],
  [/\b(lentas?|lentos?|tranquilas?|tranquilos?|baladas?|suaves?|relajadas?|para dormir)\b/, { pace: 'slow' }],
  [/\b(rapidas?|rapidos?|movidas?|movidos?|animadas?|alegres?|para (bailar|una fiesta|la fiesta)|bailables?|canneras?)\b/, { pace: 'fast' }],
  [/\b(con )?(pocos|dos|tres|cuatro|2|3|4) acordes( o menos)?\b/, { few: true }],
  [/\b(con (la )?banda|para tocar con la banda)\b/, { measured: true }],
];
const GENRES = [
  ['Latin', /\b(musica latina|latinas?|latinos?|salsa|bachata|cumbia|rancheras?|boleros?|reggaeton|regueton)\b/], ['Metal', /\b(heavy metal|heavy|metal|metaleras?)\b/], ['Punk', /\b(punk|ska)\b/], ['Rap', /\b(rap|hip hop|trap)\b/],
  ['R&B', /\b(r b|rnb|soul|funk|motown)\b/], ['Electronic', /\b(electronica|techno|house|dance)\b/], ['Soundtrack', /\b(bandas? sonoras?|de peliculas?|de cine|de series|de disney)\b/], ['Worship', /\b(cristianas?|alabanzas?|adoracion|de misa|de iglesia|gospel)\b/],
  ['Acoustic', /\b(acusticas?|acusticos?)\b/], ['Country', /\bcountry\b/], ['Blues', /\bblues\b/], ['Jazz', /\bjazz\b/], ['Reggae', /\breggae\b/], ['Indie', /\bindie\b/], ['Folk', /\bfolk\b/], ['Rock', /\b(rock|rockeras?|roqueras?)\b/], ['Pop', /\bpop\b/],
];
const NOTES = { do: 'C', re: 'D', mi: 'E', fa: 'F', sol: 'G', la: 'A', si: 'B', c: 'C', d: 'D', e: 'E', f: 'F', g: 'G', a: 'A', b: 'B' };
const SAME = { 'D#': 'Eb', 'A#': 'Bb', Gb: 'F#', 'C#': 'Db', 'G#': 'Ab' };
const FILLER = /\b(canciones|cancion|temas?|musica|algo|alguna|algunas|quiero|querria|busco|buscame|ponme|pon|dame|ensename|recomiendame|para|tocar|tocarlas|cantar|cantarlas|aprender|con|la|el|las|los|guitarra|piano|ukelele|bajo|que|sean|sea|son|y|e|de|del|en|un|una|unas|unos|mas|me|por favor|tono|a|al|genero|estilo|tipo|buenas|conocidas|famosas|tengan|lleven)\b/g;

/**
 * @param {string} query
 * @returns {{change: object, count: number, rest: string, like: string}|null} `change`, los filtros que pide; `count`, cuántas cosas
 *   ha entendido; `rest`, lo que no; `like`, el título al que se tienen que parecer. null si no pide nada
 */
export function readAsk(query) {
  let text = ` ${plain(query)} `; const change = {}; let count = 0;
  const [, like] = text.match(/\b(?:parecidas? a|similares? a|del estilo de|al estilo de|tipo) (.{3,}?) $/) || []; if (like) return { change, count: 1, rest: '', like: like.trim() };
  const take = (pattern, extra) => { if (!pattern.test(text)) return false; text = text.replace(pattern, ' '); Object.assign(change, extra); count += 1; return true; };
  const [said, note, altered, mode] = text.match(/\ben (?:tono de )?(do|re|mi|fa|sol|la|si|[a-g])(?: (sostenido|bemol))?(?: (mayor|menor))?\b/) || [];
  if (said) { const root = `${NOTES[note]}${altered === 'sostenido' ? '#' : altered === 'bemol' ? 'b' : ''}`; take(new RegExp(`\\b${said}\\b`), { key: `${SAME[root] || root}${mode === 'menor' ? 'm' : ''}` }); }
  for (const [pattern, extra] of SAYS) take(pattern, extra);
  for (const [genre, pattern] of GENRES) if (take(pattern, { genre })) break;
  const rest = text.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  return count ? { change, count, rest, like: '' } : null;
}

/** Para dar ideas de lo que se puede pedir. */
export const ASK_IDEAS = ['rock fácil en español', 'lentas en sol', 'pop con pocos acordes', 'parecidas a Zombie'];
