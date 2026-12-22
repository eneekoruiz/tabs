/**
 * Control por voz con el reconocimiento del navegador, para no soltar el instrumento.
 *
 * Solo obedece frases cortas y completas («para», «más rápido»). El micrófono también oye
 * la canción: si bastara con que la frase contuviera la palabra, cualquier verso con un
 * «para» detendría el scroll.
 */
import { events } from '../core/EventBus.js';

const COMMANDS = [
  ['play', /^(?:tocar|toca|empieza|empezar|vale|sigue|seguir|play|dale|arranca|scroll)$/],
  ['pause', /^(?:para|parar|stop|pausa|quieto|espera|detente)$/],
  ['faster', /^(?:mas rapido|rapido|acelera|sube la velocidad)$/],
  ['slower', /^(?:mas lento|mas despacio|lento|despacio|frena|baja la velocidad)$/],
  ['up', /^(?:sube(?: el)? tono|subir(?: el)? tono|sube un semitono|mas agudo)$/],
  ['down', /^(?:baja(?: el)? tono|bajar(?: el)? tono|baja un semitono|mas grave)$/],
  ['metronome', /^(?:metronomo|(?:pon|quita|apaga|enciende)(?: el)? metronomo)$/],
  ['top', /^(?:al principio|desde el principio|arriba|vuelve arriba|otra vez)$/],
  ['next', /^(?:siguiente|siguiente cancion|la siguiente|otra cancion)$/],
  ['previous', /^(?:anterior|cancion anterior|la anterior)$/],
];

export const VOICE_HELP = '«toca», «para», «más rápido», «más lento», «sube el tono», «metrónomo», «al principio»';

/** Orden que corresponde a lo dicho, o null si no es una orden clara. */
export function parseVoiceCommand(transcript) {
  const text = String(transcript || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:oye|ey|hey|por favor) /, '').replace(/ por favor$/, '');
  return COMMANDS.find(([, pattern]) => pattern.test(text))?.[0] || null;
}

const EVENTS = {
  play: ['song:play'], pause: ['song:pause'],
  faster: ['song:stepAutoScrollSpeed', 10], slower: ['song:stepAutoScrollSpeed', -10],
  up: ['song:transpose', 1], down: ['song:transpose', -1],
  metronome: ['song:toggleMetronome'], top: ['song:toStart'],
  next: ['setlist:step', 1], previous: ['setlist:step', -1],
};

export class HandsFreeController {
  constructor() {
    this.isListening = false;
    this.restartTimer = null;
    this.recognition = null;
  }

  get isSupported() {
    return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  /** Empieza a escuchar. Devuelve false si el navegador no sabe hacerlo. */
  start() {
    if (this.isListening) return true;
    if (!this.isSupported) return false;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Recognition();
    this.recognition = recognition;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'es-ES';
    recognition.onresult = event => {
      const result = event.results[event.results.length - 1];
      const command = parseVoiceCommand(result?.[0]?.transcript);
      if (!command) return;
      events.emit('handsFree:command', command);
      events.emit(...EVENTS[command]);
    };
    recognition.onerror = event => {
      if (event?.error !== 'not-allowed' && event?.error !== 'service-not-allowed') return;
      this.stop();
      events.emit('handsFree:permissionDenied');
    };
    // Safari y Chrome cierran la sesión cada pocos segundos aunque continuous sea true.
    recognition.onend = () => {
      if (!this.isListening || this.recognition !== recognition) return;
      clearTimeout(this.restartTimer);
      this.restartTimer = setTimeout(() => {
        if (this.isListening && this.recognition === recognition) { try { recognition.start(); } catch { /* ya estaba en marcha */ } }
      }, 180);
    };
    this.isListening = true;
    try { recognition.start(); } catch { this.isListening = false; this.recognition = null; return false; }
    return true;
  }

  stop() {
    clearTimeout(this.restartTimer);
    this.isListening = false;
    const { recognition } = this;
    this.recognition = null;
    try { recognition?.stop(); } catch { /* ya estaba parada */ }
  }
}

export const handsFreeController = new HandsFreeController();
