/**
 * Sirve la app tal como está en el repositorio, para trabajar y para las pruebas. Hace lo que hace la publicación:
 * mete la lista de archivos en `sw.js`, contesta a trozos (Safari no toca sonido sin eso) y da 404 si algo no existe.
 *
 *   node scripts/serve.mjs [puerto] [carpeta]
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { offlineFiles, pageAndStyles, publishedBody, publishedName, workerWithFiles } from './offline/files.mjs';

const port = Number(process.argv[2] || 3000);
const root = resolve(process.argv[3] || fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wasm': 'application/wasm',
};

/** La lista se hace una vez, la primera que se pide. */
let worker = null;
const workerSource = () => (worker ||= offlineFiles(root).then(({ files }) => workerWithFiles(root, files)));
/** Las hojas de estilo que se han dado: la de ahora y las de antes de tocar un archivo. */
const sheets = new Map();

createServer(async (request, response) => {
  const send = (status, headers = {}, body = '') => { response.writeHead(status, { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...headers }); response.end(request.method === 'HEAD' ? undefined : body); };
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path === '/sw.js') { send(200, { 'Content-Type': TYPES['.js'] }, await workerSource()); return; }
    // Una dirección sin extensión es una pantalla de la app.
    if (!extname(path) || path === '/index.html') {
      const { page, name, styles } = await pageAndStyles(root); sheets.set(`/${name}`, styles);
      send(200, { 'Content-Type': TYPES['.html'] }, page); return;
    }
    if (sheets.has(path)) { send(200, { 'Content-Type': TYPES['.css'] }, sheets.get(path)); return; }
    const file = join(root, path);
    if (!file.startsWith(root + sep)) { send(403); return; }
    const source = path.slice(1).replace(/\.bin$/, '.json');
    if (path.endsWith('.bin') && publishedName(source) === path.slice(1) && await stat(join(root, source)).catch(() => null)) { send(200, { 'Content-Type': 'application/octet-stream' }, await publishedBody(root, source)); return; }
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) { send(404, { 'Content-Type': TYPES['.txt'] }, 'No existe'); return; }
    const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream'; const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '') || [];
    const start = from ? Number(from) : from === '' && to ? Math.max(0, info.size - Number(to)) : 0; const end = from && to ? Math.min(Number(to), info.size - 1) : info.size - 1;
    if (start > end && info.size) { send(416, { 'Content-Range': `bytes */${info.size}` }); return; }
    response.writeHead(from === undefined ? 200 : 206, { 'Content-Type': type, 'Content-Length': info.size ? end - start + 1 : 0, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...(from === undefined ? {} : { 'Content-Range': `bytes ${start}-${end}/${info.size}` }) });
    if (request.method === 'HEAD' || !info.size) { response.end(); return; }
    createReadStream(file, { start, end }).on('error', () => response.destroy()).pipe(response);
  } catch (error) {
    console.error(request.url, error); if (!response.headersSent) send(500); else response.destroy();
  }
}).listen(port, '127.0.0.1', () => console.log(`Tabs & Chords en http://127.0.0.1:${port}`));
