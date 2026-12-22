// Verificación armónica del catálogo: cada cifrado debe estar en una
// tonalidad reconocible, resolver en su tónica y usar acordes que la app
// sabe dibujar y hacer sonar. Así una progresión de relleno (la misma
// Em C G D para canciones distintas) o un acorde inexistente no llegan a
// la biblioteca sin que falle la CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MEGA_CATALOG } from '../src/data/CatalogDataset.js';
import { PUBLIC_DOMAIN_CATALOG } from '../src/data/catalog/PublicDomainCatalog.js';
import { checkHarmony, chordEvents, estimateKey } from '../src/data/catalog/HarmonyCheck.js';
import { ChordSvgRenderer } from '../src/tools/chord/ChordSvgRenderer.js';

const withChords = MEGA_CATALOG.filter(song => /\[[A-G]/.test(song.lyricsChords || ''));
const progression = song => chordEvents(song.lyricsChords).events.map(e => e.name).join(' ');

test('el catálogo trae cifrado completo en todas las canciones', () => {
  assert.ok(MEGA_CATALOG.length >= 60, `solo ${MEGA_CATALOG.length} canciones`);
  assert.equal(withChords.length, MEGA_CATALOG.length);
});

test('cada canción está en una tonalidad clara y resuelve en su tónica', () => {
  const failures = [];
  for (const song of withChords) {
    const result = checkHarmony(song.lyricsChords);
    if (result.issues.length) failures.push(`${song.artist} — ${song.title} (${result.key?.name}): ${result.issues.join(' · ')}`);
  }
  assert.deepEqual(failures, []);
});

test('ningún cifrado tiene acordes que la app no sepa leer ni tocar', () => {
  const missing = [];
  for (const song of withChords) {
    const { events, unknown } = chordEvents(song.lyricsChords);
    for (const raw of unknown) missing.push(`${song.title}: «${raw}» no se reconoce`);
    for (const { name } of events) {
      const shape = ChordSvgRenderer.getGuitarChord(name);
      if (!shape || !Array.isArray(shape.frets)) missing.push(`${song.title}: «${name}» sin digitación de guitarra`);
    }
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('canciones distintas no comparten una progresión de relleno', () => {
  const byProgression = new Map();
  for (const song of withChords) {
    const key = progression(song);
    if (key.split(' ').length < 12) continue; // los infantiles de dos acordes coinciden de verdad
    byProgression.set(key, [...(byProgression.get(key) || []), song.title]);
  }
  const clones = [...byProgression.values()].filter(titles => titles.length > 1);
  assert.deepEqual(clones, []);
});

test('la tonalidad deducida coincide con la de referencia en canciones conocidas', () => {
  const expected = {
    'Let It Be': 'C', 'Hotel California': 'Bm', 'Nothing Else Matters': 'Em', 'Wish You Were Here': 'G',
    '7 rings': 'C#m', 'Side to Side': 'F#m', positions: 'Dm', 'Silent Night': 'C', 'Bella Ciao': 'Am',
    'Come As You Are': 'Em', 'House of the Rising Sun': 'Am',
  };
  for (const [title, key] of Object.entries(expected)) {
    const song = withChords.find(s => s.title === title);
    assert.ok(song, `falta ${title}`);
    assert.equal(estimateKey(chordEvents(song.lyricsChords).events).name, key, title);
  }
});

test('el detector señala una progresión al azar', () => {
  const random = '[Verse]\n[C] [F#] [Bb] [E] [Ab] [D] [B] [Eb]\n[C#] [G] [A] [F]';
  assert.ok(checkHarmony(random).issues.length > 0);
});

test('las canciones de dominio público citan su origen y traen tempo y compás', () => {
  assert.ok(PUBLIC_DOMAIN_CATALOG.length >= 30);
  for (const song of PUBLIC_DOMAIN_CATALOG) {
    assert.match(song.credit || '', /\S{4}/, song.title);
    assert.equal(song.license, 'Dominio público', song.title);
    assert.ok(song.tempo >= 40 && song.tempo <= 220, song.title);
    assert.match(song.timeSignature, /^(2|3|4|6)\/(4|8)$/, song.title);
  }
  const titles = PUBLIC_DOMAIN_CATALOG.map(song => song.title);
  assert.equal(new Set(titles).size, titles.length);
});

test('las canciones reescritas con TheoryTab conservan su fuente', () => {
  const ariana = MEGA_CATALOG.filter(song => song.artist === 'Ariana Grande');
  assert.ok(ariana.length >= 10);
  for (const song of ariana) assert.match(song.harmonySource || '', /Hooktheory/, song.title);
});
