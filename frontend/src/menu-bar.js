// Top menu bar — the cockpit's panel/feature launcher. Each item fires the same
// action flag the keyboard does, routed through input.js triggerAction() so it
// flows through the normal handleActions path (full ctx, no duplicate wiring).
// This is the "dock" that frees the keyboard from needing a hotkey per panel.
import { triggerAction, KEY_MAP } from './input.js';

// action -> first keyboard code that fires it (for the key hint shown per item).
const ACTION_KEY = {};
for (const [code, action] of Object.entries(KEY_MAP)) {
  if (!(action in ACTION_KEY)) ACTION_KEY[action] = code;
}

// Render a KeyboardEvent.code as the glyph a pilot sees on the key.
export function prettyKey(code) {
  if (!code) return '';
  const punct = {
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
    BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-',
    Equal: '=', Backquote: '`', Space: 'Space',
  };
  if (punct[code]) return punct[code];
  return code.replace(/^Key/, '').replace(/^Digit/, '');
}

function visible(id) {
  const el = document.getElementById(id);
  if (!el) return false;
  const disp = el.style.display || (typeof getComputedStyle === 'function' ? getComputedStyle(el).display : '');
  return disp !== 'none';
}
const hudHidden = () => document.body.classList.contains('hud-hidden');

// Menu groups. `action` is the action flag (must exist in ROLE_ACTIONS or
// KEY_MAP — pinned by menu-bar.test.js). `active` (optional) returns true when
// the item's panel/state is on, drawing a ✓ when the dropdown opens.
export const MENU = [
  { title: 'View', items: [
    { label: 'OSD overlay', action: 'toggleOsd', active: () => visible('osd-canvas') },
    { label: 'Radar / minimap', action: 'toggleMinimap' },
    { label: 'FPV filter', action: 'cycleFpvFilter' },
    { label: 'Trajectory predict', action: 'cyclePrediction' },
    { label: 'Camera view', action: 'switchCamera' },
    { label: 'Cinematic camera', action: 'cycleCinePreset' },
    { label: 'Clean feed (hide HUD)', action: 'toggleHud', active: hudHidden },
  ] },
  { title: 'Tools', items: [
    { label: 'Tuning', action: 'toggleTuning', active: () => visible('tuning-panel') },
    { label: 'Configurator', action: 'toggleConfigurator', active: () => visible('config-panel') },
    { label: 'Drone manager', action: 'toggleDroneManager', active: () => visible('drone-manager-panel') },
    { label: 'Autotune', action: 'toggleAutotune' },
    { label: 'Tune: next', action: 'cycleTune' },
    { label: 'Blackbox viewer', action: 'toggleBlackboxViewer', active: () => visible('blackbox-viewer') },
    { label: 'Export blackbox (.bbl)', action: 'downloadBlackbox' },
    { label: 'Gate / course editor', action: 'toggleGateEditor' },
    { label: 'Settings', action: 'toggleSettings' },
  ] },
  { title: 'World', items: [
    { label: 'Sun & time', action: 'toggleSunPanel' },
    { label: 'Weather', action: 'toggleWeatherPanel' },
    { label: 'Weather: next preset', action: 'cycleWeather' },
  ] },
  { title: 'Audio', items: [
    { label: 'Motor sound', action: 'toggleAudio' },
    { label: 'Ambient soundscape', action: 'toggleAmbientAudio' },
  ] },
  { title: 'Race', items: [
    { label: 'Reset lap', action: 'raceReset' },
    { label: 'Ghost: record', action: 'toggleGhostRecord' },
    { label: 'Ghost: play', action: 'toggleGhostPlay' },
    { label: 'Screenshot', action: 'screenshot' },
    { label: 'Record clip', action: 'toggleClipRecording' },
  ] },
  { title: 'Sim', items: [
    { label: 'Pause', action: 'togglePause' },
    { label: 'Reset drone', action: 'reset' },
    { label: 'God mode', action: 'toggleGodMode' },
    { label: 'Turtle mode', action: 'toggleTurtleMode' },
    { label: 'Flight mode', action: 'cycleFlightMode' },
    { label: 'Airmode', action: 'toggleAirmode' },
  ] },
  { title: 'Help', items: [
    { label: 'Controls (all keys)', action: 'toggleHelp' },
    { label: 'Tutorial', action: 'toggleTutorial' },
  ] },
];

function safe(fn) { try { return !!fn(); } catch { return false; } }

function refreshChecks(dropdown) {
  for (const row of dropdown.querySelectorAll('.menu-item')) {
    const item = row._item;
    row.querySelector('.mi-check').textContent = item.active && safe(item.active) ? '✓' : '';
  }
}

function closeAll() {
  document.querySelectorAll('#menu-bar .menu-dropdown.open').forEach((d) => d.classList.remove('open'));
  document.querySelectorAll('#menu-bar .menu-group.active').forEach((b) => b.classList.remove('active'));
}

// Build the bar and attach it to <body>. Idempotent (HMR-safe).
export function initMenuBar() {
  if (document.getElementById('menu-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'menu-bar';

  for (const group of MENU) {
    const wrap = document.createElement('div');
    wrap.className = 'menu-group-wrap';

    const btn = document.createElement('button');
    btn.className = 'menu-group';
    btn.textContent = group.title;

    const dropdown = document.createElement('div');
    dropdown.className = 'menu-dropdown';

    for (const item of group.items) {
      const row = document.createElement('button');
      row.className = 'menu-item';
      row._item = item;
      row.innerHTML = '<span class="mi-check"></span><span class="mi-label"></span><span class="mi-key"></span>';
      row.querySelector('.mi-label').textContent = item.label;
      row.querySelector('.mi-key').textContent = prettyKey(ACTION_KEY[item.action]);
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerAction(item.action);
        // The action runs on the next frame; refresh the ✓ shortly after.
        setTimeout(() => refreshChecks(dropdown), 80);
      });
      dropdown.appendChild(row);
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = dropdown.classList.contains('open');
      closeAll();
      if (!wasOpen) {
        dropdown.classList.add('open');
        btn.classList.add('active');
        refreshChecks(dropdown);
      }
    });

    wrap.appendChild(btn);
    wrap.appendChild(dropdown);
    bar.appendChild(wrap);
  }

  document.body.appendChild(bar);
  document.addEventListener('click', closeAll);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
}
