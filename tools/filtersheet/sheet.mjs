#!/usr/bin/env node
// Contact-sheet baker for the FPV video-link filters.
//
// Sweeps two filter params across an N×N grid and screenshots the /filterlab
// feed for every combination, with an IDENTICAL pinned pose + shader clock +
// seed in every cell — so only the two swept params differ. The result is a
// labeled montage you eyeball to pick a tuning, then paste back into
// FILTER_PARAMS via the lab's "Copy as code".
//
// Self-contained like tools/e2e/smoke.mjs: it builds dist/, boots its OWN vite
// preview on a free port, and drives its OWN headless Chromium via Playwright.
// It never touches a running dev server or the shared MCP browser.
//
// Usage:
//   node tools/filtersheet/sheet.mjs \
//     --mode analog --axisA snow 0 1 --axisB signalManual 0 1 --n 5
//
//   --mode    digital | analog                (default digital)
//   --axisA   <paramId> <min> <max>           rows    (required)
//   --axisB   <paramId> <min> <max>           columns (required)
//   --n       grid size per axis              (default 5)
//   --signal  fixed manual signal 0..1        (default 0.9; ignored if an axis
//                                              is the special id "signalManual")
//   --craft   craft preset name               (default: first preset)
//   --seed    shader noise seed               (default 1)
//   --time    shader clock seconds            (default 1000)
//   --out     output dir                      (default tools/filtersheet/artifacts)
//
// "signalManual" is a pseudo-param meaning the manual link-signal slider, so you
// can sweep the whole degradation arc against another param:
//   --axisA chroma 0 6 --axisB signalManual 0 1
//
// Requires Playwright + a chromium build; if absent it prints the exact
// `npx playwright install chromium` command and exits non-zero. See README.md.

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = resolve(__dirname, '../../frontend');

const log = (...a) => console.log('[filtersheet]', ...a);
const fail = (m) => console.error('[filtersheet]  FAIL:', m);

// ── args ─────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const a = {
    mode: 'digital', n: 5, signal: 0.9, craft: null, seed: 1, time: 1000,
    axisA: null, axisB: null, out: resolve(__dirname, 'artifacts'),
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--mode') a.mode = argv[++i];
    else if (k === '--n') a.n = Number(argv[++i]);
    else if (k === '--signal') a.signal = Number(argv[++i]);
    else if (k === '--craft') a.craft = argv[++i];
    else if (k === '--seed') a.seed = Number(argv[++i]);
    else if (k === '--time') a.time = Number(argv[++i]);
    else if (k === '--out') a.out = resolve(argv[++i]);
    else if (k === '--axisA') a.axisA = { id: argv[++i], min: Number(argv[++i]), max: Number(argv[++i]) };
    else if (k === '--axisB') a.axisB = { id: argv[++i], min: Number(argv[++i]), max: Number(argv[++i]) };
    else { throw new Error(`unknown arg: ${k}`); }
  }
  if (a.mode !== 'digital' && a.mode !== 'analog') throw new Error(`--mode must be digital|analog`);
  if (!a.axisA || !a.axisB) throw new Error('both --axisA and --axisB are required');
  if (!(a.n >= 2 && a.n <= 9)) throw new Error('--n must be 2..9');
  return a;
}

// ── Playwright resolution (mirrors tools/e2e/smoke.mjs) ───────────────────────
class MissingPlaywrightError extends Error {}

async function importFrom(name) {
  try { return await import(name); } catch { /* try frontend's node_modules */ }
  const req = createRequire(resolve(FRONTEND_DIR, 'package.json'));
  return import(pathToFileURL(req.resolve(name)).href); // throws if absent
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
      '  Install it (without bloating package.json) and the browser:\n' +
      '    cd frontend && npm i -D playwright && npx playwright install chromium\n' +
      '  Then re-run the filtersheet command.',
  );
}

async function tryLoadSharp() {
  try {
    const mod = await importFrom('sharp');
    return mod.default ?? mod;
  } catch { return null; }
}

// ── server plumbing (mirrors smoke.mjs) ───────────────────────────────────────
function freePort() {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.on('error', rej);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => res(port)); });
  });
}

function run(cmd, args, opts = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: 'inherit', ...opts });
    p.on('error', rej);
    p.on('exit', (code) => (code === 0 ? res() : rej(new Error(`${cmd} ${args.join(' ')} exited ${code}`))));
  });
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const r = await fetch(url); if (r.ok || r.status === 304) return; } catch { /* not up */ }
    await sleep(200);
  }
  throw new Error(`server at ${url} did not come up within ${timeoutMs}ms`);
}

async function startPreviewServer() {
  const port = await freePort();
  const url = `http://localhost:${port}`;
  log(`starting vite preview on ${url}`);
  const child = spawn('npm', ['run', 'preview', '--', '--port', String(port), '--strictPort'],
    { cwd: FRONTEND_DIR, stdio: ['ignore', 'inherit', 'inherit'] });
  const stop = () => { try { child.kill('SIGTERM'); } catch { /* gone */ } };
  process.on('exit', stop);
  await waitForHttp(url, 20000);
  return { url, stop };
}

const lerp = (min, max, t) => min + (max - min) * t;
const fmt = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : Number(v.toFixed(3)).toString());

// ── bake the sheet ────────────────────────────────────────────────────────────
async function bake(chromium, baseUrl, args, sharp) {
  const { mode, n, axisA, axisB, signal, seed, time, craft, out } = args;
  const cellsDir = resolve(out, 'cells');
  rmSync(cellsDir, { recursive: true, force: true });
  mkdirSync(cellsDir, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });

  const cells = []; // { i, j, file, valA, valB }
  try {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 680 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message || String(e)));

    log(`opening ${baseUrl}/filterlab.html`);
    await page.goto(`${baseUrl}/filterlab.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.fpvFilterLab, { timeout: 30000 });

    if (craft) {
      await page.evaluate((c) => {
        const sel = document.getElementById('craft-select');
        if (sel && [...sel.options].some((o) => o.value === c)) {
          sel.value = c; sel.dispatchEvent(new Event('change'));
        }
      }, craft);
      await sleep(300);
    }

    const total = n * n;
    log(`baking ${n}×${n} = ${total} cells: ${mode} | rows ${axisA.id} [${axisA.min}..${axisA.max}] | cols ${axisB.id} [${axisB.min}..${axisB.max}]`);

    for (let i = 0; i < n; i++) {
      const tA = n === 1 ? 0 : i / (n - 1);
      const valA = lerp(axisA.min, axisA.max, tA);
      for (let j = 0; j < n; j++) {
        const tB = n === 1 ? 0 : j / (n - 1);
        const valB = lerp(axisB.min, axisB.max, tB);

        // Apply mode + the two swept axes (signalManual routes to the slider),
        // pin an identical pose/clock/seed, and settle AGC before the shot.
        await page.evaluate(({ mode, axisA, axisB, valA, valB, signal, time, seed }) => {
          const L = window.fpvFilterLab;
          L.setMode(mode);
          const params = {};
          let sig = signal;
          if (axisA.id === 'signalManual') sig = valA; else params[axisA.id] = valA;
          if (axisB.id === 'signalManual') sig = valB; else params[axisB.id] = valB;
          L.setParams(params);
          L.setSignal(sig); // forces manual signal mode (deterministic)
          L.pinFrame({ time, seed });
          for (let k = 0; k < 20; k++) L.renderOnce(); // settle AGC one-pole
        }, { mode, axisA, axisB, valA, valB, signal, time, seed });
        await sleep(30);

        const clip = await page.evaluate(() => {
          const c = window.fpvFilterLab.canvas();
          const r = c.getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
        });
        const file = resolve(cellsDir, `r${i}_c${j}.png`);
        await page.screenshot({ path: file, clip });
        cells.push({ i, j, file, valA, valB });
      }
      log(`row ${i + 1}/${n} done`);
    }

    if (pageErrors.length) log(`(page errors during bake: ${pageErrors.join(' | ')})`);
    await ctx.close();
  } finally {
    await browser.close();
  }

  writeMontageHtml(args, cells);
  if (sharp) await writeStitchedPng(args, cells, sharp).catch((e) => log(`sharp stitch skipped: ${e.message}`));
  log(`DONE → ${resolve(out, 'index.html')}${sharp ? `  +  ${resolve(out, 'sheet.png')}` : ''}`);
}

// ── outputs ────────────────────────────────────────────────────────────────────
function writeMontageHtml(args, cells) {
  const { mode, n, axisA, axisB, signal, seed, time, out } = args;
  const at = (i, j) => cells.find((c) => c.i === i && c.j === j);
  const colHdr = Array.from({ length: n }, (_, j) => `<th>${axisB.id}<br>${fmt(at(0, j)?.valB ?? 0)}</th>`).join('');
  let rows = '';
  for (let i = 0; i < n; i++) {
    let tds = `<th class="rowh">${axisA.id}<br>${fmt(at(i, 0)?.valA ?? 0)}</th>`;
    for (let j = 0; j < n; j++) tds += `<td><img src="cells/r${i}_c${j}.png" loading="lazy"></td>`;
    rows += `<tr>${tds}</tr>`;
  }
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>filtersheet — ${mode}</title>
<style>
  body{background:#0d0f12;color:#c9d1d9;font:13px 'SF Mono',Menlo,monospace;margin:16px}
  h1{font-size:15px;color:#19f0a5}
  .meta{color:#6e7681;margin-bottom:12px}
  table{border-collapse:collapse}
  th{color:#f0a519;font-weight:normal;font-size:11px;padding:4px;text-align:center;vertical-align:bottom}
  th.rowh{color:#4cc9f0;writing-mode:horizontal-tb;text-align:right;padding-right:8px}
  td{padding:2px}
  img{display:block;width:300px;height:auto;border:1px solid #2a2f38;border-radius:3px}
</style></head><body>
  <h1>FPV filter contact sheet — ${mode}</h1>
  <div class="meta">rows: <b>${axisA.id}</b> ${fmt(axisA.min)}→${fmt(axisA.max)} &nbsp;·&nbsp;
    cols: <b>${axisB.id}</b> ${fmt(axisB.min)}→${fmt(axisB.max)} &nbsp;·&nbsp;
    signal ${axisA.id === 'signalManual' || axisB.id === 'signalManual' ? '(swept)' : fmt(signal)} ·
    seed ${seed} · time ${time} · pinned pose</div>
  <table><thead><tr><th></th>${colHdr}</tr></thead><tbody>${rows}</tbody></table>
</body></html>`;
  writeFileSync(resolve(out, 'index.html'), html);
}

async function writeStitchedPng(args, cells, sharp) {
  const { n, axisA, axisB, out } = args;
  const CW = 300; // resized cell width in the stitched grid
  const sample = sharp(cells[0].file);
  const meta = await sample.metadata();
  const CH = Math.round((meta.height / meta.width) * CW);
  const gutterL = 70, gutterT = 34, pad = 4;
  const W = gutterL + n * (CW + pad) + pad;
  const H = gutterT + n * (CH + pad) + pad;

  const composites = [];
  for (const c of cells) {
    const buf = await sharp(c.file).resize(CW, CH, { fit: 'fill' }).png().toBuffer();
    composites.push({ input: buf, left: gutterL + pad + c.j * (CW + pad), top: gutterT + pad + c.i * (CH + pad) });
  }

  // Axis labels as one SVG overlay.
  const at = (i, j) => cells.find((c) => c.i === i && c.j === j);
  let labels = '';
  for (let j = 0; j < n; j++) {
    const x = gutterL + pad + j * (CW + pad) + CW / 2;
    labels += `<text x="${x}" y="22" fill="#f0a519" font-size="13" text-anchor="middle">${axisB.id}=${fmt(at(0, j).valB)}</text>`;
  }
  for (let i = 0; i < n; i++) {
    const y = gutterT + pad + i * (CH + pad) + CH / 2;
    labels += `<text x="${gutterL - 6}" y="${y}" fill="#4cc9f0" font-size="13" text-anchor="end">${axisA.id}=${fmt(at(i, 0).valA)}</text>`;
  }
  const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><style>text{font-family:monospace}</style>${labels}</svg>`);

  await sharp({ create: { width: W, height: H, channels: 3, background: { r: 13, g: 15, b: 18 } } })
    .composite([...composites, { input: svg, left: 0, top: 0 }])
    .png()
    .toFile(resolve(out, 'sheet.png'));
}

// ── main ────────────────────────────────────────────────────────────────────
async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { fail(e.message); process.exit(2); }

  let chromium;
  try { chromium = await loadChromium(); } catch (e) {
    if (e instanceof MissingPlaywrightError) { fail(e.message); process.exit(2); }
    throw e;
  }
  const sharp = await tryLoadSharp();
  if (!sharp) log('sharp not found — writing labeled cells + index.html montage only (no single PNG)');

  let server = null;
  let baseUrl = process.env.SHEET_BASE_URL || '';
  try {
    if (!baseUrl) {
      if (process.env.SHEET_SKIP_BUILD !== '1') {
        log('building frontend (vite build)...');
        await run('npm', ['run', 'build'], { cwd: FRONTEND_DIR });
      }
      server = await startPreviewServer();
      baseUrl = server.url;
    } else {
      log(`using existing server at ${baseUrl}`);
    }
    mkdirSync(args.out, { recursive: true });
    await bake(chromium, baseUrl, args, sharp);
    process.exitCode = 0;
  } catch (e) {
    if (/Executable doesn't exist|playwright install/i.test(String(e?.message))) {
      fail('Chromium browser binary is missing.\n  Install it: cd frontend && npx playwright install chromium');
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
