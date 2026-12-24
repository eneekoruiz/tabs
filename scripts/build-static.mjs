/**
 * Lo que se publica, en `dist/`: solo los archivos que la app usa, y `sw.js` con su lista dentro. Las pruebas, los
 * scripts y los documentos se quedan en el repositorio. No hace falta instalar nada para ejecutarlo.
 */
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { offlineFiles, publishedBody, workerWithFiles } from './offline/files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = join(root, 'dist');

const { files, problems } = await offlineFiles(root);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
await rm(output, { recursive: true, force: true });
for (const folder of new Set(files.map(({ path }) => dirname(join(output, path))))) await mkdir(folder, { recursive: true });
for (const { path, source, body } of files) if (path === source && !body) await copyFile(join(root, path), join(output, path)); else await writeFile(join(output, path), body || await publishedBody(root, source));
await writeFile(join(output, 'sw.js'), await workerWithFiles(root, files));
// Un dispositivo que aún tiene la versión del 24 de diciembre de 2026 los pide sin comprimir hasta que se actualiza.
for (const { path, source, body } of files) if (path !== source && !body) await copyFile(join(root, source), join(output, source));
await copyFile(join(root, 'favicon.ico'), join(output, 'favicon.ico'));
console.log(`${files.length + 2} archivos en ${output}, ${Math.round(files.reduce((sum, { bytes }) => sum + bytes, 0) / 1e6)} MB`);
