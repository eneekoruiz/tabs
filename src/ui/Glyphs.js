/**
 * Iconos de trazo propios, dibujados con la misma línea en toda la app.
 * Sustituyen a los emojis: cada sistema los pinta distinto y no siguen el color del tema.
 */
const PATHS = {
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  more: '<circle cx="12" cy="5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none"/>',
  minus: '<path d="M6 12h12"/>',
  plus: '<path d="M6 12h12M12 6v12"/>',
  play: '<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>',
  restart: '<path d="M6.5 5.500v13"/><path d="M18 6v12l-8.500-6z" fill="currentColor"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12" stroke-width="3"/>',
  scroll: '<path d="M5 6h14M5 10.5h14M5 15h7"/><path d="M17 13v7m-3-3 3 3 3-3"/>',
  metronome: '<path d="M7 20 10 4h4l3 16zM6 20h12"/><path d="m12 15 5-8"/>',
  stand: '<path d="M5 4h14l-1.2 9H6.200z"/><path d="M12 13v7m-3.500 0h7"/><path d="M9 7.500h6M9.200 10h5.600"/>',
  tuner: '<path d="M4 16a8 8 0 0 1 16 0"/><path d="m12 16 3-6M12 5v1.500M6.300 8l1 1M17.700 8l-1 1"/>',
  import: '<path d="M12 4v11M7.500 10.800 12 15.300l4.500-4.500M5 19.500h14"/>',
  record: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.500" fill="currentColor" stroke="none"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.500" fill="currentColor"/>',
  share: '<path d="M12 15V4m-4 4 4-4 4 4"/><path d="M6 12v7h12v-7"/>',
  print: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2"/><path d="M7 14h10v6H7z"/>',
  loop: '<path d="M7 7h9a4 4 0 0 1 4 4v1M17 17H8a4 4 0 0 1-4-4v-1"/><path d="m10 4-3 3 3 3M14 20l3-3-3-3"/>',
  band: '<ellipse cx="12" cy="9" rx="7" ry="3"/><path d="M5 9v7c0 1.700 3.100 3 7 3s7-1.300 7-3V9"/><path d="m4 3 5 4M20 3l-5 4"/>',
  voice: '<rect x="9.500" y="3.500" width="5" height="10" rx="2.500"/><path d="M6 11a6 6 0 0 0 12 0M12 17v3.500"/>',
  wave: '<path d="M4 12v1M7.200 9v7M10.400 5v14M13.600 8v9M16.800 10.500v4M20 12v1"/>',
  game: '<path d="M8 8h8a5 5 0 0 1 5 5c0 2.500-1 4-2.500 4S16 15 15 15H9c-1 0-2 2-3.500 2S3 15.500 3 13a5 5 0 0 1 5-5z"/><path d="M8 11v3M6.500 12.500h3M15.500 11.500h.01M17 13.500h.01"/>',
  chart: '<path d="M5 19V9M10 19V5M15 19v-7M20 19v-4"/>',
  pedal: '<rect x="6" y="3.500" width="12" height="17" rx="2"/><circle cx="9.500" cy="8" r="1.200"/><circle cx="14.500" cy="8" r="1.200"/><circle cx="12" cy="15.500" r="2.200"/>',
  sliders: '<path d="M6 4v16M12 4v16M18 4v16"/><path d="M4 9h4M10 15h4M16 7h4" stroke-width="2.600"/>',
  tabs: '<rect x="4" y="7" width="12" height="12" rx="1.500"/><path d="M8 7V5h12v12h-4"/>',
  midi: '<circle cx="12" cy="12" r="8.500"/><path d="M7.500 12h.01M9 8.500h.01M12 7.500h.01M15 8.500h.01M16.500 12h.01" stroke-width="2.400"/>',
  float: '<rect x="3.500" y="5" width="17" height="13" rx="2"/><path d="M12 11h6v5h-6z"/>',
  keyboard: '<rect x="3" y="7" width="18" height="11" rx="1.500"/><path d="M6.500 10.500h.01M10 10.500h.01M13.500 10.500h.01M17 10.500h.01M8 14.500h8"/>',
  file: '<path d="M7 3.500h7l4 4V20.500H7z"/><path d="M14 3.500v4h4M10 12h5M10 15.500h5"/>',
  book: '<path d="M5 4.500h11a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2z"/><path d="M5 18a2 2 0 0 1 2-2h11M9 8.500h5"/>',
  score: '<path d="M4 7h16M4 10.500h16M4 14h16M4 17.500h16"/><path d="M10 15.500V6.500l5-1v9" /><ellipse cx="8.600" cy="15.700" rx="1.700" ry="1.300" fill="currentColor"/><ellipse cx="13.600" cy="14.700" rx="1.700" ry="1.300" fill="currentColor"/>',
  chord: '<path d="M5 4.500h14" stroke-width="2.800"/><path d="M5 4.500v15.500M12 4.500v15.500M19 4.500v15.500M5 12.200h14M5 20h14"/><circle cx="12" cy="8.400" r="2.700" fill="currentColor" stroke="none"/>',
  strum: '<path d="M5 5.500h14M5 9.500h14M5 13.500h9"/><path d="M18 12v8m-3-3 3 3 3-3"/>',
  arpeggio: '<circle cx="6" cy="17" r="2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="18" cy="7" r="2" fill="currentColor" stroke="none"/><path d="M4 20.500h16"/>',
  video: '<rect x="3.500" y="6" width="17" height="12" rx="2.500"/><path d="m10.500 9.500 4 2.500-4 2.500z" fill="currentColor"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  warning: '<path d="M12 4 3.500 19h17z"/><path d="M12 10v4.500M12 17h.01"/>',
  error: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500v5.500M12 16.200h.01"/>',
  note: '<path d="M10 17V5.500l8-1.500v11"/><ellipse cx="7.800" cy="17.200" rx="2.400" ry="1.900" fill="currentColor"/><ellipse cx="15.800" cy="15.200" rx="2.400" ry="1.900" fill="currentColor"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h9a6 6 0 0 1 0 12h-3"/>',
  trash: '<path d="M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13"/>',
  contrast: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  search: '<circle cx="10.800" cy="10.800" r="6.300"/><path d="m15.500 15.500 5 5"/>',
  star: '<path d="m12 4 2.450 5.100 5.550.750-4.050 3.900 1 5.550L12 16.600 7.050 19.300l1-5.550L4 9.850l5.550-.750z"/>',
  starred: '<path d="m12 4 2.450 5.100 5.550.750-4.050 3.900 1 5.550L12 16.600 7.050 19.300l1-5.550L4 9.850l5.550-.750z" fill="currentColor"/>',
  cloud: '<path d="M7 18.500a4 4 0 0 1-.600-7.950 5.600 5.600 0 0 1 10.900-.350A4.200 4.200 0 0 1 17 18.500z"/>',
  filters: '<path d="M4 7h9M19 7h1M4 17h3M13 17h7"/><circle cx="16" cy="7" r="2.500"/><circle cx="10" cy="17" r="2.500"/>',
  list: '<path d="M4.500 6.500h15M4.500 12h15M4.500 17.500h9"/>',
  next: '<path d="m9.500 5.500 6.500 6.500-6.500 6.500"/>',
  clock: '<circle cx="12" cy="12" r="8.200"/><path d="M12 7.500V12l3 2"/>',
  edit: '<path d="m5 19 1-4.200L15.800 5a1.700 1.700 0 0 1 2.400 0l.800.800a1.700 1.700 0 0 1 0 2.400L9.200 18z"/><path d="m14 7 3 3"/>',
  grip: '<path d="M6 9h12M6 15h12"/>',
  up: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  down: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  settings: '<path d="M5 7.500h14M5 16.500h14"/><circle cx="9" cy="7.500" r="2.200" fill="var(--tc-card, #fff)"/><circle cx="15" cy="16.500" r="2.200" fill="var(--tc-card, #fff)"/>',
  ear: '<path d="M7 9.500a5.200 5.200 0 0 1 10.400 0c0 3.600-3.400 4.500-3.400 7.500a2.700 2.700 0 0 1-5 1.300"/><path d="M9.800 9.700a2.400 2.400 0 0 1 4.800 0c0 1.400-1.600 1.700-1.600 3.200"/>',
  circle: '<circle cx="12" cy="12" r="8.200"/><circle cx="12" cy="12" r="3.600"/><path d="M12 3.800v4.600M12 15.600v4.600M3.800 12h4.600M15.600 12h4.600"/>',
  tools: '<path d="M8.500 3.500v5.500a3.500 3.500 0 0 0 7 0V3.500M12 12.500v5"/><circle cx="12" cy="19" r="1.500"/>',
  breath: '<path d="M4 9h9.500a2.600 2.600 0 1 0-2.500-3.300M4 13h13.500a2.700 2.700 0 1 1-2.600 3.500M4 17h6"/>',
  capo: '<path d="M4 8h16M4 12h16M4 16h16"/><rect x="9" y="4.500" width="5" height="15" rx="2" fill="currentColor" stroke="none"/>',
};

/** Marcado SVG de un icono; hereda el color del texto. */
export function glyph(name, size = 20) {
  const path = PATHS[name];
  if (!path) return '';
  return `<svg class="tc-glyph" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${path}</svg>`;
}

export default glyph;
