// Run from the repo root after building frontend/dist. No shared user profile.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
});
const dir = 'tools/e2e/artifacts/land-use';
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
    await page.goto(root + 'maps/editor.html');
    const click = selector => page.locator(selector).click();
    const summary = () => page.locator('#land-summary').innerText();
    const shot = name => page.screenshot({ path: dir + '/' + name + '.jpg', quality: 90 });
    await click('#land-tab');
    // Exercise a real brush stroke, undo it and return to the empty map.
    const box = await page.locator('#viewport canvas').first().boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx - 60, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 20, cy, { steps: 5 });
    await page.mouse.up();
    await click('#land-preview');
    assert.match(await summary(), /1 district/);
    await click('#land-preview');
    await click('#land-undo');
    await click('#land-sample');
    console.log(await summary());
    await shot('districts');
    await click('#land-apply');
    assert.match(await summary(), /APPLIED/);
    await page.keyboard.press('Control+z');
    assert.doesNotMatch(await summary(), /APPLIED/);
    await click('#land-redo');
    assert.match(await summary(), /APPLIED/);
    await click('#land-overlay');
    await click('#land-view');
    assert.equal(await page.locator('#land-view').innerText(), '2D view');
    await shot('scene');
    await click('#land-view');
    await page.keyboard.press('Control+s');
    const data = await page.evaluate(() => JSON.parse(localStorage.getItem('fpvsim.mapdoc.New Map')));
    assert.ok(data.infrastructure.sites.length > 0);
    assert.ok(data.landUse.some(Boolean));
    await page.keyboard.press('Control+n');
    assert.doesNotMatch(await summary(), /APPLIED/);
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByText('Open saved map…', { exact: true }).click();
    await page.locator('#saved-maps button[value=open]').click();
    await page.getByText(/APPLIED/).first().waitFor();
    await page.keyboard.press('Control+n');
    assert.doesNotMatch(await summary(), /APPLIED/);
    await page.locator('input[type=file]').setInputFiles({
      name: 'roundtrip.map.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
    });
    await page.getByText(/APPLIED/).first().waitFor();
    await page.keyboard.press('Control+t');
    await page.getByText(/Esc exit/).waitFor();
    await page.keyboard.down('w');
    await page.waitForTimeout(900);
    await page.keyboard.up('w');
    await shot('test-fly');
    await page.keyboard.press('Escape');
    await page.locator('#land-panel').waitFor();
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByText('Load built-in map ▸ Alder Valley', { exact: true }).click();
    await page.getByText(/1 bridge/).first().waitFor();
    await page.keyboard.press('g');
    await page.locator('#land-guide text').last().waitFor();
    assert.equal(await page.locator('#land-guide text').count(), 13);
    await shot('alder');
    await page.keyboard.press('Control+r');
    const course = await page.evaluate(() => JSON.parse(localStorage.getItem('fpvsim_courses'))['Alder Valley']);
    assert.equal(course.gates.length, 13);
    assert.ok(course.world.infrastructure.roads.some(r => r.bridges.length));
    await page.addInitScript(() => localStorage.setItem('fpv_tutorial_seen', '1'));
    await page.goto(root + '?customCourse=Alder%20Valley');
    await page.waitForFunction(() => window.fpvRenderer?.scene.getObjectByName('Generated infrastructure'), null, { timeout: 30000 });
    assert.equal(await page.evaluate(() => window.fpvSim.get_terrain().rows), 145);
    assert.equal(await page.evaluate(() => window.fpvRenderer.scene.getObjectByName('Launch pad').visible), false);
    assert.equal(await page.evaluate(() => window.fpvRace.separateStart), true);
    await page.waitForTimeout(900);
    await shot('race');
    const bridge = course.world.infrastructure.roads.flatMap(r => r.bridges)[0];
    const { cx: x, cy: y, yaw } = bridge;
    for (const [name, view] of Object.entries({
      valley: [10, 120, 150, 0, 0, 0],
      village: [-82, 16, 86, -104, 3, 58],
      crossing: [x - 28 * Math.sin(yaw), 10, -y - 28 * Math.cos(yaw), x, 2, -y],
      farm: [-130, 30, -29, -86, 0, -67],
      hillside: [-67, 25, 99, -88, 3, 14],
    })) {
      const jpg = await page.evaluate(v => {
        const r = window.fpvRenderer, c = r.cameras.global;
        c.position.set(...v.slice(0, 3));
        c.lookAt(...v.slice(3));
        r.renderer.setRenderTarget(null);
        r.renderer.render(r.scene, c);
        return r.renderer.domElement.toDataURL('image/jpeg', 0.92).split(',')[1];
      }, view);
      await writeFile(dir + '/' + name + '.jpg', Buffer.from(jpg, 'base64'));
    }
    // Return to the home venue, then load the exact saved race again.
    const switchResult = await page.evaluate(course => {
      const { fpvSim: sim, fpvRenderer: r, fpvArmRace: arm } = window;
      const mode = { mode: 'time_trial' };
      arm('Home', course.gates, mode);
      const restored = !r.scene.getObjectByName('Generated infrastructure') &&
        r.scene.getObjectByName('Launch pad').visible && sim.get_terrain().rows !== 145;
      arm(course.name, course.gates, mode, null, null, course.world);
      const scene = r.scene.getObjectByName('Generated infrastructure');
      arm(course.name, course.gates, mode, null, null, course.world);
      const retained = scene && scene === r.scene.getObjectByName('Generated infrastructure') &&
        !r.scene.getObjectByName('Launch pad').visible && sim.get_terrain().rows === 145;
      return { restored, retained };
    }, course);
    assert.deepEqual(switchResult, { restored: true, retained: true });
    assert.deepEqual(errors, []);
    console.log('Land use preview, apply, undo, redo, save, reopen Test Fly and custom race passed.');
  } finally {
    await server.close();
  }
} finally {
  await browser.close();
}
