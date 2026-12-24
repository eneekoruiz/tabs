/**
 * Qué archivos usa la app y en qué paquete se guarda cada uno en el dispositivo. De aquí salen lo que se
 * publica, lo que guarda `sw.js` y lo que comprueba `verify-offline-assets.mjs`: no hay ninguna lista a mano.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PACKS } from '../../src/data/OfflinePackList.js';

/** Los datos grandes se publican comprimidos y con otro nombre; los lee `src/data/Packed.js`. */
const PACKED = /^assets\/data\/(?:library\/(?:\d+|index)|vocal-references\/[0-9a-f]{40})\.json$/;
export const publishedName = path => (PACKED.test(path) ? path.replace(/\.json$/, '.bin') : path);
/** Lo que se publica de un archivo del repositorio. Siempre sale igual: si no, se volvería a bajar sin haber cambiado. */
export async function publishedBody(root, path) {
  const body = await readFile(join(root, path)); return PACKED.test(path) ? gzipSync(body, { level: 9 }) : body;
}

const fingerprint = body => createHash('sha256').update(body).digest('hex').slice(0, 12);

const SHEET = /[ \t]*<link rel="stylesheet" href="(assets\/css\/[^"?]+)[^>]*>\n?/g;
/**
 * Los estilos se publican en una sola hoja que lleva su huella en el nombre. Una copia guardada de otra versión no
 * tiene ese nombre, así que la app no puede salir con los estilos de ayer y el código de hoy.
 * @returns {Promise<{page: string, name: string, styles: Buffer}>} la página, con esa hoja en vez de las sueltas
 */
export async function pageAndStyles(root) {
  const html = await readFile(join(root, 'index.html'), 'utf8'); const sheets = [];
  for (const [, path] of html.matchAll(SHEET)) {
    const text = await readFile(join(root, path), 'utf8'); const home = dirname(path);
    sheets.push(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n').trim()
      .replace(/url\((["']?)(\.{1,2}\/[^"')]+)\1\)/g, (_, quote, target) => `url("${relative('assets/css', join(home, target)).replaceAll('\\', '/')}")`));
  }
  const styles = Buffer.from(sheets.join('\n')); const name = `assets/css/app.${fingerprint(styles)}.css`; let isFirst = true;
  // Si la conexión falla justo ahí, se vuelve a pedir: sin estilos no se entiende nada.
  const page = html.replace(SHEET, () => { const link = isFirst ? `  <link rel="stylesheet" href="${name}" onerror="this.onerror=null;this.href+='?otra'">\n` : ''; isFirst = false; return link; });
  return { page, name, styles };
}

const IMPORTS = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bnew URL\(\s*)['"](\.{1,2}\/[^'"]+\.(?:js|css))['"]/g;

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path)); else files.push(path);
  }
  return files;
}

/**
 * @param {string} root carpeta del repositorio
 * @returns {Promise<{files: Array<{path: string, source: string, pack: string, bytes: number, hash: string, body?: Buffer}>, problems: string[]}>}
 *   `path`, como en la web y sin barra delante; `source`, el archivo del repositorio; `hash`, el principio del SHA-256 de su contenido;
 *   `body`, solo en lo que se hace al publicar y no está en el repositorio.
 */
export async function offlineFiles(root) {
  const packOf = new Map(); const problems = [];
  const web = path => relative(root, path).replaceAll('\\', '/');
  const add = (pack, path) => {
    if (packOf.has(path)) return;
    if (existsSync(join(root, path))) packOf.set(path, pack); else problems.push(`Falta ${path}`);
  };
  const local = source => !/^(?:data:|https?:|\/\/)/.test(source);

  add('app', 'index.html'); add('app', 'manifest.json'); add('app', 'assets/data/library/index.json');
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  for (const { src } of manifest.icons || []) if (local(src)) add('app', src.replace(/^\.\//, ''));
  const { page, name, styles } = await pageAndStyles(root); const made = new Map([['index.html', Buffer.from(page)], [name, styles]]); packOf.set(name, 'app');
  if (styles.includes(0)) problems.push('Alguna hoja de estilos está dañada: contiene bytes nulos');
  for (const [, source] of page.matchAll(/(?:href|src)=["']([^"']+)["']/g)) if (local(source)) add('app', source.split('?')[0].replace(/^\.\//, ''));
  for (const [, target] of styles.toString().matchAll(/url\("(\.{1,2}\/[^"]+)"\)/g)) add('app', join('assets/css', target).replaceAll('\\', '/'));

  // Los módulos y hojas de estilo que se pueden llegar a cargar, siguiendo sus import desde el arranque.
  const seen = new Set();
  const follow = async file => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = await readFile(file, 'utf8');
    // Un trozo pegado en UTF-16 deja bytes nulos, y el navegador ignora esas líneas sin avisar.
    if (text.includes('\0')) problems.push(`${web(file)} está dañado: contiene bytes nulos`);
    if (extname(file) !== '.js') return;
    for (const [, target] of text.matchAll(IMPORTS)) {
      const next = resolve(dirname(file), target);
      if (!existsSync(next)) problems.push(`${web(file)} carga un archivo que no existe: ${target}`);
      else if (!web(next).startsWith('assets/vendor/')) { add('app', web(next)); await follow(next); }
    }
  };
  for (const path of [...packOf.keys()]) if (/\.(?:js|css)$/.test(path) && !made.has(path)) await follow(join(root, path));

  const all = async (pack, folder, wanted = () => true) => { for (const file of await walk(join(root, folder))) if (wanted(web(file))) add(pack, web(file)); };
  await all('partituras', 'assets/vendor/alphatab', path => /\.(?:js|mjs|woff2?|sf2|sf3)$/.test(path));
  await all('app', 'assets/vendor', path => /\.(?:js|mjs|woff2)$/.test(path));
  await all('cancionero', 'assets/data/library');
  await all('banda', 'assets/band');
  await all('voz', 'assets/voice');

  add('melodias', 'assets/data/online-karaoke.json'); add('melodias', 'assets/data/vocal-references/index.json'); add('melodias', 'assets/practice/index.json');
  for (const { path } of JSON.parse(await readFile(join(root, 'assets/data/vocal-references/index.json'), 'utf8')).references) add('melodias', path);
  for (const pack of JSON.parse(await readFile(join(root, 'assets/practice/index.json'), 'utf8')).packs) {
    for (const name of [pack.chart, pack.instrumentalChart, 'license.txt']) if (name) add('melodias', `assets/practice/${pack.id}/${name}`);
    for (const name of Object.values(pack.files || {})) if (typeof name === 'string') add('karaoke', `assets/practice/${pack.id}/${name}`);
  }

  const order = new Map(PACKS.map(({ id }, at) => [id, at]));
  const files = await Promise.all([...packOf].map(async ([path, pack]) => {
    const body = made.get(path) || await publishedBody(root, path);
    return { path: publishedName(path), source: path, pack, bytes: body.length, hash: fingerprint(body), ...(made.has(path) && { body }) };
  }));
  files.sort((a, b) => order.get(a.pack) - order.get(b.pack) || (a.path < b.path ? -1 : 1));
  return { files, problems };
}

/** `sw.js` con su lista dentro: en cuanto cambia un archivo cambia él, y así se entera el navegador. */
export async function workerWithFiles(root, files) {
  const source = await readFile(join(root, 'sw.js'), 'utf8');
  const lists = Object.fromEntries(PACKS.map(({ id }) => [id, files.filter(file => file.pack === id).map(({ path, hash, bytes }) => [path, hash, bytes])]));
  const filled = source.replace('const PACKS = {};', () => `const PACKS = ${JSON.stringify(lists)};`);
  if (filled === source) throw new Error('sw.js ha cambiado: no encuentro dónde va la lista de archivos.');
  return filled;
}
