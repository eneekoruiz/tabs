/**
 * @file TimedSheet.js
 * @description Escribe la hoja de una canción cuando se sabe en qué segundo suena cada acorde y en cuál
 * empieza cada verso. Cada acorde queda en su palabra, y con los pulsos que dura en el disco: así el
 * Play Along y la banda cambian cuando toca, sin adivinar nada.
 *
 * Los acordes vienen en tramos de tempo constante: [segundo, segundos por pulso, pulsos por compás,
 * [[acorde, pulsos], …]]. Un acorde `null` es un hueco. Son funciones puras: las usan el script que
 * prepara la biblioteca y la app, con las canciones cuya letra se pide a internet.
 */
import { countSyllables, isSung } from '../playalong/PlayAlongModel.js';

const plain = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const median = list => { const sorted = [...list].sort((a, b) => a - b); return sorted.length ? sorted[sorted.length >> 1] : 0; };

/** Lo que se tarda en cantar un verso, sin contar el silencio que lo sigue. */
const sungSeconds = line => Math.max(1.2, countSyllables(line.text) * 0.27 + 0.4);

/** Compases de los tramos, por orden y sin que se pisen: [{ t, beat, per, on: [[pulso, acorde]…] }] */
export function barsOf(harmony) {
  const bars = [];
  for (const [at, beat, per, chords] of [...harmony].sort((a, b) => a[0] - b[0])) {
    const changes = []; let total = 0; let last = null;
    for (const [name, beats] of chords) {
      // Un hueco sin acorde: sigue sonando el anterior.
      if (name && name !== last) { changes.push([total, name]); last = name; }
      total += beats;
    }
    if (!changes.length) continue;
    const first = Math.floor(changes[0][0] / per);
    // El tramo que empieza antes de que acabe el anterior manda: el otro se queda hasta ahí.
    const start = at + first * per * beat;
    while (bars.length && bars.at(-1).t > start - bars.at(-1).per * bars.at(-1).beat * 0.5) bars.pop();
    let sounding = changes[0][1];
    for (let i = first; i * per < total; i += 1) {
      const on = changes.filter(([pulse]) => pulse >= i * per && pulse < (i + 1) * per).map(([pulse, name]) => [pulse - i * per, name]);
      if (!on.length || on[0][0] > 0) on.unshift([0, sounding]);
      sounding = on.at(-1)[1];
      bars.push({ t: at + i * per * beat, beat, per, on });
    }
  }
  return bars;
}

const lengthOf = bar => bar.per * bar.beat;
const joined = (a, b) => Math.abs(a.t + lengthOf(a) - b.t) < lengthOf(a) * 0.4;

/** Dónde cae un instante, en compases. null si ahí no se conocen los acordes. */
function placeOf(bars, t) {
  let lo = 0; let hi = bars.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (bars[mid].t <= t) lo = mid + 1; else hi = mid; }
  const bar = bars[lo - 1]; const next = bars[lo];
  if (bar && t < bar.t + lengthOf(bar) * 1.02) return lo - 1 + Math.min(0.999, (t - bar.t) / lengthOf(bar));
  // Un verso puede empezar un poco antes que su compás.
  if (next && next.t - t < lengthOf(next) * 0.6) return lo - (next.t - t) / lengthOf(next);
  return null;
}

/** Estrofas cantadas igual, por su letra o por el ritmo de sus versos: los segundos que las separan. */
function shiftBetween(stanza, other) {
  const pairs = [];
  let from = 0;
  for (const line of stanza) {
    const k = other.findIndex((candidate, i) => i >= from && candidate.key === line.key && line.key.length > 5);
    if (k >= 0) { pairs.push(line.t - other[k].t); from = k + 1; }
  }
  if (pairs.length >= Math.max(1, Math.min(stanza.length, other.length) * 0.4)) {
    const shift = median(pairs);
    if (pairs.filter(x => Math.abs(x - shift) < 0.9).length >= pairs.length * 0.7) return { shift, error: 0 };
  }
  const size = Math.min(stanza.length, other.length) - 1;
  if (size < 2) return null;
  let error = 0;
  for (let i = 0; i < size; i += 1) error += Math.abs(Math.log((stanza[i + 1].t - stanza[i].t) / (other[i + 1].t - other[i].t)));
  error /= size;
  return error < 0.22 ? { shift: stanza[0].t - other[0].t, error: 0.1 + error } : null;
}

/**
 * Las fuentes suelen anotar una estrofa y un estribillo. Las demás que se cantan igual llevan los
 * mismos acordes: se copian sus compases al sitio de la canción donde suenan.
 */
export function spreadToTwins(bars, stanzas) {
  let all = bars;
  const known = line => placeOf(all, line.t) !== null;
  for (let round = 0; round < 3; round += 1) {
    const ready = stanzas.filter(stanza => stanza.length && stanza.filter(known).length >= stanza.length * 0.75);
    let changed = false;
    for (const stanza of stanzas) {
      const missing = stanza.filter(line => !known(line));
      if (!missing.length || (missing.length < 2 && stanza.length > 2)) continue;
      const twin = ready.filter(other => other !== stanza).map(other => ({ other, ...shiftBetween(stanza, other) }))
        .filter(({ shift }) => Number.isFinite(shift)).sort((a, b) => a.error - b.error)[0];
      if (!twin) continue;
      // Hasta donde llega la más corta de las dos: lo que sigue ya es otra parte de la canción.
      const last = list => { const line = list.at(-1); return line.t + Math.min(line.room, sungSeconds(line) + 1); };
      const end = Math.min(last(twin.other), last(stanza) - twin.shift);
      const from = placeOf(all, twin.other[0].t); if (from === null) continue;
      const copy = [];
      for (let i = Math.max(0, Math.floor(from + 0.5)); i < all.length && all[i].t < end; i += 1) {
        if (copy.length && !joined(all[i - 1], all[i])) break;
        copy.push({ ...all[i], t: all[i].t + twin.shift });
      }
      const free = copy.filter(bar => !all.some(other => Math.abs(other.t - bar.t) < lengthOf(bar) * 0.7));
      if (free.length) { all = [...all, ...free].sort((a, b) => a.t - b.t); changed = true; }
    }
    if (!changed) break;
  }
  return all;
}

/** Lo mínimo que se tarda en cantar un verso, deprisa. */
const leastSeconds = line => 0.35 + countSyllables(line.text) * 0.16;

/**
 * Versos que la fuente no trae, o trae escritos de otra manera: van entre los que tienen al lado si
 * hay sitio para cantarlos. Los que no caben se quedan sin tiempo: son segundas voces, o vueltas que
 * esa versión no da.
 */
function fillTimes(stanzas) {
  const lines = stanzas.flat(); const gaps = [];
  lines.forEach((line, i) => { const next = lines[i + 1]; if (line.t !== null && next && next.t !== null) gaps.push(next.t - line.t); });
  const usual = median(gaps) || 3;
  const share = (list, from, room) => {
    const total = list.reduce((sum, line) => sum + leastSeconds(line), 0); let t = from;
    list.forEach((line, k) => { if (line.t === null) line.t = t; t += leastSeconds(line) / total * room; });
  };
  for (let i = 0; i < lines.length;) {
    if (lines[i].t !== null) { i += 1; continue; }
    let end = i; while (end < lines.length && lines[end].t === null) end += 1;
    const before = lines[i - 1]; const after = lines[end]; const run = lines.slice(i, end);
    const need = run.reduce((sum, line) => sum + leastSeconds(line), 0);
    if (before && after) { if (after.t - before.t >= need + leastSeconds(before)) share([before, ...run], before.t, after.t - before.t); }
    else if (after) { const room = Math.min(after.t, usual * run.length); if (room >= need) share(run, after.t - room, room); }
    else if (before) share(run, before.t + Math.max(usual, leastSeconds(before)), usual * run.length);
    i = end;
  }
}

/** En qué compás empieza cada verso: el más cercano, con frases de una, dos o cuatro compases. */
function startBars(places) {
  const cost = length => (length < 1 ? 40 : [1, 2, 4, 8].includes(length) ? 0 : length % 2 ? 0.16 : 0.1);
  let states = null; const back = [];
  places.forEach((place, i) => {
    const near = Math.floor(place); const options = [near - 1, near, near + 1, near + 2].filter(bar => bar >= 0 && Math.abs(bar - place) <= 1.2);
    const next = options.map(bar => {
      const own = Math.abs(bar - place) + (Math.abs(bar - place) > 0.6 ? 1 : 0);
      if (!i) return { bar, cost: own, from: -1 };
      let best = null;
      states.forEach((state, k) => { const total = state.cost + own + cost(bar - state.bar); if (!best || total < best.cost) best = { bar, cost: total, from: k }; });
      return best;
    });
    back.push(next); states = next;
  });
  let k = states.reduce((best, state, i) => (state.cost < states[best].cost ? i : best), 0);
  const result = [];
  for (let i = places.length - 1; i >= 0; i -= 1) { result[i] = back[i][k].bar; k = back[i][k].from; }
  return result;
}

/** Los cambios de acorde de unos compases seguidos: [{ name, beat, t, beats }] */
function changesIn(bars) {
  const list = []; let beat = 0;
  bars.forEach((bar, i) => {
    for (const [pulse, name] of bar.on) if (list.at(-1)?.name !== name) list.push({ name, beat: beat + pulse, t: bar.t + pulse * bar.beat });
    beat += bar.per;
    if (i === bars.length - 1) list.forEach((change, k) => { change.beats = (list[k + 1]?.beat ?? beat) - change.beat; });
  });
  return list;
}

/** Un verso con cada acorde delante de la palabra que se canta cuando entra. */
function writeLine(line, changes) {
  const words = line.text.split(/\s+/).filter(Boolean);
  const times = line.words?.length === words.length ? line.words : null;
  const sizes = words.map(word => countSyllables(word) || 0.5); const total = sizes.reduce((a, b) => a + b, 0);
  const length = Math.min(line.room, sungSeconds(line)); let done = 0;
  const at = words.map((word, i) => { const t = times ? times[i] : line.t + done / total * length; done += sizes[i]; return t; });
  const before = words.map(() => []); const tail = []; let last = -1;
  changes.forEach((change, k) => {
    let word = 0;
    if (k || line.t < change.t - 0.12) {
      word = at.reduce((best, t, i) => (Math.abs(t - change.t) < Math.abs(at[best] - change.t) ? i : best), 0);
      // Pasada la última palabra, el acorde suena solo.
      if (word === words.length - 1 && change.t > at[word] + Math.max(0.45, sizes[word] * 0.27)) word = words.length;
    }
    if (word <= last) word = last + 1 < words.length && at[last + 1] - change.t < 0.9 ? last + 1 : -1;
    if (word === words.length) tail.push(change.name);
    else if (word < 0) (last + 1 < words.length ? before[last + 1] : tail).push(change.name);
    else { before[word].push(change.name); last = word; }
  });
  const text = words.map((word, i) => { const names = before[i]; return `${names.slice(0, -1).map(name => `[${name}] `).join('')}${names.length ? `[${names.at(-1)}]` : ''}${word}`; }).join(' ');
  return `${text}${tail.map(name => ` [${name}]`).join('')}`;
}

/** Compases sin letra, de cuatro en cuatro y juntando las vueltas iguales. */
function writeBars(bars) {
  const rows = [];
  for (let i = 0; i < bars.length; i += 4) {
    const changes = changesIn(bars.slice(i, i + 4));
    const text = changes.map(({ name }) => `[${name}]`).join(' '); const beats = changes.map(change => change.beats);
    const last = rows.at(-1);
    if (last && last.text === text && String(last.beats) === String(beats)) last.times += 1; else rows.push({ text, beats, times: 1 });
  }
  return rows.map(({ text, beats, times }) => ({ text: times > 1 ? `${text} x${times}` : text, beats }));
}

/** El compás más repetido de la canción. */
function usualBar(bars) {
  const count = new Map(); for (const { per } of bars) count.set(per, (count.get(per) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * Hay canciones que cuelan un compás de dos pulsos entre los de cuatro. La rejilla del Play Along va por
 * compases enteros: ese verso se redondea al más cercano, y los siguientes no se mueven.
 */
function wholeBars(beats, per) {
  const over = beats.reduce((sum, x) => sum + x, 0) % per; if (!over) return beats;
  const list = [...beats]; const long = list.findLastIndex(x => x > over);
  if (over * 2 < per && long >= 0) list[long] -= over; else list[list.length - 1] += per - over;
  return list;
}

const NAMES = { verse: 'Estrofa', chorus: 'Estribillo' };

/**
 * @param {Array<Array<{text:string, t:number|null, words?:number[]}>>} source estrofas: versos con el segundo en que empiezan
 * @param {Array} harmony tramos de acordes en el reloj de la letra
 * @returns {{ sheet:string, beats:number[][], within:number[], tempo:number, meter:number, covered:number }|null}
 *   `beats`: los pulsos de cada acorde, línea a línea; `within`: qué versos se cantan sobre los compases del de al
 *   lado; `covered`: qué parte de los versos lleva acordes medidos (0–1)
 */
export function composeTimed(source, harmony) {
  const stanzas = source.map(stanza => stanza.filter(line => isSung(line.text)).map(line => ({ ...line, key: plain(line.text) }))).filter(stanza => stanza.length);
  if (stanzas.flat().filter(line => line.t !== null).length < 4) return null;
  fillTimes(stanzas);
  const timedOf = stanza => stanza.filter(line => line.t !== null);
  const lines = timedOf(stanzas.flat());
  lines.forEach((line, i) => { line.room = Math.max(0.5, (lines[i + 1]?.t ?? line.t + 8) - line.t); });
  let bars = spreadToTwins(barsOf(harmony), stanzas.map(timedOf).filter(stanza => stanza.length)); if (!bars.length) return null;

  // Con más versos que compases (un rap), se cuenta al doble: cada verso necesita al menos un compás.
  const busy = lines.filter(line => line.room < lengthOf(bars[0]) * 0.8).length;
  if (busy > lines.length * 0.3 && bars[0].beat > 0.42 && bars.every(bar => bar.per % 2 === 0)) {
    bars = bars.flatMap(bar => [0, 1].map(half => {
      const from = half * bar.per / 2; const on = bar.on.filter(([pulse]) => pulse >= from && pulse < from + bar.per / 2).map(([pulse, name]) => [(pulse - from) * 2, name]);
      if (!on.length || on[0][0]) on.unshift([0, bar.on.filter(([pulse]) => pulse < from).at(-1)?.[1] || bar.on[0][1]]);
      return { t: bar.t + from * bar.beat, beat: bar.beat / 2, per: bar.per, on };
    }));
  }

  // Versos seguidos con sus acordes conocidos: cada grupo se reparte los compases que ocupa.
  let run = [];
  const close = () => {
    if (run.length) startBars(run.map(line => line.place)).forEach((bar, i) => { run[i].bar = Math.min(bar, bars.length - 1); });
    run = [];
  };
  for (const line of lines) {
    line.place = placeOf(bars, line.t);
    const last = run.at(-1);
    if (line.place === null) { close(); continue; }
    if (last) for (let i = Math.floor(last.place); i < Math.floor(line.place); i += 1) if (i >= 0 && !joined(bars[i], bars[i + 1])) { close(); break; }
    run.push(line);
  }
  close();

  const covered = lines.filter(line => line.bar !== undefined).length / stanzas.flat().length;
  const count = {}; const keys = stanzas.map(stanza => new Set(stanza.map(line => line.key)));
  const alike = (i, j) => stanzas[i].filter(line => keys[j].has(line.key)).length / Math.min(stanzas[i].length, stanzas[j].length);
  const repeated = stanzas.map((_, i) => stanzas.some((other, j) => j !== i && alike(i, j) >= 0.6));
  /** El primer compás seguido hacia atrás desde uno. */
  const reach = bar => { let i = bar; while (i > 0 && joined(bars[i - 1], bars[i])) i -= 1; return i; };

  /** Los renglones de una estrofa, con los pulsos de sus acordes, y los compases sin letra que la siguen. */
  const write = stanza => {
    const rows = []; let after = null; const timed = timedOf(stanza);
    for (const line of stanza) {
      // Una segunda voz se canta sobre los compases del verso de al lado.
      if (line.t === null) { rows.push({ text: line.text, within: true }); continue; }
      if (line.bar === undefined) { rows.push({ text: line.text }); continue; }
      const next = lines[lines.indexOf(line) + 1];
      let end = line.bar + 1; const limit = next?.bar > line.bar ? next.bar : bars.length;
      while (end < limit && joined(bars[end - 1], bars[end])) end += 1;
      // Hasta dónde llega el verso cantado; lo que sobra hasta el siguiente es música sola.
      const sung = Math.max(1, Math.ceil((line.t + Math.min(line.room, sungSeconds(line)) - bars[line.bar].t) / lengthOf(bars[line.bar]) - 0.2));
      const whole = [1, 2, 4, 8].find(size => size >= sung) || sung;
      const closes = line === timed.at(-1); const known = next?.bar === end;
      const usual = median(timed.slice(0, -1).map((other, k) => (timed[k + 1].bar ?? 0) - (other.bar ?? 0)).filter(size => size > 0));
      let stop = end;
      if (!known) stop = Math.min(end, line.bar + Math.max(whole, usual));
      else if (closes ? end - line.bar - whole >= 2 && end - line.bar > usual : end - line.bar - whole >= 4) stop = line.bar + Math.max(whole, closes ? Math.min(usual, end - line.bar - 2) : 0);
      const changes = changesIn(bars.slice(line.bar, stop));
      rows.push({ text: writeLine(line, changes), beats: changes.map(change => change.beats), key: line.key });
      if (known && stop < end) { if (closes) after = bars.slice(stop, end); else rows.push(...writeBars(bars.slice(stop, end))); }
      else if (!next && stop < end) after = bars.slice(stop, Math.min(end, stop + 8));
    }
    return { rows, after };
  };
  const written = stanzas.map(stanza => (timedOf(stanza).length ? write(stanza) : null));
  // Una vuelta del estribillo que la fuente no da: con los acordes de otra.
  stanzas.forEach((stanza, i) => {
    if (written[i]) return;
    const twin = stanzas.map((_, j) => j).filter(j => j !== i && timedOf(stanzas[j]).length && alike(i, j) >= 0.6).sort((a, b) => alike(i, b) - alike(i, a))[0];
    written[i] = { rows: stanza.map(line => written[twin]?.rows.find(row => row.key === line.key) || { text: line.text }), after: null };
  });

  const blocks = []; const add = (title, rows) => { if (rows.length) blocks.push({ title, rows }); };
  const first = lines[0];
  if (first.bar > 0) { const from = reach(first.bar); if (from < first.bar && bars[from].t < lengthOf(bars[from]) * 2.5) add('Intro', writeBars(bars.slice(from, first.bar))); }
  stanzas.forEach((stanza, s) => {
    const kind = repeated[s] ? 'chorus' : 'verse'; count[kind] = (count[kind] || 0) + 1; const { rows, after } = written[s];
    const title = stanza.title || source.find(list => list.includes(source.flat().find(line => line.text === stanza[0].text)))?.title;
    add(title || `${NAMES[kind]}${kind === 'verse' ? ` ${count.verse}` : ''}`, rows);
    if (after?.length) add(s === stanzas.length - 1 ? 'Final' : after.length >= 4 ? 'Instrumental' : '', writeBars(after));
  });
  const all = blocks.flatMap(block => block.rows); const sung = all.filter(row => isSung(row.text.replace(/\[[^\]]*\]/g, '').replace(/\s+x\d+$/, '')));
  const beat = median(bars.map(bar => bar.beat)); const meter = usualBar(bars);
  return {
    sheet: blocks.map(({ title, rows }) => [...(title ? [`[${title}]`] : []), ...rows.map(row => row.text)].join('\n')).join('\n\n'),
    beats: all.filter(row => row.beats).map(row => wholeBars(row.beats, meter)), within: sung.flatMap((row, i) => (row.within ? [i] : [])),
    tempo: Math.round(60 / beat), meter, covered,
  };
}
