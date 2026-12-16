import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const dir = process.env.WORLD_STUDIO_SHOTS || 'docs/research/map-editor-v2/screens';
await mkdir(dir, { recursive: true });
const server = await preview({
  root: 'frontend',
  preview: { host: '127.0.0.1', port: 0, open: false },
});
let browser;
try {
  browser = await chromium.launch({
    channel: 'chromium',
    headless: true,
    args: ['--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  // A connected radio may have nonzero throttle. Exercise keyboard starts
  // independently of devices attached to the developer's machine.
  await context.addInitScript(() => {
    navigator.getGamepads = () => [];
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(err.message);
    console.error(err);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text());
      console.error(m.text().slice(0, 3200));
    }
  });
  const click = (label) => page.getByRole('button', { name: label, exact: true }).click();
  const shot = async (label) => {
    await page.waitForTimeout(500);
    await page.screenshot({ path: dir + '/' + label + '.jpg', quality: 92 });
  };
  const metrics = () => page.locator('#metrics').innerText();
  const sample = async (n = 120) =>
    page.evaluate(
      (n) =>
        new Promise((resolve) => {
          const dt = [];
          let last;
          function frame(t) {
            if (last) dt.push(t - last);
            last = t;
            if (dt.length < n) return requestAnimationFrame(frame);
            dt.sort((a, b) => a - b);
            const round = (x) => Math.round(x * 100) / 100;
            resolve({
              frames: n,
              fps: round((1000 * n) / dt.reduce((a, b) => a + b, 0)),
              p50: round(dt[Math.floor(n * 0.5)]),
              p95: round(dt[Math.floor(n * 0.95)]),
              max: round(dt.at(-1)),
              over20: dt.filter((x) => x > 20).length,
              draw: document.querySelector('#fps').title,
            });
          }
          requestAnimationFrame(frame);
        }),
      n,
    );
  const revision = () => page.locator('body').getAttribute('data-revision');
  const changed = (old) =>
    page.waitForFunction((old) => document.body.dataset.revision !== old, old);
  await page.goto(server.resolvedUrls.local[0] + 'maps/editor?v2');
  await page.waitForSelector('body[data-revision]');
  const result = {
    initial: await metrics(),
    browser: browser.version(),
    gpu: await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2');
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    }),
  };
  const handoff = async (mode) => {
    await click('Race');
    if (mode === 'main') {
      const box = await page.locator('canvas').boundingBox();
      await click('add');
      await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.52);
      assert.equal(await page.locator('#pins button').count(), 1);
      await page.locator('[data-key=heading]').fill('42');
      await page.locator('[data-key=heading]').press('Tab');
      await click('move');
      await page.mouse.click(box.x + box.width * 0.51, box.y + box.height * 0.42);
      assert.equal(await page.locator('[data-key=heading]').inputValue(), '42');
      await click('delete');
    }
    await click('Auto-route scenic course');
    if (mode === 'main') await shot('course');
    const count = await page.locator('#pins button').count();
    assert.ok(count >= 2);
    const opened = page.waitForEvent('popup');
    await click(mode === 'race' ? 'Send to Race' : 'Fly in Main Sim');
    const sim = await opened;
    sim.on('pageerror', (err) => {
      errors.push(err.message);
      console.error(err);
    });
    sim.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text());
        console.error(m.text().slice(0, 1200));
      }
    });
    await sim.waitForSelector('body[data-studio-mode]', {
      state: 'attached',
      timeout: 25000,
    });
    const sig = await page.locator('body').getAttribute('data-studio');
    assert.equal(await sim.locator('body').getAttribute('data-studio'), sig);
    const stats = await sim.evaluate(() => ({
      count: window.fpvShowcaseColliders.length,
      gates: window.fpvRace.gates.length,
    }));
    assert.equal(stats.count, JSON.parse(sig).count);
    assert.equal(stats.gates, count);
    result[mode] = { ...JSON.parse(sig), gates: count };
    assert.deepEqual(
      await sim.evaluate(() => window.fpvRace.gates.map((g) => g.center)),
      await sim.evaluate(async () => {
        const id = new URLSearchParams(location.search).get('revision');
        const read = (request) =>
          new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
        const db = await read(indexedDB.open('fpv.studio.worlds'));
        const revision = await read(db.transaction('revisions').objectStore('revisions').get(id));
        db.close();
        return JSON.parse(revision.json).gates.map((g) => g.center);
      }),
    );
    await sim.reload();
    await sim.waitForSelector('body[data-studio-mode]', { state: 'attached', timeout: 25000 });
    assert.equal(await sim.locator('body').getAttribute('data-studio'), sig);
    if (mode === 'race') {
      const t = await sim.evaluate(() => {
        const bore = window.fpvShowcaseColliders.find((c) => c.type === 'tunnel');
        if (!bore) return null;
        const [x, y, z] = bore.entry.map((v, i) => (v + bore.exit[i]) / 2);
        return {
          height: window.fpvSim.sample_height(x, y),
          support: window.fpvSim.sample_support(x, y, z + 1),
          z,
        };
      });
      if (t) assert.ok(Math.abs(t.support - t.z) < 0.001 && t.height > t.z + 6);
    }
    if (mode === 'race') {
      // As in pilot.mjs, feed controlled positions to the running game loop.
      // This exercises timing and gate scoring separately from piloting skill.
      await sim.evaluate(() => {
        const sim = window.fpvSim;
        const read = sim.get_drone_state.bind(sim);
        sim.get_drone_state = (id) => {
          const state = read(id);
          if (!state.armed || !window.testPosition) return state;
          return { ...state, position: window.testPosition, on_ground: false };
        };
      });
      await sim.locator('#race-countdown').waitFor();
      await sim.bringToFront();
      await sim.waitForTimeout(1400);
      await sim.keyboard.press('Space', { delay: 100 });
      await sim.waitForTimeout(500);
      assert.ok(
        await sim.evaluate(() => window.fpvSim.get_drone_state(0).armed),
        'staged drone armed',
      );
      await sim.locator('#race-countdown').waitFor({ state: 'hidden', timeout: 12000 });
      const lap = await sim.evaluate(async () => {
        const race = window.fpvRace;
        const sequence = [...race.gates];
        if (!race.separateStart) sequence.push(sequence[0]);
        for (const {
          center: [x, y, z],
          yaw_rad: a,
        } of sequence) {
          for (const side of [-0.5, 0.5]) {
            window.testPosition = { x: x + side * Math.sin(a), y: y + side * Math.cos(a), z };
            for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
          }
        }
        return { count: race.lapCount, ms: race.lastLapMs, next: race.nextGate };
      });
      console.log('Scripted lap', lap);
      assert.ok(lap.count >= 1 && lap.ms > 0);
    }
    await sim.waitForTimeout(1400);
    result[mode].render = await sim.evaluate(async () => {
      const info = window.fpvRenderer.renderer.info;
      const before = info.autoReset;
      const frames = [],
        calls = [],
        tris = [];
      const next = () => new Promise(requestAnimationFrame);
      let last = await next();
      info.autoReset = false;
      for (let i = 0; i < 90; i++) {
        info.reset();
        const t = await next();
        frames.push(t - last);
        last = t;
        calls.push(info.render.calls);
        tris.push(info.render.triangles);
      }
      info.autoReset = before;
      const at = (a, q) => a.sort((x, y) => x - y)[Math.floor(a.length * q)];
      return {
        fps: +(90000 / frames.reduce((a, b) => a + b)).toFixed(2),
        p95: +at(frames, 0.95).toFixed(2),
        calls: at(calls, 0.5),
        triangles: at(tris, 0.5),
      };
    });
    console.log(mode, result[mode]);
    await sim.screenshot({ path: dir + '/main-' + mode + '.jpg', quality: 92 });
    await sim.close();
    await page.bringToFront();
    await click('Terrain');
  };
  const flyBore = async () => {
    await click('Terrain');
    const old = await revision();
    await click('Island tunnel preset');
    if (await page.locator('#guard').isVisible())
      await page.locator('#guard [value=discard]').click();
    await changed(old);
    await click('Tunnel');
    await shot('portal');
    await click('Test Fly');
    await page.waitForSelector('#scene[data-flight]');
    const state = () => page.locator('#scene').evaluate((el) => JSON.parse(el.dataset.flight));
    result.entry = await state();
    await page.keyboard.down('ArrowUp');
    const advance = async (distance) => {
      await page.waitForFunction(
        ({ position: p, distance }) => {
          const { crashed, position: q } = JSON.parse(
            document.querySelector('#scene').dataset.flight,
          );
          return crashed || Math.hypot(p.x - q.x, p.y - q.y) > distance;
        },
        { ...result.entry, distance },
        { timeout: 42000 },
      );
      const t = await state();
      console.log('Tunnel', t);
      assert.equal(t.crashed, false);
      return t;
    };
    result.inside = await advance(32);
    await shot('interior');
    result.bore = await sample(90);
    result.exit = await advance(215);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('Escape');
  };
  if (process.argv.includes('--workflow')) {
    const action = (name) => page.locator(`[data-action="${name}"]`).click();
    const scroll = page.locator('#scroll');
    const layer = page.locator('#layer');
    const tool = page.locator('#tool');
    const stage = () => page.locator('#stages [aria-pressed=true]').innerText();
    const map = page.locator('canvas');
    const point = async (x, y) => {
      const box = await map.boundingBox();
      await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
    };
    await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.locator('#next').click();
    assert.equal(await stage(), 'Water');
    assert.equal(await scroll.evaluate((el) => el.scrollTop), 0);
    await action('Flow');
    assert.equal(await layer.inputValue(), 'Flow');
    await click('Return to landscape');
    assert.equal(await layer.inputValue(), 'Landscape');
    await page.locator('#back').click();
    await click('Map');
    await action('measure');
    await point(0.42, 0.49);
    assert.match(await tool.textContent(), /end point/);
    await point(0.54, 0.49);
    const measured = parseFloat(await page.locator('#readout').innerText());
    const viewport = await map.boundingBox();
    const expected = (0.12 * viewport.width * 1024 * 1.26) / viewport.height;
    assert.ok(Math.abs(measured - expected) < 0.5, 'map scale matches the measured distance');
    await shot('measure');
    await click('Done');
    assert.ok(await tool.isHidden());
    assert.ok(await page.locator('#readout').isHidden());
    await click('Flora');
    await action('Moisture');
    await action('forest');
    assert.equal(await stage(), 'Paint');
    assert.equal(await layer.inputValue(), 'Landscape');
    assert.match(await tool.textContent(), /forest/);
    await page.keyboard.press('Escape');
    assert.ok(await tool.isHidden());
    await click('Water');
    await action('Flow');
    await click('Test Fly');
    await page.waitForSelector('#scene[data-flight]');
    await click('Return to editor');
    assert.equal(await layer.inputValue(), 'Flow');
    await click('Towns');
    await action('focus');
    await click('Map');
    await click('Race');
    assert.ok(await page.locator('[data-action=race]').isDisabled());
    await page.locator('#pad summary').click();
    await action('pad');
    await point(0.56, 0.45);
    await page.waitForSelector('#start-marker');
    await action('auto pad');
    await page.waitForSelector('#start-marker', { state: 'hidden' });
    await action('add');
    await point(0.5, 0.47);
    assert.match(await tool.textContent(), /gate 2/);
    await click('Done');
    await page.locator('[data-key=heading]').fill('83');
    await action('move');
    assert.match(await tool.textContent(), /move gate 1/);
    await click('Done');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(
      () => document.querySelector('#storage').textContent === 'Saved locally',
    );
    await click('New');
    await page.locator('#new-world [name=frame]').selectOption('island');
    await page.locator('#new-world [name=placement]').selectOption('wilderness');
    await page.locator('#new-world [name=width]').fill('257');
    assert.ok(await page.locator('#new-world [type=submit]').isDisabled());
    await page.locator('#new-world [name=width]').fill('1024');
    const old = await revision();
    await click('Create world');
    await changed(old);
    assert.equal(await stage(), 'Terrain');
    assert.equal(await page.locator('[data-key=frame]').inputValue(), 'island');
    await click('Towns');
    assert.equal(await page.locator('#pins button').count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await click('File options');
    assert.ok(await page.locator('#save').isVisible());
    await page.keyboard.press('Escape');
    await click('Terrain');
    await shot('phone');
    assert.equal((await map.boundingBox()).width, 390);
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(server.resolvedUrls.local[0]);
    const studioLink = page.locator('.fm-studio');
    await studioLink.waitFor();
    await shot('entry');
    const opened = page.waitForEvent('popup');
    await studioLink.click();
    const studio = await opened;
    await studio.waitForSelector('body[data-revision]');
    assert.match(studio.url(), /maps\/editor\?v2$/);
    await studio.waitForFunction(
      () => document.querySelector('[data-key=frame]').value === 'island',
    );
    assert.equal(await studio.locator('#project').innerText(), 'New island');
    await studio.close();
    assert.deepEqual(errors, []);
    console.log(
      'Navigation, measurement, overlays, flight return, gate edits, new world and narrow layout passed',
    );
  } else if (process.argv.includes('--recovery')) {
    const action = (name) => page.locator('[data-action="' + name + '"]').click();
    const idle = async () => {
      await page.waitForFunction(
        () =>
          !document.body.dataset.pending &&
          document.querySelector('#storage').textContent !== 'Saving…',
      );
      assert.equal(await page.locator('#failure').isVisible(), false);
    };
    const slider = page.locator('[data-key=uplift]');
    const preview = async (value) => {
      const prev = await revision();
      await slider.evaluate((el, v) => {
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
      await changed(prev);
    };
    await click('Save');
    await idle();
    await preview('1.3');
    await preview('1.65');
    await slider.dispatchEvent('change');
    await idle();
    await click('↶ Undo');
    await idle();
    assert.equal(await slider.inputValue(), '1');
    assert.equal(await page.locator('#undo').isDisabled(), true);
    await preview('1.5');
    await page.keyboard.press('Escape');
    await idle();
    assert.equal(await slider.inputValue(), '1');
    await click('↷ Redo');
    await idle();
    await action('pin');
    await idle();
    await action('shuffle');
    await idle();
    await page.reload();
    await page.waitForSelector('body[data-revision]');
    await idle();
    assert.equal(await slider.inputValue(), '1.65');
    await page.locator('#project').click();
    await click('Pinned');
    await click('Restore as copy');
    await page.waitForSelector('#library', { state: 'hidden' });
    await idle();
    assert.equal(await page.locator('[data-key=seed]').inputValue(), '42');
    await page.locator('#project').click();
    await page
      .locator('#library article')
      .first()
      .getByRole('button', { name: 'Duplicate' })
      .click();
    await page.waitForSelector('#library', { state: 'hidden' });
    await idle();
    await page.locator('#project').click();
    await page.locator('#library article').nth(2).waitFor();
    assert.equal(await page.locator('#library article').count(), 3);
    await page.locator('#library article').first().getByRole('button', { name: 'Trash' }).click();
    await page.waitForSelector('#library', { state: 'hidden' });
    await idle();
    await page.locator('#project').click();
    await page.locator('#tabs').getByText('Trash').click();
    await click('Restore');
    await page.locator('#library article').waitFor({ state: 'detached' });
    await click('Recent');
    await page.locator('#library article').first().getByRole('button', { name: 'Open' }).click();
    await page.waitForSelector('#library', { state: 'hidden' });
    await idle();
    assert.equal(await slider.inputValue(), '1.65');
    await click('Towns');
    while (await page.locator('#pins button').count()) {
      await action('remove');
      await idle();
    }
    await click('Terrain');
    await action('shuffle');
    await idle();
    await page.reload();
    await page.waitForSelector('body[data-revision]');
    await idle();
    await click('Towns');
    assert.equal(await page.locator('#pins button').count(), 0);
    await click('Terrain');
    await action('bore');
    await click('Cancel');
    await click('Towns');
    assert.equal(await page.locator('#pins button').count(), 0);
    await click('New');
    await page.locator('#new-world [name=shape]').selectOption({ label: '2048 × 1024' });
    await click('Create world');
    await page.locator('#guard [value=save]').click();
    await page.waitForSelector('#library', { state: 'hidden' });
    await idle();
    assert.match(await page.locator('#extent').textContent(), /2048 × 1024/);
    await click('Paint');
    await action('gravel');
    await action('physical');
    await action('clear cover');
    const scene = await page.locator('canvas').boundingBox();
    await page.mouse.click(scene.x + scene.width / 2, scene.y + scene.height / 2);
    await idle();
    await handoff('main');
    await page.locator('[data-key=frame]').selectOption('island');
    await idle();
    await page.locator('#review').click();
    assert.ok((await page.locator('[data-conflict]').count()) > 0);
    assert.ok(await page.locator('[data-action=race]').isDisabled());
    assert.ok(await page.locator('[data-action=main]').isEnabled());
    await click('Terrain');
    await click('Save');
    await idle();
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'projects') {
          IDBObjectStore.prototype.put = put;
          this.transaction.abort();
          return;
        }
        return put.apply(this, args);
      };
    });
    await page.locator('[data-key=seed]').fill('43');
    await page.locator('[data-key=seed]').press('Tab');
    await page.waitForSelector('#failure');
    const download = page.waitForEvent('download');
    await click('Export JSON');
    assert.equal(JSON.parse(await readFile(await (await download).path(), 'utf8')).version, 2);
    await click('Retry save');
    await idle();
    await page.evaluate(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...rest) {
        if (message.recipe) {
          Worker.prototype.postMessage = send;
          this.dispatchEvent(
            new MessageEvent('message', { data: { id: message.id, error: 'Injected failure' } }),
          );
          return;
        }
        return send.call(this, message, ...rest);
      };
    });
    await action('shuffle');
    await page.waitForSelector('#worker-error');
    await click('Revert');
    await idle();
    await click('Save');
    await idle();
    const other = await page.context().newPage();
    await other.goto(page.url());
    await other.waitForSelector('body[data-revision]');
    await other.waitForFunction(() =>
      document.querySelector('#project').textContent.includes('New valley'),
    );
    await action('shuffle');
    await idle();
    await other.waitForSelector('#failure');
    await other.locator('#fork').click();
    await other.waitForFunction(
      () =>
        document.querySelector('#project').textContent.includes('copy') &&
        document.querySelector('#storage').textContent === 'Saved locally',
    );
    await other.close();
    assert.deepEqual(errors, []);
    console.log(
      'Recovery, dwell, interruption, pin, wilderness, rectangle, stale course, fork and handoff passed',
    );
  } else if (process.argv.includes('--lap')) {
    await handoff('race');
    assert.deepEqual(errors, []);
  } else if (process.argv.includes('--handoff')) {
    await handoff('main');
    await handoff('race');
    assert.deepEqual(errors, []);
  } else if (process.argv.includes('--tunnel')) {
    await flyBore();
    assert.deepEqual(errors, []);
  } else if (process.argv.includes('--profile')) {
    // Separate the warm camera changes from screenshot capture and cold shader compilation.
    await page.waitForTimeout(1200);
    for (const view of ['Valley', 'Street', 'Grove', 'Aerial']) {
      const during = sample(90);
      await page.waitForTimeout(100);
      await click(view);
      result[view] = await during;
    }
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await click('Test Fly');
    await page.waitForSelector('#scene[data-flight]');
    await page.waitForTimeout(1000);
    const flight = sample(300);
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(1300);
    await page.keyboard.up('ArrowUp');
    result.cpu4x = await flight;
    result.telemetry = await page.locator('#scene').evaluate((el) => JSON.parse(el.dataset.flight));
    assert.equal(result.telemetry.crashed, false);
    assert.deepEqual(errors, []);
    console.log(result);
    await writeFile(dir + '/profile.json', JSON.stringify(result, null, 2) + '\n');
  } else {
    console.log(result);
    await page.waitForTimeout(1000);
    await shot('aerial');
    result.overview = await sample();
    for (const view of ['Valley', 'Street', 'Grove']) {
      await click(view);
      await shot(view.toLowerCase());
      result[view] = await sample(75);
    }
    await click('Street');
    await page.locator('#fly').click();
    await page.waitForSelector('#scene[data-flight]');
    const telemetry = () => page.locator('#scene').evaluate((el) => JSON.parse(el.dataset.flight));
    await page.waitForTimeout(900);
    result.start = await telemetry();
    await page.keyboard.down('ArrowUp');
    const flight = sample(150);
    await page.waitForTimeout(1460);
    await page.keyboard.up('ArrowUp');
    await shot('fpv');
    result.flight = await flight;
    result.end = await telemetry();
    console.log(result);
    await page.keyboard.press('Escape');
    await click('Aerial');
    await handoff('main');
    await click('↶ Undo');
    await click('Paint');
    await page.locator('[data-action=gravel]').click();
    const box = await page.locator('canvas').boundingBox();
    const x = box.x + box.width * 0.5,
      y = box.y + box.height * 0.52;
    const before = await revision();
    await page.mouse.move(x - 60, y);
    await page.evaluate(() => {
      const log = (window.paintTimings = []);
      document.querySelector('canvas').addEventListener('pointermove', (ev) => {
        if (ev.buttons === 1) {
          const t = ev.timeStamp;
          requestAnimationFrame(() => log.push(performance.now() - t));
        }
      });
    });
    await page.mouse.down();
    await page.mouse.move(x + 50, y, { steps: 10 });
    await page.mouse.up();
    await page.getByText(/Painted gravel/).waitFor();
    assert.equal(await revision(), before);
    result.paintToRafMs = await page.evaluate(() =>
      window.paintTimings.map((ms) => +ms.toFixed(2)),
    );
    await click('↶ Undo');
    await click('↷ Redo');
    assert.equal(await revision(), before);
    await click('Towns');
    await page.locator('[data-action=add]').click();
    await page.mouse.click(x + 120, y);
    await changed(before);
    result.edit = await metrics();
    console.log('Site edit', result.edit);
    const action = async (name) => page.locator('[data-action="' + name + '"]').click();
    const edit = async (cb) => {
      const prev = await revision();
      await cb();
      await changed(prev);
    };
    await action('move');
    await edit(() => page.mouse.click(x + 160, y + 30));
    result.move = await metrics();
    await edit(() => action('lock'));
    await action('move');
    await page.mouse.click(x + 120, y);
    await page.getByText('Select an unlocked center').waitFor();
    await action('orbit');
    await page.locator('#site-advanced summary').click();
    await edit(() => page.locator('[data-key=style]').selectOption('brick'));
    await edit(() => page.locator('[data-key=growth]').press('ArrowLeft'));
    await page.locator('#site-advanced summary').click();
    await page.locator('#layer').selectOption({ label: 'Suitability' });
    await shot('sites');
    const save = page.waitForEvent('download');
    await click('Export JSON');
    const file = await (await save).path();
    const recipe = JSON.parse(await readFile(file, 'utf8'));
    result.recipeBytes = (await readFile(file)).length;
    assert.equal(recipe.sites.length, 5);
    assert.equal(recipe.sites[4].locked, true);
    assert.equal(recipe.sites[4].style, 'brick');
    assert.equal(recipe.growth, 0.79);
    assert.equal(recipe.strokes[0].layer, 'gravel');
    const old = await revision();
    await click('↶ Undo');
    await changed(old);
    const prior = await revision();
    await page.locator('#file').setInputFiles(file);
    await click('Discard');
    await changed(prior);
    assert.equal(await page.locator('#pins button').count(), 5);
    await edit(() => action('suggest'));
    assert.equal(await page.locator('#pins button').count(), 4);
    await click('Paint');
    await page.locator('[data-palette=Planning] summary').click();
    await action('no-build');
    await edit(() => page.mouse.click(x, y));
    await page.locator('[data-palette=Sculpt] summary').click();
    await action('raise');
    await edit(() => page.mouse.click(x, y));
    result.sculpt = await metrics();
    await click('Terrain');
    await edit(() => page.locator('[data-key=frame]').selectOption('island'));
    result.island = await metrics();
    await page.locator('#layer').selectOption({ label: 'Landscape' });
    await shot('island');
    result.islandFrames = await sample(75);
    await flyBore();
    await handoff('race');
    await page.getByRole('link', { name: 'Classic editor' }).click();
    await page.waitForSelector('#viewport canvas');
    assert.deepEqual(errors, []);
    assert.equal(result.end.crashed, false);
    assert.ok(result.end.agl > 0.55 && result.end.agl < 1.6);
    assert.ok(
      Math.hypot(
        result.start.position.x - result.end.position.x,
        result.start.position.y - result.end.position.y,
      ) > 1,
    );
    await writeFile(dir + '/metrics.json', JSON.stringify(result, null, 2) + '\n');
  }
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
