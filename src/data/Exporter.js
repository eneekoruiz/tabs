/**
 * @file Exporter.js
 * @description Motor de exportación profesional grado publicación:
 * - PDF en blanco y negro de alta resolución y maquetación A4.
 * - Archivos estándar MIDI (.mid) para DAWs.
 * - Archivos estándar MusicXML (.musicxml / .xml).
 */

import { audioEngine } from '../core/AudioEngineV2.js';
import { state } from '../core/State.js';
import { toast } from '../ui/Toast.js';

class Exporter {
  /**
   * Exporta la partitura a PDF con calidad de imprenta.
   */
  exportPDF() {
    setTimeout(() => {
      window.print();
    }, 200);
  }

  /**
   * Exporta la partitura actual como archivo MIDI estándar (.mid).
   */
  exportMIDI() {
    try {
      const api = audioEngine.api;
      if (!api?.score || state.get('activeSong')?.isDemo) {
        toast.show('Carga una partitura con notas para exportar MIDI.', 'warning');
        return false;
      }
      const midi = globalThis.alphaTab?.midi;
      if (!midi?.MidiFile || !midi?.MidiFileGenerator || !midi?.AlphaSynthMidiFileHandler) {
        toast.show('La exportación MIDI no está disponible en este reproductor.', 'warning');
        return false;
      }
      // AlphaTab generates the MIDI from the loaded score, including its notes,
      // tracks, tempo changes and durations. Never substitute an empty MIDI file.
      const file = new midi.MidiFile();
      file.format = midi.MidiFileFormat.SingleTrackMultiChannel;
      new midi.MidiFileGenerator(api.score, api.settings, new midi.AlphaSynthMidiFileHandler(file, true)).generate();
      const fileName = `${api.score.title || 'partitura'}.mid`.replace(/[^a-z0-9_\-\.]/gi, '_');
      this._downloadBlob(new Blob([file.toBinary()], { type: 'audio/midi' }), fileName);
      toast.show('MIDI guardado', 'success');
      return true;
    } catch (err) {
      console.warn('[Exporter] Error exportando MIDI:', err);
      toast.show('No se ha podido crear el MIDI', 'error');
      return false;
    }
  }

  /** AlphaTab 1.8.4 imports MusicXML but does not provide a MusicXML exporter. */
  exportMusicXML() {
    toast.show('La exportación MusicXML todavía no está disponible.', 'warning');
    return false;
  }

  _downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }
}

export const exporter = new Exporter();
export default exporter;
