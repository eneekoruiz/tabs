/**
 * @file KeyboardShortcuts.js
 * @description Teclas y pedales. Los pasapáginas Bluetooth mandan teclas: según el modelo, Re Pág y Av Pág,
 * flechas, o Espacio e Intro.
 */
import { events } from '../core/EventBus.js';
import { scoreEngine, SPEEDS } from '../score/ScoreEngine.js';
import { appHistory } from './AppHistory.js';

const page = direction => () => events.emit('song:page', direction);
const nextSong = () => events.emit('setlist:step', 1);

/** Con la letra delante. */
const SONG_KEYS = {
  pagedown: page(1), pageup: page(-1), arrowright: page(1), arrowleft: page(-1),
  arrowdown: () => events.emit('song:down'), arrowup: () => events.emit('song:up'),
  ' ': () => events.emit('song:toggleAutoScroll'), enter: () => events.emit('song:toggleAutoScroll'),
  home: () => events.emit('song:toStart'), g: () => events.emit('song:toggleStageMode'), m: () => events.emit('song:toggleMetronome'), n: nextSong,
};

/** Con una partitura delante. */
const SCORE_KEYS = {
  ' ': () => scoreEngine.toggle(), enter: () => scoreEngine.toggle(),
  arrowright: () => scoreEngine.step(1), arrowleft: () => scoreEngine.step(-1), pagedown: () => scoreEngine.step(4), pageup: () => scoreEngine.step(-4),
  home: () => scoreEngine.seek(0), m: () => scoreEngine.setMetronome(!scoreEngine.hasMetronome), l: () => events.emit('ui:openTool', 'looper'),
  '-': () => scoreEngine.setSpeed(scoreEngine.speed - SPEEDS.step), '+': () => scoreEngine.setSpeed(scoreEngine.speed + SPEEDS.step), n: nextSong,
};

/** En cualquier sitio. */
const APP_KEYS = {
  a: () => events.emit('ui:openTool', 'tuner'),
  '/': () => { appHistory.go('explore'); document.getElementById('exploreSearchInput')?.focus(); },
};

const isSeen = id => Boolean(document.getElementById(id)?.offsetParent);
const WRITING = 'input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"]), textarea, select, [contenteditable="true"]';

/** Qué hace una tecla según lo que haya en pantalla. */
export function actionFor(key, { hasSong, hasScore }) {
  const name = key.toLowerCase();
  return (hasSong && SONG_KEYS[name]) || (hasScore && SCORE_KEYS[name]) || APP_KEYS[name] || null;
}

function pressed(event) {
  if (event.defaultPrevented || event.isComposing) return;
  const target = event.composedPath()[0] || event.target;
  if (event.key === 'Escape') {
    if (target.matches?.(WRITING)) target.blur();
    events.emit('ui:closeAllOverlays');
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || target.closest?.(WRITING)) return;
  // Espacio e Intro son del control que tiene el foco, las flechas de un deslizador y, dentro de una ventana, todas.
  const isPress = event.key === ' ' || event.key === 'Enter';
  if (target.closest?.(`[role="dialog"], input${isPress ? ', button, a, summary, [role="button"]' : ''}`)) return;
  const action = actionFor(event.key, { hasSong: isSeen('lyricsBodyContent'), hasScore: isSeen('btnScorePlay') });
  if (!action) return;
  event.preventDefault();
  if (!event.repeat) action();
}

addEventListener('keydown', pressed);
