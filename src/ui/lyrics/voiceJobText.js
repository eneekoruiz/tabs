/**
 * @file voiceJobText.js
 * @description Cómo va lo de quitarle la voz a una canción, en palabras.
 */
const timeLeft = seconds => (seconds < 1.5 ? 'casi está' : seconds < 55 ? `quedan unos ${Math.ceil(seconds)} s` : seconds < 90 ? 'queda cerca de 1 min' : `quedan unos ${Math.round(seconds / 60)} min`);
export const jobText = ({ phase, done, secondsLeft }) => ({
  queue: 'Espera a que termine la canción anterior',
  load: done > 0 && done < 1 ? `Preparando la herramienta, solo la primera vez… ${Math.round(done * 100)} %` : 'Preparando la herramienta…',
  open: 'Abriendo la canción…',
  work: `${Math.round(done * 100)} %${secondsLeft === null ? '' : ` · ${timeLeft(secondsLeft)}`}`,
  save: 'Guardando la música…',
  listen: 'Escuchando la voz para poner la letra a tiempo…',
}[phase]);
