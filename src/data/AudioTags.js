/**
 * @file AudioTags.js
 * @description El título y el artista que llevan dentro los archivos de audio (ID3 en MP3, átomos en M4A, comentarios en FLAC y
 * Ogg). Si no los traen, se sacan del nombre del archivo.
 */
const text = (bytes, encoding) => {
  const name = { 0: 'windows-1252', 1: 'utf-16', 2: 'utf-16be', 3: 'utf-8' }[encoding] || 'utf-8';
  return new TextDecoder(name).decode(bytes).replace(/\u0000.*$/s, '').trim();
};
const code = (view, at, size = 4) => String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, size));
const syncsafe = (view, at) => (view.getUint8(at) << 21) | (view.getUint8(at + 1) << 14) | (view.getUint8(at + 2) << 7) | view.getUint8(at + 3);

function fromId3(view) {
  const version = view.getUint8(3); const end = Math.min(view.byteLength, 10 + syncsafe(view, 6)); const old = version < 3; const found = {}; let at = 10;
  const names = old ? { TT2: 'title', TP1: 'artist' } : { TIT2: 'title', TPE1: 'artist' };
  while (at + (old ? 6 : 10) < end) {
    const id = code(view, at, old ? 3 : 4); if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = old ? (view.getUint8(at + 3) << 16) | (view.getUint8(at + 4) << 8) | view.getUint8(at + 5) : version === 4 ? syncsafe(view, at + 4) : view.getUint32(at + 4); const from = at + (old ? 6 : 10); if (size <= 0) break;
    if (names[id] && from + size <= view.byteLength) found[names[id]] = text(new Uint8Array(view.buffer, view.byteOffset + from + 1, size - 1), view.getUint8(from));
    at = from + size;
  }
  return found;
}

/** Los átomos de un M4A: se baja por moov › udta › meta › ilst hasta el nombre y el artista. */
function fromMp4(view, from = 0, to = view.byteLength, found = {}) {
  for (let at = from; at + 8 <= to;) {
    const size = view.getUint32(at); const kind = code(view, at + 4); const end = Math.min(to, size ? at + size : to); if (size && size < 8) break;
    if (['moov', 'udta', 'ilst'].includes(kind)) fromMp4(view, at + 8, end, found); else if (kind === 'meta') fromMp4(view, at + 12, end, found);
    else if ((kind === '\u00a9nam' || kind === '\u00a9ART') && at + 24 < end) found[kind === '\u00a9nam' ? 'title' : 'artist'] = text(new Uint8Array(view.buffer, view.byteOffset + at + 24, end - at - 24), 3);
    at = end;
  }
  return found;
}

/** En FLAC y Ogg van como «TITLE=…» y «ARTIST=…», con su tamaño delante. */
function fromVorbis(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength); const plain = new TextDecoder('latin1').decode(bytes); const found = {};
  for (const [name, key] of [['title', /title=/i], ['artist', /[^m]artist=/i]]) { const at = plain.search(key); if (at < 4) continue; const from = name === 'artist' ? at + 1 : at; const size = view.getUint32(from - 4, true); if (size > 0 && size < 1000) found[name] = text(bytes.subarray(from, from + size), 3).replace(/^[a-z]+=/i, ''); }
  return found;
}

/** «03 - Oasis - Wonderwall (Official Video).mp3» → Oasis, Wonderwall. */
export function readAudioName(name) {
  const clean = name.replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').replace(/\s*[([][^)\]]*(official|oficial|video|audio|lyrics?|letra|hd|hq|4k|remaster(ed)?|visuali[sz]er|en vivo|live)[^)\]]*[)\]]/gi, '').replace(/^\s*\d{1,3}\s*[-.)]\s+/, '').replace(/\s+/g, ' ').trim();
  const [, artist, title] = clean.match(/^(.+?)\s+[-–—]\s+(.+)$/) || []; return title ? { artist, title } : { artist: '', title: clean };
}

/** @param {File} file @returns {Promise<{title: string, artist: string}>} */
export async function readAudioTags(file) {
  const named = readAudioName(file.name || ''); let found = {};
  try {
    const head = new DataView(await file.slice(0, 512 * 1024).arrayBuffer());
    if (head.byteLength > 12) {
      if (code(head, 0, 3) === 'ID3') found = fromId3(head);
      else if (code(head, 4) === 'ftyp') { found = fromMp4(head); if (!found.title && file.size < 60 * 1024 * 1024) found = fromMp4(new DataView(await file.arrayBuffer())); }
      else if (['fLaC', 'OggS'].includes(code(head, 0))) found = fromVorbis(head);
    }
  } catch { /* se queda el nombre del archivo */ }
  return { title: found.title || named.title, artist: found.artist || named.artist };
}
