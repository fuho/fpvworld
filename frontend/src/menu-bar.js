// Top menu bar — the cockpit's panel/feature launcher. Each item fires the same
// action flag the keyboard does, routed through input.js triggerAction() so it
// flows through the normal handleActions path (full ctx, no duplicate wiring).
// This is the "dock" that frees the keyboard from needing a hotkey per panel.
import { getRuntime } from './app-runtime.js';
import { setUiMode, isGameMode, UI_MODES } from './ui-mode.js';
import { copyDiagnosticsReport } from './release-ops.js';
import { flashBanner } from './status-banner.js';
import { triggerAction } from './input.js';
import { keyLabel } from './keyboard-bindings.js';
export { prettyKey } from './keyboard-bindings.js';
import { isWindowOpen, toggleWindow } from './window-chrome.js';
import { isOsdEnabled, isHorizonEnabled, isCrosshairEnabled } from './osd.js';
import { toggleFullscreen, isFullscreen } from './fullscreen.js';
import { isAmbientAudioEnabled } from './ambient-audio.js';
import { isMotorAudioEnabled } from './motor-audio.js';
import { isWindAudioEnabled } from './wind-audio.js';
import { isAudioMasterMuted } from './audio-master.js';
import { isPhotoMode } from './photo-mode.js';
import { onUiRefresh } from './ui-bus.js';
import { DRILL_STAGES } from './training-eval.js';
import { getDrillSequenceStatus } from './training.js';
import { loadProfile } from './player-profile.js';
import { getCampaignStatus, loadCampaignData } from './campaign.js';
import { getWeatherPresetName } from './weather.js';

const hudHidden = () => document.body.classList.contains('hud-hidden');

// Live readouts shown on the right of a menu item (item.info). They read the
// debug handles the loop publishes on window (fpvRenderer / fpvLoopState), so
// the value reflects the current state each time the dropdown opens.
const CAM_LABELS = { fpv: 'FPV', spv: 'Chase', global: 'Orbit', cine: 'Cine' };
const cameraLabel = () => CAM_LABELS[getRuntime('fpvRenderer')?.getCameraMode?.()] || '';
const fpvFilterLabel = () => {
  const m = getRuntime('fpvRenderer')?.getFpvFilterMode?.();
  return m ? m[0].toUpperCase() + m.slice(1) : '';
};
const predictionLabel = () => {
  const s = getRuntime('fpvLoopState');
  if (!s?.predict) return 'Off';
  return `${(s.predictionDurationMs / 1000).toFixed(1)}s +${(s.predictionLeadMs / 1000).toFixed(1)}s`;
};

// Drill progression badge — shown in the `info` column of Train menu items.
// Loads the player profile from localStorage on each call (dropdown-open frequency).
// Returns a short string: '✓' (completed), 'NEXT' (next in sequence), or blank for other practice drills.
// Guard: if localStorage is not available (headless / SSR), returns ''.
function _drillBadge(index) {
  try {
    const profile = loadProfile(
      typeof localStorage !== 'undefined' ? localStorage : null,
    );
    const seq = getDrillSequenceStatus(profile);
    const entry = seq[index];
    if (!entry) return '';
    if (entry.status === 'completed') return '✓';
    if (entry.status === 'next')      return 'NEXT';
    return '';
  } catch {
    return '';
  }
}

// Campaign progress badge — shown in the info column of the campaign menu item.
// Returns a compact summary like "3/12" completed stages.
function _campaignBadge() {
  try {
    const ls = typeof localStorage !== 'undefined' ? localStorage : null;
    const profile = loadProfile(ls);
    const data = loadCampaignData(ls);
    const statuses = getCampaignStatus(profile, data);
    const done = statuses.filter(s => s.status === 'completed').length;
    return `${done}/${statuses.length}`;
  } catch {
    return '';
  }
}

// Menu groups. `action` is the action flag (must exist in ROLE_ACTIONS or
// KEY_MAP — pinned by menu-bar.test.js). `active` (optional) returns true when
// the item's panel/window/state is on, drawing a ✓ when the dropdown opens.
// Window items query the shared registry (isWindowOpen) so every panel + HUD
// window reports its open state consistently.
export const MENU = [
  { title: 'View', items: [
    { label: 'OSD overlay', action: 'toggleOsd', active: isOsdEnabled },
    { label: 'Artificial horizon', action: 'toggleHorizon', active: isHorizonEnabled },
    { label: 'Crosshair', action: 'toggleCrosshair', active: isCrosshairEnabled },
    { label: 'Radar / minimap', action: 'toggleMinimap', active: () => isWindowOpen('minimap') },
    { label: 'FPV filter', action: 'cycleFpvFilter', info: fpvFilterLabel },
    { label: 'Trajectory predict', action: 'cyclePrediction', info: predictionLabel },
    { label: 'Optimal racing line', action: 'toggleRacingLine', active: () => !!getRuntime('fpvLoopState')?.racingLine },
    { label: 'Camera view', action: 'switchCamera', info: cameraLabel },
    { label: 'Cinematic camera', action: 'cycleCinePreset' },
    { label: 'Smooth camera transitions',
      onClick: () => {
        const on = getRuntime('fpvRenderer')?.toggleCameraTransitions?.();
        flashBanner('cam-transition', on ? 'Smooth camera transitions: ON' : 'Smooth camera transitions: OFF');
      },
      active: () => !!getRuntime('fpvRenderer')?.areCameraTransitionsEnabled?.() },
    { label: 'Photo mode', action: 'togglePhotoMode', active: isPhotoMode },
    { label: 'Render quality / post-FX', onClick: () => { getRuntime('fpvRqPanel')?.toggle?.(); }, active: () => isWindowOpen('render-quality-panel') },
    { label: 'Render quality presets', action: 'toggleRenderQuality', active: () => isWindowOpen('rq-preset-panel') },
    { label: 'Telemetry (left)', action: 'toggleTelemetry', active: () => isWindowOpen('telemetry') },
    { label: 'Flight data (center)', action: 'toggleFlightData', active: () => isWindowOpen('debug-info') },
    { label: 'Drone debug view', action: 'toggleDebugView', active: () => isWindowOpen('debug-view') },
    { label: 'Status (top-right)', action: 'toggleStatusWindow', active: () => isWindowOpen('right-stack') },
    { label: 'Battery / power graph', action: 'togglePowerGraph', active: () => isWindowOpen('telemetry-chart') },
    { label: 'Race HUD', action: 'toggleRaceHud', active: () => isWindowOpen('race-hud') },
    { label: 'Freestyle flow HUD',
      onClick: () => { getRuntime('fpvFreestyleFlow')?.toggle?.(); },
      active: () => !!getRuntime('fpvFreestyleFlow')?.isEnabled?.() },
    { label: 'Stick inputs', action: 'toggleSticks', active: () => isWindowOpen('sticks') },
    { label: 'Truck cluster', onClick: () => { toggleWindow('truck-cluster'); }, active: () => isWindowOpen('truck-cluster') },
    { label: 'Drive controls', onClick: () => { toggleWindow('truck-controls'); }, active: () => isWindowOpen('truck-controls') },
    { label: 'Fullscreen', action: 'toggleFullscreen', onClick: toggleFullscreen, active: isFullscreen },
    { label: 'Clean feed (hide HUD)', action: 'toggleHud', active: hudHidden },
    { label: 'Game mode (simplified HUD)', onClick: () => {
      setUiMode(UI_MODES.GAME);
      flashBanner('ui-mode', 'Game mode — press Esc for maps, drones & Advanced mode');
    }, active: isGameMode },
    { label: 'Player profile', action: 'togglePlayerProfile', active: () => !!document.getElementById('player-profile-panel') },
  ] },
  { title: 'Tools', items: [
    { label: 'Tuning', action: 'toggleTuning', active: () => isWindowOpen('tuning-panel') },
    { label: 'Configurator', action: 'toggleConfigurator', active: () => isWindowOpen('config-panel') },
    { label: 'Drone manager', action: 'toggleDroneManager', active: () => isWindowOpen('drone-manager-panel') },
    { label: 'Autotune', action: 'toggleAutotune', active: () => isWindowOpen('autotune-panel') },
    { label: 'Tune: next', action: 'cycleTune' },
    { label: 'Blackbox viewer', action: 'toggleBlackboxViewer', active: () => isWindowOpen('blackbox-viewer') },
    { label: 'Step response', action: 'toggleStepResponseView', active: () => isWindowOpen('step-response-view') },
    { label: 'Spectral analysis', action: 'toggleSpectralView', active: () => isWindowOpen('spectral-view') },
    { label: 'Export blackbox (.bbl)', action: 'downloadBlackbox' },
    { label: 'Gate / course editor', action: 'toggleGateEditor', active: () => isWindowOpen('gate-editor-panel') },
    { label: 'Controller mapping', action: 'toggleControllerPanel', active: () => isWindowOpen('controller-panel') },
    { label: 'Settings', action: 'toggleSettings', active: () => isWindowOpen('settings-panel') },
    { label: 'Feature Flags', action: 'toggleFeatureFlags', active: () => isWindowOpen('feature-flags-panel') },
  ] },
  { title: 'World', items: [
    { label: 'World Studio V2', href: '/maps/editor?v2' },
    { label: 'Drive FPV pickup truck (Tab)',
      onClick: () => { getRuntime('fpvToggleTruck')?.(); },
      active: () => !!getRuntime('fpvTruckCtrl')?.driving },
    { label: 'Sun & time', action: 'toggleSunPanel', active: () => isWindowOpen('sun-panel') },
    { label: 'Weather', action: 'toggleWeatherPanel', active: () => isWindowOpen('weather-panel') },
    { label: 'Weather: next preset', action: 'cycleWeather' },
    // Scene picker — reloads the page with ?scene=<id>. active() marks current scene.
    // These items use onClick only (no action/href); the menu renderer handles them
    // in the same branch as toggleFullscreen (onClick before triggerAction check).
    { label: 'Scene: Island',
      onClick: () => { getRuntime('fpvChangeVenue')?.('island'); },
      active: () => (new URLSearchParams(window.location.search).get('scene') ?? 'island') === 'island' },
    { label: 'Scene: Warehouse Bando',
      onClick: () => { getRuntime('fpvChangeVenue')?.('bando'); },
      active: () => new URLSearchParams(window.location.search).get('scene') === 'bando' },
    { label: 'Scene: Forest Canyon',
      onClick: () => { getRuntime('fpvChangeVenue')?.('canyon'); },
      active: () => new URLSearchParams(window.location.search).get('scene') === 'canyon' },
    { label: 'Scene: Alder Valley',
      onClick: () => { getRuntime('fpvChangeVenue')?.('alder'); },
      active: () => new URLSearchParams(window.location.search).get('scene') === 'alder' },
  ] },
  { title: 'Audio', items: [
    // "M" — the master kill switch over every engine (checked while muted).
    { label: 'Mute all audio', action: 'toggleMasterMute', active: isAudioMasterMuted },
    { label: 'Audio mixer…', action: 'toggleAudioMixer', active: () => isWindowOpen('audio-mixer-panel') },
    { label: 'Motor sound', action: 'toggleAudio', active: isMotorAudioEnabled },
    // ";" governs the island soundscape (sea/birds/breeze).
    { label: 'Environment audio (sea/birds/breeze)', action: 'toggleAmbientAudio', active: isAmbientAudioEnabled },
    // Drone-body airflow rush + weather howl — its own channel now (was lockstep with environment).
    { label: 'Wind whoosh (airflow)', action: 'toggleWindAudio', active: isWindAudioEnabled },
  ] },
  { title: 'Race', items: [
    { label: 'Select course & mode…', action: 'openCoursePicker' },
    { label: 'Course guide (gate numbers / path)', action: 'toggleCourseViz',
      active: () => !!getRuntime('fpvCourseViz')?.visible },
    { label: 'Restart race', action: 'quickRestartRace' },
    { label: 'Leave race', onClick: () => getRuntime('fpvLeaveRace')?.() },
    { label: 'Reset lap', action: 'raceReset' },
    { label: 'Ghost: record', action: 'toggleGhostRecord' },
    { label: 'Ghost: play', action: 'toggleGhostPlay' },
    // P8 rival-ghost share/load. onClick avoids a ROLE_ACTIONS entry (same
    // pattern as P11 Freestyle Trickline). active() lights up while rival is live.
    { label: 'Ghost: share my run (copy to clipboard)',
      onClick: () => { getRuntime('fpvRival')?.shareMyRun?.(); } },
    { label: 'Ghost: load rival ghost…',
      onClick: () => {
        const rival = getRuntime('fpvRival');
        if (rival) {
          const blob = window.prompt('Paste rival ghost blob:');
          if (blob && blob.trim()) rival.loadRivalGhost(blob.trim());
        }
      },
      active: () => !!getRuntime('fpvRival')?.playing },
    { label: 'Ghost: load pro-line ghost',
      onClick: () => { getRuntime('fpvRival')?.loadCuratedGhost?.(); } },
    { label: 'Ghost: remove rival',
      onClick: () => { getRuntime('fpvRival')?.stopRival?.(); } },
    { label: 'Replay session', action: 'toggleReplayPanel', active: () => isWindowOpen('replay-panel') },
    { label: 'Cinematic capture (last flight)', action: 'cineCapture' },
    // Freestyle venue line & Trickline (P11). onClick avoids a ROLE_ACTIONS
    // entry; active() lights up while a run is live.
    { label: 'Freestyle venue line (demo + goal)',
      onClick: () => { getRuntime('fpvFreestyleLine')?.toggle?.(); },
      active: () => !!getRuntime('fpvFreestyleLine')?.isActive?.() },
    { label: 'Freestyle Trickline (scored run)',
      onClick: () => { getRuntime('fpvFreestyle')?.toggle?.(); },
      active: () => !!getRuntime('fpvFreestyle')?.isActive?.() },
    { label: 'Freestyle: cine capture run',
      onClick: () => { getRuntime('fpvFreestyle')?.captureRun?.(); } },
    { label: 'Screenshot', action: 'screenshot' },
    { label: 'Record clip', action: 'toggleClipRecording' },
  ] },
  { title: 'Sim', items: [
    { label: 'Pause', action: 'togglePause' },
    { label: 'Reset drone', action: 'reset' },
    { label: 'Fix drone (recharge + props)', action: 'fix' },
    { label: 'God mode', action: 'toggleGodMode' },
    // Crashes (DEFAULT OFF = no-crash mode): when off, a hard contact won't pop
    // the crash overlay / DNF a race / fail a drill — flight just continues.
    // Check = crashes ENABLED (opt-in to today's behavior).
    { label: 'Crashes', onClick: () => { getRuntime('fpvCrashMode')?.toggle?.(); },
      active: () => !!getRuntime('fpvCrashMode')?.isEnabled?.() },
    { label: 'Turtle mode', action: 'toggleTurtleMode' },
    { label: 'Flight mode', action: 'cycleFlightMode' },
    { label: 'Airmode', action: 'toggleAirmode' },
  ] },
  { title: 'Train', items: [
    // Campaign — ordered unlock ladder over drills + challenges.
    { label: 'Azores Circuit (campaign)',        action: 'toggleCampaign', info: _campaignBadge,
      active: () => !!document.getElementById('campaign-screen-panel') },
    // The menu always offers direct practice. The guided ladder tracks progression.
    ...DRILL_STAGES.map(({ title }, i) => ({
      label: `Drill: ${title}`, action: `startTraining${i}`, info: () => _drillBadge(i),
    })),
    { label: 'Stop training',                   action: 'stopTraining' },
  ] },
  { title: 'Help', items: [
    { label: 'Controls (all keys)', action: 'toggleHelp' },
    { label: 'Keymap / rebind keys', action: 'toggleKeymapView' },
    { label: 'Tutorial', action: 'toggleTutorial' },
    { label: 'Copy bug report (offline)', onClick: () => {
      const ctx = getRuntime('fpvDiagCtx')?.() || {};
      copyDiagnosticsReport(ctx).then((res) => {
        flashBanner('diagnostics', res.copied ? 'Bug report copied to clipboard' : 'Bug report printed to console');
        if (!res.copied) console.info(res.text);
      });
    } },
    // Standalone tool pages — open in a new tab so the sim keeps running.
    { label: 'Asset library', href: '/library' },
    { label: 'Audio lab', href: '/audiolab' },
    { label: 'Filter lab', href: '/filterlab' },
    { label: 'Map editor', href: '/maps/editor' },
    { label: '3D builder', href: '/builder' },
  ] },
];

function safe(fn) { try { return !!fn(); } catch { return false; } }
function safeStr(fn) { try { return String(fn() ?? ''); } catch { return ''; } }

function refreshChecks(dropdown) {
  for (const row of dropdown.querySelectorAll('.menu-item')) {
    const item = row._item;
    if (item.action) row.querySelector('.mi-key').textContent = keyLabel(item.action);
    row.querySelector('.mi-check').textContent = item.active && safe(item.active) ? '✓' : '';
    const val = row.querySelector('.mi-value');
    if (val) val.textContent = item.info ? safeStr(item.info) : '';
  }
}

function closeAll() {
  document.querySelectorAll('#menu-bar .menu-dropdown.open').forEach((d) => d.classList.remove('open'));
  document.querySelectorAll('#menu-bar .menu-group.active').forEach((b) => b.classList.remove('active'));
}

// Quick solar time-of-day presets for one-click cycling on the top bar.
const QUICK_SUN_PRESETS = [
  { label: 'Afternoon', utcHour: 15.5 },
  { label: 'Golden',    utcHour: 19.6 },
  { label: 'Night',     utcHour: 2.0 },
  { label: 'Dawn',      utcHour: 7.9 },
  { label: 'Morning',   utcHour: 10.5 },
  { label: 'Noon',      utcHour: 13.7 },
];
let _quickSunIdx = 0;

function cycleQuickSun() {
  _quickSunIdx = (_quickSunIdx + 1) % QUICK_SUN_PRESETS.length;
  const preset = QUICK_SUN_PRESETS[_quickSunIdx];
  const r = getRuntime('fpvRenderer');
  if (r && typeof r.setSunDate === 'function') {
    const base = r.getSunDate?.() ?? new Date();
    const d = new Date(base);
    d.setUTCHours(Math.floor(preset.utcHour), Math.round((preset.utcHour % 1) * 60), 0, 0);
    r.setSunDate(d);
  }
  return preset.label;
}

function sunLabelFromRenderer() {
  const r = getRuntime('fpvRenderer');
  const d = r?.getSunDate?.();
  if (!d) return QUICK_SUN_PRESETS[_quickSunIdx].label;
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  let best = QUICK_SUN_PRESETS[0];
  let bestDiff = Infinity;
  for (const p of QUICK_SUN_PRESETS) {
    const diff = Math.min(Math.abs(h - p.utcHour), 24 - Math.abs(h - p.utcHour));
    if (diff < bestDiff) { bestDiff = diff; best = p; }
  }
  return best.label;
}

// Build the bar and attach it to <body>. Idempotent (HMR-safe).
export function initMenuBar(openMenu) {
  if (document.getElementById('menu-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'menu-bar';

  // Inner scrollable row: contains only the button groups (not the dropdowns).
  // overflow-x:auto here lets narrow viewports scroll the buttons without
  // creating a clipping context that hides the absolutely-positioned submenus.
  const inner = document.createElement('div');
  inner.id = 'menu-bar-inner';

  const fly = document.createElement('button');
  fly.id = 'menu-fly';
  fly.textContent = 'Fly';
  fly.title = 'Flight menu (Esc)';
  fly.addEventListener('click', () => { closeAll(); openMenu?.(); });
  inner.appendChild(fly);

  for (const group of MENU) {
    const wrap = document.createElement('div');
    wrap.className = 'menu-group-wrap';

    const btn = document.createElement('button');
    btn.className = 'menu-group';
    btn.textContent = group.title;

    // Dropdown is appended to #menu-bar (position:fixed), NOT to .menu-group-wrap,
    // so it is never clipped by #menu-bar-inner's overflow scroll container.
    // Its left position is set dynamically via getBoundingClientRect on open.
    const dropdown = document.createElement('div');
    dropdown.className = 'menu-dropdown';
    dropdown.dataset.group = group.title;

    for (const item of group.items) {
      const row = document.createElement('button');
      row.className = 'menu-item';
      row._item = item;
      row.innerHTML = '<span class="mi-check"></span><span class="mi-label"></span><span class="mi-value"></span><span class="mi-key"></span>';
      row.querySelector('.mi-label').textContent = item.label;
      // Link items show a ↗ glyph; action items show their first key.
      row.querySelector('.mi-key').textContent =
        item.href ? '↗' : keyLabel(item.action);
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        // href opens a standalone tool page in a new tab; onClick runs in-gesture
        // (fullscreen needs the user activation); other items inject an action
        // consumed on the next frame.
        if (item.href) window.open(item.href, '_blank', 'noopener');
        else if (item.onClick) item.onClick();
        else triggerAction(item.action);
        // Close the submenu after the item fires (stopPropagation prevents the
        // document-level closeAll listener from firing, so we call it explicitly).
        closeAll();
        // The effect lands on the next frame; refresh the ✓ shortly after.
        setTimeout(() => { refreshChecks(dropdown); refreshQuickPills(); }, 80);
      });
      dropdown.appendChild(row);
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = dropdown.classList.contains('open');
      closeAll();
      if (!wasOpen) {
        // Position the dropdown flush under the trigger button using its
        // viewport-relative rect (works even when #menu-bar-inner is scrolled).
        const rect = btn.getBoundingClientRect();
        dropdown.style.left = `${rect.left}px`;
        dropdown.classList.add('open');
        btn.classList.add('active');
        refreshChecks(dropdown);
      }
    });

    wrap.appendChild(btn);
    inner.appendChild(wrap);
    // Dropdown lives in bar (not inner) to escape the overflow scroll context.
    bar.appendChild(dropdown);
  }

  // Right-aligned quick pills: 1-click access to FPV video link, time-of-day, and weather.
  const quick = document.createElement('div');
  quick.id = 'menu-quick-controls';

  const makePill = (id, title, onClick) => {
    const b = document.createElement('button');
    b.id = id;
    b.className = 'menu-quick-pill';
    b.title = title;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeAll();
      onClick();
      setTimeout(refreshQuickPills, 60);
    });
    quick.appendChild(b);
    return b;
  };

  const pillLink = makePill(
    'quick-fpv-link',
    'Cycle FPV video link mode (X): Off / Digital / Analog',
    () => triggerAction('cycleFpvFilter'),
  );
  const pillSun = makePill(
    'quick-sun-preset',
    'Cycle time of day preset (Afternoon / Golden / Night / Dawn / Morning / Noon)',
    () => { cycleQuickSun(); },
  );
  const pillWeather = makePill(
    'quick-weather-preset',
    'Cycle weather preset (Clear / Hazy / Overcast / Light Rain / Storm / Sea Fog)',
    () => triggerAction('cycleWeather'),
  );

  function refreshQuickPills() {
    const mode = getRuntime('fpvRenderer')?.getFpvFilterMode?.() || 'none';
    const linkLabel = mode === 'none' ? 'Clean' : mode[0].toUpperCase() + mode.slice(1);
    pillLink.textContent = `VTX: ${linkLabel}`;
    pillLink.classList.toggle('active', mode !== 'none');

    pillSun.textContent = `Sun: ${sunLabelFromRenderer()}`;
    const wx = getWeatherPresetName();
    pillWeather.textContent = `Wx: ${wx}`;
    pillWeather.classList.toggle('active', wx !== 'Clear');
  }

  bar.appendChild(inner);
  bar.appendChild(quick);
  document.body.appendChild(bar);
  refreshQuickPills();
  setTimeout(refreshQuickPills, 400);
  document.addEventListener('click', closeAll);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });

  // Keep an open dropdown's checkmarks and quick pills live when state is toggled
  // from a hotkey or TX switch (not just a click on the row itself).
  onUiRefresh(() => {
    const open = document.querySelector('#menu-bar .menu-dropdown.open');
    if (open) refreshChecks(open);
    refreshQuickPills();
  });
}
