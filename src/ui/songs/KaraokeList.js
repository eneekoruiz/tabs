/**
 * @file KaraokeList.js
 * @description Canciones que ya vienen con su música para cantar: con la grabación, con un vídeo de karaoke o
 * solo con la melodía escrita.
 */
import { getReadyKaraokes, loadReadyKaraoke } from '../../data/ReadyKaraokePractice.js';
import { getOnlineKaraokeCatalog, loadOnlineKaraoke } from '../../data/OnlineKaraokeCatalog.js';
import { getPublicVocalReferences, loadPublicVocalReference } from '../../data/PublicVocalReferences.js';
import { parseVocalReference } from '../../audio/VocalReference.js';
import { normalizeSongText as plain } from '../../data/catalog/SongIdentity.js';
import { savedSong, showSong } from '../OpenSong.js';
import { segmented } from '../Controls.js';
import { toast } from '../Toast.js';
import { SongList } from './SongList.js';

const byTitle = (a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' });

/** Una canción de la que se conocen las notas: la del cancionero, si está; si no, solo su melodía. */
async function openMelody(reference) {
  const known = await savedSong({ title: reference.title, artist: reference.artist }).catch(() => null);
  if (known) return { ...known, _practiceRecovery: { performanceMode: 'sing', karaokePositionMs: 0 } };
  const melody = parseVocalReference(await (await loadPublicVocalReference(reference)).text());
  return {
    id: `vocal-${reference.id}`, versionId: reference.id, title: reference.title, artist: reference.artist,
    vocalMelody: melody.vocalMelody, referenceInfo: melody.referenceInfo, contentSource: 'community_vocal_reference',
    lyricsChords: '{comment:De esta canción tenemos las notas, no los acordes.}',
    _practiceRecovery: { performanceMode: 'sing', karaokePositionMs: 0 },
  };
}

const KINDS = {
  recorded: {
    name: 'Con grabación', about: 'Con licencia libre: la grabación de verdad y la melodía nota a nota.',
    list: async () => (await getReadyKaraokes()).map(pack => ({ ...pack, note: pack.files.instrumental ? 'sin voz' : 'con voz' })),
    load: song => loadReadyKaraoke({ packId: song.id }),
  },
  video: {
    name: 'Con vídeo', about: 'El vídeo de karaoke de YouTube, dentro de la app. Hace falta internet.',
    list: async () => (await getOnlineKaraokeCatalog()).matches.map(track => ({ ...track, note: 'vídeo' })),
    load: song => loadOnlineKaraoke(song.videoId),
  },
  melody: {
    name: 'Con notas', about: 'La banda te acompaña y ves las notas que hay que cantar. Las escribió la comunidad de UltraSinger.',
    list: async () => (await getPublicVocalReferences()).map(reference => ({ ...reference, note: 'notas' })),
    load: openMelody,
  },
};

export class KaraokeList {
  constructor(page, head) {
    page.innerHTML = `
      ${head}
      ${segmented('karaokeKind', 'Qué suena mientras cantas', Object.entries(KINDS).map(([kind, { name }]) => [kind, name]), 'recorded')}
      <p class="karaoke-about"></p>
      <div class="search-field is-plain"><input type="search" id="karaokeSearch" aria-label="Buscar en esta lista" placeholder="Buscar en esta lista" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false"></div>
      <div class="found-list" aria-live="off"></div>`;
    this.page = page; this.query = '';
    this.list = new SongList(page.querySelector('.found-list'), { side: null, open: song => this.open(song) });
    this.changed = event => {
      if (event.target.name === 'karaokeKind') void this.show(event.target.value);
      else if (event.target.id === 'karaokeSearch') { this.query = event.target.value; this.filter(); }
    };
    page.addEventListener('input', this.changed);
    void this.show('recorded');
  }

  async show(kind) {
    this.kind = kind; this.page.querySelector('.karaoke-about').textContent = KINDS[kind].about;
    try {
      const all = (await KINDS[kind].list()).sort(byTitle);
      if (this.kind !== kind) return;
      this.all = all; this.filter();
    } catch (error) {
      if (this.kind === kind) this.list.empty(navigator.onLine === false ? 'Sin conexión no se puede abrir esta lista.' : error.message);
    }
  }

  filter() {
    const words = plain(this.query).split(' ').filter(Boolean); const found = (this.all || []).filter(song => { const text = plain(`${song.title} ${song.artist}`); return words.every(word => text.includes(word)); });
    if (found.length) this.list.show(limit => ({ songs: found.slice(0, limit), total: found.length })); else this.list.empty('Ninguna con esas palabras.');
  }

  async open(song) {
    try { showSong(await KINDS[this.kind].load(song)); } catch (error) { toast.show(navigator.onLine === false ? 'Para abrir esta canción por primera vez hace falta conexión' : error.message, 'error'); }
  }

  destroy() { this.page.removeEventListener('input', this.changed); this.list.destroy(); }
}
