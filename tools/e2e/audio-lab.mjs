// Run from the repo root after building frontend/dist. No shared user profile.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
});
const dir = 'tools/e2e/artifacts/audio-lab';
await mkdir(dir, { recursive: true });
try {
  const server = await preview({ root: 'frontend', preview: { host: '127.0.0.1', port: 0, open: false } });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
    page.on('console', msg => { if (msg.type() === 'error') { errors.push(msg.text()); console.error(msg.location().url, msg.text().slice(0, 180)); } });
    const root = server.resolvedUrls.local[0];
    const sim = await context.newPage();
    sim.on('pageerror', e => errors.push(e.message));
    await sim.addInitScript(() => {
      localStorage.setItem('fpvsim.motorMuted', 'true');
      localStorage.setItem('fpv_tutorial_seen', '1');
    });
    await sim.goto(root);
    await sim.waitForFunction(() => window.fpvSim);
    await page.goto(root + 'audiolab');
    await page.waitForFunction(() => window.fpvAudioLab);
    const get = p => p.evaluate(() => window.fpvMotorAudio.getParams());
    const before = await get(sim);
    await page.click('#btn-play');
    await page.waitForFunction(() => window.fpvMotorAudio.getState().voiceGain[0] > 0);
    for (const id of ['677833', '383904', '524331']) {
      await page.selectOption('#recording', id);
      await page.click('#btn-compare');
      await page.waitForFunction(id => document.getElementById('ref-source').href.includes(id), id);
      await page.click('#pair-clip');
      assert.equal(await page.inputValue('#craft-select'), id === '677833' ? 'micro_whoop' : 'nazgul5_v3');
      await page.click('#btn-ref-toggle');
      assert.ok(await page.evaluate(() => window.fpvAudioLab.monitoringRef()));
      await page.waitForTimeout(380);
      assert.match(await page.innerText('#level-info'), /dB ref/);
      await page.click('#btn-ref-toggle');
      assert.ok(!await page.evaluate(() => window.fpvAudioLab.monitoringRef()));
    }
    await page.screenshot({ path: dir + '/lab.jpg', quality: 92, fullPage: true });
    await page.click('#btn-play');
    await page.waitForFunction(() => window.fpvMotorAudio.getState().voiceGain.every(g => g < 0.001));
    await page.getByRole('slider', { name: 'ESC Whine' }).press('End');
    assert.equal((await get(page)).whine, 1);
    await page.waitForTimeout(400);
    assert.deepEqual(await get(sim), before);
    assert.equal(await page.evaluate(() => localStorage.getItem('fpvsim.audioParams')), null);
    await page.click('#btn-discard');
    assert.deepEqual(await get(page), before);
    await page.click('#btn-previous');
    await page.click('#btn-apply');
    await sim.waitForFunction(() => window.fpvMotorAudio.getParams().whine === 0.9528);
    await page.click('#btn-undo');
    await sim.waitForFunction(v => window.fpvMotorAudio.getParams().whine === v, before.whine);
    await page.click('#btn-audio');
    await page.click('#btn-audio');
    assert.equal(await page.evaluate(() => localStorage.getItem('fpvsim.motorMuted')), 'true');
    // Verify Wind Synth VST rack tab, CC0 wind clip pairing, and Wind live audition
    await page.click('#tab-plugin-wind');
    assert.ok(await page.evaluate(() => window.fpvAudioLab.isWindMode()));
    await page.selectOption('#recording', '665641');
    await page.click('#btn-compare');
    await page.waitForFunction(() => document.getElementById('ref-source').href.includes('665641'));
    await page.click('#pair-clip');
    await page.waitForTimeout(320);
    await page.screenshot({ path: dir + '/wind-lab.jpg', quality: 92, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log('Clip decoding, monitoring, pause, draft, cross-tab apply, undo, mute, wind VST rack and mobile width passed.');
  } finally { await server.close(); }
} finally { await browser.close(); }
