/**
 * Los paquetes en que se reparte lo que se guarda en el dispositivo, en el orden en que se bajan. Qué archivos
 * lleva cada uno lo decide `scripts/offline/files.mjs`.
 * `app` es lo mínimo para abrirla y buscar. Los opcionales pesan mucho: solo se bajan si se piden.
 */
export const PACKS = Object.freeze([
  { id: 'app', name: 'La app', about: 'Pantallas, buscador, afinador y metrónomo' },
  { id: 'cancionero', name: 'El cancionero', about: 'Los acordes de todas las canciones' },
  { id: 'partituras', name: 'Partituras', about: 'Leer y oír archivos de Guitar Pro y MusicXML' },
  { id: 'banda', name: 'La banda', about: 'Los instrumentos que te acompañan' },
  { id: 'voz', name: 'Quitar la voz', about: 'Para cantar sobre tus propias grabaciones' },
  { id: 'melodias', name: 'Melodías para cantar', about: 'Con ellas se puntúa cada nota' },
  { id: 'karaoke', name: 'Karaoke grabado', about: 'Las bases y las voces de las canciones que lo traen', isOptional: true },
]);
