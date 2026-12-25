/**
 * Lo que no puede pasar en ninguna pantalla: texto encima de otro texto, cosas que se salen, texto cortado sin avisar o
 * textos que deberían estar ocultos y se ven. Se ejecuta dentro de la página, en cualquier navegador.
 * @returns {string[]} los problemas, en palabras; vacío si todo está en su sitio
 */
export function auditScreen() {
  const problems = []; const W = innerWidth; const H = innerHeight; const root = document.scrollingElement;
  const dialog = [...document.querySelectorAll('[aria-modal="true"], .tc-sheet.is-open, dialog[open]')].filter(node => node.offsetParent !== null || getComputedStyle(node).position === 'fixed').at(-1); const scope = dialog || document.body;
  const name = node => { const element = node.nodeType === 3 ? node.parentElement : node; const own = element.id ? `#${element.id}` : `${element.tagName.toLowerCase()}${[...element.classList].slice(0, 2).map(c => `.${c}`).join('')}`; return `${own} «${(node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}»`; };
  const isSeen = element => { for (let e = element; e && e !== document.documentElement; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < .05 || e.hidden || e.inert) return false; } return true; };
  if (root.scrollWidth > W + 1) problems.push(`La página se desborda a lo ancho: ${root.scrollWidth} de ${W}`);
  /** La parte de un texto que se ve de verdad, quitando lo que recortan sus contenedores. */
  const clip = (rect, element) => { let { left, right, top, bottom } = rect; for (let e = element; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const r = e.getBoundingClientRect(); if (s.overflowX !== 'visible') { left = Math.max(left, r.left); right = Math.min(right, r.right); } if (s.overflowY !== 'visible') { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); } } if (s.position === 'fixed') break; } return { left: Math.max(0, left), right: Math.min(W, right), top: Math.max(0, top), bottom: Math.min(H, bottom) }; };
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT); const texts = []; const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement; if (!node.textContent.trim() || !element || element.closest('script, style, noscript, option, .at-surface, svg') || !isSeen(element)) continue;
    const isHidden = element.closest('.sr-only, .visually-hidden');
    range.selectNodeContents(node); const rects = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1);
    if (isHidden) { const box = isHidden.getBoundingClientRect(); if (box.width > 3 && box.height > 3 && getComputedStyle(isHidden).clipPath === 'none' && getComputedStyle(isHidden).clip === 'auto') problems.push(`Se ve un texto que es solo para lectores: ${name(node)}`); continue; }
    for (const rect of rects) {
      const seen = clip(rect, element); if (seen.right - seen.left < 2 || seen.bottom - seen.top < 2) continue;
      // Cortado por un lado y sin puntos suspensivos ni desplazamiento a la vista.
      const holder = element.closest('button, a, label, h1, h2, h3, .chip') || element; const s = getComputedStyle(holder); const own = getComputedStyle(element);
      if (rect.right > W + 1.5 && !element.closest('[class*="chips"], .notebooks, .song-chips, .chord-strip, .letters') && s.textOverflow !== 'ellipsis' && own.textOverflow !== 'ellipsis' && !hasSideScroll(element)) problems.push(`Se sale por la derecha: ${name(node)}`);
      texts.push({ node, element, rect: seen, full: rect });
    }
  }
  function hasSideScroll(element) { for (let e = element; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) return true; } return false; }
  // Los botones contienen su texto.
  for (const button of scope.querySelectorAll('button, .chip, a.tc-button')) { if (!isSeen(button)) continue; const box = button.getBoundingClientRect(); if (!box.width || box.right < 0 || box.left > W || box.bottom < 0 || box.top > H) continue; if (button.scrollWidth > button.clientWidth + 4 && getComputedStyle(button).textOverflow !== 'ellipsis' && ![...button.querySelectorAll('*')].some(child => getComputedStyle(child).textOverflow === 'ellipsis')) problems.push(`El texto no cabe en el botón: ${name(button)} (${button.scrollWidth} en ${button.clientWidth})`); }
  // Texto encima de texto.
  const cells = new Map(); texts.forEach((text, i) => { for (let y = Math.floor(text.rect.top / 40); y <= Math.floor(text.rect.bottom / 40); y += 1) { if (!cells.has(y)) cells.set(y, []); cells.get(y).push(i); } });
  const told = new Set();
  for (const list of cells.values()) for (let a = 0; a < list.length; a += 1) for (let b = a + 1; b < list.length; b += 1) {
    const x = texts[list[a]]; const y = texts[list[b]]; if (x.node === y.node || x.element.contains(y.element) && x.element === y.element) continue;
    const w = Math.min(x.rect.right, y.rect.right) - Math.max(x.rect.left, y.rect.left); const h = Math.min(x.rect.bottom, y.rect.bottom) - Math.max(x.rect.top, y.rect.top); if (w < 3 || h < 5) continue;
    if (h < Math.min(x.full.height, y.full.height) * .38) continue; // los interlineados se rozan
    // Uno puede estar tapado del todo por una barra: solo cuenta si se ven los dos.
    const px = Math.max(x.rect.left, y.rect.left) + w / 2; const py = Math.max(x.rect.top, y.rect.top) + h / 2; const top = document.elementFromPoint(px, py); if (!top) continue;
    const under = [x, y].filter(({ element }) => !(element.contains(top) || top.contains(element))); if (under.length) { const stack = document.elementsFromPoint(px, py); const covered = under.some(({ element }) => { for (const e of stack) { if (e === element || element.contains(e)) return false; const bg = getComputedStyle(e).backgroundColor; if (bg !== 'transparent' && !/, 0\)$/.test(bg) && !e.contains(element)) return true; } return true; }); if (covered) continue; }
    const key = [name(x.node), name(y.node)].sort().join(' y '); if (!told.has(key)) { told.add(key); problems.push(`Se solapan ${key}`); }
  }
  return [...new Set(problems)].slice(0, 20);
}
