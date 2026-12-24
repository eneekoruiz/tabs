/**
 * @file MicrophoneWelcome.js
 * @description Para qué quiere la app el micrófono y el permiso, una sola vez, al empezar. Y cómo arreglarlo si se
 * bloqueó o si el iPhone lo pregunta en cada arranque.
 */
import { describeMicrophoneProblem, microphone } from '../audio/AudioSession.js';
import { Sheet } from './Sheet.js';
import { glyph } from './Glyphs.js';
import { toast } from './Toast.js';

const SEEN_KEY = 'tc_mic_welcome';
const seen = () => { try { return Boolean(localStorage.getItem(SEEN_KEY)); } catch { return true; } };
const see = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* modo privado */ } };

const USES = [['voice', 'Cantas', 'te dice si vas más agudo o más grave, y qué cambiar'], ['chord', 'Tocas', 'sigue tus notas y tus acordes y te corrige'], ['tuner', 'Afinas', 'cualquier cuerda, sin cables']];
/** Los pasos para que el iPhone deje de preguntarlo. */
const STEPS = '<ol class="mic-steps"><li>Abre <b>Ajustes</b> del iPhone</li><li>Entra en <b>Apps › Safari</b></li><li>Toca <b>Micrófono</b> y elige <b>Permitir</b></li></ol>';

/** Se ofrece una vez. Si ya se contestó antes, no se vuelve a sacar. */
export function offerMicrophone() { if (!seen() && microphone.isSupported && !microphone.answer) openMicrophoneWelcome(); }

export function openMicrophoneWelcome() {
  see();
  const sheet = new Sheet({ id: 'micWelcome', className: 'mic-sheet', title: 'Deja que te escuche', subtitle: 'Con el micrófono, la app te enseña. Sin él, solo puedes leer.', closeId: 'btnCloseMicWelcome' });
  sheet.body.innerHTML = `
    <ul class="mic-uses">${USES.map(([icon, what, how]) => `<li>${glyph(icon, 26)}<p><strong>${what}</strong> ${how}</p></li>`).join('')}</ul>
    <button type="button" class="tc-button is-primary mic-go" id="btnMicAllow">Activar el micrófono</button>
    <button type="button" class="tc-button mic-go" id="btnMicLater">Ahora no</button>
    <p class="sing-hint">Escucha solo mientras cantas, tocas o afinas. Se analiza en tu móvil y no se envía a ningún sitio.</p>`;
  sheet.body.querySelector('#btnMicLater').addEventListener('click', () => sheet.close());
  sheet.body.querySelector('#btnMicAllow').addEventListener('click', async event => {
    const button = event.currentTarget; button.disabled = true; button.textContent = 'Contesta «Permitir»…';
    try { await microphone.ask(); } catch (error) { showProblem(sheet, error); return; }
    if (microphone.asksEveryLaunch) showEveryLaunch(sheet); else { sheet.close(); toast.show('Listo: ya te oigo', 'success'); }
  });
  return sheet;
}

/** Cómo arreglar lo que pase con el micrófono en este aparato. */
export function openMicrophoneHelp() {
  const sheet = new Sheet({ id: 'micHelp', className: 'mic-sheet', title: 'Micrófono', closeId: 'btnCloseMicHelp' });
  if (microphone.isDenied || !microphone.isSupported) showProblem(sheet, { name: microphone.isSupported ? 'NotAllowedError' : 'NotSupportedError' }); else showEveryLaunch(sheet);
  return sheet;
}

function finish(sheet, html, label = 'Entendido') {
  sheet.body.innerHTML = `${html}<button type="button" class="tc-button is-primary mic-go" id="btnMicDone">${label}</button>`;
  const done = sheet.body.querySelector('#btnMicDone'); done.addEventListener('click', () => sheet.close()); done.focus({ preventScroll: true });
}

function showEveryLaunch(sheet) {
  sheet.setTitle('Ya te oigo', 'El iPhone lo preguntará cada vez que abras la app desde la pantalla de inicio.');
  finish(sheet, `<p class="mic-text">Si prefieres que no lo haga más:</p>${STEPS}<p class="sing-hint">Ese ajuste vale para todas las webs que abras en Safari.</p>`);
}

function showProblem(sheet, error) {
  const isBlocked = error?.name === 'NotAllowedError' || error?.name === 'SecurityError';
  sheet.setTitle(isBlocked ? 'El micrófono está bloqueado' : 'No se ha podido abrir el micrófono', '');
  const isHome = microphone.asksEveryLaunch;
  finish(sheet, `<p class="mic-text">${isBlocked && isHome ? 'Para permitirlo:' : describeMicrophoneProblem(error)}</p>${isBlocked && isHome ? `${STEPS}<p class="sing-hint">Después cierra la app del todo y vuelve a abrirla.</p>` : ''}`);
}
