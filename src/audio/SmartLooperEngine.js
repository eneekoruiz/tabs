/**
 * @file SmartLooperEngine.js
 * @description Repetir unos compases de la partitura y, si se quiere, un poco más deprisa en cada vuelta.
 */
import { events } from '../core/EventBus.js';
import { scoreEngine } from '../score/ScoreEngine.js';

const between = (low, value, high) => Math.max(low, Math.min(high, value));
const round = value => Math.round(value * 100) / 100;

export class SmartLooperEngine {
  constructor(engine = scoreEngine) {
    this.engine = engine;
    this.isEnabled = false;
    this.startBar = 1;
    this.endBar = 4;
    /** Con el entrenador apagado se repite a la velocidad que ya hubiera. */
    this.isSpeedTrainerActive = true;
    this.initialSpeed = .7;
    this.targetSpeed = 1;
    this.stepIncrease = .05;
    this.currentCycle = 0;
    events.on('score:loaded', () => { this.toggleLooper(false); this.startBar = 1; this.endBar = Math.min(4, this.barCount); });
    events.on('score:finished', () => this.handleLoopCycleCompleted());
  }

  get barCount() { return this.engine.score?.masterBars.length || 0; }
  get currentSpeed() { return this.engine.speed; }

  /** Del compás `first` al `last`, los dos incluidos. */
  setBarRange(first, last) {
    const count = this.barCount || Infinity;
    this.startBar = between(1, Math.round(first) || 1, count);
    this.endBar = between(this.startBar, Math.round(last) || this.startBar, count);
    if (this.isEnabled) this.engine.setLoop(this.startBar, this.endBar);
  }

  configureSpeedTrainer(initialSpeed = .7, targetSpeed = 1, stepIncrease = .05) {
    if (![initialSpeed, targetSpeed, stepIncrease].every(Number.isFinite)) return;
    this.initialSpeed = between(.3, initialSpeed, 1.5);
    this.targetSpeed = between(this.initialSpeed, targetSpeed, 1.5);
    this.stepIncrease = between(.01, stepIncrease, .2);
    if (this.isEnabled && this.isSpeedTrainerActive) this.engine.setSpeed(this.initialSpeed);
  }

  setSpeedTrainerEnabled(on) { this.isSpeedTrainerActive = Boolean(on); }

  /** @returns {boolean} si se está repitiendo; sin partitura no hay nada que repetir */
  toggleLooper(on = !this.isEnabled) {
    if (on === this.isEnabled || (on && !this.barCount)) return this.isEnabled;
    this.isEnabled = on;
    if (on) {
      this.currentCycle = 1;
      this.speedBefore = this.engine.speed;
      if (this.isSpeedTrainerActive) this.engine.setSpeed(this.initialSpeed);
      this.engine.setLoop(this.startBar, this.endBar);
    } else {
      this.engine.clearLoop();
      this.engine.setSpeed(this.speedBefore);
    }
    events.emit('looper:changed', on);
    return on;
  }

  /** Ha terminado una vuelta. */
  handleLoopCycleCompleted() {
    if (!this.isEnabled) return;
    this.currentCycle += 1;
    if (this.isSpeedTrainerActive && this.currentSpeed < this.targetSpeed) this.engine.setSpeed(Math.min(this.targetSpeed, round(this.currentSpeed + this.stepIncrease)));
    events.emit('looper:cycleCompleted', { cycleNumber: this.currentCycle, currentSpeed: this.currentSpeed, targetSpeed: this.targetSpeed });
  }

  dispose() { this.toggleLooper(false); }
}

export const smartLooperEngine = new SmartLooperEngine();
export default smartLooperEngine;
