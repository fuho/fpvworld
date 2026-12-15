// Calibrate in raw Gamepad coordinates. Never mutate the live controller while
// listening, navigating back, or reviewing the proposed assignments.
export const STICK_ROLES = ['throttle', 'yaw', 'pitch', 'roll'];
export const SINGLE_AXES = [...STICK_ROLES, 'aux1', 'aux2', 'cameraAngle'];

export function copyRange(axis) {
  const range = axis?.range;
  if (!Array.isArray(range) || range.length !== 3 || !range.every(Number.isFinite)) return {};
  const [min, mid, max] = range;
  if (min < -1 || min > -0.55 || Math.abs(mid) > 0.25 || max < 0.55 || max > 1) return {};
  return { range: [min, mid, max] };
}

export function readAxis(axis, raw) {
  let value = Number.isFinite(raw) ? raw : 0;
  if (axis.range) {
    const [min, mid, max] = axis.range;
    value = (value - mid) / (value >= mid ? max - mid : mid - min);
  }
  value = Math.max(-1, Math.min(1, value));
  return axis.inverted ? -value : value;
}

// A full sweep is unambiguous in either channel order. Track each endpoint,
// the first direction and the resting centre without accumulating a growing
// sample log when the radio is left unattended.
export function beginCapture(pad) {
  return {
    buttons: Array.from(pad.buttons, b => b.pressed),
    axes: Array.from(pad.axes, value => ({
      start: value, min: value, max: value,
      first: Math.abs(value) >= 0.62 ? Math.sign(value) : 0,
      centre: Math.abs(value) < 0.2 ? value : null,
    })),
  };
}

export function sampleCapture(capture, pad, role) {
  if (role === 'arm') {
    // A held button at entry does not count. A switch reported as an axis
    // can go directly from -1 to +1, with no sample at centre.
    for (let i = 0; i < pad.buttons.length; i++) {
      const down = pad.buttons[i].pressed;
      const pressed = down && !capture.buttons[i];
      capture.buttons[i] = down;
      if (pressed) return { role, source: 'buttons', index: i };
    }
  }

  let candidate = null;
  for (let i = 0; i < pad.axes.length; i++) {
    const value = pad.axes[i], a = capture.axes[i];
    if (role === 'arm') {
      if (Math.abs(value - a.start) > 0.75 && Math.abs(value) > 0.5) {
        return { role, source: 'axes', index: i, inverted: false };
      }
      continue;
    }
    a.min = Math.min(a.min, value);
    a.max = Math.max(a.max, value);
    if (!a.first && Math.abs(value) >= 0.62) a.first = Math.sign(value);
    if (a.centre === null && Math.abs(value) < 0.2) a.centre = value;
    if (a.min > -0.62 || a.max < 0.62) continue;
    if (candidate) return { error: 'Multiple channels moved. Reset and move one stick only.' };
    // Throttle starts low. Other steps start with right/forward deflection.
    const throttle = role === 'throttle';
    const centre = throttle ? (a.min + a.max) / 2 : (a.centre ?? 0);
    candidate = {
      role, source: 'axes', index: i, inverted: throttle ? a.first > 0 : a.first < 0,
      range: [a.min, centre, a.max],
    };
  }
  return candidate;
}

export function conflictFor(assignments, choice) {
  return assignments.find(a => a && a.role !== choice.role &&
    a.source === choice.source && a.index === choice.index)?.role;
}

export function calibrationDraft(base, assignments) {
  const draft = structuredClone(base);
  for (const choice of assignments) {
    if (!choice) continue;
    if (conflictFor(assignments, choice)) throw new Error('Duplicate channel');
    const { role, source, index } = choice;
    // Remove every old binding for this role. A later old axis would silently
    // override the newly measured input, particularly on AETR -> TAER changes.
    for (const axis of draft.axes) if (axis.role === role) axis.role = 'none';
    for (const button of draft.buttons) if (button.role === role) button.role = 'none';
    draft[source][index] = source === 'axes'
      ? { role, inverted: !!choice.inverted, ...copyRange(choice) }
      : { role };
  }
  return draft;
}

export function findControl(mapping, role) {
  for (const source of ['axes', 'buttons']) {
    const index = mapping[source].findIndex(item => item.role === role);
    if (index >= 0) return { ...mapping[source][index], source, index };
  }
  return null;
}
