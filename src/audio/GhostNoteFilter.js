// Post-filtro de notas fantasma para transcripciones audio→notas (p. ej. Basic Pitch).
//
// Idea (adaptada, sin copiar código): antes de guardar una transcripción,
// descartar las teclas que no suenan en la grabación. Un modelo puede
// inventar notas (armónicos, ruido, resonancias); si en la ventana temporal
// de una nota no hay energía en su frecuencia fundamental, esa nota no
// estaba sonando y se descarta.
//
// Referencia externa y contexto completo: docs/TRANSCRIPCION-FILTRO-FANTASMA.md
//
// OJO, criterio de Eneko: esto reduce notas falsas, pero NO convierte una
// transcripción en «la versión exacta del vídeo». Ninguna transcripción se
// marca exacta sin verificación independiente.

const midiToFreq = midi => 440 * 2 ** ((midi - 69) / 12);

/** Energía de Goertzel a una frecuencia, normalizada por la ventana. */
function goertzelPower(samples, start, end, freq, sampleRate) {
  const n = end - start;
  if (n <= 0) return 0;
  const w = (2 * Math.PI * freq) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = start; i < end; i++) {
    const s = samples[i] + coeff * s1 - s2;
    s2 = s1; s1 = s;
  }
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return power / (n * n); // ~ (amplitud/2)^2 para un seno puro en esa frecuencia
}

/**
 * ¿Suena esta nota en el audio durante su ventana?
 * Compara la energía en su fundamental (y primer armónico, con menos peso)
 * contra la energía total de la ventana.
 * Devuelve la razón 0..~1: cerca de 1 si la nota domina la ventana.
 */
export function noteEnergyRatio(note, samples, sampleRate, { padSeconds = 0.02 } = {}) {
  const start = Math.max(0, Math.floor((note.start - padSeconds) * sampleRate));
  const end = Math.min(samples.length, Math.ceil((note.end + padSeconds) * sampleRate));
  if (end - start < 32) return 0;
  let total = 0;
  for (let i = start; i < end; i++) total += samples[i] * samples[i];
  total /= (end - start);
  if (total <= 1e-12) return 0; // silencio: no suena nada
  const f0 = midiToFreq(note.midi);
  const fundamental = 4 * goertzelPower(samples, start, end, f0, sampleRate);
  const harmonic = 4 * goertzelPower(samples, start, end, f0 * 2, sampleRate);
  return Math.min(1, (fundamental + 0.5 * harmonic) / total);
}

/**
 * Descarta las notas sin energía en su ventana.
 * notes: [{start, end, midi, amp?}] en segundos. samples: mono Float32Array o array.
 * options.threshold: razón mínima para conservar (defecto 0.08).
 * Devuelve { kept, discarded } con el registro de descartadas y su razón,
 * para poder auditar cuántas se quitaron y por qué.
 */
export function filterGhostNotes(notes, samples, sampleRate, { threshold = 0.08, padSeconds = 0.02 } = {}) {
  const kept = [], discarded = [];
  for (const note of notes) {
    const ratio = noteEnergyRatio(note, samples, sampleRate, { padSeconds });
    if (ratio >= threshold) kept.push({ ...note, energyRatio: ratio });
    else discarded.push({ ...note, energyRatio: ratio });
  }
  return { kept, discarded, discardedCount: discarded.length };
}
