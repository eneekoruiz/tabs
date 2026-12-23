/**
 * @file MidiFile.js
 * @description Lee un archivo MIDI o .kar: sus notas, su compás, su tempo y la letra que traiga. Las
 * posiciones van en negras desde el principio. Es una función pura: la usan la app, para abrir los
 * archivos de cada persona, y los scripts que miden la biblioteca.
 */

/** Los .kar antiguos guardan la letra en Windows-1252; los nuevos, en UTF-8. */
function textOf(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

const tag = (view, at) => (at + 4 <= view.byteLength ? String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3)) : '');

/**
 * @param {ArrayBuffer|Uint8Array} data
 * @returns {{ tracks: Array<{ name:string, notes:Array<{at:number,length:number,pitch:number,velocity:number,channel:number,program:number}>, texts:Array<{at:number,text:string,lyric:boolean}> }>,
 *   tempos: Array<{at:number,seconds:number}>, meters: Array<{at:number,beats:number,unit:number}>, length:number }}
 *   `seconds`: lo que dura una negra
 */
export function readMidi(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  // Algunos archivos van dentro de un RIFF (.rmi) o con basura delante.
  while (at < Math.min(256, bytes.length) && tag(view, at) !== 'MThd') at += 1;
  if (tag(view, at) !== 'MThd') throw new Error('No es un archivo MIDI.');
  const headerSize = view.getUint32(at + 4); const division = view.getInt16(at + 12);
  // Con código de tiempo (raro) no hay negras: se cuenta a 120 por minuto.
  const perBeat = division > 0 ? division : Math.max(1, -(division >> 8) * (division & 0xff) / 2);
  at += 8 + headerSize;

  const tracks = []; const tempos = []; const meters = []; let length = 0;
  while (at + 8 <= bytes.length) {
    const kind = tag(view, at); let end = at + 8 + view.getUint32(at + 4); at += 8;
    if (kind !== 'MTrk') { if (end <= at) break; at = end; continue; }
    end = Math.min(end, bytes.length);
    const track = { name: '', notes: [], texts: [] }; const open = new Map(); const programs = new Uint8Array(16);
    let time = 0; let status = 0;
    const number = () => { let value = 0; for (let i = 0; i < 4 && at < end; i += 1) { const byte = bytes[at++]; value = value * 128 + (byte & 0x7f); if (byte < 0x80) break; } return value; };
    const close = (key, now) => { const note = open.get(key)?.shift(); if (note) { note.length = Math.max(1, now - note.start) / perBeat; } };
    while (at < end) {
      time += number(); if (at >= end) break;
      if (bytes[at] >= 0x80) status = bytes[at++]; else if (status < 0x80 || status >= 0xf0) { at += 1; continue; }
      const type = status >> 4; const channel = status & 15;
      if (status === 0xff) {
        const meta = bytes[at++]; const size = number(); const body = bytes.subarray(at, Math.min(end, at + size)); at += size; status = 0;
        if (meta === 0x51 && size >= 3) tempos.push({ at: time / perBeat, seconds: ((body[0] << 16) | (body[1] << 8) | body[2]) / 1e6 });
        else if (meta === 0x58 && size >= 2) meters.push({ at: time / perBeat, beats: body[0] || 4, unit: 2 ** Math.min(5, body[1]) });
        else if (meta === 0x03 && !track.name) track.name = textOf(body).trim();
        else if (meta === 0x05 || meta === 0x01) track.texts.push({ at: time / perBeat, text: textOf(body), lyric: meta === 0x05 });
        else if (meta === 0x2f) break;
      } else if (status === 0xf0 || status === 0xf7) { at += number(); status = 0; } else if (type === 0xc || type === 0xd) { const value = bytes[at++]; if (type === 0xc) programs[channel] = value & 0x7f; } else if (status < 0xf0) {
        const first = bytes[at++] & 0x7f; const second = bytes[at++] & 0x7f; const key = channel * 128 + first;
        if (type === 9 && second > 0) {
          const note = { at: time / perBeat, length: 0.25, pitch: first, velocity: second, channel, program: programs[channel], start: time };
          if (!open.has(key)) open.set(key, []);
          open.get(key).push(note); track.notes.push(note);
        } else if (type === 8 || type === 9) close(key, time);
      }
    }
    for (const note of track.notes) { delete note.start; length = Math.max(length, note.at + note.length); }
    tracks.push(track); at = end;
  }
  if (!tracks.length) throw new Error('El archivo MIDI está vacío.');
  const inOrder = list => list.sort((a, b) => a.at - b.at);
  return { tracks, tempos: inOrder(tempos), meters: inOrder(meters), length };
}

/**
 * La letra, con el momento de cada sílaba. En los .kar una barra «\» o «/» empieza una estrofa o un
 * verso, y las sílabas de una palabra van seguidas, sin espacio entre ellas.
 * @returns {Array<{ words: Array<{ text:string, at:number }>, stanza:boolean }>} versos
 */
export function readLyrics(midi) {
  let best = null;
  for (const track of midi.tracks) for (const lyric of [true, false]) {
    const texts = track.texts.filter(text => text.lyric === lyric && !text.text.startsWith('@') && (lyric || text.at > 0));
    if (texts.length >= 20 && (!best || texts.length > best.length * 1.2)) best = texts;
  }
  if (!best) return [];
  const lines = []; let line = null; let word = null; let stanza = true;
  const newLine = strong => { if (line?.words.length) lines.push(line); line = null; word = null; stanza ||= strong; };
  for (const { at, text } of best) {
    for (const piece of text.replace(/\r\n?/g, '\n').replace(/^\\/, '\n\n').replace(/^\//, '\n').split(/(\n+|\s+)/)) {
      if (!piece) continue;
      if (piece.startsWith('\n')) { newLine(piece.length > 1); continue; }
      if (!piece.trim()) { word = null; continue; }
      if (!line) { line = { words: [], stanza }; stanza = false; }
      if (word) word.text += piece; else { word = { text: piece, at }; line.words.push(word); }
      // «heart-» seguido de «ache»: el guion solo parte la palabra.
      if (word.text.endsWith('-') && word.text.length > 1) word.text = word.text.slice(0, -1);
    }
  }
  newLine(false);
  return lines;
}
