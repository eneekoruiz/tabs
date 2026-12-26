# Transcripción: filtro de notas fantasma (referencias para Claude)

> Para Claude: esto lo dejó Helen a petición de Eneko el 2026-12-26, apilado
> sobre el PR #19 (`feat/piano-version-nota-a-nota`). Continúa desde aquí.

## La referencia externa

- Conversor MP3/WAV → MIDI de piano en el navegador:
  https://www.ixam.net/es/blog/2026/11/audio-to-midi-piano-guide/
  (actualización del 22 de diciembre de 2026)
- Su mejora relevante: **eliminar antes de guardar las teclas que no suenan
  en la grabación**. Es decir, un post-filtro que contrasta cada nota
  transcrita contra el audio y descarta las que no tienen actividad real.
- No se ha copiado código suyo: solo se ha adaptado la idea, implementada
  desde cero en este repo.

## Criterio duro de Eneko (no negociable)

- En **Aprender** debe salir **exactamente la versión del vídeo** de
  Instagram: misma dificultad y arreglo, con la URL del vídeo visible.
- **Ninguna transcripción se marca exacta sin verificación independiente.**
  Este filtro reduce notas falsas; no convierte una transcripción de
  Basic Pitch en la versión exacta. Sirve como contraste, no como sello.

## Lo implementado aquí

- `src/audio/GhostNoteFilter.js` — post-filtro puro, sin dependencias:
  - `noteEnergyRatio(note, samples, sampleRate)`: energía de Goertzel en la
    fundamental de la nota (más el primer armónico con medio peso) durante
    su ventana temporal, dividida por la energía total de la ventana.
  - `filterGhostNotes(notes, samples, sampleRate, {threshold = 0.08})`:
    devuelve `{kept, discarded, discardedCount}`; cada nota lleva su
    `energyRatio` para auditar qué se quitó y por qué. Umbral configurable.
  - Formato de nota compatible con la salida del pipeline Basic Pitch de
    Eneko: `{start, end, midi, amp}` en segundos.
- `tests/ghost-note-filter.unit.mjs` — tests sintéticos: nota real frente a
  fantasma, acorde real completo, umbral configurable y silencio total.

## Dónde encaja en el pipeline de Eneko

El pipeline de transcripción vive fuera del repo
(`~/workspace/tabs-transcripcion/pipeline.py`): descarga el audio del vídeo,
transcribe con Basic Pitch (`transcribe()`), limpia con `clean()`
(amp/duración/duplicados) y cuantiza a pasos aprendibles.

El filtro va **después de `clean()` y antes de cuantizar**: con el WAV mono
a 22050 Hz ya descargado, descartar las notas sin energía en su ventana y
registrar cuántas se descartan por canción en el resultado, igual que se
registra la evidencia. La versión JS de este repo sirve para el navegador;
para el pipeline Python, porta la misma fórmula de Goertzel (son ~20 líneas,
sin dependencias) o ejecútala con Node sobre el JSON de notas.

## Qué queda por hacer (para Claude)

1. Portar el filtro al pipeline Python y re-correr la transcripción de las
   186 versiones registrando descartadas por canción; comparar antes/después
   en unas pocas piezas conocidas a oído.
2. Calibrar el umbral (0.08 es un punto de partida sintético) con audio real
   de piano y de guitarra: ojo con notas graves con fundamental débil y con
   acordes densos, donde la razón por nota baja aunque la nota suene.
3. Valorar un modelo específico de piano como segunda opinión frente a
   Basic Pitch (decisión de Eneko pendiente) y el audio de las 6 piezas sin
   vídeo.
4. Nunca marcar una pieza como exacta por pasar este filtro: la exactitud
   sigue necesitando verificación independiente contra el vídeo.
