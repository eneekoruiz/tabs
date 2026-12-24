/**
 * @file Judge.js
 * @description Escucha lo que se toca y lo compara con lo que había que tocar. Tiene dos formas de llevar el tiempo:
 * esperando en cada nota hasta que suene la buena, o siguiendo el ritmo sin parar.
 */
import { stepsOf } from './Piece.js';

/** Segundos, de reloj, que una nota puede ir antes o después y seguir contando; y con cuántos va a tiempo. */
export const REACH = .24;
export const ON_TIME = .1;

export class Judge {
  /** @param {object[]} notes las que hay que tocar @param {{waits?: boolean, speed?: number}} [options] */
  constructor(notes, { waits = true, speed = 1, reach = REACH, onTime = ON_TIME } = {}) {
    this.waits = waits; this.speed = speed; this.reach = reach; this.onTime = onTime;
    this.steps = stepsOf(notes).map((step, index) => ({ ...step, index, wrong: [], missed: [], offs: [], left: new Set(step.notes) }));
    this.next = 0; this.extra = 0;
  }

  get isDone() { return this.next >= this.steps.length; }
  /** Lo que se espera ahora mismo. */
  get step() { return this.steps[this.next] || null; }

  /** Hasta dónde puede avanzar la música: esperando, no pasa de la nota que falta. */
  limit(at) { return this.waits && this.step ? Math.min(at, this.step.at) : at; }

  /** Al pasar el tiempo se dan por falladas las notas que se han quedado atrás. */
  advance(at) {
    const lost = []; if (this.waits) return lost;
    while (this.step && at > this.step.at + this.reach * this.speed) {
      for (const note of this.step.left) { this.step.missed.push(note); lost.push(note); }
      this.step.left.clear(); this.next += 1;
    }
    return lost;
  }

  /**
   * Se ha tocado una tecla.
   * @param {number} midi @param {number} at por dónde va la música
   * @param {{anyOctave?: boolean}} [options] vale la misma nota en otra octava: hay teclados cortos y micrófonos que dudan
   * @returns {{kind: 'hit'|'wrong'|'free', note?: object, off?: number, stepDone?: boolean}}
   */
  press(midi, at, { anyOctave = false } = {}) {
    const { step } = this; if (!step) return { kind: 'free' };
    const find = list => [...list].find(note => note.midi === midi) || (anyOctave ? [...list].find(note => note.midi % 12 === midi % 12) : null);
    if (this.waits) {
      const note = find(step.left);
      if (note) { step.left.delete(note); const stepDone = !step.left.size; if (stepDone) this.next += 1; return { kind: 'hit', note, off: 0, stepDone }; }
      // Repetir una nota del mismo acorde que ya estaba bien no es un fallo.
      if (find(step.notes)) return { kind: 'free' };
      step.wrong.push(midi); return { kind: 'wrong', near: step };
    }
    const reach = this.reach * this.speed; let best = null;
    for (let i = this.next; i < this.steps.length && this.steps[i].at - at <= reach; i += 1) {
      const note = find(this.steps[i].left);
      if (note && Math.abs(at - this.steps[i].at) <= reach && (!best || Math.abs(at - this.steps[i].at) < Math.abs(at - best.step.at))) best = { note, step: this.steps[i] };
    }
    if (best) {
      const off = (at - best.step.at) / this.speed; best.step.left.delete(best.note); best.step.offs.push(off);
      while (this.step && !this.step.left.size) this.next += 1;
      return { kind: 'hit', note: best.note, off, stepDone: !best.step.left.size };
    }
    this.extra += 1;
    const near = this.steps.slice(Math.max(0, this.next - 1), this.next + 2).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
    if (near && Math.abs(near.at - at) < reach * 2) near.wrong.push(midi);
    return { kind: 'wrong', near };
  }

  /** Al terminar: de 0 a 1, cuántas notas han salido a la primera y cuántas a tiempo, y dónde se ha fallado. */
  result() {
    for (const step of this.steps) { for (const note of step.left) step.missed.push(note); step.left.clear(); }
    const total = this.steps.reduce((sum, step) => sum + step.notes.length, 0);
    const offs = this.steps.flatMap(step => step.offs); const mean = offs.length ? offs.reduce((a, b) => a + b, 0) / offs.length : 0;
    const clean = this.waits
      ? this.steps.reduce((sum, step) => sum + (step.wrong.length || step.missed.length ? 0 : step.notes.length), 0)
      : this.steps.reduce((sum, step) => sum + step.notes.length - step.missed.length, 0) - Math.min(this.extra, total) * .5;
    return {
      notes: total ? Math.max(0, clean / total) : 0,
      rhythm: this.waits ? null : offs.length ? offs.filter(off => Math.abs(off) <= this.onTime).length / total : 0,
      drift: this.waits ? 0 : mean,
      steps: this.steps.map(({ at, notes, wrong, missed, offs: own }) => ({ at, notes, wrong, missed, late: own.some(off => off > this.onTime), early: own.some(off => off < -this.onTime) })),
    };
  }
}

const SUNG = .3; const STEADY = .7; const NEAR = .65;
/** Cuántos semitonos hay de lo que se canta a la nota, sin contar la octava: cada voz canta en la suya. */
export const offKey = (sung, midi) => ((sung - midi) % 12 + 18) % 12 - 6;

/** Para cantar: una nota vale si se mantiene afinada un momento, y no por el instante en que empieza. */
export class SingJudge extends Judge {
  constructor(notes, options) { super(notes, { reach: .3, onTime: .22, ...options }); this.held = 0; this.off = 0; this.good = new Map(); }

  /** Una nota se pierde cuando se acaba, no cuando empieza. */
  advance(at) {
    const lost = []; if (this.waits) return lost;
    while (this.step && at > this.step.at + this.step.notes[0].length + .06) {
      const [note] = this.step.notes; const sung = this.good.get(note);
      if (sung && sung.seconds >= Math.min(SUNG, note.length / this.speed * .4)) this.step.offs.push(Math.max(0, sung.first - note.at) / this.speed); else { this.step.missed.push(note); lost.push(note); }
      this.step.left.clear(); this.next += 1;
    }
    return lost;
  }

  /**
   * @param {number|null} sung lo que se oye, en semitonos con decimales; null si no se canta
   * @param {number} at @param {number} seconds lo que ha pasado, de reloj
   * @returns {{kind: 'hit'|'wrong'|'near'|'silence', note?: object, by?: number}} `by`, cuánto se va
   */
  sing(sung, at, seconds) {
    const { step } = this; if (!step) return { kind: 'silence' };
    if (sung === null) { this.off = 0; this.held = Math.max(0, this.held - seconds); return { kind: 'silence' }; }
    if (this.waits) {
      const [note] = step.notes; const by = offKey(sung, note.midi);
      if (Math.abs(by) <= NEAR) { this.off = 0; this.held += seconds; if (this.held < SUNG) return { kind: 'near', note, by }; this.held = 0; return { ...this.press(note.midi, at), by }; }
      this.held = 0; this.off += seconds;
      if (this.off > STEADY && step.wrong.length < 3) { this.off = 0; step.wrong.push(Math.round(note.midi + by)); return { kind: 'wrong', note, by }; }
      return { kind: 'near', note, by };
    }
    const now = this.steps.slice(this.next, this.next + 2).find(({ at: start, notes: [note] }) => at >= start - .12 * this.speed && at <= start + note.length); if (!now) return { kind: 'silence' };
    const [note] = now.notes; const by = offKey(sung, note.midi);
    if (Math.abs(by) > NEAR) return { kind: 'near', note, by };
    const good = this.good.get(note) || { seconds: 0, first: at }; good.seconds += seconds; this.good.set(note, good);
    return { kind: good.seconds >= Math.min(SUNG, note.length / this.speed * .4) ? 'hit' : 'near', note, by };
  }
}
