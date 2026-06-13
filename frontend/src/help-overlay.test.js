import { describe, it, expect } from 'vitest';
import { buildHelpRows, matchesQuery, prettyKey } from './help-overlay.js';

// Trimmed stand-ins for the real ROLE_ACTIONS / KEY_MAP so the assertions
// don't churn every time a binding is added to the app. buildHelpRows is fed
// these directly (it's pure), exactly how the overlay feeds it the real ones.
const ROLE_ACTIONS = {
  arm: 'toggleArm',
  pause: 'togglePause',
  help: 'toggleHelp',
  selectDrone1: 'selectDrone0',
};
const KEY_MAP = {
  'Space': 'toggleArm',
  'KeyP': 'togglePause',
  'ShiftLeft': 'throttleUp',
  'ShiftRight': 'throttleUp',
  'Digit1': 'selectDrone0',
};

// A ControllerMapping-shaped stub: only the .axes/.buttons role arrays matter.
function mapping({ axes = [], buttons = [] } = {}) {
  return {
    axes: axes.map(role => ({ role, inverted: false })),
    buttons: buttons.map(role => ({ role })),
  };
}

// Pull a row out of the list by its action flag (or synthetic axis name).
function row(rows, action) {
  return rows.find(r => r.action === action);
}

describe('prettyKey', () => {
  it('strips the KeyboardEvent.code prefixes pilots never read', () => {
    expect(prettyKey('KeyW')).toBe('W');
    expect(prettyKey('Digit1')).toBe('1');
    expect(prettyKey('Space')).toBe('Space');
  });

  it('collapses the left/right shift & ctrl variants', () => {
    expect(prettyKey('ShiftLeft')).toBe('Shift');
    expect(prettyKey('ShiftRight')).toBe('Shift');
    expect(prettyKey('ControlLeft')).toBe('Ctrl');
    expect(prettyKey('ControlRight')).toBe('Ctrl');
  });
});

describe('buildHelpRows', () => {
  it('lists the synthetic flight-axis rows first', () => {
    const rows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, null);
    const axisRows = rows.slice(0, 4).map(r => r.action);
    // Grouped by hand: left (throttle/yaw on WASD), then right (pitch/roll on arrows).
    expect(axisRows).toEqual(['throttle', 'yaw', 'pitch', 'roll']);
  });

  it('shows the keyboard key for an action even with no controller', () => {
    const rows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, null);
    expect(row(rows, 'toggleArm').key).toBe('Space');
    expect(row(rows, 'toggleArm').tx).toBe('');
  });

  it('collapses duplicate keys (left+right shift) into one entry', () => {
    const rows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, null);
    // throttleUp lives only in KEY_MAP (not ROLE_ACTIONS) yet still appears.
    expect(row(rows, 'throttleUp').key).toBe('Shift');
  });

  it('derives the TX binding from the connected mapping', () => {
    const m = mapping({ buttons: ['none', 'arm', 'pause'], axes: ['throttle'] });
    const rows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, m);
    expect(row(rows, 'toggleArm').tx).toBe('Btn 1');
    expect(row(rows, 'togglePause').tx).toBe('Btn 2');
    // Both key AND TX present for arm.
    expect(row(rows, 'toggleArm').key).toBe('Space');
  });

  it('labels a flight axis with its mapped axis index', () => {
    const m = mapping({ axes: ['yaw', 'throttle', 'pitch', 'roll'] });
    const rows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, m);
    expect(row(rows, 'throttle').tx).toBe('Axis 1');
    expect(row(rows, 'yaw').tx).toBe('Axis 0');
    expect(row(rows, 'pitch').tx).toBe('Axis 2');
  });

  it('reflects a remap: the same role on a different button moves the binding', () => {
    const before = buildHelpRows(ROLE_ACTIONS, KEY_MAP, mapping({ buttons: ['arm'] }));
    const after = buildHelpRows(ROLE_ACTIONS, KEY_MAP, mapping({ buttons: ['none', 'none', 'arm'] }));
    expect(row(before, 'toggleArm').tx).toBe('Btn 0');
    expect(row(after, 'toggleArm').tx).toBe('Btn 2');
  });

  it('puts an action only present in ROLE_ACTIONS (no key) in the list with empty key', () => {
    const rows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, mapping({ buttons: ['help'] }));
    const h = row(rows, 'toggleHelp');
    expect(h.key).toBe('');
    expect(h.tx).toBe('Btn 0');
  });

  it('assigns a known group and keeps unknown actions under Other', () => {
    const rows = buildHelpRows({ foo: 'mysteryAction' }, {}, null);
    expect(row(rows, 'mysteryAction').group).toBe('Other');
    // A known action gets its meta group.
    const armRows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, null);
    expect(row(armRows, 'toggleArm').group).toBe('Flight');
  });

  it('orders groups Flight, View, Panels, Drones, Misc, Other', () => {
    const rows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, null);
    const groups = [...new Set(rows.map(r => r.group))];
    // Only the groups our trimmed maps produce, but in the canonical order.
    expect(groups).toEqual(['Flight', 'Panels', 'Drones', 'Other']);
  });
});

describe('matchesQuery', () => {
  const r = { group: 'Flight', action: 'toggleArm', label: 'Arm / Disarm', key: 'Space', tx: 'Btn 1' };

  it('matches everything on an empty/whitespace query', () => {
    expect(matchesQuery(r, '')).toBe(true);
    expect(matchesQuery(r, '   ')).toBe(true);
  });

  it('matches the label case-insensitively', () => {
    expect(matchesQuery(r, 'arm')).toBe(true);
    expect(matchesQuery(r, 'DISARM')).toBe(true);
  });

  it('matches the key, the TX binding, and the group', () => {
    expect(matchesQuery(r, 'space')).toBe(true);
    expect(matchesQuery(r, 'btn 1')).toBe(true);
    expect(matchesQuery(r, 'flight')).toBe(true);
  });

  it('rejects a non-match', () => {
    expect(matchesQuery(r, 'yaw')).toBe(false);
  });
});
