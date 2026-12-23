/**
 * @file LyricStanzas.js
 * @description Separa en estrofas una letra pedida a internet. Casi todas traen una línea en blanco entre
 * estrofas; las que vienen de una tirada se parten donde la grabación calla, donde se repite lo cantado
 * o, si no hay nada mejor, cada cuatro versos. Los acordes van por estrofa, y con estrofas de treinta
 * versos no se sabría cuándo cambiar.
 */
import { parseLrc } from '../audio/KaraokeTimeline.js';
import { isSung } from '../playalong/PlayAlongModel.js';

const LONGEST = 10;
const SHORTEST = 3;
const plain = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const isTitle = line => /^\[[^\]]+\]$/.test(line);
const median = list => [...list].sort((a, b) => a - b)[list.length >> 1];

const blocksOf = text => String(text).split(/\r?\n[ \t]*\r?\n/).map(block => block.split(/\r?\n/).map(line => line.trim()).filter(line => isTitle(line) || isSung(line))).filter(block => block.length);

/** Da a cada verso un nombre que se repite igual en otra copia de la letra: su texto y cuántas veces ha salido ya. */
function namer() {
  const seen = new Map();
  return line => { const key = plain(line); const times = (seen.get(key) || 0) + 1; seen.set(key, times); return `${key}#${times}`; };
}

/** Los versos con tiempos: `{ text, rest }`, con `rest` si después la grabación calla más de lo normal. */
function timedLines(synced) {
  let lines; try { lines = parseLrc(synced); } catch { return []; }
  const sung = lines.map((line, i) => ({ ...line, i })).filter(({ text }) => isSung(text));
  const gaps = sung.map((line, k) => (sung[k + 1]?.startTime ?? line.startTime + 1e5) - line.startTime);
  const usual = median(gaps) || 0;
  return sung.map((line, k) => {
    const blank = lines[line.i + 1] && !isSung(lines[line.i + 1].text);
    return { text: line.text.trim(), rest: gaps[k] > usual * 1.9 + 500 || (blank && gaps[k] > usual * 1.35) };
  });
}

/** Un trozo todavía largo: se corta donde empieza algo ya cantado y lo que quede, en grupos de cuatro o de seis. */
function cutByRepeats(lines) {
  const keys = lines.map(plain); const starts = new Set();
  for (let i = 4; i < lines.length - 1; i += 1) {
    const before = keys.indexOf(keys[i]);
    if (before < i && keys[i].length > 6 && keys[i + 1] === keys[before + 1]) starts.add(before).add(i);
  }
  const edges = [0];
  for (const start of [...starts].sort((a, b) => a - b)) if (start - edges.at(-1) >= SHORTEST && lines.length - start >= SHORTEST) edges.push(start);
  return edges.flatMap((from, i) => {
    const piece = lines.slice(from, edges[i + 1]);
    if (piece.length <= LONGEST) return [piece];
    const size = piece.length % 4 && piece.length % 6 === 0 ? 6 : 4; const parts = [];
    for (let k = 0; k < piece.length; k += size) parts.push(piece.slice(k, k + size));
    // Los versos que sobran se quedan con los de antes.
    if (parts.at(-1).length < SHORTEST) parts.at(-2).push(...parts.pop());
    return parts;
  });
}

/**
 * @param {{plain?:string, synced?:string}} lyrics
 * @returns {string} la letra, con una línea en blanco entre estrofas
 */
export function lyricStanzas({ plain: text = '', synced = '' } = {}) {
  const timed = synced ? timedLines(synced) : [];
  const blocks = blocksOf(text || timed.map(line => line.text).join('\n'));
  if (!blocks.some(block => block.length > LONGEST)) return blocks.map(block => block.join('\n')).join('\n\n');
  const rests = new Set(); const timedName = namer();
  for (const line of timed) { const name = timedName(line.text); if (line.rest) rests.add(name); }
  const name = namer();
  return blocks.flatMap(block => {
    const pieces = [[]]; const long = block.length > LONGEST;
    block.forEach((line, i) => {
      pieces.at(-1).push(line); if (isTitle(line)) return;
      if (rests.has(name(line)) && long && i < block.length - 1) pieces.push([]);
    });
    return pieces.flatMap(piece => (piece.length > LONGEST ? cutByRepeats(piece) : [piece]));
  }).map(block => block.join('\n')).join('\n\n');
}
