/**
 * @file VersionSwitch.js
 * @description «¿Qué versión quieres tocar?»: las versiones de una canción, encima de su hoja. Con una sola no sale nada.
 */
import { songs } from '../../data/SongSearch.js';
import { escapeHTML } from '../../utils/sanitize.js';

export function versionSwitch(song) {
  const versions = songs.versionsOf(song);
  if (versions.length < 2) return '';
  return `
    <div class="song-versions" role="group" aria-label="¿Qué versión quieres tocar?">
      ${versions.map(({ about, isCurrent }, i) => `<button type="button" data-version="${i}" aria-pressed="${isCurrent}"><strong>Versión ${i + 1}</strong><small>${escapeHTML(about)}</small></button>`).join('')}
    </div>`;
}

export function mountVersionSwitch(host, song, open) {
  const group = host.querySelector('.song-versions'); if (!group) return;
  const versions = songs.versionsOf(song);
  const current = group.querySelector('[aria-pressed="true"]');
  if (current) group.scrollLeft = current.offsetLeft - group.offsetLeft - 24;
  group.addEventListener('click', event => {
    const button = event.target.closest('[data-version]');
    if (button && button !== current) open(versions[button.dataset.version].target);
  });
}
