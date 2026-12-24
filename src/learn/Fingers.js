/**
 * Qué dedo va en cada tecla (1, el pulgar). Se busca la forma de tocar una mano entera que menos la mueve y menos
 * la estira: cada dedo tiene su sitio respecto a la mano, y lo que se paga es salirse de él o desplazarla.
 */
import { isBlack, stepsOf } from './Piece.js';

/** Semitonos desde el pulgar con la mano relajada. */
const PLACE = [0, 0, 2, 4, 5, 7];
const WEAK = [0, 0, 0, 0, .25, .3];
const BY_SIZE = [[], [[1], [2], [3], [4], [5]], [], [], []];
for (let a = 1; a <= 5; a += 1) for (let b = a + 1; b <= 5; b += 1) { BY_SIZE[2].push([a, b]); for (let c = b + 1; c <= 5; c += 1) { BY_SIZE[3].push([a, b, c]); for (let d = c + 1; d <= 5; d += 1) BY_SIZE[4].push([a, b, c, d]); } }

/** @param {object[]} notes las de una mano @param {'R'|'L'} hand @returns {Map<number, number>} número de nota → dedo */
export function fingersOf(notes, hand) {
  const found = new Map(); const side = hand === 'L' ? -1 : 1;
  const steps = stepsOf(notes).map(step => ({ ...step, played: step.notes.map(note => ({ id: note.id, x: note.midi * side, black: isBlack(note.midi) })).sort((a, b) => a.x - b.x) })).filter(({ played }) => played.length <= 4);
  let before = null; const trail = [];
  for (const [index, { at, played }] of steps.entries()) {
    const now = BY_SIZE[played.length].map(fingers => {
      let cost = 0; const spots = played.map((note, i) => note.x - PLACE[fingers[i]]);
      fingers.forEach((finger, i) => { cost += (played.length > 1 ? (finger === 4 ? .25 : 0) : WEAK[finger]) + (finger === 1 && played[i].black ? 1 : 0); if (i) cost += Math.abs(spots[i] - spots[i - 1]) * .6; });
      // Un acorde de tres notas en una quinta se toca con 1, 3 y 5; el segundo dedo es para los más abiertos.
      if (played.length === 3 && played[2].x - played[0].x <= 7 && fingers[1] !== 3) cost += .3;
      return { fingers, own: cost, spot: spots.reduce((sum, spot) => sum + spot, 0) / spots.length, cost, from: -1 };
    });
    if (before) {
      // Con una pausa en medio la mano se recoloca sin esfuerzo.
      const last = steps[index - 1]; const rest = at - Math.max(...last.notes.map(note => note.at + note.length)) > .4 ? .3 : 1;
      for (const way of now) {
        let best = Infinity;
        before.forEach((old, i) => {
          let move = Math.max(0, Math.abs(way.spot - old.spot) - .5) * .7 * rest;
          if (played.length === 1 && last.played.length === 1) {
            const step = played[0].x - last.played[0].x; const [a] = old.fingers; const [b] = way.fingers;
            if (step === 0) move += a === b ? 0 : 1; else if (a === b) move += 2 * rest;
            // Solo el pulgar pasa por debajo, y los demás por encima de él.
            else if ((step > 0) !== (b > a) && a !== 1 && b !== 1) move += 4 * rest;
          }
          if (old.cost + move < best) { best = old.cost + move; way.from = i; }
        });
        way.cost = best + way.own;
      }
    }
    trail.push(now); before = now;
  }
  let at = before ? before.indexOf(before.reduce((a, b) => (b.cost < a.cost ? b : a))) : -1;
  for (let i = trail.length - 1; i >= 0; i -= 1) { const way = trail[i][at]; steps[i].played.forEach((note, k) => found.set(note.id, way.fingers[k])); at = way.from; }
  return found;
}
