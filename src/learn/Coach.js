/**
 * @file Coach.js
 * @description El profesor: decide qué se toca, con qué mano, a qué velocidad y si la música espera. Empieza por una
 * frase; cuando sale, la acelera y la junta con la de antes. Cuando no sale, busca dónde está el fallo y manda un
 * ejercicio con ese trozo. Lo que se resiste queda apuntado y vuelve al final, y también otro día.
 */
import { noteName, notesIn, printOf, stepsOf } from './Piece.js';

const SLOW = .55; const MIDDLE = .8; const SLOWEST = .4;
const PASS = { notes: .85, rhythm: .55 };
const GREAT = { notes: .97, rhythm: .85 };
/** Cómo se dice cada cosa según lo que se aprende. */
const WORDS = {
  piano: { wait: 'Toca cada nota cuando llegue a la línea. La música te espera.', did: 'has tocado', lost: names => `Se te ha escapado ${names}.` },
  voice: { wait: 'Escucha cada nota y cántala. La música te espera.', did: 'has cantado', lost: names => `Se te ha escapado ${names}.` },
  guitar: { wait: 'Pon cada acorde y dale un golpe. La música te espera.', did: 'ha sonado', lost: names => `No ha entrado ${names}.` },
};
const HANDS = { R: 'la mano derecha', L: 'la mano izquierda', RL: 'las dos manos' };
export const passed = ({ notes, rhythm }) => notes >= PASS.notes && (rhythm === null || rhythm >= PASS.rhythm);
const wasGreat = ({ notes, rhythm }) => notes >= GREAT.notes && (rhythm === null || rhythm >= GREAT.rhythm);
const percent = value => `${Math.round(value * 100)} %`;

/** Dónde se ha fallado más: hasta cuatro notas seguidas, con una de las que sí salen a cada lado para enlazarlas. */
export function weakSpot({ steps }) {
  const cost = steps.map(step => step.missed.length * 2 + Math.min(3, step.wrong.length) + (step.late || step.early ? .5 : 0));
  if (steps.length < 4 || !cost.some(value => value >= 1)) return null;
  let best = 0; let most = -1;
  for (let i = 0; i < steps.length; i += 1) { const sum = cost.slice(i, i + 3).reduce((a, b) => a + b, 0); if (sum > most) { most = sum; best = i; } }
  while (cost[best] < 1 && best < steps.length - 1) best += 1;
  let last = Math.min(steps.length - 1, best + 2); while (last > best && cost[last] < 1) last -= 1;
  const first = Math.max(0, best - 1); last = Math.min(steps.length - 1, last + 1);
  if (last - first + 1 >= steps.length) return null;
  return { first, last, worst: cost.indexOf(Math.max(...cost)) };
}

export class Coach {
  /**
   * @param {object} piece @param {{mastered?: string[], weak?: string[], names?: string}} [options]
   *   `mastered` y `weak`: huellas de las frases que ya salían y de las que se resistieron otro día
   */
  constructor(piece, { mastered = [], weak = [], names = 'latin' } = {}) {
    this.piece = piece; this.names = names; this.words = WORDS[piece.kind] || WORDS.guitar;
    this.mastered = new Set(mastered); this.weak = new Set(weak);
    this.prints = piece.phrases.map(phrase => printOf(piece, phrase));
    this.planned = new Set(); this.phrase = -1; this.queue = []; this.best = new Map(); this.reviewed = false;
    this.plan();
  }

  get exercise() { return this.queue[0] || null; }
  get isDone() { return !this.queue.length; }
  get phraseCount() { return this.piece.phrases.length; }
  /** Cómo va cada frase: 'known', 'now', 'weak' o 'new'. */
  get map() { return this.prints.map((print, i) => (i === this.phrase ? 'now' : this.mastered.has(print) ? 'known' : this.weak.has(print) ? 'weak' : 'new')); }

  make(range, { hands = 'RL', waits = false, speed = 1, kind = 'learn', title, why = '' }) {
    const own = notesIn(this.piece, range, hands); if (!own.length) return null;
    const played = this.piece.hands.filter(hand => own.some(note => note.hand === hand)).join('');
    return { from: range.from, to: range.to, hands: played, waits, speed, kind, title, why, tries: 0, phrase: this.phrase };
  }

  add(...exercises) { this.queue.push(...exercises.filter(Boolean)); }

  /** Lo que hay que hacer para aprenderse la frase siguiente. Las que ya salen, o son iguales que otra, se saltan. */
  plan() {
    const { phrases } = this.piece;
    while (!this.queue.length && this.phrase < phrases.length) {
      this.phrase += 1; const phrase = phrases[this.phrase]; if (!phrase) break;
      const print = this.prints[this.phrase]; const isKnown = this.mastered.has(print); const isSeen = this.planned.has(print);
      this.planned.add(print);
      const name = `Frase ${this.phrase + 1} de ${phrases.length}`;
      if (isSeen) continue;
      if (isKnown) { this.add(this.make(phrase, { speed: MIDDLE, kind: 'recall', title: name, why: 'Esta ya te salía. La repasamos una vez.' })); continue; }
      const found = notesIn(this.piece, phrase); const both = found.some(note => note.hand === 'R') && found.some(note => note.hand === 'L');
      if (both) {
        this.add(this.make(phrase, { hands: 'R', waits: true, title: name, why: 'Primero solo la derecha. La música te espera en cada nota.' }));
        this.add(this.make(phrase, { hands: 'L', waits: true, title: name, why: 'Ahora solo la izquierda.' }));
        this.add(this.make(phrase, { waits: true, title: name, why: 'Las dos juntas, sin prisa.' }));
      } else this.add(this.make(phrase, { waits: true, title: name, why: this.words.wait }));
      this.add(this.make(phrase, { speed: SLOW, title: name, why: 'Ahora a ritmo, despacio. Esta vez la música no espera.' }));
      this.add(this.make(phrase, { speed: MIDDLE, title: name, why: 'Un poco más deprisa.' }));
      if (this.phrase) this.add(this.make({ from: phrases[this.phrase - 1].from, to: phrase.to }, { speed: MIDDLE, kind: 'join', title: `Frases ${this.phrase} y ${this.phrase + 1}`, why: 'Las dos seguidas, para que no se note la costura.' }));
    }
    if (this.queue.length || this.reviewed) return;
    this.reviewed = true;
    phrases.forEach((phrase, i) => { if (this.weak.has(this.prints[i]) && this.prints.indexOf(this.prints[i]) === i) { this.phrase = i; this.add(this.make(phrase, { waits: true, kind: 'review', title: `Repaso de la frase ${i + 1}`, why: 'Esta se te resistía: vamos otra vez.' }), this.make(phrase, { speed: SLOW, kind: 'review', title: `Repaso de la frase ${i + 1}`, why: 'Y ahora a ritmo.' })); } });
    this.phrase = phrases.length;
    const whole = { from: 0, to: this.piece.length + .01 };
    if (phrases.length > 1) this.add(this.make(whole, { speed: MIDDLE, kind: 'whole', title: 'La pieza entera', why: 'De principio a fin, un poco más despacio que la original.' }));
    this.add(this.make(whole, { speed: 1, kind: 'whole', title: 'La pieza entera', why: 'A su velocidad. Si fallas algo, sigue: no pares.' }));
  }

  /** Ir directamente a una frase, y de ahí en adelante. Aunque ya saliera, se enseña entera. */
  goTo(index) {
    this.queue = []; this.phrase = index - 1; this.reviewed = false; const print = this.prints[index];
    this.mastered.delete(print); this.planned.delete(print); this.plan();
  }

  /** «Fa♯ de la izquierda» */
  say(note, both) { return `${note.label || noteName(note.midi, this.names)}${both ? ` de la ${note.hand === 'L' ? 'izquierda' : 'derecha'}` : ''}`; }

  /** Una frase que diga qué ha pasado de verdad: qué nota, qué mano, si se corre o se llega tarde. */
  explain(result, exercise) {
    const both = exercise.hands === 'RL';
    if (both) {
      const lost = { R: 0, L: 0 }; const all = { R: 0, L: 0 };
      for (const step of result.steps) { for (const note of step.notes) all[note.hand] += 1; for (const note of step.missed) lost[note.hand] += 1; }
      const rate = hand => lost[hand] / Math.max(1, all[hand]);
      for (const [hand, other] of [['L', 'R'], ['R', 'L']]) if (lost[hand] > 2 && rate(hand) > .3 && rate(hand) > rate(other) * 2) return `Se te escapa ${HANDS[hand]}: ${lost[hand]} de sus ${all[hand]} notas.`;
    }
    const cost = result.steps.map(step => step.missed.length * 2 + step.wrong.length); const worst = result.steps[cost.indexOf(Math.max(...cost))];
    if (worst && Math.max(...cost) > 0) {
      const names = (worst.missed.length ? worst.missed : worst.notes).map(note => this.say(note, both)).slice(0, 3).join(' y ');
      if (worst.wrong.length) return `Donde va ${names} ${this.words.did} ${this.piece.notes.find(note => note.label && note.midi === worst.wrong[0])?.label || noteName(worst.wrong[0], this.names)}.`;
      return this.words.lost(names);
    }
    if (result.rhythm !== null && result.rhythm < .8) {
      if (result.drift < -.04) return 'Las notas están bien, pero te adelantas. Espera a que lleguen a la línea.';
      if (result.drift > .04) return 'Las notas están bien, pero llegas un poco tarde. Mira la nota que viene, no la que suena.';
      return 'Las notas están bien; el ritmo va a ratos.';
    }
    return '';
  }

  /**
   * Se ha terminado el ejercicio: decide lo siguiente.
   * @returns {{passed: boolean, great: boolean, title: string, text: string}}
   */
  finish(result) {
    const exercise = this.queue.shift(); const ok = passed(result); const great = wasGreat(result); const detail = this.explain(result, exercise);
    const print = this.prints[exercise.phrase];
    if (ok) {
      let text = detail;
      if (great && exercise.kind === 'learn' && exercise.waits && exercise.hands !== 'RL' && this.queue[0]?.waits && this.queue[0].hands === 'RL') text = 'Limpia. Vamos con las dos manos.';
      // Si sale perfecta despacio no hace falta el paso intermedio: a su velocidad.
      if (great && exercise.kind === 'learn' && exercise.speed === SLOW && this.queue[0]?.kind === 'learn') { this.queue[0] = { ...this.queue[0], speed: 1, why: 'Te ha salido tan bien que vamos directos a su velocidad.' }; text = 'Perfecta.'; }
      const learned = !this.queue.some(next => next.phrase === exercise.phrase && ['learn', 'review'].includes(next.kind));
      if (print !== undefined && !exercise.waits && exercise.kind !== 'drill' && exercise.kind !== 'whole' && learned) { this.mastered.add(print); this.weak.delete(print); }
      if (exercise.kind === 'whole' && exercise.speed === 1) for (const known of this.prints) { this.mastered.add(known); this.weak.delete(known); }
      this.plan();
      return { passed: true, great, title: great ? '¡Muy bien!' : 'Bien', text };
    }
    const tries = exercise.tries + 1;
    if (exercise.kind === 'whole') {
      // La pieza entera no se repite en bucle: se practica la frase donde más se ha fallado y se vuelve a ella una vez.
      if (tries < 2) this.queue.unshift(...[this.worstPhrase(result), { ...exercise, tries, speed: Math.max(SLOWEST, exercise.speed - .1), why: `Otra vez entera, al ${percent(Math.max(SLOWEST, exercise.speed - .1))}.` }].filter(Boolean));
      else this.plan();
      return { passed: false, great: false, title: 'Casi', text: detail };
    }
    if (tries >= 3 || (exercise.kind === 'drill' && tries >= 2)) {
      if (print !== undefined && exercise.kind !== 'drill') { this.weak.add(print); this.mastered.delete(print); this.queue = this.queue.filter(next => next.phrase !== exercise.phrase); }
      this.plan();
      return { passed: false, great: false, title: exercise.kind === 'drill' ? 'Volvemos a la frase' : 'La dejamos para luego', text: exercise.kind === 'drill' ? detail : `${detail} Seguimos y al final volvemos a esta.`.trim() };
    }
    const again = { ...exercise, tries };
    const spot = exercise.kind === 'drill' ? null : weakSpot(result);
    if (exercise.waits) again.why = 'Otra vez la frase.';
    else { again.speed = Math.max(SLOWEST, Number((exercise.speed - .15).toFixed(2))); again.why = again.speed < exercise.speed ? `Otra vez, más despacio: al ${percent(again.speed)}.` : 'Otra vez.'; }
    this.queue.unshift(...[spot && this.drill(result, spot, exercise), again].filter(Boolean));
    return { passed: false, great: false, title: 'Casi', text: detail };
  }

  /** Un ejercicio con las notas que han fallado y, si solo falla una mano, con esa mano. */
  drill(result, { first, last }, exercise) {
    const steps = result.steps.slice(first, last + 1); const failed = steps.flatMap(step => step.missed);
    const hands = exercise.hands === 'RL' && failed.length && new Set(failed.map(note => note.hand)).size === 1 ? failed[0].hand : exercise.hands;
    const after = result.steps[last + 1]?.at ?? exercise.to;
    const made = this.make({ from: steps[0].at, to: after }, { hands, waits: true, kind: 'drill', title: 'Ejercicio', why: `Solo estas ${steps.length} notas${exercise.hands === 'RL' && hands !== 'RL' ? `, con ${HANDS[hands]}` : ''}: es donde se te atasca.` });
    return made && stepsOf(notesIn(this.piece, made, hands)).length > 1 ? { ...made, phrase: exercise.phrase } : null;
  }

  worstPhrase(result) {
    const { phrases } = this.piece; let worst = null;
    phrases.forEach((phrase, i) => {
      const cost = result.steps.filter(step => step.at >= phrase.from - .01 && step.at < phrase.to - .01).reduce((sum, step) => sum + step.missed.length * 2 + step.wrong.length, 0);
      if (cost > (worst?.cost || 0)) worst = { cost, i, phrase };
    });
    if (!worst) return null;
    this.weak.add(this.prints[worst.i]); this.mastered.delete(this.prints[worst.i]);
    const made = this.make(worst.phrase, { speed: SLOW, kind: 'review', title: `Frase ${worst.i + 1}`, why: `Lo que más falla está en la frase ${worst.i + 1}. La tocamos sola.` });
    return made ? { ...made, phrase: worst.i } : null;
  }

  /** Saltarse el ejercicio de ahora. */
  skip() { this.queue.shift(); this.plan(); }

  /** Lo que hay que guardar para otro día. */
  save() { return { mastered: [...new Set(this.prints)].filter(print => this.mastered.has(print)), weak: [...new Set(this.prints)].filter(print => this.weak.has(print)), done: this.prints.filter(print => this.mastered.has(print)).length, total: this.prints.length }; }
}
