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
const dir = 'tools/e2e/artifacts/road-grades';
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
    await page.goto(root);
    await page.waitForFunction(() => window.fpvWorldDebug && window.fpvSim, null, { timeout: 30000 });
    for (const [name, road, x, y] of [
      ['hillside', 10, -151, -141], ['village', 10, -153, 55],
      ['summit', 7, 85, 165], ['river', 7, -123, 102], ['bridge', 2, -110, 79],
    ]) {
      const view = await page.evaluate(({ road, x, y }) => {
        const runs = window.fpvWorldDebug.roads[road].dryRuns;
        const d = p => Math.hypot(p[0] - x, p[1] - y);
        const distance = r => Math.min(...r.map(d));
        const run = runs.reduce((a, b) => distance(a) < distance(b) ? a : b);
        const i = run.reduce((best, p, k) => d(p) < d(run[best]) ? k : best, 0);
        const [a, b] = run[Math.max(0, i - 10)];
        const [u, v] = run[Math.min(run.length - 1, i + 6)];
        const h = (x, y) => window.fpvSim.sample_height(x, y);
        return [a, h(a, b) + 4, -b, u, h(u, v), -v];
      }, { road, x, y });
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
    assert.deepEqual(errors, []);

  } finally {
    await server.close();
  }
} finally {
  await browser.close();
}
