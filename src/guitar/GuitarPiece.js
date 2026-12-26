/**
 * @file GuitarPiece.js
 * @description Una pieza para aprender a la guitarra: su tablatura, nota a nota, con cuerda y traste.
 * Sale de `song.guitarPiece` (`{ tempo, beatsPerBar, capo, tab }`), donde `tab` es tablatura ASCII de
 * seis líneas (e B G D A E). Cada columna es un paso; los números son trastes y `h`, `p`, `/`, `\`, `b`
 * entre números se conservan como técnica de la nota que sigue. Funciones puras.
 */

/** Cuerdas al aire, de la primera (e) a la sexta (E), en MIDI. */
export const OPEN_STRINGS = [64, 59, 55, 50, 45, 40];
export const STRING_NAMES = ['e', 'B', 'G', 'D', 'A', 'E'];

/**
 * Lee una tablatura ASCII. Acepta sistemas de seis líneas seguidos (con o sin letra de cuerda y con
 * barras de compás); las líneas que no son de tablatura se ignoran.
 * @returns {Array<{step: number, string: number, fret: number, technique: string}>}
 *   `string` 1..6 (1 = e), `step` columna dentro de su sistema sumada a los anteriores.
 */
export function readTab(text) {
  const lines = String(text || '').split(/\r?\n/);
  const notes = []; let stepBase = 0; let system = [];
  const flush = () => {
    if (system.length !== 6) { system = []; return; }
    const width = Math.max(...system.map(line => line.length));
    system.forEach((line, row) => {
      for (const match of line.matchAll(/(\d{1,2})/g)) {
        const before = line[match.index - 1] || '';
        notes.push({ step: stepBase + match.index, string: row + 1, fret: Number(match[1]),
          technique: 'hp/\\b~'.includes(before) ? before : '' });
      }
    });
    stepBase += width + 1; system = [];
  };
  for (const raw of lines) {
    const line = raw.replace(/^\s*[eEBGDA]\s*\|/, '').replace(/\|\s*$/, '');
    if (/^[-0-9xXhp/\\b~| ]+$/.test(line) && line.includes('-')) system.push(line);
    else flush();
    if (system.length === 6) flush();
  }
  flush();
  return notes.sort((a, b) => a.step - b.step || a.string - b.string);
}

/**
 * La versión nota a nota que trae una canción guardada, lista para aprenderla.
 * @param {object} song una canción guardada con `guitarPiece`
 */
export function fromTab(song) {
  const spec = song?.guitarPiece;
  const tab = typeof spec === 'string' ? spec : spec?.tab;
  const found = readTab(tab);
  if (!found.length) throw new Error('Esta canción no trae tablatura de guitarra.');
  const tempo = Number(spec?.tempo) > 0 ? Number(spec.tempo) : 90;
  const capo = Number(spec?.capo) > 0 ? Math.round(Number(spec.capo)) : 0;
  const beat = 60 / tempo;
  // Cada columna de la tablatura es medio pulso: dos columnas por negra.
  const notes = found.map((note, id) => ({ id, at: note.step * beat / 2, length: beat / 2,
    midi: OPEN_STRINGS[note.string - 1] + note.fret + capo,
    string: note.string, fret: note.fret, technique: note.technique }));
  const steps = [];
  for (const note of notes) {
    const last = steps[steps.length - 1];
    if (last && Math.abs(last.at - note.at) < .001) last.notes.push(note);
    else steps.push({ at: note.at, notes: [note] });
  }
  return { id: `tab:${song.id ?? `${song.title}|${song.artist || ''}`}`, title: song.title,
    artist: song.artist || '', tempo, capo, beatsPerBar: spec?.beatsPerBar || null,
    notes, steps, length: Math.max(...notes.map(note => note.at + note.length)),
    sourceUrl: song.sourceUrl || null };
}
