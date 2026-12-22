/**
 * Qué cejilla deja la canción más fácil de tocar, sin cambiar el tono en que suena.
 *
 * El coste de un acorde sale de su posición real en el diccionario de la app: los
 * abiertos no cuestan, las cejillas de mano y las posiciones altas sí.
 */
import { ChordSvgRenderer } from './ChordSvgRenderer.js';
import { parseChord, transposeChordName } from './ChordTheory.js';

const MAX_FRET = 7;
const cache = new Map();

/** 0 = abierto y cómodo; 1 o más = cejilla de mano o estirar los dedos. */
export function chordEffort(chord, instrument = 'guitar') {
  const spec = parseChord(chord);
  if (!spec) return 0;
  const key = `${instrument}:${spec.key}`;
  if (cache.has(key)) return cache.get(key);
  // La primera posición es la que se enseña en el diagrama, o sea, la que se va a tocar.
  const [shape] = ChordSvgRenderer.getVoicings(chord, instrument);
  let effort = 2;
  if (shape) {
    const pressed = shape.frets.filter(fret => fret > 0);
    const open = shape.frets.filter(fret => fret === 0).length;
    const lowest = pressed.length ? Math.min(...pressed) : 0;
    const barre = pressed.length > 4 || (!open && pressed.filter(fret => fret === lowest).length > 1);
    effort = (barre ? 1 : 0) + (lowest > 3 ? 0.35 : 0) + Math.max(0, pressed.length - 3) * 0.08 + (open || !pressed.length ? 0 : 0.15);
  }
  cache.set(key, effort);
  return effort;
}

/**
 * @param {string[]} chords acordes tal como suenan, repetidos tantas veces como aparecen
 * @param {{instrument?:string, current?:number}} options
 * @returns {{fret:number, shapes:string[], easy:number, total:number}|null} null si no compensa
 */
export function suggestCapo(chords, { instrument = 'guitar', current = 0 } = {}) {
  if (instrument === 'piano' || !chords.length) return null;
  const counts = new Map();
  for (const chord of chords) if (parseChord(chord)) counts.set(chord, (counts.get(chord) || 0) + 1);
  if (!counts.size) return null;
  const costAt = fret => {
    let cost = 0;
    for (const [chord, times] of counts) cost += chordEffort(transposeChordName(chord, -fret), instrument) * times;
    return cost / chords.length;
  };
  const now = costAt(current);
  let best = { fret: current, cost: now };
  for (let fret = 0; fret <= MAX_FRET; fret += 1) {
    // A igualdad, la cejilla más baja: el mástil queda más largo y suena más lleno.
    const cost = costAt(fret) + fret * 0.012;
    if (cost < best.cost - 1e-9) best = { fret, cost };
  }
  // Solo merece la pena mover la cejilla si se nota: una cuarta parte de acorde con cejilla de mano.
  if (best.fret === current || now - best.cost < 0.25) return null;
  const shapes = [...new Set([...counts.keys()].map(chord => transposeChordName(chord, -best.fret)))];
  return { fret: best.fret, shapes, easy: shapes.filter(shape => chordEffort(shape, instrument) < 0.8).length, total: shapes.length };
}
