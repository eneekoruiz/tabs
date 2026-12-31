/**
 * @file SavedVideos.js
 * @description La agrupación privada de vídeos para aprender: dos repertorios, uno por instrumento, que solo existen en
 * el dispositivo de quien los pide.
 *
 * Se puede repetir: lo que ya está no se toca, así que no se pierde nada de lo que se le haya puesto después.
 */
import { db } from './Database.js';
import { setlistManager } from './SetlistManager.js';
import { videoCode } from './VideoLink.js';
import { toSong } from './VideoVersions.js';
import { songs } from './SongSearch.js';

const REPERTOIRES = [{ instrument: 'piano', name: 'Vídeos · Piano' }, { instrument: 'guitar', name: 'Vídeos · Guitarra' }];
const codesOf = ({ url, alternates = [] }) => [url, ...alternates].map(videoCode);

/** Un repertorio por instrumento. Si ya existía, solo se le suman las recién llegadas. */
async function fillRepertoire({ instrument, name }, versions, idOf, fresh, lists) {
  const wanted = versions.filter(version => version.instrument === instrument);
  const ids = from => from.map(version => codesOf(version).map(code => idOf.get(code)).find(Number.isInteger)).filter(Number.isInteger);
  const existing = lists.setlists.find(list => list.videos === instrument);
  const list = existing || await lists.createSetlist(name, ids(wanted), { silent: true });
  const news = existing ? ids(wanted.filter(version => fresh.has(version))) : [];
  await lists.updateSetlist(list.id, draft => {
    draft.videos = instrument;
    for (const id of news) if (!draft.songIds.includes(id)) draft.songIds.push(id);
    return true;
  });
}

let working = null;

/** @returns {Promise<{added: number, total: number}>} */
export function addSavedVideos({ videos = songs.videos, store = db, lists = setlistManager } = {}) {
  working ||= (async () => {
    const { all } = await videos.open();
    const codes = async () => new Map((await store.getAllSongsMetadata()).map(song => [videoCode(song.sourceUrl), song.id]).filter(([code]) => code));
    const before = await codes();
    const missing = all.filter(version => !codesOf(version).some(code => before.has(code)));
    if (missing.length) { const now = Date.now(); await store.saveSongsBatch(missing.map((version, i) => toSong(version, now - i))); }
    const idOf = await codes();
    await lists.loadAllSetlists();
    for (const repertoire of REPERTOIRES) await fillRepertoire(repertoire, all, idOf, new Set(missing), lists);
    return { added: missing.length, total: all.length };
  })().finally(() => { working = null; });
  return working;
}
