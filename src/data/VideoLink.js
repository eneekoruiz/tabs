/**
 * @file VideoLink.js
 * @description Reconocer el enlace de un vídeo de Instagram y las canciones que son la versión de uno. Funciones puras.
 */

/** `contentSource` de las canciones que son la versión de un vídeo. La segunda, la de las copias hechas a mano antes. */
export const VIDEO_VERSION = 'video_version';
export const isVideoVersion = song => song?.contentSource === VIDEO_VERSION || song?.contentSource === 'instagram_saved';

/** El código del vídeo: lo mismo con `/p/`, `/reel/`, `?igsh=…` o sin la barra final. '' si no es de Instagram. */
export function videoCode(url) {
  const [, code = ''] = /^https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]+)/i.exec(String(url || '').trim()) || [];
  return code;
}
