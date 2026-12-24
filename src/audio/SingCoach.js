/**
 * @file SingCoach.js
 * @description Lo que se le va diciendo a quien canta, mientras canta: una sola cosa cada vez, la que más le ayuda
 * en ese momento, y quieta el tiempo justo para leerla. Recibe lo que se oye en cada fotograma; no toca ni la
 * pantalla ni el micrófono.
 */
import { signedFoldedCents } from './VocalFeedback.js';

// Se juzga lo cantado en este rato, contando solo mientras hay nota: vale igual para una nota larga que para muchas cortas.
const RECENT_MS = 620;
/** Con menos que esto aún no se sabe: una transición o un adorno no son un error. */
const ENOUGH_MS = 300;
// Lo que se queda quieto un aviso para poder leerlo. Una corrección se cambia antes que un elogio.
const HOLD = { up: 650, down: 650, good: 500, loud: 1500, wait: 900, breath: 1000, key: 1100, steady: 1200 };
const SILENT_MS = 900;
const WEAK_MS = 1100;
/** Por debajo de esto el micrófono apenas oye: no es que se cante bajito, es que no llega. */
const FAINT = .012;

const average = list => list.reduce((sum, value) => sum + value, 0) / list.length;
const middle = list => { const sorted = [...list].sort((a, b) => a - b); return sorted[sorted.length >> 1] ?? 0; };

export class SingCoach {
  /** @param {{margin?: () => number}} [options] `margin`: hasta cuántas centésimas de semitono se da por buena una nota */
  constructor({ margin = () => 50 } = {}) { this.margin = margin; this.reset(); }

  reset() {
    this.last = null; this.shown = null; this.shownAt = -Infinity;
    this.onFor = 0; this.silentFor = 0; this.weakFor = 0; this.outFor = 0; this.sungFor = 0;
    this.usual = 0; this.held = []; this.recent = [];
  }

  /**
   * @param {{now: number, note?: {midi: number, duration: number}|null, singing?: boolean, rest?: number, sung?: number|null, level?: number, fits?: ((midi: number) => boolean)|null}} heard
   *   `now`: milisegundos de reloj; `note`: la nota que toca, si se sabe; `singing`: toca cantar; `rest`: lo que falta para
   *   la próxima entrada; `sung`: lo que se oye, en semitonos; `level`: volumen; `fits`: si una nota cabe en el acorde o en el tono
   * @returns {{tone: 'up'|'down'|'good'|'loud'|'breath'|'wait'|'key'|'steady', text: string}|null}
   */
  hear({ now, note = null, singing = Boolean(note), rest = 0, sung = null, level = 0, fits = null }) {
    const step = this.last === null ? 0 : Math.min(250, Math.max(0, now - this.last)); this.last = now;
    const isHeard = Number.isFinite(sung); const cents = isHeard && note ? signedFoldedCents(sung, note.midi) : isHeard ? (sung - Math.round(sung)) * 100 : 0;
    this.silentFor = singing && !isHeard ? this.silentFor + step : singing ? 0 : Math.max(0, this.silentFor - step);
    if (isHeard && level > 0) { this.usual = this.usual ? this.usual * .995 + level * .005 : level; this.weakFor = singing && (level < FAINT || level < this.usual * .38) ? this.weakFor + step : Math.max(0, this.weakFor - step * 2); }
    if (isHeard) { this.held.push([now, sung]); while (this.held.length && this.held[0][0] < now - 700) this.held.shift(); } else this.held = [];
    if (isHeard && singing) { this.sungFor += step; this.recent.push([this.sungFor, cents]); while (this.recent.length && this.recent[0][0] < this.sungFor - RECENT_MS) this.recent.shift(); }
    const margin = note ? this.margin() : Math.min(35, this.margin());
    this.onFor = isHeard && singing ? (Math.abs(cents) <= margin ? this.onFor + step : 0) : this.onFor;

    const isStill = this.held.length > 12 && this.held.at(-1)[0] - this.held[0][0] > 420 && Math.max(...this.held.map(([, midi]) => midi)) - Math.min(...this.held.map(([, midi]) => midi)) < .9;
    this.outFor = !note && fits && isStill && !fits(Math.round(average(this.held.map(([, midi]) => midi)))) ? this.outFor + step : 0;

    return this.show(this.choose({ note, singing, rest, isHeard, isStill }), now);
  }

  choose({ note, singing, rest, isHeard, isStill }) {
    if (!singing && rest > 0 && rest < 1500) return { tone: 'breath', text: 'Coge aire' };
    if (singing && this.silentFor > SILENT_MS) return { tone: 'wait', text: this.usual ? 'Te toca cantar' : 'No te oigo: acércate al móvil' };
    if (!isHeard || !singing) return null;
    if (this.weakFor > WEAK_MS) return { tone: 'loud', text: 'Canta más fuerte' };
    const isKnown = this.recent.length > 4 && this.recent.at(-1)[0] - this.recent[0][0] >= ENOUGH_MS; if (!isKnown || !(note || isStill)) return null;
    const drift = middle(this.recent.map(([, value]) => value)); const limit = note ? this.margin() : Math.min(35, this.margin());
    if (Math.abs(drift) > limit) {
      const far = Math.abs(drift) > 180; const near = Math.abs(drift) < limit + 25;
      return drift < 0 ? { tone: 'up', text: far ? 'Mucho más agudo' : near ? 'Un pelín más agudo' : 'Más agudo' } : { tone: 'down', text: far ? 'Mucho más grave' : near ? 'Un pelín más grave' : 'Más grave' };
    }
    if (this.outFor > 380) return { tone: 'key', text: 'Esa nota no va con el acorde' };
    return { tone: 'good', text: note?.duration > 1100 && this.onFor > 700 ? 'Aguántala ahí' : this.onFor > 2200 ? 'Muy bien' : 'Ahí' };
  }

  /** Un aviso nuevo espera a que se haya podido leer el anterior, salvo que ya no sea verdad. */
  show(next, now) {
    const { shown } = this; const isStale = now - this.shownAt > (shown ? HOLD[shown.tone] : 0);
    if (next && (!shown || next.text !== shown.text)) {
      const isTurn = shown && ((shown.tone === 'good') !== (next.tone === 'good') || (shown.tone === 'up' && next.tone === 'down') || (shown.tone === 'down' && next.tone === 'up'));
      if (!shown || isStale || (isTurn && now - this.shownAt > 260)) { this.shown = next; this.shownAt = now; }
    } else if (!next && shown && isStale) this.shown = null;
    return this.shown;
  }

  /**
   * Cómo ha salido una frase y qué cambiar en la siguiente.
   * @param {Array<{expectedMs?: number, hitMs?: number, text?: string}>} notes las notas de la frase, con lo que se ha acertado de cada una
   * @param {{lateMs?: number, side?: number}} [heard] cuánto se ha tardado en entrar y hacia dónde se ha ido la voz, en centésimas de semitono
   * @returns {{score: number, tone: 'good'|'fair'|'low', text: string}|null} null si no se ha cantado
   */
  static phrase(notes, { lateMs = 0, side = 0 } = {}) {
    const sung = notes.filter(({ expectedMs }) => expectedMs > 0); if (!sung.length) return null;
    const share = ({ expectedMs, hitMs = 0 }) => Math.min(1, hitMs / (expectedMs * .7));
    const total = sung.reduce((sum, note) => sum + note.expectedMs, 0); const score = Math.round(sung.reduce((sum, note) => sum + share(note) * note.expectedMs, 0) / total * 100);
    if (score >= 88) return { score, tone: 'good', text: '¡Clavada!' };
    const missed = sung.filter(note => share(note) < .5); const word = String(missed.sort((a, b) => b.expectedMs - a.expectedMs)[0]?.text || '').replace(/[^\p{L}\p{N}'’ ]/gu, '').trim(); const where = word ? ` en «${word}»` : '';
    const what = lateMs > 220 ? 'Entra un poco antes' : side < -25 ? `Más agudo${where}` : side > 25 ? `Más grave${where}` : where ? `Repasa «${word}»` : 'Sigue la línea de las notas';
    if (score >= 62) return { score, tone: 'good', text: missed.length || lateMs > 220 ? `¡Bien! ${what}` : '¡Bien!' };
    return score >= 30 ? { score, tone: 'fair', text: what } : { score, tone: 'low', text: score < 8 && !side ? 'Aquí no te he oído' : what };
  }
}

export default SingCoach;
