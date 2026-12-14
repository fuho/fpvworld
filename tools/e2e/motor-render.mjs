// Render the application's motor graph without speakers, microphone or user profile.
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
    for (const [name, craft, rpm, voltage] of [
      ['micro', 'micro_whoop', 21800, 3.8], ['five', 'nazgul5_v3', 18200, 22.2],
      ['ramp', 'nazgul5_v3', 14200, 22.2],
    ]) {
      const page = await browser.newPage();
      await page.goto(server.resolvedUrls.local[0] + 'fpv.svg');
      const raw = await page.evaluate(async ({ craft, rpm, voltage, name }) => {
        let cursor = 0, seed = 41;
        Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
        // Schedule all commands on the offline timeline before rendering.
        window.AudioContext = class extends OfflineAudioContext {
          constructor() { super(1, 48000 * 6, 48000); }
          get currentTime() { return cursor; }
          get state() { return 'running'; }
        };
        const config = await (await fetch('/drones/' + craft + '.json')).json();
        const synth = await import('/src/motor-audio.js');
        synth.enableMotorAudio();
        for (let frame = 0; frame < 300; frame++) {
          cursor = frame / 50;
          const speed = name === 'ramp' ? 1 - 0.53 * Math.cos(cursor * Math.PI) : 1;
          const motors = [0, 1, 2, 3].map(i => ({
            current_rpm: rpm * speed * (1 + 0.008 * Math.sin(cursor * 6 + i)),
            target_rpm: rpm * speed,
          }));
          synth.updateMotorAudio({ battery_voltage: voltage, motors }, config);
        }
        const buffer = await synth.getAudioContext().startRendering();
        const data = new Uint8Array(buffer.getChannelData(0).buffer);
        let str = '';
        for (let i = 0; i < data.length; i += 8192) str += String.fromCharCode(...data.subarray(i, i + 8192));
        return btoa(str);
      }, { craft, rpm, voltage, name });
      await writeFile(dir + '/' + name + '.f32', Buffer.from(raw, 'base64'));
      await page.close();
    }
  } finally { await browser.close(); }
} finally { await server.close(); }
