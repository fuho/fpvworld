#!/usr/bin/env node
// End-to-end test: top menu-bar submenu opens correctly.
//
// Regression guard for the css-menu-bar-overflow bug: overflow-x:auto on the
// #menu-bar container clipped absolutely-positioned .menu-dropdown submenus,
// making them invisible or displaced to the far-right viewport edge.
//
// What this tests
// ───────────────
// 1. Click the "View" menu-bar item — the submenu opens (display:block).
// 2. The submenu left edge is positioned near the "View" button, NOT at the
//    far-right viewport edge (regression: left > viewport_width - 50).
// 3. The submenu top edge is at or near 26px (directly below the bar).
// 4. At least one submenu item is clickable (pointer-events: auto, visible).
// 5. Clicking a submenu item (e.g. "OSD overlay") fires the action without
//    a JS error.
// 6. The submenu closes after a click (or an Escape keypress).
//
// Usage:
//   node tools/e2e/menu-submenu.mjs            # build + preview + test
//   E2E_BASE_URL=http://localhost:5290 \
//     node tools/e2e/menu-submenu.mjs          # test an already-running server
//   E2E_SKIP_BUILD=1 node tools/e2e/menu-submenu.mjs
//   E2E_HEADED=1 node tools/e2e/menu-submenu.mjs

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = resolve(__dirname, '../../frontend');
const ARTIFACT_DIR = resolve(__dirname, 'artifacts');

const ENV = {
  baseUrl: process.env.E2E_BASE_URL || '',
  headed: process.env.E2E_HEADED === '1',
  skipBuild: process.env.E2E_SKIP_BUILD === '1',
  bootTimeoutMs: Number(process.env.E2E_BOOT_TIMEOUT_MS || 30000),
};

const log = (...a) => console.log('[menu-e2e]', ...a);
const ok = (m) => console.log('[menu-e2e]  PASS:', m);
const fail = (m) => console.error('[menu-e2e]  FAIL:', m);

class MissingPlaywrightError extends Error {}

async function importFrom(name) {
  try {
    return await import(name);
  } catch {
    /* try frontend/node_modules next */
  }
  const req = createRequire(resolve(FRONTEND_DIR, 'package.json'));
  const resolved = req.resolve(name);
  return import(pathToFileURL(resolved).href);
}

async function loadChromium() {
  for (const name of ['playwright', 'playwright-core']) {
    try {
      const mod = await importFrom(name);
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (chromium) return chromium;
    } catch { /* try next */ }
  }
  throw new MissingPlaywrightError(
    'Playwright is not installed.\n' +
      '  Install it: cd frontend && npm i -D playwright && npx playwright install chromium\n' +
      '  Then re-run: npm run e2e',
  );
}

function freePort() {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.on('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

function run(cmd, args, opts = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: 'inherit', ...opts });
    p.on('error', rej);
    p.on('exit', (code) =>
      code === 0 ? res() : rej(new Error(`${cmd} ${args.join(' ')} exited ${code}`)),
    );
  });
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { method: 'GET' });
      if (r.ok || r.status === 304) return;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error(`server at ${url} did not come up within ${timeoutMs}ms`);
}

async function startPreviewServer() {
  const port = await freePort();
  const url = `http://localhost:${port}`;
  log(`starting vite preview on ${url}`);
  const child = spawn(
    'npm',
    ['run', 'preview', '--', '--port', String(port), '--strictPort'],
    { cwd: FRONTEND_DIR, stdio: ['ignore', 'inherit', 'inherit'] },
  );
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
  };
  process.on('exit', stop);
  await waitForHttp(url, 20000);
  return { url, stop };
}

// ── the menu submenu test ─────────────────────────────────────────────────────
async function runMenuTest(chromium, baseUrl) {
  let failed = false;
  const assert = (cond, msg) => {
    if (cond) ok(msg);
    else { fail(msg); failed = true; }
  };

  const browser = await chromium.launch({
    headless: !ENV.headed,
    args: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });

  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message || String(e)));

    // Skip tutorial overlay so it doesn't block the menu bar.
    await page.addInitScript(() => {
      try { localStorage.setItem('fpv_tutorial_seen', '1'); } catch { /* sandboxed */ }
    });

    log(`navigating to ${baseUrl}`);
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

    // Wait for the menu bar to appear (menu-bar.js calls initMenuBar on import).
    // The menu bar is created synchronously in the main module import chain, so
    // it should be present very early — but we wait a moment for the DOM to settle.
    await page.waitForSelector('#menu-bar', { timeout: 10000 });
    log('menu bar present');

    // ── 1. click "View" — submenu must open ───────────────────────────────────
    const viewBtn = page.locator('#menu-bar button.menu-group', { hasText: 'View' }).first();
    await viewBtn.waitFor({ state: 'visible', timeout: 5000 });

    // Get the View button's viewport rect BEFORE clicking
    const btnRect = await viewBtn.boundingBox();
    assert(btnRect !== null, 'View button has a bounding box (is visible)');

    await viewBtn.click();
    await sleep(100); // let CSS transition / display switch propagate

    // ── 2. submenu is visible (display:block via .open class) ─────────────────
    const submenuInfo = await page.evaluate(() => {
      const bar = document.getElementById('menu-bar');
      if (!bar) return { error: 'no #menu-bar' };
      // The dropdown for "View" is the first .menu-dropdown in #menu-bar
      // (appended in order; each group corresponds to its dropdown by index).
      const dropdowns = bar.querySelectorAll('.menu-dropdown');
      const open = Array.from(dropdowns).find(d => d.classList.contains('open'));
      if (!open) return { open: false };
      const rect = open.getBoundingClientRect();
      const style = window.getComputedStyle(open);
      return {
        open: true,
        display: style.display,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        viewportWidth: window.innerWidth,
        itemCount: open.querySelectorAll('.menu-item').length,
      };
    });

    assert(submenuInfo.open === true, `submenu opens after clicking View (got open=${submenuInfo.open})`);

    if (submenuInfo.open) {
      // ── 3. positioned under the trigger, NOT at the far-right edge ───────────
      // The submenu's left edge must be within 50px of the View button's left edge.
      // Regression: without the fix, left would be near viewportWidth (far right).
      const leftDelta = Math.abs(submenuInfo.left - btnRect.x);
      assert(
        leftDelta < 60,
        `submenu left (${submenuInfo.left.toFixed(0)}) is near View button left (${btnRect.x.toFixed(0)}), delta=${leftDelta.toFixed(0)}px < 60`,
      );

      // The submenu must NOT be positioned near the right viewport edge.
      const nearRightEdge = submenuInfo.left > submenuInfo.viewportWidth - 50;
      assert(
        !nearRightEdge,
        `submenu is NOT at the right viewport edge (left=${submenuInfo.left.toFixed(0)}, viewport=${submenuInfo.viewportWidth})`,
      );

      // ── 4. positioned directly below the menu bar (top ~26px) ────────────────
      assert(
        submenuInfo.top >= 24 && submenuInfo.top <= 32,
        `submenu top is ~26px (got ${submenuInfo.top.toFixed(0)}px, expected 24–32)`,
      );

      // ── 5. submenu has clickable items ────────────────────────────────────────
      assert(
        submenuInfo.itemCount > 0,
        `submenu has menu items (got ${submenuInfo.itemCount})`,
      );

      log(`submenu geometry: left=${submenuInfo.left.toFixed(0)} top=${submenuInfo.top.toFixed(0)} items=${submenuInfo.itemCount}`);
    }

    // ── 6. screenshot with submenu open ───────────────────────────────────────
    mkdirSync(ARTIFACT_DIR, { recursive: true });
    const shotOpen = resolve(ARTIFACT_DIR, 'menu-submenu-open.png');
    await page.screenshot({ path: shotOpen, fullPage: false });
    ok(`screenshot (submenu open) saved -> ${shotOpen}`);

    // ── 7. click an item — it should fire without error, submenu should close ──
    if (submenuInfo.open) {
      // Click the first .menu-item inside the open dropdown.
      // We don't assert a visual state change from the action (toggleOsd etc.)
      // since those depend on sim state, but we verify no JS error fires and
      // the submenu closes (it calls closeAll() on item click).
      const firstItem = page.locator('#menu-bar .menu-dropdown.open .menu-item').first();
      await firstItem.click();
      await sleep(120);

      const closedAfterClick = await page.evaluate(() => {
        const bar = document.getElementById('menu-bar');
        if (!bar) return false;
        return bar.querySelectorAll('.menu-dropdown.open').length === 0;
      });
      assert(closedAfterClick, 'submenu closes after clicking an item');
    }

    // ── 8. Escape closes the submenu ──────────────────────────────────────────
    // Re-open the menu to test Escape key close.
    await viewBtn.click();
    await sleep(80);
    const reopened = await page.evaluate(() =>
      document.querySelectorAll('#menu-bar .menu-dropdown.open').length > 0,
    );
    assert(reopened, 'submenu reopens for Escape test');

    await page.keyboard.press('Escape');
    await sleep(80);
    const closedByEscape = await page.evaluate(() =>
      document.querySelectorAll('#menu-bar .menu-dropdown.open').length === 0,
    );
    assert(closedByEscape, 'submenu closes on Escape keypress');

    // Final screenshot with submenu closed.
    const shotClosed = resolve(ARTIFACT_DIR, 'menu-submenu-closed.png');
    await page.screenshot({ path: shotClosed, fullPage: false });
    ok(`screenshot (submenu closed) saved -> ${shotClosed}`);

    // No JS errors throughout the test.
    assert(
      pageErrors.length === 0,
      `no uncaught JS errors during test${pageErrors.length ? ' (' + pageErrors.join(' | ') + ')' : ''}`,
    );

    await ctx.close();
  } finally {
    await browser.close();
  }

  return !failed;
}

// ── main ──────────────────────────────────────────────────────────────────────
async function main() {
  let chromium;
  try {
    chromium = await loadChromium();
  } catch (e) {
    if (e instanceof MissingPlaywrightError) {
      fail(e.message);
      process.exit(2);
    }
    throw e;
  }

  let server = null;
  let baseUrl = ENV.baseUrl;

  try {
    if (!baseUrl) {
      if (!ENV.skipBuild) {
        log('building frontend (vite build)...');
        await run('npm', ['run', 'build'], { cwd: FRONTEND_DIR });
      }
      server = await startPreviewServer();
      baseUrl = server.url;
    } else {
      log(`using existing server at ${baseUrl} (skipping build/preview)`);
    }

    const passed = await runMenuTest(chromium, baseUrl);
    if (passed) {
      log('ALL CHECKS PASSED');
      process.exitCode = 0;
    } else {
      fail('one or more checks failed');
      process.exitCode = 1;
    }
  } catch (e) {
    if (
      e instanceof MissingPlaywrightError ||
      /Executable doesn't exist|playwright install/i.test(String(e?.message))
    ) {
      fail(
        'Chromium browser binary is missing.\n' +
          '  Install it:  cd frontend && npx playwright install chromium\n' +
          '  Then re-run: npm run e2e',
      );
      process.exitCode = 2;
    } else {
      fail(`unexpected error: ${e?.stack || e}`);
      process.exitCode = 1;
    }
  } finally {
    if (server) server.stop();
  }
}

main();
