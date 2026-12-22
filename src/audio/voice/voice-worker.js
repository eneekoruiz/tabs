/**
 * @file voice-worker.js
 * @description Hilo aparte para quitar la voz a una canción, con uno de estos dos papeles:
 *
 *  - `voice`: pasa cada trozo por la red (assets/voice/voice.wasm) y devuelve la música sin voz y
 *    la voz sola;
 *  - `mp3`: va guardando la música en MP3 (assets/voice/mp3.wasm).
 *
 * Es un worker clásico, sin import, para que funcione igual en cualquier navegador.
 */
'use strict';

const SPAN = 512 * 1024;
const PAD = 2048;
const BLOCK = 1152;
const KBPS = 192;

async function openVoice({ wasm, weights }) {
  const { exports: net } = await WebAssembly.instantiate(wasm, { math: { sin: Math.sin, cos: Math.cos } });
  const memory = net.memory.buffer;
  new Uint8Array(memory, net.weight(), weights.byteLength).set(new Uint8Array(weights));
  net.prepare();
  return ({ left, right, first, final }) => {
    new Float32Array(memory, net.input(0), SPAN + 2 * PAD).set(left);
    new Float32Array(memory, net.input(1), SPAN + 2 * PAD).set(right);
    net.run(first ? 1 : 0, final ? 1 : 0);
    const music = new Int16Array(memory, net.output(), SPAN * 2).slice();
    const voice = new Float32Array(memory, net.vocals(), SPAN / 4).slice();
    return [{ music, voice }, [music.buffer, voice.buffer]];
  };
}

async function openMp3({ wasm, rate, frames }) {
  const { instance: { exports: mp3 } } = await WebAssembly.instantiate(wasm, {});
  const input = mp3.open(rate, KBPS);
  if (!input) throw new Error('No se ha podido abrir el codificador');
  const parts = [];
  // La memoria del módulo puede crecer: cada vista se crea al usarla.
  const taken = at => {
    if (mp3.size() < 0) throw new RangeError('Sin memoria');
    return new Uint8Array(mp3.memory.buffer, at, mp3.size()).slice();
  };
  parts.push(taken(mp3.header(frames)));
  let filled = 0;
  const encode = () => { filled = 0; parts.push(taken(mp3.encode())); };
  return ({ pcm, end }) => {
    for (let at = 0; pcm && at < pcm.length;) {
      const block = pcm.subarray(at, at + BLOCK * 2 - filled);
      new Int16Array(mp3.memory.buffer, input, BLOCK * 2).set(block, filled);
      filled += block.length;
      at += block.length;
      if (filled === BLOCK * 2) encode();
    }
    if (!end) return [{}, []];
    if (filled) { new Int16Array(mp3.memory.buffer, input, BLOCK * 2).fill(0, filled); encode(); }
    parts.push(taken(mp3.finish()));
    parts[0] = taken(mp3.header(frames));
    // Los bytes, y no un Blob: Safari ha perdido Blobs al cerrarse el hilo que los creó.
    const file = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    let at = 0;
    for (const part of parts) { file.set(part, at); at += part.length; }
    return [{ file: file.buffer }, [file.buffer]];
  };
}

let work = null;
self.onmessage = async ({ data }) => {
  try {
    if (data.role) {
      work = await (data.role === 'mp3' ? openMp3 : openVoice)(data);
      self.postMessage({ id: data.id });
      return;
    }
    const [result, transfer] = work(data);
    self.postMessage({ id: data.id, ...result }, transfer);
  } catch (error) {
    self.postMessage({ id: data.id, error: { name: error?.name || 'Error', message: String(error?.message || error) } });
  }
};
