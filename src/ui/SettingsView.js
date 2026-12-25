/**
 * Ajustes: lo que se elige una vez y vale para toda la app. Cada cambio se guarda al
 * tocarlo y se ve en el propio control, así que aquí no hacen falta avisos ni diálogos.
 */
import { Component } from './Component.js';
import { events } from '../core/EventBus.js';
import { chordEngine } from '../tools/ChordEngine.js';
import { backupSyncEngine } from '../data/BackupSyncEngine.js';
import { formatMinutes, practiceTrackerService } from '../data/PracticeTrackerService.js';
import { escapeHTML } from '../utils/sanitize.js';
import { microphone } from '../audio/AudioSession.js';
import { segmented, toggleRow } from './Controls.js';
import { openImportSongs } from './lists/ImportSongs.js';
import { openMicrophoneHelp, openMicrophoneWelcome } from './MicrophoneWelcome.js';
import { OfflinePanel } from './OfflinePanel.js';
import { openCredits } from './CreditsSheet.js';
import { THEMES, saveTheme, storedTheme } from './Theme.js';

const read = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Navegación privada: dura lo que la visita. */ } };

export class SettingsView extends Component {
  constructor(container) {
    super(container);
    this.registerUnsub(events.on('settings:updated', () => this.render()));
    this.registerUnsub(events.on('db:backupRestored', () => this.render()));
    this.container.addEventListener('change', event => this.onChange(event.target));
    this.container.addEventListener('click', event => this.onClick(event.target.closest('button')));
  }

  render() {
    if (!this.container) return;
    const { totalMinutes, currentStreak: streak } = practiceTrackerService.getSummary();
    this.container.innerHTML = `
      <div class="settings-view-wrapper" role="region" aria-label="Ajustes">
        <h1>Ajustes</h1>
        <section class="settings-group" aria-labelledby="settingsPlaying">
          <h2 id="settingsPlaying">Para tocar</h2>
          ${segmented('settingsInstrument', 'Instrumento', [['guitar', 'Guitarra'], ['ukulele', 'Ukelele'], ['piano', 'Piano']], read('app_instrument', 'guitar'))}
          ${segmented('settingsAccidentals', 'Notas alteradas', [['auto', 'Según el tono'], ['sharps', 'C♯ G♯', 'Sostenidos'], ['flats', 'D♭ A♭', 'Bemoles']], read('app_accidental_preference', 'auto'))}
          ${segmented('settingsTuning', 'La del afinador', [['440', '440 Hz'], ['432', '432 Hz']], read('app_master_tuning', '440'))}
          <button type="button" class="settings-link" id="btnSettingsMic" aria-haspopup="dialog"><span><strong>Micrófono</strong><small>${microphone.isAllowed ? 'Activado. Escucha solo mientras cantas, tocas o afinas' : microphone.isDenied ? 'Bloqueado. Toca para ver cómo permitirlo' : 'Actívalo para que la app te corrija al cantar y al tocar'}</small></span><i aria-hidden="true"></i></button>
          ${toggleRow('btnSettingsLeftHanded', 'Toco en zurdo', 'Da la vuelta a los mástiles y a los diagramas', read('app_lefthanded') === 'true')}
        </section>
        <section class="settings-group" aria-labelledby="settingsLook">
          <h2 id="settingsLook">Aspecto y sonido</h2>
          ${segmented('settingsTheme', 'Tema', THEMES.map(theme => [theme.id, theme.label]), storedTheme())}
          ${toggleRow('btnSettingsSounds', 'Sonido al tocar los botones', '', read('app_ui_sound_muted') !== 'true')}
        </section>
        <section class="settings-group" aria-labelledby="settingsMusic">
          <h2 id="settingsMusic">Tu música</h2>
          <p>Todo se guarda en este dispositivo, sin cuenta. Haz una copia de vez en cuando o para pasarla a otro móvil: lleva tus canciones, repertorios, práctica y ajustes. Los audios de karaoke no van incluidos.</p>
          <div class="settings-buttons">
            <button type="button" class="tc-button" id="btnExportBackup">Guardar una copia</button>
            <button type="button" class="tc-button" id="btnImportBackup">Restaurar</button>
            <button type="button" class="tc-button" id="btnImportSongs" aria-haspopup="dialog">Traer canciones de otro sitio</button>
            <input type="file" id="fileBackupInput" accept=".agytab,.json,.tabsbackup" aria-label="Archivo de la copia" hidden>
          </div>
          <label class="settings-field" for="inpSettingsName">Tu nombre<small>Sale en la portada de los cancioneros en PDF</small>
            <input id="inpSettingsName" type="text" maxlength="60" autocomplete="name" value="${escapeHTML(read('user_name', ''))}">
          </label>
        </section>
        <section class="settings-group" aria-labelledby="settingsOffline" id="settingsOfflineGroup">
          <h2 id="settingsOffline">Sin conexión</h2>
          <div id="offlinePanel"></div>
        </section>
        <section class="settings-group" aria-labelledby="settingsPractice">
          <h2 id="settingsPractice">Práctica</h2>
          <button type="button" class="settings-link" id="btnOpenAnalyticsFromSettings">
            <span><strong>Tu práctica</strong><small>${totalMinutes ? `${formatMinutes(totalMinutes)} tocando${streak > 1 ? ` · ${streak} días seguidos` : ''}` : 'Los minutos de cada día y las canciones que más repites'}</small></span><i aria-hidden="true"></i>
          </button>
        </section>
        <section class="settings-group" aria-labelledby="settingsAbout">
          <h2 id="settingsAbout">Acerca de</h2>
          <button type="button" class="settings-link" id="btnOpenCredits" aria-haspopup="dialog">
            <span><strong>Créditos</strong><small>Los músicos y proyectos libres que hay detrás de la banda, las letras y las partituras</small></span><i aria-hidden="true"></i>
          </button>
        </section>
      </div>`;
    this.offline?.destroy(); this.offline = new OfflinePanel(this.container.querySelector('#offlinePanel'));
  }

  onChange(field) {
    const { name, value } = field;
    if (name === 'settingsInstrument') { write('app_instrument', value); chordEngine.setInstrument(value); }
    if (name === 'settingsTuning') write('app_master_tuning', value);
    if (name === 'settingsTheme') saveTheme(value);
    if (name === 'settingsAccidentals') { write('app_accidental_preference', value); events.emit('settings:accidentalsChanged', value); }
    if (field.id === 'inpSettingsName') write('user_name', value.trim());
    if (field.id === 'fileBackupInput' && field.files?.[0]) void backupSyncEngine.importFullBackup(field.files[0]).finally(() => { field.value = ''; });
  }

  onClick(button) {
    if (!button) return;
    const flip = () => { const on = button.getAttribute('aria-checked') !== 'true'; button.setAttribute('aria-checked', String(on)); return on; };
    if (button.id === 'btnSettingsLeftHanded') { chordEngine.isLeftHanded = flip(); write('app_lefthanded', String(chordEngine.isLeftHanded)); }
    if (button.id === 'btnSettingsSounds') write('app_ui_sound_muted', String(!flip()));
    if (button.id === 'btnExportBackup') void backupSyncEngine.exportFullBackup();
    if (button.id === 'btnImportBackup') this.container.querySelector('#fileBackupInput').click();
    if (button.id === 'btnSettingsMic') { if (microphone.isAllowed || microphone.isDenied) openMicrophoneHelp(); else openMicrophoneWelcome(); }
    if (button.id === 'btnImportSongs') openImportSongs({ returnFocus: button });
    if (button.id === 'btnOpenCredits') openCredits({ returnFocus: button });
    if (button.id === 'btnOpenAnalyticsFromSettings') events.emit('ui:openTool', 'analytics');
  }
}

export default SettingsView;
