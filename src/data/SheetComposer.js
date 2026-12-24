/**
 * @file SheetComposer.js
 * @description Junta la letra de una canción con su progresión de acordes, que las fuentes públicas dan
 * por secciones y sin decir en qué palabra cae cada uno. Medido con las hojas correctas que ya tenía la
 * app, verso a verso solo se acierta el 27 % del tiempo: por eso van por estrofa y no sobre la letra.
 */

import { parseChord } from '../tools/chord/ChordTheory.js';
import { foldLoops, writeChordLines, writeStanzaLine } from '../tools/chord/StanzaLine.js';
import { quality } from './catalog/HarmonyCheck.js';

const NOT_SUNG = new Set(['intro', 'outro', 'solo', 'interlude', 'instrumental']);
const NAME = '(?:pre[- ]?|post[- ]?)?(?:verse|chorus|bridge|intro|outro|hook|refrain|interlude|coro|estribillo|verso|estrofa|puente|interludio|solo|instrumental|final)';
/** «[Verse 1: Drake]», «(Coro)», «Estribillo:». Un verso que empieza por «Solo…» no es un título. */
const LABEL_LINE = new RegExp(`^(?:[[(]\\s*(${NAME}\\b[^\\])]*)[\\])]|(${NAME}\\s*\\d*))\\s*:?\\s*(?:x\\d+)?$`, 'i');
const plain = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const bit = chord => 1 << (chord.root + (chord.minor ? 12 : 0));
const count = mask => { let n = 0; for (let m = mask; m; m &= m - 1) n++; return n; };
/** Acordes en común entre dos conjuntos (0–1), sin mirar el orden. */
export const overlap = (a, b) => { const union = count(a | b); return union ? count(a & b) / union : 1; };
export const maskOf = chords => chords.reduce((mask, chord) => mask | bit(chord), 0);

/** Estrofas de una letra. `chorus` marca las que se repiten casi iguales. */
export function readStanzas(lyrics) {
  const stanzas = []; let lines = []; let title = '';
  const close = () => { if (lines.length) { stanzas.push({ lines, title }); title = ''; } lines = []; };
  for (const raw of String(lyrics).split(/\r?\n/)) {
    const text = raw.trim();
    const tag = text.match(LABEL_LINE) || text.match(/^\[([^\]]+)\]$/);
    if (!text || tag) { close(); if (tag) title = (tag[1] || tag[2]).trim(); continue; }
    lines.push(text);
  }
  close();
  const keys = stanzas.map(stanza => new Set(stanza.lines.map(plain)));
  stanzas.forEach((stanza, i) => {
    stanza.twins = stanzas.map((other, j) => j).filter(j => j !== i
      && [...keys[i]].filter(key => keys[j].has(key)).length / Math.min(keys[i].size, keys[j].size) >= 0.6);
    stanza.chorus = stanza.twins.length > 0;
  });
  return stanzas;
}

/** Une cada estrofa con una sección de la fuente, en orden. Devuelve índices de sección (o -1). */
export function matchSections(stanzas, sections) {
  const m = stanzas.length; const n = sections.length;
  const fit = (stanza, section) => {
    if (!section.chords.length || NOT_SUNG.has(section.label)) return -3;
    const chorus = section.label === 'chorus'; const bridge = section.label === 'bridge';
    if (stanza.chorus) return chorus ? 1.4 : bridge ? -0.6 : -0.5;
    return chorus ? -0.7 : bridge ? 0.5 : 0.8;
  };
  const score = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(-Infinity));
  const back = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(null));
  score[0].fill(0);
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const value = fit(stanzas[i - 1], sections[j - 1]);
      // Avanzar a esta sección saltando otras; saltarse una con letra cuesta algo.
      for (let k = 0; k <= j; k++) {
        if (score[i - 1][k] === -Infinity) continue;
        let skipped = 0;
        for (let x = k + 1; x < j; x++) if (!NOT_SUNG.has(sections[x - 1].label) && sections[x - 1].chords.length) skipped += 0.25;
        const stay = k === j ? -0.15 : 0; // dos estrofas seguidas en la misma sección
        const total = score[i - 1][k] + value - skipped + stay;
        if (total > score[i][j]) { score[i][j] = total; back[i][j] = k; }
      }
    }
  }
  let end = 0; for (let j = 1; j <= n; j++) if (score[m][j] > score[m][end]) end = j;
  const result = new Array(m).fill(-1); let j = end;
  for (let i = m; i > 0 && j > 0; i--) { result[i - 1] = j - 1; j = back[i][j]; }
  return { assigned: result, score: m ? score[m][end] / m : 0 };
}

/** Sitios en los que una estrofa no suele empezar: a mitad de una vuelta que se repite. */
function insideLoops(chords) {
  const inside = new Uint8Array(chords.length + 1); let at = 0;
  for (const { chords: loop, times } of foldLoops(chords.map(({ name }) => name))) {
    if (times > 1) for (let i = 0; i < loop.length * times; i += 1) if (i % loop.length) inside[at + i] = 1;
    at += loop.length * times;
  }
  return inside;
}

/** Reparte una progresión sin secciones entre las estrofas (programación dinámica). */
export function splitSequence(stanzas, chords) {
  const m = stanzas.length; const n = chords.length;
  if (!m || !n) return null;
  const inside = insideLoops(chords);
  let best = null;
  for (const perLine of [1, 1.5, 2, 3, 4, 6]) {
    let templates = new Array(m).fill(null);
    let result = null;
    for (let round = 0; round < 4; round++) { result = splitPass(stanzas, chords, perLine, templates, inside); templates = learnTemplates(stanzas, chords, result.ranges); }
    if (!best || result.quality > best.quality) best = result;
  }
  return best;
}

function splitPass(stanzas, chords, perLine, templates, inside) {
  const m = stanzas.length; const n = chords.length;
  const score = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(-Infinity));
  const from = Array.from({ length: m + 1 }, () => new Int32Array(n + 1).fill(-1));
  const gap = Array.from({ length: m + 1 }, () => new Int32Array(n + 1).fill(-1));
  score[0][0] = 0;
  const openGap = i => { // compases sin letra entre estrofas
    let value = -Infinity; let start = -1; const source = Float64Array.from(score[i]); const cost = i === 0 || i === m ? 0.03 : 0.06;
    for (let p = 0; p <= n; p++) {
      if (p) { value -= chords[p - 1].sung === false ? 0.002 : cost; if (value > score[i][p]) { score[i][p] = value; gap[i][p] = start; } }
      if (source[p] - 0.2 > value) { value = source[p] - 0.2; start = p; }
    }
  };
  openGap(0);
  for (let i = 0; i < m; i++) {
    const lines = stanzas[i].lines.length; const expected = lines * perLine; const limit = Math.min(n, Math.max(8, lines * 9)); const template = templates[i];
    for (let p = 0; p <= n; p++) {
      const base = score[i][p]; if (base === -Infinity) continue;
      if (base - 0.9 > score[i + 1][p]) { score[i + 1][p] = base - 0.9; from[i + 1][p] = p; } // la fuente no repite el estribillo
      let mask = 0;
      const seam = (p > 0 && p < n && bit(chords[p]) === bit(chords[p - 1]) ? 0.25 : 0) - (inside[p] ? 0.35 : 0);
      for (let size = 1; size <= limit && p + size <= n; size++) {
        const chord = chords[p + size - 1]; if (chord.sung === false) break;
        mask |= bit(chord);
        let value = base + seam + 1 - Math.min(1.5, Math.abs(Math.log2(size / expected)) * 0.8);
        if (template) value += 1.3 * (overlap(mask, template.mask) - 0.5) - 0.5 * Math.min(1.5, Math.abs(Math.log2(size / template.size)));
        if (value > score[i + 1][p + size]) { score[i + 1][p + size] = value; from[i + 1][p + size] = p; }
      }
    }
    openGap(i + 1);
  }
  const ranges = new Array(m); let p = n;
  for (let i = m; i > 0; i--) { if (gap[i][p] >= 0) p = gap[i][p]; const start = from[i][p]; ranges[i - 1] = [start, p]; p = start; }
  const used = ranges.reduce((sum, [a, b]) => sum + b - a, 0);
  return { ranges, quality: score[m][n] / m, used: used / n };
}

function learnTemplates(stanzas, chords, ranges) {
  return stanzas.map((stanza, i) => {
    const pool = [i, ...stanza.twins, ...stanzas.map((other, j) => j).filter(j => j !== i && !stanza.chorus && !stanzas[j].chorus && stanzas[j].lines.length === stanza.lines.length)];
    const options = [...new Set(pool)].filter(j => ranges[j][1] > ranges[j][0]).map(j => ({ mask: maskOf(chords.slice(...ranges[j])), size: ranges[j][1] - ranges[j][0] }));
    if (!options.length) return null;
    return options.reduce((best, option) => { const sum = options.reduce((total, other) => total + overlap(option.mask, other.mask), 0); return !best || sum > best.sum ? { ...option, sum } : best; }, null);
  });
}

/** Un acorde con lo que hace falta para compararlo: su raíz y si es menor. */
export function readChord(name) {
  const chord = parseChord(name);
  if (!chord) return null;
  const kind = quality(chord);
  return { name, root: chord.rootPc, minor: kind === 'min' || kind === 'dim' };
}

const HEADINGS = { intro: 'Intro', verse: 'Estrofa', pre: 'Pre-estribillo', chorus: 'Estribillo', bridge: 'Puente', solo: 'Solo', interlude: 'Interludio', instrumental: 'Instrumental', outro: 'Final' };
const KINDS = [[/^intro/i, 'intro'], [/^pre[-\s]?(chorus|coro|estribillo)/i, 'pre'], [/^(verse|verso|estrofa)/i, 'verse'], [/^(chorus|coro|estribillo|refrain)/i, 'chorus'], [/^(bridge|puente)/i, 'bridge'], [/^(outro|final|coda)/i, 'outro'], [/^solo/i, 'solo'], [/^(interlude|interludio)/i, 'interlude'], [/^instrumental/i, 'instrumental']];

/** Los trozos de una hoja que solo tiene acordes: [{ label, chords }], para ponerles letra después. */
export function partsOf(sheet) {
  const parts = [];
  for (const raw of String(sheet).split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const title = line.match(/^\[([^\]]+)\]$/)?.[1];
    if (title && !parseChord(title)) { parts.push({ label: KINDS.find(([pattern]) => pattern.test(title))?.[1] || 'verse', chords: [] }); continue; }
    if (!parts.length) parts.push({ label: '', chords: [] });
    const times = Number(line.match(/x(\d+)\s*$/)?.[1]) || 1; const names = [...line.matchAll(/\[([^\]]+)\]/g)].map(([, name]) => readChord(name)).filter(Boolean);
    for (let i = 0; i < times; i += 1) parts.at(-1).chords.push(...names);
  }
  return parts.filter(({ chords }) => chords.length);
}

const names = chords => chords.map(({ name }) => name);

const MOST = 8; // acordes por renglón

/** Los acordes de un trozo sin letra: cada vuelta en su renglón con «x4» y ninguno interminable. */
function chordRows(list) {
  const rows = [];
  for (const { chords, times } of foldLoops(list)) {
    if (times > 1 && chords.length <= MOST) { rows.push(writeChordLines([{ chords, times }])); continue; }
    const all = Array.from({ length: times }, () => chords).flat();
    for (let from = 0; from < all.length;) {
      const left = all.length - from; const size = left <= MOST ? left : left <= MOST + 2 ? Math.ceil(left / 2) : MOST;
      rows.push(writeChordLines([{ chords: all.slice(from, from + size), times: 1 }])); from += size;
    }
  }
  return rows.join('\n');
}

/** Una hoja con acordes y sin letra. Los trozos sin nombre van sin título. */
export function chordSheet(parts) {
  const filled = parts.filter(({ chords }) => chords.length); const verses = filled.filter(({ label }) => label === 'verse').length; let seen = 0;
  return filled.map(({ label, chords }) => {
    const title = HEADINGS[label] ? `[${HEADINGS[label]}${label === 'verse' && verses > 1 ? ` ${seen += 1}` : ''}]\n` : '';
    return title + chordRows(names(chords));
  }).join('\n\n');
}

/** Reparte los acordes de una sección entre las estrofas seguidas que la cantan. */
function share(chords, stanzas) {
  const lines = stanzas.reduce((sum, stanza) => sum + stanza.lines.length, 0);
  // Con menos de un acorde por verso, la fuente ha escrito una vuelta y cada estrofa la repite entera.
  if (stanzas.length === 1 || chords.length < lines) return stanzas.map(() => chords);
  let from = 0; let done = 0;
  return stanzas.map(stanza => { done += stanza.lines.length; const to = Math.round(chords.length * done / lines); const part = chords.slice(from, to); from = to; return part; });
}

/**
 * Junta una letra con la progresión de la canción.
 * @param {string} lyrics
 * @param {Array<{label:string, chords:Array<{name:string,root:number,minor:boolean}>}>} parts con `label` vacío si
 *   la fuente no dice qué es cada trozo
 * @returns {{ sheet: string, trust: number }|null} `trust`: cuánto fiarse del reparto (0–1, aprox.)
 */
export function composeSheet(lyrics, parts) {
  const stanzas = readStanzas(lyrics);
  const total = parts.reduce((sum, part) => sum + part.chords.length, 0);
  if (!stanzas.length || !total) return null;
  const labelled = parts.some(part => ['verse', 'chorus'].includes(part.label));
  let trust; let chordsOf; const before = stanzas.map(() => []); const after = []; let labels = [];
  if (labelled) {
    const { assigned, score } = matchSections(stanzas, parts); trust = score;
    chordsOf = new Array(stanzas.length).fill(null);
    for (let i = 0; i < stanzas.length;) {
      let end = i + 1; while (end < stanzas.length && assigned[end] === assigned[i]) end += 1;
      if (assigned[i] >= 0) share(parts[assigned[i]].chords, stanzas.slice(i, end)).forEach((chords, k) => { chordsOf[i + k] = chords; });
      i = end;
    }
    labels = assigned.map((index, i) => (index < 0 || index === assigned[i - 1] ? '' : parts[index].label));
    // La introducción, los solos y el final van donde los pone la fuente.
    let next = 0;
    parts.forEach((part, index) => {
      while (next < stanzas.length && (assigned[next] < 0 || assigned[next] <= index)) next += 1;
      if (NOT_SUNG.has(part.label) && part.chords.length) (next < stanzas.length ? before[next] : after).push(part);
    });
  } else {
    const chords = parts.flatMap(part => part.chords.map(chord => (NOT_SUNG.has(part.label) ? { ...chord, sung: false } : chord)));
    const split = splitSequence(stanzas, chords); trust = split.quality / 1.6;
    chordsOf = split.ranges.map(([from, to]) => (to > from ? chords.slice(from, to) : null));
    const first = split.ranges.find(([from, to]) => to > from)?.[0] || 0;
    if (first) before[0].push({ label: 'intro', chords: chords.slice(0, first) });
  }
  // A una estrofa sin acordes propios le valen los de otra igual o, si no la hay, los de una parecida.
  const has = i => chordsOf[i]?.length;
  if (!chordsOf.some((_, i) => has(i))) return null;
  chordsOf = chordsOf.map((chords, i) => {
    if (chords?.length) return chords;
    const near = [...stanzas[i].twins, ...stanzas.map((_, j) => j).filter(j => stanzas[j].chorus === stanzas[i].chorus).sort((a, b) => Math.abs(a - i) - Math.abs(b - i)), ...stanzas.map((_, j) => j)];
    return chordsOf[near.find(has)];
  });
  const count = {}; const instrumental = ({ label, chords }) => `[${HEADINGS[label]}]\n${chordRows(names(chords))}`;
  const blocks = stanzas.flatMap((stanza, i) => {
    const label = labels[i]; const told = stanza.title;
    // El título de la sección solo se pone si la letra lo confirma: un estribillo se repite.
    const sure = label && (label === 'chorus') === stanza.chorus;
    if (sure && !told) count[label] = (count[label] || 0) + 1;
    const title = told ? `[${told}]\n` : sure ? `[${HEADINGS[label]}${label === 'verse' ? ` ${count.verse}` : ''}]\n` : '';
    return [...before[i].map(instrumental), `${title}${writeStanzaLine(foldLoops(names(chordsOf[i])))}\n${stanza.lines.join('\n')}`];
  });
  return { sheet: [...blocks, ...after.map(instrumental)].join('\n\n'), trust };
}
