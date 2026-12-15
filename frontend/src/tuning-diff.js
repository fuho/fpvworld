// Pure FC config diff: compare two fc objects and return structured per-field
// deltas. Used by the Tuning panel's "current vs stock" readout.
//
// BF-integer semantics are preserved 1:1 — values are compared as numbers and
// deltas are the raw integer difference, same units as BF CLI diff output.
//
// Scope: rates (rc_rate, rc_expo, super_rate per axis) and PID gains
// (p, i, d, ff per axis). FC link / level / ESC scalars are excluded — those
// belong to a different panel section and rarely need a drift readout.

export const RATE_FIELDS_DIFF = ['rc_rate', 'rc_expo', 'super_rate'];
export const PID_FIELDS_DIFF  = ['p', 'i', 'd', 'ff'];
export const AXES_DIFF        = ['roll', 'pitch', 'yaw'];

/**
 * Compute per-field differences between `current` and `stock` fc objects.
 *
 * @param {object} current  - fc object with rates and pid sub-objects
 * @param {object} stock    - fc object representing the "stock" (baseline) config
 * @returns {object} deltas - {
 *   rates: { roll: { rc_rate: {cur, stk, delta}, ... }, pitch: {…}, yaw: {…} },
 *   pid:   { roll: { p: {cur, stk, delta}, ... }, pitch: {…}, yaw: {…} },
 *   anyDiff: boolean   — true when at least one field differs
 * }
 *
 * Missing / non-finite values result in cur/stk = null and delta = null for
 * that field, so callers can display "—" rather than crashing.
 */
export function computeFcDiff(current, stock) {
  const out = { rates: {}, pid: {}, anyDiff: false };

  for (const axis of AXES_DIFF) {
    out.rates[axis] = {};
    out.pid[axis]   = {};

    for (const key of RATE_FIELDS_DIFF) {
      const entry = _diffField(
        current?.rates?.[axis]?.[key],
        stock?.rates?.[axis]?.[key],
      );
      out.rates[axis][key] = entry;
      if (entry.delta !== null && entry.delta !== 0) out.anyDiff = true;
    }

    for (const key of PID_FIELDS_DIFF) {
      const entry = _diffField(
        current?.pid?.[axis]?.[key],
        stock?.pid?.[axis]?.[key],
      );
      out.pid[axis][key] = entry;
      if (entry.delta !== null && entry.delta !== 0) out.anyDiff = true;
    }
  }

  return out;
}

/** @private */
function _diffField(curRaw, stkRaw) {
  const cur = _num(curRaw);
  const stk = _num(stkRaw);
  if (cur === null || stk === null) return { cur, stk, delta: null };
  // Round to 4 decimal places so floating-point noise doesn't produce phantom diffs.
  const delta = Math.round((cur - stk) * 10000) / 10000;
  return { cur, stk, delta };
}

function _num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Format a single diff entry as a compact string.
 * Examples: "48→60 (+12)", "36 (=)", "—" (when missing)
 *
 * @param {{ cur: number|null, stk: number|null, delta: number|null }} entry
 * @param {number} [decimals=0]  decimal places for formatting
 * @returns {string}
 */
export function formatDiffEntry(entry, decimals = 0) {
  if (entry.cur === null || entry.stk === null) return '—';
  const fmt = (n) => Number.isFinite(n) ? n.toFixed(decimals) : '—';
  if (entry.delta === 0) return `${fmt(entry.cur)} (=)`;
  const sign = entry.delta > 0 ? '+' : '';
  return `${fmt(entry.stk)}→${fmt(entry.cur)} (${sign}${fmt(entry.delta)})`;
}

// Inline colour tokens for diff cells — avoids requiring new CSS rules.
const DIFF_COLORS = {
  'diff-unknown': 'rgba(255,255,255,0.35)',
  'diff-same':    'rgba(255,255,255,0.55)',
  'diff-up':      '#ff9966',
  'diff-down':    '#66ccff',
};

/**
 * Render a compact HTML diff table for the rates or pid group.
 * Returns an HTML string (no DOM created). Reuses the existing
 * `.tuning-table` and `.tuning-axis` CSS classes so no extra stylesheet is
 * needed; per-cell colour is applied inline.
 *
 * @param {'rates'|'pid'} group
 * @param {object} deltas  the out.rates or out.pid sub-object from computeFcDiff
 * @param {string[]} fields field keys (e.g. RATE_FIELDS_DIFF)
 * @param {string[]} [fieldLabels]  optional display labels aligned to `fields`
 * @returns {string}
 */
export function renderDiffTable(group, deltas, fields, fieldLabels) {
  const labels = fieldLabels || fields;
  let html = `<table class="tuning-table tuning-diff-table"><tr><th></th>`;
  for (const lbl of labels) html += `<th>${escDiff(lbl)}</th>`;
  html += '</tr>';

  for (const axis of AXES_DIFF) {
    html += `<tr><td class="tuning-axis">${escDiff(axis)}</td>`;
    for (const key of fields) {
      const entry = deltas?.[axis]?.[key] || { cur: null, stk: null, delta: null };
      const text  = formatDiffEntry(entry);
      const cls   = entry.delta === null ? 'diff-unknown'
                  : entry.delta === 0    ? 'diff-same'
                  : entry.delta > 0      ? 'diff-up'
                  :                        'diff-down';
      const color = DIFF_COLORS[cls] || '';
      html += `<td class="${cls}" style="color:${color};font-size:10px;font-family:monospace;">${escDiff(text)}</td>`;
    }
    html += '</tr>';
  }

  html += '</table>';
  return html;
}

// Minimal HTML escaper (no DOM; safe for pure JS environments).
function escDiff(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
