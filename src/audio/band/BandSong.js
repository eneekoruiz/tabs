/**
 * @file BandSong.js
 * @description La canción tal como la va a tocar la banda para que alguien la cante: los compases
 * de la hoja con el ritmo de la grabación, una entrada si la hoja empieza cantando, y el momento
 * exacto en que empieza cada línea.
 */
import { ENTRY_SECONDS, hasPlayableChords } from '../../playalong/PlayAlongModel.js';
import { measuredModel } from '../../playalong/SongTiming.js';

const secondsPerBar = model => 60 / model.tempo * model.meter.beatsPerBar;

/**
 * Añade una entrada con los acordes del principio de la letra, como hace cualquier banda, cuando
 * la hoja empieza cantando. Si ya trae introducción, no toca nada.
 */
export function withEntry(model) {
  const first = model.lyricLines[0]?.startBar ?? 0;
  const bar = secondsPerBar(model);
  if (!model.lyricLines.length || first * bar >= ENTRY_SECONDS) return { ...model, entryBars: 0 };
  let extra = 2;
  while ((first + extra) * bar < ENTRY_SECONDS && extra < 8) extra *= 2;
  const source = model.bars.slice(first, first + extra);
  while (source.length < extra) source.push(...source.slice(0, extra - source.length));
  const entry = source.map((b, i) => ({ ...b, index: i, section: 0, lyrics: [], rowStart: i === 0, slots: b.slots.map((slot, k) => ({ ...slot, held: k === 0 && i > 0 && slot.held })) }));
  const bars = [...entry, ...model.bars.map(b => ({ ...b, index: b.index + extra, section: b.section + 1 }))];
  const move = item => ({ ...item, startBar: item.startBar + extra, endBar: item.endBar + extra });
  return {
    ...model, bars, entryBars: extra,
    rows: [entry.map(b => b.index), ...model.rows.map(row => row.map(index => index + extra))],
    lyricLines: model.lyricLines.map(move),
    sections: [{ label: 'Intro', raw: '', startBar: 0, endBar: extra, index: 0 }, ...model.sections.map((s, i) => ({ ...move(s), index: i + 1 }))],
    totalCells: bars.length * model.meter.cellsPerBar,
    durationSeconds: bars.length * bar,
  };
}

/** @returns {object|null} null si la hoja no tiene acordes: la banda no sabría qué tocar. */
export const bandModel = song => (hasPlayableChords(song) ? withEntry(measuredModel(song)) : null);

/** Tiempos de la letra y de los acordes en milisegundos, a la velocidad original. */
export function bandTimeline(model) {
  const { beatsPerBar, cellsPerBar, cellsPerBeat } = model.meter;
  const beatMs = 60000 / model.tempo;
  const at = bar => bar * beatsPerBar * beatMs;
  const chords = [];
  for (const bar of model.bars) for (const slot of bar.slots) {
    const time = (bar.index * cellsPerBar + slot.startCell) / cellsPerBeat * beatMs;
    const duration = (slot.endCell - slot.startCell) / cellsPerBeat * beatMs;
    const last = chords.at(-1);
    if (last && slot.held && last.chord === slot.chord) last.duration += duration;
    else chords.push({ time, duration, chord: slot.chord });
  }
  // Cuándo empieza cada palabra: con eso se enciende la letra a la vez que la banda llega a ella.
  const wordsOf = ({ startBar, endBar }) => model.bars.slice(startBar, endBar).flatMap(({ index, lyrics }) => lyrics.flatMap(({ cell, span, text }) => text.split(' ').map((word, i, all) => ({ text: word, time: (index * cellsPerBar + cell + span * i / all.length) / cellsPerBeat * beatMs }))));
  return {
    beatMs, beatsPerBar, chords,
    lyricLines: model.lyricLines.map(line => ({ startTime: at(line.startBar), duration: at(line.endBar - line.startBar), text: line.text, words: wordsOf(line) })),
    durationMs: at(model.bars.length), timingIsEstimated: !model.timed,
  };
}
