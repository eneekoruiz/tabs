/**
 * Añade a las canciones preparadas (assets/practice, todas con licencia libre) su versión sin voz ya hecha.
 * Uso: node scripts/add-voice-free.mjs <carpeta con id-de-la-canción.mp3>
 * Las pistas se separan aparte, con UVR-MDX-NET-Inst_HQ_3; duran lo mismo que la original y usan sus mismos tiempos.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'); const from = process.argv[2]; if (!from) throw Error('Falta la carpeta con las pistas.');
const file = path.join(root, 'assets/practice/index.json'); const catalog = JSON.parse(await fs.readFile(file, 'utf8')); let added = 0;
for (const pack of catalog.packs) {
  if (pack.files.instrumental && !pack.voiceFreeWith) continue;
  const bytes = await fs.readFile(path.join(from, `${pack.id}.mp3`)).catch(() => null); if (!bytes || bytes.length < 200000) continue;
  await fs.writeFile(path.join(root, 'assets/practice', pack.id, 'instrumental.mp3'), bytes);
  Object.assign(pack, { instrumentalChart: pack.chart, files: { ...pack.files, instrumental: 'instrumental.mp3' }, voiceFreeWith: 'UVR-MDX-NET-Inst_HQ_3' }); added += 1;
}
const text = await fs.readFile(file, 'utf8'); await fs.writeFile(file, JSON.stringify(catalog, null, /^\{\n/.test(text) ? 2 : 0) + (text.endsWith('\n') ? '\n' : ''));
console.log(`${added} con versión sin voz; ${catalog.packs.filter(pack => pack.files.instrumental).length} de ${catalog.packs.length} en total.`);
