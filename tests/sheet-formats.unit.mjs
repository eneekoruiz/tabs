// Formatos de cifrado: importar lo que se copia de Ultimate Guitar o de un
// ChordPro, exportar a ChordPro y ver los acordes como grados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeImportedSheet, mergeChordLine, isChordLine, toChordPro } from '../src/ui/lyrics/SheetFormats.js';
import { chordDegree, describeKey } from '../src/tools/chord/ChordDegrees.js';
import { MEGA_CATALOG } from '../src/data/CatalogDataset.js';
import { ChordProParser } from '../src/ui/lyrics/ChordProParser.js';

test('los acordes encima de la letra caen sobre su sílaba', () => {
  assert.equal(mergeChordLine('G             D', 'Amazing grace how sweet the sound'), '[G]Amazing grace [D]how sweet the sound');
  // Un acorde sobre un hueco pertenece a la palabra siguiente.
  assert.equal(mergeChordLine('Em        C', 'That saved a wretch like me'), '[Em]That saved [C]a wretch like me');
  // Los que pasan del final de la letra quedan detrás, en orden.
  assert.equal(mergeChordLine('G      D        Em', 'Hello'), '[G]Hello [D] [Em]');
});

test('reconoce líneas de acordes con separadores y repeticiones', () => {
  assert.ok(isChordLine('| Am  F | C  G | x2'));
  assert.ok(isChordLine('  C#m7/G#   Bbmaj7  (Esus4)'));
  assert.ok(!isChordLine('Am I wrong'));
  assert.ok(!isChordLine('A Day in the Life'));
  assert.ok(!isChordLine(''));
});

test('convierte una hoja copiada de Ultimate Guitar', () => {
  const pasted = [
    '[Intro]', 'Am  F  C  G', '', 'Verse 1:',
    'Am                   F', 'Ella durmió al calor de las masas',
    '     C        G', 'y yo desperté queriendo soñarla',
    '', 'Chorus', 'C  G', '| Am F | x2',
  ].join('\n');
  const { lyricsChords, format } = normalizeImportedSheet(pasted);
  assert.equal(format, 'chords-over-lyrics');
  assert.equal(lyricsChords, [
    '[Intro]', '[Am] [F] [C] [G]', '', '[Verse 1]', '[Am]Ella durmió al calor [F]de las masas',
    'y yo [C]desperté [G]queriendo soñarla', '', '[Chorus]', '[C] [G]', '[Am] [F]',
  ].join('\n'));
});

test('lee las directivas de ChordPro y sus secciones', () => {
  const cho = '{title: Test}\n{st: Yo}\n{tempo: 90}\n{time: 3/4}\n{key: G}\n\n{soc}\n[C]Hola [G]mundo\n{eoc}\n{c: Verse 2}\n[Am]otra\n{new_page}';
  const { lyricsChords, meta, format } = normalizeImportedSheet(cho);
  assert.equal(format, 'chordpro');
  assert.deepEqual(meta, { title: 'Test', artist: 'Yo', tempo: '90', timeSignature: '3/4', key: 'G' });
  assert.equal(lyricsChords, '[Chorus]\n[C]Hola [G]mundo\n[Verse 2]\n[Am]otra');
});

test('una letra que empieza como una sección no se convierte en sección', () => {
  const { lyricsChords } = normalizeImportedSheet('Solo tú\nFinal de la noche\nCoro:');
  assert.equal(lyricsChords, 'Solo tú\nFinal de la noche\n[Coro]');
});

test('exporta a ChordPro con la transposición y la cejilla de la pantalla', () => {
  const cho = toChordPro({ title: 'X', artist: 'Y', tempo: 100, timeSignature: '4/4', lyricsChords: '[Intro]\n[C] [G]\n\n[Verse 1]\n[C]Hola [G/B]mundo\n\n[Chorus]\n[Am]Coro' }, { semitones: 2, capoFret: 2 });
  assert.match(cho, /^\{title: X\}\n\{artist: Y\}\n\{tempo: 100\}\n\{time: 4\/4\}\n\{capo: 2\}/);
  assert.match(cho, /\{comment: Intro\}\n\[C\] \[G\]/);
  assert.match(cho, /\{start_of_verse: Verse 1\}\n\[C\]Hola \[G\/B\]mundo\n\{end_of_verse\}/);
  assert.match(cho, /\{start_of_chorus: Chorus\}\n\[Am\]Coro\n\{end_of_chorus\}\n$/);
  const up = toChordPro({ title: 'X', lyricsChords: '[C]Hola [G/B]mundo' }, { semitones: 2 });
  assert.match(up, /\[D\]Hola \[A\/C#\]mundo/);
});

test('todo el catálogo sobrevive a exportar a ChordPro y volver a importar', () => {
  const squash = text => String(text).split('\n').map(line => line.trim()).filter(Boolean).join('\n');
  for (const song of MEGA_CATALOG) {
    const back = normalizeImportedSheet(toChordPro(song));
    assert.equal(back.meta.title, song.title, song.title);
    assert.equal(squash(back.lyricsChords), squash(song.lyricsChords), song.title);
  }
});

test('grados de los acordes en mayor y en menor', () => {
  const C = { tonic: 0, mode: 'major' };
  const degrees = ['C', 'G', 'Am', 'F', 'G7', 'Bb', 'Fm', 'D7', 'Bdim', 'F/C', 'Cmaj7', 'Ab'].map(c => chordDegree(c, C));
  assert.deepEqual(degrees, ['I', 'V', 'vi', 'IV', 'V7', '♭VII', 'iv', 'II7', 'vii°', 'IV/1', 'Imaj7', '♭VI']);
  const Am = { tonic: 9, mode: 'minor' };
  assert.deepEqual(['Am', 'F', 'C', 'G', 'E7', 'Dm'].map(c => chordDegree(c, Am)), ['i', 'VI', 'III', 'VII', 'V7', 'iv']);
  assert.equal(chordDegree('N.C.', C), 'N.C.');
  assert.equal(describeKey(C, { notation: 'latin', semitones: 2 }), 'Re mayor');
  assert.equal(describeKey(Am), 'Am');
});

test('la vista en grados no cambia al transponer y conserva el acorde real accesible', () => {
  const sheet = '[Verse]\n[G]Hola [D]mundo [Em]otra [C]vez';
  const html = ChordProParser.parseToHtml(sheet, { notation: 'degrees', key: { tonic: 7, mode: 'major' } });
  const shown = [...html.matchAll(/>([^<>]+)<\/button>/g)].map(m => m[1]);
  assert.deepEqual(shown, ['I', 'V', 'vi', 'IV']);
  assert.match(html, /aria-label="Ver acorde Em \(vi\)"/);
  const moved = ChordProParser.parseToHtml(sheet, { notation: 'degrees', semitones: 3, key: { tonic: 7, mode: 'major' } });
  assert.deepEqual([...moved.matchAll(/>([^<>]+)<\/button>/g)].map(m => m[1]), ['I', 'V', 'vi', 'IV']);
  // Sol subido tres semitonos es Si♭, no La♯.
  assert.match(moved, /data-chord="Bb"/);
});
