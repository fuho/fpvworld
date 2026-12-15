import { actionForEvent, keyLabel } from './keyboard-bindings.js';
import { addSectorPicker } from './sector-practice-view.js';
import { setFlightDialog } from './input.js';
// finish-screen.js — full-screen overlay shown when a race completes (N_LAPS or
// GATE_RUSH). Displays the finishing time, a delta to personal best, the last
// few leaderboard rows, and a dismiss prompt. Auto-dismisses after 8 s.
//
// Usage:
//   showFinishScreen(result, onDismiss)
//   hideFinishScreen()
//
// result shape:
//   { lapMs, isBest, deltaMs|null, mode, lapCount, leaderboard: Entry[],
//     splits?: { current: number[], pb: number[] } }
// Each Entry: { name, lapMs }
// splits.current: cumulative gate times (ms) for the completed lap
// splits.pb:      cumulative gate times (ms) from the previous personal best
//                 (omit or pass null/undefined when no PB exists)

import { getRuntime } from './app-runtime.js';
import { formatLapTime } from './race.js';
import { formatSplitDelta } from './race-modes.js';
import { medalFor, nextTierDelta, MEDAL_GLYPH, MEDAL_COLOR } from './training.js';

let overlayEl = null;
let _dismissTimer = null;
let _keyHandler = null;

const AUTO_DISMISS_MS = 8000;
const MAX_LB_ROWS = 3;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Show the finish screen overlay.
 *
 * @param {object} result
 *   lapMs      {number}          Finishing time in milliseconds.
 *   isBest     {boolean}         Whether this is a new personal best.
 *   deltaMs    {number|null}     Signed delta to previous best (null if no prior best).
 *   mode       {string}          RaceMode value ('time_trial'|'n_laps'|'gate_rush').
 *   lapCount   {number}          Number of laps completed.
 *   leaderboard {Array<{name:string, lapMs:number}>}  Optional leaderboard entries.
 *   courseCtx  {object|undefined} Course context for Retry/Next buttons:
 *                                 { courseName, gates, modeConfig, tiers }
 *                                 If omitted, Retry/Next buttons are not shown.
 *   splits     {object|undefined} Per-sector split data for comparison display:
 *                                 { current: number[], pb: number[] }
 *                                 current = cumulative gate times (ms) for this lap
 *                                 pb      = cumulative gate times (ms) from prior PB
 *                                 Omit (or pass falsy) when no PB exists.
 * @param {Function} onDismiss  Called once when the overlay is dismissed (Continue path).
 */
export function showFinishScreen(result, onDismiss) {
  hideFinishScreen(); // clean up any previous instance

  overlayEl = _buildOverlay(result, () => _dismiss(onDismiss));

  // A modal must remain visible and reachable even when the flight HUD
  // is hidden. Notifications still follow the overlay visibility setting.
  const container = result.courseCtx ? document.body : document.getElementById('ui-overlay') || document.body;
  container.appendChild(overlayEl);
  if (result.practice) {
    const { plan, launch } = result.practice;
    const card = overlayEl.firstElementChild;
    const summary = document.createElement('div');
    summary.append(...card.childNodes);
    card.appendChild(summary);
    card.className = 'sector-summary';
    const centerSelection = addSectorPicker(card, plan, index => {
      _cleanup(null);
      launch(plan, index);
    });
    centerSelection();
  }
  setFlightDialog(overlayEl, true);
  overlayEl.setAttribute?.('role', 'dialog');
  overlayEl.setAttribute?.('aria-modal', 'true');
  overlayEl.setAttribute?.('aria-label', 'Race results');
  if (result.courseCtx) (overlayEl.querySelector?.('#finish-next-stage') || overlayEl.querySelector?.('#finish-retry'))?.focus();

  // Key handler — stored so we can remove it on programmatic hide.
  // NOTE: must NOT use { once: true } — the handler ignores bare modifier keys
  // (Shift/Ctrl/Alt/Meta), but { once: true } would remove the listener after
  // that ignored tap, silently killing the keyboard-dismiss path. _cleanup()
  // removes the listener explicitly on every exit, so we manage removal here.
  _keyHandler = (e) => {
    if (result.courseCtx) {
      // Keep results still while the pilot reads splits or tabs between
      // actions. Enter and Space activate the focused button natively.
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        e.preventDefault?.();
        _dismiss(onDismiss);
      } else if (['reset', 'quickRestartRace'].includes(actionForEvent(e))) {
        e.preventDefault?.();
        overlayEl.querySelector?.('#finish-retry')?.click();
      }
      return;
    }
    // Ignore modifier-only keys so a bare Shift/Ctrl tap doesn't close it.
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    _dismiss(onDismiss);
  };
  window.addEventListener('keydown', _keyHandler);

  // Legacy notification-only uses still expire. Race summaries wait for a choice.
  if (!result.courseCtx) _dismissTimer = setTimeout(() => _dismiss(onDismiss), AUTO_DISMISS_MS);
}

/**
 * Programmatically hide the finish screen (e.g. on race reset) without
 * triggering the onDismiss callback.
 */
export function hideFinishScreen() {
  _cleanup(null);
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function _dismiss(onDismiss) {
  _cleanup(onDismiss);
}

function _cleanup(onDismiss) {
  setFlightDialog(overlayEl, false);
  if (_dismissTimer !== null) {
    clearTimeout(_dismissTimer);
    _dismissTimer = null;
  }
  if (_keyHandler !== null) {
    window.removeEventListener('keydown', _keyHandler);
    _keyHandler = null;
  }
  if (overlayEl && overlayEl.parentNode) {
    overlayEl.parentNode.removeChild(overlayEl);
  }
  overlayEl = null;
  if (typeof onDismiss === 'function') onDismiss();
}

// ---------------------------------------------------------------------------
// Sector split helpers (pure — no DOM access, fully testable)
// ---------------------------------------------------------------------------

/**
 * Compute per-sector display data from cumulative split arrays.
 *
 * Each entry in the returned array corresponds to one sector (gate-to-gate
 * interval). Sector i occupies the time between gate i−1 and gate i; sector 0
 * is from the start line to gate 1.
 *
 * @param {number[]} current  Cumulative ms at each gate for the completed lap.
 * @param {number[]} pb       Cumulative ms at each gate for the personal best.
 * @returns {{ sector: number, sectorMs: number, deltaMs: number, faster: boolean }[]}
 *          Empty array when the sector arrays are incompatible or degenerate.
 */
export function computeSectorDeltas(current, pb) {
  if (!Array.isArray(current) || !Array.isArray(pb)) return [];
  if (current.length === 0 || pb.length === 0) return [];
  if (current.length !== pb.length) return [];
  return current.map((cumulMs, i) => {
    const sectorMs  = i === 0 ? cumulMs : cumulMs - current[i - 1];
    const pbSectorMs = i === 0 ? pb[0]  : pb[i]   - pb[i - 1];
    const deltaMs   = sectorMs - pbSectorMs;
    return { sector: i + 1, sectorMs, deltaMs, faster: deltaMs < 0 };
  });
}

/**
 * Format a single sector delta row label.
 * e.g. "S1: 2.345  -0.123"
 *
 * @param {{ sector: number, sectorMs: number, deltaMs: number }} row
 * @returns {string}
 */
export function formatSectorDeltaRow(row) {
  const t     = formatLapTime(row.sectorMs);
  const delta = formatSplitDelta(row.deltaMs);
  return `S${row.sector}: ${t}  ${delta}`;
}

/** Map internal RaceMode values to human-readable labels. */
function _modeLabel(mode, lapCount) {
  switch (mode) {
    case 'n_laps':    return `${lapCount}-Lap Race`;
    case 'gate_rush': return 'Gate Rush';
    case 'elimination': return 'Elimination';
    case 'time_trial':
    default:          return 'Time Trial';
  }
}

/**
 * Build the overlay DOM element.
 *
 * @param {object}   result
 * @param {Function} onDismiss
 * @returns {HTMLElement}
 */
function _buildOverlay(result, onDismiss) {
  const { lapMs, isBest, deltaMs, mode, lapCount, leaderboard = [], dnf = false, dnfReason = null, courseCtx, splits, timePenaltyMs = 0, specClass } = result;

  const el = document.createElement('div');
  el.id = 'finish-screen';
  Object.assign(el.style, {
    position: 'fixed',
    inset: '0',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(6, 12, 22, 0.57)',
    backdropFilter: 'blur(6px)',
    zIndex: '9000',
    pointerEvents: 'auto',
    fontFamily: 'system-ui, sans-serif',
    fontVariantNumeric: 'tabular-nums',
    userSelect: 'none',
  });

  // --- Mode + lap label ---
  const { circuit } = result;
  const cleared = circuit && !dnf && result.tiers && medalFor(lapMs, result.tiers);
  const modeDiv = document.createElement('div');
  modeDiv.textContent = (circuit ? `Circuit ${circuit.number} / ${circuit.total}  ·  ` : '') +
    (courseCtx?.courseName ? courseCtx.courseName + '  ·  ' : '') +
    _modeLabel(mode, lapCount).toUpperCase();
  Object.assign(modeDiv.style, {
    color: '#c0d8ed',
    fontSize: '14px', fontWeight: '650',
    letterSpacing: '0.05em',
    marginBottom: '12px',
  });

  // --- Big finishing time (or DNF label) ---
  const timeDiv = document.createElement('div');
  if (dnf) {
    timeDiv.textContent = dnfReason || 'DNF';
    Object.assign(timeDiv.style, {
      color: '#ff4455',
      fontSize: 'clamp(22px, 3.8vw, 36px)',
      fontWeight: 'bold',
      letterSpacing: '0.05em',
      lineHeight: '1',
      marginBottom: '16px',
      textShadow: '0 0 20px rgba(255, 68, 85, 0.6)',
    });
  } else {
    timeDiv.textContent = formatLapTime(lapMs);
    Object.assign(timeDiv.style, {
      color: '#f1f8ff',
      fontSize: 'clamp(38px, 6vw, 58px)',
      fontWeight: 'bold',
      letterSpacing: '-0.04em',
      lineHeight: '1',
      marginBottom: '10px',
    });
  }

  // --- Delta / record badge ---
  const deltaDiv = document.createElement('div');
  if (dnf) {
    deltaDiv.textContent = 'Race invalidated';
    Object.assign(deltaDiv.style, {
      color: '#7a9cc2',
      fontSize: '15px',
      marginBottom: '20px',
    });
  } else if (result.practiceReason) {
    deltaDiv.textContent = `Practice · ${result.practiceReason} · Unranked`;
    Object.assign(deltaDiv.style, { color: '#ffc579', fontSize: '15px', marginBottom: '18px' });
  } else if (isBest) {
    deltaDiv.textContent = 'NEW RECORD!';
    Object.assign(deltaDiv.style, {
      color: '#6decd3',
      fontSize: '14px',
      fontWeight: 'bold',
      letterSpacing: '0.12em',
      marginBottom: '20px',
    });
  } else if (deltaMs !== null) {
    // slower → red, faster → green, dead-heat tie (0) → neutral. A tie is not an
    // improvement, so it must not borrow the green "faster" colour (matches the
    // sector-split convention below, which renders a 0 delta in #7a9cc2).
    const formatted = formatSplitDelta(deltaMs);
    const slower = deltaMs > 0;
    const faster = deltaMs < 0;
    deltaDiv.textContent = formatted;
    Object.assign(deltaDiv.style, {
      color: slower ? '#ff4455' : (faster ? '#00ff88' : '#7a9cc2'),
      fontSize: '20px',
      marginBottom: '20px',
    });
  } else {
    deltaDiv.textContent = 'First run — no comparison yet';
    Object.assign(deltaDiv.style, {
      color: '#7a9cc2',
      fontSize: '15px',
      marginBottom: '20px',
    });
  }

  // --- Missed-gate time penalty (shown when +5s ruleset was active and gates were skipped) ---
  const penaltyDiv = document.createElement('div');
  if (!dnf && timePenaltyMs > 0) {
    const raw = formatLapTime(result.rawMs ?? lapMs - timePenaltyMs);
    const count = result.missedGates || Math.round(timePenaltyMs / 5000);
    penaltyDiv.textContent = `${raw} flown + ${(timePenaltyMs / 1000).toFixed(0)}s · ${count} missed gate${count > 1 ? 's' : ''}`;
    Object.assign(penaltyDiv.style, {
      color: '#ff8844',
      fontSize: '15px',
      marginBottom: '10px',
      letterSpacing: '0.05em',
    });
  }

  // --- Medal display (optional, requires result.tiers + result.lapMs) ---
  const medalDiv = document.createElement('div');
  if (!dnf && result.tiers) {
    const medal = medalFor(lapMs, result.tiers);
    if (medal) {
      medalDiv.textContent = `${MEDAL_GLYPH[medal]} ${medal.toUpperCase()}`;
      Object.assign(medalDiv.style, {
        fontSize: '22px',
        fontWeight: 'bold',
        color: MEDAL_COLOR[medal],
        letterSpacing: '0.1em',
        marginBottom: '8px',
      });
    }
    const next = nextTierDelta(lapMs, result.tiers);
    if (next) {
      const subDiv = document.createElement('div');
      const deltaSec = (next.delta / 1000).toFixed(2);
      subDiv.textContent = `${deltaSec}s off ${next.nextMedal}`;
      Object.assign(subDiv.style, {
        fontSize: '13px',
        color: '#8a9cc0',
        marginBottom: medal ? '6px' : '14px',
        fontStyle: 'italic',
      });
      medalDiv.appendChild(subDiv);
    }
    if (medal) {
      Object.assign(medalDiv.style, { marginBottom: '14px' });
    }
  }

  // --- Per-sector split deltas vs PB (only shown when both current + pb splits exist
  //     and have the same sector count — hidden when no PB or layout mismatch) ---
  const sectorSection = document.createElement('div');
  if (!dnf && !result.practice && splits && Array.isArray(splits.current) && Array.isArray(splits.pb)) {
    const sectorRows = computeSectorDeltas(splits.current, splits.pb);
    if (sectorRows.length > 0) {
      Object.assign(sectorSection.style, {
        marginBottom: '18px',
        textAlign: 'left',
      });
      const sectorHeader = document.createElement('div');
      sectorHeader.textContent = 'SECTOR SPLITS';
      Object.assign(sectorHeader.style, {
        color: '#7a9cc2',
        fontSize: '11px',
        letterSpacing: '0.15em',
        marginBottom: '5px',
      });
      sectorSection.appendChild(sectorHeader);

      sectorRows.forEach((row) => {
        const rowEl = document.createElement('div');
        const t      = formatLapTime(row.sectorMs);
        const delta  = formatSplitDelta(row.deltaMs);
        const deltaColor = row.faster ? '#00ff88' : (row.deltaMs > 0 ? '#ff4455' : '#7a9cc2');
        // Build row safely without innerHTML to avoid XSS.
        const label = document.createElement('span');
        label.textContent = `S${row.sector}: ${t}  `;
        Object.assign(label.style, {
          color: '#cfe3ff',
          fontFamily: '"Courier New", monospace',
        });
        const deltaSpan = document.createElement('span');
        deltaSpan.textContent = delta;
        Object.assign(deltaSpan.style, {
          color: deltaColor,
          fontFamily: '"Courier New", monospace',
        });
        Object.assign(rowEl.style, {
          fontSize: '13px',
          lineHeight: '1.7',
        });
        rowEl.appendChild(label);
        rowEl.appendChild(deltaSpan);
        sectorSection.appendChild(rowEl);
      });
    }
  }

  // --- Leaderboard (up to MAX_LB_ROWS rows) ---
  const lbSection = document.createElement('div');
  const rows = leaderboard.slice(0, MAX_LB_ROWS);
  if (rows.length > 0) {
    Object.assign(lbSection.style, {
      marginBottom: '24px',
      textAlign: 'left',
    });
    const header = document.createElement('div');
    // FEAT-4: annotate the leaderboard header with the active spec class so the
    // pilot knows which class the board is filtered to (or "ALL CLASSES" when
    // the filter is 'All' / absent).
    const classLabel = specClass && specClass !== 'All' ? specClass.toUpperCase() : 'ALL CLASSES';
    header.textContent = `LEADERBOARD — ${classLabel}`;
    Object.assign(header.style, {
      color: '#7a9cc2',
      fontSize: '11px',
      letterSpacing: '0.15em',
      marginBottom: '6px',
    });
    lbSection.appendChild(header);

    rows.forEach((entry, i) => {
      const row = document.createElement('div');
      const rank = String(i + 1).padStart(2, ' ');
      const name = (entry.name || entry.droneName || 'Unknown').padEnd(12, ' ');
      const time = formatLapTime(entry.lapMs);
      row.textContent = `${rank}.  ${name}  ${time}`;
      Object.assign(row.style, {
        color: '#cfe3ff',
        fontSize: '14px',
        lineHeight: '1.7',
        fontFamily: '"Courier New", monospace',
      });
      lbSection.appendChild(row);
    });
  }

  // --- Action buttons (Continue, Retry, Next course) ---
  const btnDiv = document.createElement('div');
  Object.assign(btnDiv.style, {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: '8px',
    width: '100%',
    marginBottom: '10px',
  });

  const _makeBtn = (text, primary = false) => {
    const b = document.createElement('button');
    b.textContent = text;
    Object.assign(b.style, {
      background: primary ? '#65ead1' : '#213044',
      color: primary ? '#0d2530' : '#e2effd',
      border: `1px solid ${primary ? '#65ead1' : '#3a4b60'}`,
      borderRadius: '9px',
      padding: '11px 15px',
      fontWeight: primary ? '750' : '550',
      flex: primary ? '1 0 100%' : '1 1 124px',
      fontSize: '14px',
      fontFamily: 'inherit',
      cursor: 'pointer',
      outlineOffset: '2px',
    });
    return b;
  };

  // Retry this course (re-arm exact same course + mode). Offered on a normal
  // finish AND on a DNF — retrying is the most common post-crash action.
  if (courseCtx) {
    if (cleared && circuit.advance) {
      const advance = _makeBtn(`Next · ${circuit.nextTitle}`, true);
      advance.id = 'finish-next-stage';
      advance.addEventListener('click', (e) => {
        e.stopPropagation();
        onDismiss();
        circuit.advance();
      });
      btnDiv.appendChild(advance);
    }
    const retryBtn = _makeBtn('Retry this course', !cleared);
    retryBtn.id = 'finish-retry';
    retryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      _cleanup(null); // dismiss without calling onDismiss (we're re-arming, not freeing)
      const armRace = getRuntime('fpvArmRace');
      if (armRace) {
        armRace(courseCtx.courseName, courseCtx.gates, courseCtx.modeConfig, courseCtx.tiers, courseCtx.theme,
          ...(courseCtx.selectedGhost ? [courseCtx.world, courseCtx.selectedGhost]
            : courseCtx.world ? [courseCtx.world] : []));
      }
    });
    btnDiv.appendChild(retryBtn);
  }

  // Next course (open the course picker).
  if (circuit) {
    if (cleared && circuit.milestone) {
      const reward = document.createElement('div');
      reward.textContent = `Earned · ${circuit.milestone}`;
      Object.assign(reward.style, { color: '#bdf4e9', fontSize: '15px', marginTop: '7px', letterSpacing: 'normal' });
      medalDiv.appendChild(reward);
    }
    const complete = cleared && !circuit.advance;
    const overview = _makeBtn(complete ? 'Circuit complete · View results' : 'View circuit', complete);
    overview.id = 'finish-circuit';
    overview.addEventListener('click', e => {
      e.stopPropagation();
      onDismiss();
      circuit.overview();
    });
    btnDiv.appendChild(overview);
  } else if (!dnf && courseCtx) {
    const nextBtn = _makeBtn('Next course…');
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onDismiss();
      // Open picker — this is always available as a global; avoids circular import.
      const openPicker = getRuntime('fpvOpenCoursePicker');
      if (typeof openPicker === 'function') {
        openPicker();
      }
    });
    btnDiv.appendChild(nextBtn);
  }

  // Continue → free flight (always present).
  const btn = _makeBtn('Continue');
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onDismiss();
  });
  btnDiv.appendChild(btn);

  // --- Dismiss hint ---
  const hintDiv = document.createElement('div');
  hintDiv.textContent = courseCtx
    ? `${keyLabel('reset') || 'Enter'} to retry  ·  Esc for free flight`
    : 'Press any key to continue';
  Object.assign(hintDiv.style, {
    color: '#acc1d9',
    fontSize: '12px',
    letterSpacing: '0.1em',
    marginTop: '4px',
  });

  // Clicking the dark backdrop also dismisses.
  el.addEventListener('click', (e) => {
    if (e.target === el) onDismiss();
  });

  const card = courseCtx ? document.createElement('section') : el;
  if (courseCtx) {
    Object.assign(card.style, {
      boxSizing: 'border-box', width: 'min(438px, calc(100vw - 32px))',
      maxHeight: 'calc(100dvh - 54px)', overflow: 'auto', padding: '26px',
      background: '#101a28f7', border: '1px solid #3c5166', borderRadius: '18px',
      boxShadow: '0 18px 78px #06101ccc', textAlign: 'center', overflowWrap: 'anywhere',
    });
    el.appendChild(card);
  }
  card.appendChild(modeDiv);
  card.appendChild(timeDiv);
  card.appendChild(deltaDiv);
  if (penaltyDiv.textContent) card.appendChild(penaltyDiv);
  if (medalDiv.childNodes.length > 0 || medalDiv.textContent) card.appendChild(medalDiv);
  if (sectorSection.childNodes.length > 0) card.appendChild(sectorSection);
  if (rows.length > 0) card.appendChild(lbSection);
  card.appendChild(btnDiv);
  card.appendChild(hintDiv);

  return el;
}
