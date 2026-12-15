// Interactive symbolic line-drawing diagrams for the 5 most popular FPV &
// gaming controllers:
//   1. RadioMaster Pocket (default compact FPV radio)
//   2. RadioMaster Boxer / TX16S (full-size FPV transmitter)
//   3. DJI FPV Controller 2 / 3
//   4. Xbox / Standard Gamepad (spring-centered sticks)
//   5. PlayStation DualSense / DualShock (spring-centered sticks)
//
// Shows live moving stick positions (gamepad or keyboard fallback), glowing
// active switches/buttons, clear labels of what every control does, a 1-click
// centered-stick vs. full-range throttle switch, and click-to-rebind directly
// on the controller drawing.

import {
  BUILTIN_CONTROLLER_PRESETS,
  FEATURED_CONTROLLER_PRESET_IDS,
  THROTTLE_MODES,
  defaultPresetForController,
} from './controller-presets.js';
import { findControl } from './radio-calibration.js';
import {
  getActiveGamepad,
  getControllerMapping,
  getStickPositions,
  setFlightDialog,
} from './input.js';

export const ROLE_META = Object.freeze({
  arm:          { label: 'Arm / Disarm', desc: 'Spin or stop motors' },
  aux1:         { label: 'Flight Mode',  desc: 'Angle / Horizon / Acro' },
  flightMode:   { label: 'Flight Mode',  desc: 'Cycle Acro / Angle / Horizon' },
  reset:        { label: 'Reset Drone',  desc: 'Return to launch pad' },
  switchCamera: { label: 'Camera View',  desc: 'FPV / Chase / Orbit' },
  turtleMode:   { label: 'Turtle Flip',  desc: 'Flip upright after crash' },
  cameraAngle:  { label: 'Camera Tilt',  desc: 'Adjust FPV lens angle' },
  coursePicker: { label: 'Courses',      desc: 'Open race courses' },
  aux2:         { label: 'Airmode',      desc: 'Zero-throttle stability' },
});

export const QUICK_REBIND_ROLES = Object.freeze([
  'arm',
  'aux1',
  'flightMode',
  'reset',
  'switchCamera',
  'turtleMode',
  'coursePicker',
  'cameraAngle',
]);

// Symbolic line-drawing geometry & interactive hotspots for each of the 5 shapes.
// Coordinate space: viewBox="0 0 600 320".
export const CONTROLLER_SHAPES = Object.freeze({
  pocket: {
    id: 'pocket',
    presetId: 'builtin:radiomaster-pocket-aetr',
    leftStick: { cx: 215, cy: 174, r: 42 },
    rightStick: { cx: 385, cy: 174, r: 42 },
    chassisSvg: `
      <rect class="cd-detail" x="282" y="28" width="36" height="32" rx="6" />
      <line class="cd-chassis-inner" x1="300" y1="28" x2="300" y2="56" />
      <path class="cd-chassis" d="M138 78 L462 78 Q484 78 486 100 L486 244 Q486 268 460 270 L140 270 Q114 268 114 244 L114 100 Q116 78 138 78 Z" />
      <rect class="cd-chassis-inner" x="128" y="92" width="344" height="164" rx="14" />
      <rect class="cd-screen" x="268" y="206" width="64" height="34" rx="5" />
      <text x="300" y="226" text-anchor="middle" fill="#5eead4" font-size="8.5" font-family="monospace">POCKET</text>
      <circle class="cd-detail" cx="282" cy="144" r="5" />
      <circle class="cd-detail" cx="318" cy="144" r="5" />
      <rect class="cd-detail" x="292" y="138" width="16" height="12" rx="4" />
    `,
    hotspots: [
      { id: 'sa', phys: 'SA', defaultRole: 'arm', kind: 'axis', index: 4, shape: 'circle', x: 162, y: 78, r: 10, tagX: 16, tagY: 34, align: 'left' },
      { id: 'sb', phys: 'SB', defaultRole: 'aux1', kind: 'axis', index: 5, shape: 'rect', x: 204, y: 66, w: 22, h: 14, tagX: 16, tagY: 78, align: 'left' },
      { id: 's1', phys: 'S1', defaultRole: 'cameraAngle', kind: 'axis', index: 7, shape: 'rect', x: 242, y: 68, w: 20, h: 12, tagX: 16, tagY: 122, align: 'left' },
      { id: 'sc', phys: 'SC', defaultRole: 'turtleMode', kind: 'axis', index: 6, shape: 'rect', x: 374, y: 66, w: 22, h: 14, tagX: 492, tagY: 34, align: 'right' },
      { id: 'sd', phys: 'SD', defaultRole: 'switchCamera', kind: 'button', index: 1, shape: 'circle', x: 438, y: 78, r: 10, tagX: 492, tagY: 78, align: 'right' },
      { id: 'se', phys: 'SE', defaultRole: 'reset', kind: 'button', index: 0, shape: 'rect', x: 122, y: 126, w: 12, h: 24, tagX: 16, tagY: 168, align: 'left' },
    ],
  },

  boxer: {
    id: 'boxer',
    presetId: 'builtin:radiomaster-boxer-aetr',
    leftStick: { cx: 210, cy: 178, r: 44 },
    rightStick: { cx: 390, cy: 178, r: 44 },
    chassisSvg: `
      <path class="cd-chassis-inner" d="M236 58 Q236 30 264 30 L336 30 Q364 30 364 58" stroke-width="4" />
      <line class="cd-chassis" x1="252" y1="22" x2="348" y2="22" />
      <line class="cd-chassis" x1="300" y1="22" x2="300" y2="62" />
      <path class="cd-chassis" d="M126 68 L474 68 Q494 68 496 92 L496 250 Q494 276 468 278 L132 278 Q106 276 104 250 L104 92 Q106 68 126 68 Z" />
      <rect class="cd-chassis-inner" x="120" y="84" width="360" height="178" rx="16" />
      <rect class="cd-screen" x="262" y="210" width="76" height="44" rx="6" />
      <text x="300" y="236" text-anchor="middle" fill="#5eead4" font-size="8.5" font-family="monospace">EDGETX</text>
      <rect class="cd-detail" x="266" y="100" width="68" height="12" rx="6" />
      <circle class="cd-detail" cx="278" cy="144" r="7" />
      <circle class="cd-detail" cx="322" cy="144" r="7" />
    `,
    hotspots: [
      { id: 'sa', phys: 'SA', defaultRole: 'arm', kind: 'axis', index: 4, shape: 'rect', x: 146, y: 58, w: 18, h: 16, tagX: 12, tagY: 32, align: 'left' },
      { id: 'sb', phys: 'SB', defaultRole: 'aux1', kind: 'axis', index: 5, shape: 'rect', x: 188, y: 58, w: 18, h: 16, tagX: 12, tagY: 78, align: 'left' },
      { id: 's1', phys: 'S1', defaultRole: 'cameraAngle', kind: 'axis', index: 7, shape: 'circle', x: 242, y: 96, r: 10, tagX: 12, tagY: 124, align: 'left' },
      { id: 'sc', phys: 'SC', defaultRole: 'turtleMode', kind: 'axis', index: 6, shape: 'rect', x: 394, y: 58, w: 18, h: 16, tagX: 496, tagY: 32, align: 'right' },
      { id: 'sd', phys: 'SD', defaultRole: 'reset', kind: 'button', index: 0, shape: 'rect', x: 436, y: 58, w: 18, h: 16, tagX: 496, tagY: 78, align: 'right' },
      { id: 'sf', phys: 'SF', defaultRole: 'switchCamera', kind: 'button', index: 1, shape: 'circle', x: 358, y: 96, r: 10, tagX: 496, tagY: 124, align: 'right' },
    ],
  },

  dji: {
    id: 'dji',
    presetId: 'builtin:dji-fpv-controller',
    leftStick: { cx: 222, cy: 166, r: 40 },
    rightStick: { cx: 378, cy: 166, r: 40 },
    chassisSvg: `
      <path class="cd-chassis" d="M168 82 L432 82 Q468 84 480 124 L496 226 Q500 264 468 272 Q442 276 420 242 L398 220 L202 220 L180 242 Q158 276 132 272 Q100 264 104 226 L120 124 Q132 84 168 82 Z" />
      <path class="cd-chassis-inner" d="M174 96 L426 96 Q456 98 466 130 L478 214 Q478 242 460 250" />
      <circle class="cd-detail" cx="284" cy="194" r="3" />
      <circle class="cd-detail" cx="295" cy="194" r="3" />
      <circle class="cd-detail" cx="306" cy="194" r="3" />
      <circle class="cd-detail" cx="317" cy="194" r="3" />
      <text x="300" y="130" text-anchor="middle" fill="#89b5ce" font-size="9.5" font-family="monospace">DJI FPV</text>
    `,
    hotspots: [
      { id: 'c1', phys: 'C1', defaultRole: 'reset', kind: 'button', index: 1, shape: 'rect', x: 166, y: 74, w: 28, h: 12, tagX: 14, tagY: 36, align: 'left' },
      { id: 'dial', phys: 'DIAL', defaultRole: 'cameraAngle', kind: 'axis', index: 5, shape: 'rect', x: 214, y: 72, w: 26, h: 12, tagX: 14, tagY: 84, align: 'left' },
      { id: 'nsm', phys: 'N/S/M', defaultRole: 'aux1', kind: 'axis', index: 4, shape: 'rect', x: 356, y: 72, w: 32, h: 13, tagX: 492, tagY: 36, align: 'right' },
      { id: 'rec', phys: 'REC', defaultRole: 'switchCamera', kind: 'button', index: 2, shape: 'circle', x: 422, y: 80, r: 9, tagX: 492, tagY: 84, align: 'right' },
      { id: 'start', phys: 'START', defaultRole: 'arm', kind: 'button', index: 0, shape: 'circle', x: 344, y: 204, r: 10, tagX: 492, tagY: 208, align: 'right' },
      { id: 'c2', phys: 'C2', defaultRole: 'turtleMode', kind: 'button', index: 3, shape: 'circle', x: 256, y: 204, r: 10, tagX: 14, tagY: 208, align: 'left' },
    ],
  },

  xbox: {
    id: 'xbox',
    presetId: 'builtin:xbox-gamepad',
    leftStick: { cx: 204, cy: 146, r: 34 },
    rightStick: { cx: 356, cy: 196, r: 34 },
    chassisSvg: `
      <path class="cd-chassis" d="M196 76 Q252 68 300 72 Q348 68 404 76 Q456 84 476 138 L496 226 Q502 272 464 282 Q430 288 404 236 L388 220 L212 220 L196 236 Q170 288 136 282 Q98 272 104 226 L124 138 Q144 84 196 76 Z" />
      <circle class="cd-screen" cx="300" cy="112" r="14" />
      <path class="cd-chassis-inner" d="M292 104 L308 120 M308 104 L292 120" stroke="#5eead4" />
      <path class="cd-detail" d="M236 184 H252 V196 H264 V212 H252 V224 H236 V212 H224 V196 H236 Z" />
      <circle class="cd-detail" cx="274" cy="144" r="5" />
      <circle class="cd-detail" cx="326" cy="144" r="5" />
    `,
    hotspots: [
      { id: 'lb', phys: 'LB', defaultRole: 'arm', kind: 'button', index: 4, shape: 'rect', x: 176, y: 66, w: 48, h: 14, tagX: 12, tagY: 32, align: 'left' },
      { id: 'rb', phys: 'RB', defaultRole: 'reset', kind: 'button', index: 5, shape: 'rect', x: 376, y: 66, w: 48, h: 14, tagX: 496, tagY: 26, align: 'right' },
      { id: 'y', phys: 'Y', defaultRole: 'flightMode', kind: 'button', index: 3, shape: 'circle', x: 404, y: 122, r: 10, tagX: 496, tagY: 70, align: 'right' },
      { id: 'b', phys: 'B', defaultRole: 'coursePicker', kind: 'button', index: 1, shape: 'circle', x: 426, y: 144, r: 10, tagX: 496, tagY: 114, align: 'right' },
      { id: 'a', phys: 'A', defaultRole: 'switchCamera', kind: 'button', index: 0, shape: 'circle', x: 404, y: 166, r: 10, tagX: 496, tagY: 158, align: 'right' },
      { id: 'x', phys: 'X', defaultRole: 'turtleMode', kind: 'button', index: 2, shape: 'circle', x: 382, y: 144, r: 10, tagX: 496, tagY: 202, align: 'right' },
    ],
  },

  playstation: {
    id: 'playstation',
    presetId: 'builtin:playstation-gamepad',
    leftStick: { cx: 242, cy: 192, r: 34 },
    rightStick: { cx: 358, cy: 192, r: 34 },
    chassisSvg: `
      <path class="cd-chassis" d="M188 76 L412 76 Q460 80 478 134 L500 232 Q504 276 470 282 Q440 286 416 240 L396 222 L204 222 L184 240 Q160 286 130 282 Q96 276 100 232 L122 134 Q140 80 188 76 Z" />
      <path class="cd-screen" d="M248 82 L352 82 L344 134 L256 134 Z" />
      <line x1="262" y1="86" x2="338" y2="86" stroke="#5eead4" stroke-width="1.5" opacity="0.65" />
      <path class="cd-detail" d="M180 124 H194 V136 H206 V150 H194 V162 H180 V150 H168 V136 H180 Z" />
      <circle class="cd-detail" cx="300" cy="186" r="8" />
    `,
    hotspots: [
      { id: 'l1', phys: 'L1', defaultRole: 'arm', kind: 'button', index: 4, shape: 'rect', x: 170, y: 66, w: 46, h: 14, tagX: 12, tagY: 32, align: 'left' },
      { id: 'r1', phys: 'R1', defaultRole: 'reset', kind: 'button', index: 5, shape: 'rect', x: 384, y: 66, w: 46, h: 14, tagX: 496, tagY: 26, align: 'right' },
      { id: 'tri', phys: '△', defaultRole: 'flightMode', kind: 'button', index: 3, shape: 'circle', x: 410, y: 120, r: 10, tagX: 496, tagY: 70, align: 'right' },
      { id: 'cir', phys: '○', defaultRole: 'coursePicker', kind: 'button', index: 1, shape: 'circle', x: 432, y: 142, r: 10, tagX: 496, tagY: 114, align: 'right' },
      { id: 'crs', phys: '×', defaultRole: 'switchCamera', kind: 'button', index: 0, shape: 'circle', x: 410, y: 164, r: 10, tagX: 496, tagY: 158, align: 'right' },
      { id: 'sqr', phys: '□', defaultRole: 'turtleMode', kind: 'button', index: 2, shape: 'circle', x: 388, y: 142, r: 10, tagX: 496, tagY: 202, align: 'right' },
    ],
  },
});

export function getFeaturedControllerPresets() {
  return FEATURED_CONTROLLER_PRESET_IDS
    .map((id) => BUILTIN_CONTROLLER_PRESETS.find((p) => p.id === id))
    .filter(Boolean);
}

/**
 * Resolve which of the 5 visual controller shapes best matches a Gamepad.id
 * or active preset ID (defaults to RadioMaster Pocket).
 */
export function shapeForController(controllerId, activePresetId = null) {
  if (activePresetId) {
    const byPreset = BUILTIN_CONTROLLER_PRESETS.find((p) => p.id === activePresetId);
    if (byPreset?.shape && CONTROLLER_SHAPES[byPreset.shape]) return byPreset.shape;
  }
  const matched = defaultPresetForController(controllerId);
  if (matched?.shape && CONTROLLER_SHAPES[matched.shape]) return matched.shape;
  return 'pocket';
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function roleLabel(role) {
  if (!role || role === 'none') return 'Unassigned';
  return ROLE_META[role]?.label || role;
}

function formatSourceBinding(mapping, role) {
  if (!mapping) return null;
  const hit = findControl(mapping, role);
  if (!hit) return null;
  return hit.source === 'axes' ? `Axis ${hit.index}` : `Btn ${hit.index}`;
}

/**
 * Render the symbolic SVG markup for one of the 5 controller shapes.
 */
export function buildControllerSvg(shapeId, { mapping = null, listeningRole = null } = {}) {
  const spec = CONTROLLER_SHAPES[shapeId] || CONTROLLER_SHAPES.pocket;
  const { leftStick: ls, rightStick: rs } = spec;

  const hotspotSvg = spec.hotspots.map((hs) => {
    // When a real mapping is active, check what role is bound to this physical index
    let currentRole = hs.defaultRole;
    if (mapping) {
      if (hs.kind === 'axis' && hs.index < mapping.axes.length) {
        currentRole = mapping.axes[hs.index].role;
      } else if (hs.kind === 'button' && hs.index < mapping.buttons.length) {
        currentRole = mapping.buttons[hs.index].role;
      }
    }
    const effectiveRole = currentRole && currentRole !== 'none' ? currentRole : hs.defaultRole;
    const isListening = listeningRole && (listeningRole === effectiveRole || listeningRole === hs.id);

    const cx = hs.shape === 'circle' ? hs.x : hs.x + hs.w / 2;
    const cy = hs.shape === 'circle' ? hs.y : hs.y + hs.h / 2;
    const tagW = 92;
    const tagH = 32;
    const anchorX = hs.align === 'left' ? hs.tagX + tagW : hs.tagX;
    const anchorY = hs.tagY + tagH / 2;

    const geom = hs.shape === 'circle'
      ? `<circle class="cd-hs-shape" cx="${hs.x}" cy="${hs.y}" r="${hs.r}" />`
      : `<rect class="cd-hs-shape" x="${hs.x}" y="${hs.y}" width="${hs.w}" height="${hs.h}" rx="4" />`;

    return `
      <g class="cd-hotspot${isListening ? ' is-listening' : ''}"
         data-hs-id="${hs.id}"
         data-kind="${hs.kind}"
         data-index="${hs.index}"
         data-role="${escapeHtml(effectiveRole)}"
         role="button"
         tabindex="0"
         aria-label="${escapeHtml(hs.phys)}: ${escapeHtml(roleLabel(currentRole))}. Click to reconfigure.">
        <path class="cd-hs-leader" d="M${cx} ${cy} L${anchorX} ${anchorY}" />
        ${geom}
        <rect class="cd-hs-tag-bg" x="${hs.tagX}" y="${hs.tagY}" width="${tagW}" height="${tagH}" rx="6" />
        <text class="cd-hs-phys" x="${hs.tagX + 7}" y="${hs.tagY + 12}">${escapeHtml(hs.phys)}</text>
        <text class="cd-hs-role" x="${hs.tagX + 7}" y="${hs.tagY + 25}">${escapeHtml(roleLabel(currentRole))}</text>
      </g>
    `;
  }).join('');

  return `
    <svg class="cd-svg" viewBox="0 0 600 306" aria-label="Interactive controller diagram">
      ${spec.chassisSvg}

      <!-- Left Gimbal (Throttle / Yaw) -->
      <g class="cd-gimbal" data-stick="left">
        <circle class="cd-gimbal-ring" cx="${ls.cx}" cy="${ls.cy}" r="${ls.r}" />
        <line class="cd-gimbal-cross" x1="${ls.cx - ls.r + 6}" y1="${ls.cy}" x2="${ls.cx + ls.r - 6}" y2="${ls.cy}" />
        <line class="cd-gimbal-cross" x1="${ls.cx}" y1="${ls.cy - ls.r + 6}" x2="${ls.cx}" y2="${ls.cy + ls.r - 6}" />
        <line class="cd-stick-trail" id="cd-trail-l" x1="${ls.cx}" y1="${ls.cy}" x2="${ls.cx}" y2="${ls.cy}" />
        <circle class="cd-stick-dot" id="cd-dot-l" cx="${ls.cx}" cy="${ls.cy}" r="8.5" />
        <text class="cd-axis-label" x="${ls.cx}" y="${ls.cy + ls.r + 14}" text-anchor="middle">THR / YAW</text>
      </g>

      <!-- Right Gimbal (Pitch / Roll) -->
      <g class="cd-gimbal" data-stick="right">
        <circle class="cd-gimbal-ring" cx="${rs.cx}" cy="${rs.cy}" r="${rs.r}" />
        <line class="cd-gimbal-cross" x1="${rs.cx - rs.r + 6}" y1="${rs.cy}" x2="${rs.cx + rs.r - 6}" y2="${rs.cy}" />
        <line class="cd-gimbal-cross" x1="${rs.cx}" y1="${rs.cy - rs.r + 6}" x2="${rs.cx}" y2="${rs.cy + rs.r - 6}" />
        <line class="cd-stick-trail" id="cd-trail-r" x1="${rs.cx}" y1="${rs.cy}" x2="${rs.cx}" y2="${rs.cy}" />
        <circle class="cd-stick-dot" id="cd-dot-r" cx="${rs.cx}" cy="${rs.cy}" r="8.5" />
        <text class="cd-axis-label" x="${rs.cx}" y="${rs.cy + rs.r + 14}" text-anchor="middle">PITCH / ROLL</text>
      </g>

      ${hotspotSvg}
    </svg>
  `;
}

/**
 * Mount an interactive 5-controller visual diagram inside `container`.
 * Returns a `{ dispose(), refresh() }` handle.
 */
export function mountControllerDiagram(container, { compact = false, onChanged = null } = {}) {
  if (!container) return { dispose() {}, refresh() {} };

  const featured = getFeaturedControllerPresets();
  const initialGp = getActiveGamepad();
  const initialMapping = getControllerMapping();
  let selectedShape = shapeForController(initialGp?.id, initialMapping?.activePresetId);
  let listening = null; // { role, baselineAxes, baselineBtns }
  let rafId = 0;
  let disposed = false;

  const root = document.createElement('div');
  root.className = 'cd-root';
  container.replaceChildren(root);

  function selectedPreset() {
    const shapeSpec = CONTROLLER_SHAPES[selectedShape] || CONTROLLER_SHAPES.pocket;
    return featured.find((p) => p.id === shapeSpec.presetId) || featured[0];
  }

  function stopListening() {
    listening = null;
    render();
  }

  function startListening(role) {
    const gp = getActiveGamepad();
    if (!gp) {
      // No physical gamepad connected — show friendly hint
      listening = { role, noGamepad: true };
      render();
      return;
    }
    listening = {
      role,
      noGamepad: false,
      baselineAxes: Array.from(gp.axes || [], (v) => Number(v) || 0),
      baselineBtns: Array.from(gp.buttons || [], (b) => !!b?.pressed),
    };
    render();
  }

  function bindDetectedInput(role, source, index) {
    const mapping = getControllerMapping();
    if (!mapping) return;
    if (source === 'axes') {
      mapping.setAxisRole(index, role);
    } else {
      mapping.setButtonRole(index, role);
    }
    listening = null;
    onChanged?.();
    render();
  }

  function render() {
    const gp = getActiveGamepad();
    const mapping = getControllerMapping();
    const preset = selectedPreset();
    const throttleMode = mapping ? mapping.getThrottleMode() : preset.throttleMode;

    root.innerHTML = `
      <div class="cd-tabs" role="tablist" aria-label="Choose controller model">
        ${featured.map((p) => `
          <button type="button" class="cd-tab" role="tab"
                  data-shape="${p.shape}"
                  aria-selected="${String(p.shape === selectedShape)}">
            <span>${escapeHtml(p.shortName)}</span>
            <span class="cd-tab-badge">${p.kind === 'gamepad' ? 'Gamepad' : 'FPV'}</span>
          </button>
        `).join('')}
      </div>

      <div class="cd-status-bar">
        <div class="cd-device-state">
          <span class="cd-device-dot${gp ? ' live' : ''}"></span>
          <span>${gp
            ? `Connected: <strong>${escapeHtml(gp.id.replace(/\s*\([^)]*\)\s*/g, ' ').trim())}</strong>`
            : 'No USB radio/gamepad detected · Move keyboard sticks (<kbd>WASD</kbd> + <kbd>Arrows</kbd>) or plug in USB to test live'}</span>
        </div>
        <span class="cd-summary">${escapeHtml(preset.summary)}</span>
      </div>

      <div class="cd-listen-bar" ${listening ? '' : 'hidden'}>
        <span>${listening?.noGamepad
          ? `Connect a USB radio or gamepad first, then click <strong>${escapeHtml(roleLabel(listening.role))}</strong> to assign any switch or button.`
          : listening
            ? `Listening for <strong>${escapeHtml(roleLabel(listening.role))}</strong> — flip a switch, press a button, or move an axis on your controller…`
            : ''}</span>
        <button type="button" class="cd-btn" id="cd-cancel-listen">Cancel</button>
      </div>

      <div class="cd-stage">
        ${buildControllerSvg(selectedShape, { mapping, listeningRole: listening?.role || null })}
      </div>

      <div class="cd-stick-bars" aria-label="Live stick readouts">
        <div class="cd-stick-meter">
          <div class="cd-stick-meter-head"><span>Throttle</span><strong id="cd-val-thr">0%</strong></div>
          <div class="cd-meter-track"><div class="cd-meter-fill" id="cd-bar-thr" style="left:0;width:0%"></div></div>
        </div>
        <div class="cd-stick-meter">
          <div class="cd-stick-meter-head"><span>Yaw</span><strong id="cd-val-yaw">0%</strong></div>
          <div class="cd-meter-track"><div class="cd-meter-fill" id="cd-bar-yaw" style="left:50%;width:0%"></div></div>
        </div>
        <div class="cd-stick-meter">
          <div class="cd-stick-meter-head"><span>Pitch</span><strong id="cd-val-pit">0%</strong></div>
          <div class="cd-meter-track"><div class="cd-meter-fill" id="cd-bar-pit" style="left:50%;width:0%"></div></div>
        </div>
        <div class="cd-stick-meter">
          <div class="cd-stick-meter-head"><span>Roll</span><strong id="cd-val-rol">0%</strong></div>
          <div class="cd-meter-track"><div class="cd-meter-fill" id="cd-bar-rol" style="left:50%;width:0%"></div></div>
        </div>
      </div>

      <div class="cd-options-row">
        <div class="cd-throttle-group">
          <span class="cd-throttle-title">Throttle stick feel</span>
          <span class="cd-throttle-note">${throttleMode === THROTTLE_MODES.CENTERED
            ? 'Centered (Xbox/PlayStation): letting go rests safely at 0% idle; push up for 0–100%.'
            : 'Full range (FPV radio): bottom of gimbal is 0%, top is 100%.'}</span>
        </div>
        <div class="cd-seg" role="group" aria-label="Throttle stick style">
          <button type="button" data-throttle-mode="full" aria-pressed="${String(throttleMode === THROTTLE_MODES.FULL)}">FPV Gimbal</button>
          <button type="button" data-throttle-mode="centered" aria-pressed="${String(throttleMode === THROTTLE_MODES.CENTERED)}">Centered Gamepad</button>
        </div>
      </div>

      ${compact ? '' : `
      <div class="cd-bindings" aria-label="Click any action to rebind">
        ${QUICK_REBIND_ROLES.filter((role) => (
          preset.kind === 'gamepad' ? role !== 'aux1' : role !== 'flightMode'
        )).map((role) => {
          const meta = ROLE_META[role];
          const src = formatSourceBinding(mapping, role);
          const presetHint = (() => {
            const ax = preset.axes.findIndex((a) => a.role === role);
            if (ax >= 0) return `Preset Axis ${ax}`;
            const bt = preset.buttons.findIndex((b) => b.role === role);
            if (bt >= 0) return `Preset Btn ${bt}`;
            return 'Optional';
          })();
          return `
            <button type="button" class="cd-bind-card${listening?.role === role ? ' is-listening' : ''}" data-rebind-role="${role}">
              <div class="cd-bind-top">
                <span class="cd-bind-action">${escapeHtml(meta.label)}</span>
                <span class="cd-bind-src">${escapeHtml(src || presetHint)}</span>
              </div>
              <span class="cd-bind-desc">${escapeHtml(meta.desc)}</span>
            </button>
          `;
        }).join('')}
      </div>`}

      <div class="cd-footer-actions">
        <button type="button" class="cd-btn cd-btn-primary" id="cd-apply-preset" ${mapping ? '' : 'disabled'}>
          Apply ${escapeHtml(preset.shortName)} defaults
        </button>
        <button type="button" class="cd-btn" id="cd-calibrate" ${gp ? '' : 'disabled'}>
          Calibrate sticks &amp; switches
        </button>
      </div>
    `;

    // Wire controller tabs
    for (const tab of root.querySelectorAll('.cd-tab')) {
      tab.addEventListener('click', () => {
        selectedShape = tab.dataset.shape;
        listening = null;
        render();
      });
    }

    // Wire hotspots directly on the SVG drawing
    for (const hs of root.querySelectorAll('.cd-hotspot')) {
      const trigger = () => startListening(hs.dataset.role);
      hs.addEventListener('click', trigger);
      hs.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          trigger();
        }
      });
    }

    // Wire action rebind cards
    for (const card of root.querySelectorAll('.cd-bind-card')) {
      card.addEventListener('click', () => startListening(card.dataset.rebindRole));
    }

    root.querySelector('#cd-cancel-listen')?.addEventListener('click', stopListening);

    // Wire throttle mode toggle
    for (const btn of root.querySelectorAll('[data-throttle-mode]')) {
      btn.addEventListener('click', () => {
        const m = getControllerMapping();
        if (m) {
          m.setThrottleMode(btn.dataset.throttleMode);
          onChanged?.();
          render();
        }
      });
    }

    // Wire apply preset
    root.querySelector('#cd-apply-preset')?.addEventListener('click', () => {
      const m = getControllerMapping();
      if (!m) return;
      m.applyPreset(selectedPreset());
      onChanged?.();
      render();
    });

    // Wire calibration wizard
    root.querySelector('#cd-calibrate')?.addEventListener('click', async () => {
      const m = getControllerMapping();
      if (!m || !getActiveGamepad()) return;
      const { openCalibrationWizard } = await import('./calibration-wizard.js');
      openCalibrationWizard(m, getActiveGamepad);
    });
  }

  function updateBar(fillEl, valEl, v, unipolar = false) {
    if (!fillEl || !valEl) return;
    if (unipolar) {
      const pct = Math.max(0, Math.min(100, Math.round(v * 100)));
      fillEl.style.left = '0%';
      fillEl.style.width = `${pct}%`;
      valEl.textContent = `${pct}%`;
    } else {
      const clamped = Math.max(-1, Math.min(1, v));
      const half = Math.abs(clamped) * 50;
      fillEl.style.left = clamped >= 0 ? '50%' : `${50 - half}%`;
      fillEl.style.width = `${half}%`;
      valEl.textContent = `${Math.round(clamped * 100)}%`;
    }
  }

  let lastGpId = initialGp?.id || null;

  function tick() {
    if (disposed) return;
    const gp = getActiveGamepad();
    const gpId = gp?.id || null;
    if (gpId !== lastGpId) {
      lastGpId = gpId;
      if (gpId) selectedShape = shapeForController(gpId, getControllerMapping()?.activePresetId);
      render();
    }

    // Listen for physical switch/button press during click-to-rebind
    if (listening && !listening.noGamepad && gp) {
      for (let i = 0; i < (gp.buttons?.length || 0); i++) {
        const pressed = !!gp.buttons[i]?.pressed;
        if (pressed && !listening.baselineBtns[i]) {
          bindDetectedInput(listening.role, 'buttons', i);
          break;
        }
      }
      if (listening) {
        for (let i = 0; i < (gp.axes?.length || 0); i++) {
          const val = Number(gp.axes[i]) || 0;
          const base = listening.baselineAxes[i] ?? 0;
          if (Math.abs(val - base) > 0.45) {
            bindDetectedInput(listening.role, 'axes', i);
            break;
          }
        }
      }
    }

    // Update live stick dots on the SVG diagram (gamepad OR keyboard fallback)
    const spec = CONTROLLER_SHAPES[selectedShape] || CONTROLLER_SHAPES.pocket;
    const sticks = getStickPositions();
    const mapping = getControllerMapping();
    const mapped = (gp && mapping) ? mapping.getMappedInput(gp) : null;

    const lx = sticks.left.x;
    const ly = sticks.left.y;
    const rx = sticks.right.x;
    const ry = sticks.right.y;

    const maxR = spec.leftStick.r - 10;
    const dotL = root.querySelector('#cd-dot-l');
    const trailL = root.querySelector('#cd-trail-l');
    const dotR = root.querySelector('#cd-dot-r');
    const trailR = root.querySelector('#cd-trail-r');
    if (dotL && trailL) {
      const x = spec.leftStick.cx + lx * maxR;
      const y = spec.leftStick.cy - ly * maxR;
      dotL.setAttribute('cx', x.toFixed(1));
      dotL.setAttribute('cy', y.toFixed(1));
      trailL.setAttribute('x2', x.toFixed(1));
      trailL.setAttribute('y2', y.toFixed(1));
    }
    if (dotR && trailR) {
      const rMax = spec.rightStick.r - 10;
      const x = spec.rightStick.cx + rx * rMax;
      const y = spec.rightStick.cy - ry * rMax;
      dotR.setAttribute('cx', x.toFixed(1));
      dotR.setAttribute('cy', y.toFixed(1));
      trailR.setAttribute('x2', x.toFixed(1));
      trailR.setAttribute('y2', y.toFixed(1));
    }

    const thr = mapped ? mapped.throttle : (ly + 1) / 2;
    updateBar(root.querySelector('#cd-bar-thr'), root.querySelector('#cd-val-thr'), thr, true);
    updateBar(root.querySelector('#cd-bar-yaw'), root.querySelector('#cd-val-yaw'), mapped ? mapped.yaw : lx);
    updateBar(root.querySelector('#cd-bar-pit'), root.querySelector('#cd-val-pit'), mapped ? mapped.pitch : ry);
    updateBar(root.querySelector('#cd-bar-rol'), root.querySelector('#cd-val-rol'), mapped ? mapped.roll : rx);

    // Highlight active switches/buttons on the SVG
    if (gp) {
      for (const hs of root.querySelectorAll('.cd-hotspot')) {
        const kind = hs.dataset.kind;
        const idx = Number(hs.dataset.index);
        let active = false;
        if (kind === 'button' && idx < gp.buttons.length) {
          active = !!gp.buttons[idx]?.pressed;
        } else if (kind === 'axis' && idx < gp.axes.length) {
          active = (gp.axes[idx] ?? 0) > 0.35;
        }
        hs.classList.toggle('is-active', active);
      }
    }

    rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(tick) : 0;
  }

  render();
  if (typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(tick);
  }

  return {
    refresh: render,
    dispose() {
      disposed = true;
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    },
  };
}

// ---------------------------------------------------------------------------
// Standalone Modal Wrapper (used by Game Mode top bar & Quick Start guide)
// ---------------------------------------------------------------------------

let _modalEl = null;
let _modalDiagram = null;
let _modalEscHandler = null;

export function isControllerDiagramModalOpen() {
  return _modalEl !== null;
}

export function closeControllerDiagramModal() {
  if (!_modalEl) return;
  _modalDiagram?.dispose();
  _modalDiagram = null;
  if (_modalEscHandler) {
    document.removeEventListener('keydown', _modalEscHandler, true);
    _modalEscHandler = null;
  }
  setFlightDialog(_modalEl, false);
  _modalEl.remove();
  _modalEl = null;
}

export function openControllerDiagramModal() {
  if (typeof document === 'undefined' || !document.body) return;
  if (_modalEl) {
    closeControllerDiagramModal();
    return;
  }
  const modal = document.createElement('div');
  modal.id = 'controller-diagram-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Controller Setup');
  modal.innerHTML = `
    <div class="cd-modal-card">
      <div class="cd-modal-head">
        <div>
          <div class="cd-modal-title">Controller Setup</div>
          <div class="cd-modal-subtitle">See live sticks &amp; switches, pick your controller, or click any control to rebind it</div>
        </div>
        <button type="button" class="cd-modal-close" aria-label="Close">×</button>
      </div>
      <div class="cd-modal-body"></div>
    </div>
  `;
  document.body.appendChild(modal);
  _modalEl = modal;
  setFlightDialog(modal, true);
  _modalDiagram = mountControllerDiagram(modal.querySelector('.cd-modal-body'));

  modal.querySelector('.cd-modal-close').addEventListener('click', closeControllerDiagramModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeControllerDiagramModal();
  });
  _modalEscHandler = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeControllerDiagramModal();
    }
  };
  document.addEventListener('keydown', _modalEscHandler, true);
}
