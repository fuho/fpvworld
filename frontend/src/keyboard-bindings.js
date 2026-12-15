// Exported so the help overlay can list every keybinding live (it inverts this
// same map). Two things are deliberately NOT here:
//   - Flight axes. The continuous sticks are read inline in readInput from
//     keyboardState — left hand on WASD (W/S throttle, A/D yaw), right hand on
//     the arrow keys (↑/↓ pitch, ←/→ roll). They're not discrete actions, so
//     they never flow through consumeJustPressed.
//   - Panels. Tuning/Configurator/Autotune/Drone-manager/Sun/Weather/Blackbox-
//     viewer/Settings/Gate-editor are menu-only (top menu bar). They keep their
//     TX roles in ROLE_ACTIONS but no longer own a hotkey.
// What's left is the small set of in-flight discrete toggles + drone select.
export const KEY_MAP = {
  'Space': 'toggleArm',
  'KeyR': 'reset',
  'KeyC': 'fix',                       // recharge LiPo + fit fresh props, stay put

  'KeyV': 'switchCamera',
  'KeyM': 'toggleMasterMute',           // complete mute/unmute of ALL audio
  'KeyF': 'toggleFullscreen',
  'KeyN': 'cycleFlightMode',
  'KeyB': 'toggleAirmode',
  'KeyG': 'toggleGodMode',
  'KeyU': 'toggleTurtleMode',
  'KeyL': 'downloadBlackbox',
  'KeyP': 'togglePause',
  'KeyY': 'cyclePrediction',
  'KeyH': 'toggleHud',
  'KeyX': 'cycleFpvFilter',
  'KeyJ': 'cycleTune',
  'KeyT': 'toggleStepResponseView',  // step-response / tracking analysis (telem)
  'Slash': 'toggleSpectralView',     // FFT / PSD spectral analysis (telem; was K — deconflicted)
  // --- Sprint features. In-flight toggles stay on keys (panels went menu-only);
  // all are also TX-mappable via ROLE_ACTIONS. ---
  'KeyZ': 'toggleOsd',                // FPV goggles OSD overlay
  'KeyI': 'toggleMinimap',            // corner radar / minimap
  'Minus': 'toggleCourseViz',         // race-course guide (gate numbers / next-gate / arrow)
  // Per-bus audio (motor / environment / wind) is set in the Audio Mixer now;
  // the keyboard keeps only the master "mute all" on M. ";" is free again.
  'Quote': 'cycleCinePreset',         // cinematic spectator cameras
  'KeyQ': 'toggleRenderQuality',      // render-quality / post-FX panel
  'Semicolon': 'cycleRenderPreset',   // cycle render preset Low→Med→High (adaptive-perf)
  'KeyO': 'togglePhotoMode',          // photo mode (pause + free camera + screenshot)
  'Comma': 'screenshot',              // PNG screenshot
  'Period': 'toggleClipRecording',    // webm clip record
  'BracketLeft': 'toggleGhostRecord', // record a ghost run
  'BracketRight': 'toggleGhostPlay',  // race your ghost
  'Backslash': 'raceReset',           // restart the lap timer
  'KeyE': 'openCoursePicker',          // open race course picker (race-loop)
  'Equal': 'toggleRacingLine',         // optimal racing-line overlay (race-racingline; '=' — deconflicted from '-' course guide)
  'QuestionMark': 'toggleHelp',       // translated '?' across keyboard layouts
  'Backspace': 'quickRestartRace',
  'KeyK': 'toggleKeymapView',         // keymap view + rebinding panel (ux)
  'Backquote': 'toggleReplayPanel',   // session replay scrubber (was T — deconflicted; T taken by telem)
  'Digit1': 'selectDrone0',
  'Digit2': 'selectDrone1',
  'Digit3': 'selectDrone2',
  'Digit4': 'selectDrone3',
  'Digit5': 'selectDrone4',
  'Digit6': 'selectDrone5',
  'Digit7': 'selectDrone6',
  'Digit8': 'selectDrone7',
  'Digit9': 'selectDrone8',
};

export function prettyKey(code) {
  if (!code) return '';
  // Punctuation keys whose code names don't match the printed glyph.
  const punct = {
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
    BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-',
    Equal: '=', Backquote: '`', Space: 'Space', QuestionMark: '?',
  };
  if (punct[code]) return punct[code];
  // Left/right modifier variants collapse to the bare modifier name.
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  return code.replace(/^Key/, '').replace(/^Digit/, '');
}

const STORAGE_KEY = 'fpvsim.keybindings';

// ---- pure helpers -----------------------------------------------------------

export function loadCustomBindings(storage = globalThis.localStorage) {
  try {
    const raw = storage && storage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function saveCustomBindings(bindings, storage = globalThis.localStorage) {
  try {
    if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    /* storage unavailable */
  }
}

// A custom assignment replaces the old key for the same action. Keeping
// defaults separate lets Reset restore every displaced binding.
export function mergeBindings(defaultMap, customMap) {
  const moved = new Set(Object.values(customMap || {}));
  const retained = Object.entries(defaultMap).filter(([, action]) => !moved.has(action));
  return { ...Object.fromEntries(retained), ...customMap };
}

export function getActionForCode(code, defaultMap, customMap) {
  return mergeBindings(defaultMap, customMap)[code] || null;
}

const RESERVED = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Tab', 'Escape', 'Enter', 'Unidentified', 'CapsLock',
]);

export function canAssign(code) {
  return typeof code === 'string' && /^[A-Z][A-Za-z0-9]+$/.test(code)
    && !RESERVED.has(code) && !/^(Meta|Alt|Control|Shift)/.test(code);
}

let overrides = {};
let effective = KEY_MAP;
export function getEffectiveKeyMap() { return effective; }
export function getCustomBindings() { return overrides; }

function applyBindings(next) {
  overrides = next;
  effective = mergeBindings(KEY_MAP, overrides);
  const el = globalThis.document?.getElementById?.('controls-help');
  if (el) el.textContent = [
    ['toggleHelp', 'controls'], ['toggleKeymapView', 'rebind'],
  ].map(([action, label]) => keyLabel(action) && keyLabel(action) + ' ' + label).filter(Boolean).join('  ·  ');
}

export function loadBindings(roles, storage) {
  const known = new Set([...Object.values(roles), ...Object.values(KEY_MAP)]);
  const saved = loadCustomBindings(storage);
  applyBindings(Object.fromEntries(Object.entries(saved)
    .filter(([code, action]) => canAssign(code) && known.has(action))));
}

export function changeBinding(action, code, storage) {
  if (!canAssign(code)) return false;
  const next = Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== action));
  next[code] = action;
  applyBindings(next);
  saveCustomBindings(next, storage);
  return true;
}

export function resetBindings(storage) {
  applyBindings({});
  saveCustomBindings({}, storage);
}

export function bindingCode(event) {
  return event.key === '?' ? 'QuestionMark' : event.code;
}

export function actionForEvent(event) {
  return effective[bindingCode(event)];
}

export function keyLabel(action) {
  return prettyKey(Object.keys(effective).find(code => effective[code] === action));
}
