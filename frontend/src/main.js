import { initWasm } from './wasm-bridge.js';
import {
  initInput, readInput, consumeJustPressed, getControllerMapping,
  getActiveGamepad, sampleRcTimestamp, flightDialogOpen, setKeyboardPaused, setKeyboardLesson,
} from './input.js';
import { updateControllerPanel } from './controller-mapping.js';
import { updateTuningRateLive } from './tuning-panel.js';
import { Renderer } from './renderer.js';
import { updateUI, initHudWindows } from './ui.js';
import { initTelemetryChart, updateTelemetryChart, resetTelemetryChart } from './telemetry-chart.js';
import { emitUiRefresh } from './ui-bus.js';
import { followMotorMix, isMotorAudioEnabled, updateMotorAudio, setMotorAudioPaused } from './motor-audio.js';
import {
  initDroneState, getActiveDroneId, isArmed, setArmed, getControllerId,
  setControllerId, getDroneConfig, getWasCrashed, setWasCrashed,
  addDroneFromLibrary, addDroneFromJson, spawnX, spawnZ,
} from './drone-state.js';
import { listJsonDrones } from './drone-library.js';
import { handleActions } from './flight-actions.js';
import { showFatalError, isFatalErrorShown } from './error-overlay.js';
// Scene-layout modules are large (they pull in three.js + all procedural
// asset generators). They are loaded on-demand via dynamic import() so the
// main entry chunk stays slim. The scene is known at startup via ?scene=…
// and the app is already awaiting WASM init before calling buildXLayout(),
// so the extra async hop is invisible to the user.
import { showBanner, clearBanner, flashBanner } from './status-banner.js';
import { recordFrame, getPerf } from './perf-meter.js';
// --- Sprint features ---
import { initOsd, updateOsd } from './osd.js';
import { areCrashesSuppressed } from './crash-mode.js';
import { initMinimap, drawMinimap, setRadarTerrain } from './minimap.js';
import {
  GhostController,
  newBuffer, appendSample, poseFromState, decimateRun, LEADERBOARD_GHOST_MAX_SAMPLES,
  exportRunBlob, RivalGhostController,
} from './ghost.js';
import { getCuratedGhostForCourse } from './curated-ghosts.js';
import { initHelpOverlay } from './help-overlay.js';
import { maybeShowFirstRun } from './tutorial.js';
import { initWeather, updateWeather, getWeatherWindSpeed } from './weather.js';
import { SkyDome, buildRenderQualityPanel } from './sky.js';
import {
  initRqPresetPanel, setPresetApplyHook, applyPreset,
  loadPresetId, setActivePresetId, loadAutoQualityPrefs, syncAutoQualityCheckbox,
} from './render-quality.js';
import { initGateEditor, loadCourses, deserializeCourse } from './gate-editor.js';
import { buildCustomWorldLayout, raceTerrain } from './custom-world.js';
import { RaceTracker } from './race.js';
import { sceneFromQuery, venueTerrain } from './venue.js';
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';
import { gateShape, isTurnMarker } from './gate-types.js';
import { loadGateCollisionMode, areGatesVirtual } from './gate-collision-mode.js';
import {
  RaceStart, StartPhase, setActiveRaceStart, getActiveRaceStart,
  RaceRuleset, missedGateCount, terrainStagePose,
} from './race-start.js';
import { RaceCourseViz } from './race-course-viz.js';
import { computeRacingLine, computeOptimalLapMs, coachPoseAt } from './racing-line.js';
import { loadBestLap, saveBestLap } from './course-store.js';
import {
  updateRaceHud, flashLap, initRaceHud, resetRaceHud,
  updateCountdownHud, setRaceModeLabel, updateSectorHud, hideRaceGuidance,
  updateCoachDelta,
  computeGhostDeltaMs, updateGhostDelta,
  computeRivalGapMs, updateRivalGap,
} from './race-hud.js';
import { updateAmbientAudio } from './ambient-audio.js';
import { enableWindAudio, updateWindAudio, setWindAudioPaused, followWindMix } from './wind-audio.js';
import { triggerImpact } from './collision-audio.js';
import { spawnCrashBurst } from './crash-particles.js';
import { computeDopplerFactors, setDopplerFactor, getDopplerFactor, dopplerFactor } from './doppler.js';
// How much to exaggerate flyby Doppler over physically-exact (1.0). At model
// speeds the true shift is only ~5%; ~2.4× makes a pass clearly audible. Tunable.
const FLYBY_DOPPLER_DRAMA = 2.4;
import { initMenuBar } from './menu-bar.js';
import { initTuneButton, updateTuneButton } from './tune-button.js';
import { hydrateFeelOverridesFromStorage } from './feature-flags-panel.js';
import { registerWindow, openWindow, closeWindow, toggleWindow, wasPersistedOpen } from './window-chrome.js';
// --- Race loop epic ---
import {
  RaceMode, CountdownTimer, createModeConfig,
  checkRaceFinish, computeSectors,
} from './race-modes.js';
// FEAT-5 pursuit elimination
import { checkPursuitElimination, derivePace } from './pursuit.js';
import {
  loadLeaderboard, saveLeaderboard, addLeaderboardEntry,
  getTopEntries, getPersonalBest,
} from './leaderboard.js';
import { showFinishScreen, hideFinishScreen } from './finish-screen.js';
import { showCoursePicker, getSelectedSpecClass } from './course-picker.js';
import { classForDrone, filterBySpecClass } from './spec-class.js';
// --- EPIC-UX sprint ---
import { initTips, triggerTipsEvent } from './tips.js';
import { initKeymapView } from './keymap-view.js';
// --- Accessibility sprint ---
import { initA11y } from './a11y.js';
// --- EPIC-REPLAY sprint ---
import { createRecorder } from './replay-recorder.js';
import { createPlayer } from './replay-player.js';
import { initReplayPanel, updateReplayPanel } from './replay-panel.js';
import { initSignalVfx, updateSignalVfx } from './signal-vfx.js';
import { createFreestyleMode } from './freestyle-mode.js';
import {
  createFreestyleFlowDetector,
  minDistanceToColliders,
  shouldShowFreestyleFlow,
  initFreestyleFlowHud,
  updateFreestyleFlowHud,
  toggleFreestyleFlow,
  isFreestyleFlowEnabled,
} from './freestyle.js';
// --- Training mode ---
import { placeDrill, onHoverTarget } from './training-session.js';
import { getActiveTrainingSession, configureTraining, retryTraining, updateTraining, stopTraining, saveDrillBest } from './training.js';
import {
  getWaypointPositions, getActiveWaypointIndex, getWaypointCaptureRadius,
  isInSpeedBurst,
} from './training-viz.js';
// --- Player profile ---
import { loadProfile, saveProfile, recordCompletion } from './player-profile.js';
// --- Pure flight math helpers (no DOM / WASM / side-effects; vitest-safe) ---
import { speedMag, radToDeg } from './flight-math.js';
// --- Physics feel evaluation hook (owner-gated, default null = behavior-neutral) ---
// Set window.fpvPhysicsOverride = { angularDamping: 0.04 } in devtools to evaluate.
// getPhysicsOverride is imported here so it stays in the module graph; the
// WASM set_angular_damping() call is a TODO once that method exists in Rust.
import { getPhysicsOverride } from './physics-overrides.js'; // eslint-disable-line no-unused-vars

// Single source of truth for the FC/physics loop rate (1 kHz, matching a
// real FC's PID loop). Changing it is a deliberate project, not a tweak:
// the IMU delay is sample-based, gyro noise power is per-sample, preset
// tunes are test-pinned at 1 kHz, and the blackbox looptime header derives
// from the dt passed to step().
const PHYSICS_DT = 1.0 / 1000.0;
const MAX_FRAME_DT = 0.05;
// Hard cap on physics sub-steps per rendered frame. MAX_FRAME_DT already bounds
// a single frame to 50 steps of real-time work; set the cap just above that so
// normal play never trips it, but a frame whose own stepping runs slower than
// real-time can't keep banking time and spiral into an unrecoverable slideshow.
const MAX_STEPS_PER_FRAME = 60;
const INPUT_POLL_MS = 4;
// motor-audio voices only the active drone, so Doppler factors for other drones
// have no consumer yet. Flip to true once per-drone voices exist (see the
// Doppler block in runFrame). Keeps the per-frame compute dormant until then.
const OTHER_DRONE_AUDIO_WIRED = false;
// Sample the predicted CoG every N physics steps: 1 kHz / 20 = 50 points/s.
const PREDICTION_STRIDE = 20;
// Predicted-path sample spacing in ms (50 Hz → 20 ms per point). The ribbon's
// time knobs below are converted to sample counts with this.
const PREDICTION_SAMPLE_MS = PREDICTION_STRIDE * PHYSICS_DT * 1000;
// Trajectory ribbon time knobs (ms). LEAD is how far ahead of the craft the
// ribbon starts — it skips the near path so the wide root sits out in front of
// the lens instead of wallpapering the FPV view (this replaces the old
// fixed-metre clip, so start is now time, not distance). DURATION is the length
// of the predicted window the ribbon spans. These are just the defaults: both
// live on loopState and can be dialled in at runtime from the console via
// window.fpvLoopState.predictionLeadMs / .predictionDurationMs.
const PREDICTION_LEAD_MS = 500;
const PREDICTION_DURATION_MS = 5000;

let sim = null;
let renderer = null;
let accumulator = 0;
let lastTime = 0;
let lastPredictionMs = 0;
// Racing-line overlay: track the (drone, gate-set) the line was last built for
// so the loop only recomputes when one of them actually changes — not per frame.
let _racingLineDroneId = -1;
let _racingLineGates = null;
// Coach ghost: the cached computeRacingLine() result + precomputed optimal lap ms.
// Rebuilt whenever _updateRacingLine rebuilds the ribbon.
let _coachLine = null;       // last computeRacingLine() result (positions + speed + segLen)
let _coachOptimalMs = 0;     // computeOptimalLapMs() for the current course+drone
let _coachStartMs = null;    // rAF wall-clock when the current race lap started (for ghost sync)
let ghost = null;          // race-your-ghost controller (set up in main())
let rivalGhost = null;     // P8 rival ghost controller (set up in main())
let race = null;           // lap-timing engine, built after the world loads
let courseViz = null;      // race-course visualization (gate numbers / next-gate
                           // highlight / directional arrow); disjoint overlay,
                           // toggled by the user (see toggleCourseViz action)
let _drillRace = null;     // dedicated gate tracker for an active gate-pass drill
                           // (decoupled from `race` so drills don't drive world-track
                           // lap scoring / PB saves — see runFrame training block)
let replayRecorder = null; // session ring-buffer recorder (sprint/replay)
let replayPlayer = null;   // session replay player (sprint/replay)
let freestyle = null;      // Freestyle Trickline scoring mode (P11)
let freestyleFlow = null;  // Passive Free Flight trick & proximity flow detector
let raceDroneName = null;  // last active drone name (for the record key below)
let raceSpecClass = 'All'; // spec class chosen in the course-picker at race-arm time
let raceRecordKey = null;  // `${course}::${drone}` — re-seed best lap when it changes
let minimapGates = null;   // static world geometry cached for the radar overlay
let minimapPad = null;
let minimapPois = null;    // points-of-interest (island scene only; null elsewhere)
let minimapLakes = null;   // inland lakes {cx,cy,radius_m} drawn on the radar
let minimapRiver = null;   // {pts,waterfalls} river centerline for the radar
// --- Race loop epic state ---
let raceModeConfig = createModeConfig(RaceMode.TIME_TRIAL); // active mode
let raceCourseName = 'default';                             // for leaderboard key
let raceCountdown = null;   // CountdownTimer | null while countdown active
let raceStart = null;       // RaceStart | null — staging/arm-lock/start sequence
let stagingAltitude = null; // absolute height of the current start, including hillside starts
let raceFinished = false;   // true after N_LAPS/GATE_RUSH finish (blocks re-trigger)
let homeCourse;
let raceWorld = null;
let restoreHomeWorld;
let activeCourseGates = [];
let activeCourseTheme = undefined;
let activeCourseCategory = 'freefly';

function _resolveCategoryForCourse(courseName, explicitCategory) {
  if (explicitCategory) return explicitCategory;
  const match = BUNDLED_CHALLENGES.find(c => c.course?.name === courseName);
  return match?.category || 'freefly';
}

function installCourse(gates, theme, { category = activeCourseCategory } = {}) {
  activeCourseGates = gates || [];
  activeCourseTheme = theme;
  activeCourseCategory = category || 'freefly';
  const virtual = areGatesVirtual(loadGateCollisionMode(), activeCourseCategory);
  if (virtual) {
    if (typeof sim?.set_gates === 'function') {
      try { sim.set_gates('[]'); } catch (e) { console.error('sim.set_gates([]) failed:', e); }
    }
  } else {
    _installGateColliders(gates, 'Course');
  }
  renderer.setGateTheme(theme);
  renderer.setGatesVirtual(virtual);
  renderer.setGates(gates);
  race.setGates(gates, { separateStart: !!raceCourseTiers || !!raceWorld?.infrastructure || gates === homeCourse.gates });
  courseViz?.setGates(gates);
  minimapGates = gates;
  _drillRace = null;
}

// Map a course's gate list to the physics-collider JSON the Rust sim expects:
// only FLY-THROUGH gates have a collidable ring (turn markers are open poles),
// and only yaw/pitch/roll + radii matter. Returns a JSON string for sim.set_gates.
function _gateCollidersJson(gates) {
  const colliders = (gates || [])
    .filter((g) => g && g.center && !isTurnMarker(g))
    .map((g) => ({
      center: g.center,
      type: gateShape(g),
      yaw_rad: g.yaw_rad || 0,
      pitch_rad: g.pitch_rad || 0,
      roll_rad: g.roll_rad || 0,
      radius_m: g.radius_m,
      tube_radius_m: g.tube_radius_m,
    }));
  return JSON.stringify(colliders);
}

// Install a gate set as physics colliders (BUG-1 path: sim.set_gates →
// World::set_gates → World::resolve_collisions). Guarded for stale wasm builds.
function _installGateColliders(gates, label) {
  if (typeof sim?.set_gates !== 'function') {
    console.warn('set_gates missing from wasm (stale build?) — gates will not collide. Rebuild: cd rust && wasm-pack build --target web');
    return;
  }
  try {
    const n = sim.set_gates(_gateCollidersJson(gates));
    console.log(`${label}: ${n} collidable gate frames live in the physics`);
  } catch (e) {
    console.error('sim.set_gates failed; gates will not collide:', e);
  }
}

// Tear down the active start-sequence so its arm-lock / DQ state can't leak into
// a later free-fly session (M3): a DQ'd heat otherwise leaves `dq` true and
// blocks arming forever. Called when a race ends (finish / DNF dismissed).
function _endRaceStart() {
  if (raceStart) {
    raceStart = null;
    setActiveRaceStart(null);
  }
  raceModeConfig = createModeConfig(RaceMode.TIME_TRIAL);
  raceCourseTiers = null;
  raceCourseTheme = homeCourse.theme;
  raceCourseName = homeCourse.name;
  raceRecordKey = null;
  ghost?.setCourseName(raceCourseName);
  setRaceModeLabel('');
  closeWindow('race-hud');
  hideRaceGuidance();
  updateCountdownHud('racing', 0);
  raceGhostBuffer = null;
  rivalGhost?.stop();
  if (raceWorld) {
    restoreHomeWorld();
    const id = getActiveDroneId();
    sim.reset_drone(id);
    setArmed(false);
  }
  installCourse(homeCourse.gates, homeCourse.theme, { category: homeCourse.category || 'freefly' });
  courseViz?.setVisible(false);
}
let raceGhostBuffer = null; // pose buffer for the in-progress lap (→ ghost PB on new record)
let raceCourseTiers = null; // tiers from challenge course; null for non-challenge
let raceCourseTheme = undefined; // optional LED accent theme (0xRRGGBB) for gate frames
let leaderboard = null;     // loaded lazily on first finish
let racePbSplits = null;    // cumulative gate times from the current PB lap (for live sector deltas)
let racePursuitPace = null; // FEAT-5: pace split array for ELIMINATION mode; null in other modes
let playerProfile = null;   // career stats: best times + medals per drill / course
let skyDome = null;        // procedural sky dome (vis epic)
// Guard: fire first_flight coachmarks once per session when the drone first
// clears 0.5 m altitude (not at arm time — the pilot may throttle up and
// immediately disarm without leaving the ground, which would be a false trigger).
// Reset to false on disarm so a fresh arm→fly cycle can re-check (the tip
// system's own seenIds de-dups the actual display, so reset is safe).
let _firstFlightTriggered = false;
// The radio's camera-angle value last seen; only an actual change pushes to
// the renderer, so each drone keeps its config's mount angle until the pilot
// really adjusts it. null = not sampled yet (first frame must not push).
let lastMappedCameraAngle = null;

// State the loop owns; handed to flight-actions by reference so its handlers
// can flip them. paused zeroes the accumulator each frame so unpausing never
// fast-forwards through the pause.
const loopState = {
  paused: false,
  flightMs: 0, // shared gameplay clock, advanced only by completed physics steps
  predict: false, // Y / menu toggles the trajectory ribbon on and off
  predictionLeadMs: PREDICTION_LEAD_MS,
  predictionDurationMs: PREDICTION_DURATION_MS,
  racingLine: false,       // '=' / menu toggles the optimal racing-line overlay
  _racingLineDirty: false, // forces a recompute next tick (toggle / drone / course)
};

// Perf: hoisted context object for handleActions — allocated once at module
// scope instead of `{ renderer, mapping, loopState, ghost, race }` every frame.
// `mapping` is the only field that may change frame-to-frame; _tickInput updates
// it before each call. All other fields are stable module-scope references.
// Saving: ~1 object allocation + 4 property-write GC roots per frame (~60/s).
const _actionCtx = { renderer: null, mapping: null, loopState, ghost: null, race: null };

// Tracks the previous frame's controller presence so we can surface a
// connect/disconnect transition exactly once (input.js falls back silently).
let hadController = false;

function flashCrash() {
  const el = document.getElementById('crash-flash');
  if (!el) return;
  el.classList.add('active');
  // Re-flow with full opacity, then let the CSS transition fade it out.
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('active')));
}

// Minimal global handlers for anything that escapes the loop/init guards
// (added once). Without this a stray rejection would just hit the console.
function installGlobalErrorHandlers() {
  if (window.__fpvErrorHandlersInstalled) return;
  window.__fpvErrorHandlersInstalled = true;
  window.addEventListener('error', (e) => {
    showFatalError('Unexpected error', e.error || e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    showFatalError('Unexpected error', e.reason);
  });
}

async function main() {
  installGlobalErrorHandlers();

  sim = await initWasm();
  hydrateFeelOverridesFromStorage(); // apply persisted feature flags to fpvFeelOverride before first config apply
  initA11y(); // restore UI scale + colorblind palette from localStorage before first frame
  initInput();
  // '?' opens the controls/keybindings reference; the Radio column reads the
  // live mapping each render, so remaps show without a refresh.
  initHelpOverlay(getControllerMapping);
  initMenuBar(); // top menu bar / panel launcher (frees the keyboard from panel hotkeys)
  // UX epic: contextual tips + rebindable keymap view
  followMotorMix(emitUiRefresh);
  followWindMix(emitUiRefresh);
  initTips();
  initKeymapView(getControllerMapping);

  const canvas = document.getElementById('canvas');
  renderer = new Renderer(canvas);
  const query = new URLSearchParams(window.location.search);
  const sceneId = sceneFromQuery(query);
  let alderCourse = null;
  if (sceneId === 'alder') {
    const [{ alderValley }, { buildRaceCourse }] = await Promise.all([
      import('./maps-editor/alder-valley.js'),
      import('./maps-editor/send-to-race.js'),
    ]);
    alderCourse = buildRaceCourse(alderValley());
    window.fpvAlderCourse = alderCourse;
    sim.set_terrain_from_json(JSON.stringify(raceTerrain(alderCourse.world)));
  } else if (sceneId !== 'island') {
    sim.set_terrain_from_json(JSON.stringify(venueTerrain(sceneId)));
  }
  let terrain = sim.get_terrain();
  renderer.addLaunchPad(sim.get_launch_pad());
  const homeChallenge = BUNDLED_CHALLENGES.find(c => c.scene === sceneId);
  homeCourse = alderCourse
    ? { name: alderCourse.name, gates: alderCourse.gates, category: 'intermediate', theme: 0x4de2a8 }
    : homeChallenge
      ? { ...homeChallenge.course, category: homeChallenge.category }
      : { name: 'Island Ridge', gates: sim.get_gates(), category: 'freefly' };
  const { gates } = homeCourse;
  raceCourseName = homeCourse.name;
  activeCourseGates = gates;
  activeCourseTheme = homeCourse.theme;
  activeCourseCategory = homeCourse.category;
  const initialVirtual = areGatesVirtual(loadGateCollisionMode(), activeCourseCategory);
  if (initialVirtual) {
    if (typeof sim?.set_gates === 'function') sim.set_gates('[]');
  } else {
    _installGateColliders(gates, 'Venue');
  }
  renderer.setGateTheme(homeCourse.theme);
  renderer.setGatesVirtual(initialVirtual);
  renderer.addGates(gates);
  window.fpvOnGateCollisionModeChange = () => {
    if (!activeCourseGates?.length) return;
    installCourse(activeCourseGates, activeCourseTheme, { category: activeCourseCategory });
  };
  initGateEditor(sim, renderer, edited => {
    if (raceStart) _endRaceStart();
    raceCourseName = 'Editor practice';
    ghost?.setCourseName(raceCourseName);
    installCourse(edited, undefined, { category: 'intermediate' });
  });
  // The gates double as a race course: the loop derives sequential passes from
  // drone position vs gate planes each frame (no gate-pass event on the Rust
  // side). Best lap is seeded per drone once the active drone is known.
  race = new RaceTracker(gates, null, { separateStart: true });
  // Course visualization overlay (gate numbers, next-gate highlight, direction
  // arrow). Starts hidden; the pilot toggles it (G / menu). Lives on the shared
  // scene but owns its own objects, so it never touches renderer gate meshes.
  courseViz = new RaceCourseViz(renderer.scene, gates, false);
  // Corner radar/minimap: cache the immovable gates + pad; init from terrain.
  minimapGates = gates;
  minimapPad = sim.get_launch_pad();
  minimapLakes = [];

  const sun = new Date();
  sun.setUTCHours(15, 30, 0, 0);
  renderer.setSunDate(sun);

  let layout;
  if (sceneId === 'alder') {
    layout = buildCustomWorldLayout(alderCourse.world, terrain);
  } else if (sceneId === 'bando') {
    const { buildBandoLayout } = await import('./bando-layout.js');
    layout = buildBandoLayout(terrain);
  } else if (sceneId === 'canyon') {
    const { buildCanyonLayout } = await import('./canyon-layout.js');
    layout = buildCanyonLayout(terrain);
  } else {
    const { buildWorldLayout, WORLD_POIS } = await import('./world-layout.js');
    layout = buildWorldLayout(terrain, sim);
    minimapPois = WORLD_POIS;  // island POIs: launch/lake/hamlets/depot on the radar
    minimapLakes = terrain.lakes ?? [];  // island inland lakes on the radar
  }
  if (layout.roadTerrain) {
    sim.set_terrain_from_json(JSON.stringify(layout.roadTerrain));
    terrain = sim.get_terrain();
  }
  if (sceneId === 'alder') {
    renderer.addTerrain({ ...terrain, sceneId: 'custom', surfaces: alderCourse.world.surfaces });
    initMinimap(terrain);
    setRadarTerrain(terrain, alderCourse.world.infrastructure);
    minimapPad = minimapPois = minimapRiver = null;
    minimapLakes = terrain.lakes ?? [];
  } else {
    renderer.addTerrain({ ...terrain, sceneId });
    initMinimap(terrain);
  }
  // River centerline for the radar: segment centres make a robust [[x,y]] poly.
  if (layout.riverSegments && layout.riverSegments.length) {
    minimapRiver = {
      pts: layout.riverSegments.map((s) => [s.cx, s.cy]),
      waterfalls: layout.waterfalls || [],
    };
  }
  renderer.scene.add(layout.group);
  if (layout.acceptGrass) renderer.setGrassCarpetMask(layout.acceptGrass);
  // Inland lake surfaces must be added directly to the scene — they are
  // transparent meshes that must render after the opaque terrain, so they
  // cannot be merged into the static draw-call bucket.
  if (layout.inlandLakes) {
    for (const lake of layout.inlandLakes) {
      renderer.scene.add(lake.group);
    }
  }
  // Guarded like add_river_segments below: a stale wasm without this export
  // should degrade (no colliders) rather than abort the whole async world setup
  // — which would also lose rivers, drone init, and leave the scene half-built.
  if (typeof sim.set_world_colliders === 'function') {
    const colliderCount = sim.set_world_colliders(JSON.stringify(layout.colliders));
    console.log(`World layout: ${colliderCount} colliders live in the physics`);
  } else {
    console.warn('set_world_colliders missing from wasm (stale build?) — world colliders not installed. Rebuild: cd rust && wasm-pack build --target web');
  }
  // Register river splash bodies with the sim (guarded: needs the rebuilt wasm
  // exposing add_river_segments; a stale wasm just skips river splash).
  if (layout.riverSegments && layout.riverSegments.length
      && typeof sim.add_river_segments === 'function') {
    sim.add_river_segments(JSON.stringify(layout.riverSegments));
    console.log(`Rivers: ${layout.riverSegments.length} splash segments live`);
  }
  window.fpvShowcaseColliders = layout.colliders;
  window.fpvWorldDebug = layout.debug;

  let activeTerrain = terrain;
  let activeLayoutGroup = layout.group;
  const baseTerrainJson = JSON.stringify(sim.get_terrain());
  const baseWorldLayout = {
    minimapPad, minimapPois, minimapLakes, minimapRiver,
    group: layout.group,
    colliders: layout.colliders,
    acceptGrass: layout.acceptGrass || null,
    inlandLakes: layout.inlandLakes || [],
  };
  restoreHomeWorld = () => _applyWorldForRace(null);

  function removeCustomLayout() {
    if (!raceWorld) return;
    renderer.scene.remove(activeLayoutGroup);
    activeLayoutGroup.traverse(o => {
      o.geometry?.dispose();
      if (o.material?.vertexColors) o.material.dispose();
    });
    raceWorld = null;
  }

  function _applyWorldForRace(customWorld, firstGate) {
    // Retry reuses the installed world. Avoid rebuilding the whole valley.
    if (raceWorld === customWorld) return;
    if (raceWorld && !customWorld?.terrain) {
      removeCustomLayout();
      sim.set_terrain_from_json(baseTerrainJson);
      activeTerrain = sim.get_terrain();
      renderer.addTerrain({ ...activeTerrain, sceneId });
      activeLayoutGroup = baseWorldLayout.group;
      renderer.scene.add(activeLayoutGroup);
      renderer.setGrassCarpetMask(baseWorldLayout.acceptGrass);
      for (const lake of baseWorldLayout.inlandLakes) {
        if (lake?.group) renderer.scene.add(lake.group);
      }
      sim.set_world_colliders(JSON.stringify(baseWorldLayout.colliders));
      ({ minimapPad, minimapPois, minimapLakes, minimapRiver } = baseWorldLayout);
      setRadarTerrain(null);
      renderer.setLinkWorld({ station: { x: 0, y: 0, z: minimapPad?.top_m ?? 0 }, colliders: layout.colliders });
      window.fpvShowcaseColliders = layout.colliders;
    }
    if (customWorld && (customWorld.terrain || (customWorld.objects && customWorld.objects.length > 0))) {
      // Remove current venue layout & inland lakes before installing custom map
      if (raceWorld) removeCustomLayout();
      else renderer.scene.remove(activeLayoutGroup);
      for (const lake of baseWorldLayout.inlandLakes) {
        if (lake?.group) renderer.scene.remove(lake.group);
      }
      if (customWorld.terrain && typeof sim.set_terrain_from_json === 'function') {
        sim.set_terrain_from_json(JSON.stringify(raceTerrain(customWorld)));
        activeTerrain = sim.get_terrain();
        renderer.addTerrain({ ...activeTerrain, sceneId: 'custom', surfaces: customWorld.surfaces });
      }
      const customLayout = buildCustomWorldLayout(customWorld, activeTerrain);
      renderer.setGrassCarpetMask(customLayout.acceptGrass ?? null);
      activeLayoutGroup = customLayout.group;
      renderer.scene.add(activeLayoutGroup);
      if (typeof sim.set_world_colliders === 'function') {
        sim.set_world_colliders(JSON.stringify(customLayout.colliders));
      }
      raceWorld = customWorld;
      minimapPad = minimapPois = minimapRiver = null;
      minimapLakes = activeTerrain.lakes ?? [];
      setRadarTerrain(activeTerrain, customWorld.infrastructure);
      const pose = terrainStagePose(firstGate, sim, activeTerrain);
      const station = pose ? { x: pose.x, y: pose.y, z: pose.z } : { x: 0, y: 0, z: sim.sample_height(0, 0) };
      renderer.setLinkWorld({ station, colliders: customLayout.colliders });
      window.fpvShowcaseColliders = customLayout.colliders;
    }
  }

  // Feed the FPV video-link signal model: the pilot/ground station sits on the
  // launch pad at the world origin, and the world colliders occlude its
  // line-of-sight, so the feed degrades by range + buildings + attitude.
  const pad = sim.get_launch_pad();
  renderer.setLinkWorld({
    station: { x: 0, y: 0, z: pad.top_m },
    colliders: layout.colliders,
  });

  initDroneState(sim, renderer);

  // --- Builder test-fly hand-off (strictly additive; no-op when param absent) ---
  // When the Object Builder navigates to /?builder_test=1 it stores the compiled
  // drone JSON in sessionStorage under 'builder_test_drone'. We spawn that craft
  // as an extra slot and select it so the pilot lands on their custom build.
  // The key is consumed (removed) so a normal reload after testing is clean.
  if (new URLSearchParams(window.location.search).get('builder_test') === '1') {
    try {
      const raw = sessionStorage.getItem('builder_test_drone');
      if (raw) {
        sessionStorage.removeItem('builder_test_drone');
        const builderConfig = JSON.parse(raw);
        const newId = addDroneFromJson(builderConfig);
        if (newId !== null) {
          console.info('[main] builder test-fly: spawned custom drone id', newId);
        } else {
          console.warn('[main] builder test-fly: addDroneFromJson returned null (slot full?)');
        }
      }
    } catch (e) {
      console.warn('[main] builder test-fly: failed to load builder drone:', e);
    }
  }

  // Every drone is a frontend/drones/*.json config; the library spawns into
  // the number-row slots in order until MAX_DRONES (9) is reached (any extras
  // are added on demand via the drone manager). The classic trio keeps slots
  // 1-3 (muscle memory), the rest follow alphabetically.
  const classics = ['micro_whoop', 'cinelog35', 'mini_freestyle'];
  const spawnOrder = [
    ...classics.filter((k) => listJsonDrones().includes(k)),
    ...listJsonDrones().filter((k) => !classics.includes(k)),
  ];
  for (const key of spawnOrder) {
    addDroneFromLibrary(key);
  }

  setControllerId(sim.add_controller());
  sim.bind_controller(getControllerId(), 0);
  // On Alder Valley, stage drone 0 on the flat approach facing Gate 1 instead of
  // the ungraded origin pad.
  if (sceneId === 'alder' && gates?.[0]) {
    const pose = terrainStagePose(gates[0], sim, terrain);
    if (pose) {
      sim.set_drone_position(0, pose.x, pose.y, pose.z);
      sim.set_drone_yaw(0, pose.yaw_rad);
    }
  }

  // Weather & atmosphere layer (- panel / weather-cycle role): bolts onto the
  // scene the sun already lit, so the base sky is correct from the first frame.
  initWeather(renderer);

  // Procedural sky dome + render-quality panel (vis epic).
  skyDome = new SkyDome(renderer);
  const rqPanel = buildRenderQualityPanel();
  rqPanel.setOnChange((settings) => renderer.setRenderQuality(settings));
  // Wrap the panel in a real window-chrome window so it gets a titlebar, drag,
  // a close button, and is hidden by clean-feed mode (H) like every other panel.
  // (It used to be a bare position:fixed div on <body> — no chrome, not movable,
  // and it stayed on screen with the HUD hidden.)
  const rqEl = document.createElement('div');
  rqEl.id = 'render-quality-panel';
  rqEl.appendChild(rqPanel.el);
  registerWindow(rqEl, {
    id: 'render-quality-panel', title: 'Render quality', defaultBg: 'solid',
    defaultPos: { right: 8, top: 60 }, defaultSize: { width: 240 },
    persistOpen: true, startOpen: false, // eager-registered at boot; stay closed unless saved open
  });
  // Expose on window so the menu / Q key can open it (window.fpvRqPanel).
  window.fpvRqPanel = {
    toggle() { toggleWindow('render-quality-panel'); },
    el: rqEl,
  };

  // Render-quality PRESET panel (Low/Med/High + live FPS + auto-quality toggle).
  // This is the adaptive-perf subsystem. Until now it was never wired at boot:
  // the preset module shipped self-contained but main.js never registered its
  // panel or bridged a preset id to the renderer, so cycling presets (`;`) and
  // the FPS watcher changed only internal state — never the actual render. We
  // register the single apply hook FIRST so every change path (hotkey cycle,
  // auto-quality, panel clicks) routes a preset through to renderer.setRenderQuality.
  setPresetApplyHook((id) => applyPreset(id, renderer));
  // Restore the persisted auto-quality opt-in before building the panel so the
  // checkbox renders in the right state.
  loadAutoQualityPrefs();
  initRqPresetPanel();          // registers the 'rq-preset-panel' window
  syncAutoQualityCheckbox();
  // Apply the persisted preset once at boot so a reload reflects the saved choice
  // (and the default 'med' establishes a known render-quality baseline).
  const _bootPreset = loadPresetId();
  applyPreset(_bootPreset, renderer);
  setActivePresetId(_bootPreset);

  // Ghost replay ("race your ghost"): records the active drone's pose stream
  // and replays the best/last run as a translucent clone.
  ghost = new GhostController({
    now: () => loopState.flightMs,
    renderer,
    getActiveDroneId,
    getDroneName: () => getDroneConfig(getActiveDroneId())?.name || 'drone',
  });

  ghost.setCourseName(raceCourseName);

  // P8 rival ghost: imports a shared run blob and renders the magenta rival
  // ghost alongside the self-ghost. Driven via window.fpvRival (see below).
  rivalGhost = new RivalGhostController({
    now: () => loopState.flightMs,
    renderer,
    getActiveDroneId,
  });

  // Session replay: ring-buffer recorder + scrubber player.
  replayRecorder = createRecorder();
  replayPlayer = createPlayer(replayRecorder);
  replayPlayer.init({ renderer, loopState });
  initReplayPanel(replayRecorder, replayPlayer);

  // Freestyle Trickline mode (P11): scores rolls/flips/dives/low-passes during a
  // timed run, posts to the freestyle leaderboard, and offers one-button cine
  // capture of the run via the existing cine-director.
  freestyle = createFreestyleMode({
    onStart() {
      stopTraining();
      if (raceStart) _endRaceStart();
      race.reset();
      hideRaceGuidance();
      closeWindow('race-hud');
      courseViz.setVisible(false);
    },
    getScene: () => sceneId,
    getDroneName: () => getDroneConfig(getActiveDroneId())?.name || 'drone',
    groundAlt: (s) => (s?.position ? s.position.z - sim.sample_height(s.position.x, s.position.y) : 0),
    cineCtx: {
      renderer, replayPlayer, replayRecorder, loopState,
      getLabel: () => getDroneConfig(getActiveDroneId())?.name || 'freestyle',
    },
  });

  // Console/debug handles (HMR-safe, unlike importing the module twice).
  window.fpvSim = sim;
  window.fpvRenderer = renderer;
  window.fpvLoopState = loopState; // menu reads predictionHorizon for its live readout
  window.fpvGhost = ghost;
  window.fpvRace = race;
  window.fpvCourseViz = courseViz; // race-course guide overlay (toggleCourseViz action)
  // Active drone config getter — the course picker reads this to softly SUGGEST
  // (never force) the tiny-whoop course when a sub-100 mm class drone is flying.
  window.fpvActiveDrone = () => getDroneConfig(getActiveDroneId()) || null;
  window.fpvWeather = { initWeather, updateWeather };
  window.fpvReplay = { recorder: replayRecorder, player: replayPlayer };
  window.fpvFreestyle = freestyle; // menu/console: start/stop runs, capture

  // Free Flight Freestyle Flow detector + unobtrusive toggleable HUD pill
  // (quiet during active races, training drills, and timed Trickline runs).
  initFreestyleFlowHud();
  freestyleFlow = createFreestyleFlowDetector({
    groundHeightAt: (x, y) => (sim?.sample_height ? sim.sample_height(x, y) : 0),
    nearestObstacleDist: (pos) => minDistanceToColliders(pos, window.fpvShowcaseColliders || layout.colliders),
  });
  window.fpvFreestyleFlow = {
    toggle: toggleFreestyleFlow,
    isEnabled: isFreestyleFlowEnabled,
    reset: () => freestyleFlow.reset(),
    getState: (nowMs) => freestyleFlow.getState(nowMs ?? loopState.flightMs),
  };
  // P8 rival ghost API — wired to menu items via onClick (see menu-bar.js).
  // Also accessible from the console for ad-hoc ghost sharing.
  window.fpvRival = {
    /** Export the current best run as a shareable base64 blob (copies to clipboard). */
    shareMyRun() {
      const samples = ghost.bestRun() || ghost.lastRun();
      if (!samples || samples.length < 2) {
        flashBanner('rival-ghost', 'Share: no saved run yet — record one first');
        return null;
      }
      const blob = exportRunBlob(samples, ghost.courseName);
      if (!blob) {
        flashBanner('rival-ghost', 'Share: could not export run');
        return null;
      }
      // Try to copy to clipboard; fall back to console log (CORS/iframe contexts).
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(blob).then(
          () => flashBanner('rival-ghost', 'Run copied to clipboard — paste to share!'),
          () => {
            console.log('[FPV] Ghost blob (paste to share):', blob);
            flashBanner('rival-ghost', 'Clipboard blocked — blob logged to console');
          },
        );
      } else {
        console.log('[FPV] Ghost blob (paste to share):', blob);
        flashBanner('rival-ghost', 'Ghost blob logged to console — copy and share');
      }
      return blob;
    },

    /** Load a rival ghost blob. courseId is optional: if supplied, rejects blobs for other courses. */
    loadRivalGhost(blob, courseId) {
      return rivalGhost.loadRival(blob, courseId);
    },

    /** Load the bundled curated ghost for the current active course (if one exists). */
    loadCuratedGhost() {
      const courseId = ghost.courseName;
      const curated = getCuratedGhostForCourse(courseId);
      if (!curated) {
        flashBanner('rival-ghost', `No curated ghost for "${courseId}" — fly a course first`);
        return false;
      }
      return rivalGhost.loadRival(curated.blob, curated.courseId);
    },

    /** Stop and remove the rival ghost. */
    stopRival() {
      rivalGhost.stop();
    },

    /** Whether the rival ghost is currently active. */
    get playing() { return rivalGhost.playing; },
  };

  // Wire the stable fields of the hoisted action context now that renderer /
  // ghost / race are all initialized. `mapping` is written each frame in _tickInput.
  _actionCtx.renderer = renderer;
  _actionCtx.ghost = ghost;
  _actionCtx.race = race;

  // Input polling is decoupled from the render loop: ~250 Hz regardless of
  // monitor refresh. The Rust side latches frames at the configured RC link
  // rate, so feel no longer depends on rAF cadence.
  const inputPollId = setInterval(() => {
    sampleRcTimestamp();
    const input = readInput();
    // Race START arm-lock (B1): before the start tone the throttle is capped to
    // ARM_THROTTLE_CAP (~15%) so the armed craft can spin props on the pad but
    // can't lift off / jump the gun. Live racing (or free-fly) leaves it open.
    const rs = getActiveRaceStart();
    const throttle = rs ? Math.min(input.throttle, rs.throttleCap()) : input.throttle;
    sim.set_controller_input(
      getControllerId(),
      throttle,
      input.yaw,
      input.pitch,
      input.roll,
      isArmed(),
      input.aux1,
      input.aux2,
    );
  }, INPUT_POLL_MS);
  // Tear the poll down on HMR so a module re-run doesn't stack a second 250 Hz
  // loop writing into a stale `sim` (and leaking the old closure).
  if (import.meta.hot) {
    import.meta.hot.dispose(() => clearInterval(inputPollId));
  }

  initTelemetryChart();
  initOsd(); // goggles-style overlay canvas over the FPV view (Z to toggle)
  initTuneButton(); // floating in-flight Tune shortcut button inside #ui-overlay
  initSignalVfx(); // sync-loss blink overlay above WebGL canvas
  // Promote the always-on HUD readouts into draggable/resizable windows.
  initHudWindows(renderer);
  initRaceHud(); // create + register the race window so the menu can toggle it
  // Re-apply UI scale now that #menu-bar + #window-layer exist (the boot-time
  // initA11y() ran before they were built, so its zoom only reached #ui-overlay).
  initA11y();

  // --- Race loop epic wiring ---
  function stageDrone(aid, gate) {
    const pose = terrainStagePose(gate, sim, activeTerrain);
    stagingAltitude = pose?.z ?? spawnZ();
    sim.set_drone_position(aid, pose?.x ?? spawnX(aid), pose?.y ?? 0, stagingAltitude);
    if (pose) sim.set_drone_yaw(aid, pose.yaw_rad);
    return pose ?? { x: spawnX(aid), y: 0, z: stagingAltitude };
  }

  function resetAtLaunch(gate) {
    const id = getActiveDroneId();
    sim.reset_drone(id);
    setArmed(false);
    const origin = stageDrone(id, gate ?? (sceneId === 'alder' ? homeCourse.gates[0] : null));
    resetTelemetryChart();
    return origin;
  }

  let guideWasVisible = false;
  let lessonCamera = null;
  configureTraining({
    prepare(stage, useGuide) {
      if (raceStart) _endRaceStart();
      if (freestyle.isActive()) freestyle.stop();
      guideWasVisible = courseViz.visible;
      const gateDrill = stage.evalType === 'gate_pass';
      _drillRace = gateDrill ? new RaceTracker(race.gates, null, { separateStart: true }) : null;
      race.reset();
      hideRaceGuidance();
      closeWindow('race-hud');
      courseViz.setVisible(gateDrill);
      const origin = resetAtLaunch(gateDrill ? race.gates[0] : null);
      if (useGuide && !getActiveGamepad()) {
        setKeyboardLesson(true);
        lessonCamera = { id: getActiveDroneId(), angle: renderer.getCameraAngle() };
        renderer.setCameraAngle(10);
      }
      return placeDrill(stage, origin, (x, y) => sim.sample_height(x, y), race.gates.length);
    },
    stop() {
      setKeyboardLesson(false);
      if (lessonCamera && lessonCamera.id === getActiveDroneId()) renderer.setCameraAngle(lessonCamera.angle);
      lessonCamera = null;
      courseViz.setVisible(guideWasVisible);
      _drillRace = null;
      renderer.hideHoverTarget();
      renderer.hideWaypointMarkers();
      renderer.hideSpeedBurstIndicator();
    },
  });
  _actionCtx.reset = () => {
    if (getActiveTrainingSession()) retryTraining();
    else if (raceStart) window.fpvQuickRestartRace();
    else {
      race.reset();
      resetAtLaunch();
    }
  };

  // Shared arm-race helper: called by the picker AND by finish-screen Retry/Next.
  function _armRace(courseName, gates, modeConfig, tiers, theme, customWorld = null) {
    stopTraining();
    if (freestyle.isActive()) freestyle.stop();
    openWindow('race-hud');
    _applyWorldForRace(customWorld, gates?.[0]);
    raceCourseName = courseName;
    raceCourseTiers = tiers || null;
    raceCourseTheme = theme;
    raceModeConfig = modeConfig;
    // Spec class: read the picker's selection (set just before this call via the
    // UI selector). Falls back to deriving it from the active drone's prop diameter
    // when the picker wasn't shown (e.g. Retry from the finish screen).
    raceSpecClass = (() => {
      const fromPicker = getSelectedSpecClass();
      if (fromPicker && fromPicker !== 'All') return fromPicker;
      // Retry / Next path: derive from active drone when picker not re-opened.
      const config = getDroneConfig(getActiveDroneId());
      return classForDrone(config);
    })();
    const resolvedCategory = _resolveCategoryForCourse(courseName, modeConfig?.category);
    installCourse(gates, theme, { category: resolvedCategory });
    const virtualGates = areGatesVirtual(loadGateCollisionMode(), resolvedCategory);
    courseViz?.setVisible(true);
    // Re-seed the PB for THIS course × the current drone (records are per
    // course, so switching courses must not inherit/overwrite another's best).
    const best = loadBestLap(courseName, raceDroneName);
    race.bestLapMs = best ? best.bestLapMs : null;
    raceRecordKey = `${courseName}::${raceDroneName}`;
    // Load PB splits for the live sector delta HUD. Use the leaderboard (which
    // stores splits) rather than course-store (which only stores bestLapMs).
    if (!leaderboard) leaderboard = loadLeaderboard();
    const pbEntry = getPersonalBest(leaderboard, courseName, modeConfig.mode, raceDroneName);
    racePbSplits = (pbEntry && Array.isArray(pbEntry.splits) && pbEntry.splits.length > 0)
      ? pbEntry.splits.slice()
      : null;
    // FEAT-5 pursuit elimination: build the pace once at arm time from the PB
    // (or a synthetic fallback). Reset to null for non-elimination modes so the
    // per-gate elimination check is a no-op unless the mode is ELIMINATION.
    racePursuitPace = (modeConfig.mode === RaceMode.ELIMINATION)
      ? derivePace(pbEntry, gates ? gates.length : 0)
      : null;
    race.reset();
    raceFinished = false;
    raceGhostBuffer = null;
    resetRaceHud(); // zero throttle timestamps so first update renders immediately
    hideFinishScreen();
    // Tell the ghost controller which course we're on and auto-spawn any saved PB ghost.
    ghost.setCourseName(courseName);
    ghost.startBestIfAvailable();

    // Stage behind the first gate, disarmed until the pilot starts the hold.
    const aid = getActiveDroneId();
    try {
      sim.reset_drone(aid);
      setArmed(false);
      stageDrone(aid, gates?.[0]);
    } catch (e) {
      console.error('Race staging teleport failed:', e); // don't abort arm setup
    }
    raceStart = new RaceStart({ ruleset: modeConfig.ruleset });
    setActiveRaceStart(raceStart); // flight-actions canArm() + input-poll throttleCap()
    raceCountdown = null;          // superseded by RaceStart's staging→tone→live
    const penaltySuffix = modeConfig.ruleset === RaceRuleset.PLUS_5S ? ' (+5s)' : '';
    const modeLabels = {
      [RaceMode.TIME_TRIAL]:  `Time Trial${penaltySuffix}`,
      [RaceMode.N_LAPS]:      `${modeConfig.laps}-Lap Race${penaltySuffix}`,
      [RaceMode.GATE_RUSH]:   `Gate Rush${penaltySuffix}`,
      [RaceMode.ELIMINATION]: `Elimination${penaltySuffix}`, // FEAT-5
    };
    const gateSuffix = virtualGates ? ' · Virtual Gates' : ' · Solid Gates';
    setRaceModeLabel((modeLabels[modeConfig.mode] || modeConfig.mode) + gateSuffix);
  }

  // Expose course picker so menu-bar / keybindings can open it.
  window.fpvOpenCoursePicker = () => showCoursePicker(_armRace);
  if (query.has('courses')) window.fpvOpenCoursePicker();
  // Deep-link from Map Editor ("Send to Race"): ?customCourse=<name> loads the
  // saved custom map's terrain, placed solid objects, and gates automatically.
  const customCourseParam = query.get('customCourse');
  if (customCourseParam) {
    try {
      const saved = loadCourses(window.localStorage)[customCourseParam];
      if (saved) {
        const parsed = deserializeCourse(saved);
        _armRace(parsed.name, parsed.gates, createModeConfig(RaceMode.TIME_TRIAL), null, null, parsed.world || null);
      }
    } catch (e) {
      console.warn('Failed to auto-load customCourse:', e);
    }
  }

  // Expose arm-race so finish-screen buttons can re-arm without going through
  // the picker modal (used by Retry and Next-course affordances).
  window.fpvArmRace = _armRace;

  // Rewind to just before the last passed gate, facing the next gate.
  // Race progress (nextGate / splits / lapStartMs) is NOT reset — the pilot
  // simply gets a second pass at the section they just flew.
  // Called by: the 'rewindToGate' action in flight-actions.js (hotkey / TX
  // switch) and directly from verify-sim / the console.
  window.fpvRewindToGate = function rewindToGate() {
    if (!race) return;
    const target = race.rewindTarget();
    if (!target) {
      // No gate has been passed yet — nothing to rewind to.
      flashBanner('rewind-gate', 'No gate passed yet — fly through gate 0 first');
      return;
    }
    const aid = getActiveDroneId();
    try {
      // Teleport: reset velocity/orientation first, then place at the rewind pose.
      sim.reset_drone(aid);
      setArmed(false);
      // Z-clamp: never spawn below terrain/water surface (mirrors _armRace staging).
      const [rx, ry, rz] = target.position;
      const sz = Math.max(rz, Math.max(sim.sample_height(rx, ry), activeTerrain.water_level_m) + 0.05);
      sim.set_drone_position(aid, rx, ry, sz);
      // Face the drone toward the next gate.
      if (typeof sim.set_drone_yaw === 'function') {
        sim.set_drone_yaw(aid, target.yaw_rad);
      }
    } catch (e) {
      console.error('rewindToGate teleport failed:', e);
    }
  };

  // Quick-restart (Backspace): re-stage at the start line facing gate 0, zero
  // the lap timer, and return to Staging (arm-locked) — no menu navigation.
  // The pilot presses arm to begin the Armed phase (random hold + tone) exactly
  // as on the initial start. Only meaningful when an active race course is loaded;
  // in free-fly it falls back to a plain reset (no race course = no start line).
  //
  // Arm ordering is preserved: sim.arm_drone() fires BEFORE raceStart.armNow()
  // so a failed sim arm never leaves the phase advanced past Staging (stuck-arm).
  //
  // Used by the quickRestartRace action, menus and the console.
  window.fpvQuickRestartRace = function quickRestartRace() {
    if (!raceStart) return _actionCtx.reset();
    const aid = getActiveDroneId();
    try {
      sim.reset_drone(aid);  // zero velocity / orientation / disarm in physics
      setArmed(false);       // mirror disarm in JS state
    } catch (e) {
      console.error('quickRestartRace: reset_drone failed:', e);
      return; // can't safely continue if reset failed
    }

    try {
      stageDrone(aid, race?.gates?.[0]);
    } catch (e) {
      console.error('quickRestartRace: teleport failed:', e);
    }

    // Zero the lap timer and restart the start sequence.
    if (race) race.reset();
    raceFinished = false;
    hideFinishScreen();
    resetRaceHud(); // zero throttle timestamps so first update renders immediately

    // Re-create the RaceStart (fresh Staging state, no DQ carry-over).
    raceStart = new RaceStart({ ruleset: raceModeConfig.ruleset });
    setActiveRaceStart(raceStart);
    raceCountdown = null;

    flashBanner('quick-restart', 'Restarting — press ARM to stage');
  };

  const loadingEl = document.getElementById('loading');
  if (loadingEl) loadingEl.style.display = 'none';

  // First-ever visit: pop the onboarding guide once (localStorage flag); later
  // visits stay quiet (reopen via the 'tutorial' role / TX switch). Defer if
  // the course picker was explicitly requested via ?courses=1 so modals never stack.
  maybeShowFirstRun({ suppress: query.has('courses') });

  // --- Restore previously-open tool panels ----------------------------------
  // Each toggle panel saves its open/closed state via persistOpen: true. Panels
  // fall into two groups:
  //  • EAGER (minimap, replay-panel, the two render-quality windows, all HUD
  //    windows): registered during boot, so registerWindow() already restores
  //    their visibility from the saved `open` flag — they self-restore and must
  //    NOT be listed here (a toggle on an already-open window would close it).
  //  • LAZY (the rest): registered only on first open, so they can't self-restore
  //    at boot. For those we call the same wired action handler hotkeys/menu use,
  //    so each panel gets its real dependencies (sim, renderer, droneManagerCtx…).
  // Panels start closed, so one toggle call = open. Only fire for saved-open
  // state; each call is individually try/caught so one bad panel can't break boot.
  {
    const loopStateRef = loopState; // already defined above
    const bootCtx = { renderer, mapping: getControllerMapping(), loopState: loopStateRef, ghost, race };
    const panelRestoreMap = [
      ['tuning-panel',        'toggleTuning'],
      ['autotune-panel',      'toggleAutotune'],
      ['config-panel',        'toggleConfigurator'],
      ['drone-manager-panel', 'toggleDroneManager'],
      ['sun-panel',           'toggleSunPanel'],
      ['weather-panel',       'toggleWeatherPanel'],
      ['settings-panel',      'toggleSettings'],
      ['feature-flags-panel', 'toggleFeatureFlags'],
      ['blackbox-viewer',     'toggleBlackboxViewer'],
      ['step-response-view',  'toggleStepResponseView'],
      ['spectral-view',       'toggleSpectralView'],
      ['audio-mixer-panel',   'toggleAudioMixer'],
    ];
    for (const [winId, actionKey] of panelRestoreMap) {
      if (!wasPersistedOpen(winId)) continue;
      try {
        handleActions({ [actionKey]: true }, bootCtx);
      } catch (e) {
        console.warn(`[boot-restore] failed to reopen ${winId}:`, e);
      }
    }
  }

  lastTime = performance.now() / 1000;
  requestAnimationFrame(gameLoop);
}

// Surface a gamepad appearing/disappearing mid-session. input.js already
// falls back to keyboard and re-binds a remaining gamepad, so we only react to
// the edge: a controller we had is gone, or one came (back).
function updateControllerStatus(mapping) {
  const hasController = !!(mapping && getActiveGamepad());
  if (hasController === hadController) return;
  hadController = hasController;
  if (hasController) {
    clearBanner('gamepad-disconnect');
  } else {
    showBanner('gamepad-disconnect', 'Controller disconnected — keyboard active');
  }
}

// ─── Tick helpers ────────────────────────────────────────────────────────────
// runFrame is split into 5 focused sub-functions that close over the same
// module-scope vars (Phase B: structural clarity; Phase C will inject deps).

/**
 * _tickInput — Read gamepad + keyboard, update the controller panel, fire
 * action handlers, and return the merged action map for downstream ticks.
 * @param {Gamepad|null} gamepad
 * @param {object|null} mapping
 * @returns {{ mergedActions: object, gamepadActions: object }}
 */
function _tickInput(gamepad, mapping) {
  updateControllerStatus(mapping);

  if (mapping) {
    updateControllerPanel(gamepad, mapping);
  }
  const input = readInput();
  updateTuningRateLive(input);

  const actions = consumeJustPressed();

  let gamepadActions = {};
  if (gamepad && mapping) {
    gamepadActions = mapping.getButtonActions(gamepad);
  }

  // Still poll edges in dialogs so a held switch cannot fire on close.
  const mergedActions = flightDialogOpen() ? actions : { ...gamepadActions, ...actions };
  _actionCtx.throttle = input.throttle;
  // Perf: reuse the hoisted _actionCtx object; only update the per-frame field.
  _actionCtx.mapping = mapping;
  handleActions(mergedActions, _actionCtx);

  return { mergedActions, gamepadActions };
}

/**
 * _tickPhysics — Run the physics sub-step accumulator loop, compute the
 * trajectory prediction ribbon, and record the per-frame perf sample.
 * Writes `accumulator` (module-scope) as a side-effect.
 * @param {number} now  — rAF timestamp (ms)
 * @param {number} frameDt  — clamped frame delta (s)
 * @param {number} activeDroneId
 * @returns {{ stepsThisFrame: number }}
 */
function _tickPhysics(now, frameDt, activeDroneId) {
  const simStart = performance.now();
  let stepsThisFrame = 0;
  // Freeze the drone's sound + prop spin in lockstep with the physics clock.
  renderer.setPaused(loopState.paused);
  setKeyboardPaused(loopState.paused);
  setMotorAudioPaused(loopState.paused);
  setWindAudioPaused(loopState.paused);
  if (loopState.paused) {
    // Freeze the sim without banking time: otherwise unpausing would fast-
    // forward through the entire pause in one frame.
    accumulator = 0;
  } else {
    while (accumulator >= PHYSICS_DT && stepsThisFrame < MAX_STEPS_PER_FRAME) {
      sim.step(PHYSICS_DT);
      accumulator -= PHYSICS_DT;
      stepsThisFrame++;
    }
    // Hit the cap → the sim can't keep up; shed the leftover time instead of
    // banking it (which would feed the next frame even more work).
    if (stepsThisFrame >= MAX_STEPS_PER_FRAME) accumulator = 0;
  }
  // Predicted flight under held sticks, recomputed on a detached engine
  // clone (works while paused too — handy for inspecting a frozen moment).
  // Counted into the sim-load perf number on purpose. Long horizons cost
  // real CPU (20 s = 20k physics steps), so past 5 s recompute at ~30 Hz;
  // the FPV ribbon anchor still follows the camera every rendered frame.
  if (loopState.predict && loopState.predictionDurationMs > 0) {
    // Forward-sim lead + duration, then tell the renderer how many leading
    // samples to drop so the ribbon starts `lead` ms in front of the craft.
    const horizonS = (loopState.predictionLeadMs + loopState.predictionDurationMs) / 1000;
    const interval = horizonS > 5 ? 33 : 0;
    if (now - lastPredictionMs >= interval) {
      lastPredictionMs = now;
      renderer.setTrajectory(
        sim.predict_trajectory(activeDroneId, horizonS, PHYSICS_DT, PREDICTION_STRIDE),
        loopState.predictionLeadMs / PREDICTION_SAMPLE_MS,
      );
    }
  } else {
    renderer.setTrajectory(null);
  }
  _updateRacingLine(activeDroneId);
  recordFrame(now, stepsThisFrame, performance.now() - simStart);

  return { stepsThisFrame };
}

/**
 * Recompute + push the optimal racing line ONLY when it could have changed:
 * the overlay just toggled on (_racingLineDirty), the active drone changed
 * (different performance limits → different speed profile), or the course gates
 * changed. Otherwise the line is static, so we leave the renderer's ribbon as-is
 * (no per-frame work). Hidden when off or when there's no race course loaded.
 * @param {number} activeDroneId
 */
function _updateRacingLine(activeDroneId) {
  if (!loopState.racingLine) {
    // Coach is being turned off — tear down the ghost and clear the delta HUD.
    if (renderer.hasCoach()) renderer.removeCoachGhost();
    _coachLine = null;
    _coachOptimalMs = 0;
    _coachStartMs = null;
    return;
  }
  const gates = race && race.gates && race.gates.length >= 2 ? race.gates : null;
  const changed =
    loopState._racingLineDirty ||
    activeDroneId !== _racingLineDroneId ||
    gates !== _racingLineGates;
  if (!changed) return;
  loopState._racingLineDirty = false;
  _racingLineDroneId = activeDroneId;
  _racingLineGates = gates;
  if (!gates) {
    renderer.setRacingLine(null);
    if (renderer.hasCoach()) renderer.removeCoachGhost();
    _coachLine = null;
    _coachOptimalMs = 0;
    return;
  }
  const line = computeRacingLine(gates, getDroneConfig(activeDroneId), { closed: !race.separateStart });
  renderer.setRacingLine(line ? line.positions : null, line ? line.colors : null);

  // Coach ghost: spawn/replace the amber ghost and cache the speed profile.
  _coachLine = line || null;
  _coachOptimalMs = line ? computeOptimalLapMs(line) : 0;
  _coachStartMs = null; // reset lap clock — will sync on next lap start
  if (line) {
    renderer.addCoachGhost(activeDroneId);
  } else if (renderer.hasCoach()) {
    renderer.removeCoachGhost();
  }
}

/**
 * _tickRace — Lap timing, countdown gating, ghost buffering, finish-screen,
 * and race HUD / sector updates. Suppressed while a training drill is active.
 * @param {object|null} activeState — physics drone state
 * @param {object|null} activeConfig — drone config from getDroneConfig()
 * @param {number} now — rAF timestamp (ms)
 */
function _tickRace(activeState, activeConfig, now) {
  // Race / lap timing. Switching the active drone OR the course re-seeds the
  // best lap from that course × drone's record and clears the live run (physics
  // frame: x east, y north, z up). Suppressed while a training drill owns the
  // session: the world gates double as an always-on time-trial track, so without
  // this guard a gate-pass drill would silently drive lap scoring in the
  // background (spurious "lap complete" banners + world-track PB saves mid-drill).
  if (!race || !activeState || getActiveTrainingSession() || freestyle?.isActive()) return;

  const droneName = activeConfig?.name || null;
  raceDroneName = droneName;
  const recordKey = `${raceCourseName}::${droneName}`;
  if (recordKey !== raceRecordKey) {
    raceRecordKey = recordKey;
    const best = loadBestLap(raceCourseName, droneName);
    race.bestLapMs = best ? best.bestLapMs : null;
    // Re-seed PB splits for the new drone (each drone has its own leaderboard key).
    if (!leaderboard) leaderboard = loadLeaderboard();
    const pbEntry = getPersonalBest(leaderboard, raceCourseName, raceModeConfig.mode, droneName);
    racePbSplits = (pbEntry && Array.isArray(pbEntry.splits) && pbEntry.splits.length > 0)
      ? pbEntry.splits.slice()
      : null;
    race.reset();
  }

  // DNF: crash while a lap is live stops the run immediately.
  if (activeState.crashed && race.running && !race.isDnf && !raceFinished) {
    race.dnf();
    flashBanner('race-dnf', 'DNF — crashed');
    showFinishScreen({
      lapMs: null,
      isBest: false,
      deltaMs: null,
      mode: raceModeConfig.mode,
      lapCount: race.lapCount,
      leaderboard: [],
      dnf: true,
      dnfReason: 'DNF — crashed',
      // Course context so the DNF screen can offer "Retry this course" — the
      // most common thing a pilot wants after crashing. (Next-course stays
      // hidden on a DNF: you didn't finish it.)
      courseCtx: {
        courseName: raceCourseName,
        gates: race.gates ? race.gates.slice() : [],
        modeConfig: { ...raceModeConfig },
        tiers: raceCourseTiers,
        theme: raceCourseTheme,
        world: raceWorld,
      },
    }, () => {
      race.reset();
      raceFinished = false;
      _endRaceStart();
    });
    raceFinished = true;
  }

  // FEAT-5 pursuit elimination: check per-gate pace deficit whenever a lap is
  // live and the mode is ELIMINATION. The pace was built at arm time in _armRace.
  // This block fires every frame but is effectively free: checkPursuitElimination
  // bails early until snap.splits grows (i.e. at least one gate passed). When
  // the pilot falls behind pace by more than ELIM_MARGIN_MS at any passed gate
  // the run ends as a DNF mirroring the crash-DNF path above.
  if (racePursuitPace && race.running && !race.isDnf && !raceFinished) {
    const elimSnap = race.snapshot(now);
    const elim = checkPursuitElimination(elimSnap, racePursuitPace);
    if (elim) {
      race.dnf();
      flashBanner('race-dnf', elim.reason);
      showFinishScreen({
        lapMs: null,
        isBest: false,
        deltaMs: null,
        mode: raceModeConfig.mode,
        lapCount: race.lapCount,
        leaderboard: [],
        dnf: true,
        dnfReason: elim.reason,
        courseCtx: {
          courseName: raceCourseName,
          gates: race.gates ? race.gates.slice() : [],
          modeConfig: { ...raceModeConfig },
          tiers: raceCourseTiers,
          theme: raceCourseTheme,
          world: raceWorld,
        },
      }, () => {
        race.reset();
        raceFinished = false;
        _endRaceStart();
      });
      raceFinished = true;
    }
  }

  // --- Race START gating (B1): staging → armed/hold → tone → live ---
  // RaceStart owns the sequence. While not Live the track is closed: gate
  // detection is suspended and any lift-off / throttle-punch / gate-cross is a
  // jump-start. Lap timing begins on the first start/finish-gate crossing AFTER
  // the tone (RaceTracker, not the tone itself).
  let preTone = false;
  if (raceStart) {
    const ss = raceStart.tick(now);
    // Drive the existing DRL-style countdown HUD off the start phase.
    if (ss.phase === StartPhase.STAGING) {
      updateCountdownHud('staging', 0);
    } else if (ss.phase === StartPhase.ARMED) {
      // Holding for the tone: show the LED hold (remaining ms shrinking).
      updateCountdownHud('hold', ss.remaining);
    } else if (ss.phase === StartPhase.TONE) {
      updateCountdownHud('go', 0);
    } else {
      updateCountdownHud('racing', 0);
    }

    // Early-start detection while still pre-tone. The throttle cap is already
    // enforced in the input poll (the pilot physically cannot exceed it), so
    // lift-off altitude above the pad is the meaningful jump-start signal here.
    if (ss.preTone && activeState.position) {
      const altAbovePadM = activeState.position.z - (stagingAltitude ?? spawnZ());
      const off = raceStart.checkEarlyStart({ altAbovePadM, gateCrossed: false });
      if (off) {
        // takeWarning() below flashes the message once; here just handle DQ side-effects.
        if (off.dq) {
          // 2nd offense: DQ the heat. Disarm and stop the run.
          try { sim.disarm_drone(getActiveDroneId()); } catch (_) { /* drone gone */ }
          setArmed(false);
        }
      }
    }
    if (ss.phase !== StartPhase.LIVE) preTone = true;
  } else if (raceCountdown) {
    // Legacy path (kept for any code that still uses the bare CountdownTimer).
    const cdState = raceCountdown.tick(now);
    updateCountdownHud(cdState.phase, cdState.remaining);
    if (cdState.phase !== 'racing') preTone = true;
    else raceCountdown = null;
  } else {
    updateCountdownHud('racing', 0);
  }

  if (preTone) {
    // Surface a one-shot jump-start warning + the start phase on the HUD.
    if (raceStart) {
      const w = raceStart.takeWarning();
      if (w) flashBanner('race-jump', w);
    }
    updateRaceHud(race.snapshot(now), now, { timePenaltyMs: raceStart ? raceStart.timePenaltyMs : 0 });
    // Track is closed: no gate detection / lap timing until the tone.
    return;
  }

  // --- Ghost lap recording (for PB auto-ghost) ---
  if (!raceFinished) {
    const pose = poseFromState(activeState, now / 1000);
    if (race.running) {
      if (!raceGhostBuffer) raceGhostBuffer = newBuffer(now / 1000);
      appendSample(raceGhostBuffer, pose);
    } else {
      raceGhostBuffer = null; // reset if not yet started
    }
  }

  // Guard: skip gate detection when position is missing (pre-arm / mid-crash
  // frames). Feeding [0,0,0] could register a false gate pass at the origin.
  if (activeState.position) {
    const p = activeState.position;
    const event = race.update([p.x, p.y, p.z], now, raceStart ? raceStart.ruleset : undefined);
    // Turn-marker cut: crossed a flag/pylon on the wrong side — no credit.
    // Flash a brief cue so the pilot knows to come back and round it correctly.
    if (event.wrongSide) {
      flashBanner('wrong-side', 'WRONG SIDE — round the flag on the correct side!', 1500);
    }
    if (event.lapCompleted && !raceFinished) {
      // One normalized drone name across every record path. Previously
      // saveBestLap() got the raw (possibly empty) name while the leaderboard
      // keyed on `droneName || 'drone'`, so an empty name silently skipped the
      // per-drone PB while still landing in the leaderboard — the two stores
      // disagreed about identity for the same run.
      const dn = droneName || 'drone';
      if (event.isBest) saveBestLap(raceCourseName, dn, event.lapMs);
      flashLap(event.lapMs, event.isBest);

      // Wire ghost buffer to PB: auto-save the lap ghost on a new record.
      if (event.isBest && raceGhostBuffer && raceGhostBuffer.length >= 2) {
        const lapGhost = raceGhostBuffer.slice();
        lapGhost._t0 = raceGhostBuffer._t0;
        ghost.lastSavedRuns = {
          ...ghost.lastSavedRuns,
          best: {
            droneName: dn,
            duration: lapGhost[lapGhost.length - 1]?.t || 0,
            distance: 0,
            samples: lapGhost,
          },
        };
      }
      raceGhostBuffer = null; // reset for next lap

      // Check mode finish condition.
      const snap = race.snapshot(now);
      // Update live PB splits so the next lap's sector HUD compares against
      // the new best instead of the prior one. snap.lastSplits is the just-
      // completed lap (available immediately after race.update signals lapCompleted).
      if (event.isBest) racePbSplits = snap.lastSplits.slice();
      // Bundled time trials have a finish and medal targets. Saved
      // time trials and free practice remain unlimited.
      const finish = !!raceCourseTiers || checkRaceFinish(snap, raceModeConfig);
      if (finish) {
        raceFinished = true;
        if (!leaderboard) leaderboard = loadLeaderboard();
        // On a new PB, include a decimated ghost array in the leaderboard entry
        // so "race this ghost" can replay it later. Cap to keep localStorage sane.
        let ghostSamples;
        if (event.isBest && ghost.bestRun() && ghost.bestRun().length >= 2) {
          ghostSamples = decimateRun(ghost.bestRun(), LEADERBOARD_GHOST_MAX_SAMPLES);
        }

        // Snapshot the prior personal best BEFORE inserting this lap, otherwise
        // getPersonalBest() can return the entry we just added and deltaMs
        // collapses to ~0 (a lap compared against itself).
        const pbBefore = getPersonalBest(leaderboard, raceCourseName, raceModeConfig.mode, dn);
        const { added } = addLeaderboardEntry(leaderboard, {
          lapMs: event.lapMs,
          splits: snap.lastSplits.slice(),
          droneName: dn,
          courseName: raceCourseName,
          mode: raceModeConfig.mode,
          timestamp: Date.now(),
          specClass: raceSpecClass,  // FEAT-4: stamp chosen spec class for leaderboard filtering
          ...(ghostSamples ? { ghost: ghostSamples } : {}),
        });
        if (added) saveLeaderboard(leaderboard);
        // Record challenge course result in career profile
        if (raceCourseTiers) {
          if (!playerProfile) playerProfile = loadProfile();
          const profileChanged = recordCompletion(playerProfile, raceCourseName, raceCourseName, event.lapMs, raceCourseTiers);
          if (profileChanged) saveProfile(playerProfile);
        }
        // FEAT-4: fetch a wider set (10) then filter by spec class so the board
        // shows at most 3 entries from the same class as the active race class.
        const allTopEntries = getTopEntries(leaderboard, raceCourseName, raceModeConfig.mode, dn, 10);
        const topEntries = filterBySpecClass(allTopEntries, raceSpecClass).slice(0, 3);
        const deltaMs = (pbBefore && !event.isBest) ? event.lapMs - pbBefore.lapMs : null;

        // Snapshot the course context so finish-screen buttons can re-arm.
        const finishCourseCtx = {
          courseName: raceCourseName,
          gates: race.gates ? race.gates.slice() : [],
          modeConfig: { ...raceModeConfig },
          tiers: raceCourseTiers,
          theme: raceCourseTheme,
          world: raceWorld,
        };

        // Sector splits: pass current-lap splits vs PB splits so the finish
        // screen can show per-sector deltas. pbBefore.splits is the PB's
        // cumulative gate times; snap.lastSplits is this lap's cumulative
        // gate times. Both are available here; omit pb when no prior best.
        const finishSplits = (pbBefore && Array.isArray(pbBefore.splits) && pbBefore.splits.length > 0)
          ? { current: snap.lastSplits.slice(), pb: pbBefore.splits.slice() }
          : undefined;

        // Missed-gate +5s penalty: if the ruleset is '+5s' and the pilot crossed
        // the finish while skipping gates, apply the time penalty now (m5/m6).
        if (raceStart && event.missedGates > 0) {
          const penaltyAdded = raceStart.applyMissedGatePenalty(event.missedGates);
          if (penaltyAdded > 0) {
            flashBanner('race-penalty', `+${event.missedGates} gate${event.missedGates > 1 ? 's' : ''} missed — +${(penaltyAdded / 1000).toFixed(0)}s penalty`);
          }
        }

        // Jump-start penalty (B1): a 1st-offense early start deducts a lap from
        // the heat result (research §1.2 / R1). The lap clock / PB are honest
        // single-lap times; the penalty applies to the heat's scored lap count.
        const lapPenalty = raceStart ? raceStart.lapPenalty : 0;
        const scoredLaps = Math.max(0, snap.lapCount - lapPenalty);
        if (lapPenalty > 0) {
          flashBanner('race-penalty', `Jump-start penalty: -${lapPenalty} lap`);
        }

        // Total time penalty (missed-gate +5s) accrued this heat.
        const timePenaltyMs = raceStart ? raceStart.timePenaltyMs : 0;

        showFinishScreen({
          lapMs: event.lapMs,
          isBest: event.isBest,
          deltaMs,
          mode: raceModeConfig.mode,
          lapCount: scoredLaps,
          penaltyLaps: lapPenalty,
          timePenaltyMs,
          leaderboard: topEntries,
          specClass: raceSpecClass,  // FEAT-4: shown as a label in the leaderboard header
          tiers: raceCourseTiers,
          courseCtx: finishCourseCtx,
          splits: finishSplits,
        }, () => {
          raceFinished = false;
          race.reset();
          _endRaceStart();
        });
      }
    }
  } // end if (activeState.position) — race gate detection

  const snap = race.snapshot(now);
  const hudTimePenaltyMs = raceStart ? raceStart.timePenaltyMs : 0;
  // Off-screen next-gate chevron (P1): project the gate the pilot is chasing
  // onto the FPV camera so the HUD can park a direction arrow on the viewport
  // edge when the gate is behind/out of frame. Only while gate guidance is on.
  let nextGateChevron = null;
  if (courseViz && courseViz.visible && race && race.gates && race.gates.length) {
    const ng = race.gates[Math.min(snap.nextGate, race.gates.length - 1)];
    if (ng && ng.center) nextGateChevron = renderer.projectGateToScreen(ng.center);
  }
  const totalLaps = raceModeConfig && raceModeConfig.mode === RaceMode.N_LAPS ? raceModeConfig.laps : 0;
  const guidanceOn = !!(courseViz && courseViz.visible);
  updateRaceHud(snap, now, { timePenaltyMs: hudTimePenaltyMs, chevron: nextGateChevron, totalLaps, guidanceOn });
  // Sector display: compare current lap splits vs personal-best splits.
  // racePbSplits is loaded at course-arm time and updated on each new PB,
  // so the first lap after a PB reset gets an accurate reference immediately.
  const sectors = computeSectors(snap.splits, racePbSplits);
  updateSectorHud(sectors, now);

  // --- Racing-line coach ghost + lap delta (P1) ---
  // Drive the amber optimal-line ghost at the computed friction-circle speed
  // profile, and show the live lap delta vs the optimal lap estimate.
  if (loopState.racingLine && _coachLine && _coachOptimalMs > 0) {
    if (snap.running && !raceFinished) {
      // Sync ghost clock to this lap: anchor once when the lap starts (or when
      // the coach is toggled on mid-lap, so the ghost catches up correctly).
      if (_coachStartMs === null) {
        _coachStartMs = now - snap.currentMs;
      }
      const coachElapsedS = (now - _coachStartMs) / 1000;
      const pose = coachPoseAt(_coachLine, coachElapsedS);
      if (pose) renderer.updateCoachPose(pose);

      // Delta = current lap time vs optimal lap estimate. Positive = pilot is
      // over optimal pace (slower); negative = under optimal (faster). Using the
      // pace ratio projected against gate progress: at gate g of G, expected
      // optimal time to that gate = (g/G) * optimalMs. We read nextGate as the
      // NEXT gate to cross, so gates completed = nextGate (0-based). Guard g=0
      // to avoid a trivially negative delta at lap start.
      const gCompleted = snap.nextGate; // gates crossed so far this lap
      const gTotal = snap.gateCount;
      let coachDelta = null;
      if (gCompleted > 0 && gTotal > 0) {
        const optimalSoFar = (gCompleted / gTotal) * _coachOptimalMs;
        coachDelta = snap.currentMs - optimalSoFar;
      }
      updateCoachDelta(coachDelta, now);
    } else {
      // Not racing: ghost loops the optimal line continuously (always visible
      // when overlay is on so the pilot can study the ideal path).
      const loopElapsedS = (now / 1000) % (_coachOptimalMs / 1000);
      const pose = coachPoseAt(_coachLine, loopElapsedS);
      if (pose) renderer.updateCoachPose(pose);
      updateCoachDelta(null, now);
      _coachStartMs = null; // reset so the next lap re-syncs
    }
  } else {
    updateCoachDelta(null, now);
  }

  // === P12 ghost-delta hook ===
  // Drive the live +/- ghost-delta ticker each frame during a live race.
  // Reads the active ghost's sample array (ghost.playRun) at the pilot's
  // current world position to compute a signed time gap: positive = BEHIND
  // the ghost (red "+"), negative = AHEAD (green "−"). Hidden when no ghost
  // is loaded/playing or when the race is not actively running.
  //
  // Ghost access: ghost.playing + ghost.playRun (set in GhostController
  // when playback is active — either via togglePlayback() or loadGhost()).
  // Elapsed time: snap.currentMs is the live lap clock from RaceTracker.snapshot().
  // Position: activeState.position from the physics drone state (physics frame).
  if (ghost && ghost.playing && ghost.playRun && snap.running && activeState && activeState.position) {
    const ghostDeltaMs = computeGhostDeltaMs(
      ghost.playRun,
      activeState.position,          // {x, y, z} in physics frame
      snap.currentMs / 1000,         // pilot's lap elapsed (seconds)
    );
    updateGhostDelta(ghostDeltaMs, now);
  } else {
    updateGhostDelta(null, now);
  }
  // === end P12 ===

  // === P8 rival-gap hook ===
  // Drive the magenta rival ghost mesh each frame and update the RIVAL HUD row.
  // Reads rivalGhost.playRun (set when the pilot loads a shared blob) at the
  // pilot's current world position to compute a signed time gap identical in
  // sign convention to P12's ghost-delta. Uses its OWN HUD row ('race-hud-rival-gap')
  // and its OWN renderer slot (renderer.addRivalGhost / updateRivalPose) so it
  // is fully additive and never touches P12's row or the PB ghost slot.
  if (rivalGhost && rivalGhost.playing && rivalGhost.playRun) {
    // Advance the rival ghost mesh along its recorded path (looping).
    rivalGhost.onFrame(now);
    // HUD rival-gap: only show during an active race lap so the pilot gets a
    // meaningful time reference (not while staging / between laps).
    if (snap && snap.running && activeState && activeState.position) {
      const rivalGapMs = computeRivalGapMs(
        rivalGhost.playRun,
        activeState.position,     // {x, y, z} physics frame
        snap.currentMs / 1000,    // pilot's lap elapsed (seconds)
      );
      updateRivalGap(rivalGapMs, now);
    } else {
      updateRivalGap(null, now);
    }
  } else {
    updateRivalGap(null, now);
  }
  // === end P8 ===
}

/**
 * _tickTraining — Update the active training drill: gate-pass detection,
 * 3-D drill markers (hover box / waypoints / speed-burst ring), state
 * augmentation, and the evaluator callback. Returns the gate-pass count for
 * the current frame so the caller can propagate it into the training state.
 * @param {object|null} activeState — physics drone state
 * @param {number} frameDt — clamped frame delta (s)
 * @param {number} now — rAF timestamp (ms)
 * @returns {{ drillGatePassThisFrame: number }}
 */
function _tickTraining(activeState, frameDt, now) {
  // --- Training mode update (hook region: additive, minimal) ----------------
  // Tick the active drill each frame if one is running. Passes the active drone
  // state (physics frame: z = altitude). On pass, save best completion time.
  // On fail, let the overlay handle retry/quit — no extra work here.
  let _drillGatePassThisFrame = 0;
  if (!activeState || !getActiveTrainingSession()) return { drillGatePassThisFrame: _drillGatePassThisFrame };

  const frameDtMs = frameDt * 1000;
  const _session = getActiveTrainingSession();
  const _drillType = _session.stage.evalType;
  const pos = activeState.position;
  if (_session.isDone || !pos) return { drillGatePassThisFrame: 0 };
  const heightAboveGround = pos.z - sim.sample_height(pos.x, pos.y);
  if (_drillRace && activeState.armed) {
    const event = _drillRace.update([pos.x, pos.y, pos.z], now);
    if (event.passedGate !== null) _drillGatePassThisFrame = 1;
  }
  const box = _session.stage.params.box;
  if (box) {
    renderer.showHoverTarget(box.cx, box.cy, box.cz, box.hx, box.hy, box.hz);
    renderer.hideWaypointMarkers();
    renderer.hideSpeedBurstIndicator();
  } else if (_session && _drillType === 'waypoint_run') {
    // WAYPOINT_RUN: show a sphere at each waypoint; highlight the next target.
    renderer.hideHoverTarget();
    renderer.hideSpeedBurstIndicator();
    const _waypoints = getWaypointPositions(_session);
    const _nextIdx = getActiveWaypointIndex(_session);
    const _captureR = getWaypointCaptureRadius(_session);
    if (_waypoints.length > 0) {
      renderer.showWaypointMarkers(_waypoints, _nextIdx, _captureR);
    }
  } else if (_session && _drillType === 'speed_burst') {
    // SPEED_BURST: show a direction ring ahead of the drone so the pilot has
    // a visual cue to chase.  No fixed target position exists for this drill;
    // the ring tracks velocity direction in real-time.
    renderer.hideHoverTarget();
    renderer.hideWaypointMarkers();
    const _vel = activeState.linear_velocity;
    const _drillInBurst = isInSpeedBurst(_session, speedMag(_vel));
    // Derive forward direction from velocity; fall back to +y (world north).
    const _forward = (_vel && (Math.abs(_vel.x) + Math.abs(_vel.y) + Math.abs(_vel.z)) > 0.5)
      ? _vel
      : null;
    renderer.showSpeedBurstIndicator(activeState.position, _forward, _drillInBurst);
  } else {
    // No drill or drill type without a dedicated marker — ensure all markers hidden.
    renderer.hideHoverTarget();
    renderer.hideWaypointMarkers();
    renderer.hideSpeedBurstIndicator();
  }
  // Augment state for drill evaluators (gate-pass count + airspeed + hover
  // on-target are not on the raw physics state).
  const drillAirspeedMs = speedMag(activeState.linear_velocity);
  const trainingState = {
    ...activeState,
    gatesPassedThisFrame: _drillGatePassThisFrame,
    airspeedMs: drillAirspeedMs,
    heightAboveGround,
    keyboard: !getActiveGamepad(),
    onTarget: onHoverTarget(activeState, box, heightAboveGround),
    // yaw_spin drill: angular velocity z-axis is yaw (vertical axis in this sim).
    // Guard against angular_velocity missing (pre-arm / replay frames).
    yawRateDegSec: activeState.angular_velocity
      ? radToDeg(activeState.angular_velocity.z)
      : 0,
  };
  updateTraining(
    trainingState,
    frameDtMs,
    // onPass — save drill best time + career profile
    (session) => {
      const elapsedMs = session.progress.elapsedMs;
      saveDrillBest(session.stage.id, elapsedMs);
      renderer.hideHoverTarget();
      renderer.hideWaypointMarkers();
      renderer.hideSpeedBurstIndicator();
      // Record in career profile
      if (!playerProfile) playerProfile = loadProfile();
      const changed = recordCompletion(playerProfile, session.stage.id, session.stage.title, elapsedMs, session.stage.tiers);
      if (changed) saveProfile(playerProfile);
    },
    // onFail — banner only; overlay shows the retry card
    () => {
      renderer.hideHoverTarget();
      renderer.hideWaypointMarkers();
      renderer.hideSpeedBurstIndicator();
    },
  );

  return { drillGatePassThisFrame: _drillGatePassThisFrame };
}

/**
 * _tickRender — UI readouts, telemetry, Doppler + motor/ambient/wind audio,
 * OSD, signal VFX, weather, sky dome, replay panel, and the final WebGL
 * render + minimap draw call.
 * @param {object|null} activeState — physics drone state
 * @param {object|null} activeConfig — drone config
 * @param {number} activeDroneId
 * @param {number[]} droneIds — all live drone ids
 * @param {number} stepsThisFrame — physics steps run this frame
 * @param {number} frameDt — clamped frame delta (s)
 * @param {number} now — rAF timestamp (ms)
 */
function _tickRender(activeState, activeConfig, activeDroneId, droneIds, stepsThisFrame, frameDt, now) {
  updateUI(
    activeState,
    activeConfig?.name || 'Unknown',
    renderer.getCameraMode(),
    isArmed(),
    Math.round(renderer.getCameraAngle()),
    getPerf(),
    isMotorAudioEnabled(),
    loopState.paused,
    loopState.predict
      ? { leadMs: loopState.predictionLeadMs, durationMs: loopState.predictionDurationMs }
      : null,
  );
  updateTelemetryChart(activeState, activeConfig, now);
  // Doppler on the ACTIVE drone's own motor audio. In fpv/spv the listener rides
  // the drone (getListenerPositionPhysics → null) so there's no self-Doppler; in
  // the spectator views (global/cine) a flyby past the static camera produces a
  // real pitch shift. Exaggerated ~2.4× so a pass is clearly audible (the true
  // ~5% shift at model speeds is too subtle). Previously the active drone never
  // got a factor at all — it was hard-coded to 1.0, so flybys had no Doppler.
  let activeDoppler = getDopplerFactor(activeDroneId);
  if (activeState) {
    const listener = renderer.getListenerPositionPhysics();
    // Guard: skip Doppler computation when position or velocity is missing
    // (pre-arm / mid-crash frames). dopplerFactor() returns 1 for null args but
    // explicit guard here prevents passing undefined into the helper unintentionally.
    if (listener && activeState.position && activeState.linear_velocity) {
      // FLYBY_DOPPLER_DRAMA is the `exaggeration` (5th) arg, NOT listenerVel (4th):
      // the listener (camera) is treated as stationary, and the 2.4× factor scales
      // the radial-velocity term so flybys read dramatically. Previously passed as
      // the 4th arg, where it landed in listenerVel (a vector slot) — `(2.4)?.x`
      // resolved to undefined→0, so exaggeration silently stayed at its default 1
      // and the documented ~2.4× drama never applied.
      activeDoppler = dopplerFactor(listener, activeState.position, activeState.linear_velocity, null, FLYBY_DOPPLER_DRAMA);
    }
  }
  updateMotorAudio(activeState, activeConfig, activeDoppler);
  updateAmbientAudio(activeState); // island soundscape rides airspeed/altitude
  // Wind-rush & mic-buffeting audio: close-mic airflow + weather gusts + vertical propwash.
  if (activeState) {
    const lv = activeState.linear_velocity;
    const airspeedMs = speedMag(lv);
    const vz = lv?.z ?? 0;
    const vh = Math.hypot(lv?.x ?? 0, lv?.y ?? 0);
    const propwash = vz < -3.0 && vh < 1.5 * Math.abs(vz) ? Math.min(1, (-vz - 3.0) / 5.0) : 0;
    updateWindAudio(airspeedMs, getWeatherWindSpeed(), propwash);
  }
  // Doppler: pitch factors for non-active drones. motor-audio only voices the
  // ACTIVE drone today, so nothing consumes these — skip the per-frame wasm
  // state reads + math until other-drone voices exist. To wire it up, flip
  // OTHER_DRONE_AUDIO_WIRED and have each voice scale frequency by
  // getDopplerFactor(id). The math (now relative-velocity correct) is ready.
  if (OTHER_DRONE_AUDIO_WIRED && activeState && droneIds.length > 1) {
    const otherStates = droneIds
      .filter((id) => id !== activeDroneId)
      .map((id) => ({ id, state: sim.get_drone_state(id) }));
    computeDopplerFactors(activeState, otherStates).forEach((factor, id) => {
      setDopplerFactor(id, factor);
    });
  }
  const linkSignal = renderer._signalSmoother?.value ?? 1;
  updateOsd(activeState, activeConfig, isArmed(), renderer.getCameraMode(), linkSignal, now, _actionCtx.throttle);
  updateTuneButton(); // sync active-state CSS class with autotune-panel open state
  updateSignalVfx(linkSignal, renderer.getCameraMode(), frameDt);
  updateWeather(frameDt); // animate rain + keep weather glued to the moving sun
  // Sky dome: update uniforms from scene state (fog/background) + renderer sun.
  // Weather state is read from window.fpvWeatherState if available (set by
  // weather.js's per-frame tick above via the shared module state snapshot).
  if (skyDome) skyDome.update(window.fpvWeatherState ?? null, frameDt);
  updateReplayPanel();    // keep scrubber + time readout in sync

  // Race-course visualization: floating gate numbers, next-gate highlight, and
  // a direction arrow. No-op while hidden. Driven by the live race tracker's
  // next-gate pointer so the highlight/arrow advance as the pilot progresses;
  // heavy re-skin only fires on a pointer change (see RaceCourseViz.update).
  if (courseViz && courseViz.visible) {
    const dronePosThree = activeState?.position
      ? { x: activeState.position.x, y: activeState.position.z, z: -activeState.position.y }
      : null;
    courseViz.update(_drillRace?.nextGate ?? race?.nextGate ?? 0, now, dronePosThree);
  }

  renderer.render();
  renderer.renderDebug();
  // Corner radar overlay (no-op while toggled off): centers on the active
  // drone and plots the other craft, gates, pad, and the island shore.
  drawMinimap(sim, activeDroneId, minimapGates, minimapPad, minimapPois, minimapLakes, minimapRiver);
}

// ─── runFrame coordinator ─────────────────────────────────────────────────────

function runFrame(wallMs) {
  const currentTime = wallMs / 1000;
  let frameDt = currentTime - lastTime;
  lastTime = currentTime;

  // Tear down the drill tracker whenever no drill is running so the next drill
  // starts its gate count fresh.
  if (!getActiveTrainingSession()) {
    _drillRace = null;
    renderer.hideHoverTarget();
    renderer.hideWaypointMarkers();
    renderer.hideSpeedBurstIndicator();
  }

  if (frameDt > MAX_FRAME_DT) frameDt = MAX_FRAME_DT;
  accumulator += frameDt;

  // 1. Input: read gamepad + keyboard, dispatch actions.
  const gamepad = getActiveGamepad();
  const mapping = getControllerMapping();
  _tickInput(gamepad, mapping);

  // 2. Physics: sub-step accumulator loop + trajectory prediction.
  const activeDroneId = getActiveDroneId();
  const { stepsThisFrame } = _tickPhysics(wallMs, frameDt, activeDroneId);
  // Races, drills, ghost poses and scores all follow the same stepped time.
  // Replay can run while the physics is paused, so it keeps the render delta.
  const replayDt = frameDt;
  frameDt = stepsThisFrame * PHYSICS_DT;
  loopState.flightMs += stepsThisFrame * (PHYSICS_DT * 1000);
  const now = loopState.flightMs;

  // Update all drone mesh poses from the stepped physics state.
  // Perf: capture state + config for the active drone during this loop to avoid
  // a second sim.get_drone_state(activeDroneId) + getDroneConfig(activeDroneId)
  // call below (was: 2 WASM cross-boundary reads + 2 JS map lookups per frame
  // for the same data; now: 1 each, shared across all downstream tick functions).
  renderer.setActiveDrone(activeDroneId);

  const droneIds = sim.list_drones();
  let activeState = null;
  let activeConfig = null;
  for (const id of droneIds) {
    const state = sim.get_drone_state(id);
    const config = getDroneConfig(id);
    renderer.updateDrone(id, state, config);
    if (id === activeDroneId) {
      activeState = state;
      activeConfig = config;
    }
  }

  // No-crash mode (the "Crashes" toggle, DEFAULT OFF): suppress the crash
  // CONSEQUENCES while leaving physics — including battery drain — untouched.
  // We do NOT use Rust god_mode here: god_mode freezes battery state-of-charge
  // (lib.rs:286) and the battery OSD is a live feature in normal flight. Instead
  // we zero the per-frame `crashed` snapshot flag (gating EVERY downstream
  // consumer in one place: DNF, training-fail, the "*** CRASH ***" overlay, the
  // crash VFX, the UI label, the replay recorder, freestyle scoring) and re-arm
  // the FC if it self-disarmed on this frame's impact, so flight just continues.
  // The craft is not teleported/zeroed on crash, so re-arming resumes from the
  // current pose + velocity. When the user opts IN, none of this runs and the
  // existing crash system behaves exactly as before.
  if (areCrashesSuppressed() && activeState) {
    const rawCrashedThisFrame = !!activeState.crashed;
    if (rawCrashedThisFrame) {
      // The FC disarms itself on impact (engine: crashed=true → armed=false).
      // If the pilot intended to be flying (UI still armed), re-arm so the craft
      // keeps flying. arm() also clears `crashed` for the next frame.
      if (isArmed() && !activeState.armed) {
        try { sim.arm_drone(activeDroneId); } catch { /* drone gone — ignore */ }
        // Keep this frame's snapshot consistent with the re-arm so the
        // UI/disarm-sync below doesn't mark the craft disarmed.
        activeState.armed = true;
      }
      // Hide the crash from every downstream consumer this frame.
      activeState.crashed = false;
    }
  }

  // setFpvCameraConfig uses activeConfig captured above (avoids getDroneConfig re-call).
  renderer.setFpvCameraConfig(activeConfig?.camera);

  if (mapping) {
    const mappedAngle = mapping.getCameraAngle();
    if (lastMappedCameraAngle === null) lastMappedCameraAngle = mappedAngle;
    if (mappedAngle !== lastMappedCameraAngle) {
      lastMappedCameraAngle = mappedAngle;
      renderer.setCameraAngle(mappedAngle);
    }
  }

  // activeState / activeConfig were captured in the drone loop above.
  if (activeState && activeConfig) {
    renderer.updateDebugView(activeState, activeConfig);
  }

  // The FC disarms itself on a crash; keep the UI flag in sync and flash.
  if (activeState) {
    if (isArmed() && !activeState.armed) {
      setArmed(false);
      _firstFlightTriggered = false; // reset so next arm→fly attempt can trigger
    }
    if (!isArmed() && activeState.armed) {
      // Just became armed: first-arm tip only.
      // first_flight fires below once the drone clears 0.5 m altitude.
      triggerTipsEvent('first_arm');
    }
    if (activeState.crashed && !getWasCrashed()) {
      flashCrash();
      triggerTipsEvent('first_crash');
      const v = activeState.linear_velocity || { x: 0, y: 0, z: 0 };
      const crashSpeed = speedMag(v);
      triggerImpact(crashSpeed);
      // VFX: smoke/spark burst at crash site (physics → Three.js coords)
      const pos = activeState.position || { x: 0, y: 0, z: 0 };
      spawnCrashBurst({ x: pos.x, y: pos.z, z: -pos.y }, crashSpeed);
    }
    setWasCrashed(activeState.crashed);

    // Fire first_flight coachmarks on the first frame the armed drone clears
    // 0.5 m altitude (physics frame: z is the vertical axis). This defers the
    // tip until the pilot has actually taken off, avoiding a false trigger for
    // pilots who arm-then-immediately-disarm or whose throttle doesn't leave
    // the ground. The seenIds set in tips.js ensures each coachmark only shows
    // once across the full session even if _firstFlightTriggered were reset.
    if (
      !_firstFlightTriggered && !raceStart && !getActiveTrainingSession() && !freestyle?.isActive() &&
      activeState.armed &&
      activeState.position &&
      activeState.position.z - sim.sample_height(activeState.position.x, activeState.position.y) > 0.5
    ) {
      triggerTipsEvent('first_flight');
      _firstFlightTriggered = true;
    }
  }

  // Feed the ghost recorder + advance any active replay (cheap when idle).
  if (stepsThisFrame && ghost && activeState) {
    ghost.onActiveState(activeState, now);
  }

  // Session replay: sample live state into the ring buffer; advance the player.
  if (stepsThisFrame && activeState && replayRecorder && !replayPlayer.isActive()) {
    replayRecorder.sample(activeState, now);
  }
  if (replayPlayer && replayPlayer.isActive()) {
    replayPlayer.setTarget(activeDroneId, getDroneConfig(activeDroneId));
    replayPlayer.update(wallMs, replayDt);
  }

  // Freestyle Trickline: tick the trick scorer + callouts when a run is live.
  if (stepsThisFrame && freestyle && activeState) freestyle.update(activeState, frameDt, now);

  // Passive Free Flight Freestyle Flow detector + unobtrusive HUD pill.
  if (freestyleFlow && activeState) {
    const showFlow = shouldShowFreestyleFlow({
      enabled: isFreestyleFlowEnabled(),
      raceActive: !!(raceStart || race?.running),
      trainingActive: !!getActiveTrainingSession(),
      tricklineActive: !!freestyle?.isActive?.(),
    });
    if (showFlow) {
      if (stepsThisFrame) freestyleFlow.update(activeState, frameDt, now);
      updateFreestyleFlowHud(freestyleFlow.getState(now), { visible: true });
    } else {
      updateFreestyleFlowHud(null, { visible: false });
    }
  }

  // 3. Race: lap timing, countdown, leaderboard, finish-screen.
  if (stepsThisFrame) _tickRace(activeState, activeConfig, now);

  // 4. Training: drill eval, HUD, 3-D markers.
  if (stepsThisFrame) _tickTraining(activeState, frameDt, now);

  // 5. Render: UI readouts, audio, OSD, sky, minimap, final draw calls.
  _tickRender(activeState, activeConfig, activeDroneId, droneIds, stepsThisFrame, frameDt, now);
}

// Guard the loop body so a Rust panic (RuntimeError: unreachable) or any
// other throw stops the loop ONCE and shows a visible overlay, instead of
// throwing 60x/second into the console. We guard at the loop level rather
// than wrapping every wasm call. After a fatal error the loop is not
// rescheduled, so the console isn't spammed.
function gameLoop(now) {
  if (isFatalErrorShown()) return;
  try {
    runFrame(now);
  } catch (e) {
    showFatalError('Physics engine crashed — reload', e);
    return; // stop the loop; do not reschedule
  }
  requestAnimationFrame(gameLoop);
}

main().catch((e) => {
  showFatalError('Failed to start the simulator', e);
});
