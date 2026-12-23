/**
 * @file SheetFormats.js
 * @description Conversión entre los formatos en los que circulan los cifrados:
 *  - ChordPro ({title: …}, {soc} … {eoc}, [C]letra) — OnSong, SongbookPro, ChordSheetJS.
 *  - Acordes encima de la letra, alineados por columnas — lo que se copia de
 *    Ultimate Guitar, Cifra Club o un PDF.
 *  - El formato de la app: acordes en línea ([C]letra) y secciones [Verse 1].
 */
import { SECTION_WORD } from '../../data/catalog/HarmonyCheck.js';
import { parseChord } from '../../tools/chord/ChordTheory.js';
import { readStanzaLine, writeChordLines } from '../../tools/chord/StanzaLine.js';
import { ChordProParser } from './ChordProParser.js';

const CHORD_TOKEN = /^([A-G][#b]?(?:maj|min|dim|aug|sus|add|m|M|[#b]?\d+|\+|°|\(|\))*(?:\/[A-G][#b]?)?)$/;
/** "(Esus4)" se lee como Esus4: los paréntesis marcan un acorde opcional. */
const unwrap = token => token.replace(/^\((.+)\)$/, '$1');
const FILLER = /^(\||\|\||-+|x\d+|\(x\d+\)|\d+x|N\.?C\.?|%|\/+|\.+)$/i;

const ENVIRONMENTS = {
  start_of_chorus: 'Chorus', soc: 'Chorus',
  start_of_verse: 'Verse', sov: 'Verse',
  start_of_bridge: 'Bridge', sob: 'Bridge',
  start_of_tab: 'Tab', sot: 'Tab',
};
const META_KEYS = {
  title: 'title', t: 'title', artist: 'artist', subtitle: 'artist', st: 'artist', composer: 'composer',
  key: 'key', capo: 'capo', tempo: 'tempo', time: 'timeSignature', copyright: 'credit',
};

function isChordToken(token) {
  const match = CHORD_TOKEN.exec(unwrap(token));
  return !!match && !!parseChord(match[1]);
}

/** Una línea solo con acordes (y separadores como | o x2). */
export function isChordLine(line) {
  const tokens = String(line).trim().split(/\s+/).filter(Boolean);
  const chords = tokens.filter(isChordToken);
  return chords.length > 0 && tokens.every(token => isChordToken(token) || FILLER.test(token));
}

function chordsWithColumns(line) {
  const out = [];
  for (const match of String(line).matchAll(/\S+/g)) {
    const token = CHORD_TOKEN.exec(unwrap(match[0]));
    if (token && parseChord(token[1])) out.push({ column: match.index + (match[0].startsWith('(') ? 1 : 0), chord: token[1] });
  }
  return out;
}

/** Inserta los acordes de una línea encima en la letra de debajo, por columna. */
export function mergeChordLine(chordLine, lyricLine) {
  let text = String(lyricLine).replace(/\s+$/, '');
  const chords = chordsWithColumns(chordLine);
  const last = chords.at(-1);
  if (last && last.column > text.length) text = text.padEnd(last.column, ' ');
  // A chord over a gap belongs to the syllable that follows it.
  const placed = chords.map(({ column, chord }, index) => {
    const limit = index + 1 < chords.length ? chords[index + 1].column : text.length;
    let at = column;
    while (at < limit && text[at] === ' ') at++;
    return { column: at < limit ? at : column, chord };
  });
  for (const { column, chord } of placed.reverse()) {
    text = `${text.slice(0, column)}[${chord}]${text.slice(column)}`;
  }
  // Los acordes que caían pasado el final quedan separados por un espacio.
  return text.replace(/\s+(?=\[)/g, match => (match.length > 1 ? ' ' : match)).replace(/\s+$/, '');
}

const SECTION_NAME = '(?:pre[- ]?(?:chorus|coro|estribillo)|intro|verse|verso|estrofa|chorus|coro|estribillo|bridge|puente|outro|final|interlude|interludio|solo|instrumental|tag|refrain|refrán|coda|hook|break|riff)';
const SECTION_LINE = new RegExp(`^\\s*(\\[)?\\s*(${SECTION_NAME}(?:\\s*\\d+)?)\\s*(\\])?\\s*(:)?\\s*$`, 'i');

/** "Verse 1:", "[Chorus]", "Estribillo" → "[Verse 1]"…; una letra que empieza por "Solo…" no. */
function sectionLabel(line) {
  const match = SECTION_LINE.exec(line);
  if (!match || !SECTION_WORD.test(match[2])) return null;
  const name = match[2].trim().replace(/\s+/g, ' ');
  return `[${name.charAt(0).toUpperCase()}${name.slice(1)}]`;
}

/**
 * Normaliza un cifrado pegado en cualquiera de los formatos al de la app.
 * @returns {{ lyricsChords: string, meta: Record<string,string>, format: 'chordpro'|'chords-over-lyrics'|'inline'|'plain' }}
 */
export function normalizeImportedSheet(input) {
  const lines = String(input || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const meta = {};
  const out = [];
  let sawDirective = false;
  let sawChordOverLyrics = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const directive = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(line);
    if (directive) {
      sawDirective = true;
      const name = directive[1].toLowerCase();
      const value = (directive[2] || '').trim();
      if (META_KEYS[name]) { if (value) meta[META_KEYS[name]] = value; continue; }
      if (ENVIRONMENTS[name]) { out.push(`[${value || ENVIRONMENTS[name]}]`); continue; }
      if ((name === 'c' || name === 'comment' || name === 'ci' || name === 'comment_italic') && value) {
        out.push(sectionLabel(value) || `[${value}]`);
      }
      continue; // {eoc}, {eov}, {new_page}… no tienen equivalente visual.
    }
    const label = sectionLabel(line);
    if (label) { out.push(label); continue; }
    if (isChordLine(line)) {
      const next = lines[i + 1];
      const nextIsLyric = next !== undefined && next.trim() !== '' && !isChordLine(next) && !sectionLabel(next) && !/^\s*\{/.test(next) && !/\[[A-G]/.test(next);
      if (nextIsLyric) {
        sawChordOverLyrics = true;
        out.push(mergeChordLine(line, next));
        i++;
      } else {
        out.push(chordsWithColumns(line).map(({ chord }) => `[${chord}]`).join(' '));
      }
      continue;
    }
    out.push(line.replace(/\s+$/, ''));
  }
  const lyricsChords = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const format = sawDirective ? 'chordpro' : sawChordOverLyrics ? 'chords-over-lyrics' : /\[[A-G]/.test(lyricsChords) ? 'inline' : 'plain';
  return { lyricsChords, meta, format };
}

const ENV_FOR = [
  [/^(chorus|coro|estribillo|refrain|refrán)/i, ['{start_of_chorus: %s}', '{end_of_chorus}']],
  [/^(verse|verso|estrofa)/i, ['{start_of_verse: %s}', '{end_of_verse}']],
  [/^(bridge|puente)/i, ['{start_of_bridge: %s}', '{end_of_bridge}']],
];

/**
 * Exporta una canción a ChordPro, con la transposición y la cejilla tal como
 * se ven en pantalla, para abrirla en OnSong, SongbookPro o cualquier editor. `tone`: el tono de la hoja.
 */
export function toChordPro(song, { semitones = 0, capoFret = 0, tone = null } = {}) {
  const head = [`{title: ${song.title || 'Sin título'}}`];
  if (song.artist) head.push(`{artist: ${song.artist}}`);
  if (song.key) head.push(`{key: ${song.key}}`);
  if (song.tempo) head.push(`{tempo: ${song.tempo}}`);
  if (song.timeSignature) head.push(`{time: ${song.timeSignature}}`);
  if (capoFret > 0) head.push(`{capo: ${capoFret}}`);
  if (song.credit) head.push(`{copyright: ${song.credit}}`);
  const body = [];
  let close = null;
  const endSection = () => { if (close) body.push(close); close = null; };
  for (const written of String(song.lyricsChords || '').split(/\r?\n/)) {
    // Los acordes por estrofa son cosa de esta app: fuera van como una línea de acordes.
    const groups = readStanzaLine(written);
    const raw = groups ? writeChordLines(groups) : written;
    const line = raw.trim();
    const section = /^\[([^\[\]]+)\]$/.exec(line);
    if (section && !parseChord(section[1])) {
      endSection();
      const env = ENV_FOR.find(([pattern]) => pattern.test(section[1]));
      if (env) { body.push(env[1][0].replace('%s', section[1])); close = env[1][1]; }
      else body.push(`{comment: ${section[1]}}`);
      continue;
    }
    if (!line) { endSection(); body.push(''); continue; }
    body.push(raw.replace(/\[([^\[\]]+)\]/g, (match, chord) => (parseChord(chord)
      ? `[${ChordProParser.transposeChord(chord, semitones, capoFret, tone)}]` : match)));
  }
  endSection();
  return `${head.join('\n')}\n\n${body.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}
