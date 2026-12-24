/**
 * @file Packed.js
 * @description Los datos grandes se publican comprimidos: así ocupan en el dispositivo la quinta parte. En el
 * repositorio están en JSON, y `scripts/offline/files.mjs` los comprime al publicar con la extensión `.bin`.
 */
const LENGTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCES = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function treeOf(lengths) {
  const count = new Uint16Array(16); const start = new Uint16Array(16); const symbols = new Uint16Array(lengths.length);
  for (const length of lengths) if (length) count[length] += 1;
  for (let i = 1; i < 16; i += 1) start[i] = start[i - 1] + count[i - 1];
  lengths.forEach((length, symbol) => { if (length) symbols[start[length]++] = symbol; });
  return { count, symbols };
}

/** Descomprime un gzip a mano, para los navegadores que no saben (iPhone anteriores a iOS 16.4). @param {Uint8Array} data */
export function gunzip(data) {
  let at = 10; const flags = data[3];
  if (flags & 4) at += 2 + data[at] + data[at + 1] * 256;
  for (const flag of [8, 16]) if (flags & flag) { while (data[at]) at += 1; at += 1; }
  if (flags & 2) at += 2;
  const end = data.length - 4; const out = new Uint8Array(data[end] + data[end + 1] * 256 + data[end + 2] * 65536 + data[end + 3] * 16777216);
  let put = 0; let hold = 0; let held = 0; let isLast = 0;
  const bits = need => { while (held < need) { hold |= data[at++] << held; held += 8; } const value = hold & ((1 << need) - 1); hold >>>= need; held -= need; return value; };
  const symbol = ({ count, symbols }) => { let code = 0; let first = 0; let index = 0; for (let length = 1; length < 16; length += 1) { code |= bits(1); if (code - count[length] < first) return symbols[index + code - first]; index += count[length]; first = (first + count[length]) << 1; code <<= 1; } throw new Error('Datos dañados.'); };
  while (!isLast) {
    isLast = bits(1); const kind = bits(2);
    if (kind === 0) { hold = 0; held = 0; const length = data[at] + data[at + 1] * 256; at += 4; out.set(data.subarray(at, at + length), put); put += length; at += length; continue; }
    if (kind === 3) throw new Error('Datos dañados.');
    let words; let distances;
    if (kind === 1) { words = treeOf(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))); distances = treeOf(Array(30).fill(5)); } else {
      const literals = bits(5) + 257; const total = literals + bits(5) + 1; const codes = bits(4) + 4; const own = Array(19).fill(0); for (let i = 0; i < codes; i += 1) own[ORDER[i]] = bits(3);
      const tree = treeOf(own); const lengths = [];
      while (lengths.length < total) { const code = symbol(tree); if (code < 16) lengths.push(code); else { const value = code === 16 ? lengths.at(-1) : 0; for (let times = code === 16 ? 3 + bits(2) : code === 17 ? 3 + bits(3) : 11 + bits(7); times; times -= 1) lengths.push(value); } }
      words = treeOf(lengths.slice(0, literals)); distances = treeOf(lengths.slice(literals));
    }
    for (;;) {
      const word = symbol(words); if (word === 256) break;
      if (word < 256) { out[put++] = word; continue; }
      const length = LENGTHS[word - 257] + bits(LENGTH_BITS[word - 257]); const code = symbol(distances); const back = DISTANCES[code] + bits(Math.max(0, (code >> 1) - 1));
      for (let i = 0; i < length; i += 1, put += 1) out[put] = out[put - back];
    }
  }
  return out;
}

/** @param {Uint8Array} data comprimido o no @returns {Promise<string>} */
export async function unpack(data, { Stream = globalThis.DecompressionStream } = {}) {
  if (data[0] !== 0x1f || data[1] !== 0x8b) return new TextDecoder().decode(data);
  if (!Stream) return new TextDecoder().decode(gunzip(data));
  return new Response(new Blob([data]).stream().pipeThrough(new Stream('gzip'))).text();
}

/**
 * Lee un JSON que se publica comprimido.
 * @param {URL} url el de siempre, acabado en `.json`; si no está comprimido (al trabajar sin publicar), se lee ese
 */
export async function readPacked(url) {
  const packed = await fetch(String(url).replace(/\.json$/, '.bin'));
  const response = packed.status === 404 ? await fetch(url) : packed;
  if (!response.ok) throw new Error(`No se ha podido leer (${response.status}).`);
  return JSON.parse(await unpack(new Uint8Array(await response.arrayBuffer())));
}
