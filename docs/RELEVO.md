# Relevo · rama `claude/aprender`

Para la IA (o la persona) que siga con esto. Producción sale sola de `main` (Vercel, https://tabsandchords.vercel.app). **Esta rama no está fusionada: pide un «sí» claro a Eneko antes de hacer merge.** Él usa la app en un iPhone, instalada en la pantalla de inicio (393×793 útiles). Escribe en español; la app también.

## Qué ha pedido (con sus palabras, resumido)

1. Cada canción con su «Aprender»: piano fácil/difícil, guitarra, ukelele, canto.
2. La pantalla de cantar salía rota en su iPhone. «Que no vuelva a pasar con ninguna pantalla.»
3. «Para cantar» y «aprender a cantar» tienen que ser **la misma pantalla**, sin duplicados.
4. Versiones sin voz ya generadas, todas las posibles; y que generarla al momento siga funcionando, con una pantalla que se vea bien.
5. Consejos en directo mientras cantas («más alto», «más bajo»…).
6. Partitura a pantalla completa, con el espacio aprovechado.
7. Cabeceras lo más pequeñas posible; opciones condensadas y que se entiendan al momento. La letra a veces se solapa.
8. Micrófono: pedirlo una vez al principio, animando a activarlo; usarlo solo cuando haga falta y soltarlo después.
9. Clasificación por género. Importar favoritas/historial de otros sitios (CSV…). Un ayudante para encontrar canciones y guardar archivos y partituras propias.
10. Pruebas de todo tipo, de principio a fin y en todos los navegadores.

## Por qué se veía roto (importante)

Su móvil mezclaba dos versiones: el service worker antiguo servía el CSS viejo con el HTML/JS nuevos. Se reprodujo igual en WebKit. Arreglado aquí: todo el CSS va en un único `assets/css/app.<hash>.css` (`scripts/offline/files.mjs` → `pageAndStyles`), `sw.js` pide versiones exactas y `src/ui/AppUpdates.js` aplica la nueva sola si la app está quieta. Los `.json` antiguos de la biblioteca se siguen publicando para los móviles que aún tengan la versión del 24-dic: se pueden quitar a partir de enero de 2027.

## Hecho en esta rama

- **Una sola pantalla de cantar** (`src/ui/lyrics/SingStage.js`, `SingSheets.js`, `SungLyrics.js`, `PitchLaneCanvas.js`, `assets/css/sing-stage.css`): La banda / Original sin voz / Karaoke, afinador compacto, consejos en directo (`src/audio/SingCoach.js`) y modo **Por frases** (`PhrasePractice.js`: escucha → canta → veredicto → siguiente, y guarda qué frases te sabes).
- «Aprender → Cantar» (`src/ui/tools/LearnTool.js`) abre esa misma pantalla en modo Por frases. La pantalla de voz duplicada se ha borrado de `LearnStage`, `Judge`, `Ear`, `Piece`.
- **Melodías escritas** (563) con la banda: `src/audio/MelodyFit.js` coloca notas y letra; `src/audio/band/MelodyBand.js` hace una banda a la medida de la melodía cuando la hoja no es exacta.
- **Micrófono**: `src/audio/AudioSession.js` (`microphone`, `isMicrophoneOpen`), `src/ui/MicrophoneWelcome.js`. En iOS, una app instalada pierde el permiso en cada arranque: es de WebKit (bugs 215884 y 327237). Se evita en Ajustes › Apps › Safari › Micrófono › Permitir.
- **Sin voz ya hechas**: 20 de las 37 canciones libres (`assets/practice/*/instrumental.*`). Para añadir más: separar con UVR-MDX-NET-Inst_HQ_3 y `node scripts/add-voice-free.mjs <carpeta>`. **Solo canciones con licencia libre**: las comerciales no se pueden publicar sin voz; esas se hacen en el propio móvil.
- Biblioteca de 99.917 canciones comprimida y letras en bloque.

## Lo que falta

Ver el apartado «Pendiente» al final; se actualiza en cada subida.

## Cómo probar

- `npm ci`; `node scripts/serve.mjs 4300` sirve la app como en producción.
- Unitarias: `for f in tests/*.unit.mjs; do node --test $f; done` (todas pasan).
- De principio a fin: `npx playwright test`. La hoja de bienvenida del micrófono tapa la app la primera vez: en las pruebas hay que poner `localStorage.tc_mic_welcome = '1'`.
- `tests/helpers/singer.js` (`installSinger`) simula a alguien cantando la nota correcta, también en WebKit.
- Prueba siempre en **WebKit a 393×793**, no solo en Chromium con el navegador limpio: así se escapó el fallo.

## Trampas

- No subir letras, melodías ni grabaciones comerciales nuevas al repositorio.
- `sw.js`, `scripts/offline/files.mjs` y `scripts/build-static.mjs` van juntos: si cambias uno, pasa `npm run build:web && npm run verify:offline`.
- WebKitGTK no lee bien blobs grandes de IndexedDB; el motor (`KaraokeBackingEngine.prepareMedia`) reintenta con una copia en memoria.
- El CSS de cada pantalla vive en su archivo; los márgenes del iPhone son `--safe-top/right/bottom/left` (`tokens.css`), no `env()` directo.

## Pendiente

- [ ] Partitura a pantalla completa y con contenido correcto (`src/ui/score/*`, `ScorePlayer.js`, `ScoreEngine.js`, `SmartScoreGenerator.js`).
- [ ] Pantalla de «Original sin voz» mientras se genera, y poder elegir varios archivos a la vez.
- [ ] Cabeceras compactas en el resto de pantallas («Para cantar» es demasiado alta).
- [ ] Fila «Micrófono» en Ajustes (`openMicrophoneHelp` ya existe).
- [ ] Géneros en la lista de canciones (`src/ui/songs/SongFilters.js`; el índice ya trae `genres` y la columna `genre`).
- [ ] Importar CSV (Spotify/Exportify, TuneMyMusic, Last.fm…) y casarlo con la biblioteca.
- [ ] Ayudante para encontrar canciones y gestor de archivos propios.
- [ ] CI con Chromium, Firefox y WebKit y un detector automático de solapes; prueba automática de actualización desde una versión antigua.
- [ ] Pruebas e2e que usan identificadores antiguos: `app.spec.js`, `iron-man`, `neural-dsp-looper`, `offline-app`, `progressive-workspace`, `smart-band-arcade`, `tool-lifecycle`, `tools-accessibility`, `studio-experience`, `voice-removal`, `catalog-audit`, `helpers/journeys.js` (`#btnPlaySingToggle`, `.btn-mode-toggle`, `#singMusic`, `#btnCloseSingMusic` ya no existen).
