import { airStartThrottle } from './air-start.js';
import { setRuntime, getRuntime } from './app-runtime.js';
import { runStorageMigrations, installGlobalErrorCapture } from './release-ops.js';
import { initWasm } from './wasm-bridge.js';
import {
  initInput, readInput, consumeJustPressed, getControllerMapping,
  getActiveGamepad, sampleRcTimestamp, flightDialogOpen, setKeyboardPaused,
  setKeyboardLesson, setKeyboardLaunchTarget, resetKeyboardFlight,
} from './input.js';
import { updateControllerPanel } from './controller-mapping.js';
import { updateTuningRateLive } from './tuning-panel.js';
import { Renderer } from './renderer.js';
import { updateUI, initHudWindows } from './ui.js';
import { initTelemetryChart, updateTelemetryChart, resetTelemetryChart } from './telemetry-chart.js';
import { emitUiRefresh } from './ui-bus.js';
import { playRaceTone, followMotorMix, isMotorAudioEnabled, updateMotorAudio, setMotorAudioPaused } from './motor-audio.js';
import {
  initDroneState, getActiveDroneId, isArmed, setArmed, getControllerId,
  setControllerId, getDroneConfig, getWasCrashed, setWasCrashed,
  flightChoices, prepareFlightDrone, saveFlightRoster, takeFlightRoster,
  addDroneFromLibrary, addDroneFromJson, spawnX, spawnZ, selectDrone,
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
import { initOsd, updateOsd, isOsdEnabled } from './osd.js';
import { areCrashesSuppressed } from './crash-mode.js';
import { initMinimap, drawMinimap, setRadarTerrain } from './minimap.js';
import {
  GhostController,
  exportRunBlob, RivalGhostController,
} from './ghost.js';
import { getCuratedGhostForCourse } from './curated-ghosts.js';
import { initHelpOverlay } from './help-overlay.js';
import { flightUrl, configureFlightMenu, isFlightMenuOpen, openFlightMenu, readLaunch } from './flight-menu.js';
import './flight-menu.css';
import { initUiMode, isGameMode, onUiModeChange } from './ui-mode.js';
import { initGameModeHud, updateGameModeHud } from './game-mode-hud.js';
import './game-mode.css';
import { openControllerDiagramModal } from './controller-diagram.js';
import './controller-diagram.css';
import { MicroTerrainSystem } from './micro-terrain.js';
import { TruckController } from './truck-controller.js';
import { setTruckAudioPaused } from './truck-audio.js';
import './truck-hud.css';
import { isPhotoMode } from './photo-mode.js';
import { showCampaignScreen, configureCampaign, startCampaignStage, campaignResult } from './campaign-screen.js';
import { campaignProgress } from './campaign.js';
import { maybeShowFirstRun } from './tutorial.js';
import { initWeather, updateWeather, getWeatherWindSpeed } from './weather.js';
import { SkyDome, buildRenderQualityPanel } from './sky.js';
import {
  initRqPresetPanel, setPresetApplyHook, applyPreset,
  loadPresetId, setActivePresetId, loadAutoQualityPrefs, syncAutoQualityCheckbox,
} from './render-quality.js';
import { initGateEditor, loadCourses, deserializeCourse } from './gate-editor.js';
import { buildCustomWorldLayout, raceTerrain } from './custom-world.js';
import { RaceTrace } from './race-trace.js';
import { RaceTracker } from './race.js';
import { sectorPlan, SectorPractice } from './sector-practice.js';
import { SectorView } from './sector-practice-view.js';
import './sector-practice.css';
import { sceneFromQuery, venueTerrain } from './venue.js';
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';
import { gateShape, isTurnMarker } from './gate-types.js';
import { loadGateCollisionMode, saveGateCollisionMode, areGatesVirtual } from './gate-collision-mode.js';
import {
  RaceStart, StartPhase, setActiveRaceStart, getActiveRaceStart,
  RaceRuleset, terrainStagePose,
} from './race-start.js';
import { RaceCourseViz } from './race-course-viz.js';
import { computeRacingLine, computeOptimalLapMs, coachPoseAt } from './racing-line.js';
import { loadBestLap, saveBestLap } from './course-store.js';
import {
  updateRaceHud, flashLap, initRaceHud, resetRaceHud,
  updateCountdownHud, setRaceModeLabel, updateSectorHud, hideRaceGuidance, updateGateChevron,
  updateCoachDelta,
  computeGhostDeltaMs, updateGhostDelta,
  computeRivalGapMs, updateRivalGap,
} from './race-hud.js';
import { updateAmbientAudio } from './ambient-audio.js';
import { updateWindAudio, setWindAudioPaused, followWindMix } from './wind-audio.js';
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
  RaceMode, createModeConfig,
  checkRaceFinish, computeSectors, leaderboardMode,
} from './race-modes.js';
// FEAT-5 pursuit elimination
import { checkPursuitElimination, derivePace } from './pursuit.js';
import {
  loadLeaderboard, saveLeaderboard,
  getTopEntries, getPersonalBest,
} from './leaderboard.js';
import { scoreRace, recordRace } from './race-results.js';
import { showFinishScreen, hideFinishScreen } from './finish-screen.js';
import { showCoursePicker } from './course-picker.js';
import { classForDrone } from './spec-class.js';
import {
  bestGhostEntry, courseStandings, loadAlderCourse, challengeParams, readChallenge, CHALLENGE_PARAMS,
} from './course-catalog.js';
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
import { lineForVenue, FreestyleLineSession, LinePlayback } from './freestyle-lines.js';
import { FreestyleLineView } from './freestyle-line-view.js';
import './freestyle-line.css';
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
import { getActiveTrainingSession, startTraining, configureTraining, retryTraining, updateTraining, stopTraining, saveDrillBest } from './training.js';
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
let practice = null;
let practiceView = null;
let freestyleLine = null;
let freestyleLineView = null;
let linePlayback = null;
let linePrevCamera = null;
let lineGhostStarted = false;
let homeCourse;
let raceWorld = null;
let restoreHomeWorld;
let activeCourseGates = [];
let activeCourseTheme = undefined;
let activeCourseCategory = 'freefly';
let microTerrain = null;
let truckCtrl = null;
let truckTailgateHome = false;
let droneRidingTailgate = false;
let droneRthToTruck = null; // { phase, startPos, targetPose, t, prevCam } while returning to land on truck tailgate
let enterTruckCabNow = () => {};

function _resolveCategoryForCourse(courseName, explicitCategory) {
  if (explicitCategory) return explicitCategory;
  const match = BUNDLED_CHALLENGES.find(c => c.course?.name === courseName);
  return match?.category || 'freefly';
}

function refreshCourseGates() {
  const gates = activeCourseGates;
  const virtual = areGatesVirtual(loadGateCollisionMode(), activeCourseCategory);
  if (virtual) {
    if (typeof sim?.set_gates === 'function') {
      try { sim.set_gates('[]'); } catch (e) { console.error('sim.set_gates([]) failed:', e); }
    }
  } else {
    _installGateColliders(gates, 'Course');
  }
  renderer.setGateTheme(activeCourseTheme);
  renderer.setGatesVirtual(virtual);
  renderer.setGates(gates);
}

function installCourse(gates, theme, { category = activeCourseCategory, separateStart = false } = {}) {
  activeCourseGates = gates || [];
  activeCourseTheme = theme;
  activeCourseCategory = category || 'freefly';
  refreshCourseGates();
  race.setGates(gates, { separateStart });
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
  stopSectorPractice();
  raceFinished = false;
  racePursuitPace = null;
  selectedGhost = startGhost = null;
  ghost?.stopRace();
  hideFinishScreen();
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
  raceTrace.reset();
  rivalGhost?.stop();
  if (raceWorld) {
    restoreHomeWorld();
    const id = getActiveDroneId();
    sim.reset_drone(id);
    setArmed(false);
  }
  installCourse(homeCourse.gates, homeCourse.theme, { category: homeCourse.category || 'freefly', separateStart: true });
  courseViz?.setVisible(false);
}
let selectedGhost = null; // explicitly chosen at the picker, retained on Retry
let startGhost = null;    // selected line or the active drone's best complete run
const raceTrace = new RaceTrace();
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
  installGlobalErrorCapture();
  installGlobalErrorHandlers();
  runStorageMigrations();
  initUiMode();

  sim = await initWasm();
  hydrateFeelOverridesFromStorage(); // apply persisted feature flags to fpvFeelOverride before first config apply
  initA11y(); // restore UI scale + colorblind palette from localStorage before first frame
  initInput((mapping, connected) => {
    if (!isArmed() || loopState.paused || !mapping.hasAxisRole('throttle')) return;
    loopState.paused = true;
    flashBanner('radio-change', connected ? 'Radio connected · Flight paused' : 'Radio disconnected · Flight paused', 5000);
  });
  // '?' opens the controls/keybindings reference; the Radio column reads the
  // live mapping each render, so remaps show without a refresh.
  initHelpOverlay(getControllerMapping);
  initMenuBar(() => { if (!flightDialogOpen() && !isPhotoMode()) openFlightMenu(); }); // top menu bar / panel launcher (frees the keyboard from panel hotkeys)
  // UX epic: contextual tips + rebindable keymap view
  followMotorMix(emitUiRefresh);
  followWindMix(emitUiRefresh);
  initTips();
  initKeymapView(getControllerMapping);

  const canvas = document.getElementById('canvas');
  renderer = new Renderer(canvas);
  onUiModeChange(() => {
    renderer?.onResize?.();
  });
  const query = new URLSearchParams(window.location.search);
  const sceneId = sceneFromQuery(query);
  const studioMode = query.get('studio');
  const direct = !!studioMode || query.has('courses') || query.has('customCourse') || query.has('builder_test') || query.has('livingWorld');
  const launch = !direct && readLaunch(query);
  let alderCourse = null;
  if (sceneId === 'alder') {
    alderCourse = await loadAlderCourse();
    setRuntime('fpvAlderCourse', alderCourse);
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
  setRuntime('fpvOnGateCollisionModeChange', () => {
    if (!activeCourseGates?.length) return;
    // A settings change only swaps the physical frames and their material.
    // Reinstalling the course would reset the lap and desync its ghost.
    refreshCourseGates();
    if (raceStart) refreshModeLabel(raceModeConfig);
  });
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
  setRuntime('fpvShowcaseColliders', layout.colliders);
  setRuntime('fpvWorldDebug', layout.debug);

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
    if (raceWorld.layout) raceWorld.dispose();
    activeLayoutGroup.traverse(o => {
      o.geometry?.dispose();
      if (raceWorld.layout) {
        o.material?.dispose();
        if (o.isInstancedMesh) o.dispose();
      } else if (o.material?.vertexColors) o.material.dispose();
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
      setRuntime('fpvShowcaseColliders', layout.colliders);
      truckTailgateHome = false;
      microTerrain?.invalidate();
      truckCtrl?.spawnForVenue(sceneId);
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
        renderer.addTerrain({ ...activeTerrain, sceneId: 'custom', externalGround: !!customWorld.layout, surfaces: customWorld.surfaces });
      }
      const customLayout = customWorld.layout ?? buildCustomWorldLayout(customWorld, activeTerrain);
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
      setRuntime('fpvShowcaseColliders', customLayout.colliders);
      truckTailgateHome = false;
      droneRthToTruck = null;
      if (typeof sim.set_road_mask === 'function') sim.set_road_mask(new Float32Array(0));
      if (customWorld.surfaceZones?.length) sim.set_surface_zones(customWorld.surfaceZones);
      microTerrain?.invalidate();
      const tsp = customWorld.spawn;
      if (tsp) truckCtrl?.spawnAt(tsp.x + 4.5, tsp.y - 3.5, tsp.yaw_rad ?? 0.2);
      else truckCtrl?.spawnForVenue('custom');
    }
  }

  // Register paved road & gravel shoulder corridors in Rust so the 64x64 m
  // micro-terrain stays dead-flush under roads (zero asphalt bleed-through / Z-fighting).
  if (typeof sim.set_road_mask === 'function' && Array.isArray(layout.roadSamples) && layout.roadSamples.length) {
    const flat = new Float32Array(layout.roadSamples.length * 3);
    for (let i = 0; i < layout.roadSamples.length; i++) {
      const s = layout.roadSamples[i];
      flat[i * 3] = s.px;
      flat[i * 3 + 1] = s.py;
      flat[i * 3 + 2] = Math.sqrt(Math.max(1, s.clearance || 9)) + 0.6;
    }
    sim.set_road_mask(flat);
  }
  // Paint signature off-road driving zones (gravel parking lot, gravel ridge trail,
  // and muddy hollow) onto the island's 1-byte surface_type raster (beach sand & lake
  // mud margins are already auto-classified by Terrain::rebuild_default_surfaces).
  if (sceneId === 'island' && typeof sim.set_surface_zones === 'function') {
    sim.set_surface_zones(new Float32Array([
      // Gravel staging lot beside village/launch
      15, -14, 13, 2,
      // Winding gravel trail heading east/south toward the hills
      30, -20, 8, 2,
      44, -14, 8, 2,
      58, -6,  8, 2,
      // Muddy bog trail section in the lowland hollow
      -18, -28, 10, 4,
      -30, -22, 9,  4,
      -40, -14, 8,  4,
    ]));
  }

  // Feed the FPV video-link signal model: the pilot/ground station sits on the
  // launch pad at the world origin, and the world colliders occlude its
  // line-of-sight, so the feed degrades by range + buildings + attitude.
  const pad = sim.get_launch_pad();
  renderer.setLinkWorld({
    station: { x: 0, y: 0, z: pad.top_m },
    colliders: layout.colliders,
  });

  // Deterministic 64x64 m sliding micro-terrain + 3-truck Blender overland fleet.
  microTerrain = new MicroTerrainSystem({ sim, renderer });
  microTerrain.syncTerrainMeta();
  truckCtrl = new TruckController({
    sim,
    renderer,
    onRequestExitDrive: () => toggleDriveTruck(false),
    onBanner: (id, msg, ms) => flashBanner(id, msg, ms),
  });
  truckCtrl.spawnForVenue(sceneId);
  microTerrain.update(0, 0, { force: true });

  initDroneState(sim, renderer, id => {
    // A mode can start synchronously from the loadout, before the next frame.
    // Bind its camera now. Number-row and manager switches restart scored runs
    // so a finish (and its ghost) can never belong to two different quads.
    renderer.setActiveDrone(id);
    freestyleFlow?.reset();
    if (getActiveTrainingSession()) retryTraining();
    else if (raceStart) getRuntime('fpvQuickRestartRace')?.();
    else if (freestyle?.isActive()) {
      freestyle.stop();
      resetAtLaunch();
      freestyle.start();
    }
  });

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

  const transferred = launch ? takeFlightRoster(query.get('roster')) : null;
  if (transferred === null) {
    // Keep the familiar first three slots. Other library presets can be
    // selected in Fly, even when all nine number keys have assignments.
    const classics = ['micro_whoop', 'cinelog35', 'mini_freestyle'];
    const order = [...classics, ...listJsonDrones().filter(k => !classics.includes(k))];
    for (const key of order) addDroneFromLibrary(key, { stock: true });
  }

  setControllerId(sim.add_controller());
  const firstDrone = getActiveDroneId();
  sim.bind_controller(getControllerId(), firstDrone);
  // On Alder Valley, stage the first quad on the flat approach facing Gate 1 instead of
  // the ungraded origin pad.
  if (sceneId === 'alder' && gates?.[0]) {
    const pose = terrainStagePose(gates[0], sim, terrain);
    if (pose) {
      sim.set_drone_position(firstDrone, pose.x, pose.y, pose.z);
      sim.set_drone_yaw(firstDrone, pose.yaw_rad);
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
  setRuntime('fpvRqPanel', {
    toggle() { toggleWindow('render-quality-panel'); },
    el: rqEl,
  });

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
  const freestyleWorld = {
    groundHeightAt: (x, y) => Math.max(sim.sample_height(x, y), activeTerrain.water_level_m ?? -Infinity),
    nearestObstacleDist: pos => minDistanceToColliders(pos, getRuntime('fpvShowcaseColliders') ?? layout.colliders),
  };
  freestyle = createFreestyleMode({
    ...freestyleWorld,
    onStart() {
      freestyleFlow?.reset();
      stopTraining();
      stopFreestyleLine();
      if (raceStart) _endRaceStart();
      race.reset();
      hideRaceGuidance();
      closeWindow('race-hud');
      courseViz.setVisible(false);
    },
    getScene: () => sceneId,
    getDroneName: () => getDroneConfig(getActiveDroneId())?.name || 'drone',
    cineCtx: {
      renderer, replayPlayer, replayRecorder, loopState,
      getLabel: () => getDroneConfig(getActiveDroneId())?.name || 'freestyle',
    },
  });

  // Internal runtime registry (mirrored to window.fpv* only in dev / ?debug / E2E).
  setRuntime('fpvSim', sim);
  setRuntime('fpvRenderer', renderer);
  setRuntime('fpvLoopState', loopState);
  setRuntime('fpvGhost', ghost);
  setRuntime('fpvRace', race);
  setRuntime('fpvCourseViz', courseViz);
  setRuntime('fpvActiveDrone', () => getDroneConfig(getActiveDroneId()) || null);
  setRuntime('fpvWeather', { initWeather, updateWeather });
  setRuntime('fpvReplay', { recorder: replayRecorder, player: replayPlayer });
  setRuntime('fpvFreestyle', freestyle);
  setRuntime('fpvTruckCtrl', truckCtrl);
  setRuntime('fpvMicroTerrain', microTerrain);
  setRuntime('fpvToggleTruck', (force) => toggleDriveTruck(force));
  setRuntime('fpvDiagCtx', () => ({
    venue: sceneId,
    droneName: getDroneConfig(getActiveDroneId())?.name || 'unknown',
    renderer,
    uiMode: document.body?.dataset?.uiMode || 'game',
  }));

  // Free Flight Freestyle Flow detector + unobtrusive toggleable HUD pill
  // (quiet during active races, training drills, and timed Trickline runs).
  initFreestyleFlowHud();
  freestyleFlow = createFreestyleFlowDetector(freestyleWorld);
  setRuntime('fpvFreestyleFlow', {
    toggle: toggleFreestyleFlow,
    isEnabled: isFreestyleFlowEnabled,
    reset: () => freestyleFlow.reset(),
    getState: (nowMs) => freestyleFlow.getState(nowMs ?? loopState.flightMs),
  });
  // P8 rival ghost API — wired to menu items via onClick (see menu-bar.js).
  setRuntime('fpvRival', {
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
  });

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
  function placeDroneOnTruckTailgate(aid) {
    const pose = truckCtrl?.getTailgateLaunchPose();
    if (!pose) return null;
    sim.reset_drone(aid);
    setArmed(false);
    // Keep drone cleanly perched above the open tailgate deck (`z + 0.04`).
    const z = pose.z + 0.04;
    sim.set_drone_position(aid, pose.x, pose.y, z);
    if (typeof sim.set_drone_yaw === 'function') sim.set_drone_yaw(aid, pose.yaw_rad);
    stagingAltitude = z;
    resetTelemetryChart();
    return { x: pose.x, y: pose.y, z, yaw_rad: pose.yaw_rad };
  }

  enterTruckCabNow = function enterTruckCab(aid) {
    droneRthToTruck = null;
    stopTraining();
    stopFreestyleLine();
    if (freestyle?.isActive()) freestyle.stop();
    if (raceStart) _endRaceStart();
    try { sim.disarm_drone(aid); } catch { /* ignore */ }
    setArmed(false);
    resetKeyboardFlight();
    setKeyboardPaused(true);
    if (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      document.activeElement.blur?.();
    }
    truckCtrl.setDriving(true);
    flashBanner('truck-mode', 'Truck — Space Start/Stop Engine · 1–3 Switch Rig · V Camera · R Reset · RR Home · Tab Fly', 4500);
  }

  function recallTruck() {
    if (!truckCtrl || truckCtrl.driving || droneRthToTruck || droneRidingTailgate) return;
    const drone = sim.get_drone_state(getActiveDroneId())?.position;
    if (!drone) return;
    const result = truckCtrl.bringToDrone(drone, renderer.activeCamera, activeTerrain,
      raceWorld?.roads ?? [], (raceWorld?.layout ?? baseWorldLayout).colliders);
    flashBanner('truck-call', result, 3500);
    if (truckCtrl.arrival) truckTailgateHome = false;
  }

  function toggleDriveTruck(forceState) {
    if (!truckCtrl) return false;
    if (flightDialogOpen() || isPhotoMode() || isFlightMenuOpen()) return truckCtrl.driving;
    const aid = getActiveDroneId();

    // Pressing Tab a second time during autonomous Return-to-Truck skips straight into the cab!
    if (droneRthToTruck && forceState !== false) {
      if (droneRthToTruck.prevCam) renderer.setCameraMode(droneRthToTruck.prevCam);
      enterTruckCabNow(aid);
      return true;
    }

    truckCtrl.cancelArrival();
    const next = typeof forceState === 'boolean' ? forceState : !truckCtrl.driving;
    if (next === truckCtrl.driving) return next;

    if (next) {
      // If the drone is currently airborne, gracefully auto-fly it back to land on
      // the parked truck's open tailgate before closing up and handing over the keys!
      const ds = sim.get_drone_state(aid);
      const groundH = ds?.position ? sim.sample_height(ds.position.x, ds.position.y) : 0;
      const agl = ds?.position ? (ds.position.z - groundH) : 0;
      const targetPose = truckCtrl.getTailgateLaunchPose();
      if (isArmed() && agl > 0.65 && targetPose && ds?.position) {
        stopTraining();
        stopFreestyleLine();
        if (freestyle?.isActive()) freestyle.stop();
        if (raceStart) _endRaceStart();
        const prevCam = renderer.getCameraMode();
        renderer.setCameraMode('spv');
        setKeyboardPaused(true);
        const p = ds.position;
        const horizDist = Math.hypot(targetPose.x - p.x, targetPose.y - p.y);
        const hoverZ = Math.max(p.z, targetPose.z + 3.2, groundH + 3.5);
        droneRthToTruck = {
          aid,
          prevCam,
          phase: 'cruise',
          pos: { x: p.x, y: p.y, z: p.z },
          hoverZ,
          cruiseSpeed: Math.max(9.0, Math.min(28.0, horizDist / 1.8)),
          targetPose,
        };
        flashBanner('truck-rth', 'Drone returning to truck tailgate… (press Tab again to stow immediately)', 3500);
        return false;
      }
      enterTruckCabNow(aid);
    } else {
      droneRthToTruck = null;
      truckCtrl.setDriving(false);
      // Step a single frame with parked=true so tailgate begins opening and launch pose is fresh.
      const st = truckCtrl.update(1 / 60, null);
      truckTailgateHome = true;
      droneRidingTailgate = true;
      placeDroneOnTruckTailgate(aid);
      const ant = truckCtrl.getAntennaPosition();
      if (ant) renderer.setLinkWorld({ station: ant });
      resetKeyboardFlight();
      setKeyboardPaused(false);
      if (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
        document.activeElement.blur?.();
      }
      if (st) microTerrain?.update(st.position[0], st.position[1], { force: true });
      flashBanner('truck-mode', 'Truck parked — tailgate open! Press Space to Arm & Launch', 3600);
    }
    return truckCtrl.driving;
  }

  function stageDrone(aid, gate) {
    const spawn = raceWorld?.spawn;
    if (!gate && !spawn && truckTailgateHome && truckCtrl?.getTailgateLaunchPose()) {
      const tp = truckCtrl.getTailgateLaunchPose();
      const z = tp.z + 0.04;
      stagingAltitude = z;
      sim.set_drone_position(aid, tp.x, tp.y, z);
      if (typeof sim.set_drone_yaw === 'function') sim.set_drone_yaw(aid, tp.yaw_rad);
      return { x: tp.x, y: tp.y, z, yaw_rad: tp.yaw_rad };
    }
    const pose = (!gate || spawn?.studioPad) && spawn
      ? { ...spawn, z: sim.sample_height(spawn.x, spawn.y) + 0.06 }
      : terrainStagePose(gate, sim, activeTerrain);
    stagingAltitude = pose?.z ?? spawnZ();
    sim.set_drone_position(aid, pose?.x ?? spawnX(aid), pose?.y ?? 0, stagingAltitude);
    if (pose) sim.set_drone_yaw(aid, pose.yaw_rad);
    return pose ?? { x: spawnX(aid), y: 0, z: stagingAltitude };
  }

  function resetAtLaunch(gate) {
    freestyleFlow?.reset();
    const id = getActiveDroneId();
    sim.reset_drone(id);
    setArmed(false);
    const origin = stageDrone(id, gate ?? (sceneId === 'alder' ? homeCourse.gates[0] : null));
    resetTelemetryChart();
    return origin;
  }

  function stageSector(index = practice.index) {
    practice.stage(index);
    placeSector();
  }
  function placeSector() {
    practiceView.reset();
    ghost.stopRace();
    loopState.paused = raceFinished = false;
    const pose = practice.approach;
    resetAtLaunch(race.gates[practice.index]);
    if (pose) {
      if (!getActiveGamepad()) setKeyboardLaunchTarget(practice.launchThrottle);
      const id = getActiveDroneId();
      sim.set_drone_position(id, pose.x, pose.y, pose.z);
      sim.set_drone_yaw(id, pose.yaw_rad);
    }
    courseViz.setVisible(true);
    hideRaceGuidance();
  }
  _actionCtx.startSector = (plan, index) => {
    stopFreestyleLine();
    race.reset();
    race.markPractice('Sector');
    setActiveRaceStart(null);
    const launchThrottle = airStartThrottle(sim.constructor, getDroneConfig(getActiveDroneId()));
    practice = new SectorPractice(plan, index, launchThrottle);
    practiceView = new SectorView({
      retry: () => stageSector(),
      next: stageSector,
      race: () => getRuntime('fpvQuickRestartRace')?.(),
      leave: () => getRuntime('fpvLeaveRace')?.(),
    });
    placeSector();
  };

  function stopLinePlayback(restoreCamera = true) {
    if (!linePlayback) return;
    linePlayback = null;
    if (restoreCamera && linePrevCamera) {
      renderer.setCameraMode(linePrevCamera);
      linePrevCamera = null;
    }
    freestyleLineView?.hidePlayback();
  }

  function startLinePlayback(kind) {
    if (!freestyleLine) return;
    const samples = kind === 'best' ? freestyleLine.best?.samples : freestyleLine.line.demo;
    if (!samples?.length) return;
    ghost.stopRace();
    setKeyboardLaunchTarget(null);
    if (!linePrevCamera) linePrevCamera = renderer.getCameraMode();
    renderer.setCameraMode('spv');
    const title = kind === 'best'
      ? `${freestyleLine.line.title} (${freestyleLine.best.score} pts)`
      : freestyleLine.line.title;
    linePlayback = new LinePlayback(samples, kind, title);
    freestyleLineView.showPlayback(kind, title, 'Chase');
    renderer.hideWaypointMarkers();
  }

  function placeFreestyleLine() {
    if (!freestyleLine) return;
    stopLinePlayback(true);
    freestyleLineView.reset();
    ghost.stopRace();
    lineGhostStarted = false;
    loopState.paused = raceFinished = false;
    const pose = freestyleLine.line.start;
    resetAtLaunch();
    if (!getActiveGamepad()) setKeyboardLaunchTarget(freestyleLine.launchThrottle);
    const id = getActiveDroneId();
    sim.set_drone_position(id, pose.x, pose.y, pose.z);
    sim.set_drone_yaw(id, pose.yaw_rad);
    courseViz.setVisible(false);
    hideRaceGuidance();
    closeWindow('race-hud');
    const [fx, fy, fz] = freestyleLine.line.feature.center;
    renderer.showWaypointMarkers([{ x: fx, y: fy, z: fz }], 0, Math.min(1.8, freestyleLine.line.feature.radius * 0.35));
    freestyleLineView.update(freestyleLine, loopState.flightMs, false, _actionCtx.throttle, !!getActiveGamepad());
  }

  function stageFreestyleLine() {
    if (!freestyleLine) return;
    freestyleLine.stage();
    placeFreestyleLine();
  }

  function stopFreestyleLine() {
    if (!freestyleLine) return;
    stopLinePlayback(true);
    setKeyboardLaunchTarget(null);
    freestyleLineView?.destroy();
    freestyleLine = freestyleLineView = null;
    lineGhostStarted = false;
    ghost.stopRace();
    renderer.hideWaypointMarkers();
  }

  function startFreestyleLine({ showDemo = true } = {}) {
    stopSectorPractice();
    stopTraining();
    stopFreestyleLine();
    if (freestyle.isActive()) freestyle.stop();
    if (raceStart) _endRaceStart();
    race.reset();
    const line = lineForVenue(sceneId);
    const launchThrottle = airStartThrottle(sim.constructor, getDroneConfig(getActiveDroneId()));
    freestyleLine = new FreestyleLineSession(line, launchThrottle, {
      ...freestyleWorld,
      getDroneName: () => getDroneConfig(getActiveDroneId())?.name || 'drone',
    });
    freestyleLineView = new FreestyleLineView(line, {
      retry: () => stageFreestyleLine(),
      demo: () => startLinePlayback('demo'),
      replayBest: () => startLinePlayback('best'),
      fly: () => stageFreestyleLine(),
      restartPlayback: () => linePlayback?.restart(),
      toggleCamera: () => {
        const next = renderer.getCameraMode() === 'fpv' ? 'spv' : 'fpv';
        renderer.setCameraMode(next);
        freestyleLineView?.updatePlayback(linePlayback?.step(0), next === 'fpv' ? 'FPV' : 'Chase');
      },
      trickline: () => {
        stopFreestyleLine();
        resetAtLaunch();
        freestyle.start();
      },
      leave: () => {
        stopFreestyleLine();
        resetAtLaunch();
      },
    });
    placeFreestyleLine();
    if (showDemo) startLinePlayback('demo');
  }

  setRuntime('fpvFreestyleLine', {
    start: startFreestyleLine,
    stop: stopFreestyleLine,
    toggle: () => (freestyleLine ? stopFreestyleLine() : startFreestyleLine()),
    isActive: () => !!freestyleLine,
    watchDemo: () => freestyleLine && startLinePlayback('demo'),
    replayBest: () => freestyleLine?.best && startLinePlayback('best'),
    getSession: () => freestyleLine,
  });

  let guideWasVisible = false;
  let lessonCamera = null;
  configureTraining({
    circuit: id => campaignResult(id, playerProfile),
    leaveCircuit() {
      resetAtLaunch();
      showCampaignScreen();
    },
    prepare(stage, useGuide, campaignId) {
      stopFreestyleLine();
      if (raceStart) _endRaceStart();
      if (freestyle.isActive()) freestyle.stop();
      guideWasVisible = courseViz.visible;
      // A campaign drill always uses Island's canonical sequence, even if a
      // pilot previously edited or opened a shorter personal course.
      if (campaignId) installCourse(homeCourse.gates, homeCourse.theme, { category: homeCourse.category || 'freefly', separateStart: true });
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
      if (lessonCamera) renderer.setCameraAngle(lessonCamera.angle, lessonCamera.id);
      lessonCamera = null;
      courseViz.setVisible(guideWasVisible);
      _drillRace = null;
      renderer.hideHoverTarget();
      renderer.hideWaypointMarkers();
      renderer.hideSpeedBurstIndicator();
    },
  });
  _actionCtx.reset = () => {
    if (freestyleLine) return stageFreestyleLine();
    if (practice) return stageSector();
    if (getActiveTrainingSession()) retryTraining();
    else if (raceStart) getRuntime('fpvQuickRestartRace')?.();
    else {
      race.reset();
      resetAtLaunch();
    }
  };

  // Shared arm-race helper: called by the picker AND by finish-screen Retry/Next.
  function _armRace(courseName, gates, modeConfig, tiers, theme, customWorld = null, samples = null) {
    stopFreestyleLine();
    stopSectorPractice();
    stopTraining();
    if (freestyle.isActive()) freestyle.stop();
    hideRaceGuidance();
    closeWindow('race-hud');
    _applyWorldForRace(customWorld, gates?.[0]);
    raceDroneName = getDroneConfig(getActiveDroneId())?.name || 'drone';
    raceCourseName = courseName;
    raceCourseTiers = tiers || null;
    raceCourseTheme = theme;
    raceModeConfig = modeConfig;
    loopState.paused = false;
    const resolvedCategory = _resolveCategoryForCourse(courseName, modeConfig?.category);
    const separateStart = modeConfig.separateStart ??
      (!!raceCourseTiers || !!raceWorld?.infrastructure || gates === homeCourse.gates);
    installCourse(gates, theme, { category: resolvedCategory, separateStart });
    courseViz?.setVisible(true);
    // Re-seed the PB for THIS course × the current drone (records are per
    // course, so switching courses must not inherit/overwrite another's best).
    const best = loadBestLap(courseName, raceDroneName);
    race.bestLapMs = best ? best.bestLapMs : null;
    raceRecordKey = `${courseName}::${raceDroneName}`;
    // Load PB splits for the live sector delta HUD. Use the leaderboard (which
    // stores splits) rather than course-store (which only stores bestLapMs).
    if (!leaderboard) leaderboard = loadLeaderboard();
    const mode = leaderboardMode(modeConfig);
    const pbEntry = getPersonalBest(leaderboard, courseName, mode, raceDroneName);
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
    raceTrace.reset();
    resetRaceHud(); // zero throttle timestamps so first update renders immediately
    hideFinishScreen();
    ghost.stopRace();
    ghost.setCourseName(courseName);
    selectedGhost = samples;
    startGhost = samples ?? getTopEntries(leaderboard, courseName, mode, raceDroneName)
      .find(row => row.ghost?.length >= 2)?.ghost ?? null;
    resetAtLaunch(gates?.[0]);
    raceStart = new RaceStart({ ruleset: modeConfig.ruleset });
    setActiveRaceStart(raceStart); // flight-actions canArm() + input-poll throttleCap()
    raceCountdown = null;          // superseded by RaceStart's staging→tone→live
    refreshModeLabel(modeConfig);
  }

  function refreshModeLabel(modeConfig) {
    const virtualGates = areGatesVirtual(loadGateCollisionMode(), activeCourseCategory);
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
  function launchChallenge(challenge, { boardClass, ruleset, withGhost, gateMode }) {
    const site = challenge.scene ?? 'island';
    if (site !== sceneId) {
      const error = moveActiveQuad(site, 'race', challengeParams(challenge, { boardClass, ruleset, withGhost }));
      if (error) return error;
      saveGateCollisionMode(gateMode);
      return;
    }
    if (gateMode) saveGateCollisionMode(gateMode);
    const { course, category, tiers } = challenge;
    const mode = RaceMode.TIME_TRIAL;
    const ghostLine = withGhost && bestGhostEntry(courseStandings(loadLeaderboard(), course.name, mode, boardClass));
    _armRace(course.name, course.gates, { mode, laps: 1, ruleset, category, boardClass },
      tiers, course.theme, null, ghostLine?.ghost);
  }
  const openCoursePicker = setRuntime('fpvOpenCoursePicker', () => showCoursePicker(_armRace, launchChallenge));
  if (query.has('courses')) openCoursePicker();
  // Deep-link from Map Editor ("Send to Race"): ?customCourse=<name> loads the
  // saved custom map's terrain, placed solid objects, and gates automatically.
  if (studioMode) {
    const { loadStudio } = await import('./maps-editor/v2/runtime.js');
    let world;
    try {
      world = await loadStudio();
    } catch (error) {
      const dialog = document.createElement('dialog');
      const link = document.createElement('a');
      link.href = '/maps/editor?v2';
      link.textContent = 'Open World Studio';
      dialog.append('Could not open this world. ' + error.message + ' ', link);
      document.body.append(dialog);
      dialog.showModal();
      return;
    }
    if (studioMode === 'race' && world.gates.length >= 2) {
      _armRace(world.name, world.gates, createModeConfig(RaceMode.TIME_TRIAL), null, 0xffad39, world);
    } else {
      _applyWorldForRace(world, world.gates[0]);
      installCourse(world.gates, 0xffad39, { category: 'freefly' });
      loopState.paused = false;
      resetAtLaunch();
    }
    document.body.dataset.studioMode = studioMode;
  }
  if (!studioMode && query.has('livingWorld')) {
    const { loadLivingWorld } = await import('./living-world-loader.js');
    try {
      const world = await loadLivingWorld();
      _applyWorldForRace(world, null);
      installCourse([], 0x19f0a5, { category: 'freefly' });
      loopState.paused = false;
      resetAtLaunch();
      flashBanner('living-world', 'Living World · Atlas Valley (290 buildings + bridge) · Space to Arm · Tab to Drive', 7000);
    } catch (e) {
      console.error('Failed to load Living World:', e);
    }
  }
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

  setRuntime('fpvArmRace', _armRace);
  _actionCtx.resetLap = () => {
    if (practice) return stageSector();
    race.reset();
    ghost.stopRace();
    raceTrace.reset();
    _coachStartMs = null;
    if (raceStart) raceStart.timePenaltyMs = 0;
  };
  setRuntime('fpvLeaveRace', () => {
    if (!raceStart) return;
    _endRaceStart();
    resetAtLaunch();
  });

  // Rewind to just before the last passed gate, facing the next gate.
  setRuntime('fpvRewindToGate', function rewindToGate() {
    if (practice) return stageSector();
    if (!race) return;
    const target = race.rewindTarget();
    if (!target) {
      // No gate has been passed yet — nothing to rewind to.
      flashBanner('rewind-gate', 'No gate passed yet — fly through gate 0 first');
      return;
    }
    const aid = getActiveDroneId();
    try {
      race.markPractice('Rewind');
      race.breakSegment();
      ghost.stopRace();
      raceTrace.reset();
      flashBanner('practice', 'Practice · Rewind used · Restart for a ranked run');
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
  });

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
  setRuntime('fpvQuickRestartRace', function quickRestartRace() {
    if (!raceStart) return _actionCtx.reset();
    stopSectorPractice();
    resetAtLaunch(race?.gates?.[0]);
    ghost.stopRace();
    raceTrace.reset();
    _coachStartMs = null;

    // Zero the lap timer and restart the start sequence.
    if (race) race.reset();
    raceFinished = false;
    hideFinishScreen();
    closeWindow('race-hud');
    resetRaceHud(); // zero throttle timestamps so first update renders immediately

    // Re-create the RaceStart (fresh Staging state, no DQ carry-over).
    raceStart = new RaceStart({ ruleset: raceModeConfig.ruleset });
    setActiveRaceStart(raceStart);
    raceCountdown = null;

    hideRaceGuidance();
  });

  const loadingEl = document.getElementById('loading');
  if (loadingEl) loadingEl.style.display = 'none';

  function changeSite(site, mode, craft, params = {}) {
    const token = saveFlightRoster(craft.id);
    if (token === null) return 'Cannot move your quads. Enable session storage or fly at this site.';
    const url = new URL(flightUrl(site, mode, craft.config.name), location.href);
    if (token) url.searchParams.set('roster', token);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    location.assign(url);
  }

  function moveActiveQuad(site, mode, params) {
    const id = getActiveDroneId();
    return changeSite(site, mode, { id, config: getDroneConfig(id) }, params);
  }

  setRuntime('fpvChangeVenue', site => {
    if (site === sceneId) return;
    const error = moveActiveQuad(site, 'free');
    if (error) flashBanner('roster', error, 4500);
  });

  configureCampaign((stage, target) => {
    if (sceneId !== 'island') {
      const error = moveActiveQuad('island', 'campaign', { stage: stage.id });
      if (error) flashBanner('roster', error, 4500);
      return;
    }
    loopState.paused = false;
    if (target.drill) {
      startTraining(target.index, null, !getActiveGamepad(), stage.id);
    } else {
      const { course, category, tiers } = target.challenge;
      _armRace(course.name, course.gates, {
        mode: RaceMode.TIME_TRIAL, laps: 1, ruleset: RaceRuleset.STRICT, category, campaignId: stage.id,
      }, tiers, course.theme);
    }
  });

  function launchFlight(mode, id, stageId = null, selection = null) {
    stopTraining();
    stopFreestyleLine();
    if (freestyle.isActive()) freestyle.stop();
    if (raceStart) _endRaceStart();
    if (id !== getActiveDroneId()) selectDrone(id);
    loopState.paused = false;
    resetAtLaunch();
    if (mode === 'learn') startTraining(0, null, !getActiveGamepad());
    if (mode === 'race') {
      if (selection) launchChallenge(selection.challenge, selection.options);
      else getRuntime('fpvOpenCoursePicker')?.();
    }
    if (mode === 'freestyle') freestyle.start();
    if (mode === 'line') startFreestyleLine({ showDemo: true });
    if (mode === 'campaign' && !startCampaignStage(stageId)) showCampaignScreen();
  }

  configureFlightMenu({
    snapshot() {
      const session = getActiveTrainingSession()?.stage.title ||
        (freestyleLine && `Line · ${freestyleLine.line.title}`) ||
        (practice && 'Practice · G' + (practice.index + 1) + ' → G' + (practice.index + 2)) ||
        (raceStart && raceCourseName) ||
        (freestyle.isActive() ? 'Freestyle' : 'Free flight');
      return {
        session, venue: sceneId, activeId: getActiveDroneId(),
        drones: flightChoices(),
      };
    },
    launch(mode, craft, site) {
      if (site !== sceneId) return changeSite(site, mode, craft);
      const id = prepareFlightDrone(craft.id);
      if (id === null) return 'No spare slot. Remove a quad in Drone Manager.';
      launchFlight(mode, id);
    },
    resume() { loopState.paused = false; },
  });

  initGameModeHud({
    openMenu: () => { if (!flightDialogOpen() && !isPhotoMode()) openFlightMenu(); },
    openCourses: () => getRuntime('fpvOpenCoursePicker')?.(),
    recallTruck,
    toggleTruck: () => toggleDriveTruck(),
    openController: () => openControllerDiagramModal(),
    toggleOsd: () => handleActions({ toggleOsd: true }, { renderer, mapping: getControllerMapping(), loopState, ghost, race }),
    startHoverLesson: () => launchFlight('learn', getActiveDroneId()),
  });
  // `Tab` key toggles Drive Pickup Truck ↔ Park & Fly Drone cleanly outside dialogs/inputs.
  const onTruckKey = (event) => {
    if (event.code !== 'Tab' || event.repeat || event.defaultPrevented ||
        event.ctrlKey || event.metaKey || event.altKey ||
        event.target?.matches?.('input, textarea, select, [contenteditable=true]') ||
        flightDialogOpen() || isPhotoMode() || isFlightMenuOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey) recallTruck();
    else toggleDriveTruck();
  };
  document.addEventListener('keydown', onTruckKey, true);
  if (import.meta.hot) import.meta.hot.dispose(() => document.removeEventListener('keydown', onTruckKey, true));
  // Escape on an otherwise clear flight view opens a reversible pause menu.
  // Capture before the menu bar closes its own dropdown on the same keystroke.
  const onEscape = event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.repeat ||
        flightDialogOpen() || isPhotoMode() || replayPlayer.isActive() ||
        event.target?.matches?.('input, textarea, select, [contenteditable=true]') ||
        document.querySelector('.menu-dropdown.open, #campaign-screen-panel, #player-profile-panel')) return;
    event.preventDefault();
    event.stopPropagation();
    if (linePlayback) {
      stageFreestyleLine();
      return;
    }
    openFlightMenu();
  };
  document.addEventListener('keydown', onEscape, true);
  if (import.meta.hot) import.meta.hot.dispose(() => document.removeEventListener('keydown', onEscape, true));

  if (launch) {
    const choice = flightChoices().find(c => c.config.name === launch.name);
    const id = transferred ?? prepareFlightDrone(choice?.id);
    const selection = launch.mode === 'race' ? readChallenge(query, sceneId, alderCourse) : null;
    launchFlight(launch.mode, id ?? getActiveDroneId(), query.get('stage'), selection);
    const url = new URL(location.href);
    url.searchParams.delete('flight');
    url.searchParams.delete('craft');
    url.searchParams.delete('roster');
    if (launch.mode === 'campaign') url.searchParams.delete('stage');
    if (launch.mode === 'race') for (const key of CHALLENGE_PARAMS) url.searchParams.delete(key);
    history.replaceState(null, '', url);
  } else {
    maybeShowFirstRun({ suppress: direct });
  }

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
    let restoredAdvancedPanels = false;
    const restoreAdvancedPanels = () => {
      if (restoredAdvancedPanels) return;
      restoredAdvancedPanels = true;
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
    };
    if (!isGameMode()) {
      restoreAdvancedPanels();
    } else {
      onUiModeChange((nextMode) => {
        if (nextMode === 'advanced') restoreAdvancedPanels();
      });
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
  const frozen = loopState.paused || raceFinished || !!getActiveTrainingSession()?.isDone ||
    !!linePlayback || !!freestyleLine?.result || flightDialogOpen();
  // Hold a mid-air sector or freestyle-line start without dropping the drone or
  // charging flight time. W/S must still work while the pilot sets launch throttle.
  setKeyboardPaused(frozen);
  const holding = !frozen && (
    practice?.hold(isArmed(), _actionCtx.throttle) ||
    freestyleLine?.hold(isArmed(), _actionCtx.throttle)
  );
  renderer.setPaused(frozen || !!holding);
  setMotorAudioPaused(frozen);
  setWindAudioPaused(frozen);
  setTruckAudioPaused(frozen);
  if (frozen || holding) {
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

// Route all finishes, including DNF, through the same cleanup. A result stays
// frozen until Retry, Next course or free flight returns control to the pilot.
function stopSectorPractice() {
  if (!practice) return;
  setKeyboardLaunchTarget(null);
  practiceView.destroy();
  practice = practiceView = null;
  ghost.stopRace();
  hideRaceGuidance();
}

function tickFreestyleLine(state, frameDt, now, stepped) {
  if (!state || !freestyleLine || freestyleLine.result || linePlayback) return;
  if (freestyleLine.started && !lineGhostStarted) {
    lineGhostStarted = true;
    const guide = freestyleLine.best?.samples ?? freestyleLine.line.demo;
    if (guide?.length >= 2) ghost.startRace(guide, now, now);
  }
  const events = stepped ? freestyleLine.update(state, frameDt, now) : [];
  for (const ev of events) freestyleLineView.flashTrick(ev, now);
  if (freestyleLine.featureHit) {
    renderer.hideWaypointMarkers();
  }
  if (freestyleLine.result) {
    ghost.stopRace();
    renderer.hideWaypointMarkers();
    freestyleLineView.finish(freestyleLine);
    return;
  }
  freestyleLineView.update(freestyleLine, now, state.armed, _actionCtx.throttle, !!getActiveGamepad());
}

function tickSectorPractice(state, now, stepped) {
  if (!state || practice.result) return;
  const event = stepped && practice.update(state, now);
  if (practice.result) {
    ghost.stopRace();
    hideRaceGuidance();
    practiceView.finish(practice);
    return;
  }
  if (event?.started && practice.ghost) ghost.startRace(practice.ghost, practice.trace.originMs, now);
  if (event?.wrongSide) flashBanner('wrong-side', 'Wrong side · Round the marked side of the flag', 1500);
  const gate = race.gates[practice.nextGate];
  updateGateChevron(courseViz.visible && gate ? renderer.projectGateToScreen(gate.center) : null);
  practiceView.update(practice, now, state.armed, _actionCtx.throttle, !!getActiveGamepad());
}

function _finishRace(result) {
  raceFinished = true;
  ghost.stopRace();
  raceTrace.reset();
  hideRaceGuidance();
  closeWindow('race-hud');
  updateCountdownHud('racing', 0);
  showFinishScreen({
    ...result,
    circuit: campaignResult(raceModeConfig.campaignId, playerProfile),
    courseCtx: {
      courseName: raceCourseName, gates: race.gates.slice(),
      modeConfig: { ...raceModeConfig, separateStart: race.separateStart },
      tiers: raceCourseTiers, theme: raceCourseTheme, world: raceWorld, selectedGhost,
    },
  }, () => getRuntime('fpvLeaveRace')?.());
}

function _finishDnf(reason) {
  race.dnf();
  if (!raceStart) {
    race.reset();
    return;
  }
  _finishRace({
    lapMs: null, isBest: false, deltaMs: null, mode: raceModeConfig.mode, lapCount: race.lapCount,
    leaderboard: [], dnf: true, dnfReason: reason,
  });
}

function _completeLap(event, droneName) {
  if (event.isBest) saveBestLap(raceCourseName, droneName, event.lapMs);
  if (!raceStart) {
    flashLap(event.lapMs, event.isBest);
    return;
  }
  const done = !!raceCourseTiers || !!checkRaceFinish(race, raceModeConfig);
  if (event.missedGates) raceStart.applyMissedGatePenalty(event.missedGates);
  if (!done) flashLap(event.lapMs, event.isBest);
  // A three- or five-lap heat has one result. Free-form time trials
  // keep running and record each completed lap without a finish dialog.
  if (!done && raceModeConfig.mode === RaceMode.N_LAPS) return;
  const result = scoreRace(race, event, raceModeConfig, raceStart.lapPenalty);
  const samples = raceTrace.compact();
  // Find the last clean reference before inserting this finish. The overall
  // PB may be a +5s lap with no valid sector splits.
  const prior = done && getTopEntries(leaderboard, raceCourseName, leaderboardMode(raceModeConfig), droneName)
    .find(row => row.splits?.length === race.gates.length - 1 && !row.missedGates);
  const record = recordRace(leaderboard, result, raceModeConfig, {
    courseName: raceCourseName, droneName, specClass: classForDrone(getDroneConfig(getActiveDroneId())), samples,
  });
  if (record.added && !saveLeaderboard(leaderboard)) {
    flashBanner('score-save', 'Leaderboard storage full · result available for this session');
  }
  if (record.ghost) {
    if (!selectedGhost) startGhost = record.ghost;
    // Keep quick replay / share usable without overwriting manual recordings.
    ghost.lastSavedRuns = { ...ghost.lastSavedRuns, best: {
      droneName, duration: result.rawMs / 1000, samples: record.ghost,
    } };
  }
  if (record.isBest) racePbSplits = result.splits;
  if (raceCourseTiers && !result.practiceReason) {
    if (!playerProfile) playerProfile = loadProfile();
    if (recordCompletion(playerProfile, raceCourseName, raceCourseName, result.lapMs, raceCourseTiers)) {
      saveProfile(playerProfile);
      campaignProgress(playerProfile);
    }
  }
  if (!done) return;
  const plan = sectorPlan(race.gates, { ...result, ghost: samples }, prior);
  const specClass = raceModeConfig.boardClass ?? 'All';
  const entries = courseStandings(leaderboard, raceCourseName, leaderboardMode(raceModeConfig), specClass);
  _finishRace({
    ...result, isBest: record.isBest, deltaMs: record.deltaMs,
    leaderboard: entries.slice(0, 3), specClass,
    practice: plan ? { plan, launch: _actionCtx.startSector } : null,
    tiers: result.practiceReason ? null : raceCourseTiers,
    splits: { current: result.splits, pb: record.pb?.splits ?? [] },
  });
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
  if (!race || !activeState || raceFinished || getActiveTrainingSession() || freestyle?.isActive() || freestyleLine) return;

  const droneName = activeConfig?.name || 'drone';
  raceDroneName = droneName;
  const recordKey = `${raceCourseName}::${droneName}`;
  if (recordKey !== raceRecordKey) {
    raceRecordKey = recordKey;
    const best = loadBestLap(raceCourseName, droneName);
    race.bestLapMs = best ? best.bestLapMs : null;
    // Re-seed PB splits for the new drone (each drone has its own leaderboard key).
    if (!leaderboard) leaderboard = loadLeaderboard();
    const pbEntry = getPersonalBest(leaderboard, raceCourseName, leaderboardMode(raceModeConfig), droneName);
    racePbSplits = (pbEntry && Array.isArray(pbEntry.splits) && pbEntry.splits.length > 0)
      ? pbEntry.splits.slice()
      : null;
    race.reset();
    raceTrace.reset();
    if (raceStart) {
      startGhost = selectedGhost ?? pbEntry?.ghost ?? null;
      window.fpvQuickRestartRace();
    }
  }

  if (activeState.crashed && race.running && !race.isDnf) {
    return _finishDnf('DNF — crashed');
  }

  // --- Race START gating (B1): staging → armed/hold → tone → live ---
  // RaceStart owns the sequence. While not Live the track is closed: gate
  // detection is suspended and any lift-off / throttle-punch / gate-cross is a
  // jump-start. Lap timing begins on the first start/finish-gate crossing AFTER
  // the tone (RaceTracker, not the tone itself).
  let preTone = false;
  if (raceStart) {
    const holding = raceStart.preTone;
    const ss = raceStart.tick(now);
    if (holding && ss.phase === StartPhase.TONE) {
      openWindow('race-hud');
      playRaceTone();
    }
    // Drive the existing DRL-style countdown HUD off the start phase.
    if (ss.phase === StartPhase.STAGING) {
      updateCountdownHud('staging', 0, raceCourseName, !!startGhost, !!getActiveGamepad());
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
    // The throttle cap lifts at the tone. A fast launch can cross the gate
    // while the green GO cue is still on screen.
    if (ss.dq || raceStart.dq) return _finishDnf('Disqualified · Jump start');
    preTone = ss.preTone;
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
    hideRaceGuidance();
    // Track is closed until the green lights.
    return;
  }

  if (activeState.god_mode) race.markPractice('God mode');
  if (raceStart?.lapPenalty) race.markPractice('Jump start');
  if (activeState.armed && activeState.position) {
    const p = activeState.position;
    const event = race.update([p.x, p.y, p.z], now, raceStart?.ruleset);
    if (event.wrongSide) flashBanner('wrong-side', 'Wrong side · Round the marked side of the flag', 1500);
    if (racePursuitPace && event.passedGate != null) {
      // Check the final gate too, before any result is saved. The tracker
      // has already reset live splits on a completed lap.
      const splits = event.lapCompleted ? race.lastSplits : race.splits;
      const eliminated = checkPursuitElimination({ running: true, splits }, racePursuitPace);
      if (eliminated) return _finishDnf(eliminated.reason);
    }
    if (raceStart && !race.practiceReason) {
      raceTrace.update(activeState, now, event);
      if (event.started && startGhost) ghost.startRace(startGhost, raceTrace.originMs, now);
    }
    if (event.lapCompleted) {
      _completeLap(event, droneName);
      if (raceFinished) return;
      if (raceStart && raceModeConfig.mode === RaceMode.N_LAPS && !race.running) {
        raceTrace.pauseBetweenLaps();
        ghost.stopRace();
      } else if (raceStart && raceModeConfig.mode !== RaceMode.N_LAPS) {
        ghost.stopRace();
        if (race.running && !race.practiceReason) {
          raceTrace.rollover(race.lapStartMs);
          if (startGhost) ghost.startRace(startGhost, race.lapStartMs, now);
        } else raceTrace.reset();
      }
    }
  } else {
    race.breakSegment();
  }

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
  const guidanceOn = !!courseViz?.visible && (!raceStart || raceStart.isLive);
  updateRaceHud(snap, now, { practiceReason: race.practiceReason, timePenaltyMs: hudTimePenaltyMs, chevron: nextGateChevron, totalLaps, guidanceOn });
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
      (now - ghost.playStartMs) / 1000,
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
    _drillGatePassThisFrame = event.gateCredits || 0;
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
      if (changed) {
        saveProfile(playerProfile);
        campaignProgress(playerProfile);
      }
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
  updateGameModeHud({
    venue: raceWorld?.layout ? 'World Studio' : sceneFromQuery(window.location.search),
    droneName: activeConfig?.name || '',
    armed: isArmed(),
    altitudeM: (activeState?.position?.z ?? 0) - (sim?.sample_height?.(activeState?.position?.x ?? 0, activeState?.position?.y ?? 0) ?? 0),
    gamepadName: getActiveGamepad()?.id || '',
    osdEnabled: isOsdEnabled(),
    trainingActive: !!getActiveTrainingSession(),
  });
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
    courseViz.update(practice?.nextGate ?? _drillRace?.nextGate ?? race?.nextGate ?? 0, now, dronePosThree);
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
    if (!freestyleLine) renderer.hideWaypointMarkers();
    renderer.hideSpeedBurstIndicator();
  }

  if (frameDt > MAX_FRAME_DT) frameDt = MAX_FRAME_DT;
  const rawFrameDt = frameDt;

  // Step the FPV field pickup truck every frame (handles driving physics when in
  // Drive Mode, and smooth tailgate open/close + live wind anemometer/whip flags when parked).
  const gamepad = getActiveGamepad();
  const mapping = getControllerMapping();
  let rcInput = null;
  let rcActions = null;
  if (truckCtrl?.driving && gamepad && mapping) {
    rcInput = readInput();
    rcActions = mapping.getButtonActions(gamepad);
  }
  const truckState = truckCtrl?.update(rawFrameDt, gamepad, rcInput, rcActions) ?? null;

  // Autonomous Return-to-Truck landing sequence when pilot presses Tab mid-flight.
  if (droneRthToTruck && truckState?.tailgate_pose) {
    accumulator = 0;
    const rth = droneRthToTruck;
    const tp = truckState.tailgate_pose;
    const tx = tp.x;
    const ty = tp.y;
    const tz = tp.z + 0.05;
    const p = rth.pos;

    if (rth.phase === 'cruise') {
      const dx = tx - p.x;
      const dy = ty - p.y;
      const dist = Math.hypot(dx, dy);
      const stepH = Math.min(dist, rth.cruiseSpeed * rawFrameDt);
      if (dist > 0.12) {
        p.x += (dx / dist) * stepH;
        p.y += (dy / dist) * stepH;
      }
      // Clear local terrain safely while gliding home
      const localFloor = sim.sample_height(p.x, p.y) + 2.6;
      const targetZ = Math.max(rth.hoverZ, localFloor);
      p.z += (targetZ - p.z) * Math.min(1, rawFrameDt * 4.5);
      if (dist <= 0.35) rth.phase = 'descend';
    } else {
      p.x += (tx - p.x) * Math.min(1, rawFrameDt * 7.0);
      p.y += (ty - p.y) * Math.min(1, rawFrameDt * 7.0);
      p.z = Math.max(tz, p.z - Math.max(2.2, (p.z - tz) * 2.5) * rawFrameDt);
      if (p.z <= tz + 0.03) {
        // Touchdown on the open tailgate! Restore fly cam for later & hop into the truck!
        const prevCam = rth.prevCam;
        const aid = rth.aid;
        if (prevCam) renderer.setCameraMode(prevCam);
        enterTruckCabNow(aid);
        return;
      }
    }

    sim.set_drone_position(rth.aid, p.x, p.y, p.z);
    if (typeof sim.set_drone_yaw === 'function') {
      const heading = Math.atan2(tx - p.x, ty - p.y);
      sim.set_drone_yaw(rth.aid, rth.phase === 'cruise' ? heading : tp.yaw_rad);
    }
    const st = sim.get_drone_state(rth.aid);
    const cfg = getDroneConfig(rth.aid);
    if (st && cfg) {
      renderer.updateDrone(rth.aid, {
        ...st,
        position: { x: p.x, y: p.y, z: p.z },
        motors: (st.motors || []).map((m) => ({ ...m, current_rpm: 12000 })),
      }, cfg);
    }
    microTerrain?.update(p.x, p.y, { active: true });
    renderer.render();
    drawMinimap(sim, rth.aid, minimapGates, minimapPad, minimapPois, minimapLakes, minimapRiver);
    return;
  }

  // In Drive Mode: keep menus/windows/weather/audio working just like Flight Mode,
  // while keeping the drone stowed in the bed and steering inputs dedicated to the truck.
  if (truckCtrl?.driving && truckState) {
    accumulator = 0;
    const driveFrozen = loopState.paused || flightDialogOpen();
    setKeyboardPaused(true);
    setMotorAudioPaused(true);
    setWindAudioPaused(driveFrozen);
    setTruckAudioPaused(driveFrozen);

    // Drain menu-bar clicks & global window/tool shortcuts so Weather, Audio Mixer,
    // Sun, Settings, Controller Mapping, etc. all open and work identically while driving!
    const rawActions = consumeJustPressed();
    const DRONE_ONLY = new Set([
      'toggleArm', 'reset', 'switchCamera', 'cycleCinePreset',
      'toggleTurtleMode', 'cycleFlightMode', 'toggleAirmode',
      'quickRestartRace', 'raceReset', 'fix',
      'selectDrone0', 'selectDrone1', 'selectDrone2', 'selectDrone3',
      'selectDrone4', 'selectDrone5', 'selectDrone6', 'selectDrone7',
    ]);
    const driveActions = {};
    let hasDriveAction = false;
    for (const [k, v] of Object.entries(rawActions)) {
      if (v && !DRONE_ONLY.has(k)) {
        driveActions[k] = true;
        hasDriveAction = true;
      }
    }
    if (hasDriveAction) {
      _actionCtx.mapping = mapping;
      handleActions(driveActions, _actionCtx);
    }

    const activeDroneId = getActiveDroneId();
    const stow = truckState.bed_stow_pos;
    if (stow) {
      sim.set_drone_position(activeDroneId, stow[0], stow[1], stow[2]);
      if (typeof sim.set_drone_yaw === 'function') {
        sim.set_drone_yaw(activeDroneId, truckState.yaw_rad || 0);
      }
      const st = sim.get_drone_state(activeDroneId);
      const cfg = getDroneConfig(activeDroneId);
      if (st && cfg) {
        const oq = truckState.orientation;
        const stowedViewState = {
          ...st,
          position: { x: stow[0], y: stow[1], z: stow[2] },
          orientation: oq ? { x: oq[0], y: oq[1], z: oq[2], w: oq[3] } : st.orientation,
        };
        renderer.updateDrone(activeDroneId, stowedViewState, cfg);
      }
    }
    microTerrain?.update(truckState.position[0], truckState.position[1], { active: true });
    // Keep live ambient & wind audio active (realistically dampened inside the cab!).
    const inCab = truckCtrl.getCameraMode() === 'hood';
    const cabDamp = inCab ? 0.42 : 0.82;
    const truckSpeed = truckState.speed_m_s || 0;
    updateAmbientAudio({
      position: { x: truckState.position[0], y: truckState.position[1], z: truckState.position[2] },
      linear_velocity: { x: truckSpeed * cabDamp, y: 0, z: 0 },
    });
    updateWindAudio(truckSpeed * cabDamp, getWeatherWindSpeed() * cabDamp, 0);
    updateWeather(rawFrameDt);
    if (skyDome) skyDome.update(window.fpvWeatherState ?? null, rawFrameDt);
    renderer.render();
    drawMinimap(sim, activeDroneId, minimapGates, minimapPad, minimapPois, minimapLakes, minimapRiver);
    return;
  }

  accumulator += frameDt;

  // 1. Input: read gamepad + keyboard, dispatch actions.
  _tickInput(gamepad, mapping);

  // 2. Physics: sub-step accumulator loop + trajectory prediction.
  const activeDroneId = getActiveDroneId();
  // While the truck finishes braking after Park & Fly and the pilot hasn't armed
  // yet, keep the drone riding cleanly on the open tailgate deck and track the
  // roof VTX ground-station antenna to the truck's final stopping spot.
  if (droneRidingTailgate && truckState) {
    if (isArmed()) {
      droneRidingTailgate = false;
    } else if (truckState.tailgate_pose) {
      const tp = truckState.tailgate_pose;
      sim.set_drone_position(activeDroneId, tp.x, tp.y, tp.z + 0.04);
      if (typeof sim.set_drone_yaw === 'function') sim.set_drone_yaw(activeDroneId, tp.yaw_rad);
      const ant = truckCtrl?.getAntennaPosition();
      if (ant) renderer.setLinkWorld({ station: ant });
      if (truckState.speed_m_s < 0.05 && truckState.tailgate_open > 0.98) {
        droneRidingTailgate = false;
      }
    }
  }
  const { stepsThisFrame } = _tickPhysics(wallMs, frameDt, activeDroneId);
  // Races, drills, ghost poses and scores all follow the same stepped time.
  // Replay can run while the physics is paused, so it keeps the render delta.
  // Full-screen menu art covers the canvas. Leave input polling and the
  // pause state live, without spending GPU time on an obscured world.
  if (isFlightMenuOpen()) return;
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
      !_firstFlightTriggered && !raceStart && !getActiveTrainingSession() && !freestyle?.isActive() && !freestyleLine &&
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

  if (linePlayback && activeConfig) {
    const frame = linePlayback.step(replayDt);
    if (frame?.pose) {
      const motorCount = activeConfig.motors?.length || 4;
      const synthState = {
        ...activeState,
        position: frame.pose.position,
        orientation: frame.pose.orientation,
        linear_velocity: frame.velocity,
        angular_velocity: { x: 0, y: 0, z: 0 },
        motors: Array.from({ length: motorCount }, () => ({ current_rpm: 18000, target_rpm: 18000 })),
        armed: true,
        crashed: false,
      };
      renderer.updateDrone(activeDroneId, synthState, activeConfig);
      activeState = synthState;
      const camLabel = renderer.getCameraMode() === 'fpv' ? 'FPV' : 'Chase';
      freestyleLineView?.updatePlayback(frame, camLabel);
    }
  }

  // Freestyle Trickline: tick the trick scorer + callouts when a run is live.
  if (stepsThisFrame && freestyle && activeState) freestyle.update(activeState, frameDt, now);

  // Passive Free Flight Freestyle Flow detector + unobtrusive HUD pill.
  if (freestyleFlow && activeState) {
    const showFlow = shouldShowFreestyleFlow({
      enabled: isFreestyleFlowEnabled(),
      raceActive: !!(raceStart || race?.running),
      trainingActive: !!getActiveTrainingSession(),
      tricklineActive: !!freestyle?.isActive?.() || !!freestyleLine,
    });
    if (showFlow) {
      if (stepsThisFrame) freestyleFlow.update(activeState, frameDt, now);
      updateFreestyleFlowHud(freestyleFlow.getState(now), { visible: true });
    } else {
      updateFreestyleFlowHud(null, { visible: false });
    }
  }

  // 3. Race / Freestyle Line / Sector Practice.
  if (freestyleLine) tickFreestyleLine(activeState, frameDt, now, stepsThisFrame);
  else if (practice) tickSectorPractice(activeState, now, stepsThisFrame);
  else if (stepsThisFrame) _tickRace(activeState, activeConfig, now);

  // 4. Training: drill eval, HUD, 3-D markers.
  if (stepsThisFrame) _tickTraining(activeState, frameDt, now);

  // Update deterministic 64x64 m micro-terrain around the drone during low-altitude flight.
  if (microTerrain && activeState?.position) {
    const px = activeState.position.x;
    const py = activeState.position.y;
    const pz = activeState.position.z;
    const gH = sim.sample_height(px, py);
    const agl = pz - gH;
    microTerrain.update(px, py, { active: agl < 48 });
  }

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
