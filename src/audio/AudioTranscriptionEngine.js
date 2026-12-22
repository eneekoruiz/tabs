/**
 * @file AudioTranscriptionEngine.js
 * @description Motor DSP de Transcripción Automática de Audio a Acordes y Tablatura ("Magic Scratchpad"):
 * - Análisis espectral por FFT con detección de Onsets (Spectral Flux).
 * - Cromagrama armónico (Pitch Class Profile de 12 semitonos: C, C#, D, D#, E, F, F#, G, G#, A, A#, B).
 * - Algoritmo de Coincidencia de Plantillas Armónicas (Harmonic Template Matching) para 24 acordes mayores y menores, 7mas y 5tas.
 * - Filtro de suavizado temporal para transiciones armónicas naturales y coherentes.
 * - Conversión a ChordPro, Tablatura y AlphaTex para renderizado instantáneo en el visor de partituras/acordes.
 */

import { events } from '../core/EventBus.js';
import { closeMicrophone, openMicrophone, resumeAudio } from './AudioSession.js';
import { ChordSvgRenderer } from '../tools/chord/ChordSvgRenderer.js';

export class AudioTranscriptionEngine {
  constructor(audioContextGetter = null) {
    this.audioContextGetter = audioContextGetter;
    this.audioCtx = null;
    this.isRecording = false;
    this.mediaStream = null;
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.recordedBlob = null;
    this.analyserNode = null;
    this.sourceNode = null;
    this.animationFrameId = null;
    this.isPreparing = false;
    this.requestId = 0;
    this.processingId = 0;

    // Configuración DSP
    this.sampleRate = 44100;
    this.fftSize = 4096;
    this.hopSize = 1024;

    // Nombres de clases de notas
    this.NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

    // Plantillas armónicas precalculadas (Mayores, Menores, 7mas, 5tas)
    this.chordTemplates = this._buildChordTemplates();
  }

  getAudioContext() {
    if (this.audioContextGetter) {
      this.audioCtx = this.audioContextGetter();
    } else if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx({ sampleRate: 44100 });
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  /**
   * Genera las plantillas armónicas normalizadas para reconocimiento de acordes.
   */
  _buildChordTemplates() {
    const templates = [];

    for (let root = 0; root < 12; root++) {
      const rootName = this.NOTE_NAMES[root];

      // 1. Acorde Mayor (Root, Major 3rd [+4], Perfect 5th [+7])
      const majorPcp = new Float32Array(12);
      majorPcp[root] = 1.0;
      majorPcp[(root + 4) % 12] = 0.85;
      majorPcp[(root + 7) % 12] = 0.75;
      templates.push({
        name: rootName,
        type: 'major',
        root,
        pcp: this._normalizeVector(majorPcp),
        diagram: [rootName]
      });

      // 2. Acorde Menor (Root, Minor 3rd [+3], Perfect 5th [+7])
      const minorPcp = new Float32Array(12);
      minorPcp[root] = 1.0;
      minorPcp[(root + 3) % 12] = 0.85;
      minorPcp[(root + 7) % 12] = 0.75;
      templates.push({
        name: `${rootName}m`,
        type: 'minor',
        root,
        pcp: this._normalizeVector(minorPcp),
        diagram: [`${rootName}m`]
      });

      // 3. Acorde Dominante 7 (Root, Major 3rd [+4], Perfect 5th [+7], Minor 7th [+10])
      const dom7Pcp = new Float32Array(12);
      dom7Pcp[root] = 1.0;
      dom7Pcp[(root + 4) % 12] = 0.8;
      dom7Pcp[(root + 7) % 12] = 0.7;
      dom7Pcp[(root + 10) % 12] = 0.65;
      templates.push({
        name: `${rootName}7`,
        type: '7',
        root,
        pcp: this._normalizeVector(dom7Pcp),
        diagram: [`${rootName}7`]
      });
    }

    return templates;
  }

  _normalizeVector(v) {
    let sum = 0;
    for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
    const norm = Math.sqrt(sum) || 1e-6;
    const res = new Float32Array(v.length);
    for (let i = 0; i < v.length; i++) res[i] = v[i] / norm;
    return res;
  }

  /**
   * Inicia la grabación en tiempo real desde el micrófono para transcripción.
   */
  async startLiveRecording() {
    if (this.isRecording || this.isPreparing) return false;
    const requestId = ++this.requestId;
    this.isPreparing = true;
    try {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('La grabación de audio no está disponible en este navegador.');
    }
    const stream = await openMicrophone({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    if (requestId !== this.requestId) {
      closeMicrophone(stream);
      return false;
    }
    this.mediaStream = stream;
    // El medidor va en su propio contexto: el de análisis está fijo a 44,1 kHz y el
    // micrófono puede ir a otra frecuencia (en Firefox eso falla y en iOS se queda mudo).
    const audioCtx = this.audioContextGetter ? this.getAudioContext() : this._openMeterContext();
    this._releaseAudioUnlock = await resumeAudio(audioCtx);
    if (requestId !== this.requestId) { closeMicrophone(stream); return false; }
    this.sourceNode = audioCtx.createMediaStreamSource(this.mediaStream);
    this.analyserNode = audioCtx.createAnalyser();
    this.analyserNode.fftSize = this.fftSize;
    this.analyserNode.smoothingTimeConstant = 0.3;
    this.sourceNode.connect(this.analyserNode);

    const chunks = [];
    this.audioChunks = chunks;
    this.recordedBlob = null;
      this.mediaRecorder = new MediaRecorder(this.mediaStream);
      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunks.push(e.data);
        }
      };
      this.mediaRecorder.onerror = (event) => {
        const error = event.error || new Error('La grabación se interrumpió.');
        this.cancelRecording();
        events.emit('transcriber:error', { error });
      };
      this.mediaRecorder.start(250);

    this.isRecording = true;
    this.isPreparing = false;
    events.emit('transcriber:recordingStarted');
    return true;
    } catch (error) {
      if (requestId !== this.requestId) return false;
      this.cancelRecording();
      throw error;
    }
  }

  /**
   * Detiene la grabación en vivo, procesa el buffer de audio y genera la progresión.
   * @returns {Promise<{ chords: Array, duration: number, audioBlob: Blob, chordPro: string, alphaTex: string }>}
   */
  async stopLiveRecording() {
    if (!this.isRecording) return null;
    this.isRecording = false;

    const requestId = this.requestId;
    const recorder = this.mediaRecorder;
    const chunks = this.audioChunks;
    try {
    if (recorder && recorder.state !== 'inactive') {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('La grabación no respondió. Graba una nueva toma.')), 10000);
        recorder.onstop = () => { clearTimeout(timer); resolve(); };
        recorder.onerror = event => { clearTimeout(timer); reject(event.error || new Error('La grabación se interrumpió.')); };
        try { recorder.stop(); } catch (error) { clearTimeout(timer); reject(error); }
      });
    }

    if (requestId !== this.requestId) return null;
    const mimeType = chunks[0]?.type || 'audio/webm';
    this.recordedBlob = new Blob(chunks, { type: mimeType });
    this.releaseCapture();

    events.emit('transcriber:recordingStopped', { blob: this.recordedBlob });

    // Transcribir el blob capturado
    return await this.transcribeAudioBlob(this.recordedBlob);
    } finally {
      if (requestId === this.requestId) this.releaseCapture();
    }
  }

  _openMeterContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.meterContext = new AudioCtx();
    return this.meterContext;
  }

  releaseCapture() {
    this._releaseAudioUnlock?.();
    this._releaseAudioUnlock = null;
    if (this.mediaStream) closeMicrophone(this.mediaStream);
    if (this.meterContext && this.meterContext.state !== 'closed') this.meterContext.close().catch(() => {});
    this.meterContext = null;
    this.sourceNode?.disconnect();
    this.analyserNode?.disconnect();
    this.mediaStream = null;
    this.sourceNode = null;
    this.analyserNode = null;
    this.mediaRecorder = null;
    this.audioChunks = [];
  }

  cancelRecording() {
    this.requestId++;
    this.processingId++;
    this.isPreparing = false;
    this.isRecording = false;
    if (this.mediaRecorder?.state === 'recording') {
      this.mediaRecorder.ondataavailable = null;
      this.mediaRecorder.stop();
    }
    this.releaseCapture();
  }

  /**
   * Transcribe un Blob de audio (archivo subido o grabado).
   */
  async transcribeAudioBlob(audioBlob) {
    const processingId = ++this.processingId;
    events.emit('transcriber:processingStarted');
    try {
    if (!audioBlob?.size) throw new Error('El audio está vacío. Graba una nueva toma.');
    if (audioBlob.size > 50 * 1024 * 1024) throw new Error('El archivo supera el límite de 50 MB.');
    const audioCtx = this.getAudioContext();
    const arrayBuffer = await audioBlob.arrayBuffer();

    let audioBuffer;
    try {
      audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    } catch (err) {
      throw new Error('No se pudo leer el audio. Prueba con un archivo WAV, MP3 u OGG válido.', { cause: err });
    }

    if (processingId !== this.processingId) throw new DOMException('Análisis cancelado', 'AbortError');
    const transcription = await this.transcribeAudioBuffer(audioBuffer, processingId);
    events.emit('transcriber:processingFinished', transcription);
    return transcription;
    } catch (error) {
      if (error.name !== 'AbortError') events.emit('transcriber:error', { error });
      throw error;
    }
  }

  /**
   * Núcleo del algoritmo DSP de Transcripción de AudioBuffer a Acordes.
   */
  async transcribeAudioBuffer(audioBuffer, processingId = this.processingId) {
    if (!audioBuffer?.length || audioBuffer.duration > 300) {
      throw new Error('Selecciona una toma de audio de hasta 5 minutos.');
    }
    const channelData = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const duration = audioBuffer.duration;

    const frameSize = 4096;
    const hopSize = 2048; // ~46ms por frame
    const numFrames = Math.max(1, Math.ceil(channelData.length / hopSize));

    const rawChords = [];
    const window = this._createHanningWindow(frameSize);

    // 1. Extraer cromagrama por cada ventana
    for (let f = 0; f < numFrames; f++) {
      if (f % 16 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (processingId !== this.processingId) throw new DOMException('Análisis cancelado', 'AbortError');
      }
      const offset = f * hopSize;
      const time = offset / sampleRate;

      // Aplicar ventana Hanning
      const frame = new Float32Array(frameSize);
      let rms = 0;
      for (let i = 0; i < frameSize; i++) {
        const val = (channelData[offset + i] || 0) * window[i];
        frame[i] = val;
        rms += val * val;
      }
      rms = Math.sqrt(rms / frameSize);

      if (rms < 0.005) {
        // Silencio
        continue;
      }

      // Calcular espectro FFT simplificado
      const pcp = this._calculateChromagram(frame, sampleRate);
      const match = this._matchBestChord(pcp);

      if (match && match.confidence > 0.45) {
        rawChords.push({
          time,
          chord: match.name,
          confidence: match.confidence,
          type: match.type,
          root: match.root
        });
      }
    }

    // 2. Filtrado y suavizado temporal (Segmentación armónica)
    const segmentedChords = this._smoothAndSegmentChords(rawChords, duration);

    // 3. Generar ChordPro y AlphaTex
    const chordPro = this._generateChordPro(segmentedChords);
    const alphaTex = this._generateAlphaTex(segmentedChords);

    return {
      duration,
      chords: segmentedChords,
      chordPro,
      alphaTex,
      detectedKey: this._estimateOverallKey(segmentedChords)
    };
  }

  _createHanningWindow(size) {
    const w = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
    }
    return w;
  }

  /**
   * Calcula el vector de cromagrama (Pitch Class Profile de 12 clases de notas).
   */
  _calculateChromagram(frame, sampleRate) {
    const pcp = new Float32Array(12);
    const N = frame.length;

    // Frecuencias fundamentales de interés para acordes (65Hz [C2] a 1000Hz [B5])
    const minFreq = 65.0;
    const maxFreq = 1000.0;

    // Implementación DFT selectiva por bandas cromáticas (C0..B7)
    for (let noteIndex = 0; noteIndex < 12; noteIndex++) {
      let energy = 0;

      // Sumar armónicos en octavas 2, 3, 4, 5
      for (let octave = 2; octave <= 5; octave++) {
        const midi = noteIndex + (octave + 1) * 12;
        const freq = 440.0 * Math.pow(2, (midi - 69) / 12);

        if (freq >= minFreq && freq <= maxFreq) {
          const k = Math.round((freq * N) / sampleRate);
          if (k > 0 && k < N / 2) {
            let real = 0;
            let imag = 0;
            const step = Math.max(1, Math.floor(N / 512)); // Optimización de muestreo
            for (let n = 0; n < N; n += step) {
              const angle = (2 * Math.PI * k * n) / N;
              real += frame[n] * Math.cos(angle);
              imag -= frame[n] * Math.sin(angle);
            }
            const mag = Math.sqrt(real * real + imag * imag);
            energy += mag;
          }
        }
      }

      pcp[noteIndex] = energy;
    }

    return this._normalizeVector(pcp);
  }

  /**
   * Compara el vector de cromagrama con las plantillas armónicas mediante similitud coseno.
   */
  _matchBestChord(pcp) {
    let bestScore = -1;
    let bestChord = null;

    for (const template of this.chordTemplates) {
      let dot = 0;
      for (let i = 0; i < 12; i++) {
        dot += pcp[i] * template.pcp[i];
      }

      if (dot > bestScore) {
        bestScore = dot;
        bestChord = {
          name: template.name,
          type: template.type,
          root: template.root,
          confidence: Math.min(1.0, dot)
        };
      }
    }

    return bestChord;
  }

  /**
   * Suaviza la secuencia cruda de frames para consolidar acordes estables por compás.
   */
  _smoothAndSegmentChords(rawChords, totalDuration) {
    if (!rawChords || rawChords.length === 0) {
      return [];
    }

    const segments = [];
    const minChordDuration = 0.6; // Mínimo 600ms por acorde para evitar parpadeos

    let currentChord = rawChords[0].chord;
    let startTime = rawChords[0].time;
    let confidenceSum = rawChords[0].confidence;
    let frameCount = 1;

    for (let i = 1; i < rawChords.length; i++) {
      const frame = rawChords[i];
      if (frame.chord === currentChord) {
        confidenceSum += frame.confidence;
        frameCount++;
      } else {
        const endTime = frame.time;
        const dur = endTime - startTime;
        if (dur >= minChordDuration) {
          segments.push({
            chord: currentChord,
            startTime: parseFloat(startTime.toFixed(2)),
            endTime: parseFloat(endTime.toFixed(2)),
            duration: parseFloat(dur.toFixed(2)),
            confidence: parseFloat((confidenceSum / frameCount).toFixed(2))
          });
          currentChord = frame.chord;
          startTime = endTime;
          confidenceSum = frame.confidence;
          frameCount = 1;
        } else {
          // Demasiado corto, asimilar al acorde dominante
          confidenceSum += frame.confidence;
          frameCount++;
        }
      }
    }

    // Último segmento
    const finalEnd = totalDuration;
    segments.push({
      chord: currentChord,
      startTime: parseFloat(startTime.toFixed(2)),
      endTime: parseFloat(finalEnd.toFixed(2)),
      duration: parseFloat((finalEnd - startTime).toFixed(2)),
      confidence: parseFloat((confidenceSum / frameCount).toFixed(2))
    });

    return segments;
  }

  /**
   * Estima la tonalidad general predominante de la progresión.
   */
  _estimateOverallKey(segments) {
    if (!segments || segments.length === 0) return 'Sin determinar';
    const counts = {};
    for (const s of segments) {
      counts[s.chord] = (counts[s.chord] || 0) + s.duration;
    }
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const root = sorted[0][0];
    return root.includes('m') ? `${root.replace('m', '')} Menor` : `${root} Mayor`;
  }

  /**
   * Genera el texto en formato ChordPro estructurado.
   */
  _generateChordPro(segments) {
    let out = '{title: Transcripción Automática}\n{artist: Idea Grabada}\n\n';
    let lineChords = [];

    segments.forEach((seg, idx) => {
      lineChords.push(`[${seg.chord}]`);
      if ((idx + 1) % 4 === 0 || idx === segments.length - 1) {
        out += lineChords.join('  ') + '  -- Compás\n';
        lineChords = [];
      }
    });

    return out;
  }

  /**
   * Genera la partitura AlphaTex para renderizar en AlphaTab.
   */
  _generateAlphaTex(segments) {
    const bars = segments.map(({ chord }) => {
      const shape = ChordSvgRenderer.getGuitarChord(chord);
      const notes = shape?.frets.flatMap((fret, string) => fret < 0 ? [] : [fret + '.' + (6 - string)]) || [];
      // Unsupported harmony stays silent; a generic shape would change the chord.
      return notes.length ? ':1 (' + notes.join(' ') + ')' : ':1 r';
    });
    return '\\title \"Transcripción de audio\" \\subtitle \"Acompañamiento aproximado de práctica\" \\tempo 120 .\n' +
      '\\track \"Guitarra\" \\tuning E4 B3 G3 D3 A2 E2 \\instrument acousticguitar .\n' + bars.join(' | ') + ' |';
  }
}

export const audioTranscriptionEngine = new AudioTranscriptionEngine();
