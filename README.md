# Tabs & Chords · Reproductor de Tablaturas y Afinador Cromático

Reproductor interactivo de tablaturas para guitarra y bajo, visualizador de acordes y afinador cromático de alta precisión con funcionamiento 100% offline en el navegador.

- **Documentación de arquitectura:** [DeepWiki - tabs](https://deepwiki.com/eneekoruiz/tabs)

## Propósito y Valor Técnico

Aplicación de música orientada a músicos y estudiantes que necesitan una herramienta de ensayo completa (partitura interactiva, tablaturas multicanal, metrónomo y afinación) sin interrupciones, sin publicidad invasiva y con disponibilidad total sin conexión a internet.

- **Motor de Notación y Playback Interactivo:** Utiliza AlphaTab integrado con la Web Audio API para reproducir archivos Guitar Pro y MusicXML con soundfonts realistas en el navegador, permitiendo cambiar el tempo en tiempo real, aislar pistas (mute/solo) y reproducir compases en bucle para práctica.
- **Afinador Cromático en Tiempo Real:** Algoritmo de detección de tono por microfonía basado en el método MPM (McLeod Pitch Method) mediante la librería Pitchy, procesado dentro de un AudioWorklet para ofrecer precisión sub-cent y respuesta inmediata sin retraso audible.
- **Cantar con tres bases a elegir:** una banda que toca los acordes de la canción con instrumentos grabados de verdad, el original de tu propio archivo con la voz quitada en el dispositivo (WebAssembly, sin subir nada) o un karaoke grabado. La letra con tiempos se busca en LRCLIB y se encaja con lo que se oye cantar en tu grabación; si no existe, se marca tocando la pantalla.
- **Aprender piano con un profesor:** notas que caen, modo de espera y lecciones que se adaptan a cómo se toca: si una frase se atasca, baja la velocidad y manda un ejercicio con esas notas. Escucha un piano real por el micrófono, un teclado MIDI o la pantalla, y sirve con lecciones propias, los acordes de cualquier canción o archivos MIDI, MusicXML y Guitar Pro. Las decisiones salen de reglas y el análisis se hace en el dispositivo (`src/piano`).
- **Varias versiones de cada canción:** al entrar se elige cuál tocar (los acordes de la biblioteca, una sacada de un vídeo con su enlace o una propia), y a las de vídeo se les pueden poner sus notas o su tablatura para aprenderlas. La lista está en `assets/data/videos`.
- **Arquitectura PWA Offline:** Catálogo de canciones, muestras de audio y fuentes tipográficas musicales cacheados en el cliente para permitir ensayos en locales sin cobertura o modo avión.
- **Auditoría de Calidad y Accesibilidad:** Suite de pruebas automatizadas con Playwright y auditorías de accesibilidad WCAG con `@axe-core/playwright`.

## Stack Técnico

- **Frontend:** JavaScript vanilla (ES6+), HTML5, Tailwind CSS
- **Audio & DSP:** Web Audio API, `pitchy` (McLeod Pitch Method)
- **Motor de Tablaturas:** AlphaTab (`@coderline/alphatab`)
- **Calidad & Testing:** Playwright, `@axe-core/playwright`, Selenium WebDriver
- **Empaquetado de Escritorio (Opcional):** Tauri CLI

## Puesta en Marcha Local

### Prerrequisitos

- Node.js 18+

### Instalación y Ejecución

```bash
git clone https://github.com/eneekoruiz/tabs.git
cd tabs
npm install

# Iniciar servidor local de desarrollo (puerto 3000)
npm run dev

# Ejecutar suite de pruebas de audio y accesibilidad
npm test
```

## Créditos y Licencias

La app los muestra también en **Ajustes → Créditos** (`src/ui/CreditsSheet.js`). Las grabaciones están recortadas, igualadas de volumen y comprimidas; las recetas para rehacerlas están en `scripts/band` y `scripts/voice`.

| Qué | De quién | Licencia |
| --- | --- | --- |
| Guitarra acústica | [Martin HD-28](https://github.com/sfzinstruments/Discord-SFZ-GM-Bank), Jeff Learman | CC0 |
| Guitarra eléctrica | [EGFxSet](https://zenodo.org/records/7044411), Hegel Pedroza, Gerardo Meza, Iran R. Roman | CC BY 4.0 |
| Guitarra española, ukelele y órgano | [FreePats](https://freepats.zenvoid.org/) | CC0 |
| Bajos | [Swagbass](https://shop.karoryfer.com/pages/free-swagbass) y [Growlybass](https://github.com/sfzinstruments/karoryfer.growlybass), Karoryfer Samples | CC0 |
| Piano | [Salamander Grand Piano V3](https://github.com/sfzinstruments/SalamanderGrandPiano), Alexander Holm | CC BY 3.0 |
| Cuerdas | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE), Versilian Studios | CC0 |
| Batería | [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums), Versilian Studios | CC0 |
| Batería de rock y bombo | [MuldjordKit](https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html), Lars Muldjord | CC BY 4.0 |
| Ritmos de batería | [Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove), Google Magenta | CC BY 4.0 |
| Rasgueos y arpegios | [GuitarSet](https://zenodo.org/records/3371780), Xi, Bittner, Pauwels, Ye y Bello | CC BY 4.0 |
| Acordes de la mayoría de las canciones | [Chordonomicon](https://huggingface.co/datasets/ailsntua/Chordonomicon) ([artículo](https://arxiv.org/abs/2410.22046)), Kantarelis, Liolitsas, Thomas, Lyberatos, Dervakos y Stamou | CC BY-NC 4.0 |
| Duración de los acordes | [Lakh MIDI Dataset](https://colinraffel.com/projects/lmd/), Colin Raffel, «Learning-Based Methods for Comparing Sequences, with Applications to Audio-to-MIDI Alignment and Matching», tesis doctoral, 2016 | CC BY 4.0 |
| Canciones medidas y contraste | [Hooktheory TheoryTab](https://github.com/chrisdonahue/sheetsage), reunido por Donahue, Thickstun y Liang ([artículo](https://arxiv.org/abs/2212.01884)) | CC BY-NC-SA 3.0 |
| Análisis de acordes hechos a mano | [ChoCo](https://github.com/smashub/choco), de Berardinis, Meroño Peñuela, Poltronieri y Presutti, con los de McGill Billboard, Isophonics, Rolling Stone y uspop2002 | CC BY 4.0 |
| Otras canciones en inglés | [melodyGPT-song-chords](https://huggingface.co/datasets/lluccardoner/melodyGPT-song-chords-text-1), lluccardoner | MIT |
| Villancicos | Contrastados con [The Open Hymnal Project](https://openhymnal.org/) | dominio público |
| Título, género, tempo, duración y popularidad | [spotifymusic_73countries](https://huggingface.co/datasets/VictorHu0602/spotifymusic_73countries) (Apache 2.0), [spotify-tracks-dataset](https://huggingface.co/datasets/maharshipandya/spotify-tracks-dataset) (BSD), [almost-a-million-spotify-tracks](https://huggingface.co/datasets/Exgeds/almost-a-million-spotify-tracks) (CC BY 4.0), [Spotify Dataset 1921-2020](https://www.kaggle.com/datasets/yamaerenay/spotify-dataset-19212020-600k-tracks) ([CDLA-Sharing 1.0](https://cdla.dev/sharing-1-0/)) | las indicadas |
| Nombres de los artistas | [Wikidata](https://www.wikidata.org/) | CC0 |
| Red que separa la voz | [Spleeter](https://github.com/deezer/spleeter), Deezer | código MIT |
| Codificador MP3 | [Shine](https://github.com/toots/shine) (`scripts/voice/shine.tar.gz`, tal como se compila aquí) | LGPL 2.0 o posterior |
| Letras con tiempos | [LRCLIB](https://lrclib.net/), se piden al cantar y se guardan solo en el dispositivo | — |
| Canciones de práctica | [UltraStar Deluxe](https://github.com/UltraStar-Deluxe/songs), licencia en la carpeta de cada una | Creative Commons |
| Detección de tono | [Pitchy](https://github.com/ianprime0509/pitchy), Ian Johnson | MIT |
| Tablaturas | [alphaTab](https://www.alphatab.net/), Daniel Kuschny y colaboradores | MPL 2.0 |
| Tipografía de los títulos | [Fraunces](https://github.com/undercasetype/Fraunces), The Fraunces Project Authors | OFL 1.1 |

De las colecciones de acordes solo se toman los nombres de los acordes y su duración, nunca la melodía, el arreglo ni la letra; se han pasado al formato de la app y contrastado entre sí. **Chordonomicon y Hooktheory no permiten un uso comercial**, y Hooktheory (CC BY-NC-SA 3.0) y Spotify Dataset 1921-2020 (CDLA-Sharing 1.0) piden compartir lo derivado con su misma licencia: `assets/data/library` se comparte en esas condiciones y la app no puede venderse con ella dentro.
