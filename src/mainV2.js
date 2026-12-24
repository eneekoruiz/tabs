/**
 * @file mainV2.js
 * @description El arranque: qué pantallas hay y en qué orden se ponen. Lo pesado (las partituras, la banda, el
 * vídeo) no está aquí: se carga la primera vez que se usa.
 */
import { events } from './core/EventBus.js';
import { songs } from './data/SongSearch.js';
import { retryWhenOnline } from './data/MissingLyrics.js';
import { installAudioSession } from './audio/AudioSession.js';
import { appHistory } from './ui/AppHistory.js';
import { applyTheme } from './ui/Theme.js';
import { BottomNav } from './ui/BottomNav.js';
import { SongsView } from './ui/songs/SongsView.js';
import { ListsView } from './ui/lists/ListsView.js';
import { RehearsalDock } from './ui/lists/RehearsalDock.js';
import { ToolsView } from './ui/ToolsView.js';
import { SettingsView } from './ui/SettingsView.js';
import { LyricsChordsView } from './ui/LyricsChordsView.js';
import { openSong } from './ui/OpenSong.js';
import { openAddToSetlist } from './ui/lists/SetlistSheets.js';
import { receiveFiles } from './ui/songs/ReceiveFiles.js';
import './ui/KeyboardShortcuts.js';

const whenIdle = action => (globalThis.requestIdleCallback ? requestIdleCallback(action, { timeout: 4000 }) : setTimeout(action, 1200));

/** Dos toques seguidos en un acorde o en un botón no amplían la página. */
function stopDoubleTapZoom() {
  document.addEventListener('dblclick', event => { if (event.target.closest('button, .chord-badge, .lyrics-chords-container')) event.preventDefault(); });
}

/** Archivos que se sueltan encima de la app, estén donde estén. */
function acceptDroppedFiles() {
  addEventListener('dragover', event => event.preventDefault());
  addEventListener('drop', event => {
    event.preventDefault();
    if (event.dataTransfer?.files.length) void receiveFiles([...event.dataTransfer.files]);
  });
}

function start() {
  applyTheme();
  installAudioSession();
  appHistory.start();
  // La barra va la primera: se puede cambiar de pestaña mientras se carga lo demás.
  new BottomNav('#bottom-nav-container').setActiveTab('explore');
  const home = new SongsView('#explore-view-container');
  new ListsView('#library-container');
  new ToolsView('#tools-view-container');
  new SettingsView('#settings-view-container').render();
  new LyricsChordsView('#lyrics-chords-container').render();
  new RehearsalDock();
  events.on('song:open', target => void openSong(target));
  events.on('setlist:add', openAddToSetlist);
  stopDoubleTapZoom();
  acceptDroppedFiles();
  retryWhenOnline();
  songs.open().then(() => whenIdle(() => songs.prepare()), error => { console.error('[Arranque]', error); home.failed(); });
  whenIdle(() => navigator.serviceWorker?.register('./sw.js').catch(error => console.warn('[Arranque] Sin conexión no se podrá abrir:', error)));
}

start();
