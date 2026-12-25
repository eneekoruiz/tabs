/**
 * @file KaraokeList.js
 * @description Canciones que ya vienen con su música para cantar: con la grabación, con un vídeo de karaoke, solo con la
 * melodía escrita o, las del propio móvil, sin la voz.
 */
import { getReadyKaraokes, loadReadyKaraoke } from '../../data/ReadyKaraokePractice.js';
import { getOnlineKaraokeCatalog, loadOnlineKaraoke } from '../../data/OnlineKaraokeCatalog.js';
import { getPublicVocalReferences, loadPublicVocalReference } from '../../data/PublicVocalReferences.js';
import { readAudioTags } from '../../data/AudioTags.js';
import { matchSongs } from '../../data/SongImport.js';
import { songs } from '../../data/SongSearch.js';
import { parseVocalReference } from '../../audio/VocalReference.js';
import { voiceJobs, voicelessSongs } from '../../audio/voice/VoiceJobs.js';
import { canRemoveVoice } from '../../audio/voice/VoiceRemover.js';
import { normalizeSongText as plain } from '../../data/catalog/SongIdentity.js';
import { openSong, savedSong, showSong } from '../OpenSong.js';
import { segmented } from '../Controls.js';
import { glyph } from '../Glyphs.js';
import { jobText } from '../lyrics/voiceJobText.js';
import { toast } from '../Toast.js';
import { SongList } from './SongList.js';
import { escapeHTML } from '../../utils/sanitize.js';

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
    name: 'Grabación', about: 'La grabación de verdad, sin la voz o con ella, y la melodía nota a nota.',
    list: async () => (await getReadyKaraokes()).map(pack => ({ ...pack, note: pack.files.instrumental ? 'sin voz' : 'con voz' })),
    load: song => loadReadyKaraoke({ packId: song.id }),
  },
  video: {
    name: 'Vídeo', about: 'El vídeo de karaoke de YouTube. Hace falta internet.',
    list: async () => (await getOnlineKaraokeCatalog()).matches.map(track => ({ ...track, note: 'vídeo' })),
    load: song => loadOnlineKaraoke(song.videoId),
  },
  melody: {
    name: 'Con notas', about: 'Canciones conocidas: la banda te acompaña y ves qué notas cantar.',
    list: async () => (await getPublicVocalReferences()).map(reference => ({ ...reference, note: 'notas' })),
    load: openMelody,
  },
};

/** Las del propio móvil: se eligen todas las que se quiera y la app les va quitando la voz, una detrás de otra. */
const MINE = {
  name: 'Mías', about: 'Elige canciones de tu móvil, todas las que quieras. La app les quita la voz una a una, sin subirlas a ningún sitio, y se quedan guardadas.',
  list: async () => voicelessSongs().map(song => ({ ...song, note: 'sin voz' })),
};

const ALL = { ...KINDS, mine: MINE };

export class KaraokeList {
  constructor(page, head) {
    page.innerHTML = `
      ${head}
      ${segmented('karaokeKind', 'Qué suena mientras cantas', Object.entries(ALL).map(([kind, { name }]) => [kind, name]), 'recorded')}
      <p class="karaoke-about"></p>
      <div class="karaoke-mine" hidden><button type="button" class="tc-button is-primary" data-pick-songs>Elegir canciones</button><input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" multiple hidden aria-label="Canciones de tu móvil"><ul class="voice-jobs" role="list" aria-label="Quitando la voz"></ul></div>
      <div class="search-field is-plain"><input type="search" id="karaokeSearch" aria-label="Buscar en esta lista" placeholder="Buscar en esta lista" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false"></div>
      <div class="found-list" aria-live="off"></div>`;
    this.page = page; this.query = '';
    this.list = new SongList(page.querySelector('.found-list'), { side: null, open: song => this.open(song) });
    this.changed = event => {
      if (event.target.name === 'karaokeKind') void this.show(event.target.value);
      else if (event.target.id === 'karaokeSearch') { this.query = event.target.value; this.filter(); }
    };
    page.addEventListener('input', this.changed);
    this.clicked = event => { if (event.target.closest('[data-pick-songs]')) page.querySelector('.karaoke-mine input').click(); const stop = event.target.closest('[data-stop-job]'); if (stop) voiceJobs.cancel(stop.dataset.stopJob); };
    page.addEventListener('click', this.clicked); page.querySelector('.karaoke-mine input').addEventListener('change', event => { const files = [...event.target.files]; event.target.value = ''; void this.addMine(files); });
    this.unsubJobs = voiceJobs.subscribe((job, event) => { if (this.kind !== 'mine') return; this.showJobs(); if (event === 'done') void this.show('mine'); });
    void this.show('recorded');
  }

  async show(kind) {
    this.kind = kind; this.page.querySelector('.karaoke-about').textContent = ALL[kind].about; this.page.querySelector('.karaoke-mine').hidden = kind !== 'mine'; if (kind === 'mine') this.showJobs();
    try {
      const all = await ALL[kind].list(); if (kind !== 'mine') all.sort(byTitle);
      if (this.kind !== kind) return;
      this.all = all; this.filter();
    } catch (error) {
      if (this.kind === kind) this.list.empty(navigator.onLine === false ? 'Sin conexión no se puede abrir esta lista.' : error.message);
    }
  }

  filter() {
    const words = plain(this.query).split(' ').filter(Boolean); const found = (this.all || []).filter(song => { const text = plain(`${song.title} ${song.artist}`); return words.every(word => text.includes(word)); });
    this.page.querySelector('.search-field').hidden = this.kind === 'mine' && (this.all || []).length < 8;
    if (!this.all?.length && this.kind === 'mine') { this.list.empty('Aquí saldrán las que ya estén listas para cantar.'); return; }
    if (found.length) this.list.show(limit => ({ songs: found.slice(0, limit), total: found.length })); else this.list.empty('Ninguna con esas palabras.');
  }

  /** Las que esperan y la que se está haciendo. */
  showJobs() {
    const host = this.page.querySelector('.voice-jobs'); const { queue } = voiceJobs;
    if (host.childElementCount !== queue.length || [...host.children].some((row, i) => row.dataset.job !== queue[i].key)) host.innerHTML = queue.map(({ key, song }) => `<li data-job="${escapeHTML(key)}"><div><strong>${escapeHTML(song.title)}</strong><small></small><i class="voice-job-bar"><b></b></i></div><button type="button" class="icon-button" data-stop-job="${escapeHTML(key)}" aria-label="No quitarle la voz a ${escapeHTML(song.title)}">${glyph('close', 20)}</button></li>`).join('');
    queue.forEach(({ state }, i) => { const row = host.children[i]; const text = jobText(state); if (row.querySelector('small').textContent !== text) row.querySelector('small').textContent = text; row.querySelector('b').style.transform = `scaleX(${state.phase === 'work' ? state.done : ['save', 'listen'].includes(state.phase) ? 1 : 0})`; });
  }

  /** Busca a qué canción de la biblioteca corresponde cada archivo y la pone en la cola. */
  async addMine(files) {
    if (!files.length) return; if (!canRemoveVoice()) { toast.show('Este navegador no puede quitar la voz. Hace falta Safari desde iOS 16.4, o un Chrome, Edge o Firefox al día.', 'error'); return; }
    await songs.open().catch(() => {}); let added = 0; const unknown = [];
    for (const file of files) {
      const tags = await readAudioTags(file); const { found } = matchSongs([{ ...tags, isEither: !tags.artist }], (title, artist) => (artist ? songs.find(title, artist) : null));
      const song = found[0]?.song || (tags.artist ? null : songs.search({ query: tags.title, limit: 1 }).songs[0]); if (!song) { unknown.push(tags.title); continue; }
      voiceJobs.add({ id: song.id, title: song.title, artist: song.artist }, { blob: file, name: file.name }); added += 1;
    }
    this.showJobs();
    if (unknown.length) toast.show(`${unknown.length === 1 ? `«${unknown[0]}» no está` : `${unknown.length} no están`} en la biblioteca: añádela primero con el botón + de Canciones.`, 'info');
    else if (added > 1) toast.show(`${added} canciones en la cola. Puedes seguir usando la app: te aviso con cada una.`, 'success');
  }

  async open(song) {
    if (this.kind === 'mine') { await openSong({ title: song.title, artist: song.artist, recovery: { performanceMode: 'sing', base: 'voiceless' } }); return; }
    try { showSong(await ALL[this.kind].load(song)); } catch (error) { toast.show(navigator.onLine === false ? 'Para abrir esta canción por primera vez hace falta conexión' : error.message, 'error'); }
  }

  destroy() { this.unsubJobs(); this.page.removeEventListener('click', this.clicked); this.page.removeEventListener('input', this.changed); this.list.destroy(); }
}
