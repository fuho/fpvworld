// Run from the repository root after building frontend/dist. Each invocation has its own temporary profile.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const alder = process.argv[2] === 'alder';
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
});
try {
  const server = await preview({ root: 'frontend', preview: { host: '127.0.0.1', port: 0, open: false } });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    page.on('pageerror', err => { console.error(err); process.exitCode = 1; });
    await page.addInitScript(() => localStorage.setItem('fpv_tutorial_seen', '1'));
    let query = '?scene=island';
    if (alder) {
      const { alderValley } = await import('../../frontend/src/maps-editor/alder-valley.js');
      const { buildRaceCourse } = await import('../../frontend/src/maps-editor/send-to-race.js');
      const course = buildRaceCourse(alderValley());
      await page.addInitScript(course => {
        localStorage.setItem('fpvsim_courses', JSON.stringify({ [course.name]: course }));
      }, course);
      query = '?customCourse=' + encodeURIComponent(course.name);
    }
    await page.goto(server.resolvedUrls.local[0] + query);
    if (alder) await page.waitForFunction(() => window.fpvRenderer?.scene.getObjectByName('Generated infrastructure'));
    await page.waitForFunction(() => window.fpvSim && window.fpvRenderer && window.fpvWorldDebug);
    console.log(query, browser.version(), await page.evaluate(() => {
      const gl = window.fpvRenderer.renderer.getContext();
      return [gl.drawingBufferWidth, gl.drawingBufferHeight,
        gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)];
    }));
    for (const view of ['launch', 'flyover']) {
      const result = await page.evaluate(async view => {
        const r = window.fpvRenderer;
        const original = r.render;
        const times = [];
        const start = performance.now();
        // Keep the simulator running normally. Move only the camera on a repeatable orbit.
        const complete = new Promise(resolve => {
          r.render = function (...args) {
            const elapsed = performance.now() - start;
            if (view === 'flyover') {
              const a = elapsed * Math.PI / 5000;
              this.activeCamera = this.cameras.global;
              this.activeCamera.position.set(85 * Math.cos(a), 32, 85 * Math.sin(a));
              this.activeCamera.lookAt(0, 3, 0);
            }
            original.apply(this, args);
            const t = performance.now();
            if (elapsed >= 4000) times.push(t);
            if (times.length >= 2 && t - times[0] >= 10000) resolve();
          };
        });
        let timeout;
        try {
          await Promise.race([complete, new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error('Render loop stalled')), 45000);
          })]);
        } finally {
          clearTimeout(timeout);
          r.render = original;
        }
        const dt = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
        const ms = times.at(-1) - times[0];
        const percentile = p => +dt[Math.ceil(p * dt.length) - 1].toFixed(2);
        return { frames: dt.length, ms: Math.round(ms), fps: +(1000 * dt.length / ms).toFixed(2),
          medianMs: percentile(0.5), p95Ms: percentile(0.95) };
      }, view);
      console.log(view, JSON.stringify(result));
    }
  } finally {
    await server.close();
  }
} finally {
  await browser.close();
}
