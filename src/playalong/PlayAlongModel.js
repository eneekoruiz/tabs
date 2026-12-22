// Play Along: convierte un cifrado ChordPro ("[Em]Letra [C]más letra") en una rejilla de compases
// con celdas de rasgueo, acordes y letra repartida bajo las celdas. Es una función pura: no toca el DOM
// ni el audio, así la vista, el motor y los tests leen exactamente la misma rejilla.
import { parseChord, transposeChordName } from '../tools/chord/ChordTheory.js';

const CHORD_TOKEN = /\[([^\]]+)\]/g;
const SECTION_LINE = /^\s*\[([^\]]+)\]\s*$/;
const DIRECTIVE = /^\s*\{(?:c|comment|start_of_|soc|sov|soc|so[a-z]*)[:\s]?\s*([^}]*)\}\s*$/i;

export const SECTION_NAMES = [
  [/^intro/i, 'Intro'], [/^(verse|verso|estrofa)/i, 'Estrofa'], [/^pre[-\s]?(chorus|coro|estribillo)/i, 'Pre-estribillo'],
  [/^post[-\s]?(chorus|coro|estribillo)/i, 'Post-estribillo'], [/^(chorus|coro|estribillo|refrain)/i, 'Estribillo'],
  [/^(bridge|puente)/i, 'Puente'], [/^(outro|final|coda|ending)/i, 'Final'], [/^(solo|instrumental)/i, 'Solo'],
  [/^(interlude|interludio)/i, 'Interludio'], [/^(hook|gancho)/i, 'Gancho'],
];

// Patrones de rasgueo: D = abajo, U = arriba, "." = deja sonar. Una celda es una corchea.
export const STRUM_PATTERNS = Object.freeze({
  simple: [
    { id: 'pop', label: 'Pop', cells: 'D.DU.UDU', hint: 'El clásico: abajo, abajo-arriba, arriba-abajo-arriba.' },
    { id: 'folk', label: 'Folk', cells: 'D.D.DUDU', hint: 'Dos golpes firmes y un remate.' },
    { id: 'ballad', label: 'Balada', cells: 'D...D.DU', hint: 'Deja respirar el acorde.' },
    { id: 'drive', label: 'Corcheas', cells: 'DUDUDUDU', hint: 'Mano constante, para rock y temas rápidos.' },
    { id: 'quarters', label: 'Negras', cells: 'D.D.D.D.', hint: 'Un golpe por pulso: ideal para empezar.' },
    { id: 'whole', label: 'Un golpe', cells: 'D.......', hint: 'Un rasgueo por compás para aprender los cambios.' },
  ],
  triple: [
    { id: 'waltz', label: 'Vals', cells: 'D.D.D.', hint: 'Tres pulsos iguales.' },
    { id: 'waltzup', label: 'Vals adornado', cells: 'D.DUDU', hint: 'Primer pulso firme y dos con arriba.' },
    { id: 'whole', label: 'Un golpe', cells: 'D.....', hint: 'Un rasgueo por compás.' },
  ],
  compound: [
    { id: 'sixeight', label: '6/8', cells: 'D.UD.U', hint: 'Dos grandes pulsos de tres.' },
    { id: 'sixeightslow', label: '6/8 lento', cells: 'D..D..', hint: 'Solo los dos pulsos fuertes.' },
    { id: 'arpeggio', label: 'Mecido', cells: 'D.UDUU', hint: 'Balanceo continuo.' },
  ],
});

// Colores por acorde (tinta de cuaderno): legibles con texto blanco y distinguibles entre sí.
export const CHORD_COLORS = ['#b3361b', '#234a73', '#3d6b35', '#7a4a8c', '#965a12', '#1f6f6b', '#8c2f55', '#55606e'];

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
 * @param {{lyricsChords?:string, chordpro?:string, tempo?:number, timeSignature?:string}} song
 * @param {{transpose?:number, barsPerChord?:number}} options
 */
export function buildPlayAlong(song = {}, { transpose = 0, barsPerChord = 1 } = {}) {
  const meter = parseMeter(song.timeSignature);
  const tempoValue = Number(song.tempo);
  const tempoKnown = Number.isFinite(tempoValue) && tempoValue >= 40 && tempoValue <= 240;
  const tempo = tempoKnown ? tempoValue : 90;
  const perChord = Math.max(1, Math.min(4, Math.round(barsPerChord)));
  const half = meter.cellsPerBar / 2;
  const source = String(song.lyricsChords || song.chordpro || '');

  const sections = [];
  const bars = [];
  const rows = [];
  let section = null;
  let lastChord = null;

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

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/\t/g, ' ');
    if (!line.trim()) continue;
    const directive = line.match(DIRECTIVE);
    if (directive) { if (directive[1].trim()) openSection(sectionLabel(directive[1]), directive[1].trim()); continue; }
    const sectionMatch = line.match(SECTION_LINE);
    if (sectionMatch && !isChordToken(sectionMatch[1].trim())) { openSection(sectionLabel(sectionMatch[1]), sectionMatch[1].trim()); continue; }
    if (!section) openSection('Inicio', '');

    const { leading, segments } = splitLine(line);
    // Marcas tipo "x2" o "(x4)" no son letra.
    const cleanLeading = leading.replace(/^\(?x\s?\d+\)?$/i, '').trim();
    if (!segments.length) {
      if (!cleanLeading || !lastChord) continue;
      // Línea sin acordes: el último acorde sigue sonando.
      const count = Math.max(1, Math.ceil(words(cleanLeading).length / 6)) * perChord;
      const lineWords = words(cleanLeading);
      const rowBars = [];
      for (let i = 0; i < count; i += 1) {
        const bar = newBar();
        bar.slots.push({ chord: lastChord, startCell: 0, endCell: meter.cellsPerBar, held: true });
        const from = Math.floor(i * lineWords.length / count);
        const to = Math.floor((i + 1) * lineWords.length / count);
        bar.lyrics = placeWords(lineWords.slice(from, to), 0, meter.cellsPerBar);
        rowBars.push(bar.index);
      }
      bars[rowBars[0]].rowStart = true;
      rows.push(rowBars);
      continue;
    }

    if (cleanLeading) segments[0].text = `${cleanLeading} ${segments[0].text}`.trim();
    // Cada acorde dura medio compás si lleva una o dos palabras y le sigue otro cambio corto;
    // si no, ocupa compases enteros (barsPerChord).
    const isShort = segment => { const n = words(segment?.text).length; return n > 0 && n <= 2; };
    let pendingHalf = false;
    const halves = segments.map((segment, i) => {
      if (perChord === 1 && isShort(segment)) {
        if (pendingHalf) { pendingHalf = false; return 1; }
        if (isShort(segments[i + 1])) { pendingHalf = true; return 1; }
      }
      pendingHalf = false;
      return 2 * perChord;
    });
    // Evitar que un acorde entero empiece a mitad de compás: alargamos el medio anterior.
    let offset = 0;
    halves.forEach((h, i) => {
      if (offset % 2 === 1 && h >= 2) { halves[i - 1] += 1; offset += 1; }
      offset += h;
    });
    if (offset % 2 === 1) halves[halves.length - 1] += 1;

    const rowBars = [];
    let cursorHalf = 0;
    const baseBar = bars.length;
    segments.forEach((segment, i) => {
      const startHalf = cursorHalf;
      const endHalf = cursorHalf + halves[i];
      cursorHalf = endHalf;
      const chord = transpose ? transposeChordName(segment.chord, transpose) : segment.chord;
      lastChord = chord;
      const segmentWords = words(segment.text);
      for (let h = startHalf; h < endHalf; h += 2 - (h % 2)) {
        const barIndex = baseBar + Math.floor(h / 2);
        while (bars.length <= barIndex) { const bar = newBar(); rowBars.push(bar.index); }
        const bar = bars[barIndex];
        const startCell = (h % 2) * half;
        const endCell = Math.min(meter.cellsPerBar, (Math.min(endHalf, Math.floor(h / 2) * 2 + 2) - Math.floor(h / 2) * 2) * half);
        bar.slots.push({ chord, startCell, endCell, held: h !== startHalf });
      }
      // La letra del segmento se reparte por todas sus celdas, aunque cruce compases.
      const totalCells = (endHalf - startHalf) * half;
      const placed = placeWords(segmentWords, 0, totalCells);
      for (const item of placed) {
        const absolute = startHalf * half + item.cell;
        const barIndex = baseBar + Math.floor(absolute / meter.cellsPerBar);
        const cell = absolute % meter.cellsPerBar;
        bars[barIndex].lyrics.push({ cell, span: Math.min(item.span, meter.cellsPerBar - cell), text: item.text });
      }
    });
    if (rowBars.length) { bars[rowBars[0]].rowStart = true; rows.push(rowBars); }
  }

  sections.forEach((s, i) => { s.endBar = sections[i + 1]?.startBar ?? bars.length; s.index = i; });
  const visibleSections = sections.filter(s => s.endBar > s.startBar);
  bars.forEach(bar => { bar.section = Math.max(0, visibleSections.findIndex(s => bar.index >= s.startBar && bar.index < s.endBar)); });

  const chordNames = [];
  bars.forEach(bar => bar.slots.forEach(slot => { if (!chordNames.includes(slot.chord)) chordNames.push(slot.chord); }));
  const colorOf = Object.fromEntries(chordNames.map((name, i) => [name, CHORD_COLORS[i % CHORD_COLORS.length]]));

  const cellSeconds = 60 / (tempo * meter.cellsPerBeat);
  return {
    meter, tempo, tempoKnown, barsPerChord: perChord,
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
