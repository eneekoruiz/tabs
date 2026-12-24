/**
 * @file singer.js
 * @description Alguien que canta, para las pruebas: ocupa el sitio del micrófono con una voz sintética que sigue las
 * notas de la pantalla. Así pasa por todo el camino de verdad: el micrófono, la detección del tono y los consejos.
 *
 * `window.__singer.off` son los semitonos que se desvía (o una función de la nota), y `level` lo fuerte que canta.
 */
export function installSinger() {
  const singer = window.__singer = { off: 0, level: .25, asked: 0, octave: -12, free: null };
  // En el prototipo: Safari se olvida de lo que se le cuelga al objeto.
  const media = window.MediaDevices?.prototype || navigator.mediaDevices;
  media.getUserMedia = async () => {
    singer.asked += 1; if (singer.denied) throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const Ctx = window.AudioContext || window.webkitAudioContext; const context = singer.context ||= new Ctx(); if (context.state !== 'running') void context.resume();
    const out = context.createMediaStreamDestination(); const tone = context.createOscillator(); tone.type = 'sawtooth'; const soft = context.createBiquadFilter(); soft.frequency.value = 1400; const gain = context.createGain(); gain.gain.value = 0;
    tone.connect(soft).connect(gain).connect(out); tone.start();
    const timer = setInterval(() => {
      const lane = window.__ACTIVE_LYRICS_VIEW__?.sing?.lane; const block = lane?.isPlaying ? lane._blockAt(lane._evalTime() + 60) : null; const midi = block && !block.isInterlude ? block.midi : singer.free;
      const isOn = Number.isFinite(midi) && singer.level > 0; gain.gain.setTargetAtTime(isOn ? singer.level : 0, context.currentTime, .012); if (!isOn) return;
      const off = typeof singer.off === 'function' ? singer.off(block) : singer.off; tone.frequency.setTargetAtTime(440 * 2 ** ((midi + singer.octave + off - 69) / 12), context.currentTime, .012);
    }, 12);
    const [track] = out.stream.getAudioTracks(); const stop = track.stop.bind(track); track.stop = () => { clearInterval(timer); stop(); singer.open -= 1; }; singer.open = (singer.open || 0) + 1;
    return out.stream;
  };
}
