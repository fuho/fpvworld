// Render the application's wind graph offline without speakers or user profile.
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const { createServer } = await import(require.resolve('vite'));
const dir = process.argv[2] || 'tools/e2e/artifacts/audio';
await mkdir(dir, { recursive: true });
const server = await createServer({ root: 'frontend', server: { host: '127.0.0.1', port: 0, open: false } });
await server.listen();
try {
  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  try {
    // 3 flight-wind test cases matched to the 3 CC0 field recordings:
    //   gust   -> 665641 (desert wind gust on mic)
    //   buffet -> 653425 (strong wind / mic buffeting)
    //   rush   -> 390740 (fast airspeed rush / airflow shear)
    for (const [name, airspeed, ambient, propwash] of [
      ['wind_gust', 4, 7.5, 0.0],
      ['wind_buffet', 12, 11.0, 0.5],
      ['wind_rush', 22, 3.0, 0.0],
    ]) {
      const page = await browser.newPage();
      await page.goto(server.resolvedUrls.local[0] + 'fpv.svg');
      const raw = await page.evaluate(async ({ airspeed, ambient, propwash }) => {
        let cursor = 0, seed = 73;
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        window.AudioContext = class extends OfflineAudioContext {
          constructor() { super(1, 48000 * 6, 48000); }
          get currentTime() { return cursor; }
          get state() { return 'running'; }
        };
        const synth = await import('/src/wind-audio.js');
        synth.enableWindAudio();
        for (let frame = 0; frame < 300; frame++) {
          cursor = frame / 50;
          const gust = 1 + 0.25 * Math.sin(cursor * 1.4) + 0.15 * Math.cos(cursor * 3.1);
          synth.updateWindAudio(airspeed * (0.9 + 0.1 * Math.sin(cursor * 1.1)), ambient * gust, propwash);
        }
        const buffer = await synth.getWindAudioContext().startRendering();
        const data = new Uint8Array(buffer.getChannelData(0).buffer);
        let str = '';
        for (let i = 0; i < data.length; i += 8192) str += String.fromCharCode(...data.subarray(i, i + 8192));
        return btoa(str);
      }, { airspeed, ambient, propwash });
      await writeFile(dir + '/' + name + '.f32', Buffer.from(raw, 'base64'));
      await page.close();
    }
  } finally { await browser.close(); }
} finally { await server.close(); }
