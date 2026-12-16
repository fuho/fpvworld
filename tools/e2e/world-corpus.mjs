import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const update = process.argv.includes('--update');
const outPath = '/tmp/world-corpus-out.json';
const baselinePath = path.resolve('docs/research/map-editor-v2/corpus-baseline.json');

const run = spawnSync(
  './node_modules/.bin/vitest',
  ['run', 'src/maps-editor/v2/corpus.test.js'],
  {
    cwd: 'frontend',
    env: { ...process.env, CORPUS_OUT: outPath },
    encoding: 'utf8',
  },
);
process.stdout.write(run.stdout || '');
process.stderr.write(run.stderr || '');
if (run.status !== 0) process.exit(run.status ?? 1);

const current = JSON.parse(await readFile(outPath, 'utf8'));
if (update || !existsSync(baselinePath)) {
  await writeFile(baselinePath, JSON.stringify(current, null, 2) + '\n');
  console.log(`Updated corpus baseline (${current.length} cases) at ${baselinePath}`);
  process.exit(0);
}

const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
const baseByName = new Map(baseline.map((c) => [c.name, c]));
let failed = false;
for (const row of current) {
  const prev = baseByName.get(row.name);
  if (!prev) {
    console.log(`[NEW] ${row.name}: ${row.houses} houses, ${row.ms} ms`);
    continue;
  }
  const diffs = [];
  for (const k of ['hash', 'houses', 'roads', 'bridges', 'tunnels', 'culverts', 'walls']) {
    if (row[k] !== prev[k]) diffs.push(`${k}: ${prev[k]} -> ${row[k]}`);
  }
  const ratio = prev.ms > 0 ? row.ms / prev.ms : 1;
  if (ratio > 1.35 && row.ms - prev.ms > 150) {
    diffs.push(`time: ${prev.ms} ms -> ${row.ms} ms (+${Math.round((ratio - 1) * 100)}%)`);
  }
  if (diffs.length) {
    failed = true;
    console.error(`[REGRESSION] ${row.name} (seed=${row.seed}, frame=${row.frame}, edits=${row.edits}): ${diffs.join(', ')}`);
  } else {
    console.log(
      `[OK] ${row.name}: ${row.ms} ms (${Math.round(row.arrayBytes / 1024)} KiB), ${row.houses} houses, ${row.roads} roads, ${row.bridges} bridges`,
    );
  }
}
if (failed) process.exit(1);
