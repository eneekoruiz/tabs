import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { choose, openKaraoke, openSingMusic, openSingSettings, openTool, waitForSong } from './helpers/journeys.js';
import fs from 'node:fs/promises';
import path from 'node:path';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
async function audit(page,name,info) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), name+' overflow').toBe(true);
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  await info.attach(name+'-accessibility.json',{body:JSON.stringify(result.violations,null,2),contentType:'application/json'});
  expect(result.violations,name+' accessibility').toEqual([]);
  await page.screenshot({path:info.outputPath(name+'.png')});
}
for(const width of [375,768,1440])test('essentials and advanced controls across every screen at '+width+'px',async({page},info)=>{
  test.setTimeout(180000);await page.setViewportSize({width,height:900});const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');await expect(page.locator('.song-row').first()).toBeVisible({timeout:30000});
  await expect(page.locator('#exploreSearchInput')).toBeVisible();
  await audit(page,'home',info);
  await page.locator('#btnSongFilters').click();await expect(page.getByRole('dialog',{name:'Filtros'})).toBeVisible();await page.waitForTimeout(350);await audit(page,'filters',info);await page.keyboard.press('Escape');await expect(page.locator('#btnSongFilters')).toBeFocused();
  const back=page.locator('#explore-view-container [data-back]');
  for(const [place,name] of [['known','Con los acordes que sabes'],['artists','Artistas'],['karaoke','Para cantar']]){
    await page.locator(`[data-place*="${place}"]`).click();await expect(page.getByRole('heading',{name,level:1})).toBeVisible();await expect(page.locator('#explore-view-container [data-screen="page"] :is(.song-row, .artist-row)').first()).toBeVisible();await audit(page,place,info);
    if(place!=='karaoke')await back.click();
  }
  await choose(page,'karaokeKind','melody');await page.locator('#karaokeSearch').fill('Adele');await expect(page.locator('#explore-view-container [data-screen="page"]')).toContainText('Hello');await back.click();
  await page.locator('#btnAddSong').click();await expect(page.locator('#songImporterForm')).toBeVisible();await page.waitForTimeout(350);await audit(page,'add-song',info);await page.keyboard.press('Escape');await expect(page.locator('#addSong')).toHaveCount(0);
  await page.locator('.nav-tab-btn[data-tab="library"]').click();await expect(page.locator('#btnCreateSetlist')).toBeVisible();await audit(page,'library',info);
  await page.locator('.nav-tab-btn[data-tab="tools"]').click();await expect(page.locator('.main-tools [data-tool]')).toHaveCount(4);await audit(page,'tools',info);
  await openTool(page,'metronome');await expect(page.locator('#btnToggleMetronome')).toBeVisible();expect(await page.locator('#toolModalHost > div').evaluate(e=>getComputedStyle(e).position)).toBe('static');await audit(page,'metronome',info);
  await page.locator('#toolAdvanced > summary').click();await expect(page.locator('.metro-pill-btn').first()).toBeVisible();await page.locator('#btnCloseToolModal').click();await expect(page.locator('[data-tool="metronome"]')).toBeFocused();
  await openTool(page,'dictionary');await page.locator('#selDictRoot').focus();await page.locator('#selDictRoot').selectOption('D');await page.locator('#selDictQuality').focus();await page.locator('#selDictQuality').selectOption('m7');await expect(page.locator('.dict-chord-title-big')).toHaveText('Dm7');await expect(page.locator('#selDictQuality')).toBeFocused();await expect(page.locator('.dict-svg-viewport svg')).toBeVisible();await audit(page,'dictionary',info);await page.locator('#btnCloseToolModal').click();
  await page.locator('.nav-tab-btn[data-tab="settings"]').click();await expect(page.locator('[data-segmented="settingsInstrument"]')).toBeVisible();await audit(page,'settings',info);await choose(page,'settingsTuning','432');
  await page.locator('.nav-tab-btn[data-tab="explore"]').click();await page.locator('.song-row-open').first().click();await waitForSong(page);await audit(page,'song',info);
  await page.locator('#btnMoreOptions').click();const menu=page.locator('#lyricsToolsBottomSheetOverlay');await expect(menu.getByRole('dialog')).toHaveAttribute('aria-modal','true');expect(await menu.evaluate(e=>getComputedStyle(e).position)).toBe('fixed');await expect(page.locator('#btnSongCapoUp')).toBeVisible();await page.waitForTimeout(350);await audit(page,'song-menu',info);await page.locator('#btnCloseToolsSheet').click();await expect(page.locator('#btnMoreOptions')).toBeFocused();
  await page.locator('#btnPlaySingToggle').click();await expect(page.locator('#btnKaraokeMic')).toBeVisible();await expect(page.locator('#btnSingPlayPause')).toBeVisible();await audit(page,'karaoke',info);
  await openSingSettings(page);await expect(page.locator('[data-segmented="singMargin"]')).toBeVisible();await page.waitForTimeout(350);await audit(page,'sing-settings',info);await page.locator('#btnCloseSingSettings').click();await expect(page.locator('#btnSingSettings')).toBeFocused();
  await openSingMusic(page);await expect(page.locator('[name="bandStyle"]')).toHaveCount(12);await page.waitForTimeout(350);await audit(page,'sing-music',info);await page.locator('#btnCloseSingMusic').click();await expect(page.locator('#btnSingMusic')).toBeFocused();expect(errors).toEqual([]);
});
test('all bundled public references parse with valid timing and retain traceable provenance',async({page},info)=>{
  test.setTimeout(120000);await page.goto('/tests/fixtures/audio-harness.html');
  const result=await page.evaluate(async()=>{
    const {getPublicVocalReferences,loadPublicVocalReference}=await import('/src/data/PublicVocalReferences.js');const {parseVocalReference}=await import('/src/audio/VocalReference.js');const refs=await getPublicVocalReferences();let notes=0;
    for(const ref of refs){const file=await loadPublicVocalReference(ref),parsed=parseVocalReference(await file.text());if(parsed.vocalMelody.length!==ref.noteCount||parsed.referenceInfo.sourceType!=='community_transcription'||!parsed.referenceInfo.sourceUrl)throw Error(ref.title);notes+=parsed.vocalMelody.length;}return {references:refs.length,notes};
  });expect(result.references).toBeGreaterThan(500);expect(result.notes).toBeGreaterThan(100000);await info.attach('public-reference-summary.json',{body:JSON.stringify(result),contentType:'application/json'});
});
test('ready licensed song plays with supplied notes, lyrics, instrumental and recovery', async ({ page }, info) => {
  test.setTimeout(120000);
  const status = page.locator('#singBaseStatus');
  const read = key => page.evaluate(name => window.__ACTIVE_LYRICS_VIEW__.backing[name], key);
  const notes = () => page.evaluate(() => window.__PITCH_LANE_INSTANCE__?.targetBlocks.length);
  await page.goto('/');
  await openKaraoke(page, 'Stay With Me');
  await expect(page.locator('#pitchLaneCanvas')).toBeVisible({ timeout: 30000 });
  await expect(status).toContainText('Grabación sin voz');
  await expect.poll(notes).toBe(373);
  await expect.poll(() => read('ready')).toBe(true);
  const duration = await read('durationMs');
  expect(duration).toBeGreaterThan(180000);
  await page.locator('#btnSingPlayPause').click();
  await expect.poll(() => read('currentTimeMs'), { timeout: 30000 }).toBeGreaterThan(2100);
  await expect(page.locator('.sing-line').first()).toBeVisible();
  await page.locator('#btnSingPlayPause').click();

  // De la pista sola a la grabación con voz, y vuelta: es la misma toma, con las mismas notas.
  // Al elegir, la hoja se cierra sola: la etiqueta se toca sin esperar a verla marcada.
  const pick = async value => { await openSingMusic(page); await page.locator(`label:has(> input[name="practiceAudio"][value="${value}"])`).click(); };
  await pick('original');
  await expect(status).toContainText('Grabación con la voz original', { timeout: 30000 });
  await expect.poll(() => read('ready')).toBe(true);
  const originalDuration = await read('durationMs');
  expect(Math.abs(duration - originalDuration)).toBeLessThan(100);
  await expect.poll(notes).toBe(373);
  await pick('instrumental');
  await expect(status).toContainText('Grabación sin voz', { timeout: 30000 });

  await page.reload();
  await page.locator('[data-resume]').click();
  await expect(page.locator('#pitchLaneCanvas')).toBeVisible();
  await expect(status).toContainText('Grabación sin voz');
  await expect.poll(notes).toBe(373);
  await info.attach('ready-song.json', { body: JSON.stringify({ duration, originalDuration, notes: 373 }), contentType: 'application/json' });
});
