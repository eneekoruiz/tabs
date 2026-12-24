/**
 * @file ReceiveFiles.js
 * @description Los archivos que llegan de fuera, elegidos o soltados encima de la app: las partituras se guardan
 * y una letra se abre para revisarla antes.
 */
import { events } from '../../core/EventBus.js';
import { importScores, isScoreFile } from '../../score/ScoreFiles.js';
import { showSong } from '../OpenSong.js';
import { toast } from '../Toast.js';

export const TEXT_FILES = ['.cho', '.chopro', '.chordpro', '.crd', '.pro', '.txt'];
const MAX_TEXT = 512 * 1024;
const isTextFile = file => TEXT_FILES.some(extension => file.name.toLowerCase().endsWith(extension)) || file.type === 'text/plain';
const several = (count, one, many) => `${count.toLocaleString('es')} ${count === 1 ? one : many}`;

/** El texto de un archivo de letra, venga en UTF-8 o en el formato antiguo de Windows. */
export async function readText(file) {
  const data = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { return new TextDecoder('windows-1252').decode(data); }
}

/**
 * @param {File[]} files
 * @param {{onText?: Function}} [options] `onText(texto, nombre)`: quién revisa la letra; si no, se abre la ventana
 * @returns {Promise<boolean>} si se ha podido hacer algo con ellos
 */
export async function receiveFiles(files, { onText } = {}) {
  const scores = files.filter(isScoreFile); const text = files.find(isTextFile);
  if (scores.length) { await saveScores(scores); return true; }
  if (!text) { toast.show('Ese tipo de archivo no se puede abrir', 'warning'); return false; }
  if (text.size > MAX_TEXT) { toast.show('Ese archivo es demasiado grande para una letra', 'warning'); return false; }
  const name = text.name.replace(/\.[^.]+$/, ''); const content = await readText(text);
  if (onText) onText(content, name);
  else (await import('./AddSong.js')).openAddSong({ text: content, title: name });
  return true;
}

async function saveScores(files) {
  toast.show(files.length === 1 ? 'Leyendo la partitura…' : `Leyendo ${files.length} partituras…`, { id: 'partituras', duration: 60000 });
  try {
    const { songs, unreadable } = await importScores(files);
    const left = unreadable.length ? `. ${several(unreadable.length, 'no se puede leer', 'no se pueden leer')}` : '';
    if (!songs.length) toast.show(files.length === 1 ? `«${files[0].name}» no se puede leer. Puede que esté dañado.` : 'Ninguno de esos archivos se puede leer', 'error', { id: 'partituras' });
    // Una sola se abre; de varias, se dice dónde están.
    else if (files.length === 1) { showSong(songs[0]); toast.show(`«${songs[0].title}» guardada`, 'success', { id: 'partituras' }); }
    else toast.show(`${several(songs.length, 'partitura guardada', 'partituras guardadas')}${left}`, 'success', { id: 'partituras', action: { label: 'Ver', onClick: () => events.emit('lists:open', 'own') } });
  } catch (error) {
    console.error('[ReceiveFiles]', error);
    toast.show('No se han podido guardar. Puede que el dispositivo esté lleno.', 'error', { id: 'partituras' });
  }
}
