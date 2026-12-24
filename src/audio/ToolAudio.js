/** El contexto de audio de las herramientas: uno para todas, que se crea la primera vez que suena o escucha algo. */
import { resumeAudio } from './AudioSession.js';

let context = null;

/** Hay que llamarla dentro del toque: si no, Safari no lo deja sonar. */
export function toolAudio() {
  context ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
  void resumeAudio(context);
  return context;
}
