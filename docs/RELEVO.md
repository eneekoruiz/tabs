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
- **Sin voz ya hechas**: la mayoría de las 37 canciones libres (`assets/practice/*/instrumental.*`). Para añadir más: separar con UVR-MDX-NET-Inst_HQ_3 y `node scripts/add-voice-free.mjs <carpeta>`. **Solo canciones con licencia libre**: las comerciales no se pueden publicar sin voz; esas se hacen en el propio móvil.
- Biblioteca de 99.917 canciones comprimida y letras en bloque.
- **Partitura en todas las canciones con acordes** (`src/score/SongScore.js`): melodía con letra (si está escrita), piano a dos manos y guitarra en tablatura, en alphaTex, a todo el ancho.
- **Géneros**, «Parecidas a…», ritmo y número de acordes, y **pedir canciones con palabras** («rock fácil en español», «lentas en sol»): `src/data/AskSongs.js`, `SongFilters.js`, `SongsView.js`.
- **Traer canciones** de Spotify, Apple Music, YouTube Music, Shazam, Last.fm… (CSV, JSON, M3U, XML o texto pegado): `src/data/SongImport.js`, `src/ui/lists/ImportSongs.js`.
- Fila **Micrófono** en Ajustes y cabeceras más bajas.

## Lo que falta

Ver el apartado «Pendiente» al final; se actualiza en cada subida.

## Cómo probar

- `npm ci`; `node scripts/serve.mjs 4300` sirve la app como en producción.
- Unitarias: `for f in tests/*.unit.mjs; do node --test $f; done` (todas pasan).
- De principio a fin: `npx playwright test`. La hoja de bienvenida del micrófono tapa la app la primera vez: en las pruebas hay que poner `localStorage.tc_mic_welcome = '1'`.
- `tests/helpers/singer.js` (`installSinger`) simula a alguien cantando la nota correcta, también en WebKit.
- Prueba siempre en **WebKit a 393×793**, no solo en Chromium con el navegador limpio: así se escapó el fallo.

## Qué está comprobado y qué no

- Comprobado: todas las unitarias; compilación y archivos sin conexión; en WebKit, el detector de solapes sin avisos a 375×667, 393×793, 430×932, 793×393 y 820×1180 en portada, listas, ajustes, canción, partitura, cantar, por frases, aprender y clase de piano (tema claro).
- Sin comprobar: la suite e2e entera, Firefox, el tema oscuro con el detector, escritorio en WebKit, y **nada en un iPhone de verdad**. A 320×568 el detector avisa en cantar; en la captura no se ve solape, pero la pantalla queda muy justa.

## Trampas

- No subir letras, melodías ni grabaciones comerciales nuevas al repositorio.
- `sw.js`, `scripts/offline/files.mjs` y `scripts/build-static.mjs` van juntos: si cambias uno, pasa `npm run build:web && npm run verify:offline`.
- WebKitGTK no lee bien blobs grandes de IndexedDB; el motor (`KaraokeBackingEngine.prepareMedia`) reintenta con una copia en memoria.
- El CSS de cada pantalla vive en su archivo; los márgenes del iPhone son `--safe-top/right/bottom/left` (`tokens.css`), no `env()` directo.

## Pendiente

- [ ] Quedan 7 canciones libres sin versión sin voz: jonathan-coulton-when-you-go, joshua-morin-on-the-run, shearer-consequence-of-dawn, shearer-in-my-hand, steven-dunston-northern-star, systemabsturz-verdachtig, the-wasteland-wailers-dare-master. Se hacen con `scripts/separate-voice-batch.py` (modelo UVR-MDX-NET-Inst_HQ_3 en ONNX, unos 3 min cada una sin GPU; las rutas del guion apuntan a `/tmp/sep`) y se añaden con `node scripts/add-voice-free.mjs <carpeta>`.
- [ ] **Lo primero:** pasar `npx playwright test` entera. No se ha terminado de pasar con estos cambios: de 112 pruebas elegidas se ejecutaron las 20 primeras, sin fallos, y se paró. Los recorridos (`tests/helpers/journeys.js`) y los identificadores viejos ya están cambiados, pero sin comprobar. Pueden fallar por identificadores que ya no existen: `app.spec.js`, `iron-man`, `neural-dsp-looper`, `offline-app`, `progressive-workspace`, `smart-band-arcade`, `tool-lifecycle`, `tools-accessibility`, `studio-experience`, `voice-removal`, `catalog-audit`, `helpers/journeys.js`. Cambios: `#btnPlaySingToggle` y `.btn-mode-toggle` → `#btnModePlay`, `#btnModeSing`, `#btnToggleScoreView` dentro de `nav.song-modes`; `#singMusic` y `#btnCloseSingMusic` → `#singSettings` y `#btnCloseSingSettings` (pestañas Música, Letra y notas, Micrófono); las páginas de herramientas se cierran con `[data-back]` y las hojas con `.tc-sheet-close`.
- [ ] Prueba automática de actualización (`tests/update.spec.js`): abrir la app con una versión, publicar otra y comprobar que nunca se mezclan CSS y HTML de dos versiones. `playwright.config.js` ya la espera en iPhone, Safari, Firefox y Android.
- [ ] Pasar `tests/screens.spec.js` (detector de solapes de `tests/helpers/screen-audit.js`) también con el tema oscuro, y añadirle las herramientas una a una.
- [ ] Gestor de archivos propios: ver, renombrar y borrar partituras, audios y versiones sin voz guardadas, con lo que ocupa cada una.
- [ ] Las 6 canciones libres cuya pista sin voz venía en `.ogg` no suenan en iPhones antiguos: convertirlas a MP3.
- [ ] Tras publicar, repetir en el iPhone de Eneko: abrir, tocar «Actualizar» si sale, y mirar cantar, partitura y aprender.

## Ideas para después

- Subir la precisión del encaje de letra cuando no hay conexión (ahora acierta 95 % de las líneas con letra sincronizada y 68 % solo con la hoja): usar también los acordes que suenan en cada línea para elegir el desfase.
- Lista de canciones parecidas desde los tres puntos de cada canción (`songs.similar` ya existe).
- Retos de canto por semanas y resumen de progreso (los datos ya están en `src/learn/Progress.js`).
- Un profesor que responda preguntas con IA necesitaría un servicio de pago y conexión: decidirlo con Eneko.
