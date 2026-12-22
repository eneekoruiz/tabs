/** Temas de la app. «oled» es el nombre con el que siempre se ha guardado el de noche. */
export const THEMES = [
  { id: 'paper', label: 'Papel', className: 'theme-ivory' },
  { id: 'oled', label: 'Noche', className: 'theme-charcoal' },
  { id: 'amber', label: 'Ámbar', className: 'theme-amber' },
];
const KEY = 'app_visual_theme';
const find = id => THEMES.find(theme => theme.id === id) || THEMES[0];

export function storedTheme() {
  try { return find(localStorage.getItem(KEY)).id; } catch { return THEMES[0].id; }
}

/** Solo toca las clases del tema: el body lleva también otras, como la del modo directo. */
export function applyTheme(id = storedTheme()) {
  const theme = find(id);
  document.body.classList.remove(...THEMES.map(item => item.className));
  document.body.classList.add(theme.className);
  const meta = document.querySelector('meta[name="theme-color"]');
  const paper = getComputedStyle(document.body).getPropertyValue('--tc-paper').trim();
  if (meta && paper) meta.content = paper;
  return theme.id;
}

export function saveTheme(id) {
  const applied = applyTheme(id);
  try { localStorage.setItem(KEY, applied); } catch { /* Sin almacenamiento, dura lo que la visita. */ }
  return applied;
}
