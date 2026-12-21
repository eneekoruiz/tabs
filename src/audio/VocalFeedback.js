// Feedback de canto a partir de lo que de verdad se oye: afinación con signo (alto/bajo),
// entradas a tiempo, aire al final de las notas largas, estabilidad y respiraciones.
// Recibe un fotograma por cada paso del carril (PitchLaneCanvas) y no toca el DOM.

const RECENT_MS = 2600;
const TIP_HOLD_MS = 3200;
const BREATH_GAP_MS = 350;      // una pausa así ya da para respirar
const LONG_PHRASE_MS = 2600;    // frases más largas piden respiración preparada
const LONG_NOTE_MS = 900;
const LATE_MS = 180;
const VALID_CENTS = 160;        // más lejos que esto es otra nota, no una desafinación

export function signedFoldedCents(sungMidi, targetMidi) {
  const diff = sungMidi - targetMidi;
  return (diff - Math.round(diff / 12) * 12) * 100;
}

export class VocalFeedback {
  constructor() {
    this.blocks = [];
    this.breaths = [];
    this.reset();
  }

  /** Prepara las notas de referencia y calcula dónde se respira. */
  setBlocks(blocks = []) {
    this.blocks = blocks.filter(b => !b.isInterlude).slice().sort((a, b) => a.startTime - b.startTime);
    this.breaths = [];
    let phraseStart = this.blocks[0]?.startTime ?? 0;
    for (let i = 0; i < this.blocks.length - 1; i += 1) {
      const end = this.blocks[i].startTime + this.blocks[i].duration;
      const gap = this.blocks[i + 1].startTime - end;
      if (gap >= BREATH_GAP_MS) {
        this.breaths.push({ time: end, gap, phraseMs: end - phraseStart, before: this.blocks[i], after: this.blocks[i + 1] });
        phraseStart = this.blocks[i + 1].startTime;
      }
    }
    this.reset();
  }

  reset() {
    this.stats = new Map();
    this.recent = [];
    this.restVoicedMs = 0;
    this.restMs = 0;
    this.tip = null;
    this.tipSince = -Infinity;
    this.lastFrameTime = null;
  }

  _stat(block) {
    let s = this.stats.get(block);
    if (!s) {
      s = { onset: null, lastVoiced: null, voicedMs: 0, expectedMs: 0, n: 0, sum: 0, sumSq: 0 };
      this.stats.set(block, s);
    }
    return s;
  }

  /**
   * @param {{time:number, deltaMs:number, block:object|null, sungMidi:number|null}} frame
   *   time: momento de la canción evaluado (ya compensado de latencia)
   */
  frame({ time, deltaMs, block, sungMidi }) {
    if (!(deltaMs > 0) || deltaMs > 250) return;
    this.lastFrameTime = time;
    const voiced = Number.isFinite(sungMidi);
    if (!block) {
      // Entre frases: ¿se respira o se sigue cantando?
      const inGap = this.breaths.some(b => time >= b.time && time < b.time + b.gap);
      if (inGap) { this.restMs += deltaMs; if (voiced) this.restVoicedMs += deltaMs; }
      return;
    }
    const s = this._stat(block);
    s.expectedMs += deltaMs;
    if (!voiced) return;
    s.voicedMs += deltaMs;
    if (s.onset === null) s.onset = time - block.startTime;
    s.lastVoiced = time;
    const cents = signedFoldedCents(sungMidi, block.midi);
    if (Math.abs(cents) <= VALID_CENTS) {
      s.n += 1; s.sum += cents; s.sumSq += cents * cents;
      this.recent.push({ time, cents });
    }
    while (this.recent.length && this.recent[0].time < time - RECENT_MS) this.recent.shift();
  }

  _done(time) {
    return this.blocks.filter(b => b.startTime + b.duration <= time && this.stats.get(b)?.expectedMs > 0);
  }

  tendency(samples = this.recent) {
    if (samples.length < 18) return null;
    return samples.reduce((a, s) => a + s.cents, 0) / samples.length;
  }

  /** Consejo para este instante, o null. Se mantiene unos segundos para poder leerlo. */
  liveTip(time) {
    const candidate = this._candidate(time);
    if (this.tip && time - this.tipSince < TIP_HOLD_MS && (!candidate || candidate.priority <= this.tip.priority)) return this.tip;
    if (!candidate) {
      if (this.tip && time - this.tipSince >= TIP_HOLD_MS) this.tip = null;
      return this.tip;
    }
    if (!this.tip || candidate.id !== this.tip.id) { this.tip = candidate; this.tipSince = time; }
    return this.tip;
  }

  _candidate(time) {
    // 1. Respiración preparada: avisa justo antes de una pausa tras una frase larga.
    const breath = this.breaths.find(b => b.time - time > 0 && b.time - time < 1100 && b.phraseMs >= LONG_PHRASE_MS);
    if (breath) return { id: `breath-${breath.time}`, kind: 'breath', priority: 3, text: 'Respira en la pausa que viene: por la nariz, hinchando la tripa, sin subir los hombros.' };

    const done = this._done(time).slice(-4);
    // 2. Sin voz en las últimas notas.
    if (done.length >= 3 && done.every(b => this.stats.get(b).voicedMs < 60)) {
      return { id: 'silent', kind: 'level', priority: 2, text: 'No te oigo en estas notas: acércate al micro o canta con más cuerpo.' };
    }
    // 3. Tendencia de afinación.
    const t = this.tendency();
    if (t !== null && t > 28) return { id: 'sharp', kind: 'pitch', priority: 2, text: 'Vas un pelín alto: suelta la garganta y deja caer la nota, sin apretar.' };
    if (t !== null && t < -28) return { id: 'flat', kind: 'pitch', priority: 2, text: 'Te quedas un poco bajo: apoya más aire y piensa la nota «por encima».' };
    // 4. Entradas tarde.
    const onsets = done.map(b => this.stats.get(b).onset).filter(v => v !== null);
    if (onsets.length >= 3 && onsets.reduce((a, v) => a + v, 0) / onsets.length > LATE_MS) {
      return { id: 'late', kind: 'timing', priority: 1, text: 'Entras algo tarde: coge aire antes y ataca la sílaba justo en la nota.' };
    }
    // 5. Aire al final de las notas largas.
    const lastLong = done.filter(b => b.duration >= LONG_NOTE_MS).slice(-1)[0];
    if (lastLong) {
      const s = this.stats.get(lastLong);
      if (s.lastVoiced !== null && s.voicedMs > 200 && s.lastVoiced < lastLong.startTime + lastLong.duration * 0.72) {
        return { id: `fade-${lastLong.startTime}`, kind: 'breath', priority: 1, text: 'Se te acaba el aire al final de la nota larga: respira antes y gasta el aire poco a poco.' };
      }
      if (s.n >= 25) {
        const sd = Math.sqrt(Math.max(0, s.sumSq / s.n - (s.sum / s.n) ** 2));
        if (sd > 32) return { id: `wobble-${lastLong.startTime}`, kind: 'stability', priority: 1, text: 'La nota larga tiembla: sostén el aire con el abdomen y no empujes con la garganta.' };
      }
    }
    // 6. Refuerzo positivo cuando todo va bien.
    if (t !== null && Math.abs(t) < 12 && this.recent.length > 40) return { id: 'good', kind: 'good', priority: 0, text: 'Muy centrado: mantén esa colocación.' };
    return null;
  }

  /** Breath marks for the canvas (times in the song). */
  breathMarks() {
    return this.breaths.filter(b => b.phraseMs >= LONG_PHRASE_MS * 0.6).map(b => b.time);
  }

  /** Resumen final con lo que se ha oído durante la toma. */
  summary() {
    const done = this.blocks.filter(b => this.stats.get(b)?.expectedMs > 0);
    let n = 0; let sum = 0;
    let late = 0; let onsetCount = 0; let onsetSum = 0;
    let fades = 0; let longNotes = 0; let wobbly = 0;
    const fadeWords = [];
    for (const block of done) {
      const s = this.stats.get(block);
      n += s.n; sum += s.sum;
      if (s.onset !== null) { onsetCount += 1; onsetSum += s.onset; if (s.onset > LATE_MS) late += 1; }
      if (block.duration >= LONG_NOTE_MS && s.voicedMs > 200) {
        longNotes += 1;
        if (s.lastVoiced !== null && s.lastVoiced < block.startTime + block.duration * 0.72) {
          fades += 1;
          const word = String(block.text || '').replace(/[^\p{L}\p{N}'’ -]/gu, '').trim();
          if (word && fadeWords.length < 3 && !fadeWords.includes(word)) fadeWords.push(word);
        }
        if (s.n >= 25 && Math.sqrt(Math.max(0, s.sumSq / s.n - (s.sum / s.n) ** 2)) > 32) wobbly += 1;
      }
    }
    const tendency = n >= 30 ? Math.round(sum / n) : null;
    const avgOnset = onsetCount ? Math.round(onsetSum / onsetCount) : null;
    const restSinging = this.restMs > 1500 ? this.restVoicedMs / this.restMs : 0;
    const tips = [];
    if (tendency !== null && tendency > 20) tips.push({ kind: 'pitch', title: `Tiendes a ir alto (+${tendency} cents)`, text: 'Relaja la mandíbula y la garganta; imagina que la nota cae en lugar de subir a buscarla.' });
    else if (tendency !== null && tendency < -20) tips.push({ kind: 'pitch', title: `Tiendes a quedarte bajo (${tendency} cents)`, text: 'Suele ser falta de apoyo: más aire desde el abdomen y la boca algo más abierta en las vocales.' });
    if (onsetCount >= 4 && late / onsetCount > 0.35) tips.push({ kind: 'timing', title: `Entras tarde en ${late} de ${onsetCount} notas (media ${avgOnset} ms)`, text: 'Coge aire durante la pausa anterior, no al empezar la frase, y marca la consonante a tiempo.' });
    if (fades >= 1 && fades / longNotes > 0.3) tips.push({ kind: 'breath', title: fades === 1 ? 'Te faltó aire al final de una nota larga' : `Te falta aire al final de ${fades} notas largas`, text: `${fadeWords.length ? `Pasó en «${fadeWords.join('», «')}». ` : ''}Respira más abajo (costillas y tripa) y suelta el aire despacio, como si soplaras una vela sin apagarla.` });
    if (restSinging > 0.5) tips.push({ kind: 'breath', title: 'Apenas respiras entre frases', text: 'Aprovecha cada pausa para una respiración corta y silenciosa; así llegas entero al final de la frase.' });
    if (longNotes >= 2 && wobbly / longNotes > 0.3) tips.push({ kind: 'stability', title: wobbly === 1 ? 'Una nota larga tembló' : `${wobbly} notas largas temblaron`, text: 'Mantén la presión del aire constante y piensa en una línea recta; evita empujar con el cuello.' });
    if (!tips.length && done.length >= 6 && n >= 30) tips.push({ kind: 'good', title: 'Afinación, entradas y aire en su sitio', text: 'Prueba el modo «Exigente» o una canción con más saltos para seguir avanzando.' });
    return { tendency, avgOnset, lateEntries: late, measuredOnsets: onsetCount, fades, longNotes, wobbly, restSinging, tips: tips.slice(0, 3) };
  }
}
