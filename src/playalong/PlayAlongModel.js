// Play Along: convierte un cifrado ChordPro ("[Em]Letra [C]más letra") en una rejilla de compases
// con celdas de rasgueo, acordes y letra repartida bajo las celdas. Es una función pura: no toca el DOM
// ni el audio, así la vista, el motor y los tests leen exactamente la misma rejilla.
import { parseChord, transposeChordName } from '../tools/chord/ChordTheory.js';
import { inOrder, readStanzaLine } from '../tools/chord/StanzaLine.js';
import { spellChord } from '../tools/chord/ChordSpelling.js';
import { sheetKey } from '../data/catalog/HarmonyCheck.js';

const CHORD_TOKEN = /\[([^\]]+)\]/g;
const SECTION_LINE = /^\s*\[([^\]]+)\]\s*$/;
const DIRECTIVE = /^\s*\{(?:c|comment|start_of_|soc|sov|soc|so[a-z]*)[:\s]?\s*([^}]*)\}\s*$/i;

export const SECTION_NAMES = [
  [/^intro/i, 'Intro'], [/^(verse|verso|estrofa)/i, 'Estrofa'], [/^pre[-\s]?(chorus|coro|estribillo)/i, 'Pre-estribillo'],
  [/^post[-\s]?(chorus|coro|estribillo)/i, 'Post-estribillo'], [/^(chorus|coro|estribillo|refrain)/i, 'Estribillo'],
  [/^(bridge|puente)/i, 'Puente'], [/^(outro|final|coda|ending)/i, 'Final'], [/^(solo|instrumental)/i, 'Solo'],
  [/^(interlude|interludio)/i, 'Interludio'], [/^(hook|gancho)/i, 'Gancho'],
];

// Patrones de mano derecha. Una celda es una corchea. Rasgueo: D = abajo, U = arriba,
// "." = deja sonar. Punteo: B = pulgar en el bajo del acorde, T = pulgar en la otra
// cuerda grave, P = dedos en las agudas.
export const STRUM_PATTERNS = Object.freeze({
  simple: [
    { id: 'pop', label: 'Pop', cells: 'D.DU.UDU', hint: 'El clásico: abajo, abajo-arriba, arriba-abajo-arriba.' },
    { id: 'folk', label: 'Folk', cells: 'D.D.DUDU', hint: 'Dos golpes firmes y un remate.' },
    { id: 'ballad', label: 'Balada', cells: 'D...D.DU', hint: 'Deja respirar el acorde.' },
    { id: 'drive', label: 'Corcheas', cells: 'DUDUDUDU', hint: 'Mano constante, para rock y temas rápidos.' },
    { id: 'quarters', label: 'Negras', cells: 'D.D.D.D.', hint: 'Un golpe por pulso: ideal para empezar.' },
    { id: 'whole', label: 'Un golpe', cells: 'D.......', hint: 'Un rasgueo por compás para aprender los cambios.' },
    { id: 'pick', label: 'Punteo', cells: 'BPTPBPTP', hint: 'Pulgar en el bajo y dedos en las agudas, sin parar.' },
  ],
  triple: [
    { id: 'waltz', label: 'Vals', cells: 'D.D.D.', hint: 'Tres pulsos iguales.' },
    { id: 'waltzup', label: 'Vals adornado', cells: 'D.DUDU', hint: 'Primer pulso firme y dos con arriba.' },
    { id: 'whole', label: 'Un golpe', cells: 'D.....', hint: 'Un rasgueo por compás.' },
    { id: 'pick', label: 'Punteo', cells: 'BPTPTP', hint: 'Pulgar y agudas alternando en corcheas, como Blackbird.' },
  ],
  compound: [
    { id: 'sixeight', label: '6/8', cells: 'D.UD.U', hint: 'Dos grandes pulsos de tres.' },
    { id: 'sixeightslow', label: '6/8 lento', cells: 'D..D..', hint: 'Solo los dos pulsos fuertes.' },
    { id: 'arpeggio', label: 'Mecido', cells: 'D.UDUU', hint: 'Balanceo continuo.' },
    { id: 'pick', label: 'Punteo', cells: 'BPPTPP', hint: 'Arpegio de seis: pulgar y dos agudas por pulso.' },
  ],
});

// Colores por acorde (tinta de cuaderno): legibles con texto blanco y distinguibles entre sí.
export const CHORD_COLORS = ['#b3361b', '#234a73', '#3d6b35', '#7a4a8c', '#965a12', '#1f6f6b', '#8c2f55', '#55606e'];

/**
 * Patrón con el que arranca una canción. Un patrón declarado en la ficha manda; si
 * no, se elige por compás y tempo para que la mano derecha tenga el movimiento del
 * original: un 3/4 lento con tres golpes sueltos suena a la mitad de velocidad, y
 * unas corcheas a 180 BPM no hay mano que las siga.
 * @param {{family:string}} meter
 * @param {number} tempo
 * @param {{strumPattern?:string, feel?:string}} song
 */
export function suggestPattern(meter, tempo, song = {}) {
  const list = patternsForMeter(meter);
  const byId = id => list.find(p => p.id === id);
  if (song.strumPattern && byId(song.strumPattern)) return byId(song.strumPattern);
  if (song.feel === 'pick' && byId('pick')) return byId('pick');
  if (meter.family === 'triple') return byId(tempo >= 140 ? 'waltz' : 'waltzup') || list[0];
  if (meter.family === 'compound') return byId(tempo >= 75 ? 'sixeight' : 'arpeggio') || list[0];
  if (tempo >= 168) return byId('quarters') || list[0];
  return byId('pop') || list[0];
}

export function parseMeter(timeSignature) {
  const match = String(timeSignature || '4/4').match(/^(\d{1,2})\/(2|4|8)$/);
  let top = match ? Number(match[1]) : 4;
  const bottom = match ? Number(match[2]) : 4;
  if (!(top >= 2 && top <= 12)) top = 4;
  if (bottom === 8 && top % 3 === 0) {
    // 6/8, 9/8, 12/8: el pulso es la negra con puntillo (tres corcheas).
    return { label: `${top}/8`, beatsPerBar: top / 3, cellsPerBeat: 3, cellsPerBar: top, family: 'compound' };
  }
  const beats = bottom === 8 ? Math.max(2, Math.round(top / 2)) : bottom === 2 ? top * 2 : top;
  return { label: `${top}/${bottom}`, beatsPerBar: beats, cellsPerBeat: 2, cellsPerBar: beats * 2, family: beats === 3 ? 'triple' : 'simple' };
}

export function patternsForMeter(meter) {
  const list = STRUM_PATTERNS[meter.family] || STRUM_PATTERNS.simple;
  if (meter.family !== 'simple' || meter.cellsPerBar === 8) return list;
  // Compases de 2/4, 5/4… adaptan el patrón cortándolo o repitiéndolo.
  return list.map(pattern => ({ ...pattern, cells: pattern.cells.repeat(2).slice(0, meter.cellsPerBar) }));
}

export function sectionLabel(raw) {
  const text = String(raw || '').trim();
  const number = text.match(/(\d+)\s*$/)?.[1];
  for (const [pattern, name] of SECTION_NAMES) if (pattern.test(text)) return number ? `${name} ${number}` : name;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isChordToken(token) {
  return Boolean(parseChord(token.replace(/\*+$/, '')));
}

// Divide una línea en segmentos { chord, text } respetando la letra que va antes del primer acorde.
export function splitLine(raw) {
  const segments = [];
  let lastIndex = 0;
  let current = null;
  let leading = '';
  for (const match of raw.matchAll(CHORD_TOKEN)) {
    const token = match[1].trim();
    if (!isChordToken(token)) continue;
    const before = raw.slice(lastIndex, match.index);
    if (current) current.text += before;
    else leading += before;
    current = { chord: token.replace(/\*+$/, ''), text: '' };
    segments.push(current);
    lastIndex = match.index + match[0].length;
  }
  const tail = raw.slice(lastIndex).replace(/\[[^\]]*\]/g, '');
  if (current) current.text += tail;
  else leading += tail;
  segments.forEach(segment => { segment.text = segment.text.replace(/\s+/g, ' ').trim(); });
  return { leading: leading.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim(), segments };
}

function words(text) {
  return text ? text.split(/\s+/).filter(Boolean) : [];
}

// Vocales de los alfabetos que las escriben sueltas; en los demás se cuenta por caracteres.
const VOWELS = /[aeiouyæœøıαεηιουωаеёиоуыэюяіїє]+/g;
const HANGUL = /[\uac00-\ud7a3]/g;
const KANA = /[\u3041-\u30fa]/g;
const JAPANESE = /[\u3041-\u30fa]/;
const SMALL_KANA = /[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/g;
const HAN = /[\u3400-\u9fff\u3005]/g;

// Sílabas cantadas, aproximadas por grupos de vocales. En inglés la "e" final muda
// ("time", "come") no suma; en español sí ("noche"). En coreano cada bloque es una sílaba, en
// japonés cada kana, y un ideograma suele leerse con dos en japonés y con una en chino. Las cifras
// también se cantan: «42» son tres («forty-two») y «1999», cinco o seis.
export function countSyllables(text, english = false) {
  let total = 0; const count = (word, pattern) => (word.match(pattern) || []).length;
  for (const raw of words(text)) {
    for (const [digits] of raw.matchAll(/\p{N}+/gu)) total += Math.floor(digits.length * 1.5);
    if (/[^\u0000-\u024f]/.test(raw)) {
      const eastern = count(raw, HANGUL) + count(raw, KANA) - count(raw, SMALL_KANA) + count(raw, HAN) * (JAPANESE.test(text) ? 2 : 1);
      if (eastern > 0) { total += eastern; continue; }
    }
    let w = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}]/gu, '');
    if (!w) continue;
    if (english && w.length > 3 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) w = w.slice(0, -1);
    // Árabe, hebreo, hindi…: casi ninguna vocal se escribe, así que valen las letras.
    total += Math.max(1, count(w, VOWELS) || (/^[a-z]+$/.test(w) ? 0 : Math.round(w.length / 2)));
  }
  return total;
}

// Ritmo de canto medio, medido sobre las grabaciones del catálogo (LRCLIB): unas 1,1
// sílabas por pulso. Cada canción puede traer el suyo (syllablesPerBeat) y la duración
// real de cada línea (lineBeats), que mandan sobre la estimación.
export const SYLLABLES_PER_BEAT = 1.1;
export const looksEnglish = text => (String(text).match(/\b(the|you|and|your|i'm|don't|love|me|my)\b/gi) || []).length >= 4;

// Reparte palabras entre celdas según su longitud (una palabra larga dura más), sin solaparse:
// cada palabra ocupa desde su celda hasta la de la siguiente. Si hay más palabras que celdas,
// varias comparten celda.
function placeWords(list, startCell, endCell) {
  const span = Math.max(1, endCell - startCell);
  if (!list.length) return [];
  const weights = list.map(word => word.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5);
  const total = weights.reduce((a, b) => a + b, 0);
  const placed = [];
  let acc = 0;
  list.forEach((word, i) => {
    const cell = startCell + Math.min(span - 1, Math.floor((acc / total) * span));
    acc += weights[i];
    const last = placed[placed.length - 1];
    if (last && last.cell === cell) last.text += ` ${word}`;
    else placed.push({ cell, text: word });
  });
  placed.forEach((item, i) => { item.span = Math.max(1, (placed[i + 1]?.cell ?? endCell) - item.cell); });
  return placed;
}

/**
 * Tempo a partir de la duración de la grabación: pulsos de la hoja / minutos.
 * Devuelve null si no hay datos suficientes o el resultado no es creíble.
 * @param {number} barCount
 * @param {{beatsPerBar:number}} meter
 * @param {number} durationSeconds
 */
export function estimateTempoFromDuration(barCount, meter, durationSeconds) {
  if (!Number.isFinite(durationSeconds) || durationSeconds < 60 || durationSeconds > 900) return null;
  if (!Number.isFinite(barCount) || barCount < 16) return null;
  const bpm = (barCount * meter.beatsPerBar * 60) / durationSeconds;
  if (bpm < 60 || bpm > 200) return null;
  return Math.round(bpm);
}

// "x2", "(x 4)", "×3" al final de una línea de acordes: la línea se toca esas veces.
const REPEAT = /\s*\(?\s*[x×]\s?([2-9]|[1-9]\d{1,2})\s*\)?\s*$/i;

/** Una línea con solo «♪» o puntos suspensivos marca un trozo instrumental: no hay nada que cantar. */
export const isSung = text => /[\p{L}\p{N}]/u.test(text);

/** Con menos música que esta antes de cantar no da tiempo a coger el tono. */
export const ENTRY_SECONDS = 4.5;

const median = list => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };
const distance = (a, b) => Math.abs(Math.log2(a / b));

/** Lo que hay en una hoja, por orden: secciones, líneas que se cantan y líneas de acordes solos. */
function readSheet(source) {
  const lines = [];
  let hasChords = false;
  let stanza = null; // los acordes de la estrofa que se está leyendo, si van por estrofa
  let opens = true; // si el verso que viene es el primero de su estrofa
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/\t/g, ' ');
    if (!line.trim()) { stanza = null; opens = true; continue; }
    const groups = readStanzaLine(line);
    if (groups) { stanza = groups.length ? { chords: inOrder(groups) } : null; hasChords ||= Boolean(stanza); continue; }
    const directive = line.match(DIRECTIVE);
    if (directive) { if (directive[1].trim()) lines.push({ section: sectionLabel(directive[1]), raw: directive[1].trim() }); continue; }
    const mark = line.match(SECTION_LINE);
    if (mark && !isChordToken(mark[1].trim())) { stanza = null; opens = true; lines.push({ section: sectionLabel(mark[1]), raw: mark[1].trim() }); continue; }

    const { leading, segments } = splitLine(line);
    // El texto se toma de la línea sin acordes: un acorde a mitad de palabra ("a[Am]gain")
    // no la parte en dos.
    const written = line.replace(CHORD_TOKEN, '').replace(REPEAT, '').replace(/\s+/g, ' ').trim();
    const text = isSung(written) ? written : '';
    if (segments.length) {
      const times = text ? 1 : Number(line.match(REPEAT)?.[1]) || 1;
      if (!text) segments.forEach(segment => { segment.text = ''; });
      else if (leading) segments[0].text = `${leading} ${segments[0].text}`.trim();
      lines.push({ segments, text, times, opens });
      hasChords = true;
    } else if (text) lines.push({ segments, text, times: 1, stanza, opens });
    if (text) opens = false;
  }
  return hasChords ? lines : lines.filter(line => line.section !== undefined);
}

/**
 * Las segundas voces se cantan sobre los compases del verso de antes (o del siguiente, si abren la
 * estrofa): su letra va con la de ese verso y no alargan la canción.
 */
function joinWithin(lines, sungLines, within) {
  const inside = new Set(within.map(index => sungLines[index]));
  const near = (index, step) => { let i = index + step; while (sungLines[i] && inside.has(sungLines[i])) i += step; return sungLines[i]; };
  let opening = false; const put = [];
  sungLines.forEach((line, index) => {
    opening = line.opens || (opening && inside.has(sungLines[index - 1]));
    if (!inside.has(line)) return;
    const host = opening ? near(index, 1) : near(index, -1);
    if (host) put.push({ line, host, first: opening }); else inside.delete(line);
  });
  const join = (host, text, first) => {
    const segment = host.segments.at(first ? 0 : -1); const both = own => (first ? [text, own] : [own, text]).filter(Boolean).join(' ');
    host.text = both(host.text); if (segment) segment.text = both(segment.text);
  };
  for (const { line, host } of put.filter(({ first }) => !first)) join(host, line.text, false);
  for (const { line, host } of put.filter(({ first }) => first).reverse()) join(host, line.text, true);
  return lines.filter(line => !inside.has(line));
}

/** Las palabras de un verso entre sus acordes, según lo que dura cada uno. */
function dealWords(list, units) {
  const size = word => word.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5;
  const total = list.reduce((sum, word) => sum + size(word), 0); const length = units.reduce((a, b) => a + b, 0);
  const texts = units.map(() => []); let done = 0; let k = 0; let edge = units[0];
  for (const word of list) {
    while (k < units.length - 1 && done / total * length >= edge - .01) { k += 1; edge += units[k]; }
    texts[k].push(word); done += size(word);
  }
  return texts.map(words => words.join(' '));
}

/**
 * Acordes que se dan por estrofa: se sabe su orden, no en qué palabra entra cada uno. Se reparten por
 * igual entre los versos, cambiando en el compás o en su mitad. Si la hoja solo escribe una vuelta de
 * lo que se repite, se dan las que hagan falta para que un acorde dure lo que suele en la canción.
 */
function spreadStanzas(sungLines, unitsPerBar) {
  const stanzas = new Map();
  for (const line of sungLines) if (line.stanza) { if (!stanzas.has(line.stanza)) stanzas.set(line.stanza, []); stanzas.get(line.stanza).push(line); }
  if (!stanzas.size) return;
  // Sin medir en la grabación solo se conocen las sílabas: los versos de una estrofa suelen durar lo
  // mismo, y uno, dos o cuatro compases.
  for (const lines of stanzas.values()) if (lines.filter(line => line.timed).length * 2 < lines.length) {
    const typical = median(lines.map(line => line.beats)) || unitsPerBar;
    const bars = 2 ** Math.max(0, Math.round(Math.log2(typical / unitsPerBar)));
    for (const line of lines) line.units = [Math.max(1, Math.round(line.beats / typical)) * bars * unitsPerBar];
  }
  const beatsOf = lines => lines.reduce((sum, line) => sum + line.units[0], 0);
  const cost = (beats, chords, each) => {
    const rounds = Math.max(1, Math.round(beats / (chords * each)));
    return Math.abs(Math.log2(beats / (chords * each * rounds))) + (rounds > 1 ? .3 : 0);
  };
  const costs = [[unitsPerBar, 0], [unitsPerBar / 2, .15], [unitsPerBar * 2, .3]].filter(([each]) => Number.isInteger(each))
    .map(([each, less]) => [each, less * stanzas.size + [...stanzas].reduce((sum, [{ chords }, lines]) => sum + cost(beatsOf(lines), chords.length, each), 0)]);
  const [usual] = costs.reduce((best, option) => (option[1] < best[1] - .01 ? option : best));
  for (const [{ chords }, lines] of stanzas) {
    const beats = beatsOf(lines);
    const rounds = Math.max(1, Math.round(beats / (chords.length * usual)));
    // Más de un acorde por pulso no hay quien lo toque: se queda con los primeros que quepan.
    const names = Array.from({ length: rounds }, () => chords).flat().slice(0, beats);
    const grid = [unitsPerBar, unitsPerBar / 2, 1].find(step => Number.isInteger(step) && names.length * step <= beats) || 1;
    const starts = names.map((_, i) => Math.round(i * beats / names.length / grid) * grid);
    let from = 0;
    for (const line of lines) {
      const to = from + line.units[0];
      const inside = names.map((chord, i) => ({ chord, start: Math.max(from, starts[i]), end: Math.min(to, starts[i + 1] ?? beats), held: starts[i] < from })).filter(({ start, end }) => end > start);
      line.units = inside.map(({ start, end }) => end - start);
      const texts = dealWords(words(line.text), line.units);
      line.segments = inside.map(({ chord, held }, i) => ({ chord, text: texts[i], held }));
      from = to;
    }
  }
}

/**
 * Ajusta un trozo instrumental a lo que dura en el disco. Las hojas suelen escribir una sola vuelta
 * de lo que se repite, o dos de lo que suena una.
 * @returns {{times:number, keep:number}} vueltas que se dan y pulsos que se tocan de cada una
 */
function fitBlock(beats, wanted, { bar, min }) {
  if (!(wanted > 0) || !(beats > 0)) return { times: 1, keep: beats };
  const target = Math.max(wanted, min);
  if (beats > target * 1.4) {
    // Compases enteros y, si caben, pares: las frases van de dos en dos.
    let bars = Math.max(1, Math.round(target / bar));
    while (bars * bar < min) bars += 1;
    if (bars % 2 && (bars + 1) * bar < beats) bars += 1;
    return { times: 1, keep: Math.min(beats, bars * bar) };
  }
  const times = [1, 2, 3, 4, 6, 8].reduce((best, n) => (distance(beats * n, wanted) < distance(beats * best, wanted) - .01 ? n : best));
  return { times, keep: beats };
}

/**
 * @param {{lyricsChords?:string, chordpro?:string, tempo?:number, timeSignature?:string, duration?:number}} song
 * @param {{transpose?:number, barsPerChord?:number, timing?:object}} options `timing`: ritmo medido en
 *   la grabación (RecordingTiming.js)
 */
export function buildPlayAlong(song = {}, { transpose = 0, barsPerChord = 1, timing = null } = {}) {
  const meter = parseMeter(song.timeSignature);
  const tempoValue = Number(song.tempo);
  const tempoKnown = Number.isFinite(tempoValue) && tempoValue >= 40 && tempoValue <= 240;
  const perChord = Math.max(1, Math.min(4, Math.round(barsPerChord)));
  const unitCells = meter.cellsPerBeat;
  const unitsPerBar = meter.beatsPerBar;
  const source = String(song.lyricsChords || song.chordpro || '');
  const english = looksEnglish(source.replace(/\[[^\]]*\]/g, ' '));
  // Tempo. Una medida de la grabación trae el tempo con el que se midió: sin tempo en la
  // ficha se usa ese; con otro tempo (corregido con «Marcar»), los pulsos de cada línea
  // se reescalan para que sigan durando los mismos segundos que en el disco.
  const timingTempo = Number(timing?.tempo) >= 30 && Number(timing?.tempo) <= 260 ? Number(timing.tempo) : null;
  let tempoSource = tempoKnown ? 'sheet' : timingTempo ? 'recording' : 'default';
  let tempo = tempoKnown ? tempoValue : timingTempo || 100;
  // En 6/8, 9/8 o 12/8 el pulso es la negra con puntillo (tres corcheas). Un tempo de
  // más de 110 en esos compases viene contado en corcheas: tal cual, la mano derecha
  // iría al triple de velocidad.
  if (tempoKnown && meter.family === 'compound' && tempo > 110) { tempo = Math.round(tempo / 3); tempoSource = 'sheet-eighths'; }
  const beatScale = timingTempo ? tempo / timingTempo : 1;
  const spbValue = Number(timing?.syllablesPerBeat ?? song.syllablesPerBeat) / beatScale;
  const syllablesPerBeat = spbValue >= 0.3 && spbValue <= 5 ? spbValue : SYLLABLES_PER_BEAT;
  const measured = beats => (Number(beats) > 0 ? Number(beats) * beatScale : null);
  const lineBeats = (Array.isArray(timing?.lineBeats) ? timing.lineBeats : Array.isArray(song.lineBeats) ? song.lineBeats : []).map(measured);
  // Pulsos que dura una línea cantada: lo que dura en la grabación si se ha medido; si
  // no, sus sílabas al ritmo de canto de la canción.
  const lineBeatsFor = (index, syllables) => {
    const known = Number(lineBeats[index]);
    return known > 0 ? known : syllables / syllablesPerBeat;
  };

  // ── Cuánto dura cada línea, en pulsos ──
  let lines = readSheet(source);
  let sungLines = lines.filter(line => line.text);
  // Si se han medido los pulsos de cada acorde en la grabación, no hay nada que calcular.
  const withChords = lines.filter(line => line.segments?.length);
  const exact = Array.isArray(timing?.beats) && timing.beats.length === withChords.length
    && withChords.every(({ segments }, i) => timing.beats[i].length === segments.length && timing.beats[i].reduce((a, b) => a + b, 0) % unitsPerBar === 0);
  if (exact) withChords.forEach((line, i) => { line.units = [...timing.beats[i]]; });
  sungLines.forEach((line, index) => { line.lyric = index; });
  if (exact && timing.within?.length) { lines = joinWithin(lines, sungLines, timing.within); sungLines = lines.filter(line => line.text); }
  sungLines.forEach(line => {
    const index = line.lyric;
    if (line.units) return;
    const { segments } = line;
    if (!segments.length) {
      // Línea sin acordes: el último acorde sigue sonando lo que dure la línea.
      const beats = lineBeatsFor(index, countSyllables(line.text, english));
      line.units = [Math.max(1, Math.round(beats / unitsPerBar)) * unitsPerBar];
      if (line.stanza) { line.beats = beats; line.timed = lineBeats[index] > 0; }
      return;
    }
    // La línea dura lo que se tarda en cantarla (o lo que dura en la grabación) y cada
    // acorde se lleva la parte de la letra que suena con él. Un acorde sin letra dentro
    // de una línea cantada es un remate de pulso y medio.
    const weights = segments.map(segment => (words(segment.text).length ? countSyllables(segment.text, english) : syllablesPerBeat * 1.5));
    const sungSyllables = weights.reduce((a, b) => a + b, 0) || 1;
    const barsWanted = Math.round(lineBeatsFor(index, sungSyllables) / unitsPerBar);
    const target = Math.max(Math.ceil(segments.length / unitsPerBar), barsWanted, 1) * unitsPerBar;
    const exact = weights.map(w => (w / sungSyllables) * target);
    let units = exact.map(x => Math.max(1, Math.floor(x)));
    let spare = target - units.reduce((a, b) => a + b, 0);
    const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
    for (let k = 0; spare > 0; k = (k + 1) % order.length, spare -= 1) units[order[k][1]] += 1;
    // Si el mínimo de un pulso por acorde se pasó del total, se descuenta de los largos.
    for (let k = 0; spare < 0; k += 1) {
      const longest = units.indexOf(Math.max(...units));
      if (units[longest] <= 1) break;
      units[longest] -= 1; spare += 1;
    }
    // En compases pares los cambios suelen caer en la parte fuerte (1 y 3 en 4/4): cada
    // frontera se lleva a la mitad de compás más cercana si nadie se queda sin su pulso.
    if (unitsPerBar % 2 === 0) {
      const grid = unitsPerBar / 2;
      let edge = 0;
      const edges = units.map(u => (edge += u));
      for (let k = 0; k < edges.length - 1; k += 1) {
        const prev = k ? edges[k - 1] : 0;
        const near = Math.round(edges[k] / grid) * grid;
        const other = near >= edges[k] ? near - grid : near + grid;
        const fits = x => x > prev && x < edges[k + 1];
        if (edges[k] % grid) edges[k] = fits(near) ? near : fits(other) ? other : edges[k];
      }
      units = edges.map((e, k) => e - (k ? edges[k - 1] : 0));
    }
    line.units = units;
  });
  spreadStanzas(sungLines, unitsPerBar);

  // Los acordes sin letra (la introducción, un solo) duran lo mismo que cuando se canta encima:
  // si en la estrofa cambian a medio compás, en la introducción también.
  const holds = new Map();
  const hold = (key, units) => { if (!holds.has(key)) holds.set(key, []); holds.get(key).push(units); };
  for (const { segments, units } of sungLines) for (let i = 0; i + 1 < segments.length; i += 1) { hold(`${segments[i].chord}>${segments[i + 1].chord}`, units[i]); hold('*', units[i]); }
  const steps = [unitsPerBar / 2, unitsPerBar, unitsPerBar * 2].filter(Number.isInteger);
  for (const line of lines) {
    if (!line.segments || line.text || line.units) continue;
    const names = line.segments.map(segment => segment.chord);
    const same = names.flatMap((name, i) => holds.get(`${name}>${names[i + 1]}`) || []);
    const typical = median(same.length > 1 ? same : holds.get('*') || []) || unitsPerBar;
    const each = steps.reduce((best, step) => (distance(step, typical) < distance(best, typical) - .01 ? step : best), unitsPerBar);
    line.units = names.map(() => each);
    // La línea acaba en la barra de compás: lo que falte lo aguanta el último acorde.
    const over = (each * names.length) % unitsPerBar;
    if (over) line.units[names.length - 1] += unitsPerBar - over;
  }

  // Los trozos instrumentales duran lo que en el disco, si se ha medido.
  const played = [];
  const length = list => list.reduce((sum, units) => sum + units, 0);
  for (let i = 0; i < lines.length;) {
    if (!lines[i].segments || lines[i].text) { played.push(lines[i]); i += 1; continue; }
    let end = i;
    while (end < lines.length && !lines[end].text) end += 1;
    const block = lines.slice(i, end);
    const parts = block.filter(line => line.segments);
    const before = played.findLast(line => line.text);
    const wanted = exact ? null : measured(before ? timing?.breakBeats?.[before.lyric] : end < lines.length ? timing?.leadBeats : null);
    const beats = length(parts.map(line => line.times * length(line.units)));
    const { times, keep } = fitBlock(beats, wanted, { bar: unitsPerBar, min: before ? unitsPerBar : ENTRY_SECONDS * tempo / 60 });
    if (keep < beats) {
      // Se queda el final, que es el que lleva a la letra.
      let left = keep;
      for (const line of [...parts].reverse()) {
        while (line.times > 1 && (line.times - 1) * length(line.units) >= left) line.times -= 1;
        while (line.units.length && line.times * length(line.units) - line.units[0] * line.times >= left) { line.units = line.units.slice(1); line.segments = line.segments.slice(1); }
        const over = length(line.units) % unitsPerBar;
        if (over) line.units[line.units.length - 1] += unitsPerBar - over;
        left -= line.times * length(line.units);
        if (left <= 0) { for (const earlier of parts.slice(0, parts.indexOf(line))) earlier.units = earlier.segments = []; break; }
      }
    }
    const kept = parts.filter(line => line.units.length);
    for (const line of block) {
      if (!line.segments || line.units.length) played.push(line);
      // Las vueltas van seguidas, dentro de su sección.
      if (line === kept.at(-1)) for (let k = 1; k < times; k += 1) played.push(...kept);
    }
    i = end;
  }

  // ── Compases ──
  const lyricLines = [];
  const sections = [];
  const bars = [];
  const rows = [];
  let section = null;
  // Si se empieza a cantar antes del primer acorde, la banda ya está en él.
  const key = transpose ? sheetKey(source) : null;
  const moved = name => (!transpose || !name ? name : key ? spellChord(name, key, transpose) : transposeChordName(name, transpose));
  let lastChord = moved(played.find(line => line.segments?.length)?.segments[0].chord);

  const openSection = (label, raw) => {
    if (section && section.startBar === bars.length) {
      section.label = label; section.raw = raw; return;
    }
    section = { label, raw, startBar: bars.length, endBar: bars.length };
    sections.push(section);
  };

  const newBar = () => {
    const bar = { index: bars.length, slots: [], lyrics: [], section: sections.length - 1, rowStart: false };
    bars.push(bar);
    return bar;
  };

  /** Una fila: los acordes de una línea en sus compases, con la letra debajo. */
  const layRow = (line, segments, units) => {
    const rowBars = [];
    let cursor = 0;
    const baseBar = bars.length;
    segments.forEach((segment, i) => {
      const start = cursor;
      const end = cursor + units[i];
      cursor = end;
      const chord = segment.chord;
      const tied = segment.held;
      lastChord = chord;
      for (let u = start; u < end;) {
        const barOffset = Math.floor(u / unitsPerBar);
        const barIndex = baseBar + barOffset;
        while (bars.length <= barIndex) { const bar = newBar(); rowBars.push(bar.index); }
        const sliceEnd = Math.min(end, (barOffset + 1) * unitsPerBar);
        const from = (u - barOffset * unitsPerBar) * unitCells;
        bars[barIndex].slots.push({ chord, startCell: from, endCell: (sliceEnd - barOffset * unitsPerBar) * unitCells, held: tied || u !== start });
        u = sliceEnd;
      }
      // La letra del segmento se reparte por todas sus celdas, aunque cruce compases.
      const placed = placeWords(words(segment.text), 0, (end - start) * unitCells);
      for (const item of placed) {
        const absolute = start * unitCells + item.cell;
        const barIndex = baseBar + Math.floor(absolute / meter.cellsPerBar);
        const cell = absolute % meter.cellsPerBar;
        bars[barIndex].lyrics.push({ cell, span: Math.min(item.span, meter.cellsPerBar - cell), text: item.text });
      }
    });
    // Por si acaso: la fila termina en la barra de compás.
    const lastBar = bars[bars.length - 1];
    if (lastBar && rowBars.length && lastBar.slots.length && lastBar.slots.at(-1).endCell < meter.cellsPerBar) {
      lastBar.slots.at(-1).endCell = meter.cellsPerBar;
    }
    if (rowBars.length) { bars[rowBars[0]].rowStart = true; rows.push(rowBars); }
  };

  for (const line of played) {
    if (line.section !== undefined) { openSection(line.section, line.raw); continue; }
    if (!section) openSection('Inicio', '');
    const units = line.units.map(u => u * perChord);
    const segments = line.segments.length
      ? line.segments.map(segment => ({ ...segment, chord: moved(segment.chord) }))
      : [{ chord: lastChord, text: line.text, held: true }];
    const startBar = bars.length;
    for (let k = 0; k < line.times; k += 1) layRow(line, segments, units);
    if (line.text) lyricLines.push({ text: line.text, startBar, endBar: bars.length, chords: line.segments.length });
  }

  sections.forEach((s, i) => { s.endBar = sections[i + 1]?.startBar ?? bars.length; s.index = i; });
  const visibleSections = sections.filter(s => s.endBar > s.startBar);
  bars.forEach(bar => { bar.section = Math.max(0, visibleSections.findIndex(s => bar.index >= s.startBar && bar.index < s.endBar)); });

  const chordNames = [];
  bars.forEach(bar => bar.slots.forEach(slot => { if (!chordNames.includes(slot.chord)) chordNames.push(slot.chord); }));
  const colorOf = Object.fromEntries(chordNames.map((name, i) => [name, CHORD_COLORS[i % CHORD_COLORS.length]]));

  // Sin tempo en la ficha: si se conoce la duración de la grabación y la hoja
  // tiene la canción entera, el tempo sale de cuántos pulsos caben en ella. Una
  // hoja que omite repeticiones o solos da algo más lento, así que solo se usa
  // si queda en un rango creíble; si no, 100 BPM y el aviso para marcarlo.
  if (!tempoKnown && !timingTempo) {
    const estimate = estimateTempoFromDuration(bars.length, meter, Number(song.duration));
    if (estimate) { tempo = estimate; tempoSource = 'duration'; }
  }
  const cellSeconds = 60 / (tempo * meter.cellsPerBeat);
  return {
    meter, tempo, tempoKnown, tempoSource, barsPerChord: perChord, syllablesPerBeat,
    // `exact`: se sabe lo que dura cada acorde; `timed`: al menos, lo que dura cada verso.
    exact, timed: exact || lineBeats.some(b => Number(b) > 0),
    english,
    lyricLines,
    bars, rows, sections: visibleSections.map((s, i) => ({ ...s, index: i })),
    chords: chordNames, colorOf,
    totalCells: bars.length * meter.cellsPerBar,
    cellSeconds,
    durationSeconds: bars.length * meter.cellsPerBar * cellSeconds,
  };
}

// Acorde que suena en una celda absoluta.
export function chordAtCell(model, absoluteCell) {
  const bar = model.bars[Math.floor(absoluteCell / model.meter.cellsPerBar)];
  if (!bar) return null;
  const cell = absoluteCell % model.meter.cellsPerBar;
  return bar.slots.find(slot => cell >= slot.startCell && cell < slot.endCell) || bar.slots[bar.slots.length - 1] || null;
}

export function hasPlayableChords(song) {
  const text = String(song?.lyricsChords || song?.chordpro || '');
  for (const match of text.matchAll(CHORD_TOKEN)) if (isChordToken(match[1].trim())) return true;
  return false;
}
