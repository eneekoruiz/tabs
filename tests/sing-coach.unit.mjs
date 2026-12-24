import assert from 'node:assert/strict';
import test from 'node:test';
import { SingCoach } from '../src/audio/SingCoach.js';

/** Canta un rato y devuelve todo lo que se le ha dicho, sin repetir lo seguido. */
function sing(coach, ms, heard, from = 0) {
  const said = [];
  for (let now = from; now < from + ms; now += 20) { const tip = coach.hear({ now, level: .1, ...(typeof heard === 'function' ? heard(now - from) : heard) }); if (tip && tip.text !== said.at(-1)?.text) said.push(tip); }
  return said;
}
const LA = { midi: 69, duration: 800 };

test('por debajo de la nota pide más agudo y por encima más grave', () => {
  assert.equal(sing(new SingCoach(), 600, { note: LA, sung: 68 }).at(-1).tone, 'up');
  assert.match(sing(new SingCoach(), 600, { note: LA, sung: 68 }).at(-1).text, /más agudo/i);
  assert.match(sing(new SingCoach(), 600, { note: LA, sung: 70.2 }).at(-1).text, /más grave/i);
  assert.match(sing(new SingCoach(), 600, { note: LA, sung: 66 }).at(-1).text, /mucho más agudo/i);
});

test('cantada en otra octava, la nota vale igual', () => {
  assert.equal(sing(new SingCoach(), 600, { note: LA, sung: 57.1 }).at(-1).tone, 'good');
});

test('pasar por encima de la nota un instante no es un error', () => {
  const said = sing(new SingCoach(), 900, at => ({ note: LA, sung: at < 140 ? 71 : 69 }));
  assert.deepEqual(said.map(({ tone }) => tone), ['good']);
});

test('una corrección da paso al elogio en cuanto se arregla, sin parpadear', () => {
  const said = sing(new SingCoach(), 1600, at => ({ note: { ...LA, duration: 1600 }, sung: at < 700 ? 68 : 69 }));
  assert.deepEqual(said.map(({ tone }) => tone), ['up', 'good', 'good']);
  const nervous = sing(new SingCoach(), 3000, at => ({ note: LA, sung: Math.floor(at / 240) % 2 ? 68 : 70 }));
  assert.ok(nervous.length <= 8, `${nervous.length} avisos en tres segundos`);
});

test('si se queda sin voz se le dice que le toca, y si apenas se le oye, que cante más fuerte', () => {
  const coach = new SingCoach(); assert.match(sing(coach, 1200, { note: LA }).at(-1).text, /no te oigo/i);
  sing(coach, 800, { note: LA, sung: 69 }, 2000); assert.match(sing(coach, 1200, { note: LA }, 4000).at(-1).text, /te toca/i);
  assert.match(sing(new SingCoach(), 1600, { note: LA, sung: 69, level: .006 }).at(-1).text, /más fuerte/i);
  const fading = new SingCoach(); sing(fading, 3000, { note: LA, sung: 69, level: .2 }); assert.match(sing(fading, 1600, { note: LA, sung: 69, level: .03 }, 3000).at(-1).text, /más fuerte/i);
});

test('antes de cada entrada avisa de que se coja aire', () => {
  assert.equal(sing(new SingCoach(), 1000, at => ({ singing: false, rest: 2000 - at })).at(-1).tone, 'breath');
  assert.equal(sing(new SingCoach(), 1000, { singing: false, rest: 5000 }).length, 0);
});

test('sin melodía escrita dice si la nota está afinada y si cabe en el acorde', () => {
  const fits = midi => [0, 4, 7].includes(((midi % 12) + 12) % 12);
  assert.equal(sing(new SingCoach(), 1200, { singing: true, sung: 64.05, fits }).at(-1).tone, 'good');
  assert.equal(sing(new SingCoach(), 1200, { singing: true, sung: 66, fits }).at(-1).tone, 'key');
  assert.match(sing(new SingCoach(), 1200, { singing: true, sung: 63.55, fits }).at(-1).text, /agudo/);
  // Deslizándose de una nota a otra no se corrige nada.
  assert.ok(!sing(new SingCoach(), 1000, at => ({ singing: true, sung: 60 + at / 120, fits })).some(({ tone }) => tone === 'key'));
});

test('al acabar una frase dice cómo ha ido y qué cambiar', () => {
  const note = (hit, text = 'sol', expectedMs = 500) => ({ expectedMs, hitMs: hit * expectedMs, text });
  assert.equal(SingCoach.phrase([]), null); assert.equal(SingCoach.phrase([{ text: 'a' }]), null);
  assert.equal(SingCoach.phrase([note(.8), note(.9)]).text, '¡Clavada!');
  const flat = SingCoach.phrase([note(.8, 'you'), note(.1, 'lover', 900)], { side: -60 }); assert.match(flat.text, /más agudo en «lover»/i); assert.ok(flat.score < 62);
  assert.match(SingCoach.phrase([note(.6), note(.4), note(.5)], { lateMs: 400 }).text, /antes/);
  assert.equal(SingCoach.phrase([note(0), note(0)]).text, 'Aquí no te he oído');
});
