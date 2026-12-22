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

// Sílabas cantadas, aproximadas por grupos de vocales. En inglés la "e" final muda
// ("time", "come") no suma; en español sí ("noche").
export function countSyllables(text, english = false) {
  let total = 0;
  for (const raw of words(text)) {
    let w = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
    if (!w) continue;
    if (english && w.length > 3 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) w = w.slice(0, -1);
    total += Math.max(1, (w.match(/[aeiouy]+/g) || []).length);
  }
  return total;
}

// Ritmo de canto medio, medido sobre las grabaciones del catálogo (LRCLIB): unas 1,1
// sílabas por pulso. Cada canción puede traer el suyo (syllablesPerBeat) y la duración
// real de cada línea (lineBeats), que mandan sobre la estimación.
export const SYLLABLES_PER_BEAT = 1.1;
const looksEnglish = text => (String(text).match(/\b(the|you|and|your|i'm|don't|love|me|my)\b/gi) || []).length >= 4;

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

/**
 * @param {{lyricsChords?:string, chordpro?:string, tempo?:number, timeSignature?:string, duration?:number}} song
 * @param {{transpose?:number, barsPerChord?:number}} options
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
  const lineBeats = (Array.isArray(timing?.lineBeats) ? timing.lineBeats : Array.isArray(song.lineBeats) ? song.lineBeats : [])
    .map(beats => (Number(beats) > 0 ? Number(beats) * beatScale : null));
  const lyricLines = [];
  // Pulsos que dura una línea cantada: lo que dura en la grabación si se ha medido; si
  // no, sus sílabas al ritmo de canto de la canción.
  const lineBeatsFor = (index, syllables) => {
    const known = Number(lineBeats[index]);
    return known > 0 ? known : syllables / syllablesPerBeat;
  };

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
    // El texto se toma de la línea sin acordes: un acorde a mitad de palabra ("a[Am]gain")
    // no la parte en dos.
    const lineText = line.replace(CHORD_TOKEN, '').replace(/^\s*\(?x\s?\d+\)?\s*$/i, '').replace(/\s+/g, ' ').trim();
    const sung = words(lineText).length > 0 && (segments.length || lastChord);
    const lyricIndex = sung ? lyricLines.length : -1;
    if (sung) lyricLines.push({ text: lineText, startBar: bars.length, endBar: bars.length, chords: segments.length });
    if (!segments.length) {
      if (!cleanLeading || !lastChord) continue;
      // Línea sin acordes: el último acorde sigue sonando lo que dure la línea.
      const count = Math.max(1, Math.round(lineBeatsFor(lyricIndex, countSyllables(cleanLeading, english)) / unitsPerBar)) * perChord;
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
      lyricLines[lyricIndex].endBar = bars.length;
      continue;
    }

    if (cleanLeading) segments[0].text = `${cleanLeading} ${segments[0].text}`.trim();
    // Unidad: un pulso. Una fila siempre ocupa compases enteros, pero dentro de ella los
    // cambios caen en cualquier pulso (|G D|C|, o acordes de paso de un pulso).
    let units;
    if (lyricIndex < 0) {
      // Solo acordes (intro, puente instrumental): un compás por acorde.
      units = segments.map(() => unitsPerBar * perChord);
    } else {
      // La línea dura lo que se tarda en cantarla (o lo que dura en la grabación) y cada
      // acorde se lleva la parte de la letra que suena con él. Un acorde sin letra dentro
      // de una línea cantada es un remate de pulso y medio.
      const weights = segments.map(segment => (words(segment.text).length ? countSyllables(segment.text, english) : syllablesPerBeat * 1.5));
      const sungSyllables = weights.reduce((a, b) => a + b, 0);
      const barsWanted = Math.round(lineBeatsFor(lyricIndex, sungSyllables) / unitsPerBar);
      const target = Math.max(Math.ceil(segments.length / unitsPerBar), barsWanted, 1) * unitsPerBar;
      const exact = weights.map(w => (w / sungSyllables) * target);
      units = exact.map(x => Math.max(1, Math.floor(x)));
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
      units = units.map(u => u * perChord);
    }

    const rowBars = [];
    let cursor = 0;
    const baseBar = bars.length;
    segments.forEach((segment, i) => {
      const start = cursor;
      const end = cursor + units[i];
      cursor = end;
      const chord = transpose ? transposeChordName(segment.chord, transpose) : segment.chord;
      lastChord = chord;
      for (let u = start; u < end;) {
        const barOffset = Math.floor(u / unitsPerBar);
        const barIndex = baseBar + barOffset;
        while (bars.length <= barIndex) { const bar = newBar(); rowBars.push(bar.index); }
        const sliceEnd = Math.min(end, (barOffset + 1) * unitsPerBar);
        const from = (u - barOffset * unitsPerBar) * unitCells;
        bars[barIndex].slots.push({ chord, startCell: from, endCell: (sliceEnd - barOffset * unitsPerBar) * unitCells, held: u !== start });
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
    if (lyricIndex >= 0) lyricLines[lyricIndex].endBar = bars.length;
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
    timed: lineBeats.some(b => Number(b) > 0),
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
