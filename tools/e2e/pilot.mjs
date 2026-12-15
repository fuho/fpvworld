// Browser regressions for the pilot experience. Run after building frontend/dist.
// Optional argument selects a single group, e.g. node tools/e2e/pilot.mjs controls.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const root = fileURLToPath(new URL('../../frontend/', import.meta.url));
const artifacts = fileURLToPath(new URL('./artifacts/pilot/', import.meta.url));
mkdirSync(artifacts, { recursive: true });

const groups = { controls };
const selected = process.argv[2] ? [process.argv[2]] : Object.keys(groups);
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
});
try {
  const server = await preview({ root, preview: { host: '127.0.0.1', port: 0, open: false } });
  try {
    for (const name of selected) {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
      page.setDefaultTimeout(7500);
      const failures = [];
      page.on('pageerror', err => failures.push(err.message));
      page.on('console', msg => { if (msg.type() === 'error') failures.push(msg.text()); });
      const go = async (query = '') => {
        await page.goto(server.resolvedUrls.local[0] + query);
        await page.waitForFunction(() => window.fpvSim && window.fpvRenderer &&
          document.getElementById('loading')?.style.display === 'none', null, { timeout: 30000 });
        await frames(page, 4);
      };
      try {
        await groups[name](page, go);
        assert.deepEqual(failures, []);
        console.log('PASS', name);
      } catch (e) {
        console.error('FAIL', name, failures, (await page.locator('body').innerText()).slice(0, 900));
        await shot(page, name + '-failed');
        throw e;
      } finally {
        await page.close();
      }
    }
  } finally {
    await server.close();
  }
} finally {
  await browser.close();
}

async function frames(page, count = 3) {
  await page.evaluate(async n => {
    for (let i = 0; i < n; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  }, count);
}
async function press(page, key) {
  await page.keyboard.press(key);
  await frames(page);
}
async function shot(page, name) {
  await page.screenshot({ path: artifacts + name + '.jpg', quality: 87 });
}
function state(page, id = 0) {
  return page.evaluate(i => window.fpvSim.get_drone_state(i), id);
}

async function controls(page, go) {
  await go('?scene=canyon');
  await page.locator('#landing-card-overlay').waitFor();
  await press(page, 'Space');
  assert.equal((await state(page)).armed, false, 'welcome cannot arm');
  await page.locator('#lc-free').click();
  await press(page, 'Shift+Slash');
  await page.locator('#help-overlay').waitFor();
  assert.equal(await page.locator('#keymap-view:visible, [data-win="spectral-view"]:visible').count(), 0);
  await shot(page, 'help');
  await press(page, 'Escape');
  await press(page, 'e');
  await page.locator('#course-picker-panel').waitFor();
  await press(page, 'Space');
  assert.equal((await state(page)).armed, false, 'course selection cannot arm');
  await press(page, 'Escape');
  await press(page, 'k');
  await page.locator('.km-key[data-action="toggleArm"]').click();
  await press(page, 'F2');
  await page.locator('.km-key.custom[data-action="toggleArm"]').waitFor();
  await press(page, 'Escape');
  await press(page, 'Space');
  assert.equal((await state(page)).armed, false, 'old key released');
  await press(page, 'F2');
  assert.equal((await state(page)).armed, true, 'binding works without reload');
  await go('?scene=canyon');
  await press(page, 'F2');
  assert.equal((await state(page)).armed, true, 'binding survives reload');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.fpvSim.get_drone_state(0).position.z > 3);
  await press(page, 'r');
  await page.keyboard.down('w'); // auto-repeat, still physically held
  await page.keyboard.up('w');
  await press(page, 'F2');
  await page.waitForTimeout(1400);
  const reset = await state(page);
  assert.equal(reset.armed, true);
  assert.ok(reset.position.z < 0.6, 're-arm stays on the launch pad');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.fpvSim.get_drone_state(0).position.z > 3);
  await page.keyboard.up('w');
  await press(page, '2');
  await press(page, 'F2');
  await page.waitForTimeout(900);
  const other = await state(page, 1);
  assert.equal(other.armed, true);
  assert.ok(other.position.z < 0.6, 'drone selection clears throttle');
}
