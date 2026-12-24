/**
 * Comprueba que el service worker guarda todo lo que la app usa sin conexión, y nada más.
 * Con --write rehace la lista de sw.js. Si cambia algún archivo ya guardado, hay que subir CACHE_NAME.
 */
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const toWebPath = (path) => `./${relative(root, path).replaceAll('\\', '/')}`;

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else files.push(path);
  }
  return files;
}

const [indexHtml, workerSource, manifestSource] = await Promise.all([
  readFile(join(root, 'index.html'), 'utf8'),
  readFile(join(root, 'sw.js'), 'utf8'),
  readFile(join(root, 'manifest.json'), 'utf8'),
]);

const cached = new Set(
  [...workerSource.matchAll(/['"](\.\/[^'"]+)['"]/g)]
    .map((match) => match[1].split('?')[0])
);

const required = new Set(['./index.html', './manifest.json']);
const manifest = JSON.parse(manifestSource);
for (const icon of manifest.icons || []) {
  if (icon?.src && !icon.src.startsWith('data:') && !icon.src.startsWith('http')) {
    required.add(icon.src.startsWith('./') ? icon.src : './' + icon.src);
  }
}
for (const match of indexHtml.matchAll(/(?:href|src)=["']([^"']+)["']/g)) {
  const source = match[1].split('?')[0];
  if (!source.startsWith('data:') && !source.startsWith('http')) {
    required.add(source.startsWith('./') ? source : `./${source}`);
  }
}

// Los módulos que la app puede llegar a cargar, siguiendo sus import desde el arranque. En src hay
// además un catálogo antiguo de 16 MB que solo usan los scripts de revisión: ese no se descarga.
const sourceFiles = (await walk(join(root, 'src'))).filter((file) => extname(file) === '.js');
const cssFiles = (await walk(join(root, 'assets', 'css'))).filter((file) => extname(file) === '.css');
const LINK = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bnew URL\(\s*)['"](\.{1,2}\/[^'"]+\.(?:js|css))['"]/g;
const visited = new Set();
async function follow(file) {
  if (visited.has(file)) return;
  visited.add(file);
  required.add(toWebPath(file));
  if (extname(file) !== '.js') return;
  for (const [, target] of (await readFile(file, 'utf8')).matchAll(LINK)) {
    const next = resolve(dirname(file), target);
    if (existsSync(next)) await follow(next);
    else { console.error(`${toWebPath(file)} carga un archivo que no existe: ${target}`); process.exitCode = 1; }
  }
}
await follow(join(root, 'src', 'mainV2.js'));

// La biblioteca: el índice y las hojas de cada grupo de artistas.
for (const file of await walk(join(root, 'assets', 'data', 'library'))) required.add(toWebPath(file));

const vendorFiles = await walk(join(root, 'assets', 'vendor'));
for (const file of vendorFiles) {
  if (['.js', '.mjs', '.woff2', '.sf2'].includes(extname(file))) required.add(toWebPath(file));
}

// La banda: sin sus grabaciones no hay con qué tocar sin conexión.
for (const folder of ['band', 'voice']) for (const file of await walk(join(root, 'assets', folder))) required.add(toWebPath(file));

const vocalIndex = JSON.parse(await readFile(join(root,'assets/data/vocal-references/index.json'),'utf8'));
required.add('./assets/data/vocal-references/index.json');
for(const reference of vocalIndex.references) required.add('./'+reference.path);
const readyIndex=JSON.parse(await readFile(join(root,'assets/practice/index.json'),'utf8'));
required.add('./assets/practice/index.json');
required.add('./assets/data/online-karaoke.json');
for(const pack of readyIndex.packs)for(const name of new Set([pack.chart,pack.instrumentalChart,...(pack.id==='shearer-stay-with-me'?[pack.files.original,pack.files.instrumental]:[]),'license.txt'].filter(Boolean))) required.add('./assets/practice/'+pack.id+'/'+name);

// Un trozo pegado en UTF-16 deja bytes nulos y el navegador ignora esas reglas sin avisar.
const damaged = [];
for (const file of [...sourceFiles, ...cssFiles]) if ((await readFile(file)).includes(0)) damaged.push(toWebPath(file));
if (damaged.length) {
  console.error(`Archivos dañados (contienen bytes nulos):\n- ${damaged.join('\n- ')}`);
  process.exitCode = 1;
}

if (process.argv.includes('--write')) {
  const lines = ['./', ...[...required].filter((asset) => asset !== './').sort()].map((asset) => `  '${asset}',`);
  const updated = workerSource.replace(/const ASSETS_TO_CACHE = \[[\s\S]*?\n\];/, () => `const ASSETS_TO_CACHE = [\n${lines.join('\n')}\n];`);
  await writeFile(join(root, 'sw.js'), updated);
  cached.clear();
  required.forEach((asset) => cached.add(asset));
}

const missing = [...required].filter((asset) => !cached.has(asset)).sort();
const stale = [...cached].filter((asset) => {
  if (asset === './' || asset === './index.html') return false;
  return !required.has(asset);
}).sort();

if (missing.length) {
  console.error(`Offline cache is missing ${missing.length} required assets:`);
  missing.forEach((asset) => console.error(`- ${asset}`));
  process.exitCode = 1;
} else {
  console.log(`Offline cache covers ${required.size}/${required.size} required assets.`);
}

if (stale.length) {
  console.error(`Offline cache contains ${stale.length} assets the app never loads:`);
  stale.forEach((asset) => console.error(`- ${asset}`));
  process.exitCode = 1;
}
