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
const dir = 'tools/e2e/artifacts/library';
await mkdir(dir, { recursive: true });
try {
  const server = await preview({ root: 'frontend', preview: { host: '127.0.0.1', port: 0, open: false } });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
    page.on('console', msg => { if (msg.type() === 'error') { errors.push(msg.text()); console.error(msg.location().url, msg.text().slice(0, 180)); } });
    const root = server.resolvedUrls.local[0];
    await page.goto(root + 'library');
    const click = id => page.locator('#' + id).click();
    const name = () => page.locator('#info-name').innerText();
    const seed = () => page.locator('#seed').inputValue();
    const shot = async key => {
      await page.waitForTimeout(180);
      await page.screenshot({ path: dir + '/' + key + '.jpg', quality: 90 });
    };
    await page.locator('#list .active').waitFor();
    assert.equal(await name(), 'Square Gate');
    await shot('library');
    // Read the model region only, excluding hover styles and panel state.
    const preview = () => page.screenshot({ clip: { x: 310, y: 102, width: 645, height: 600 } });
    const first = await preview();
    await page.keyboard.press('ArrowDown');
    assert.equal(await name(), 'Flag Pylon');
    await page.keyboard.press('ArrowUp');
    assert.equal(await name(), 'Square Gate');
    await click('btn-reroll');
    assert.notEqual(await seed(), '1');
    await click('btn-col');
    await click('btn-spin');
    await page.waitForTimeout(300);
    await shot('orbit');
    await click('btn-reset');
    assert.equal(await seed(), '1');
    await page.waitForTimeout(150);
    const restored = await preview();
    assert.ok(first.equals(restored), 'Reset should restore the original camera and seed');
    const search = page.locator('#search');
    await search.fill('tower');
    await page.keyboard.press('ArrowDown');
    assert.equal(await name(), 'Antenna Tower');
    await page.keyboard.press('ArrowDown');
    assert.equal(await name(), 'Cooling Tower');
    await search.fill('no-such-name');
    await page.keyboard.press('ArrowUp');
    assert.equal(await name(), 'Cooling Tower');
    await search.fill('');
    await click('row-createWireSpan');
    assert.equal(await page.isDisabled('#btn-reroll'), true);
    await click('row-createWaterTower');
    await click('btn-col');
    await click('btn-model');
    await shot('solids');
    await page.locator('[data-type=cylinder]').click();
    assert.equal(await page.locator('[data-type=cylinder]').getAttribute('aria-pressed'), 'true');
    await page.locator('.win-close').click();
    await page.getByRole('button', { name: 'View', exact: true }).click();
    await page.locator('.menu-item').filter({ hasText: 'Asset inspector' }).click();
    assert.ok(await page.locator('#info').isVisible());
    await click('btn-reset');
    const rows = page.locator('#list .item');
    const count = await rows.count();
    await click('btn-col');
    for (let i = 0; i < count; i++) {
      await rows.nth(i).click();
      assert.equal(await name(), await rows.nth(i).textContent());
      assert.ok(Number.isFinite(parseInt(await page.locator('#info-triangles').innerText(), 10)));
      if (['Dutch Windmill', 'Gantry Crane', 'Hay Bales', 'Start Finish Arch'].includes(await name())) {
        await shot((await name()).toLowerCase().replaceAll(' ', '-'));
      }
    }
    await click('row-createTree');
    await click('btn-reset');
    await page.setViewportSize({ width: 960, height: 650 });
    await shot('small');
    assert.deepEqual(errors, []);
    console.log('Passed ' + count + ' library entries, keyboard, seed, orbit, reset, overlay isolation and window controls.');
  } finally {
    await server.close();
  }
} finally {
  await browser.close();
}
