import { setFlightDialog } from './input.js';
// course-picker.js — modal panel that lets the pilot select a saved course
// (from gate-editor's localStorage) plus a race mode and lap count, then
// kick off a race. Appears in the centre of the viewport; z-index 8000.
//
// Usage:
//   showCoursePicker(onStart)
//   hideCoursePicker()
//
// onStart(courseName, gates, modeConfig[, tiers]) is called when the pilot
// clicks "Start Race" or a challenge "Start" button.
// modeConfig: { mode: RaceMode, laps: number }
// tiers (optional): { gold: ms, silver: ms, bronze: ms }

import { loadCourses, deserializeCourse } from './gate-editor.js';
import { sceneFromQuery } from './venue.js';
import { RaceMode } from './race-modes.js';
import { RaceRuleset } from './race-start.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';
import { BUNDLED_CHALLENGES, TINY_COURSE_ID, isTinyDrone } from './bundled-challenges/index.js';
import { loadLeaderboard, getPersonalBest, getBestEntryForCourse } from './leaderboard.js';
import { MEDAL_GLYPH, medalFor } from './training.js';
import { formatLapTime } from './race.js';
import { SPEC_CLASSES, classForDrone } from './spec-class.js';
import {
  GATE_COLLISION_OPTIONS, loadGateCollisionMode, saveGateCollisionMode, areGatesVirtual,
} from './gate-collision-mode.js';

let panelEl = null;
const PANEL_ID = 'course-picker-panel';

// ---------------------------------------------------------------------------
// Spec-class selector state
// ---------------------------------------------------------------------------

/**
 * The spec class the pilot selected before starting this race. Set in the
 * course-picker UI and read by main.js via getSelectedSpecClass() immediately
 * before arming the race. Defaults to 'All' (no filtering).
 */
let _selectedSpecClass = 'All';

/**
 * Return the currently selected spec class from the course-picker selector.
 * Called by main.js after the pilot clicks Start Race / a challenge Start button.
 * Returns 'All' when the picker has never been opened or the user didn't change it.
 */
export function getSelectedSpecClass() {
  return _selectedSpecClass;
}

/**
 * Derive an initial spec-class suggestion from the active drone so the selector
 * opens on the right class. Reads window.fpvActiveDrone (injected by main.js).
 * Falls back to 'All' if the hook is absent or the drone has no diameter data.
 */
function _suggestClassFromActiveDrone() {
  const getter = typeof window !== 'undefined' ? window.fpvActiveDrone : null;
  if (typeof getter !== 'function') return 'All';
  try {
    const config = getter();
    const derived = classForDrone(config);
    // 'Open' fallback means the diameter was missing or invalid — keep 'All' in
    // that case so the board doesn't silently hide existing entries.
    return derived !== 'Open' ? derived : 'All';
  } catch {
    return 'All';
  }
}

// ---------------------------------------------------------------------------
// Ghost-leaderboard helpers
// ---------------------------------------------------------------------------

/**
 * Return true if any leaderboard entry for (courseName × mode × *any drone*)
 * has a ghost array.
 */
export function _boardHasGhostForCourse(board, courseName, mode) {
  if (!board || !board.entries) return false;
  const prefix = `${courseName}::${mode}::`;
  for (const key of Object.keys(board.entries)) {
    if (!key.startsWith(prefix)) continue;
    const list = board.entries[key];
    if (Array.isArray(list) && list.some(e => Array.isArray(e.ghost) && e.ghost.length >= 2)) return true;
  }
  return false;
}

/**
 * Return the ghost samples from the fastest leaderboard entry that has them,
 * across all drones, for (courseName × mode). Returns null if none found.
 */
export function _getBestGhostSamples(board, courseName, mode) {
  if (!board || !board.entries) return null;
  const prefix = `${courseName}::${mode}::`;
  let bestMs = Infinity;
  let bestSamples = null;
  for (const key of Object.keys(board.entries)) {
    if (!key.startsWith(prefix)) continue;
    const list = board.entries[key];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (Array.isArray(entry.ghost) && entry.ghost.length >= 2 && entry.lapMs < bestMs) {
        bestMs = entry.lapMs;
        bestSamples = entry.ghost;
      }
    }
  }
  return bestSamples;
}

let activeTab = 'challenges';
let activeRuleset = RaceRuleset.STRICT; // persists across tab switches within a picker session

// ---------------------------------------------------------------------------
// Mode configuration options shown in the UI
// ---------------------------------------------------------------------------

const MODE_OPTIONS = [
  { label: 'Time Trial',   mode: RaceMode.TIME_TRIAL,  laps: 1 },
  { label: '3-Lap Race',   mode: RaceMode.N_LAPS,      laps: 3 },
  { label: '5-Lap Race',   mode: RaceMode.N_LAPS,      laps: 5 },
  { label: 'Gate Rush',    mode: RaceMode.GATE_RUSH,   laps: 1 },
  { label: 'Elimination',  mode: RaceMode.ELIMINATION, laps: 1 }, // FEAT-5: beat the pace or DNF
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Show the course picker panel.
 *
 * @param {Function} onStart  Called with (courseName, gates, modeConfig[, tiers])
 *                            when the pilot clicks "Start Race" or a challenge
 *                            "Start" button.
 */
export function showCoursePicker(onStart) {
  // Never stack the Course Picker on top of the first-run landing card.
  const landing = typeof document !== 'undefined' ? document.getElementById('landing-card-overlay') : null;
  if (landing && landing.parentNode) landing.parentNode.removeChild(landing);

  if (!panelEl) _buildPanel();

  registerWindow(panelEl, {
    id: PANEL_ID,
    title: 'Select Course',
    defaultSize: { width: 396 },
    onClose: () => {
      setFlightDialog(panelEl, false);
      window.removeEventListener('keydown', onPickerKey);
    },
  });

  activeTab = 'challenges';
  activeRuleset = RaceRuleset.STRICT; // reset to default each time the picker opens
  // Pre-seed the class selector to match the active drone so the pilot doesn't
  // have to change it manually each session. 'All' is the safe fallback.
  _selectedSpecClass = _suggestClassFromActiveDrone();
  _render(onStart);
  openWindow(PANEL_ID);
  setFlightDialog(panelEl, true);
  window.addEventListener('keydown', onPickerKey);
  panelEl.querySelector('#cp-tab-challenges')?.focus?.();
}

function onPickerKey(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    hideCoursePicker();
  }
}

/** Programmatically close the picker (e.g. after race starts or on reset). */
export function hideCoursePicker() {
  closeWindow(PANEL_ID);
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function _buildPanel() {
  panelEl = document.createElement('div');
  panelEl.id = PANEL_ID;
  Object.assign(panelEl.style, {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: '396px',
    padding: '16px 18px',
    background: 'rgba(16, 20, 28, 0.96)',
    backdropFilter: 'blur(12px)',
    border: '1px solid rgba(148, 163, 184, 0.22)',
    borderRadius: '12px',
    boxShadow: '0 14px 40px rgba(0, 0, 0, 0.55)',
    font: '12px var(--ui-font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif)',
    color: '#e2e8f0',
    zIndex: '8000',
    pointerEvents: 'auto',
    display: 'flex',
    flexDirection: 'column',
  });
  const overlay = document.getElementById('ui-overlay') || document.body;
  overlay.appendChild(panelEl);
}

/** Build the ruleset toggle HTML (radio pair: strict vs +5s). */
function _rulesetHTML() {
  const s = (v) => v === activeRuleset ? ' checked' : '';
  return `
    <div style="margin-bottom:10px">
      <div style="color:#94a3b8;font-size:10.5px;letter-spacing:0.1em;margin-bottom:4px">MISSED GATE RULE</div>
      <label style="display:block;padding:2px 0;cursor:pointer">
        <input type="radio" name="cp-ruleset" value="${RaceRuleset.STRICT}"${s(RaceRuleset.STRICT)}
          style="accent-color:#5eead4;margin-right:6px">
        Strict — backtrack to clear missed gates
      </label>
      <label style="display:block;padding:2px 0;cursor:pointer">
        <input type="radio" name="cp-ruleset" value="${RaceRuleset.PLUS_5S}"${s(RaceRuleset.PLUS_5S)}
          style="accent-color:#5eead4;margin-right:6px">
        +5s per missed gate (MultiGP style)
      </label>
    </div>
  `;
}

/** Wire the ruleset radios after a render so activeRuleset stays in sync. */
function _wireRulesetRadios() {
  for (const r of panelEl.querySelectorAll('input[name="cp-ruleset"]')) {
    r.addEventListener('change', () => { activeRuleset = r.value; });
  }
}

/** Build the spec-class selector HTML (a <select> element). */
function _specClassHTML() {
  const options = SPEC_CLASSES.map(c =>
    `<option value="${c}"${c === _selectedSpecClass ? ' selected' : ''}>${c === 'All' ? 'All classes' : c}</option>`
  ).join('');
  return `
    <div style="margin-bottom:10px">
      <div style="color:#94a3b8;font-size:10.5px;letter-spacing:0.1em;margin-bottom:4px">SPEC CLASS (leaderboard filter)</div>
      <select id="cp-spec-class" style="width:100%">
        ${options}
      </select>
    </div>
  `;
}

/** Build the gate-collision mode selector HTML (Auto / Virtual / Physical). */
function _gateCollisionHTML() {
  const current = loadGateCollisionMode();
  const options = GATE_COLLISION_OPTIONS.map(o =>
    `<option value="${o.id}"${o.id === current ? ' selected' : ''}>${o.label}</option>`
  ).join('');
  return `
    <div style="margin-bottom:10px">
      <div style="color:#94a3b8;font-size:10.5px;letter-spacing:0.1em;margin-bottom:4px">GATE FRAMES (virtual vs solid)</div>
      <select id="cp-gate-collision" style="width:100%">
        ${options}
      </select>
    </div>
  `;
}

/** Wire the gate-collision selector so changes persist and live-refresh badges. */
function _wireGateCollisionSelect(onStart) {
  const sel = panelEl.querySelector('#cp-gate-collision');
  if (!sel) return;
  sel.addEventListener('change', () => {
    saveGateCollisionMode(sel.value);
    if (typeof window !== 'undefined' && typeof window.fpvOnGateCollisionModeChange === 'function') {
      window.fpvOnGateCollisionModeChange();
    }
    _render(onStart);
  });
}

/** Wire the spec-class selector after a render so _selectedSpecClass stays in sync. */
function _wireSpecClassSelect() {
  const sel = panelEl.querySelector('#cp-spec-class');
  if (!sel) return;
  sel.addEventListener('change', () => { _selectedSpecClass = sel.value; });
}

/** Full re-render of the panel contents. */
function _render(onStart) {
  if (!panelEl) return;

  // Tab bar markup
  const tabBarHTML = `
    <div style="display:flex;gap:4px;margin-bottom:10px">
      <button id="cp-tab-challenges" style="flex:1;${activeTab === 'challenges' ? 'border-color:#00e0ff;color:#00e0ff' : ''}">Challenges</button>
      <button id="cp-tab-mycourses" style="flex:1;${activeTab === 'mycourses' ? 'border-color:#00e0ff;color:#00e0ff' : ''}">My Courses</button>
    </div>
  `;

  if (activeTab === 'challenges') {
    _renderChallenges(onStart, tabBarHTML);
  } else {
    _renderMyCourses(onStart, tabBarHTML);
  }

  _styleInputs(panelEl);
  _wireRulesetRadios();
  _wireSpecClassSelect();
  _wireGateCollisionSelect(onStart);

  // Wire tab buttons
  panelEl.querySelector('#cp-tab-challenges').addEventListener('click', () => {
    activeTab = 'challenges';
    _render(onStart);
  });
  panelEl.querySelector('#cp-tab-mycourses').addEventListener('click', () => {
    activeTab = 'mycourses';
    _render(onStart);
  });
}

/**
 * Build the "Your best:" HTML snippet for a challenge row.
 * Pure function — no DOM/I/O, exported for unit testing.
 *
 * @param {object|null} pb   - leaderboard entry { lapMs, ... } or null
 * @param {object}      tiers - { gold, silver, bronze } threshold ms
 * @returns {string} HTML fragment, or '' if pb is null
 */
export function _buildPbLine(pb, tiers) {
  if (!pb || typeof pb.lapMs !== 'number') return '';
  const medal = medalFor(pb.lapMs, tiers);
  const glyph = medal ? MEDAL_GLYPH[medal] + ' ' : '';
  return `<div style="font-size:10px;color:#c8e6c9;margin-top:2px">Your best: ${glyph}${formatLapTime(pb.lapMs)}</div>`;
}

/**
 * Decide whether the active drone is a sub-100 mm / cinewhoop class quad, so
 * the tiny-whoop course can carry a soft "best for whoops" hint. Reads the
 * window.fpvActiveDrone() hook main.js exposes; tolerant of it being absent
 * (e.g. in unit tests) — returns false rather than throwing. Exported pure-ish
 * for testing via an injected getter.
 */
export function _activeDroneIsTiny(getActiveDrone) {
  const getter = getActiveDrone
    || (typeof window !== 'undefined' ? window.fpvActiveDrone : null);
  if (typeof getter !== 'function') return false;
  try {
    return isTinyDrone(getter());
  } catch {
    return false;
  }
}

/** Render the Challenges tab. */
function _renderChallenges(onStart, tabBarHTML) {
  // Load leaderboard once for ghost affordance detection.
  let board;
  try { board = loadLeaderboard(); } catch { board = { entries: {} }; }

  // Soft suggestion: when a whoop-class drone is active, badge the tiny course.
  const suggestTiny = _activeDroneIsTiny();

  const scene = sceneFromQuery(window.location?.search);
  const gateMode = loadGateCollisionMode();
  const venueLabels = { island: 'Island', bando: 'Bando', canyon: 'Canyon', alder: 'Alder Valley' };
  const alderItemHTML = scene === 'alder' ? (() => {
    const tiers = { gold: 22000, silver: 30000, bronze: 42000 };
    const tiersStr = `${MEDAL_GLYPH.gold} 22.0s  ${MEDAL_GLYPH.silver} 30.0s  ${MEDAL_GLYPH.bronze} 42.0s`;
    const pb = getBestEntryForCourse(board, 'Alder Valley', RaceMode.TIME_TRIAL);
    const pbLine = _buildPbLine(pb, tiers);
    const isVirtual = areGatesVirtual(gateMode, 'intermediate');
    const gateBadge = isVirtual
      ? `<span style="margin-left:6px;font-size:9px;padding:1px 5px;border-radius:3px;background:rgba(94,234,212,0.14);color:#5eead4;border:1px solid rgba(94,234,212,0.3)" title="Pass-through holographic gates (no frame crash)">VIRTUAL</span>`
      : `<span style="margin-left:6px;font-size:9px;padding:1px 5px;border-radius:3px;background:rgba(245,158,11,0.14);color:#fbbf24;border:1px solid rgba(245,158,11,0.3)" title="Solid physical gate frames (clipping the rim bounces/crashes)">SOLID</span>`;
    return `
      <div style="padding:8px 0;border-bottom:1px solid rgba(148,163,184,0.16)">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div>
            <span style="font-weight:bold">Alder Valley</span>
            <span style="margin-left:6px;font-size:10px;color:#94a3b8;text-transform:uppercase">INTERMEDIATE</span>${gateBadge}
          </div>
          <div style="display:flex;gap:4px;align-items:center">
            <button class="cp-alder-start" style="white-space:nowrap">Start</button>
          </div>
        </div>
        <div style="font-size:10.5px;color:#cbd5e1;margin:3px 0">Graded mountain valley roads, timber bridges, lakes, and farmstead gates — ready to fly out of the box.</div>
        <div style="font-size:10px;color:#94a3b8">${tiersStr}</div>
        ${pbLine}
      </div>
    `;
  })() : '';
  const challengeItems = alderItemHTML + BUNDLED_CHALLENGES.filter(c => (c.scene ?? 'island') === scene).map((c) => {
    const { gold, silver, bronze } = c.tiers;
    const tiersStr = `${MEDAL_GLYPH.gold} ${(gold / 1000).toFixed(1)}s  ${MEDAL_GLYPH.silver} ${(silver / 1000).toFixed(1)}s  ${MEDAL_GLYPH.bronze} ${(bronze / 1000).toFixed(1)}s`;
    // Check if the PB entry for this challenge has a ghost array.
    const pb = getBestEntryForCourse(board, c.course.name, RaceMode.TIME_TRIAL);
    const pbLine = _buildPbLine(pb, c.tiers);
    // PB may be keyed to any drone — scan all keys for this course.
    const hasGhost = _boardHasGhostForCourse(board, c.course.name, RaceMode.TIME_TRIAL);
    const ghostBtn = hasGhost
      ? `<button class="cp-race-ghost" data-id="${c.id}" style="white-space:nowrap;font-size:10px;padding:3px 8px" title="Race your best ghost">Race ghost</button>`
      : '';
    // Soft hint on the tiny course when a whoop-class drone is active. Purely
    // advisory — the pilot can still pick any course on any drone.
    const tinyHint = (suggestTiny && c.id === TINY_COURSE_ID)
      ? `<span style="margin-left:6px;font-size:10px;color:#00e0ff" title="Best for your sub-100 mm drone">★ for whoops</span>`
      : '';
    const isVirtual = areGatesVirtual(gateMode, c.category);
    const gateBadge = isVirtual
      ? `<span style="margin-left:6px;font-size:9px;padding:1px 5px;border-radius:3px;background:rgba(94,234,212,0.14);color:#5eead4;border:1px solid rgba(94,234,212,0.3)" title="Pass-through holographic gates (no frame crash)">VIRTUAL</span>`
      : `<span style="margin-left:6px;font-size:9px;padding:1px 5px;border-radius:3px;background:rgba(245,158,11,0.14);color:#fbbf24;border:1px solid rgba(245,158,11,0.3)" title="Solid physical gate frames (clipping the rim bounces/crashes)">SOLID</span>`;
    return `
      <div style="padding:6px 0;border-bottom:1px solid #2a2a4a">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div>
            <span style="font-weight:bold">${c.course.name}</span>
            <span style="margin-left:6px;font-size:10px;color:#7a9cc2;text-transform:uppercase">${c.category}</span>${gateBadge}${tinyHint}
          </div>
          <div style="display:flex;gap:4px;align-items:center">
            ${ghostBtn}
            <button class="cp-challenge-start" data-id="${c.id}" style="white-space:nowrap">Start</button>
          </div>
        </div>
        <div style="font-size:10px;color:#aac;margin:3px 0">${c.description}</div>
        <div style="font-size:10px;color:#7a9cc2">${tiersStr}</div>
        ${pbLine}
      </div>
    `;
  }).join('');

  panelEl.innerHTML = `
    <div style="font-weight:600;font-size:13px;margin:14px 0 10px;letter-spacing:0.1em;color:#f1f5f9">
      SELECT COURSE · ${(venueLabels[scene] || scene).toUpperCase()}
    </div>
    ${tabBarHTML}
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:4px 0 10px">
      <span style="font-size:10px;color:#94a3b8;letter-spacing:0.08em">VENUE:</span>
      ${['island', 'bando', 'canyon', 'alder'].filter(id => id !== scene).map(id =>
        `<a style="color:#5eead4;text-decoration:none;font-size:11.5px;padding:2px 7px;border-radius:4px;background:rgba(94,234,212,0.10);border:1px solid rgba(94,234,212,0.28)" href="?scene=${id}&amp;courses=1">${venueLabels[id]}</a>`).join('')}
    </div>
    ${_rulesetHTML()}
    ${_specClassHTML()}
    ${_gateCollisionHTML()}
    <div id="cp-challenge-list" style="max-height:42vh;overflow-y:auto;padding-right:6px;padding-bottom:10px;border-top:1px solid rgba(148,163,184,0.16);border-bottom:1px solid rgba(148,163,184,0.16)">
      ${challengeItems}
    </div>
    <div style="margin-top:10px;display:flex;justify-content:flex-end">
      <button id="cp-cancel">Close</button>
    </div>
  `;

  panelEl.querySelector('#cp-cancel').addEventListener('click', hideCoursePicker);

  const alderBtn = panelEl.querySelector('.cp-alder-start');
  if (alderBtn) {
    alderBtn.addEventListener('click', async () => {
      hideCoursePicker();
      let course = typeof window !== 'undefined' ? window.fpvAlderCourse : null;
      if (!course) {
        const [{ alderValley }, { buildRaceCourse }] = await Promise.all([
          import('./maps-editor/alder-valley.js'),
          import('./maps-editor/send-to-race.js'),
        ]);
        course = buildRaceCourse(alderValley());
      }
      if (typeof onStart === 'function' && course) {
        onStart(
          course.name,
          course.gates,
          { mode: RaceMode.TIME_TRIAL, laps: 1, ruleset: activeRuleset, category: 'intermediate' },
          { gold: 22000, silver: 30000, bronze: 42000 },
          0x4de2a8,
          // When already booted on ?scene=alder, base world IS Alder Valley (pass null to avoid rebuilding)
          scene === 'alder' ? null : course.world,
        );
      }
    });
  }

  for (const btn of panelEl.querySelectorAll('.cp-challenge-start')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const challenge = BUNDLED_CHALLENGES.find(c => c.id === id);
      if (!challenge) return;
      hideCoursePicker();
      if (typeof onStart === 'function') {
        onStart(
          challenge.course.name,
          challenge.course.gates,
          { mode: RaceMode.TIME_TRIAL, laps: 1, ruleset: activeRuleset, category: challenge.category },
          challenge.tiers,
          challenge.course.theme, // optional LED accent theme (0xRRGGBB) for gate frames
        );
      }
    });
  }

  // Wire ghost-race buttons: load the ghost samples from the leaderboard PB and
  // hand them to the GhostController via the window.fpvGhost handle.
  for (const btn of panelEl.querySelectorAll('.cp-race-ghost')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const challenge = BUNDLED_CHALLENGES.find(c => c.id === id);
      if (!challenge) return;
      const samples = _getBestGhostSamples(board, challenge.course.name, RaceMode.TIME_TRIAL);
      if (samples && typeof window !== 'undefined' && window.fpvGhost) {
        hideCoursePicker();
        window.fpvGhost.loadGhost(samples);
      }
    });
  }
}

/** Render the My Courses tab. */
function _renderMyCourses(onStart, tabBarHTML) {
  const store = (typeof window !== 'undefined' && window.localStorage) || undefined;
  const coursesMap = loadCourses(store);
  const courseNames = Object.keys(coursesMap).sort();

  if (courseNames.length === 0) {
    _renderEmpty(tabBarHTML, onStart);
    return;
  }

  // Build mode radio options markup.
  const modeRadios = MODE_OPTIONS.map((opt, i) => {
    const val = `${opt.mode}:${opt.laps}`;
    const checked = i === 0 ? ' checked' : '';
    return `<label style="display:block;padding:3px 0;cursor:pointer">
      <input type="radio" name="cp-mode" value="${val}"${checked}
        style="accent-color:#00e0ff;margin-right:6px">
      ${opt.label}
    </label>`;
  }).join('');

  // Build course list options.
  const courseOptions = courseNames.map((n) =>
    `<option value="${n}">${n}</option>`
  ).join('');

  panelEl.innerHTML = `
    <div style="font-weight:bold;font-size:13px;margin-bottom:10px;letter-spacing:0.1em">
      SELECT COURSE
    </div>
    ${tabBarHTML}

    <div style="margin-bottom:10px">
      <div style="color:#7a9cc2;font-size:11px;letter-spacing:0.1em;margin-bottom:4px">COURSE</div>
      <select id="cp-course" style="width:100%">
        ${courseOptions}
      </select>
    </div>

    <div style="margin-bottom:14px">
      <div style="color:#7a9cc2;font-size:11px;letter-spacing:0.1em;margin-bottom:4px">MODE</div>
      <div id="cp-modes">${modeRadios}</div>
    </div>

    ${_rulesetHTML()}
    ${_specClassHTML()}

    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button id="cp-start" style="flex:1">Start Race</button>
      <button id="cp-ghost" style="flex:1">Race ghost</button>
      <button id="cp-cancel">Cancel</button>
    </div>
  `;

  // Load board once for ghost detection.
  let board2;
  try { board2 = loadLeaderboard(); } catch { board2 = { entries: {} }; }

  // Show/hide ghost button based on whether we have ghost data for the current course.
  const courseSelect = panelEl.querySelector('#cp-course');
  const ghostBtn = panelEl.querySelector('#cp-ghost');

  function _updateGhostBtnVisibility() {
    // Reload the leaderboard on each call so ghost-button visibility stays
    // accurate even if the picker remains open across a race finish.
    let board2;
    try { board2 = loadLeaderboard(); } catch { board2 = { entries: {} }; }
    const cn = courseSelect ? courseSelect.value : '';
    const modeVal = panelEl.querySelector('input[name="cp-mode"]:checked')?.value || '';
    const [modeKey] = modeVal.split(':');
    const has = cn && modeKey && _boardHasGhostForCourse(board2, cn, modeKey);
    if (ghostBtn) ghostBtn.style.display = has ? '' : 'none';
  }

  _updateGhostBtnVisibility();
  if (courseSelect) courseSelect.addEventListener('change', _updateGhostBtnVisibility);
  for (const radio of panelEl.querySelectorAll('input[name="cp-mode"]')) {
    radio.addEventListener('change', _updateGhostBtnVisibility);
  }

  // Append the error line BEFORE wiring the #cp-start click listener so that
  // panelEl.querySelector('#cp-error') inside the handler always finds the element.
  // (Previously errLine was appended after the listener, causing the error to be
  // silently swallowed on a mid-click re-render: querySelector returned null.)
  const errLine = document.createElement('div');
  errLine.id = 'cp-error';
  Object.assign(errLine.style, {
    color: '#ff4455',
    fontSize: '11px',
    marginTop: '6px',
    minHeight: '14px',
  });
  panelEl.appendChild(errLine);

  // Wire events.
  panelEl.querySelector('#cp-start').addEventListener('click', () => {
    const courseName = panelEl.querySelector('#cp-course').value;
    const modeVal = panelEl.querySelector('input[name="cp-mode"]:checked')?.value;
    if (!courseName || !modeVal) return;

    const [modeKey, lapsStr] = modeVal.split(':');
    const modeConfig = { mode: modeKey, laps: Number(lapsStr), ruleset: activeRuleset };

    let gates, world;
    try {
      const raw = loadCourses(store)[courseName];
      ({ gates, world } = deserializeCourse(raw));
    } catch (e) {
      // Surface load errors without crashing the sim.
      const err = panelEl.querySelector('#cp-error');
      if (err) err.textContent = `Load failed: ${e.message}`;
      return;
    }

    hideCoursePicker();
    if (typeof onStart === 'function') {
      if (world) onStart(courseName, gates, modeConfig, undefined, undefined, world);
      else onStart(courseName, gates, modeConfig);
    }
  });

  // Race ghost: load ghost samples from leaderboard PB and hand to GhostController.
  if (ghostBtn) {
    ghostBtn.addEventListener('click', () => {
      const courseName = panelEl.querySelector('#cp-course').value;
      const modeVal = panelEl.querySelector('input[name="cp-mode"]:checked')?.value || '';
      const [modeKey] = modeVal.split(':');
      if (!courseName || !modeKey) return;
      const samples = _getBestGhostSamples(board2, courseName, modeKey);
      if (samples && typeof window !== 'undefined' && window.fpvGhost) {
        hideCoursePicker();
        window.fpvGhost.loadGhost(samples);
      }
    });
  }

  panelEl.querySelector('#cp-cancel').addEventListener('click', hideCoursePicker);
}

/** Render the empty-state (no saved courses), with tab bar. */
function _renderEmpty(tabBarHTML, onStart) {
  panelEl.innerHTML = `
    <div style="font-weight:bold;font-size:13px;margin-bottom:10px;letter-spacing:0.1em">
      SELECT COURSE
    </div>
    ${tabBarHTML}
    <div style="color:#7a9cc2;line-height:1.6;margin-bottom:14px">
      No saved courses.<br>
      Use the Gate Editor <kbd style="
        background:#22224a;border:1px solid #3a3a6a;
        border-radius:3px;padding:1px 5px">(I)</kbd>
      to build and save one.
    </div>
    <button id="cp-cancel">Close</button>
  `;
  _styleInputs(panelEl);
  panelEl.querySelector('#cp-cancel').addEventListener('click', hideCoursePicker);
  // Tab-button listeners are intentionally NOT wired here.
  // _render() always calls _renderEmpty (via _renderMyCourses) and then
  // immediately wires the tab listeners itself (lines 163-170), so adding
  // them here too would register each button twice — causing every tab click
  // to fire _render twice and double-invoke loadLeaderboard/loadCourses.
}

/** Apply shared input/button/select styles (aligned with app-chrome.css). */
function _styleInputs(root) {
  for (const b of root.querySelectorAll('button')) {
    const isTabActive = b.style.borderColor && b.style.color;
    Object.assign(b.style, {
      background: isTabActive ? 'rgba(94, 234, 212, 0.14)' : 'rgba(28, 35, 48, 0.92)',
      color: isTabActive ? '#5eead4' : '#e2e8f0',
      border: isTabActive ? '1px solid rgba(94, 234, 212, 0.48)' : '1px solid rgba(148, 163, 184, 0.24)',
      borderRadius: '6px',
      margin: '2px 0',
      padding: '5px 12px',
      cursor: 'pointer',
      font: 'inherit',
    });
  }
  for (const el of root.querySelectorAll('input[type="text"], select')) {
    Object.assign(el.style, {
      background: 'rgba(15, 23, 36, 0.94)',
      color: '#e2e8f0',
      border: '1px solid rgba(148, 163, 184, 0.28)',
      borderRadius: '6px',
      padding: '5px 26px 5px 8px',
      font: 'inherit',
      textOverflow: 'ellipsis',
      overflow: 'hidden',
      whiteSpace: 'nowrap',
      boxSizing: 'border-box',
    });
  }
}
