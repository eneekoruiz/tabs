/**
 * @file SongImport.js
 * @description Lee las canciones que alguien se trae de otro sitio (favoritas, listas o historial) y busca cuáles están en la
 * biblioteca. Entiende los CSV de Exportify, TuneMyMusic, Soundiiz, Shazam y Last.fm, los datos que dan Spotify y YouTube
 * Music, las listas M3U, la biblioteca de Apple Music y un texto pegado con una canción por línea.
 */
import { normalizeSongText as plain } from './catalog/SongIdentity.js';

const TITLES = ['track name', 'track title', 'song title', 'song name', 'title', 'track', 'song', 'name', 'nombre de la cancion', 'cancion', 'titulo', 'nombre', 'tema'];
const ARTISTS = ['artist name s', 'artist names', 'artist name', 'artist name 1', 'artist', 'artists', 'album artist', 'nombre del artista', 'artista', 'artistas'];
const LISTS = ['playlist name', 'playlist', 'lista'];

/** Las filas de un CSV, con sus comillas y los saltos de línea que lleven dentro. */
export function readCsv(text) {
  const head = text.slice(0, 2000).split('\n').slice(0, 3).join('\n').replace(/"[^"]*"/g, ''); const separator = ['\t', ';', ','].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = []; let row = []; let cell = ''; let inside = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inside) { if (char !== '"') cell += char; else if (text[i + 1] === '"') { cell += '"'; i += 1; } else inside = false; }
    else if (char === '"' && !cell) inside = true; else if (char === separator) { row.push(cell); cell = ''; } else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (char !== '\r') cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(cells => cells.map(value => value.trim())).filter(cells => cells.some(Boolean));
}

const isDate = value => /\d{4}/.test(value) && !Number.isNaN(Date.parse(value));
function fromTable(rows) {
  for (let i = 0; i < Math.min(5, rows.length); i += 1) {
    const names = rows[i].map(plain); const column = wanted => { for (const name of wanted) { const at = names.indexOf(name); if (at >= 0) return at; } return -1; };
    const title = column(TITLES); const artist = column(ARTISTS); if (title < 0 || artist < 0 || title === artist) continue;
    const list = column(LISTS); return rows.slice(i + 1).map(cells => ({ title: cells[title] || '', artist: cells[artist] || '', list: list < 0 ? '' : cells[list] || '' }));
  }
  // Sin cabecera: el historial de Last.fm es «artista, álbum, canción, fecha»; lo demás, dos columnas en cualquier orden.
  if (rows[0]?.length === 4 && isDate(rows[0][3])) return rows.map(([artist, , title]) => ({ title, artist }));
  return rows.filter(cells => cells.length > 1).map(([title, artist]) => ({ title, artist, isEither: true }));
}

const nameOf = value => (typeof value === 'string' ? value : Array.isArray(value) ? nameOf(value[0]) : value?.name || '');
/** En los datos de Spotify, YouTube Music y parecidos cada servicio lo guarda a su manera: se busca todo lo que tenga canción y artista. */
function fromJson(node, out = []) {
  if (Array.isArray(node)) { node.forEach(item => fromJson(item, out)); return out; }
  if (!node || typeof node !== 'object') return out;
  if (/YouTube Music/.test(node.header || '') && node.subtitles?.[0]) { out.push({ title: String(node.title || '').replace(/^(Watched|Has visto|Has escuchado|Listened to)\s+/i, ''), artist: String(node.subtitles[0].name || '').replace(/ - (Topic|Tema)$/i, '') }); return out; }
  const title = node.trackName ?? node.master_metadata_track_name ?? node.title ?? (typeof node.track === 'string' ? node.track : null) ?? (node.artist || node.artists ? node.name : null);
  const artist = nameOf(node.artistName ?? node.master_metadata_album_artist_name ?? node.artist ?? node.artists);
  if (typeof title === 'string' && title && artist) { out.push({ title, artist }); return out; }
  Object.values(node).forEach(value => fromJson(value, out)); return out;
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = text => text.replace(/&(#x?[\da-f]+|\w+);/gi, (all, code) => (code[0] === '#' ? String.fromCodePoint(code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))) : entities[code] ?? all));
const fromXml = text => [...text.matchAll(/<dict>((?:(?!<\/?dict>)[\s\S])*)<\/dict>/g)].map(([, body]) => { const value = key => decode(body.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`))?.[1] || ''); return { title: value('Name'), artist: value('Artist') }; });

/** Una canción por línea: «Artista - Título» o al revés, con o sin número delante. */
const fromLines = text => text.split(/\r?\n/).flatMap(line => {
  const named = line.replace(/^#EXTINF:[^,]*,/, '').trim(); if (!named || named.startsWith('#') || (line.startsWith('/') && !line.includes(' - '))) return [];
  const parts = named.replace(/^\s*(\d{1,4}[.)]\s+|[-•*·]\s+)/, '').split(/\t+|\s+[-–—|]\s+/); if (parts.length > 1) return [{ artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim(), isEither: true }];
  const [, title, artist] = named.match(/^(.+?)\s+by\s+(.+)$/i) || []; return title ? [{ title, artist }] : [];
});

/**
 * @param {string} text @param {string} [fileName]
 * @returns {Array<{title: string, artist: string, plays: number, list?: string, isEither?: boolean}>} sin repetir; `plays`, las veces que sale. `isEither`: no se sabe cuál es cuál
 */
export function readSongs(text, fileName = '') {
  const body = String(text).replace(/^\uFEFF/, '').trim(); let rows = [];
  if (/^[[{]/.test(body)) { try { rows = fromJson(JSON.parse(body)); } catch { rows = []; } }
  else if (/^<\?xml|^<!DOCTYPE plist/i.test(body)) rows = fromXml(body);
  else if (/^#EXTM3U/.test(body) || /\.m3u8?$/i.test(fileName)) rows = fromLines(body);
  else { const table = readCsv(body); const isTable = /\.(csv|tsv)$/i.test(fileName) || table.slice(0, 5).some(cells => cells.some(cell => TITLES.includes(plain(cell))) && cells.some(cell => ARTISTS.includes(plain(cell)))); rows = isTable ? fromTable(table) : fromLines(body); }
  const seen = new Map();
  for (const row of rows) { const title = row.title.trim(); const artist = row.artist.trim(); if (!title || !artist) continue; const key = `${plain(title)}|${plain(artist)}`; const before = seen.get(key); if (before) before.plays += 1; else seen.set(key, { ...row, title, artist, plays: 1 }); }
  return [...seen.values()];
}

const titlesOf = title => [title, title.replace(/\s*[([][^)\]]*[)\]]/g, ''), title.replace(/\s+-\s+.*$/, ''), title.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, ''), title.replace(/\s+(feat|ft|con)\.?\s.*$/i, '')];
const artistsOf = artist => { const list = artist.split(/\s*(?:,|;|\/|&| feat\.? | ft\.? | featuring | x | con )\s*/i).filter(Boolean); return [artist, ...list, ...list.map(name => name.replace(/^the /i, '')), ...list.map(name => `The ${name}`)]; };

/**
 * Las que están en la biblioteca, en su orden, y las que no.
 * @param {ReturnType<typeof readSongs>} rows @param {(title: string, artist: string) => object|null} find
 */
export function matchSongs(rows, find) {
  const found = []; const missing = []; const used = new Set();
  const search = (title, artist) => { for (const by of new Set(artistsOf(artist))) for (const name of new Set(titlesOf(title))) { const song = name.trim() && find(name.trim(), by.trim()); if (song) return song; } return null; };
  for (const row of rows) { const song = search(row.title, row.artist) || (row.isEither ? search(row.artist, row.title) : null); if (!song) missing.push(row); else if (!used.has(song.id)) { used.add(song.id); found.push({ song, plays: row.plays }); } }
  return { found, missing };
}
