/**
 * @file VideoVersions.js
 * @description Las versiones de canciones que se aprenden con un vídeo. Cada una es una versión más de su canción:
 * si la canción está en la biblioteca, se elige al abrirla; si no, la canción entra en la app con las suyas.
 * Al abrir una se guarda una copia en el dispositivo, para poder ponerle acordes, notas o tablatura.
 */
import { songKey } from './catalog/SongIdentity.js';
import { VIDEO_VERSION, videoCode } from './VideoLink.js';

const PATH = 'assets/data/videos/versions.json';
const readPack = async () => {
  const response = await fetch(new URL(`../../${PATH}`, import.meta.url));
  if (!response.ok) throw new Error(`${PATH}: ${response.status}`);
  return response.json();
};

/** La hoja de una versión: los acordes que escribe el vídeo o, si no escribe ninguno, qué falta. */
export function sheetOf({ chords }) {
  if (chords?.length) return `{comment:Los acordes que da el vídeo. El ritmo y la letra están en él.}\n${chords.map(name => `[${name}]`).join(' ')}`;
  return '{comment:Las notas de esta versión están en el vídeo.}';
}

/** Una versión, como se guarda en el dispositivo. */
export function toSong(version, addedAt = Date.now()) {
  return {
    title: version.title, artist: version.artist, lyricsChords: sheetOf(version), data: null, contentSource: VIDEO_VERSION, instrument: version.instrument,
    difficulty: version.level || null, technique: version.technique || '', versionDetail: version.detail || '', sourceUrl: version.url, sourceAuthor: version.author, addedAt,
  };
}

/** Lo que la distingue de las demás: «Piano · en mi mayor · principiante». */
export const aboutVersion = ({ instrument, detail, level, chords }) => [instrument === 'guitar' ? 'Guitarra' : 'Piano', detail || level || (chords ? 'con acordes' : 'con vídeo')].join(' · ');

export class VideoVersions {
  constructor({ read = readPack } = {}) { this.read = read; this.all = []; this.byCode = new Map(); this.groups = new Map(); }

  open() {
    this.opening ||= this.read().then(({ versions }) => {
      this.all = versions;
      for (const version of versions) {
        for (const url of [version.url, ...(version.alternates || [])]) this.byCode.set(videoCode(url), version);
        const key = songKey(version.title, version.artist);
        if (!this.groups.has(key)) this.groups.set(key, []);
        this.groups.get(key).push(version);
      }
      return this;
    }).catch(error => { this.opening = null; throw error; });
    return this.opening;
  }

  of(title, artist) { return this.groups.get(songKey(title, artist)) || []; }
  /** La de una copia guardada. */
  ofSong(song) { return this.byCode.get(videoCode(song?.sourceUrl)) || null; }
}
