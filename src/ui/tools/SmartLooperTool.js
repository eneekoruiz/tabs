/**
 * @file SmartLooperTool.js
 * @description Repetir un trozo de la partitura: de qué compás a qué compás y, si se quiere, cada vuelta más deprisa.
 */
import { events } from '../../core/EventBus.js';
import { smartLooperEngine } from '../../audio/SmartLooperEngine.js';
import { scoreEngine } from '../../score/ScoreEngine.js';
import { segmented, stepper, toggleRow } from '../Controls.js';

const SPEEDS = [50, 60, 70, 80, 90];
const TARGETS = [100, 110, 120];
const options = values => values.map(value => [value, `${value} %`]);

export class SmartLooperTool {
  constructor(engine = smartLooperEngine) { this.engine = engine; }

  /** @param {Element} host @param {{onDone?: Function}} [options] `onDone`, cuando empieza a sonar */
  open(host, { onDone = () => {} } = {}) {
    this.host = host; this.onDone = onDone;
    this.unsub?.(); this.unsub = events.on('looper:cycleCompleted', () => this.sync());
    const { engine } = this; const count = engine.barCount;
    if (!count) {
      host.innerHTML = '<div class="empty" id="modal-smart-looper"><p>Aquí se repiten los compases que se te atascan, cada vuelta un poco más deprisa. Hace falta una partitura de Guitar Pro o MusicXML abierta: puedes añadir las tuyas en «Listas».</p></div>';
      return;
    }
    host.innerHTML = `
      <div class="loop-tool" id="modal-smart-looper">
        <div class="song-steps">
          ${stepper({ label: 'Desde el compás', name: 'from', down: ['btnDecrStartBar', 'Empezar un compás antes'], up: ['btnIncrStartBar', 'Empezar un compás después'], value: 'looperStartBar' })}
          ${stepper({ label: 'Hasta el compás', name: 'to', down: ['btnDecrEndBar', 'Terminar un compás antes'], up: ['btnIncrEndBar', 'Terminar un compás después'], value: 'looperEndBar', hint: `tiene ${count}` })}
        </div>
        ${toggleRow('chkEnableSpeedTrainer', 'Subir la velocidad en cada vuelta', `De ${Math.round(engine.stepIncrease * 100)} en ${Math.round(engine.stepIncrease * 100)} por ciento`, engine.isSpeedTrainerActive)}
        <div class="loop-speeds">
          ${segmented('loopSpeed', 'Empezar al', options(SPEEDS), Math.round(engine.initialSpeed * 100))}
          ${segmented('loopTarget', 'Y llegar al', options(TARGETS), Math.round(engine.targetSpeed * 100))}
        </div>
        <p class="field-note" id="lblLooperLiveStatus" role="status"></p>
        <div class="sheet-foot"><button type="button" class="tc-button is-primary" id="btnLooperToggle"></button></div>
      </div>`;
    const on = (id, action) => host.querySelector(`#${id}`).addEventListener('click', action);
    const range = (first, last) => { engine.setBarRange(first, last); this.sync(); };
    on('btnDecrStartBar', () => range(engine.startBar - 1, engine.endBar));
    on('btnIncrStartBar', () => range(engine.startBar + 1, Math.max(engine.endBar, engine.startBar + 1)));
    on('btnDecrEndBar', () => range(Math.min(engine.startBar, engine.endBar - 1), engine.endBar - 1));
    on('btnIncrEndBar', () => range(engine.startBar, engine.endBar + 1));
    on('chkEnableSpeedTrainer', () => { engine.setSpeedTrainerEnabled(!engine.isSpeedTrainerActive); this.sync(); });
    host.querySelector('.loop-speeds').addEventListener('change', event => {
      const value = Number(event.target.value) / 100;
      if (event.target.name === 'loopSpeed') engine.configureSpeedTrainer(value, engine.targetSpeed, engine.stepIncrease); else engine.configureSpeedTrainer(engine.initialSpeed, value, engine.stepIncrease);
      this.sync();
    });
    on('btnLooperToggle', () => {
      if (engine.toggleLooper()) { scoreEngine.play(); this.onDone(); } else this.sync();
    });
    this.sync();
  }

  sync() {
    const { engine, host } = this; const field = id => host.querySelector(`#${id}`); if (!field('btnLooperToggle')) return;
    field('looperStartBar').textContent = String(engine.startBar); field('looperEndBar').textContent = String(engine.endBar);
    field('btnDecrStartBar').disabled = engine.startBar <= 1; field('btnIncrStartBar').disabled = engine.startBar >= engine.barCount;
    field('btnDecrEndBar').disabled = engine.endBar <= 1; field('btnIncrEndBar').disabled = engine.endBar >= engine.barCount;
    field('chkEnableSpeedTrainer').setAttribute('aria-checked', String(engine.isSpeedTrainerActive));
    host.querySelector('.loop-speeds').hidden = !engine.isSpeedTrainerActive;
    field('lblLooperLiveStatus').textContent = engine.isEnabled ? `Vuelta ${engine.currentCycle}, al ${Math.round(engine.currentSpeed * 100)} %${engine.isSpeedTrainerActive && engine.currentSpeed >= engine.targetSpeed ? '. Ya has llegado' : ''}` : '';
    field('btnLooperToggle').textContent = engine.isEnabled ? 'Dejar de repetir' : 'Repetir';
  }

  close() { this.unsub?.(); this.unsub = null; }
}

export const smartLooperTool = new SmartLooperTool();
export default smartLooperTool;
