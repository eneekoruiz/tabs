# Tabs & Chords · Reproductor de Tablaturas y Afinador Cromático

Reproductor interactivo de tablaturas para guitarra y bajo, visualizador de acordes y afinador cromático de alta precisión con funcionamiento 100% offline en el navegador.

- **Documentación de arquitectura:** [DeepWiki - tabs](https://deepwiki.com/eneekoruiz/tabs)

## Propósito y Valor Técnico

Aplicación de música orientada a músicos y estudiantes que necesitan una herramienta de ensayo completa (partitura interactiva, tablaturas multicanal, metrónomo y afinación) sin interrupciones, sin publicidad invasiva y con disponibilidad total sin conexión a internet.

- **Motor de Notación y Playback Interactivo:** Utiliza AlphaTab integrado con la Web Audio API para reproducir archivos Guitar Pro y MusicXML con soundfonts realistas en el navegador, permitiendo cambiar el tempo en tiempo real, aislar pistas (mute/solo) y reproducir compases en bucle para práctica.
- **Afinador Cromático en Tiempo Real:** Algoritmo de detección de tono por microfonía basado en el método MPM (McLeod Pitch Method) mediante la librería Pitchy, procesado dentro de un AudioWorklet para ofrecer precisión sub-cent y respuesta inmediata sin retraso audible.
- **Cantar con tres bases a elegir:** una banda que toca los acordes de la canción con instrumentos grabados de verdad, el original de tu propio archivo con la voz quitada en el dispositivo (WebAssembly, sin subir nada) o un karaoke grabado. La letra con tiempos se busca en LRCLIB y se encaja con lo que se oye cantar en tu grabación; si no existe, se marca tocando la pantalla.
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
| Red que separa la voz | [Spleeter](https://github.com/deezer/spleeter), Deezer | código MIT |
| Codificador MP3 | [Shine](https://github.com/toots/shine) (`scripts/voice/shine.tar.gz`, tal como se compila aquí) | LGPL 2.0 o posterior |
| Letras con tiempos | [LRCLIB](https://lrclib.net/), se piden al cantar y se guardan solo en el dispositivo | — |
| Canciones de práctica | [UltraStar Deluxe](https://github.com/UltraStar-Deluxe/songs), licencia en la carpeta de cada una | Creative Commons |
| Detección de tono | [Pitchy](https://github.com/ianprime0509/pitchy), Ian Johnson | MIT |
| Tablaturas | [alphaTab](https://www.alphatab.net/), Daniel Kuschny y colaboradores | MPL 2.0 |
| Tipografía de los títulos | [Fraunces](https://github.com/undercasetype/Fraunces), The Fraunces Project Authors | OFL 1.1 |
