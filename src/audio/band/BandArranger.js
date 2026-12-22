/**
 * @file BandArranger.js
 * @description Convierte los acordes de una canción en lo que toca cada músico de la banda.
 *
 * Es una función pura: recibe la rejilla de compases del Play Along y las tomas reales de
 * assets/band/patterns.json y devuelve una lista de notas. No sabe nada de audio, así se puede
 * probar nota a nota.
 *
 * Tiempo: `t` va en pulsos desde el principio de la canción (se estira con el tempo) y `d` en
 * segundos (lo que tarda la púa en cruzar las cuerdas no depende del tempo).
 */
import { ChordSvgRenderer } from '../../tools/chord/ChordSvgRenderer.js';
import { parseChord, STRING_TUNINGS, mod12 } from '../../tools/chord/ChordTheory.js';
import { BAND_STYLES, suggestStyle } from './BandStyles.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Azar con semilla: la misma canción suena siempre igual, pero dos compases nunca son idénticos. */
export function seeded(text) {
  let h = 1779033703;
  for (const char of String(text)) h = Math.imul(h ^ char.codePointAt(0), 3432918353) ^ (h >>> 19);
  let a = h >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** campana de Gauss aproximada, recortada a ±2,4 desviaciones */
    around: (center, spread) => center + clamp(next() + next() + next() + next() - 2, -1.4, 1.4) * 1.73 * spread,
    chance: p => next() < p,
    pick: list => list[Math.floor(next() * list.length)],
  };
}

// ── Forma de la canción ──────────────────────────────────────────────────────
const ROLES = [[/^(estribillo|gancho|post)/i, 'chorus'], [/^pre/i, 'pre'], [/^puente/i, 'bridge'], [/^solo/i, 'solo'], [/^(intro|interludio)/i, 'intro'], [/^final/i, 'outro'], [/^estrofa/i, 'verse']];
const roleOf = label => ROLES.find(([pattern]) => pattern.test(label))?.[1] || 'verse';
const normal = text => String(text).toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Tramos de la canción con su papel y su energía (0–1). Si la hoja no trae secciones, el
 * estribillo se reconoce porque su letra se repite.
 */
export function songShape(model) {
  let parts = model.sections.map(s => ({ startBar: s.startBar, endBar: s.endBar, role: roleOf(s.label) }));
  const labelled = parts.some(p => p.role === 'chorus') || parts.filter(p => p.role !== 'intro').length > 2;
  if (!labelled && model.lyricLines.length >= 6) {
    const seen = new Map();
    for (const line of model.lyricLines) { const key = normal(line.text); if (key.length > 8) seen.set(key, (seen.get(key) || 0) + 1); }
    const first = model.lyricLines[0].startBar;
    const marks = new Array(model.bars.length).fill('verse').map((role, bar) => (bar < first ? 'intro' : role));
    for (const line of model.lyricLines) if (seen.get(normal(line.text)) > 1) for (let b = line.startBar; b < line.endBar; b += 1) marks[b] = 'chorus';
    // Un compás suelto entre dos tramos iguales no es otra sección.
    for (let b = 1; b < marks.length - 1; b += 1) if (marks[b - 1] === marks[b + 1]) marks[b] = marks[b - 1];
    parts = [];
    marks.forEach((role, bar) => { if (parts.at(-1)?.role === role) parts.at(-1).endBar = bar + 1; else parts.push({ startBar: bar, endBar: bar + 1, role }); });
    // Tramos de menos de tres compases se unen al anterior: una banda no cambia por una línea.
    parts = parts.reduce((list, p) => { if (list.length && p.endBar - p.startBar < 3) list.at(-1).endBar = p.endBar; else if (list.at(-1)?.role === p.role) list.at(-1).endBar = p.endBar; else list.push(p); return list; }, []);
  }
  if (!parts.length) parts = [{ startBar: 0, endBar: model.bars.length, role: 'verse' }];
  // Una estrofa muy larga crece: la segunda mitad entra con más banda.
  parts = parts.flatMap(p => { const n = p.endBar - p.startBar; if (p.role !== 'verse' || n < 24) return [p]; const mid = p.startBar + Math.round(n / 8) * 4; return [{ ...p, endBar: mid }, { ...p, startBar: mid, grown: true }]; });
  const choruses = parts.filter(p => p.role === 'chorus').length;
  let verse = 0; let chorus = 0;
  return parts.map((p, i) => {
    let energy;
    if (p.role === 'chorus') { chorus += 1; energy = chorus === choruses && choruses > 1 ? .96 : .8 + .05 * Math.min(2, chorus - 1); }
    else if (p.role === 'verse') { if (!p.grown) verse += 1; energy = verse === 1 && !p.grown ? .46 : chorus ? .58 : .55; if (!choruses && p.grown) energy = .72; }
    else if (p.role === 'pre') energy = chorus ? .68 : .62;
    else if (p.role === 'bridge') energy = parts[i + 1]?.role === 'chorus' ? .6 : .7;
    else if (p.role === 'solo') energy = .86;
    else if (p.role === 'outro') energy = parts[i - 1]?.role === 'chorus' ? .78 : .5;
    else energy = i ? .6 : .4;
    return { ...p, energy };
  });
}

/** Acordes seguidos con su principio y su final en pulsos. */
export function chordChanges(model) {
  const { cellsPerBar, cellsPerBeat } = model.meter;
  const list = [];
  for (const bar of model.bars) for (const slot of bar.slots) {
    const from = (bar.index * cellsPerBar + slot.startCell) / cellsPerBeat;
    const to = (bar.index * cellsPerBar + slot.endCell) / cellsPerBeat;
    const last = list.at(-1);
    if (last && last.chord === slot.chord && (slot.held || last.to === from)) last.to = to;
    else list.push({ chord: slot.chord, from, to, spec: parseChord(slot.chord) });
  }
  return list.filter(c => c.spec);
}

// ── Tomas ────────────────────────────────────────────────────────────────────
/** La toma cuyo tempo queda más cerca; tocarla a la mitad o al doble vale si no hay otra. */
function closestTake(names, takes, tempo, { stretch = false, avoid = null, feel = null } = {}) {
  let best = null;
  for (const name of names) {
    const take = takes[name];
    if (!take || (feel && take.feel && take.feel !== feel)) continue;
    for (const s of stretch ? [1, 2, .5] : [1]) {
      const cost = Math.abs(Math.log2(tempo / (take.bpm * s))) + (s === 1 ? 0 : .42) + (name === avoid ? .2 : 0);
      if (!best || cost < best.cost) best = { name, take, stretch: s, cost };
    }
  }
  return best;
}

/** Parte una toma en compases una sola vez. */
const barsOf = new WeakMap();
function takeBars(take, ticks) {
  if (barsOf.has(take)) return barsOf.get(take);
  const size = take.beats * ticks;
  const bars = Array.from({ length: take.bars }, () => []);
  if (take.hits) for (let i = 0; i < take.hits.length; i += 3) {
    const [tick, piece, velocity] = take.hits.slice(i, i + 3);
    const bar = clamp(Math.floor((tick + 60) / size), 0, take.bars - 1);
    bars[bar].push({ t: (tick - bar * size) / ticks, piece, v: velocity });
  } else for (const [tick, notes] of take.events) {
    const bar = clamp(Math.floor((tick + 60) / size), 0, take.bars - 1);
    const strings = [];
    for (let i = 0; i < notes.length; i += 4) strings.push({ s: notes[i], d: notes[i + 1] / 1000, v: notes[i + 2], len: notes[i + 3] / ticks });
    bars[bar].push({ t: (tick - bar * size) / ticks, strings });
  }
  barsOf.set(take, bars);
  return bars;
}

const swingBeat = t => { const beat = Math.floor(t + 1e-6); const f = t - beat; return beat + (f <= .5 ? f * 1.3 : .65 + (f - .5) * .7); };

// ── Acordes sobre los instrumentos ───────────────────────────────────────────
const guitarShapes = new Map();
function guitarFrets(chord) {
  if (!guitarShapes.has(chord)) guitarShapes.set(chord, ChordSvgRenderer.getGuitarChord(chord)?.frets || null);
  return guitarShapes.get(chord);
}
const rootOf = spec => (spec.bassPc ?? spec.rootPc);
const inRange = (pc, low) => low + mod12(pc - low);

/** Notas del acorde cerca de las que ya sonaban: nadie mueve la mano entera en cada cambio. */
export function voiceLead(spec, previous, { count = 3, low = 55, high = 76, center = 64 } = {}) {
  const pcs = spec.pitches.length > count ? [...spec.pitches.slice(1), spec.pitches[0]].slice(0, count) : spec.pitches;
  const target = previous?.length ? previous.reduce((a, b) => a + b, 0) / previous.length : center;
  let best = null;
  for (let base = low; base <= high - 5; base += 1) {
    if (!pcs.includes(mod12(base))) continue;
    const notes = [base];
    for (let n = base + 1; notes.length < Math.min(count, pcs.length) && n <= high; n += 1) if (pcs.includes(mod12(n)) && !notes.some(m => mod12(m) === mod12(n))) notes.push(n);
    if (notes.length < Math.min(count, pcs.length)) continue;
    const mean = notes.reduce((a, b) => a + b, 0) / notes.length;
    const move = previous?.length ? notes.reduce((sum, n) => sum + Math.min(...previous.map(p => Math.abs(p - n))), 0) : 0;
    const cost = move + Math.abs(mean - target) * .35 + Math.abs(mean - center) * .45;
    if (!best || cost < best.cost) best = { cost, notes };
  }
  return best?.notes || pcs.slice(0, count).map(pc => inRange(pc, 60)).sort((a, b) => a - b);
}

// ── Músicos ──────────────────────────────────────────────────────────────────
/** Lo que comparten todos: el compás, los acordes y dónde se escriben las notas. */
class Session {
  constructor(model, patterns, style, seed) {
    Object.assign(this, { model, patterns, style, ticks: patterns.ticks, tempo: model.tempo, meter: model.meter });
    this.rnd = seeded(seed);
    this.beatsPerBar = model.meter.beatsPerBar;
    this.compound = model.meter.family === 'compound';
    this.changes = chordChanges(model);
    this.shape = songShape(model);
    this.events = [];
    this.lastBar = model.bars.length - 1;
    this.kicks = new Map();
    this.usedFills = [];
  }

  /** La nota final se deja sonar: en el último compás solo hay un golpe. */
  get ending() { return this.lastBar >= 3 ? this.lastBar : Infinity; }
  chordAt(beat) {
    const list = this.changes;
    let low = 0; let high = list.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (list[mid].from <= beat + .04) low = mid; else high = mid - 1; }
    return list[low] || null;
  }
  changesIn(from, to) { return this.changes.filter(c => c.from < to - 1e-6 && c.to > from + 1e-6); }
  add(event) { if (event.v > 3) this.events.push(event); }
  /** Compases de un tramo en los que toca una parte, con su número dentro del tramo. */
  * bars(part, { ending = false } = {}) {
    for (let i = 0; i < this.shape.length; i += 1) {
      const section = this.shape[i];
      if (section.energy < (part.from ?? 0) || section.energy >= (part.to ?? 2)) continue;
      for (let bar = section.startBar; bar < section.endBar; bar += 1) if (ending || bar < this.ending) yield { bar, k: bar - section.startBar, section, next: this.shape[i + 1], start: bar * this.beatsPerBar };
    }
  }
}

// Piezas que un músico usa en su toma y la batería que suena no tiene grabadas: se toca la más parecida.
const STAND_INS = { all: { rim: 'snare', crash2: 'crash' }, rock: { loose: 'open', half: 'open', pedal: 'closed' } };

function drums(s, part) {
  const { patterns, rnd, beatsPerBar: N } = s;
  const name = Object.fromEntries(patterns.pieces.map((p, i) => [p, i]));
  const kit = s.style.kit;
  const triple = s.meter.family === 'triple';
  // En 6/8 el pulso de la app es una negra con puntillo; el de la toma, una negra.
  const unit = s.compound ? 2 / 3 : 1;
  const tempo = s.tempo / (s.compound ? 2 / 3 : 1);
  const feel = s.compound ? null : s.style.swing ? 'triplet' : 'straight';
  const choose = full => (s.compound ? closestTake(['six70', 'six80'], patterns.drums, tempo)
    : triple ? closestTake(['waltz102'], patterns.drums, tempo) : closestTake(full ? part.full : part.calm, patterns.drums, tempo, { stretch: s.tempo > 175 || s.tempo < 56, feel }));
  const calm = choose(false); const full = choose(true);
  if (!calm || !full) return;
  let previous = null;

  for (const { bar, k, section, next, start } of s.bars(part)) {
    const loud = section.energy >= .72;
    const chosen = loud ? full : calm;
    const { take, stretch } = chosen;
    const bars = takeBars(take, s.ticks);
    const force = .78 + section.energy * .26;
    const hush = section.energy < (part.hush ?? 0);
    const kicks = [];
    const put = (t, piece, v, extra = {}) => {
      const label = patterns.pieces[piece];
      if (label === 'kick' && v > 45) kicks.push({ t, v });
      s.add({ t: start + t, d: 0, ch: 'drums', inst: kit, p: STAND_INS[kit]?.[label] || STAND_INS.all[label] || label, v: clamp(v * force, 1, 127), ...extra });
    };
    // Redoble en el último compás antes de cambiar de sección, o cada ocho en las largas.
    const last = bar === section.endBar - 1 && bar < s.ending;
    const breath = !last && loud && k % 8 === 7;
    let fill = null; let from = N;
    if (!s.compound && !triple && N === 4 && ((last && next && k > 0) || breath)) {
      const want = breath ? .3 : next.energy > .7 ? .85 : .4;
      const list = patterns.fills.filter(f => f.feel === feel && !s.usedFills.slice(-4).includes(f));
      fill = (list.length ? list : patterns.fills).map(f => ({ f, cost: Math.abs(Math.log2(s.tempo / f.bpm)) * 1.6 + Math.abs(f.size - want) + rnd.next() * .25 })).sort((a, b) => a.cost - b.cost)[0]?.f || null;
      if (fill) { s.usedFills.push(fill); from = breath || want < .5 ? 3 : 2; }
    } else if ((s.compound || triple) && last && next && k > 0) from = N - 1;

    // Un compás de la app puede ocupar parte de un compás de la toma (2/4) o varios (12/8).
    const size = take.beats * unit * stretch;
    for (let offset = 0; offset < N - 1e-6; offset += size) {
      const index = Math.floor((k * N + offset) / size + 1e-6) % take.bars;
      const shift = N < size ? (k * N) % size : 0;
      for (const hit of bars[index]) {
        const local = hit.t * unit * stretch - shift;
        const t = offset + local;
        if (local < -.13 || t >= Math.min(N, from) - .13 || local >= size) continue;
        const label = patterns.pieces[hit.piece];
        let piece = hit.piece; let v = hit.v;
        if (hush && (label === 'snare' || label === 'rim')) { if (v < 62) continue; piece = name.stick; v *= .92; }
        else if (hush) v *= .86;
        else if (loud && chosen === full && calm === full && label === 'closed' && v > 66) piece = name.loose;
        put(t, piece, v, piece === name.loose && kit !== 'rock' ? { soft: 1 } : {});
      }
    }
    if (fill) for (let i = 0; i < fill.hits.length; i += 3) { const t = fill.hits[i] / s.ticks; if (t >= from - .13 && t < N) put(t, fill.hits[i + 1], fill.hits[i + 2] * (next && next.energy > .7 ? 1 : .84)); }
    else if (from < N) [[name.snare, 78], [name.tom1, 88], [name.tom3, 98]].forEach(([piece, v], i) => put(from + i / 3 + rnd.around(0, .008), piece, rnd.around(v, 5)));
    // Plato al entrar en una sección con fuerza.
    if (k === 0 && section.energy >= .58 && (previous || section.energy > .7)) { put(rnd.around(.004, .003), name.crash, 74 + section.energy * 26); put(rnd.around(.002, .003), name.kick, 104); }
    s.kicks.set(bar, kicks);
    previous = section;
  }
  if (s.ending < Infinity && previous) {
    const start = s.ending * N;
    s.add({ t: start, d: 0, ch: 'drums', inst: kit, p: 'kick', v: 100 });
    if (previous.energy > .5) s.add({ t: start, d: .003, ch: 'drums', inst: kit, p: 'crash', v: 84 });
  }
}

/** Raíz del acorde en el registro del bajo, cerca de la nota anterior. */
function bassNote(pc, previous, low = 28, high = 43) {
  const options = [];
  for (let n = low; n <= high; n += 1) if (mod12(n) === pc) options.push(n);
  return options.sort((a, b) => Math.abs(a - (previous ?? 35)) + Math.max(0, a - 40) * .8 - (Math.abs(b - (previous ?? 35)) + Math.max(0, b - 40) * .8))[0];
}

function bass(s, part) {
  const { rnd, beatsPerBar: N } = s;
  const line = s.compound ? 'six' : s.meter.family === 'triple' ? 'waltz' : part.line;
  let previous = null; let open = null;
  const play = (t, note, v, len) => {
    if (open) open.len = Math.max(.06, Math.min(open.len, t - open.t - (line === 'funk' ? .08 : .03)));
    open = { t, d: rnd.around(.002, .003), ch: 'bass', inst: part.inst, n: note, v: clamp(rnd.around(v, 3), 30, 126), len, k: 'bass' };
    s.add(open); previous = note;
  };
  for (const { bar, k, section, start } of s.bars(part)) {
    const kicks = (s.kicks.get(bar) || []).filter(h => h.t > -.13 && h.t < N - .1);
    const lift = (section.energy - .6) * 16;
    const chords = s.changesIn(start, start + N).map(c => ({ ...c, a: Math.max(0, c.from - start), b: Math.min(N, c.to - start), fresh: c.from >= start - 1e-6 }));
    for (const c of chords) {
      const root = bassNote(rootOf(c.spec), previous); const fifthPc = c.spec.pitches.find(p => [7, 6, 8].includes(mod12(p - c.spec.rootPc))) ?? mod12(c.spec.rootPc + 7);
      const fifth = root + 7 <= 45 && !c.spec.bass ? root + mod12(fifthPc - root) : root - 12 + mod12(fifthPc - root);
      const low = fifth < 28 ? root : fifth; const octave = root + 12;
      const span = c.b - c.a; const next = s.chordAt(c.to + .05);
      const into = next && next.spec && next !== c && c.to - start <= N + 1e-6 ? bassNote(rootOf(next.spec), root) : null;
      const notes = [];
      const at = (t, note, v, len = span) => { if (t >= c.a - .14 && t < c.b - .05) notes.push([t, note, v, len]); };
      if (line === 'kick' || line === 'soft') {
        at(c.a + (kicks.find(h => Math.abs(h.t - c.a) < .14)?.t - c.a || 0), root, 100);
        const least = line === 'soft' ? .95 : s.tempo > 118 ? .7 : .45;
        for (const h of kicks) if (h.t > c.a + least - .05 && h.t < c.b - .2 && !notes.some(n => Math.abs(n[0] - h.t) < least)) at(h.t, rnd.chance(.12) && span >= 3 ? low : root, 78 + h.v * .16);
        if (line === 'soft' && span >= 3.5 && notes.length === 1) at(c.a + 2, rnd.chance(.5) ? root : low, 84);
        if (into !== null && span >= 2 && rnd.chance(line === 'soft' ? .25 : .4)) { const step = Math.abs(into - root) > 4 ? (into > root ? into - (rnd.chance(.5) ? 2 : 1) : into + 2) : low; at(c.b - .5, step, 80); }
      } else if (line === 'eighths') {
        for (let t = c.a; t < c.b - .01; t += .5) { const hit = kicks.some(h => Math.abs(h.t - t) < .12); at(t + rnd.around(0, .006), t > c.b - .6 && into !== null && rnd.chance(.3) ? low : root, (t === c.a ? 102 : hit ? 98 : t % 1 ? 84 : 91), .46); }
      } else if (line === 'two') {
        for (let t = c.a, i = 0; t < c.b - .01; t += 2, i += 1) at(t + rnd.around(0, .005), i % 2 ? low : root, i % 2 ? 90 : 98, 1.7);
        if (into !== null && span >= 2 && rnd.chance(.35)) { const way = into > root ? 1 : -1; at(c.b - 1, into - way * 2, 84, .9); }
      } else if (line === 'funk') {
        const disco = s.tempo >= 112;
        if (disco) for (let t = c.a; t < c.b - .01; t += .5) at(t + rnd.around(0, .004), (t * 2) % 2 ? octave : root, (t * 2) % 2 ? 88 : 100, .36);
        else {
          at(c.a, root, 106, .7);
          for (const h of kicks) if (h.t > c.a + .4 && h.t < c.b - .2) at(h.t, root, 92, .4);
          if (span >= 2) { at(c.a + 1.5, octave, 84, .22); if (rnd.chance(.6)) at(c.b - .5, low, 88, .3); if (rnd.chance(.4)) at(c.b - .25, rnd.chance(.5) ? low : root, 80, .2); }
        }
      } else if (line === 'reggae') {
        const figure = k % 2 ? [[0, root, 104, .9], [1.5, low, 92, .4], [2, root, 98, .8], [3, root, 90, .4], [3.5, low, 90, .4]] : [[0, root, 106, .9], [1, root, 92, .4], [1.5, octave > 45 ? root : octave, 88, .4], [2.5, low, 94, .8]];
        for (const [t, note, v, len] of figure) at(t + rnd.around(.008, .005), t < c.a + .3 && t >= c.a ? root : note, v, len);
        if (c.a > 0 && !notes.length) at(c.a, root, 100, .9);
      } else if (line === 'bossa') {
        for (let t = c.a; t < c.b - .01; t += 2) { at(t + rnd.around(0, .005), t === c.a ? root : low, 96, 1.4); if (t + 1.5 < c.b) at(t + 1.5 + rnd.around(0, .006), t === c.a ? low : root, 82, .45); }
      } else if (line === 'tumbao') {
        at(c.a, root, 100, 1.3);
        if (span >= 2) at(c.a + 1.5, low, 88, .9);
        if (span >= 4) { at(c.a + 2.5, root, 86, .5); at(c.a + 3, root + 12 <= 45 ? octave : low, 92, .8); } else if (into !== null && rnd.chance(.4)) at(c.b - .5, low, 82, .4);
      } else if (line === 'walk') {
        const third = root + mod12((c.spec.pitches[1] ?? c.spec.rootPc) - c.spec.rootPc); const steps = [root, third, low > root ? low : root + 7, into !== null ? into + (into > root ? -1 : 1) : octave];
        for (let t = c.a, i = 0; t < c.b - .01; t += 1, i += 1) at(t + rnd.around(0, .008), t > c.b - 1.01 && i ? steps[3] : steps[i % 4], i ? 90 : 100, .9);
      } else if (line === 'waltz') {
        at(c.a, k % 2 && !c.fresh ? low : root, 98, 1.9);
        if (span >= 3 && rnd.chance(.45)) at(c.a + 2, rnd.chance(.5) ? low : root, 82, .8);
      } else if (line === 'six') {
        at(c.a, root, 100, .95);
        for (let t = c.a + 1; t < c.b - .01; t += 1) at(t + rnd.around(0, .006), (t - c.a) % 2 ? (rnd.chance(.5) ? low : root) : root, 90, .9);
        if (span >= 1 && rnd.chance(.4)) at(c.b - 1 / 3, into !== null ? low : root, 80, .3);
      }
      notes.sort((a, b) => a[0] - b[0]);
      for (const [t, note, v, len] of notes) play(start + t, clamp(note, 28, 50), v + lift, len);
    }
  }
  if (s.ending < Infinity && open) { const c = s.chordAt(s.ending * N); play(s.ending * N, bassNote(rootOf(c.spec), previous), 96, N * 1.4); }
}

/** Una pasada de púa o de dedos escrita a mano, con el reparto que tiene una de verdad. */
function stroke(s, frets, kind, v) {
  const { rnd } = s;
  const sounding = [0, 1, 2, 3, 4, 5].filter(i => frets[i] >= 0);
  if (kind === 'bass') return [{ s: sounding[0], d: 0, v, len: 4 }];
  if (kind === 'alt') return [{ s: sounding[1] ?? sounding[0], d: 0, v, len: 4 }];
  if (kind === 'pinch') return [sounding[0], ...sounding.slice(-3)].map(i => ({ s: i, d: Math.abs(rnd.around(0, .004)), v: rnd.around(v, 3), len: 4 }));
  if (kind === 'high') return sounding.slice(-3).map((i, k) => ({ s: i, d: k * .003 + Math.abs(rnd.around(0, .003)), v: rnd.around(v, 3), len: 4 }));
  if (kind[0] === 'p') return [{ s: sounding.at(-1 - Number(kind[1])) ?? sounding.at(-1), d: 0, v, len: 4 }];
  const up = kind === 'up' || kind === 'chop-up';
  const played = up ? sounding.slice(-rnd.pick([3, 4, 4, 5])).reverse() : kind === 'chest' ? sounding.slice(-4) : sounding.slice(rnd.chance(.25) ? 1 : 0);
  // Un golpe fuerte cruza las cuerdas antes que uno suave.
  const spread = clamp(.034 - v * .00023, .006, .026) * rnd.around(1, .18);
  return played.map((i, k) => ({ s: i, d: (k - (played.length - 1) * .4) * spread / Math.max(1, played.length - 1) * (played.length / 5), v: rnd.around(v - (up ? k * 2.2 : (played.length - 1 - k) * -.4), 4), len: kind.startsWith('chop') ? .16 : 4 }));
}

const HANDS = {
  waltz: [[[0, 'bass', 100], [1, 'chest', 82], [1.5, 'up', 58], [2, 'chest', 86], [2.5, 'up', 62]], [[0, 'bass', 98], [1, 'chest', 84], [2, 'chest', 84], [2.5, 'up', 66]]],
  waltzpick: [[[0, 'bass', 98], [.5, 'p2', 76], [1, 'p1', 80], [1.5, 'p0', 84], [2, 'p1', 78], [2.5, 'p2', 74]], [[0, 'bass', 96], [.5, 'p2', 78], [1, 'high', 76], [1.5, 'p2', 72], [2, 'high', 78], [2.5, 'p1', 70]]],
  six: [[[0, 'down', 98], [2 / 3, 'up', 66], [1, 'down', 90], [4 / 3, 'up', 60], [5 / 3, 'up', 68]], [[0, 'down', 96], [1 / 3, 'up', 54], [2 / 3, 'up', 70], [1, 'down', 92], [5 / 3, 'up', 72]]],
  sixpick: [[[0, 'bass', 98], [1 / 3, 'p2', 74], [2 / 3, 'p1', 78], [1, 'p0', 86], [4 / 3, 'p1', 76], [5 / 3, 'p2', 72]], [[0, 'bass', 96], [1 / 3, 'p2', 76], [2 / 3, 'p1', 80], [1, 'alt', 88], [4 / 3, 'p1', 78], [5 / 3, 'p0', 76]]],
  rumba: [[[0, 'down', 92], [.5, 'chop', 96], [.75, 'up', 70], [1, 'down', 74], [1.25, 'up', 66], [1.5, 'chop', 98], [2, 'up', 78], [2.25, 'down', 66], [2.5, 'chop', 96], [2.75, 'up', 72], [3, 'down', 82], [3.25, 'up', 68], [3.5, 'chop', 100], [3.75, 'up', 74]]],
  skank: [[[.5, 'chop', 96], [1.5, 'chop', 100], [2.5, 'chop', 95], [3.5, 'chop', 101]], [[.5, 'chop', 94], [1.5, 'chop', 101], [1.75, 'chop-up', 66], [2.5, 'chop', 96], [3.5, 'chop', 100]]],
};

function guitar(s, part) {
  const { rnd, beatsPerBar: N } = s;
  const picks = part.takes?.[0]?.startsWith('pick');
  const hand = s.compound ? (picks ? 'sixpick' : 'six') : s.meter.family === 'triple' ? (picks ? 'waltzpick' : 'waltz') : part.hand;
  const chosen = hand ? null : closestTake(part.takes, s.patterns.guitar, s.tempo, { stretch: true });
  if (!hand && !chosen) return;
  const tight = part.tight && !hand?.startsWith('six') && !hand?.startsWith('waltz');
  const key = `${part.inst}${part.pan > 0 ? 'R' : 'L'}${part.second ? 2 : ''}`;
  const open = new Array(6).fill(null);
  const ring = (t, strings, c, beatLen = null) => {
    const frets = guitarFrets(c.chord); if (!frets) return;
    const taken = new Set();
    const highOnly = part.high && frets.filter(f => f >= 0).length > 4;
    const sounding = [0, 1, 2, 3, 4, 5].filter(i => frets[i] >= 0);
    for (const note of strings) {
      let i = note.s;
      // Cuerda que en este acorde no se toca: el dedo va a la más cercana que sí suena.
      if (frets[i] < 0) { if (strings.length > 3) continue; i = sounding.reduce((a, b) => (Math.abs(b - note.s) < Math.abs(a - note.s) ? b : a)); }
      if (taken.has(i) || (highOnly && i < 2)) continue;
      taken.add(i);
      const at = t; const event = { t: at, d: note.d, ch: part.ch || 'guitar', inst: part.inst, n: STRING_TUNINGS.guitar[i] + frets[i], v: clamp(note.v + (part.lift || 0), 24, 122), len: beatLen ?? Math.max(tight ? Math.min(note.len, .5) : note.len, tight ? .1 : 1.2), k: `${key}${i}`, s: i, pan: part.pan, seat: part.second ? 1 : 0 };
      if (open[i] && open[i].t + open[i].len > at) open[i].len = Math.max(.05, at - open[i].t);
      open[i] = event; s.add(event);
    }
  };
  // Al cambiar de acorde la mano izquierda suelta: las cuerdas del anterior dejan de sonar.
  const release = t => { for (const event of open) if (event && event.t + event.len > t) event.len = Math.max(.05, t - event.t); };
  let lastChord = null;

  for (const { bar, k, section, start } of s.bars(part)) {
    const force = (section.energy - .6) * 14;
    const seen = new Set();
    let strokes;
    if (hand) {
      const bars = HANDS[hand]; const figure = bars[(k + (part.second ? 1 : 0)) % bars.length];
      strokes = figure.filter(([t]) => t < N - .01).map(([t, kind, v]) => ({ t: t + rnd.around(0, .009), kind, v: rnd.around(v, 4) }));
    } else {
      const { take, stretch } = chosen; const bars = takeBars(take, s.ticks); const size = take.beats * stretch; strokes = [];
      for (let offset = 0; offset < N - 1e-6; offset += size) {
        // La segunda guitarra toca otros compases de la misma toma: dos pasadas, no una copia.
        const index = (Math.floor((k * N + offset) / size + 1e-6) + (part.second ? Math.floor(take.bars / 2) : 0)) % take.bars;
        const shift = N < size ? (k * N) % size : 0;
        for (const event of bars[index]) { let t = event.t * stretch; if (s.style.swing) t = swingBeat(t); t = offset + t - shift; if (t >= -.13 && t < N - .13) strokes.push({ t, strings: event.strings }); }
      }
    }
    for (const change of s.changesIn(start, start + N)) {
      const at = change.from - start;
      if (at < -1e-6) continue;
      const near = strokes.find(e => Math.abs(e.t - at) < .16);
      // Si la mano no caía justo en el cambio, se da un golpe: el acorde nuevo tiene que oírse.
      if (!near) strokes.push({ t: at + rnd.around(0, .006), kind: picks ? 'pinch' : hand === 'skank' ? 'none' : 'down', v: 88 });
      else if (near.strings && !picks && near.strings.length < 3 && !tight) { near.kind = 'down'; near.v = 92; }
    }
    strokes.sort((a, b) => a.t - b.t);
    for (const e of strokes) {
      if (e.kind === 'none') continue;
      const c = s.chordAt(start + Math.max(0, e.t)); if (!c) continue;
      if (c !== lastChord) { release(Math.max(c.from, start + e.t) - .02); lastChord = c; }
      const frets = guitarFrets(c.chord); if (!frets) continue;
      let strings = e.kind ? stroke(s, frets, e.kind, e.v) : e.strings;
      // En el punteo, el pulgar empieza cada acorde por su bajo.
      if (picks && !e.kind && !seen.has(c)) { const thumb = strings.find(n => n.s <= 2); const low = [0, 1, 2, 3].find(i => frets[i] >= 0); if (thumb) strings = strings.map(n => (n === thumb ? { ...n, s: low } : n)); else strings = [{ s: low, d: 0, v: 92, len: 4 }, ...strings]; }
      seen.add(c);
      ring(start + e.t, strings.map(n => ({ ...n, v: n.v + force + rnd.around(0, 1.6) })), c, e.kind?.startsWith('chop') ? .13 : null);
    }
  }
  const final = s.shape.at(-1);
  if (s.ending < Infinity && final.energy >= (part.from ?? 0) && final.energy < (part.to ?? 2)) {
    const c = s.chordAt(s.ending * N); const frets = guitarFrets(c.chord);
    if (frets) { release(s.ending * N - .02); ring(s.ending * N, stroke(s, frets, 'down', 84), c, N * 2); }
  }
}

/** Guitarra con distorsión: quintas en las cuerdas graves, apagadas con la palma en los golpes flojos. */
function crunch(s, part) {
  const { rnd, beatsPerBar: N } = s;
  const hand = s.compound || s.meter.family === 'triple';
  const chosen = closestTake(part.takes, s.patterns.guitar, s.tempo, { stretch: true });
  const side = part.pan > 0 ? 'R' : 'L';
  let open = [];
  const power = (t, c, v, len, muted) => {
    const root = inRange(rootOf(c.spec), 40); const fifth = c.spec.suffix.startsWith('dim') || c.spec.suffix === 'm7b5' ? 6 : c.spec.suffix === 'aug' ? 8 : 7;
    const notes = c.spec.bass ? [root, root + 12] : [root, root + fifth, root + 12];
    for (const event of open) event.len = Math.min(event.len, Math.max(.05, t - event.t - .01));
    open = notes.map((n, i) => ({ t, d: i * .0035 + Math.abs(rnd.around(0, .002)), ch: `crunch${side}`, inst: 'crunch', n, v: clamp(rnd.around(v, 3), 30, 120), len, k: `crunch${side}${i}`, mute: muted ? 1 : 0, seat: part.second ? 1 : 0 }));
    open.forEach(event => s.add(event));
  };
  for (const { bar, k, section, start } of s.bars(part)) {
    const wide = section.energy >= .74;
    const strokes = [];
    if (hand) for (let t = 0; t < N; t += wide ? 1 : .5) strokes.push({ t: t + rnd.around(0, .006), v: t ? 84 : 98 });
    else {
      const { take, stretch } = chosen; const bars = takeBars(take, s.ticks); const size = take.beats * stretch;
      for (let offset = 0; offset < N - 1e-6; offset += size) {
        const index = (Math.floor((k * N + offset) / size + 1e-6) + (part.second ? Math.floor(take.bars / 2) : 0)) % take.bars; const shift = N < size ? (k * N) % size : 0;
        for (const e of bars[index]) { let t = e.t * stretch; if (s.style.swing) t = swingBeat(t); t = offset + t - shift; if (t >= -.13 && t < N - .13 && Math.abs(t * 2 - Math.round(t * 2)) < .22) strokes.push({ t, v: Math.max(...e.strings.map(n => n.v)) }); }
      }
    }
    for (const change of s.changesIn(start, start + N)) { const at = change.from - start; if (at > -1e-6 && !strokes.some(e => Math.abs(e.t - at) < .16)) strokes.push({ t: at + rnd.around(0, .005), v: 98 }); }
    strokes.sort((a, b) => a.t - b.t);
    let fresh = null;
    for (const e of strokes) {
      const c = s.chordAt(start + Math.max(0, e.t)); if (!c) continue;
      const first = fresh !== c; fresh = c;
      // Estribillo: acordes abiertos en los apoyos. Estrofa: palma en las cuerdas y acento en el cambio.
      if (wide) { if (first || e.v > 86 || Math.abs(e.t - 2) < .15) power(start + e.t, c, first ? 104 : 94, 4, false); }
      else power(start + e.t, c, first ? 100 : clamp(e.v, 66, 92), first ? .9 : .42, !first);
    }
  }
  const final = s.shape.at(-1);
  if (s.ending < Infinity && final.energy >= (part.from ?? 0)) power(s.ending * N, s.chordAt(s.ending * N), 100, N * 1.6, false);
}

const PIANO = {
  // [pulso, mano, fuerza]: R acorde, B bajo, O octava del bajo, 5 quinta, t nota de arriba, i las de dentro
  ballad: {
    calm: [[[0, 'B', 72], [0, 'R', 64], [1, 'R', 53], [2, 'B', 58], [2, 'R', 62], [3, 'R', 55]], [[0, 'B', 74], [0, 'R', 65], [1, 'i', 50], [1.5, 't', 58], [2, 'R', 61], [3, 'R', 56], [3.5, 'i', 48]], [[0, 'B', 72], [0, 'R', 66], [1, 'R', 54], [2, '5', 56], [2, 'R', 62], [3, 'i', 52], [3.5, 't', 60]]],
    full: [[[0, 'O', 90], [0, 'F', 84], [1, 'R', 70], [1.5, 'B', 72], [2, 'O', 82], [2, 'F', 80], [3, 'R', 74], [3.5, 'B', 74]], [[0, 'O', 92], [0, 'F', 85], [1, 'R', 71], [1.5, 'F', 78], [2.5, 'O', 80], [2.5, 'R', 74], [3, 'F', 80], [3.75, 'i', 60]]],
  },
  pop: {
    calm: [[[0, 'R', 68], [1.5, 'R', 64], [3, 'R', 66]], [[0, 'R', 70], [1.5, 'R', 64], [2.5, 'i', 54], [3, 'R', 66]]],
    full: [[[0, 'O', 86], [0, 'F', 84], [1, 'R', 70], [1.5, 'F', 80], [2.5, 'R', 72], [3, 'F', 82], [3.5, 'i', 64]], [[0, 'O', 88], [0, 'F', 85], [1.5, 'F', 80], [2, 'B', 74], [2.5, 'i', 62], [3, 'F', 83], [3.5, 't', 72]]],
  },
  pads: { calm: [[[0, 'B', 62], [0, 'R', 60]]], full: [[[0, 'O', 76], [0, 'R', 74], [2, 'R', 64]]] },
  skank: { calm: [[[.5, 'S', 74], [1.5, 'S', 78], [2.5, 'S', 74], [3.5, 'S', 79]]], full: [[[.5, 'S', 80], [1.5, 'S', 84], [2.5, 'S', 80], [3.5, 'S', 85]]] },
  waltz: { calm: [[[0, 'B', 76], [1, 'R', 60], [2, 'R', 62]]], full: [[[0, 'O', 90], [1, 'R', 76], [2, 'R', 78]], [[0, 'O', 90], [1, 'R', 76], [2, 'R', 76], [2.5, 't', 68]]] },
  six: { calm: [[[0, 'B', 76], [1 / 3, 'i', 58], [2 / 3, 't', 64], [1, 'R', 66], [4 / 3, 'i', 58], [5 / 3, 't', 62]]], full: [[[0, 'O', 90], [0, 'F', 82], [2 / 3, 'R', 70], [1, 'B', 80], [1, 'R', 80], [5 / 3, 'R', 72]]] },
};

function piano(s, part) {
  const { rnd, beatsPerBar: N } = s;
  const line = s.compound ? 'six' : s.meter.family === 'triple' ? 'waltz' : part.line;
  let voices = null; let chordHeld = null; let low = null; let open = [];
  for (const { bar, k, section, start } of s.bars(part)) {
    const set = section.energy >= .74 ? PIANO[line].full : PIANO[line].calm; const force = (section.energy - .6) * 14;
    let figure = [...set[k % set.length]];
    for (const c of s.changesIn(start, start + N)) { const at = c.from - start; if (at > .01) { figure = figure.filter(([t]) => Math.abs(t - at) > .3); figure.push([at, 'B', 78], [at, 'R', 76]); } }
    figure.sort((a, b) => a[0] - b[0]);
    for (const [beat, hand, v] of figure) {
      if (beat >= N - .01) continue;
      const c = s.chordAt(start + beat); if (!c) continue;
      const t = start + (s.style.swing ? swingBeat(beat) : beat) + rnd.around(.002, .007);
      if (c !== chordHeld) {
        // El pedal se levanta justo después del ataque nuevo.
        for (const event of open) event.len = Math.min(event.len, Math.max(.1, t - event.t + .04));
        open = []; voices = voiceLead(c.spec, voices, { count: c.spec.pitches.length > 3 ? 4 : 3 }); low = bassNote(rootOf(c.spec), low, 36, 47); chordHeld = c;
      }
      const notes = hand === 'R' || hand === 'S' ? voices : hand === 'F' ? (voices[0] + 12 <= 81 ? [...voices, voices[0] + 12] : voices) : hand === 'B' ? [low] : hand === 'O' ? [low - 12 >= 28 ? low - 12 : low, low] : hand === '5' ? [low + mod12((c.spec.pitches[2] ?? c.spec.rootPc) - low)] : hand === 't' ? [voices.at(-1)] : voices.slice(0, -1);
      notes.forEach((n, i) => {
        const event = { t, d: Math.abs(rnd.around(0, .0035)) + i * .0012, ch: 'keys', inst: 'piano', n, v: clamp(rnd.around(v + force + (i === notes.length - 1 && notes.length > 1 ? 4 : 0), 3), 20, 120), len: hand === 'S' ? .18 : 8, k: `p${n}` };
        const before = open.find(o => o.n === n); if (before) { before.len = Math.min(before.len, Math.max(.05, t - before.t)); open.splice(open.indexOf(before), 1); }
        open.push(event); s.add(event);
      });
    }
  }
  const final = s.shape.at(-1);
  if (s.ending < Infinity && final.energy >= (part.from ?? 0) && final.energy < (part.to ?? 2)) {
    const t = s.ending * N; const c = s.chordAt(t); for (const event of open) event.len = Math.min(event.len, Math.max(.1, t - event.t + .04));
    [bassNote(rootOf(c.spec), low, 36, 47), ...voiceLead(c.spec, voices)].forEach((n, i) => s.add({ t, d: i * .012, ch: 'keys', inst: 'piano', n, v: 72, len: N * 2, k: `p${n}` }));
  }
}

/** Cuerdas y órgano: acordes tenidos; la nota que se repite de un acorde al siguiente no se vuelve a atacar. */
function held(s, part, inst) {
  const { rnd, beatsPerBar: N } = s;
  const bubble = part.line === 'bubble';
  let voices = null; let low = null; const open = new Map();
  const close = (t, keep = []) => { for (const [n, event] of open) if (!keep.includes(n)) { event.len = Math.max(.2, t - event.t); open.delete(n); } };
  let lastBar = -2;
  for (const { bar, section, start } of s.bars(part)) {
    if (bar !== lastBar + 1) close((lastBar + 1) * N);
    lastBar = bar;
    for (const c of s.changesIn(start, start + N)) {
      const t = Math.max(c.from, start);
      if (bubble) {
        voices = voiceLead(c.spec, voices, { low: 57, high: 74 });
        for (let b = Math.ceil((t - start) * 2) / 2; b < Math.min(N, c.to - start) - .01; b += .5) if (b % 1) voices.forEach(n => { s.add({ t: start + b + rnd.around(0, .005), d: 0, ch: 'pad', inst, n, v: 78, len: .16, k: `${inst}${n}` }); s.add({ t: start + b + .25 + rnd.around(0, .005), d: 0, ch: 'pad', inst, n, v: 62, len: .12, k: `${inst}${n}b` }); });
        continue;
      }
      if (t > start + .01 || c.from >= start - .01 || !open.size) {
        voices = voiceLead(c.spec, voices, inst === 'strings' ? { low: 60, high: 81, center: 70 } : { low: 55, high: 76, center: 65 });
        low = bassNote(rootOf(c.spec), low, 43, 54);
        const notes = inst === 'strings' ? [low, ...voices] : voices;
        close(t, notes);
        for (const n of notes) if (!open.has(n)) { const event = { t: t - (inst === 'strings' ? .06 : 0), d: Math.abs(rnd.around(0, .012)), ch: 'pad', inst, n, v: clamp(62 + (section.energy - .6) * 60 + rnd.around(0, 2), 30, 110), len: 64, k: `${inst}${n}`, part: n === low ? 0 : 1 }; open.set(n, event); s.add(event); }
      }
    }
  }
  close(s.ending < Infinity && lastBar === s.ending - 1 ? s.ending * N + N * .9 : (lastBar + 1) * N);
}

function shaker(s, part) {
  const { rnd, beatsPerBar: N } = s;
  const div = s.compound ? 3 : s.tempo < 104 ? 4 : 2;
  for (const { section, start } of s.bars(part)) for (let i = 0; i < N * div; i += 1) {
    const strong = i % div === 0; const mid = div === 4 && i % 4 === 2; let t = i / div; if (s.style.swing) t = swingBeat(t);
    s.add({ t: start + t + rnd.around(.004, .008), d: 0, ch: 'perc', inst: 'studio', p: i % 2 ? 'shakerU' : 'shakerD', v: clamp(rnd.around(strong ? (i / div) % 2 ? 92 : 80 : mid ? 70 : 54, 5) + (section.energy - .6) * 12, 20, 112) });
  }
}

function tambourine(s, part) {
  const { rnd, beatsPerBar: N } = s;
  for (const { section, start } of s.bars(part)) for (let i = 0; i < N * 2; i += 1) {
    const back = i % 4 === 2; if (s.compound && i % 2) continue;
    s.add({ t: start + (s.style.swing ? swingBeat(i / 2) : i / 2) + rnd.around(.003, .007), d: 0, ch: 'perc', inst: s.style.kit, p: 'tamb', v: clamp(rnd.around(back ? 96 : i % 2 ? 48 : 60, 5) + (section.energy - .8) * 20, 20, 116) });
  }
}

const PLAYERS = { drums, bass, guitar, crunch, piano, shaker, tambourine, strings: (s, p) => held(s, p, 'strings'), organ: (s, p) => held(s, p, 'organ') };

/** Músicos que se pueden subir, bajar o callar, en el orden en que se enseñan. */
export const BAND_CHANNELS = Object.freeze([
  { id: 'guitar', label: 'Guitarras', of: ['guitar', 'crunchL', 'crunchR'] },
  { id: 'bass', label: 'Bajo', of: ['bass'] },
  { id: 'drums', label: 'Batería', of: ['drums', 'perc'] },
  { id: 'keys', label: 'Teclas y cuerdas', of: ['keys', 'pad'] },
]);

/**
 * @param {object} model rejilla de buildPlayAlong (ya transportada si hace falta)
 * @param {object} patterns contenido de assets/band/patterns.json
 * @param {{style?:string, song?:object}} options
 * @returns {{style:string, events:object[], beats:number, tail:number, instruments:string[], shape:object[]}}
 */
export function arrangeBand(model, patterns, { style, song = {} } = {}) {
  const id = BAND_STYLES[style] ? style : suggestStyle(song, model);
  const beats = model.bars.length * model.meter.beatsPerBar;
  if (!model.bars.length) return { style: id, events: [], beats: 0, tail: 0, instruments: [], shape: [] };
  const session = new Session(model, patterns, BAND_STYLES[id], `${song.title || ''}·${song.artist || ''}·${id}`);
  // La batería primero: el bajo toca con su bombo.
  const parts = [...BAND_STYLES[id].parts].sort((a, b) => (b.play === 'drums') - (a.play === 'drums'));
  if (session.changes.length) for (const part of parts) PLAYERS[part.play](session, part);
  const events = session.events.sort((a, b) => a.t - b.t || a.d - b.d);
  // Quien toca casi solo se acerca al micro: así una intro de piano no se pierde al cantar encima.
  const alone = session.shape.map(part => ({ to: part.endBar * session.beatsPerBar, n: BAND_STYLES[id].parts.filter(p => part.energy >= (p.from ?? 0) && part.energy < (p.to ?? 2)).length }));
  let at = 0;
  for (const event of events) { while (at < alone.length - 1 && event.t >= alone[at].to - .13) at += 1; if (alone[at].n < 4 && event.p === undefined) event.g = [1, 2.1, 1.7, 1.3][alone[at].n]; }
  return { style: id, events, beats, tail: Math.max(2.5, session.beatsPerBar * 60 / model.tempo), instruments: [...new Set(events.map(e => e.inst))], shape: session.shape };
}
