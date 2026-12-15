// Render original menu art from the built game. No external imagery.
// After npm run build in frontend, run node tools/e2e/venues.mjs [scene].
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const root = fileURLToPath(new URL('../../frontend/', import.meta.url));
const path = root + 'public/venues/';
await mkdir(path, { recursive: true });

// Three.js camera position, subject, vertical FOV, UTC hour on 5 July.
const views = {
  island: [67, 14, 53, 61, 7, 9, 56, 16.25],
  bando: [-18, 2, 20, 2, 3, 7, 67, 19.8],
  canyon: [6, 12, -52, 4, 12, -23, 54, 19.6],
  alder: [10, 70, 126, -19, 0, -17, 51, 15.5],
};
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
});
try {
  const server = await preview({ root, preview: { host: '127.0.0.1', port: 0, open: false } });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => localStorage.setItem('fpv_tutorial_seen', '1'));
    for (const [scene, view] of Object.entries(views)) {
      if (process.argv[2] && process.argv[2] !== scene) continue;
      await page.goto(server.resolvedUrls.local[0] + '?scene=' + scene);
      await page.waitForFunction(() => window.fpvSim && window.fpvRenderer &&
        document.getElementById('loading')?.style.display === 'none');
      const capture = await page.evaluate(async ([x, y, z, tx, ty, tz, fov, hour]) => {
        for (let i = 0; i < 5; i++) await new Promise(resolve => requestAnimationFrame(resolve));
        const r = window.fpvRenderer;
        const camera = r.cameras.global, gl = r.renderer;
        gl.setPixelRatio(1);
        gl.setSize(2560, 1440, false);
        gl.setRenderTarget(null);
        camera.fov = fov;
        camera.aspect = 16 / 9;
        camera.updateProjectionMatrix();
        camera.position.set(x, y, z);
        camera.lookAt(tx, ty, tz);
        r.clearGates();
        for (const mesh of r.droneMeshes.values()) mesh.visible = false;
        // Center the usual flight shadow cascades on our subject.
        r.droneMeshes.get(0)?.position.set(tx, ty, tz);
        r.setSunDate(new Date(Date.UTC(2026, 6, 5, Math.floor(hour), Math.round((hour % 1) * 60))));
        r._updateSunPlacement();
        gl.render(r.scene, camera);
        const snapshot = document.createElement('canvas');
        snapshot.width = 1600;
        snapshot.height = 900;
        const ctx = snapshot.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(gl.domElement, 0, 0, 1600, 900);
        return snapshot.toDataURL('image/webp', 0.9).split(',')[1];
      }, view);
      const file = Buffer.from(capture, 'base64');
      await writeFile(path + scene + '.webp', file);
      console.log(scene, Math.round(file.length / 1024) + ' KB');
    }
  } finally {
    await server.close();
  }
} finally {
  await browser.close();
}
