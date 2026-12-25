// Ninguna pantalla puede tener textos encimados, cosas que se salen ni textos cortados: en ningún navegador ni tamaño.
import { expect, test } from '@playwright/test';
import { auditScreen } from './helpers/screen-audit.js';
import { installSinger } from './helpers/singer.js';

const go = (page, view, place) => page.evaluate(async ([view, place]) => { const { appHistory } = await import('/src/ui/AppHistory.js'); document.querySelectorAll('.tc-sheet-close').forEach(button => button.click()); appHistory.go(view, place || undefined); }, [view, place]);
const open = (page, song) => page.evaluate(async song => { const { openSong } = await import('/src/ui/OpenSong.js'); await openSong(song); }, song);
const closeSheet = async page => { const close = page.locator('.tc-sheet.is-open .tc-sheet-close').last(); if (await close.count()) { await close.click(); await expect(page.locator('.tc-sheet.is-open')).toHaveCount(0); } };

async function start(page) {
  await page.addInitScript(() => localStorage.setItem('tc_mic_allowed', '1')); const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await page.evaluate(installSinger); await expect(page.locator('.song-row').first()).toBeVisible({ timeout: 40000 }); return errors;
}
async function look(page, name) { await expect.poll(() => page.evaluate(auditScreen), { message: name, timeout: 6000 }).toEqual([]); }

test('las pantallas de fuera se ven enteras y sin solapes', async ({ page }) => {
  test.setTimeout(120000); const errors = await start(page); await look(page, 'inicio');
  for (const place of [{ known: true }, { karaoke: true }, { genres: true }, { genre: 'Rock' }, { artists: true }]) { await go(page, 'explore', place); await look(page, JSON.stringify(place)); }
  for (const view of ['library', 'tools', 'settings']) { await go(page, view); await look(page, view); }
  expect(errors).toEqual([]);
});

test('una canción se ve entera en todos sus modos: letra, partitura, cantar y aprender', async ({ page }) => {
  test.setTimeout(180000); const errors = await start(page); await open(page, { title: 'The A Team', artist: 'Ed Sheeran' }); await expect(page.locator('#btnModeSing')).toBeVisible(); await look(page, 'canción');
  await page.locator('#btnMoreOptions').click(); await look(page, 'menú'); await closeSheet(page);
  await page.locator('#btnToggleScoreView').click(); await expect(page.locator('#alphatab svg').first()).toBeVisible({ timeout: 40000 }); await look(page, 'partitura');
  await page.locator('#btnModeSing').click(); await expect(page.locator('#btnSingPlayPause')).toBeVisible(); await look(page, 'cantar');
  await page.locator('#btnSingSettings').click(); await look(page, 'ajustes de cantar'); await closeSheet(page);
  await page.locator('#btnLearnSong').click(); await expect(page.locator('.piano-piece')).toBeVisible(); await look(page, 'aprender');
  await page.locator('label:has(input[name="learnWith"][value="voice"])').click(); await look(page, 'aprender a cantar');
  // Aprender a cantar lleva a la misma pantalla de cantar, ya por frases.
  await page.locator('[data-sing="phrases"]').click(); await expect(page.locator('#singerPitchNoteLabel')).toContainText('Dale al play', { timeout: 20000 }); await expect(page.locator('#btnSingPhrases')).toHaveAttribute('aria-pressed', 'true'); await look(page, 'por frases');
  expect(errors).toEqual([]);
});

test('traer canciones de otro sitio las guarda en un repertorio', async ({ page }) => {
  await start(page); await go(page, 'library'); await page.locator('#btnImportSongs').click();
  await page.locator('.import-songs textarea').fill('Oasis - Wonderwall\nHey Jude - The Beatles\nNadie - Nada de nada'); await page.locator('[data-text]').click();
  await expect(page.locator('.import-count')).toContainText('2 de 3'); await look(page, 'encontradas'); await page.locator('[data-save]').click(); await expect(page.locator('.setlists')).toContainText('Mis canciones', { timeout: 20000 });
});
