/**
 * @file SavedVideosCommand.js
 * @description Cómo se pide la agrupación privada de vídeos: con `?mis-videos` en la dirección o escribiendo
 * `:mis-videos` en el buscador (en el iPhone, la app instalada no comparte sus datos con Safari). No sale en ningún menú.
 */
import { events } from '../core/EventBus.js';
import { addSavedVideos } from '../data/SavedVideos.js';
import { toast } from './Toast.js';

const NAME = 'mis-videos';
export const isSavedVideosCommand = text => text.trim().toLowerCase() === `:${NAME}`;

export async function bringSavedVideos() {
  try {
    const { added, total } = await addSavedVideos();
    toast.show(added ? `${added} vídeos en dos repertorios, solo en este dispositivo` : `Ya tenías los ${total}`, 'success', { id: NAME });
    events.emit('ui:switchTab', 'library');
  } catch (error) {
    console.error('[Vídeos]', error);
    toast.show(navigator.onLine === false ? 'Hace falta conexión para traerlos la primera vez' : 'No se han podido traer los vídeos', 'error', { id: NAME });
  }
}

/** El parámetro se quita de la dirección para que no se repita al recargar. */
export function savedVideosFromAddress() {
  const address = new URL(location.href);
  if (!address.searchParams.has(NAME)) return;
  address.searchParams.delete(NAME);
  history.replaceState(history.state, '', address);
  void bringSavedVideos();
}
