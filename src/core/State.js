/** Lo que comparten varias pantallas: la canción que está abierta. */
class State {
  constructor() { this.values = { activeSong: null }; }

  get(key) { return this.values[key]; }

  set(key, value) { this.values[key] = value; }
}

export const state = new State();
export default state;
