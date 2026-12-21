/**
 * @file VocalScorecardModal.js
 * @description Tarjeta de rendimiento vocal post-interpretación (Simply Sing / Yousician style).
 * Muestra porcentaje de afinación global, medalla, notas extremas y consistencia de nivel de señal; no evalúa la salud ni la técnica respiratoria.
 */
import { escapeHTML } from '../../utils/sanitize.js';
import { trapModalFocus } from '../ModalFocus.js';

export class VocalScorecardModal {
  static show({ songTitle = '', artist = '', sessionStats = {}, hasMelodyReference = false, centsTolerance = 50, noteSummary = null, feedback = null, onRetry, onClose }) {
    const existing = document.getElementById('vocalScorecardModal');
    if (existing) existing.remove();

    const total = (hasMelodyReference ? sessionStats.expectedReferenceFrames : sessionStats.totalSingingFrames) || 0;
    const inTune = (hasMelodyReference ? sessionStats.inTuneReferenceFrames : sessionStats.inTuneFrames) || 0;
    // Se requieren al menos ~25 frames sostenidos (~0.5s) para considerar que el usuario cantó de verdad
    const hasSufficientData = total >= 25;

    const accuracy = hasSufficientData ? Math.max(0, Math.min(100, Math.round((inTune / total) * 100))) : 0;
    const stability = hasSufficientData && typeof sessionStats.stabilityScore === 'number' ? sessionStats.stabilityScore : null;
    const breath = hasSufficientData && typeof sessionStats.breathSupportScore === 'number' ? sessionStats.breathSupportScore : null;
    const lowNote = hasSufficientData && sessionStats.lowestPitch ? sessionStats.lowestPitch.noteWithOctave : '—';
    const highNote = hasSufficientData && sessionStats.highestPitch ? sessionStats.highestPitch.noteWithOctave : '—';

    // Resultado por notas de la pista (lo que se ha visto en pantalla), si lo hay.
    const notes = hasMelodyReference && noteSummary?.passedNotes ? noteSummary : null;
    const headline = notes ? notes.percent : hasSufficientData ? accuracy : null;
    let medalTitle = 'Sin Canto Detectado';
    let medalDesc = 'No se han registrado muestras suficientes durante la reproducción. Activa el micrófono y usa auriculares.';

    if (hasSufficientData) {
      const graded = headline ?? accuracy;
      if (graded >= 80 && (stability == null || stability >= 70)) {
        medalTitle = 'Muy afinado';
        medalDesc = 'Tu voz se mantuvo muy cerca del tono objetivo durante la mayor parte del ensayo.';
      } else if (graded >= 60) {
        medalTitle = 'Buen control';
        medalDesc = 'Buen control del tono. Puedes ganar precisión en los cambios de registro y en las entradas.';
      } else {
        medalTitle = 'Vas cogiendo la melodía';
        medalDesc = 'Hay margen para centrar más las notas. Baja el tempo y usa la guía como referencia de entrada.';
      }
    }

    const previousFocus = document.activeElement;
    const safeTitle = escapeHTML(songTitle);
    const safeArtist = escapeHTML(artist);
    const modalEl = document.createElement('div');
    modalEl.id = 'vocalScorecardModal';
    modalEl.className = 'vocal-scorecard-overlay';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    modalEl.setAttribute('aria-labelledby', 'scorecardTitle');
    modalEl.innerHTML = `
      <div class="scorecard-card">
        <button class="btn-scorecard-close" id="btnScorecardClose" aria-label="Cerrar">✕</button>
        <div class="scorecard-badge">Resumen del ensayo</div>
        <div class="scorecard-headline" aria-hidden="${headline == null}">
          <strong>${headline == null ? '—' : headline + '%'}</strong>
          <span>${notes ? notes.hitNotes + ' de ' + notes.passedNotes + ' notas acertadas' : hasMelodyReference ? 'de la melodía' : 'de afinación'}</span>
        </div>
        <h2 id="scorecardTitle" class="scorecard-medal-title">${escapeHTML(medalTitle)}</h2>
        <p class="scorecard-song-name">${safeTitle} ${safeArtist ? `· ${safeArtist}` : ''}</p>
        <p class="scorecard-desc">${escapeHTML(medalDesc)}</p>
        <p class="scorecard-reference-note">${hasMelodyReference
          ? 'Melodía aportada: se puntúan sus notas; los silencios y las secciones sin nota quedan fuera. Cantar en otra octava está permitido.'
          : 'Afinación cromática: compara tu voz con la nota más cercana. No evalúa la melodía original de la canción.'}</p>

        <div class="scorecard-stats-grid">
          <div class="scorecard-stat-box">
            <span class="stat-label">${notes ? 'Melodía, nota a nota' : hasMelodyReference ? 'Melodía aportada' : 'Afinación cromática'}</span>
            <span class="stat-number ${(notes ? notes.percent : accuracy) >= 70 ? 'stat-good' : ''}">${notes ? notes.percent : accuracy}%</span>
            <span class="stat-sub">${hasSufficientData ? `Margen ±${Number(centsTolerance) || 50} cents${hasMelodyReference ? ' · silencios en notas cuentan como fallos' : ''}` : 'Sin muestras suficientes'}</span>
          </div>
          <div class="scorecard-stat-box">
            <span class="stat-label">Estabilidad de tono</span>
            <span class="stat-number">${stability != null ? `${stability}%` : '—'}</span>
            <span class="stat-sub">${stability != null ? 'Variación medida' : 'Sin datos'}</span>
          </div>
          <div class="scorecard-stat-box">
            <span class="stat-label">Consistencia de señal</span>
            <span class="stat-number">${breath != null ? `${breath}%` : '—'}</span>
            <span class="stat-sub">${breath != null ? 'Nivel de voz medido' : 'Sin datos'}</span>
          </div>
          <div class="scorecard-stat-box">
            <span class="stat-label">Rango Empleado</span>
            <span class="stat-number stat-range">${escapeHTML(lowNote)} – ${escapeHTML(highNote)}</span>
            <span class="stat-sub">${hasSufficientData ? 'Tesitura de la toma' : 'Sin tesitura'}</span>
          </div>
        </div>

        ${feedback?.tips?.length ? `
        <section class="scorecard-coach" aria-labelledby="scorecardCoachTitle">
          <h3 id="scorecardCoachTitle">Lo que he oído</h3>
          <ol class="scorecard-coach-list">
            ${feedback.tips.map(tip => `<li data-kind="${escapeHTML(tip.kind)}"><strong>${escapeHTML(tip.title)}</strong><span>${escapeHTML(tip.text)}</span></li>`).join('')}
          </ol>
        </section>` : ''}

        <div class="scorecard-actions">
          <button class="btn-scorecard-retry" id="btnScorecardRetry" type="button">Otra vez</button>
          <button class="btn-scorecard-done" id="btnScorecardDone" type="button">Seguir</button>
        </div>
      </div>
    `;

    document.body.appendChild(modalEl);

    let releaseFocus;
    const close = (retry = false) => {
      releaseFocus?.(false);
      modalEl.remove();
      previousFocus?.focus?.({ preventScroll: true });
      if (retry) onRetry?.();
      else onClose?.();
    };
    modalEl.querySelector('#btnScorecardClose')?.addEventListener('click', () => close());
    modalEl.querySelector('#btnScorecardDone')?.addEventListener('click', () => close());
    modalEl.querySelector('#btnScorecardRetry')?.addEventListener('click', () => close(true));
    modalEl.addEventListener('click', event => { if (event.target === modalEl) close(); });
    releaseFocus = trapModalFocus(modalEl, { onClose: () => close() });
  }
}

export default VocalScorecardModal;
