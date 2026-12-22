// La banda que acompaña al cantar: la entrada, lo que toca cada músico, el reloj y las tres bases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildPlayAlong } from '../src/playalong/PlayAlongModel.js';
import { arrangeBand, chordChanges, songShape } from '../src/audio/band/BandArranger.js';
import { bandModel, bandTimeline, withEntry } from '../src/audio/band/BandSong.js';
import { BAND_STYLES, STYLE_IDS, suggestStyle } from '../src/audio/band/BandStyles.js';
import { BandPlayer } from '../src/audio/band/BandPlayer.js';
import { KaraokeBackingEngine } from '../src/audio/KaraokeBackingEngine.js';
import { fakeRoom, freezeTimers, memoryStore, serveFiles } from './helpers/fake-audio.mjs';

serveFiles();
const read = name => JSON.parse(fs.readFileSync(new URL(`../assets/band/${name}`, import.meta.url), 'utf8'));
const patterns = read('patterns.json'); const kit = read('kit.json');
const VERSE = ['[C]Uno dos tres [G]cuatro cinco', '[Am]seis siete ocho [F]nueve diez', '[C]once doce trece [G]catorce', '[F]quince dieciseis [C]fin'];
const song = (extra = {}) => ({ title: 'Prueba', artist: 'Nadie', tempo: 120, lyricsChords: ['[Estrofa]', ...VERSE, '[Estribillo]', ...VERSE, '[Estrofa]', ...VERSE, '[Estribillo]', ...VERSE].join('\n'), ...extra });

// ── Entrada y tiempos ────────────────────────────────────────────────────────
test('a sheet that starts singing gets an entry with its own first chords', () => {
  const plain = buildPlayAlong(song()); const model = withEntry(plain);
  assert.equal(plain.lyricLines[0].startBar, 0);
  assert.equal(model.entryBars, 4, '2 s por compás: hacen falta cuatro para coger el tono');
  assert.equal(model.bars.length, plain.bars.length + 4);
  assert.ok(model.bars.every((bar, i) => bar.index === i));
  const names = bars => bars.map(b => b.slots.map(s => s.chord).join(' ')).join(' | ');
  assert.equal(names(model.bars.slice(0, 4)), names(plain.bars.slice(0, 4)));
  assert.ok(model.bars.slice(0, 4).every(b => !b.lyrics.length), 'la entrada no lleva letra');
  assert.equal(model.sections[0].label, 'Intro');
  assert.equal(model.sections.at(-1).endBar, model.bars.length);
  assert.equal(model.lyricLines[0].startBar, 4);
  assert.equal(plain.lyricLines[0].startBar, 0, 'la hoja original no se toca');
});

test('a sheet with its own introduction is left alone', () => {
  const model = withEntry(buildPlayAlong(song({ lyricsChords: `[Intro]\n[C] [G] [Am] [F]\n${song().lyricsChords}` })));
  assert.equal(model.entryBars, 0);
  assert.equal(model.sections[0].label, 'Intro');
  assert.equal(model.lyricLines[0].startBar, model.sections[0].endBar);
});

test('every line starts on its bar, and the chords fill the whole song', () => {
  for (const extra of [{}, { timeSignature: '3/4' }, { timeSignature: '6/8', tempo: 60 }, { tempo: undefined }]) {
    const model = bandModel(song(extra)); const line = bandTimeline(model); const bar = 60000 / model.tempo * model.meter.beatsPerBar;
    assert.ok(line.lyricLines[0].startTime >= 4500 - 1, `da tiempo a entrar: ${line.lyricLines[0].startTime}`);
    line.lyricLines.forEach((l, i) => { assert.ok(Math.abs(l.startTime / bar - Math.round(l.startTime / bar)) < 1e-6); if (i) assert.ok(l.startTime >= line.lyricLines[i - 1].startTime + line.lyricLines[i - 1].duration - 1e-6); });
    line.chords.forEach((c, i) => { assert.ok(c.duration > 0); if (i) assert.ok(Math.abs(c.time - line.chords[i - 1].time - line.chords[i - 1].duration) < 1e-6); });
    const last = line.chords.at(-1);
    assert.ok(Math.abs(last.time + last.duration - line.durationMs) < 1e-6);
  }
});

test('a sheet without chords has no band', () => {
  assert.equal(bandModel({ title: 'A', artist: 'B', lyricsChords: 'Solo letra\nsin acordes' }), null);
});

// ── Arreglo ──────────────────────────────────────────────────────────────────
const RANGE = { steel: [36, 92], strat: [36, 92], crunch: [30, 84], nylon: [36, 90], ukulele: [52, 92], bass: [23, 60], bassrock: [23, 60], piano: [21, 108], strings: [36, 96], organ: [36, 96] };
test('every style writes playable notes in every meter', () => {
  for (const timeSignature of ['4/4', '3/4', '6/8', '2/4', '12/8', '5/4']) for (const style of STYLE_IDS) for (const tempo of [54, 96, 168]) {
    const model = bandModel(song({ timeSignature, tempo })); const score = arrangeBand(model, patterns, { style, song: song() }); const where = `${style} ${timeSignature} a ${tempo}`;
    const end = model.bars.length * model.meter.beatsPerBar;
    assert.equal(score.style, style); assert.equal(score.beats, end);
    assert.ok(score.events.length > model.bars.length, `${where}: casi no toca nada`);
    let before = -Infinity;
    for (const e of score.events) {
      assert.ok(e.t >= before - 1e-9, `${where}: notas desordenadas`); before = e.t;
      assert.ok(e.t > -.2 && e.t <= end + 1e-6, `${where}: nota fuera de la canción en ${e.t}`);
      assert.ok(Number.isFinite(e.d) && Math.abs(e.d) < .25, `${where}: retraso ${e.d}`);
      assert.ok(e.v > 0 && e.v <= 127, `${where}: fuerza ${e.v}`);
      assert.ok(kit.instruments[e.inst], `${where}: no hay grabación de ${e.inst}`);
      assert.ok(score.instruments.includes(e.inst));
      if (e.p !== undefined) assert.ok(kit.instruments[e.inst].hits[e.p]?.length, `${where}: falta la pieza ${e.p}`);
      else { const [low, high] = RANGE[e.inst]; assert.ok(e.n >= low && e.n <= high, `${where}: ${e.inst} toca la nota ${e.n}`); assert.ok(e.len === undefined || e.len > 0, `${where}: duración ${e.len}`); }
    }
  }
});

test('the bass plays the chord that is sounding', () => {
  const model = bandModel(song()); const changes = chordChanges(model);
  const score = arrangeBand(model, patterns, { style: 'pop', song: song() });
  const beatOne = score.events.filter(e => e.inst.startsWith('bass') && Math.abs(e.t / 4 - Math.round(e.t / 4)) < .03);
  assert.ok(beatOne.length > 20);
  for (const e of beatOne) { const chord = changes.find(c => e.t >= c.from - .15 && e.t < c.to - .15) || changes.at(-1); assert.equal(((e.n % 12) + 12) % 12, chord.spec.bassPc ?? chord.spec.rootPc, `compás ${e.t / 4}: ${chord.chord}`); }
});

test('the same song always sounds the same, and no two bars are identical', () => {
  const model = bandModel(song()); const write = () => JSON.stringify(arrangeBand(model, patterns, { style: 'poprock', song: song() }).events);
  assert.equal(write(), write());
  const { events } = arrangeBand(model, patterns, { style: 'poprock', song: song() });
  const bar = i => JSON.stringify(events.filter(e => e.inst === 'steel' && e.t >= i * 4 && e.t < i * 4 + 4).map(e => [(e.t - i * 4).toFixed(3), e.v]));
  const strums = [8, 9, 10, 11, 12, 13].map(bar);
  assert.equal(new Set(strums).size, strums.length);
});

test('the chorus is played with more band than the verse, labelled or not', () => {
  const labelled = songShape(bandModel(song()));
  assert.deepEqual(labelled.map(p => p.role), ['intro', 'verse', 'chorus', 'verse', 'chorus']);
  const energy = role => Math.max(...labelled.filter(p => p.role === role).map(p => p.energy));
  assert.ok(energy('chorus') > energy('verse') + .2 && energy('verse') > energy('intro'));
  // Sin etiquetas, el estribillo es la letra que se repite.
  const other = ['[C]nada que ver con [G]lo de antes', '[Am]otra cosa muy [F]distinta aqui', '[C]y una mas para [G]rellenar bien', '[F]que esto no se [C]repite nunca'];
  const bare = songShape(bandModel(song({ lyricsChords: [...other, ...VERSE, ...other.map(l => l.replace('nada', 'poco').replace('otra', 'esa').replace('mas', 'menos').replace('nunca', 'jamas').replace('esto', 'eso')), ...VERSE].join('\n') })));
  assert.deepEqual(bare.map(p => p.role), ['intro', 'verse', 'chorus', 'verse', 'chorus']);
});

test('every style names its musicians and every known artist points to a real style', () => {
  for (const [id, style] of Object.entries(BAND_STYLES)) { assert.ok(style.label && style.hint, id); assert.ok(kit.instruments[style.kit]); }
  assert.equal(suggestStyle({ title: 'Let It Be', artist: 'The Beatles' }), 'balada');
  assert.equal(suggestStyle({ title: 'Otra', artist: 'Bob Marley' }), 'reggae');
  assert.equal(suggestStyle({ title: 'X', artist: 'Nadie', bandStyle: 'funk' }), 'funk');
  assert.ok(STYLE_IDS.includes(suggestStyle({ title: 'X', artist: 'Nadie', tempo: 70 })));
});

// ── Reproductor ──────────────────────────────────────────────────────────────
async function band(t, { style = 'pop', gate = null, extra = {}, hooks = {} } = {}) {
  freezeTimers(t);
  const room = fakeRoom({ gate }); const player = new BandPlayer({ ...hooks, openRoom: () => room });
  await player.load(bandModel(song(extra)), { song: song(extra), style });
  t.after(() => player.destroy());
  return { player, room, ctx: room.context, go: async seconds => { room.context.currentTime = seconds; player.schedule(); } };
}

test('the band plays ahead of the clock and a late timer does not play the missed notes in a burst', async t => {
  const { player, ctx, go } = await band(t);
  assert.equal(await player.play(), true);
  for (let s = 0; s <= 6; s += .06) await go(s);
  assert.ok(ctx.starts.length > 40);
  ctx.starts.length = 0;
  await go(20);
  assert.ok(ctx.starts.length > 0 && ctx.starts.length < 40);
  assert.ok(ctx.starts.every(s => s.at >= 20 - 1e-9), 'nada se apunta en el pasado');
  assert.ok(Math.abs(player.position - (20 - .08) * 2) < 1e-6, 'sigue por donde va el reloj');
});

test('position is what is heard: headphones latency included, and pausing stays there', async t => {
  const { player, ctx, go } = await band(t);
  await player.play(); await go(5.08);
  assert.ok(Math.abs(player.position - 10) < 1e-9);
  ctx.outputLatency = .2;
  assert.ok(Math.abs(player.position - 9.6) < 1e-9);
  player.pause(); ctx.currentTime = 60;
  assert.ok(Math.abs(player.position - 9.6) < 1e-9);
  ctx.outputLatency = 0;
  await player.play(); ctx.currentTime = 61.08;
  assert.ok(Math.abs(player.position - 11.6) < 1e-9);
});

test('changing speed or key keeps the place in the song and leaves the drums alone', async t => {
  const { player, ctx, go } = await band(t);
  await player.play(); await go(8.08);
  player.setRate(.5);
  assert.ok(Math.abs(player.position - 16) < .2);
  await go(10.08);
  assert.ok(Math.abs(player.position - 18) < .2, `a la mitad de velocidad: ${player.position}`);
  const before = await notesOf(player, ctx, go, 10.2);
  player.setTranspose(3);
  assert.equal(player.playing, true);
  const after = await notesOf(player, ctx, go, 10.6);
  assert.ok(before.drums.every(rate => rate === 1) && after.drums.every(rate => rate === 1));
  assert.equal(player.shift({ n: 60 }), 3); assert.equal(player.shift({ p: 'kick' }), 0);
  player.setTranspose(9); assert.equal(player.shift({ n: 60 }), -3, 'nueve arriba es tres abajo: ningún instrumento se va de su sitio');
  player.setTranspose(-7); assert.equal(player.shift({ n: 60 }), 5);
});
async function notesOf(player, ctx, go, from) {
  ctx.starts.length = 0; for (let s = from; s < from + .35; s += .06) await go(s);
  return { drums: ctx.starts.filter(s => s.tag.startsWith('studio/') || s.tag.startsWith('rock/')).map(s => s.rate) };
}

test('a call or the lock screen pauses the band where it was heard', async t => {
  let told = 0;
  const { player, ctx, go } = await band(t, { hooks: { onInterrupted: () => { told += 1; } } });
  await player.play(); await go(3.08); ctx.setState('interrupted');
  assert.equal(player.playing, false); assert.equal(told, 1);
  assert.ok(Math.abs(player.position - 6) < 1e-9);
});

test('the sticks count the bar before the music and the position is negative meanwhile', async t => {
  const { player, ctx } = await band(t);
  await player.play({ countIn: true });
  assert.ok(player.position < -3.9 && player.position > -4.3);
  assert.equal(ctx.starts.filter(s => s.tag.endsWith('/stick')).length, 4);
  ctx.currentTime = 2.08; player.schedule();
  assert.ok(Math.abs(player.position) < 1e-9);
});

test('jumping to another part plays that part, and the end tells the screen', async t => {
  let ended = 0;
  const { player, ctx, go } = await band(t, { hooks: { onEnded: () => { ended += 1; } } });
  await player.play(); await go(1);
  ctx.starts.length = 0;
  player.seek(40);
  assert.ok(Math.abs(player.position - 40) < .3);
  assert.ok(ctx.starts.every(s => s.at >= 1));
  player.seek(player.beats - 2); await go(3); assert.equal(ended, 0, 'el acorde final se deja sonar');
  await go(30); assert.equal(ended, 1); assert.equal(player.playing, false); assert.equal(player.position, 0);
});

test('another style comes in only when its instruments are ready', async t => {
  let open; const wait = new Promise(resolve => { open = resolve; }); let blocked = false;
  const { player, go } = await band(t, { gate: () => (blocked ? wait : null) });
  await player.play(); await go(2); blocked = true;
  const change = player.setStyle('rock');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(player.style, 'pop'); assert.equal(player.playing, true, 'la banda de antes sigue tocando');
  open(); assert.equal(await change, true);
  assert.equal(player.style, 'rock'); assert.equal(player.playing, true);
  assert.ok(player.position > 3 && player.position < 5);
});

test('pausing while the instruments load leaves everything quiet', async t => {
  let open; const wait = new Promise(resolve => { open = resolve; });
  const { player, ctx, room } = await band(t, { gate: () => wait });
  const starting = player.play();
  await new Promise(resolve => setTimeout(resolve, 20));
  player.pause(); open();
  assert.equal(await starting, false);
  assert.equal(player.playing, false); assert.equal(ctx.starts.length, 0); assert.equal(room.users.size, 0);
});

// ── Las tres bases ───────────────────────────────────────────────────────────
function studio(t, { record, extra } = {}) {
  freezeTimers(t);
  const room = fakeRoom(); const store = memoryStore(record);
  const engine = new KaraokeBackingEngine({ store, createBand: hooks => new BandPlayer({ ...hooks, openRoom: () => room }) });
  engine.prepareMedia = async blob => ({ url: 'blob:prueba', audio: { currentTime: 0, duration: 200, volume: 1, paused: true, readyState: 4, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; }, removeAttribute() {}, load() {}, blob } });
  t.after(() => engine.destroy());
  return { engine, store, room, ctx: room.context, open: () => engine.loadSong(song(extra)) };
}

test('a song with chords gets the band, and nothing sounds until play', async t => {
  const { engine, ctx, open } = studio(t);
  await open();
  assert.equal(engine.base, 'band'); assert.equal(engine.ready, true); assert.equal(engine.playing, false); assert.equal(ctx.starts.length, 0);
  assert.equal(await engine.play(), true);
  ctx.currentTime = 9.08;
  assert.ok(Math.abs(engine.lyricTimeMs - 9000) < 1e-6);
  assert.equal(engine.lineAt(engine.lyricTimeMs), 0);
  engine.setTempoBpm(60); assert.equal(engine.playbackRate, .5);
  engine.pause(); const at = engine.currentTimeMs; ctx.currentTime = 40; assert.equal(engine.currentTimeMs, at);
});

test('the band keeps the place in the song across tempo changes, pause, seek and the end', async t => {
  const { engine, ctx, open } = studio(t);
  await open(); await engine.play();
  ctx.currentTime = .83; assert.ok(Math.abs(engine.currentTimeMs - 750) < 1e-6);
  engine.setTempoBpm(60); const kept = engine.currentTimeMs; assert.ok(kept > 700 && kept < 900, `al cambiar de velocidad: ${kept}`);
  ctx.currentTime += 1; assert.ok(Math.abs(engine.lyricTimeMs - kept - 500) < 80);
  engine.pause(); const at = engine.currentTimeMs; ctx.currentTime = 10; assert.equal(engine.currentTimeMs, at);
  engine.seek(2500); await engine.play(); ctx.currentTime = 11.08; assert.ok(Math.abs(engine.currentTimeMs - 3000) < 1e-6);
  engine.pause(); engine.seek(engine.durationMs); await engine.play(); assert.ok(engine.currentTimeMs < 1, 'al final se vuelve a empezar');
});

test('a call pauses the singing where it was heard and says so', async t => {
  const { engine, ctx, open } = studio(t); let seen = null; engine.onChange = e => { seen = e.playing; };
  await open(); await engine.play(); ctx.outputLatency = .15; ctx.currentTime = 2.08;
  assert.ok(Math.abs(engine.lyricTimeMs - 1850) < 1e-6, 'la letra sigue a lo que se oye por los auriculares');
  ctx.setState('interrupted');
  assert.equal(engine.playing, false); assert.equal(seen, false); assert.ok(Math.abs(engine.currentTimeMs - 1850) < 1e-6);
});

test('without chords the band says why it cannot play, and the song waits for a recording', async t => {
  const { engine, open } = studio(t, { extra: { lyricsChords: 'Solo letra\nsin acordes' } });
  await open();
  assert.equal(engine.base, 'karaoke'); assert.equal(engine.ready, false);
  assert.match(engine.bases.find(b => b.id === 'band').why, /no tiene acordes/);
  assert.equal(await engine.play(), false);
});

test('a saved recording opens first, changing base keeps the line and the choice is remembered', async t => {
  const record = { blob: new Blob(['x']), name: 'pista.mp3', offsetMs: 1500, tempoBpm: 60, volume: .3 };
  const { engine, store, open } = studio(t, { record });
  await open();
  assert.equal(engine.base, 'karaoke'); assert.equal(engine.ready, true); assert.equal(engine.playbackRate, .5, 'las sesiones de antes guardaban pulsos por minuto');
  const lines = engine.recordingLine.lyricLines;
  engine.seek(lines[2].startTime + 1500 + 200);
  assert.equal(engine.lineAt(engine.lyricTimeMs), 2);
  assert.equal(await engine.setBase('band'), true);
  assert.equal(engine.lineAt(engine.lyricTimeMs), 2, 'sigue en la misma línea');
  assert.equal(engine.lyricTimeMs, engine.bandLine.lyricLines[2].startTime);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(store.read().base, 'band'); assert.equal(store.read().name, 'pista.mp3');
  const again = studio(t, { record: store.read() }); await again.open();
  assert.equal(again.engine.base, 'band'); assert.equal(again.engine.volume, .3); assert.equal(again.engine.playbackRate, .5);
  await again.engine.setBase('karaoke'); assert.equal(again.engine.offsetMs, 1500);
});

test('timings that came with a recording never move the band', async t => {
  const cues = [{ startTime: 1000, duration: 2000, text: 'Uno dos tres' }];
  const { engine, open } = studio(t, { record: { lyricCues: cues } });
  await open();
  assert.equal(engine.base, 'band');
  assert.equal(engine.timeline.lyricLines.length, 16); assert.equal(engine.timeline.lyricLines[0].startTime, 8000);
  await engine.setBase('karaoke'); assert.deepEqual(engine.timeline.lyricLines, cues);
});

test('the key moves the band but never a recording', async t => {
  const { engine, open } = studio(t, { record: { blob: new Blob(['x']), name: 'a' } });
  await open(); engine.setTranspose(-4); assert.equal(engine.effectiveTranspose, 0);
  await engine.setBase('band'); assert.equal(engine.effectiveTranspose, -4); await engine.play(); assert.equal(engine.band.semitones, -4);
  engine.setTranspose(99); assert.equal(engine.transposeSemitones, 12);
});
