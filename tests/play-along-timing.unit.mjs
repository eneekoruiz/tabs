// El Play Along debe ir al ritmo de la grabación en todo el catálogo, no solo en las
// canciones que alguien ha probado a mano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlayAlong, suggestPattern, parseMeter, countSyllables } from '../src/playalong/PlayAlongModel.js';
import { measureTiming, toTiming } from '../src/playalong/RecordingTiming.js';
import { LYRICS_MATCH, PLAYALONG_TIMING, timingFor, timingKey } from '../src/data/catalog/PlayAlongTiming.js';
import { ACOUSTIC_CATALOG } from '../src/data/catalog/AcousticCatalog.js';
import { POP_CATALOG } from '../src/data/catalog/PopCatalog.js';
import { ROCK_CATALOG } from '../src/data/catalog/RockCatalog.js';
import { PUBLIC_DOMAIN_CATALOG } from '../src/data/catalog/PublicDomainCatalog.js';

const catalog = [];
for (const song of [...ACOUSTIC_CATALOG, ...POP_CATALOG, ...ROCK_CATALOG, ...PUBLIC_DOMAIN_CATALOG]) {
  if (song?.lyricsChords && !catalog.some(s => timingKey(s) === timingKey(song))) catalog.push(song);
}

// Canciones sin letra sincronizada utilizable en LRCLIB (o con la hoja demasiado corta
// para medirla). Una canción nueva tiene que pasar por scripts/playalong-timing.mjs o
// justificar aquí por qué no.
const WITHOUT_RECORDING = new Set([
  'arroz con leche|tradicional', 'clementine|tradicional', 'dangerous woman|ariana grande',
  'down in the valley|tradicional', 'dust in the wind|kansas', 'la flaca|jarabe de palo',
  'ode an die freude himno de la alegria|tradicional', 'side to side|ariana grande',
  'soldadito marinero|fito fitipaldis', 'standby|extremoduro', 'wish you were here|pink floyd',
  'yellow|coldplay',
]);

test('every catalog song is timed against its recording, or listed with a reason', () => {
  const missing = catalog.filter(song => !PLAYALONG_TIMING[timingKey(song)] && !WITHOUT_RECORDING.has(timingKey(song)));
  assert.deepEqual(missing.map(timingKey), [], 'ejecuta node scripts/playalong-timing.mjs');
  for (const key of WITHOUT_RECORDING) assert.ok(!PLAYALONG_TIMING[key], `${key} ya tiene medida: sácala de la lista`);
  assert.ok(Object.keys(PLAYALONG_TIMING).length >= 50);
});

test('timing data matches the current sheets (re-run the script after editing a sheet)', () => {
  for (const [key, entry] of Object.entries(PLAYALONG_TIMING)) {
    const song = catalog.find(s => timingKey(s) === key);
    assert.ok(song, `${key}: la canción ya no está en el catálogo`);
    const lines = buildPlayAlong(song).lyricLines.length;
    assert.equal(entry.lineCount, lines, `${key}: la hoja ha cambiado; vuelve a medirla`);
    assert.equal(entry.lines.length, lines);
  }
});

test('each measured line lasts what it lasts on the record (to the nearest bar)', () => {
  const offenders = [];
  for (const song of catalog) {
    const timing = timingFor(song);
    if (!timing) continue;
    const m = buildPlayAlong(song, { timing });
    const scale = m.tempo / timing.tempo;
    m.lyricLines.forEach((line, i) => {
      const measured = timing.lineBeats[i];
      if (!(measured > 0)) return;
      const beats = (line.endBar - line.startBar) * m.meter.beatsPerBar;
      const target = measured * scale;
      const minimum = Math.ceil(line.chords / m.meter.beatsPerBar) * m.meter.beatsPerBar;
      if (Math.abs(beats - target) > m.meter.beatsPerBar / 2 + 0.01 && beats !== minimum) offenders.push(`${song.title} · línea ${i + 1}: ${beats} pulsos, disco ${target}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test('the whole song keeps the pace of the recording', () => {
  for (const song of catalog) {
    const timing = timingFor(song);
    if (!timing) continue;
    const m = buildPlayAlong(song, { timing });
    let model = 0, real = 0;
    m.lyricLines.forEach((line, i) => {
      if (!(timing.lineBeats[i] > 0)) return;
      model += (line.endBar - line.startBar) * m.meter.beatsPerBar;
      real += timing.lineBeats[i] * (m.tempo / timing.tempo);
    });
    if (!real) continue;
    const ratio = model / real;
    assert.ok(ratio > 0.85 && ratio < 1.18, `${song.title}: ${ratio.toFixed(2)}× el ritmo del disco`);
  }
});

test('Blackbird: the first line takes about as long as on the record (4.5 s, not 7.7 s)', () => {
  const song = catalog.find(s => s.title === 'Blackbird');
  const m = buildPlayAlong(song, { timing: timingFor(song) });
  const first = m.lyricLines[0];
  const seconds = (first.endBar - first.startBar) * m.meter.cellsPerBar * m.cellSeconds;
  assert.ok(seconds < 5.5, `${seconds.toFixed(2)} s`);
});

test('changing the tempo by hand keeps each line as long as on the record', () => {
  const song = catalog.find(s => s.title === 'Let It Be');
  const timing = timingFor(song);
  const lineSeconds = m => m.lyricLines.map(l => (l.endBar - l.startBar) * m.meter.cellsPerBar * m.cellSeconds);
  const original = lineSeconds(buildPlayAlong(song, { timing }));
  const marked = lineSeconds(buildPlayAlong({ ...song, tempo: Math.round(song.tempo * 1.25) }, { timing }));
  const bar = 60 / song.tempo * parseMeter(song.timeSignature).beatsPerBar;
  original.forEach((s, i) => assert.ok(Math.abs(s - marked[i]) <= bar * 0.75, `línea ${i + 1}: ${s.toFixed(1)} s → ${marked[i].toFixed(1)} s`));
});

test('compound meters: a tempo counted in eighths is read as dotted quarters', () => {
  const m = buildPlayAlong({ lyricsChords: '[Em]So close no matter [D]how far', tempo: 142, timeSignature: '6/8' });
  assert.equal(m.tempo, 47);
  assert.equal(m.tempoSource, 'sheet-eighths');
  assert.equal(buildPlayAlong({ lyricsChords: '[C]hola', tempo: 63, timeSignature: '12/8' }).tempo, 63);
});

test('without measurements a line lasts what it takes to sing it', () => {
  const short = buildPlayAlong({ lyricsChords: '[G]Hey [C]you', tempo: 100 });
  const long = buildPlayAlong({ lyricsChords: '[G]When I find myself in times of trouble mother Mary [C]comes to me speaking words of wisdom', tempo: 100 });
  assert.equal(short.bars.length, 1);
  assert.ok(long.bars.length >= 4, `${long.bars.length} compases`);
  // Cambios de pulso: cuatro acordes de paso caben en un compás de 4/4.
  const walk = buildPlayAlong({ lyricsChords: '[D]All [C#dim]your [C]life [Cm]', tempo: 94 });
  assert.equal(walk.bars.length, 1);
  assert.deepEqual(walk.bars[0].slots.map(s => s.chord), ['D', 'C#dim', 'C', 'Cm']);
});

test('syllable counting works for English and Spanish', () => {
  assert.equal(countSyllables('time to come home', true), 4);
  assert.equal(countSyllables('esta noche te quiero'), 7);
  assert.equal(countSyllables('a gain'), 2);
});

test('the opening pattern fits the song: no sparse waltz at slow tempos, picking when declared', () => {
  assert.notEqual(suggestPattern(parseMeter('3/4'), 94, {}).id, 'waltz');
  assert.equal(suggestPattern(parseMeter('3/4'), 160, {}).id, 'waltz');
  assert.equal(suggestPattern(parseMeter('3/4'), 94, { feel: 'pick' }).id, 'pick');
  assert.equal(suggestPattern(parseMeter('4/4'), 100, { strumPattern: 'drive' }).id, 'drive');
});

test('measuring a synced recording at runtime (imported songs)', () => {
  const song = { title: 'Prueba', artist: 'Nadie', tempo: 90, lyricsChords: [
    '[G]one two three four five six', '[C]seven eight nine ten eleven twelve',
    '[D]thirteen fourteen fifteen sixteen', '[G]seventeen eighteen nineteen twenty', '[C]the end of the song',
  ].join('\n') };
  const synced = ['[00:01.00]one two three four five six', '[00:05.00]seven eight nine ten eleven twelve',
    '[00:09.00]thirteen fourteen fifteen sixteen', '[00:13.00]seventeen eighteen nineteen twenty', '[00:17.00]the end of the song', '[00:21.00]bye bye'].join('\n');
  const timing = toTiming(measureTiming(song, { synced, duration: 25 }));
  assert.ok(timing, 'debe medir');
  assert.equal(timing.lineCount, 5);
  // 4 s por línea a 90 BPM = 6 pulsos.
  for (const beats of timing.lineBeats.slice(0, 4)) assert.ok(Math.abs(beats - 6) <= 1, `${beats}`);
  const m = buildPlayAlong(song, { timing });
  assert.equal(m.timed, true);
});

test('no sheet carries lyrics that are not from the song', () => {
  const wrong = catalog.filter(song => !/tradicional/i.test(song.artist))
    .map(song => [timingKey(song), LYRICS_MATCH[timingKey(song)]])
    .filter(([, match]) => match !== undefined && match < 80);
  assert.deepEqual(wrong, [], 'versos inventados o de otra canción');
});
