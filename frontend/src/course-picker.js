// course-picker.js — modal panel that lets the pilot select a saved course
// (from gate-editor's localStorage) plus a race mode and lap count, then
// kick off a race. Appears in the centre of the viewport; z-index 8000.
//
// Usage:
//   showCoursePicker(onStart)
//   hideCoursePicker()
//
// onStart(courseName, gates, modeConfig) is called when the pilot clicks
// "Start Race".  modeConfig: { mode: RaceMode, laps: number }

import { loadCourses, deserializeCourse } from './gate-editor.js';
import { RaceMode } from './race-modes.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

let panelEl = null;
const PANEL_ID = 'course-picker-panel';

// ---------------------------------------------------------------------------
// Mode configuration options shown in the UI
// ---------------------------------------------------------------------------

const MODE_OPTIONS = [
  { label: 'Time Trial',   mode: RaceMode.TIME_TRIAL, laps: 1 },
  { label: '3-Lap Race',   mode: RaceMode.N_LAPS,     laps: 3 },
  { label: '5-Lap Race',   mode: RaceMode.N_LAPS,     laps: 5 },
  { label: 'Gate Rush',    mode: RaceMode.GATE_RUSH,  laps: 1 },
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Show the course picker panel.
 *
 * @param {Function} onStart  Called with (courseName, gates, modeConfig) when
 *                            the pilot clicks "Start Race".
 */
export function showCoursePicker(onStart) {
  if (!panelEl) _buildPanel();

  registerWindow(panelEl, {
    id: PANEL_ID,
    title: 'Select Course',
    defaultSize: { width: 300 },
    onClose: hideCoursePicker,
  });

  _render(onStart);
  openWindow(PANEL_ID);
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
    width: '300px',
    padding: '14px 16px',
    background: 'rgba(20, 20, 40, 0.92)',
    border: '1px solid #2a2a4a',
    borderRadius: '6px',
    font: '12px monospace',
    color: '#cfe3ff',
    zIndex: '8000',
    pointerEvents: 'auto',
  });
  const overlay = document.getElementById('ui-overlay') || document.body;
  overlay.appendChild(panelEl);
}

/** Full re-render of the panel contents. */
function _render(onStart) {
  if (!panelEl) return;

  const store = window.localStorage;
  const coursesMap = loadCourses(store);
  const courseNames = Object.keys(coursesMap).sort();

  if (courseNames.length === 0) {
    _renderEmpty();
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

    <div style="display:flex;gap:8px">
      <button id="cp-start" style="flex:1">Start Race</button>
      <button id="cp-cancel">Cancel</button>
    </div>
  `;

  _styleInputs(panelEl);

  // Wire events.
  panelEl.querySelector('#cp-start').addEventListener('click', () => {
    const courseName = panelEl.querySelector('#cp-course').value;
    const modeVal = panelEl.querySelector('input[name="cp-mode"]:checked')?.value;
    if (!courseName || !modeVal) return;

    const [modeKey, lapsStr] = modeVal.split(':');
    const modeConfig = { mode: modeKey, laps: Number(lapsStr) };

    let gates;
    try {
      const raw = loadCourses(store)[courseName];
      ({ gates } = deserializeCourse(raw));
    } catch (e) {
      // Surface load errors without crashing the sim.
      const err = panelEl.querySelector('#cp-error');
      if (err) err.textContent = `Load failed: ${e.message}`;
      return;
    }

    hideCoursePicker();
    if (typeof onStart === 'function') onStart(courseName, gates, modeConfig);
  });

  panelEl.querySelector('#cp-cancel').addEventListener('click', hideCoursePicker);

  // Append an error line (hidden by default).
  const errLine = document.createElement('div');
  errLine.id = 'cp-error';
  Object.assign(errLine.style, {
    color: '#ff4455',
    fontSize: '11px',
    marginTop: '6px',
    minHeight: '14px',
  });
  panelEl.appendChild(errLine);
}

/** Render the empty-state (no saved courses). */
function _renderEmpty() {
  panelEl.innerHTML = `
    <div style="font-weight:bold;font-size:13px;margin-bottom:10px;letter-spacing:0.1em">
      SELECT COURSE
    </div>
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
}

/** Apply shared input/button/select styles (matches gate-editor.js look). */
function _styleInputs(root) {
  for (const b of root.querySelectorAll('button')) {
    Object.assign(b.style, {
      background: '#22224a',
      color: '#cfe3ff',
      border: '1px solid #3a3a6a',
      borderRadius: '4px',
      margin: '2px 0',
      padding: '5px 12px',
      cursor: 'pointer',
      font: 'inherit',
    });
  }
  for (const el of root.querySelectorAll('input[type="text"], select')) {
    Object.assign(el.style, {
      background: '#101030',
      color: '#cfe3ff',
      border: '1px solid #3a3a6a',
      borderRadius: '4px',
      padding: '4px 6px',
      font: 'inherit',
    });
  }
}
