#!/usr/bin/env node
/**
 * EPIC-VALID report generator
 *
 * Runs the validation_metrics and validation_fingerprint test suites with
 * --nocapture, parses the printed rows, and emits a combined delta table
 * to stdout.
 *
 * Usage:
 *   node tools/validation/report.js
 *   node tools/validation/report.js --metrics-only
 *   node tools/validation/report.js --fingerprint-only
 *   node tools/validation/report.js --json      (machine-readable JSON output)
 *
 * Requires: Node.js 18+ (uses execSync, no external dependencies)
 *
 * The script shells out to `cargo test` in the rust/ subdirectory.
 * Run from the repo root or from tools/validation/.
 */

"use strict";

const { execSync } = require("child_process");
const path = require("path");

// ─── Locate the rust/ crate ────────────────────────────────────────────────
// Support running from the repo root, from tools/validation/, or anywhere.
// Priority: the directory relative to THIS script file wins over cwd, so that
// running from the main repo root finds the worktree's rust/ not the main one.
function findRustDir() {
  const cwd = process.cwd();
  const fs = require("fs");
  const candidates = [
    // Relative to the script itself (tools/validation/report.js → ../../rust)
    path.resolve(__dirname, "..", "..", "rust"),
    // Relative to cwd (for: cd sprint_wt/validation && node tools/validation/report.js)
    path.join(cwd, "rust"),
    // Two levels up from cwd (in case someone cd'd into tools/validation/)
    path.join(cwd, "..", "..", "rust"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "Cargo.toml"))) return c;
  }
  throw new Error(
    "Cannot find rust/Cargo.toml. Run from the repo root or tools/validation/."
  );
}

// ─── Run a single cargo test and capture stdout ─────────────────────────────
function runCargoTest(rustDir, testName) {
  const cmd = `cargo test --test ${testName} -- --nocapture 2>&1`;
  try {
    return execSync(cmd, { cwd: rustDir, encoding: "utf8", timeout: 120_000 });
  } catch (e) {
    // cargo test exits non-zero on failure; still return output
    return e.stdout || "";
  }
}

// ─── Parse validation_metrics pipe-table rows ────────────────────────────────
// Row format:
// | Drone                   | Metric    |   Spec_val |   Sim_val |  Delta% | tol ±N% | PASS |
// or header / separator lines which we skip.
function parseMetricsRows(output) {
  const rows = [];
  for (const line of output.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cols = trimmed
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean);
    if (cols.length < 6) continue;
    if (cols[0] === "Drone" || cols[0].startsWith("---")) continue;
    const [drone, metric, spec, sim, deltaStr, tolStr, status] = cols;
    if (!status || !status.trim().match(/^(PASS|FAIL)$/)) continue;
    rows.push({
      drone: drone.trim(),
      metric: metric.trim(),
      spec: spec.trim(),
      sim: sim.trim(),
      delta: deltaStr.trim(),
      tolerance: tolStr.trim(),
      status: status.trim(),
    });
  }
  return rows;
}

// ─── Parse validation_fingerprint FINGERPRINT lines ─────────────────────────
// Line format:
// FINGERPRINT | <drone>                        | <metric>       | golden  <val> | actual  <val> | delta <+val> | OK
function parseFingerprintRows(output) {
  const rows = [];
  for (const line of output.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("FINGERPRINT")) continue;
    const parts = trimmed.split("|").map((p) => p.trim());
    if (parts.length < 7) continue;
    // parts: [FINGERPRINT, drone, metric, "golden X", "actual Y", "delta +Z", "OK/REGRESS"]
    const drone = parts[1].trim();
    const metric = parts[2].trim();
    const goldenStr = parts[3].replace("golden", "").trim();
    const actualStr = parts[4].replace("actual", "").trim();
    const deltaStr = parts[5].replace("delta", "").trim();
    const status = parts[6].trim() === "OK" ? "PASS" : "FAIL";
    rows.push({
      drone,
      metric,
      golden: goldenStr,
      actual: actualStr,
      delta: deltaStr,
      tolerance: "±5%",
      status,
    });
  }
  return rows;
}

// ─── Pretty-print a table to stdout ─────────────────────────────────────────
function printTable(title, headers, rows, colWidths) {
  console.log(`\n${"=".repeat(80)}`);
  console.log(title);
  console.log("=".repeat(80));

  const fmt = (val, w) => String(val).padEnd(w);
  const header = headers.map((h, i) => fmt(h, colWidths[i])).join("  ");
  const sep = colWidths.map((w) => "-".repeat(w)).join("  ");
  console.log(header);
  console.log(sep);

  let passes = 0;
  let fails = 0;
  for (const row of rows) {
    const line = row
      .map((cell, i) => fmt(cell, colWidths[i]))
      .join("  ");
    console.log(line);
    if (row[row.length - 1] === "PASS") passes++;
    else fails++;
  }

  console.log(sep);
  console.log(`${passes} PASS  ${fails} FAIL  (${passes + fails} total)\n`);
  return fails;
}

// ─── JSON output ─────────────────────────────────────────────────────────────
function printJSON(metricsRows, fpRows) {
  const out = {
    generated: new Date().toISOString(),
    metrics: metricsRows,
    fingerprints: fpRows,
    summary: {
      metrics_pass: metricsRows.filter((r) => r.status === "PASS").length,
      metrics_fail: metricsRows.filter((r) => r.status === "FAIL").length,
      fingerprint_pass: fpRows.filter((r) => r.status === "PASS").length,
      fingerprint_fail: fpRows.filter((r) => r.status === "FAIL").length,
    },
  };
  console.log(JSON.stringify(out, null, 2));
}

// ─── Main ─────────────────────────────────────────────────────────────────────
function main() {
  const args = process.argv.slice(2);
  const wantMetrics = !args.includes("--fingerprint-only");
  const wantFingerprint = !args.includes("--metrics-only");
  const jsonMode = args.includes("--json");

  const rustDir = findRustDir();

  if (!jsonMode) {
    process.stderr.write(`Running cargo tests in ${rustDir}\n`);
  }

  let metricsRows = [];
  let fpRows = [];

  if (wantMetrics) {
    if (!jsonMode) process.stderr.write("  cargo test --test validation_metrics...\n");
    const out = runCargoTest(rustDir, "validation_metrics");
    metricsRows = parseMetricsRows(out);
  }

  if (wantFingerprint) {
    if (!jsonMode) process.stderr.write("  cargo test --test validation_fingerprint...\n");
    const out = runCargoTest(rustDir, "validation_fingerprint");
    fpRows = parseFingerprintRows(out);
  }

  if (jsonMode) {
    printJSON(metricsRows, fpRows);
    const fails =
      metricsRows.filter((r) => r.status === "FAIL").length +
      fpRows.filter((r) => r.status === "FAIL").length;
    process.exit(fails > 0 ? 1 : 0);
  }

  let totalFails = 0;

  if (wantMetrics && metricsRows.length > 0) {
    const tableRows = metricsRows.map((r) => [
      r.drone,
      r.metric,
      r.spec,
      r.sim,
      r.delta,
      r.tolerance,
      r.status,
    ]);
    totalFails += printTable(
      "VALIDATION METRICS  (spec vs sim delta table)",
      ["Drone", "Metric", "Spec", "Sim", "Delta%", "Tolerance", "Status"],
      tableRows,
      [30, 18, 14, 14, 9, 10, 6]
    );
  } else if (wantMetrics) {
    console.warn("WARNING: No metrics rows parsed — is validation_metrics.rs printing pipe-table rows?");
  }

  if (wantFingerprint && fpRows.length > 0) {
    const tableRows = fpRows.map((r) => [
      r.drone,
      r.metric,
      r.golden,
      r.actual,
      r.delta,
      r.tolerance,
      r.status,
    ]);
    totalFails += printTable(
      "FINGERPRINT SNAPSHOTS  (golden vs actual, ±5% tolerance)",
      ["Drone", "Metric", "Golden", "Actual", "Delta", "Tolerance", "Status"],
      tableRows,
      [30, 14, 12, 12, 10, 10, 6]
    );
  } else if (wantFingerprint) {
    console.warn("WARNING: No fingerprint rows parsed — is validation_fingerprint.rs printing FINGERPRINT lines?");
  }

  if (totalFails > 0) {
    console.error(`\nTOTAL FAILURES: ${totalFails}`);
    process.exit(1);
  } else {
    console.log(`All checks passed.`);
    process.exit(0);
  }
}

main();
