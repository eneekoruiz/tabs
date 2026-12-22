// Informe de coherencia armónica de todo el catálogo: tonalidad deducida,
// acordes ajenos a ella y canciones que no resuelven en la tónica.
//   node scripts/audit-harmony.mjs [--all]
import { MEGA_CATALOG } from '../src/data/CatalogDataset.js';
import { getKnownSongLyrics } from '../src/data/lyrics/KnownSongLyrics.js';
import { checkHarmony } from '../src/data/catalog/HarmonyCheck.js';

const showAll = process.argv.includes('--all');
const seen = new Set();
const rows = [];
for (const song of MEGA_CATALOG) {
  const id = `${song.artist} — ${song.title}`;
  if (seen.has(id)) continue;
  seen.add(id);
  const sheet = song.lyricsChords || getKnownSongLyrics(song.title, song.artist, { includePlainLyrics: false })?.lyricsChords || getKnownSongLyrics(song.title, song.artist, { includePlainLyrics: false });
  const text = typeof sheet === 'string' ? sheet : sheet?.lyricsChords || '';
  if (!/\[[A-G]/.test(text)) { rows.push({ id, status: 'sin cifrado' }); continue; }
  const result = checkHarmony(text);
  rows.push({ id, status: result.issues.length ? 'revisar' : 'ok', key: result.key?.name, result });
}
const count = s => rows.filter(r => r.status === s).length;
console.log(`Canciones: ${rows.length} · ok ${count('ok')} · revisar ${count('revisar')} · sin cifrado ${count('sin cifrado')}`);
for (const row of rows) {
  if (row.status === 'revisar' || (showAll && row.status === 'ok')) {
    console.log(`- [${row.status}] ${row.id} (${row.key}): ${[...row.result.issues, ...row.result.warnings].join(' · ')}`);
  }
}
