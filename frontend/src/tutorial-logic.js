// Pure helpers for the tutorial system — no DOM, no Three.js, no globals.
// Extracted from tutorial.js so they can be unit-tested in isolation and
// reused without pulling in any browser API.

export const TUTORIAL_SEEN_KEY = 'fpv_tutorial_seen';

// The handful of keys the guide names, pulled from input.js's KEY_MAP. Keeping
// the labels here (vs. re-deriving from KEY_MAP) lets the copy read naturally
// ("Shift / Ctrl") while a test still pins them against the real action names.
export const DEFAULT_TUTORIAL_KEYS = {
  arm: 'Space',
  throttleUp: 'W',
  throttleDown: 'S',
  pitchRoll: 'Arrow keys',
  yaw: 'A / D',
  flightMode: 'N',
  airmode: 'B',
  reset: 'R',
  camera: 'V',
  drones: '1–9',
  menu: 'top menu bar',
};

// The ordered guide. Each step is data only: a title, lines of body copy, and
// an optional `keys` list of {label, desc} chips rendered as a key map. Built
// as a function (not a const) so it's cheap to re-evaluate and easy to test in
// isolation.
export function buildTutorialSteps(keys = DEFAULT_TUTORIAL_KEYS) {
  return [
    {
      id: 'welcome',
      title: 'Welcome to the FPV Simulator',
      body: [
        'A quick tour of the controls. You can skip it any time and reopen '
          + 'it later from the Help menu.',
        'Fly with a real radio (TX) over USB, or straight from the keyboard — '
          + 'both work out of the box.',
      ],
    },
    {
      id: 'connect',
      title: 'Connect a radio — or use the keyboard',
      body: [
        'Plug in a gamepad/TX and press any button or wiggle a stick; it binds '
          + 'automatically and the controller panel (bottom-left) wakes up.',
        'No radio? The keyboard flies it. Map your TX axes/switches in that '
          + 'panel — every action here also lives on a mappable role.',
      ],
      keys: [
        { label: keys.pitchRoll, desc: 'Pitch / Roll (right stick)' },
        { label: keys.yaw, desc: 'Yaw (left stick)' },
        { label: `${keys.throttleUp} / ${keys.throttleDown}`, desc: 'Throttle up / down' },
      ],
    },
    {
      id: 'arm',
      title: 'Arm before you fly',
      body: [
        `Press ${keys.arm} to arm. The motors spin up and the drone is live; `
          + `press ${keys.arm} again to disarm.`,
        'A crash auto-disarms. Arming is also the gesture that unlocks motor '
          + 'audio in the browser.',
      ],
      keys: [
        { label: keys.arm, desc: 'Arm / disarm' },
        { label: keys.reset, desc: 'Reset drone to the pad' },
      ],
    },
    {
      id: 'throttle',
      title: 'Throttle & sticks',
      body: [
        `On the keyboard, hold ${keys.throttleUp} to spool up and ${keys.throttleDown} `
          + 'to spool down — it ramps and holds, like a spring-less throttle stick.',
        `The ${keys.pitchRoll} are pitch and roll, ${keys.yaw} is yaw. On a TX it is `
          + 'all on the sticks, exactly where you mapped them.',
      ],
      keys: [
        { label: keys.throttleUp, desc: 'Throttle up (hold)' },
        { label: keys.throttleDown, desc: 'Throttle down (hold)' },
      ],
    },
    {
      id: 'modes',
      title: 'Flight modes (aux1)',
      body: [
        `Flight mode rides on aux1. Cycle it with ${keys.flightMode}: Acro → Angle → `
          + 'Horizon. Acro is rate mode (full freestyle); Angle self-levels; '
          + 'Horizon self-levels but lets you flip.',
        `${keys.airmode} toggles airmode (aux2) — keeps the PID authority alive at `
          + 'zero throttle.',
      ],
      keys: [
        { label: keys.flightMode, desc: 'Cycle flight mode (aux1)' },
        { label: keys.airmode, desc: 'Toggle airmode (aux2)' },
      ],
    },
    {
      id: 'panels',
      title: 'Where the panels live',
      body: [
        'Every panel — Tuning, Configurator, Autotune, Drone manager, Sun & '
          + `weather, Blackbox — opens from the ${keys.menu}. Click a heading `
          + '(View · Tools · World · Audio · Race · Sim) and pick one.',
        'The menu ✓s whatever is open and shows a key hint where one still '
          + 'exists, so there is nothing to memorize.',
      ],
      keys: [
        { label: keys.drones, desc: 'Select drone (1–9)' },
      ],
    },
    {
      id: 'go',
      title: 'You are ready',
      body: [
        `That's the tour. ${keys.camera} switches camera, and the Help menu reopens this `
          + 'guide whenever you want it.',
        'Have fun — arm up and send it.',
      ],
    },
  ];
}

// Keep a step index inside [0, count-1]; an empty list pins to 0 so callers
// never index past the end.
export function clampStep(index, count) {
  if (count <= 0) return 0;
  if (index < 0) return 0;
  if (index >= count) return count - 1;
  return index;
}

// 1-based human position and a 0..1 fraction for a dot/bar readout.
export function stepProgress(index, count) {
  const i = clampStep(index, count);
  return {
    current: count === 0 ? 0 : i + 1,
    total: count,
    fraction: count <= 1 ? 1 : i / (count - 1),
    isFirst: i === 0,
    isLast: count === 0 ? true : i === count - 1,
  };
}

// First-visit check against an injectable storage (defaults to localStorage so
// tests can pass a stub). Anything truthy under the flag counts as "seen".
export function hasSeenTutorial(storage = globalThis.localStorage) {
  try {
    return !!(storage && storage.getItem(TUTORIAL_SEEN_KEY));
  } catch {
    return false; // storage blocked → treat as unseen, but never throw
  }
}

export function markTutorialSeen(storage = globalThis.localStorage) {
  try {
    if (storage) storage.setItem(TUTORIAL_SEEN_KEY, '1');
  } catch {
    /* storage unavailable; the worst case is the guide shows again next visit */
  }
}
