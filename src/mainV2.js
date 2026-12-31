/**
 * @file mainV2.js
 * @description El arranque: qué pantallas hay y en qué orden se ponen. Lo pesado (las partituras, la banda, el
 * vídeo) no está aquí: se carga la primera vez que se usa.
 */
import { events } from './core/EventBus.js';
import { songs } from './data/SongSearch.js';
import { retryWhenOnline } from './data/MissingLyrics.js';
import { offlinePacks } from './data/OfflinePacks.js';
import { installAudioSession } from './audio/AudioSession.js';
import { appHistory } from './ui/AppHistory.js';
import { applyTheme } from './ui/Theme.js';
import { watchForUpdates } from './ui/AppUpdates.js';
import { BottomNav } from './ui/BottomNav.js';
import { SongsView } from './ui/songs/SongsView.js';
import { ListsView } from './ui/lists/ListsView.js';
import { RehearsalDock } from './ui/lists/RehearsalDock.js';
import { ToolsView } from './ui/ToolsView.js';
import { SettingsView } from './ui/SettingsView.js';
import { LyricsChordsView } from './ui/LyricsChordsView.js';
import { openSong } from './ui/OpenSong.js';
import { openAddToSetlist } from './ui/lists/SetlistSheets.js';
import { savedVideosFromAddress } from './ui/SavedVideosCommand.js';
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

/** Pone una pantalla. Si falla, las demás tienen que seguir funcionando. */
function put(container, build) {
  try { return build(container); } catch (error) {
    console.error(`[Arranque] ${container}:`, error);
    const place = document.querySelector(container);
    if (place) place.innerHTML = '<div class="empty" role="alert"><p>Esta pantalla no se ha podido abrir. Cierra la app y vuelve a entrar.</p></div>';
    return null;
  }
}

/** Guarda la app para poder abrirla sin conexión y, sin prisa, todo lo demás. */
async function keepOffline() {
  if (!offlinePacks.isSupported) return;
  try { watchForUpdates(await offlinePacks.start()); setTimeout(() => void offlinePacks.keepUp(), 3000); } catch (error) { console.warn('[Arranque] Sin conexión no se podrá abrir:', error); }
}

function start() {
  applyTheme();
  installAudioSession();
  appHistory.start();
  // La barra va la primera: se puede cambiar de pestaña mientras se carga lo demás.
  put('#bottom-nav-container', container => new BottomNav(container).setActiveTab('explore'));
  const home = put('#explore-view-container', container => new SongsView(container));
  put('#library-container', container => new ListsView(container));
  put('#tools-view-container', container => new ToolsView(container));
  put('#settings-view-container', container => new SettingsView(container).render());
  put('#lyrics-chords-container', container => new LyricsChordsView(container).render());
  put('#setlistRehearsalDock', () => new RehearsalDock());
  events.on('song:open', target => void openSong(target));
  events.on('setlist:add', openAddToSetlist);
  stopDoubleTapZoom();
  acceptDroppedFiles();
  retryWhenOnline();
  songs.open().then(() => whenIdle(() => songs.prepare()), error => { console.error('[Arranque]', error); home?.failed(); });
  savedVideosFromAddress();
  whenIdle(keepOffline);
}

start();
