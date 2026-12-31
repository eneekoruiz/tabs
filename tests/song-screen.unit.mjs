// La lógica de la pantalla de canción que se puede comprobar sin navegador.
import assert from 'node:assert/strict';
import test from 'node:test';
import { KIND, Library, ZERO } from '../src/data/Library.js';
import { SongSearch } from '../src/data/SongSearch.js';
import { chordsNotice } from '../src/ui/lyrics/SheetNotes.js';
import { parseVoiceCommand } from '../src/ai/HandsFreeController.js';
import { suggestCapo } from '../src/tools/chord/CapoAdvisor.js';
import { chordNoteNames } from '../src/tools/chord/ChordTheory.js';
import { ChordProParser } from '../src/ui/lyrics/ChordProParser.js';
import { SCROLL_RATES, formatRate, nearestRate } from '../src/ui/lyrics/SongAutoScroller.js';
import { cleanMessage, readingTime } from '../src/ui/Toast.js';

// El registro de práctica escucha a la página desde que se carga.
const store = new Map();
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) };
globalThis.document = { hidden: false, addEventListener() {} };
globalThis.addEventListener = () => {};
const { formatMinutes, fromVersion1, streaksOf } = await import('../src/data/PracticeTrackerService.js');

const text = html => html.replace(/<h2[^>]*>|<\/div>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').replace(/ +/g, ' ').trim();
const chords = html => [...html.matchAll(/data-chord="([^"]+)"/g)].map(match => match[1]);

test('un acorde en mitad de una palabra no la parte', () => {
  const html = ChordProParser.parseToHtml('[G]Black[Am]bird singing');
  assert.deepEqual(chords(html), ['G', 'Am']);
  assert.match(html, /class="lyrics-joined"/);
  const joined = html.slice(html.indexOf('lyrics-joined'));
  assert.equal(text(ChordProParser.parseToHtml('Black[Am]bird singing', { hideChords: true })), 'Blackbird singing');
  assert.ok(joined.indexOf('Black') < joined.indexOf('bird'));
});

test('un título de sección no se confunde con un acorde solo en su línea', () => {
  const html = ChordProParser.parseToHtml('[Chorus]\n[Am]\n[C]Hola');
  assert.equal((html.match(/<h2/g) || []).length, 1);
  assert.deepEqual(chords(html), ['Am', 'C']);
  assert.match(html, /is-chords/);
});

test('un comentario de la hoja se lee como una nota, sin sus llaves ni HTML', () => {
  const html = ChordProParser.parseToHtml('{comment:Todavía sin <b>acordes</b>}\n[C]Hola');
  assert.match(html, /class="lyrics-comment">Todavía sin &lt;b&gt;/); assert.doesNotMatch(html, /\{comment/); assert.deepEqual(chords(html), ['C']);
});

test('la letra se enseña como texto y nunca como HTML', () => {
  const html = ChordProParser.parseToHtml('[C]<img src=x onerror=alert(1)> [G]"hola"');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

test('sin acordes, una introducción sigue avisando de que ahí no se canta', () => {
  const html = ChordProParser.parseToHtml('[Intro]\n[C] [G] [Am]\n\n[Verse]\n[C]Primera [G]frase', { hideChords: true });
  assert.equal(chords(html).length, 0);
  assert.match(html, /Intro · instrumental/);
  assert.match(text(html), /Primera frase/);
});

test('transponer mueve la raíz y el bajo y conserva la extensión', () => {
  assert.equal(ChordProParser.transposeChord('F#m7/C#', 1), 'Gm7/D');
  assert.equal(ChordProParser.transposeChord('G', 0, 3), 'E');
  assert.equal(ChordProParser.transposeChord('Bbmaj7', 12), 'Bbmaj7');
});

test('las notas de un acorde llevan el nombre que les toca', () => {
  const notes = chord => chordNoteNames(chord).join(' ');
  assert.equal(notes('Cm'), 'C Eb G');       // no D#
  assert.equal(notes('F#7'), 'F# A# C# E');  // no Bb
  assert.equal(notes('Abmaj7'), 'Ab C Eb G');
  assert.equal(notes('F#m7b5'), 'F# A C E');
  assert.equal(notes('G/B'), 'B G D');       // el bajo, primero
});

test('la cejilla que se propone deja posiciones abiertas y calla si no compensa', () => {
  assert.deepEqual(suggestCapo(['Bb', 'Eb', 'F', 'Gm'])?.shapes, ['G', 'C', 'D', 'Em']);
  assert.equal(suggestCapo(['G', 'C', 'D', 'Em']), null);
  assert.equal(suggestCapo(['Bb', 'F'], { instrument: 'piano' }), null);
  assert.equal(suggestCapo(['A', 'D', 'E'], { current: 4 })?.fret, 0);
});

test('la voz solo obedece órdenes completas, no versos que las contienen', () => {
  const orders = { 'Para.': 'pause', 'oye, más rápido por favor': 'faster', 'Toca': 'play', 'sube el tono': 'up', 'al principio': 'top', 'siguiente canción': 'next', 'quita el metrónomo': 'metronome' };
  for (const [said, command] of Object.entries(orders)) assert.equal(parseVoiceCommand(said), command, said);
  for (const verse of ['para siempre te querré', 'toca madera', 'no me sigue nadie', 'la siguiente vez que me veas', '', null]) assert.equal(parseVoiceCommand(verse), null, String(verse));
});

test('un aviso dura lo que cuesta leerlo', () => {
  assert.equal(readingTime('Listo'), 2600);
  assert.ok(readingTime('Listo', { hasAction: true }) >= 5000);
  assert.ok(readingTime('x'.repeat(60), { type: 'error' }) > readingTime('x'.repeat(60)));
  assert.equal(readingTime('x'.repeat(900)), 10000);
  assert.equal(cleanMessage('🎸 ✅ 7 canciones guardadas'), '7 canciones guardadas');
  assert.equal(cleanMessage('432 Hz'), '432 Hz');
});

test('las velocidades del scroll incluyen 1× y se escriben con coma', () => {
  assert.ok(SCROLL_RATES.includes(1));
  assert.deepEqual([...SCROLL_RATES].sort((a, b) => a - b), SCROLL_RATES);
  assert.equal(formatRate(1.25), '1,25×');
  assert.equal(nearestRate(1.07), 1.1);
  assert.equal(nearestRate(99), 5);
  assert.equal(nearestRate(Number.NaN), 1);
});

test('la racha cuenta días seguidos y no se pierde por no haber tocado todavía hoy', () => {
  const days = Object.fromEntries(['2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-01-10'].map(day => [day, 600]));
  assert.deepEqual(streaksOf(days, '2026-03-01'), { current: 4, best: 4 }); // cruza de mes
  assert.deepEqual(streaksOf(days, '2026-03-02'), { current: 4, best: 4 });
  assert.deepEqual(streaksOf(days, '2026-03-03'), { current: 0, best: 4 });
  assert.deepEqual(streaksOf({}, '2026-03-01'), { current: 0, best: 0 });
});

test('de la práctica antigua se conserva lo tocado y se quita lo que venía inventado', () => {
  const practice = fromVersion1({
    stats: { lastPracticeDate: '2026-05-04', songsPracticed: { Blackbird: { artist: 'The Beatles', totalMinutes: 52 }, Wonderwall: { artist: 'Oasis', totalMinutes: 68 }, Imagine: { artist: 'John Lennon', totalMinutes: 2 } } },
    sessions: [{ date: '2026-05-03', song: 'Práctica diaria', minutes: 30 }, { date: '2026-05-04', song: 'Práctica diaria', minutes: 40 }, { date: '2026-05-05', song: 'Blackbird', minutes: 7 }, { date: 'ayer', minutes: 9 }],
  });
  assert.deepEqual(practice.days, { '2026-05-04': 15 * 60, '2026-05-05': 7 * 60 });
  assert.deepEqual(Object.values(practice.songs).map(({ title, seconds }) => [title, seconds]), [['Blackbird', 420]]);
  assert.equal(formatMinutes(80), '1 h 20 min');
  assert.equal(formatMinutes(60), '1 h');
});

test('una canción de la que solo hay letra lo dice y enseña por dónde seguir', () => {
  const song = { catalogOriginId: 'catalog_x', title: 'La misma', artist: 'Una', kind: KIND.lyrics };
  const notice = chordsNotice(song, { title: 'La misma', artist: 'Otra <b>' });
  assert.match(notice, /solo tengo la letra/);
  assert.match(notice, /data-same-title>la de Otra &lt;b&gt;</);
  assert.match(notice, /data-add-chords/);
  assert.doesNotMatch(chordsNotice(song, null), /data-same-title/);
  assert.equal(chordsNotice({ ...song, kind: KIND.lyrics | KIND.chords }, null), '', 'con acordes no hace falta decir nada');
  assert.equal(chordsNotice({ ...song, catalogOriginId: null }, null), '', 'de las propias no se dice nada');
});

test('la canción que se ofrece con acordes se llama igual, los trae y es la más conocida', async () => {
  const rows = [['Otra', 'Igual', KIND.lyrics, 90], ['Una', 'Igual', KIND.chords, 20], ['Tres', '¡Igual!', KIND.chords, 70], ['Uno', 'Igual que ayer', KIND.chords, 99]];
  const column = read => rows.map(row => String.fromCharCode(ZERO + read(row))).join('');
  const index = {
    artists: rows.map(([artist]) => artist), counts: rows.map(() => 1), titles: rows.map(([, title]) => title).join('\n'), chords: rows.map(([, , kind]) => (kind & KIND.chords ? 'C G' : '')).join('\n'),
    genres: [''], keys: [''], meters: [''], columns: { genre: column(() => 0), key: column(() => 0), levels: column(() => 0), kind: column(([, , kind]) => kind), tempo: column(() => 0), meter: column(() => 0), popularity: column(([, , , fame]) => fame), marks: column(() => 0) },
  };
  const search = await new SongSearch({ catalogue: new Library({ read: async () => index }), store: { getAllSongsMetadata: async () => [] } }).open();
  assert.equal(search.sameTitleWithChords({ title: 'Igual' }).artist, 'Tres');
  assert.equal(search.sameTitleWithChords({ title: 'Ninguna' }), null);
});
