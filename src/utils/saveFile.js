import { once } from './once.js';

/**
 * Guarda un archivo en el dispositivo. En el iPhone y el iPad se ofrece la hoja de compartir, que es donde
 * están «Guardar en Archivos» y las demás apps; en los demás, una descarga normal.
 * Hay que llamarla dentro del toque de la persona.
 * @param {Blob} blob
 * @param {string} name nombre del archivo, con su extensión
 * @returns {Promise<boolean>} false si la persona lo ha cancelado
 */
export const saveFile = (blob, name) => once(`file:${name}`, () => save(blob, name));

async function save(blob, name) {
  const fileName = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim() || 'archivo';
  const file = new File([blob], fileName, { type: blob.type });
  const isApple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isApple && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (error) { if (error?.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url; link.download = fileName;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 40000);
  // La descarga no avisa de que ha empezado: un momento sin repetirla, por si se toca varias veces.
  await new Promise(resolve => setTimeout(resolve, 600));
  return true;
}
