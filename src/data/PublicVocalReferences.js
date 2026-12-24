import { parseVocalReference } from '../audio/VocalReference.js';
import { readPacked } from './Packed.js';
const normalize = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
let pendingIndex;
export async function getPublicVocalReferences() {
  pendingIndex ||= fetch(new URL('../../assets/data/vocal-references/index.json', import.meta.url)).then(async response => {
    if (!response.ok) throw new Error('No se pudo abrir el catálogo de melodías.');
    const data = await response.json();
    if (data.schemaVersion !== 1 || !Array.isArray(data.references)) throw new Error('Catálogo de melodías no compatible.');
    return data.references;
  }).catch(error => { pendingIndex = null; throw error; });
  return pendingIndex;
}
// «Wonderwall (Remastered)» y «Wonderwall», o «Meat Loaf» y «Meatloaf feat. …», son la misma canción.
const bare = value => String(value || '').replace(/[([].*?[)\]]/g, ' ').replace(/\b(?:feat|ft|featuring)\b.*/i, ' ').replace(/^\s*the\s+/i, '');
export async function findPublicVocalReferences(song) {
  const references = await getPublicVocalReferences(); const title = normalize(bare(song.title)) || normalize(song.title); const artist = normalize(bare(song.artist)); if (!title || !artist) return [];
  const isArtist = name => name === artist || (Math.min(name.length, artist.length) > 3 && (name.includes(artist) || artist.includes(name)));
  const same = references.filter(ref => (normalize(bare(ref.title)) || normalize(ref.title)) === title && isArtist(normalize(bare(ref.artist))));
  const exact = same.filter(ref => normalize(ref.title) === normalize(song.title) && normalize(ref.artist) === normalize(song.artist));
  return exact.length ? exact : same;
}
/** La melodía de una canción, si alguien de la comunidad la ha escrito. @returns {Promise<{id: string, notes: object[], info: object}|null>} */
export async function findMelody(song) {
  const [reference] = await findPublicVocalReferences(song); if (!reference) return null;
  const { vocalMelody, referenceInfo } = parseVocalReference(await (await loadPublicVocalReference(reference)).text());
  return vocalMelody?.length ? { id: reference.id, notes: vocalMelody, info: referenceInfo } : null;
}
export async function loadPublicVocalReference(ref) {
  if (!/^[a-f0-9]{40}$/.test(ref.id)) throw new Error('Referencia desconocida.');
  const text = JSON.stringify(await readPacked(new URL('../../assets/data/vocal-references/' + ref.id + '.json', import.meta.url)).catch(() => { throw new Error('No se pudo cargar esta melodía.'); })), parsed = parseVocalReference(text);
  if (normalize(parsed.title) !== normalize(ref.title) || normalize(parsed.artist) !== normalize(ref.artist)) throw new Error('La identidad de la melodía no coincide.');
  return new File([text], ref.title + '-reference.json', { type: 'application/json' });
}
