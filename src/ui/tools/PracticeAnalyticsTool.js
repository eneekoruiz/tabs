/** Tu práctica: el tiempo de cada día, la racha y las canciones que más se tocan. */
import { events } from '../../core/EventBus.js';
import { dayDate, formatMinutes, practiceTrackerService } from '../../data/PracticeTrackerService.js';
import { escapeHTML } from '../../utils/sanitize.js';
import { Sheet } from '../Sheet.js';

const LETTERS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const TOPS = [10, 20, 30, 60, 90, 120, 180, 240, 360, 480, 720, 960, 1440];
const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;
const longDay = key => dayDate(key).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

const ago = key => {
  const days = Math.round((dayDate(practiceTrackerService.getDays(1)[0].day) - dayDate(key)) / 86_400_000);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  return days < 60 ? `hace ${days} días` : `hace ${Math.round(days / 30)} meses`;
};

export class PracticeAnalyticsTool {
  constructor() {
    events.on('analytics:open', () => this.open());
  }

  open() {
    if (this.sheet?.isOpen) return;
    const summary = practiceTrackerService.getSummary();
    this.days = practiceTrackerService.getDays(14);
    this.selected = this.days.at(-1);
    this.sheet = new Sheet({
      id: 'practiceSheet',
      title: 'Tu práctica',
      subtitle: summary.totalMinutes ? 'Tiempo con una canción abierta' : '',
      closeId: 'btnCloseAnalytics',
      closeLabel: 'Cerrar tu práctica',
    });
    const { body } = this.sheet;
    body.innerHTML = summary.totalMinutes ? `${this.renderFigures(summary)}${this.renderChart()}${this.renderSongs()}` : `
      <p class="practice-empty">Aún no hay nada que contar. Abre una canción y toca: aquí verás los minutos de cada día y las canciones que más repites. Se queda en este dispositivo.</p>
      <button type="button" class="tc-button is-primary" id="btnPracticeExplore">Buscar una canción</button>`;
    body.addEventListener('click', event => this.onClick(event));
    const preview = event => {
      const column = event.target.closest?.('.practice-day');
      if (column) this.read(this.days[Number(column.dataset.index)]);
    };
    body.addEventListener('pointerover', preview);
    body.addEventListener('focusin', preview);
    body.querySelector('.practice-bars')?.addEventListener('pointerleave', () => this.read(this.selected));
  }

  renderFigures({ weekMinutes, currentStreak, bestStreak, totalMinutes }) {
    const figures = [
      ['Últimos 7 días', formatMinutes(weekMinutes)],
      ['Racha', count(currentStreak, 'día', 'días'), bestStreak > currentStreak ? `la mejor, ${bestStreak}` : ''],
      ['En total', formatMinutes(totalMinutes)],
    ];
    return `<dl class="practice-figures">${figures.map(([label, value, note = '']) => `
      <div><dt>${label}</dt><dd>${value}${note ? `<small>${note}</small>` : ''}</dd></div>`).join('')}</dl>`;
  }

  renderChart() {
    const top = TOPS.find(value => value >= Math.max(...this.days.map(day => day.minutes))) || TOPS.at(-1);
    return `
      <figure class="practice-chart">
        <figcaption>Minutos al día, últimas dos semanas</figcaption>
        <div class="practice-plot">
          ${[1, 0.5].map(at => `<span class="practice-line" style="--at: ${at}"><b>${top * at}</b></span>`).join('')}
          <div class="practice-bars">
            ${this.days.map(({ day, minutes, isToday }, index) => `
              <button type="button" class="practice-day" data-index="${index}" aria-pressed="${isToday}" aria-label="${escapeHTML(longDay(day))}: ${formatMinutes(minutes)}">
                ${minutes ? `<i style="--value: ${(minutes / top).toFixed(3)}"></i>` : ''}<span>${LETTERS[dayDate(day).getDay()]}</span>
              </button>`).join('')}
          </div>
        </div>
        <p class="practice-reading" role="status">${this.readingOf(this.selected)}</p>
      </figure>`;
  }

  renderSongs() {
    const songs = practiceTrackerService.getTopSongs(5);
    if (!songs.length) return '';
    return `
      <section class="practice-songs">
        <h3>Las que más tocas</h3>
        ${songs.map(({ title, artist, minutes, last }, index) => `
          <button type="button" class="song-action-row" data-song="${index}">
            <span><strong>${escapeHTML(title)}</strong><small>${[artist, ago(last)].filter(Boolean).map(escapeHTML).join(' · ')}</small></span>
            <b>${formatMinutes(minutes)}</b>
          </button>`).join('')}
      </section>`;
  }

  readingOf({ day, minutes, isToday }) {
    return `<strong>${minutes ? formatMinutes(minutes) : 'Nada'}</strong> ${isToday ? 'hoy, ' : ''}${escapeHTML(longDay(day))}`;
  }

  read(day) {
    const line = this.sheet?.body.querySelector('.practice-reading');
    if (line && day) line.innerHTML = this.readingOf(day);
  }

  onClick(event) {
    const column = event.target.closest('.practice-day');
    if (column) {
      this.selected = this.days[Number(column.dataset.index)];
      this.sheet.body.querySelectorAll('.practice-day').forEach(node => node.setAttribute('aria-pressed', String(node === column)));
      this.read(this.selected);
      return;
    }
    const song = event.target.closest('[data-song]');
    if (!song && !event.target.closest('#btnPracticeExplore')) return;
    this.sheet.close({ restoreFocus: false });
    if (song) events.emit('song:open', practiceTrackerService.getTopSongs(5)[Number(song.dataset.song)]);
    else events.emit('ui:switchTab', 'explore');
  }
}
