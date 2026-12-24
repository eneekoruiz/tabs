/** Comprueba que la app se puede guardar entera: que existe todo lo que carga y que ninguno de sus archivos está dañado. */
import { fileURLToPath } from 'node:url';
import { PACKS } from '../src/data/OfflinePackList.js';
import { offlineFiles, workerWithFiles } from './offline/files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const { files, problems } = await offlineFiles(root);
await workerWithFiles(root, files);
for (const { id, name, isOptional } of PACKS) {
  const own = files.filter(file => file.pack === id);
  if (!own.length) problems.push(`El paquete «${name}» está vacío`);
  console.log(`${name}: ${own.length} archivos, ${(own.reduce((sum, { bytes }) => sum + bytes, 0) / 1e6).toFixed(1)} MB${isOptional ? ' (solo si se pide)' : ''}`);
}
if (problems.length) {
  console.error(problems.map(problem => `- ${problem}`).join('\n'));
  process.exitCode = 1;
}
