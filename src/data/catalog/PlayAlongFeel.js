// Canciones que en el original se tocan punteadas: el Play Along arranca con el patrón
// de punteo en vez de un rasgueo. Clave: título|artista normalizados (timingKey).
import { timingKey } from './PlayAlongTiming.js';

export const SONG_FEEL = Object.freeze({
  'blackbird|the beatles': 'pick',
  'dust in the wind|kansas': 'pick',
  'tears in heaven|eric clapton': 'pick',
  'nothing else matters|metallica': 'pick',
  'scarborough fair|tradicional': 'pick',
  'greensleeves|tradicional': 'pick',
});

export function feelFor(song) {
  return song?.feel || SONG_FEEL[timingKey(song)] || null;
}
