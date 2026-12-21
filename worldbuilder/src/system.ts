import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import "./system.css";
import { app, full, shouldOpenSystemOnBoot } from "./state/workbook";
import { applySeed, go, invalidate, notice } from "./main";
import {
  cancelPrewarm,
  getPrewarmStatus,
  hasMatchingPrewarm,
  onDisk,
  prewarmPlanet,
  requestDisk,
  resetWorker,
} from "./worker-client";
import { input } from "./ui/common";
import { $ } from "./view";

type PlanetKind =
  | "rocky"
  | "super_earth"
  | "ocean_world"
  | "ice_giant"
  | "gas_giant";

type DiskImpact = {
  at_myr: number;
  mass_ratio: number;
  angle_deg: number;
  energy_rel: number;
  water_delivered: number;
};

type DiskPlanet = {
  index: number;
  id: number;
  label: string;
  kind: PlanetKind;
  selectable: boolean;
  semi_major_au: number;
  eccentricity: number;
  inclination_deg: number;
  phase_rad: number;
  x0: number;
  y0: number;
  z0: number;
  vx0: number;
  vy0: number;
  vz0: number;
  temp_k: number;
  mass_earth: number;
  radius_km: number;
  radius_vis: number;
  core_iron_fraction: number;
  water_mass_frac: number;
  ocean_frac: number;
  axial_tilt_deg: number;
  rotation_period_hr: number;
  mantle_heat_mult: number;
  eq_temp_c: number;
  flux_wm2: number;
  year_days: number;
  lumpiness: number;
  ring_inner_r: number;
  ring_outer_r: number;
  ring_opacity: number;
  ring_kind: number;
  habitable_score: number;
  in_habitable_zone: boolean;
  mergers: number;
  giant_impact: DiskImpact | null;
  bombardment_tail: number;
  impacts: DiskImpact[];
};

type MergerFlash = {
  at_myr: number;
  x_au: number;
  y_au: number;
  z_au: number;
  vx: number;
  vy: number;
  vz: number;
  energy: number;
};

type DiskSummary = {
  seed: string;
  cache_key: string;
  star_mass_solar: number;
  star_temp_k: number;
  star_luminosity: number;
  star_radius_solar: number;
  star_spectral_class: string;
  star_lifetime_gyr: number;
  metallicity: number;
  disk_mass: number;
  start_myr: number;
  end_myr: number;
  hz_inner_au: number;
  hz_outer_au: number;
  r_min_au: number;
  r_max_au: number;
  initial_snow_line_au: number;
  final_snow_line_au: number;
  orb_gm_scale: number;
  sim_dt_scale: number;
  ring_radii_au: number[];
  planets: DiskPlanet[];
  default_planet: number;
  flashes: MergerFlash[];
  frame_count: number;
};

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const START_MYR = -100.0;
let joinMyr = -2.3;
let joinFrameIdx = 0;
const PLAY_PREZERO_SEC = 28.0;
const RATE_AT_ZERO = 1.0 / (60.0 * 1e6); // 1 year per real minute in Myr/s
const SCALE_ANIM_MS = 1350;
const R_SCALE = 2.8;
const R_EXP = 0.62;
const AU_KM = 149597870.7;
const SOLAR_RADIUS_AU = 696340 / AU_KM;
const EJECTA_COUNT = 256;
let trueScaleTarget = false;
let scaleBlend = 0.0; // 0.0 = Not to scale, 1.0 = True 1:1
let scaleAnimFrom = 0.0;
let scaleAnimStart = 0.0;
let scaleAnimating = false;
let scaleCamFromDist = 26.0;
let scaleCamToDist = 26.0;
const scaleCamDir = new T.Vector3(0, 0.55, 0.835).normalize();
let scaleCamTrackSelected = false;
const mapR = (au: number) =>
  R_SCALE * Math.pow(Math.max(au, 0.005), R_EXP + (1.0 - R_EXP) * scaleBlend);
const fmt = (v: number, digits = 3) =>
  v.toLocaleString("en-US", { maximumSignificantDigits: digits });

const KIND_LABELS: Record<PlanetKind, string> = {
  rocky: "Rocky",
  super_earth: "Super-Earth",
  ocean_world: "Ocean world",
  ice_giant: "Ice giant",
  gas_giant: "Gas giant",
};

const RING_LABELS = [
  "None",
  "Silicate debris disk",
  "Circumplanetary dust plane",
  "Icy ring system",
];

// Deterministic hash (no golden-ratio correlation).
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// Unified C²-smooth log-rate deceleration curve across [-100 Myr -> 0 -> +∞):
// Steady dramatic pace through nebula collapse & giant impacts (~5.5 Myr/s),
// then smoothly glides in log space (Myr/s -> kyr/s -> yr/s -> 1.0 yr/min)
// over the final ~11 seconds and continues forever at 1.0 yr/min.
const TIME_SAMPLES = 1024;
const R_HI_GUESS = 5.5;
const smooth01 = (x: number) => {
  const c = Math.max(0, Math.min(1, x));
  return c * c * c * (c * (c * 6 - 15) + 10); // C² quintic smoothstep
};
const rawRateUnnorm = (u: number) => {
  const w = 1.0 - smooth01((u - 0.58) / 0.42);
  return Math.exp(
    Math.log(RATE_AT_ZERO) + (Math.log(R_HI_GUESS) - Math.log(RATE_AT_ZERO)) * w,
  );
};
const TIME_TABLE = new Float64Array(TIME_SAMPLES + 1);
const RATE_TABLE = new Float64Array(TIME_SAMPLES + 1);
{
  let acc = 0;
  const ds = PLAY_PREZERO_SEC / TIME_SAMPLES;
  for (let i = 0; i <= TIME_SAMPLES; i++) {
    const u = i / TIME_SAMPLES;
    const r = rawRateUnnorm(u);
    RATE_TABLE[i] = r;
    if (i > 0) {
      acc += 0.5 * (RATE_TABLE[i - 1] + r - 2 * RATE_AT_ZERO) * ds;
    }
    TIME_TABLE[i] = acc;
  }
  const excessTarget = Math.abs(START_MYR) - RATE_AT_ZERO * PLAY_PREZERO_SEC;
  const norm = excessTarget / Math.max(acc, 1e-12);
  for (let i = 0; i <= TIME_SAMPLES; i++) {
    const s = (i / TIME_SAMPLES) * PLAY_PREZERO_SEC;
    RATE_TABLE[i] = RATE_AT_ZERO + (RATE_TABLE[i] - RATE_AT_ZERO) * norm;
    TIME_TABLE[i] = START_MYR + TIME_TABLE[i] * norm + RATE_AT_ZERO * s;
  }
  TIME_TABLE[0] = START_MYR;
  TIME_TABLE[TIME_SAMPLES] = 0.0;
}

function sToTimeMyr(s: number): number {
  if (s <= 0) return START_MYR;
  if (s >= PLAY_PREZERO_SEC) return RATE_AT_ZERO * (s - PLAY_PREZERO_SEC);
  const f = (s / PLAY_PREZERO_SEC) * TIME_SAMPLES;
  const i = Math.min(TIME_SAMPLES - 1, Math.floor(f));
  const a = f - i;
  return TIME_TABLE[i] + (TIME_TABLE[i + 1] - TIME_TABLE[i]) * a;
}

function rawRateAtS(s: number): number {
  if (s <= 0) return RATE_TABLE[0];
  if (s >= PLAY_PREZERO_SEC) return RATE_AT_ZERO;
  const f = (s / PLAY_PREZERO_SEC) * TIME_SAMPLES;
  const i = Math.min(TIME_SAMPLES - 1, Math.floor(f));
  const a = f - i;
  return RATE_TABLE[i] + (RATE_TABLE[i + 1] - RATE_TABLE[i]) * a;
}

function timeMyrToS(tMyr: number): number {
  if (tMyr >= 0) return PLAY_PREZERO_SEC + tMyr / RATE_AT_ZERO;
  if (tMyr <= START_MYR) return 0;
  let lo = 0;
  let hi = TIME_SAMPLES;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (TIME_TABLE[mid] <= tMyr) lo = mid;
    else hi = mid;
  }
  const t0 = TIME_TABLE[lo];
  const t1 = TIME_TABLE[hi];
  const a = t1 > t0 ? (tMyr - t0) / (t1 - t0) : 0;
  return ((lo + a) / TIME_SAMPLES) * PLAY_PREZERO_SEC;
}

function currentRateMyrPerSec(s: number): number {
  return rawRateAtS(s) * speed;
}

let joinS = timeMyrToS(joinMyr);
let joinRate = rawRateAtS(joinS);
let orbYearsTable = new Float64Array(TIME_SAMPLES + 1);
let orbYearsAtZero = 0;
let orbJoinScaleCached = "";

function rebuildOrbYearsTable(orbGmScale: number, simDtScale: number) {
  const key = `${orbGmScale}|${simDtScale}|${joinS.toFixed(6)}`;
  if (key === orbJoinScaleCached) return;
  orbJoinScaleCached = key;
  const vJoin = (Math.sqrt(orbGmScale) * simDtScale / (Math.PI * 2)) * joinRate; // yr/s at joinS
  const logJoin = Math.log(Math.max(joinRate, RATE_AT_ZERO * 1.01));
  const logZero = Math.log(RATE_AT_ZERO);
  const logSpan = Math.max(logJoin - logZero, 1e-6);
  const yrPerSecAt = (s: number) => {
    const r = rawRateAtS(s);
    const frac = Math.max(0, Math.min(1, (Math.log(Math.max(r, RATE_AT_ZERO)) - logZero) / logSpan));
    return (1 / 60) * Math.pow(Math.max(vJoin * 60, 1), frac);
  };
  let acc = 0;
  const span = Math.max(PLAY_PREZERO_SEC - joinS, 1e-6);
  const ds = span / TIME_SAMPLES;
  let prev = yrPerSecAt(joinS);
  orbYearsTable[0] = 0;
  for (let i = 1; i <= TIME_SAMPLES; i++) {
    const cur = yrPerSecAt(joinS + i * ds);
    acc += 0.5 * (prev + cur) * ds;
    orbYearsTable[i] = acc;
    prev = cur;
  }
  orbYearsAtZero = acc;
}

function orbYearsFromS(s: number): number {
  if (s <= joinS) return 0;
  if (s >= PLAY_PREZERO_SEC) return orbYearsAtZero + (s - PLAY_PREZERO_SEC) / 60.0;
  const span = Math.max(PLAY_PREZERO_SEC - joinS, 1e-6);
  const f = ((s - joinS) / span) * TIME_SAMPLES;
  const i = Math.min(TIME_SAMPLES - 1, Math.floor(f));
  const a = f - i;
  return orbYearsTable[i] + (orbYearsTable[i + 1] - orbYearsTable[i]) * a;
}

function formatAge(tMyr: number): string {
  const abs = Math.abs(tMyr);
  const sign = tMyr < -1e-9 ? "−" : tMyr > 1e-9 ? "+" : "";
  if (abs >= 0.5) return `${sign}${abs.toFixed(1)} Myr`;
  const kyr = abs * 1000;
  if (kyr >= 1.0) return `${sign}${kyr.toFixed(1)} kyr`;
  const yr = abs * 1e6;
  return `${sign}${yr.toFixed(yr >= 100 ? 0 : 2)} yr`;
}

function formatRate(myrPerSec: number): string {
  if (myrPerSec >= 0.5) return `${myrPerSec.toFixed(1)} Myr/s`;
  const kyrPerSec = myrPerSec * 1000;
  if (kyrPerSec >= 1.0) return `${kyrPerSec.toFixed(1)} kyr/s`;
  const yrPerSec = myrPerSec * 1e6;
  if (yrPerSec >= 1.0) return `${yrPerSec.toFixed(0)} yr/s`;
  return `${(yrPerSec * 60).toFixed(1)} yr/min`;
}

// Build DOM overlay inside #viewport.
const panel = document.createElement("section");
panel.id = "system";
panel.hidden = true;
panel.setAttribute("aria-label", "Protoplanetary disk and planet selection");
panel.innerHTML = `
<canvas class="sys-canvas" aria-label="3D solar-centric protoplanetary disk simulation"></canvas>
<div class="sys-head">
  <div class="sys-title">
    <small>GENESIS &nbsp;/&nbsp; PROTOPLANETARY SYSTEM</small>
    <div class="sys-seed-row">
      <strong id="sysSeed"></strong>
      <button id="sysRandom" title="Generate a new star system">New seed</button>
    </div>
  </div>
  <div class="sys-clock">
    <span id="sysPhase">Protostellar nebula collapse</span>
    <b id="sysAge">−100.0 Myr</b>
    <em id="sysRate">5.5 Myr/s</em>
    <small id="sysScaleNote" class="sys-scale-note">Not to scale · exaggerated</small>
  </div>
  <div class="sys-head-actions">
    <button id="sysScale" aria-pressed="false" title="Switch between visual (exaggerated) scale and true 1:1 AU distances and planet radii">Not to scale</button>
    <button id="sysGuides" aria-pressed="true" title="Toggle orbit, habitable zone, and snow line guides">Guides</button>
    <button id="leaveSystem" title="Skip to the default planet">Skip to planet</button>
  </div>
</div>
<aside id="sysCard" class="sys-card" aria-live="polite" hidden></aside>
<div class="sys-loading" id="sysLoading">Simulating 100 Myr accretion…</div>
<div class="sys-bottom">
  <div id="sysPlanets" class="sys-planets" role="tablist" aria-label="Star and formed planets"></div>
  <div class="sys-controls">
    <button id="orbitMotion" aria-label="Play or pause formation">Pause</button>
    <button id="sysReplay" aria-label="Replay from −100 Myr">Replay</button>
    <select id="sysSpeed" aria-label="Formation playback speed">
      <option value="0.5">0.5×</option>
      <option value="1" selected>1×</option>
      <option value="2">2×</option>
      <option value="4">4×</option>
    </select>
    <input id="sysScrub" type="range" min="0" max="${PLAY_PREZERO_SEC}" step="0.02" value="0" aria-label="Formation timeline from −100 Myr to 0" />
    <span id="orbitalFacts" class="sys-facts"></span>
  </div>
</div>`;
$("viewport").append(panel);

const canvas = panel.querySelector("canvas")!;
const seedEl = $("sysSeed");
const phaseEl = $("sysPhase");
const ageEl = $("sysAge");
const rateEl = $("sysRate");
const cardEl = $("sysCard");
const loadingEl = $("sysLoading");
const planetsEl = $("sysPlanets");
const playBtn = $("orbitMotion");
const replayBtn = $("sysReplay");
const speedSel = $<HTMLSelectElement>("sysSpeed");
const scrub = $<HTMLInputElement>("sysScrub");
const factsEl = $("orbitalFacts");
const leaveBtn = $("leaveSystem");
const randomBtn = $("sysRandom");
const guidesBtn = $("sysGuides");
const scaleBtn = $("sysScale");
const scaleNoteEl = $("sysScaleNote");

// Simulation state.
let summary: DiskSummary | undefined;
let framesBuf: Float32Array | undefined;
let frameCount = 0;
let rings = 64;
let maxBodies = 56;
let nSwarm = 1200;
let bodyStride = 12;
let perFrame = 0;
let maxGasWeighted = 0.01;
let maxDustWeighted = 0.001;

let timelineS = 0;
let timeMyr = START_MYR;
let paused = false;
let speed = 1;
let showGuides = true;
let raf = 0;
let lastNow = 0;
let needsResize = true;
let hadEjecta = false;
let lastAgeText = "";
let lastRateText = "";
let lastPhaseText = "";
let lastScrubStr = "";
let lastHudMs = 0;
let hudDirty = true;
let prewarmSwitchTimer = 0;
function formatSimulateLabel(planetIndex: number): string {
  const st = getPrewarmStatus();
  if (st && st.planetIndex === planetIndex) {
    if (st.done) return "Simulate this planet · Ready (instant) →";
    if (st.frames > 0) {
      return `Simulate this planet · ${Math.min(99, st.frames)}% precomputed →`;
    }
  }
  return "Simulate this planet (t = 0) →";
}
window.addEventListener("wb:prewarm", () => {
  const btn = cardEl.querySelector<HTMLButtonElement>("#sysSimulate");
  if (!btn || selectedIdx < 0) return;
  const label = formatSimulateLabel(selectedIdx);
  if (btn.textContent !== label) btn.textContent = label;
});
if (typeof ResizeObserver !== "undefined") {
  new ResizeObserver(() => {
    needsResize = true;
  }).observe(canvas);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    lastNow = performance.now();
    needsResize = true;
    hudDirty = true;
  }
});
let selectedIdx = -1; // -1 = Star, 0..N-1 = planet index in summary.planets
let hoveredIdx = -2; // -2 = none, -1 = star, >=0 = body id
let activeKey = "";
let swooping = false;
let swoopStart = 0;
const swoopFrom = new T.Vector3();
const swoopTo = new T.Vector3();
const swoopTargetFrom = new T.Vector3();
const swoopTargetTo = new T.Vector3();
let swoopCallback: (() => void) | undefined;
const prevTrackedPos = new T.Vector3();
let trackingActive = false;
let cameraFocusLerp = 0;
const cameraGoalOffset = new T.Vector3();

// Lazy-initialized Three.js scene.
let renderer: T.WebGLRenderer | undefined;
let scene: T.Scene;
let camera: T.PerspectiveCamera;
let controls: OrbitControls;
let starMesh: T.Mesh;
let starMat: T.ShaderMaterial;
let starHitMesh: T.Mesh;
let starHalo: T.Sprite;
let diskMeshA: T.Mesh;
let diskMeshB: T.Mesh;
let diskMat: T.ShaderMaterial;
let diskTex: T.DataTexture;
let diskTexData: Uint8Array;
let snowRing: T.LineLoop;
let hzBand: T.Mesh;
let swarmPoints: T.Points;
let swarmPos: Float32Array;
let swarmCol: Float32Array;
let swarmSize: Float32Array;
let swarmInitR: Float32Array;
let swarmInitPhi: Float32Array;
let swarmInitZ: Float32Array;
let swarmInitIce: Float32Array;
let ejectaPoints: T.Points;
let ejectaPos: Float32Array;
let ejectaCol: Float32Array;
let ejectaSize: Float32Array;
let ejectaAlpha: Float32Array;
let bodyGroup: T.Group;
let bodyMeshes: T.Mesh[] = [];
let bodyMats: T.ShaderMaterial[] = [];
let ringMeshes: T.Mesh[] = [];
let ringMats: T.ShaderMaterial[] = [];
let orbitLinesGroup: T.Group;
let selectRing: T.Mesh;
let planetHitTargets: { id: number; mesh: T.Mesh }[] = [];
type KeplerOrbit = {
  a: number;
  b: number;
  e: number;
  m0: number;
  mJoin: number;
  periodYr: number;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  valid: boolean;
  r0: number;
  phi0: number;
  phiJoin: number;
  z0: number;
};
let planetOrbits: KeplerOrbit[] = [];
const raycaster = new T.Raycaster();
const pointerNdc = new T.Vector2();
const tmpVec = new T.Vector3();

function starTint(tempK: number) {
  if (tempK > 7200) return new T.Color("#a8d4ff");
  if (tempK > 6000) return new T.Color("#f0f4ff");
  if (tempK > 4900) return new T.Color("#ffe5bd");
  if (tempK > 3800) return new T.Color("#ffb474");
  return new T.Color("#ff7850");
}

function makeCirclePoints(r: number, segs = 128) {
  const pts: T.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new T.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
  }
  return pts;
}

function makeHaloTexture() {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(
    size / 2,
    size / 2,
    2,
    size / 2,
    size / 2,
    size / 2,
  );
  grad.addColorStop(0, "rgba(255,252,240,1)");
  grad.addColorStop(0.11, "rgba(255,232,188,0.82)");
  grad.addColorStop(0.32, "rgba(255,180,108,0.20)");
  grad.addColorStop(0.68, "rgba(255,140,70,0.04)");
  grad.addColorStop(1, "rgba(255,120,50,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new T.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function makePointShader(
  softness: number,
  withAlphaAttr = false,
  sizeScale = 180.0,
  minPx = 1.0,
  maxPx = 12.0,
) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: Math.min(2, devicePixelRatio) },
    },
    vertexShader: `
      attribute float aSize;
      ${withAlphaAttr ? "attribute float aAlpha;" : ""}
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uPixelRatio;
      void main() {
        vColor = color;
        vAlpha = ${withAlphaAttr ? "aAlpha" : "1.0"};
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelRatio * ${sizeScale.toFixed(1)} / max(-mv.z, 1.0), ${minPx.toFixed(1)}, ${maxPx.toFixed(1)});
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r2 = dot(uv, uv);
        if (r2 > 0.25) discard;
        float falloff = exp(-r2 * ${softness.toFixed(1)}) * smoothstep(0.25, 0.08, r2);
        gl_FragColor = vec4(vColor, falloff * vAlpha);
      }
    `,
    vertexColors: true,
  });
}

function createPlanetMaterial() {
  return new T.ShaderMaterial({
    uniforms: {
      uSeed: { value: 1.0 },
      uLump: { value: 0.0 },
      uTempK: { value: 300.0 },
      uWater: { value: 0.0 },
      uKind: { value: 0.0 },
      uSpin: { value: 0.0 },
      uSelected: { value: 0.0 },
    },
    vertexShader: `
      uniform float uSeed;
      uniform float uLump;
      uniform float uSpin;
      varying vec3 vLocalDir;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      float lumpField(vec3 p) {
        float s = uSeed * 0.73;
        float n = 0.45 * sin(p.x * 2.1 + s) * cos(p.y * 1.9 - s * 0.5)
                + 0.30 * sin(p.z * 3.1 + p.x * 2.3 + s * 1.3)
                + 0.18 * cos(p.y * 4.4 - p.z * 3.8 + s * 2.1)
                + 0.10 * sin(p.x * 6.8 + p.y * 5.7 + p.z * 6.1 + s * 3.3);
        return n;
      }
      void main() {
        vec3 n = normalize(position);
        float c = cos(uSpin), sn = sin(uSpin);
        vec3 rotN = vec3(c * n.x - sn * n.z, n.y, sn * n.x + c * n.z);
        vLocalDir = rotN;
        float disp = 1.0 + uLump * 0.36 * lumpField(n);
        vec3 displaced = position * max(0.55, disp);
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uSeed;
      uniform float uLump;
      uniform float uTempK;
      uniform float uWater;
      uniform float uKind;
      uniform float uSelected;
      varying vec3 vLocalDir;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float vnoise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
              mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
              mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
      float fbm(vec3 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p *= 2.07;
          a *= 0.5;
        }
        return v;
      }
      void main() {
        // Blend geometric faceted normal with smooth sphere normal so lumpy bodies catch crisp light!
        vec3 fN = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
        vec3 N = normalize(mix(normalize(vNormalW), fN, clamp(uLump * 1.15, 0.0, 0.88)));
        vec3 L = normalize(-vWorldPos);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndl = max(dot(N, L), 0.0);
        float lit = smoothstep(-0.08, 0.08, dot(normalize(vNormalW), L)) * ndl;

        vec3 p = vLocalDir * 3.2 + vec3(uSeed * 1.7);
        float n = fbm(p);
        vec3 albedo;
        vec3 atmoCol = vec3(0.45, 0.68, 0.95);
        float atmoAmt = 0.0;

        if (uKind > 3.5) {
          // Banded gas giant.
          float bands = sin(vLocalDir.y * 17.0 + n * 2.8) * 0.5 + 0.5;
          albedo = mix(vec3(0.46, 0.34, 0.25), vec3(0.84, 0.72, 0.54), bands);
          albedo = mix(albedo, vec3(0.72, 0.45, 0.29), smoothstep(0.62, 0.85, n) * 0.45);
          atmoCol = vec3(0.86, 0.74, 0.58);
          atmoAmt = 0.28;
        } else if (uKind > 2.5) {
          // Ice giant.
          float bands = sin(vLocalDir.y * 11.0 + n * 1.6) * 0.5 + 0.5;
          albedo = mix(vec3(0.20, 0.42, 0.68), vec3(0.46, 0.70, 0.86), bands);
          atmoCol = vec3(0.42, 0.76, 1.0);
          atmoAmt = 0.35;
        } else if (uWater > 0.008) {
          // Ocean world with subtle cloud bands.
          float cloud = smoothstep(0.56, 0.80, fbm(p * 1.3 + vec3(2.1)));
          albedo = mix(vec3(0.05, 0.16, 0.30), vec3(0.11, 0.31, 0.45), n);
          albedo = mix(albedo, vec3(0.84, 0.88, 0.92), cloud * 0.44);
          atmoAmt = 0.36;
        } else if (uWater > 0.00025) {
          // Earth-like rocky world.
          float land = smoothstep(0.48, 0.56, n);
          vec3 sea = vec3(0.05, 0.15, 0.28);
          vec3 rock = mix(vec3(0.26, 0.30, 0.20), vec3(0.46, 0.39, 0.30), fbm(p * 2.1));
          albedo = mix(sea, rock, land);
          float cloud = smoothstep(0.58, 0.82, fbm(p * 1.4 - vec3(1.4)));
          albedo = mix(albedo, vec3(0.86, 0.89, 0.92), cloud * 0.40);
          atmoAmt = 0.32;
        } else {
          // Dry cratered silicate/iron rubble & rocky crust.
          albedo = mix(vec3(0.18, 0.15, 0.13), vec3(0.48, 0.39, 0.32), n);
        }

        // Cooling crust darkens toward basaltic slag before lava fissures glow through.
        float heat = clamp((uTempK - 820.0) / 2200.0, 0.0, 1.0);
        if (heat > 0.01) {
          vec3 basalt = mix(vec3(0.16, 0.12, 0.10), vec3(0.09, 0.07, 0.06), n);
          albedo = mix(albedo, basalt, smoothstep(0.0, 0.35, heat));
        }

        // Real directional starlight + faint reflected ambient + Fresnel rim.
        vec3 col = albedo * (0.018 + lit * 1.32);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        col += atmoCol * fres * atmoAmt * (0.12 + ndl * 0.92);

        // Molten magma ocean & glowing impact fissures when hot (> 820 K).
        if (heat > 0.01) {
          float crack = smoothstep(0.54 - heat * 0.30, 0.72 - heat * 0.20, fbm(p * 2.1));
          vec3 lava = mix(vec3(0.82, 0.21, 0.05), vec3(1.0, 0.70, 0.28), heat);
          col = mix(col, lava * (0.62 + heat * 0.85), crack * clamp(heat * 1.05, 0.0, 0.88));
        }
        // Very subtle highlight rim only when hovered/selected.
        col += vec3(0.42, 0.89, 0.78) * fres * uSelected * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function createRingMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: {
      uInner: { value: 1.4 },
      uOuter: { value: 3.0 },
      uOpacity: { value: 0.0 },
      uSilicate: { value: 0.0 },
      uSeed: { value: 1.0 },
      uPlanetPos: { value: new T.Vector3() },
      uPlanetRadius: { value: 0.15 },
    },
    vertexShader: `
      varying vec2 vLocal;
      varying vec3 vWorldPos;
      void main() {
        vLocal = position.xy;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uInner;
      uniform float uOuter;
      uniform float uOpacity;
      uniform float uSilicate;
      uniform float uSeed;
      uniform vec3 uPlanetPos;
      uniform float uPlanetRadius;
      varying vec2 vLocal;
      varying vec3 vWorldPos;
      void main() {
        float r = length(vLocal);
        if (r < uInner || r > uOuter || uOpacity <= 0.005) discard;
        float u = (r - uInner) / max(uOuter - uInner, 0.001);
        float edge = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.85, 1.0, u));
        // Multi-band concentric ringlets with Cassini-like gaps.
        float bands = 0.55
          + 0.25 * sin(u * 38.0 + uSeed * 3.1)
          + 0.18 * sin(u * 92.0 - uSeed * 1.7)
          + 0.12 * cos(u * 17.0 + uSeed);
        float gap = smoothstep(0.04, 0.08, abs(u - 0.58));
        float ang = atan(vLocal.y, vLocal.x);
        float shear = 0.88 + 0.12 * sin(ang * 4.0 + u * 24.0 + uSeed);
        float dens = clamp(bands * gap * shear * edge, 0.0, 1.0);

        // True geometric shadow cast by the planet sphere onto its own ring!
        vec3 toStar = normalize(-uPlanetPos);
        vec3 rel = vWorldPos - uPlanetPos;
        float proj = dot(rel, toStar);
        float shadow = 1.0;
        if (proj < 0.0) {
          vec3 perp = rel - toStar * proj;
          float d = length(perp);
          shadow = smoothstep(uPlanetRadius * 0.90, uPlanetRadius * 1.06, d);
        }

        vec3 iceCol = mix(vec3(0.46, 0.52, 0.62), vec3(0.82, 0.77, 0.68), 0.5 + 0.5 * sin(u * 12.0));
        vec3 silCol = mix(vec3(0.75, 0.30, 0.12), vec3(1.0, 0.66, 0.30), 0.5 + 0.5 * sin(u * 16.0));
        vec3 col = mix(iceCol * (0.04 + 0.96 * shadow), silCol * (0.55 + 0.45 * shadow), uSilicate);
        gl_FragColor = vec4(col, dens * uOpacity);
      }
    `,
  });
}

function ensureScene() {
  if (renderer) return;
  renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x03050a, 1);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  scene = new T.Scene();
  camera = new T.PerspectiveCamera(44, 16 / 9, 0.02, 420);
  camera.position.set(0, 14.5, 22.0);

  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 0.35;
  controls.maxDistance = 68.0;
  controls.target.set(0, 0, 0);
  controls.addEventListener("start", () => {
    cameraFocusLerp = 0;
  });

  // Background starfield: soft circular airy-disk ShaderMaterial (zero squares!).
  const starCount = 1200;
  const sPos = new Float32Array(starCount * 3);
  const sCol = new Float32Array(starCount * 3);
  const sSize = new Float32Array(starCount);
  for (let i = 0; i < starCount; i++) {
    const u = hash(i * 2 + 1) * 2 - 1;
    const phi = hash(i * 2 + 2) * Math.PI * 2;
    const r = 140 + hash(i * 3 + 5) * 90;
    const rad = Math.sqrt(Math.max(0, 1 - u * u));
    sPos[i * 3] = r * rad * Math.cos(phi);
    sPos[i * 3 + 1] = r * u;
    sPos[i * 3 + 2] = r * rad * Math.sin(phi);
    const bright = 0.32 + 0.68 * Math.pow(hash(i * 5 + 7), 1.6);
    const cool = hash(i * 7 + 11);
    sCol[i * 3] = bright * (0.86 + 0.14 * (1 - cool));
    sCol[i * 3 + 1] = bright * 0.92;
    sCol[i * 3 + 2] = bright * (0.86 + 0.14 * cool);
    sSize[i] = 1.6 + 2.8 * Math.pow(hash(i * 11 + 3), 2.2);
  }
  const sGeo = new T.BufferGeometry();
  sGeo.setAttribute("position", new T.BufferAttribute(sPos, 3));
  sGeo.setAttribute("color", new T.BufferAttribute(sCol, 3));
  sGeo.setAttribute("aSize", new T.BufferAttribute(sSize, 1));
  scene.add(new T.Points(sGeo, makePointShader(18.0, false, 165.0, 1.0, 9.0)));

  // Central protostar: animated solar granulation shader + limb darkening.
  starMat = new T.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTint: { value: new T.Color("#ffdca6") },
      uCollapse: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vLocal;
      varying vec3 vWorldPos;
      void main() {
        vLocal = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTint;
      uniform float uCollapse;
      varying vec3 vNormalW;
      varying vec3 vLocal;
      varying vec3 vWorldPos;
      float gnoise(vec3 p) {
        return sin(p.x * 9.0 + uTime * 0.5) * cos(p.y * 8.3 - uTime * 0.35)
             + 0.5 * sin(p.z * 14.0 + p.x * 11.0 + uTime * 0.7)
             + 0.25 * cos(p.y * 21.0 - p.z * 18.0 - uTime * 0.9);
      }
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float mu = max(dot(normalize(vNormalW), V), 0.0);
        float gran = 0.88 + 0.14 * gnoise(vLocal * 1.4);
        vec3 youngTint = mix(uTint, vec3(1.0, 0.68, 0.42), uCollapse * 0.45);
        vec3 core = mix(youngTint * 0.72, vec3(1.0, 0.99, 0.96), pow(mu, 0.55));
        float lum = mix(1.35, 1.05, uCollapse);
        gl_FragColor = vec4(core * gran * lum, 1.0);
      }
    `,
  });
  starMesh = new T.Mesh(new T.SphereGeometry(0.66, 36, 28), starMat);
  scene.add(starMesh);

  // Invisible enlarged hit target for easy star clicking.
  starHitMesh = new T.Mesh(
    new T.SphereGeometry(1.45, 16, 12),
    new T.MeshBasicMaterial({ visible: false }),
  );
  scene.add(starHitMesh);

  starHalo = new T.Sprite(
    new T.SpriteMaterial({
      map: makeHaloTexture(),
      color: 0xffc686,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  );
  starHalo.scale.set(5.8, 5.8, 1);
  scene.add(starHalo);

  // Volumetric ALMA-style protoplanetary disk (2 vertically offset layers).
  diskTexData = new Uint8Array(64 * 4);
  diskTex = new T.DataTexture(diskTexData, 64, 1, T.RGBAFormat);
  diskTex.magFilter = T.LinearFilter;
  diskTex.minFilter = T.LinearFilter;
  diskTex.wrapS = T.ClampToEdgeWrapping;
  diskTex.wrapT = T.ClampToEdgeWrapping;
  diskTex.needsUpdate = true;

  diskMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    uniforms: {
      uSigma: { value: diskTex },
      uTime: { value: 0 },
      uSnow: { value: mapR(3.5) },
      uRMin: { value: 0.08 },
      uRMax: { value: 22.0 },
      uStarTint: { value: new T.Color("#ffd29a") },
      uCollapse: { value: 0.0 },
      uScaleBlend: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPos = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uSigma;
      uniform float uTime;
      uniform float uSnow;
      uniform float uRMin;
      uniform float uRMax;
      uniform vec3 uStarTint;
      uniform float uCollapse;
      uniform float uScaleBlend;
      varying vec2 vPos;
      void main() {
        float rVis = length(vPos);
        float expNow = mix(0.62, 1.0, uScaleBlend);
        float rAu = pow(max(rVis / 2.8, 0.0001), 1.0 / expNow);
        if (rAu < uRMin || rAu > uRMax) discard;
        float u = clamp(log(rAu / uRMin) / log(uRMax / uRMin), 0.0, 1.0);
        vec4 s = texture2D(uSigma, vec2(u, 0.5));
        float gas = s.r;
        float dust = s.g;
        float ang = atan(vPos.y, vPos.x);
        float shear = ang + uTime * 1.1 / pow(max(rAu, 0.15), 1.12);
        float sharpRing = 0.78
          + 0.14 * sin(shear * 3.0 + log(rAu + 0.08) * 14.0)
          + 0.08 * sin(shear * 7.0 - log(rAu + 0.12) * 23.0)
          + 0.07 * cos(log(rAu + 0.05) * 42.0);
        float nebulaSwirl = 0.68
          + 0.24 * sin(ang * 2.0 + rVis * 0.48 - uTime * 0.08)
          + 0.18 * cos(ang * 3.0 - rVis * 0.34 + uTime * 0.05);
        float filament = mix(sharpRing, nebulaSwirl, uCollapse);
        float edge = smoothstep(0.0, mix(0.07, 0.03, uCollapse), u) * (1.0 - smoothstep(mix(0.84, 0.76, uCollapse), 1.0, u));
        float icy = smoothstep(uSnow - 1.1, uSnow + 1.5, rVis);
        // Muted photographic ALMA-inspired dust palette (warm ochre/sienna -> slate-blue ice).
        vec3 warmDust = mix(vec3(0.72, 0.41, 0.21), uStarTint * 0.75, 0.25);
        vec3 iceDust = vec3(0.28, 0.43, 0.60);
        vec3 gasCol = mix(vec3(0.45, 0.27, 0.18), vec3(0.16, 0.27, 0.44), icy);
        vec3 nebCol = mix(vec3(0.48, 0.31, 0.22), vec3(0.22, 0.30, 0.46), icy);
        vec3 col = mix(gasCol, nebCol, uCollapse) * gas * mix(0.28, 0.40, uCollapse)
                 + mix(warmDust, iceDust, icy) * dust * mix(0.78, 0.46, uCollapse);
        float alpha = clamp((gas * mix(0.22, 0.34, uCollapse) + dust * mix(0.54, 0.36, uCollapse)) * filament * edge, 0.0, 0.80);
        gl_FragColor = vec4(col * filament * edge, alpha);
      }
    `,
  });
  const diskGeo = new T.RingGeometry(0.0005, 1.0, 144, 36);
  diskGeo.rotateX(-Math.PI / 2);
  diskMeshA = new T.Mesh(diskGeo, diskMat);
  diskMeshB = new T.Mesh(diskGeo, diskMat);
  diskMeshA.scale.setScalar(mapR(22.0));
  diskMeshB.scale.setScalar(mapR(22.0));
  diskMeshB.position.y = 0.09;
  diskMeshB.rotation.y = 0.8;
  diskMeshA.position.y = -0.05;
  scene.add(diskMeshA, diskMeshB);

  // Subtle toggleable habitable zone band & snow line.
  const hzGeo = new T.RingGeometry(0.75, 1.65, 128, 1);
  hzGeo.rotateX(-Math.PI / 2);
  hzBand = new T.Mesh(
    hzGeo,
    new T.MeshBasicMaterial({
      color: 0x3ec896,
      transparent: true,
      opacity: 0.045,
      side: T.DoubleSide,
      depthWrite: false,
    }),
  );
  hzBand.position.y = -0.03;
  scene.add(hzBand);

  snowRing = new T.LineLoop(
    new T.BufferGeometry().setFromPoints(makeCirclePoints(1, 128)),
    new T.LineBasicMaterial({
      color: 0x7dbbe0,
      transparent: true,
      opacity: 0.16,
    }),
  );
  snowRing.position.y = 0.02;
  scene.add(snowRing);

  // 1,200 planetesimals: circular dust-grain ShaderMaterial (zero squares!).
  swarmPos = new Float32Array(1200 * 3);
  swarmCol = new Float32Array(1200 * 3);
  swarmSize = new Float32Array(1200);
  swarmInitR = new Float32Array(1200);
  swarmInitPhi = new Float32Array(1200);
  swarmInitZ = new Float32Array(1200);
  swarmInitIce = new Float32Array(1200);
  for (let i = 0; i < 1200; i++) {
    swarmSize[i] = 0.36 + 0.56 * hash(i * 13 + 9);
  }
  const swGeo = new T.BufferGeometry();
  swGeo.setAttribute("position", new T.BufferAttribute(swarmPos, 3));
  swGeo.setAttribute("color", new T.BufferAttribute(swarmCol, 3));
  swGeo.setAttribute("aSize", new T.BufferAttribute(swarmSize, 1));
  swarmPoints = new T.Points(swGeo, makePointShader(16.0, false, 92.0, 1.0, 7.0));
  scene.add(swarmPoints);

  // Ballistic incandescent ejecta debris plumes (replaces cartoon shockwave rings).
  ejectaPos = new Float32Array(EJECTA_COUNT * 3);
  ejectaCol = new Float32Array(EJECTA_COUNT * 3);
  ejectaSize = new Float32Array(EJECTA_COUNT);
  ejectaAlpha = new Float32Array(EJECTA_COUNT);
  const ejGeo = new T.BufferGeometry();
  ejGeo.setAttribute("position", new T.BufferAttribute(ejectaPos, 3));
  ejGeo.setAttribute("color", new T.BufferAttribute(ejectaCol, 3));
  ejGeo.setAttribute("aSize", new T.BufferAttribute(ejectaSize, 1));
  ejGeo.setAttribute("aAlpha", new T.BufferAttribute(ejectaAlpha, 1));
  ejectaPoints = new T.Points(ejGeo, makePointShader(11.0, true, 145.0, 1.0, 11.0));
  scene.add(ejectaPoints);

  orbitLinesGroup = new T.Group();
  scene.add(orbitLinesGroup);

  // Pooled 56 procedural vertex-displaced bodies + tilted planetary rings.
  bodyGroup = new T.Group();
  scene.add(bodyGroup);
  const icoGeo = new T.IcosahedronGeometry(1, 4);
  const ringGeo = new T.RingGeometry(1, 4.4, 96, 1);
  // Keep vertex XY radius spanning [1, 4.4]; shader trims accurately to [uInner, uOuter].
  for (let i = 0; i < 56; i++) {
    const mat = createPlanetMaterial();
    const mesh = new T.Mesh(icoGeo, mat);
    mesh.visible = false;
    bodyGroup.add(mesh);
    bodyMeshes.push(mesh);
    bodyMats.push(mat);

    const rMat = createRingMaterial();
    const rMesh = new T.Mesh(ringGeo, rMat);
    rMesh.visible = false;
    bodyGroup.add(rMesh);
    ringMeshes.push(rMesh);
    ringMats.push(rMat);
  }

  // Subtle selection reticle ring.
  const selGeo = new T.RingGeometry(1.42, 1.50, 64);
  selGeo.rotateX(-Math.PI / 2);
  selectRing = new T.Mesh(
    selGeo,
    new T.MeshBasicMaterial({
      color: 0x6ce2c6,
      transparent: true,
      opacity: 0.72,
      side: T.DoubleSide,
      depthWrite: false,
    }),
  );
  selectRing.visible = false;
  scene.add(selectRing);

  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerdown", onPointerDown);
}

function auToScene(x: number, y: number, z: number, out: T.Vector3) {
  const r = Math.hypot(x, y);
  const rv = mapR(r);
  const sc = r > 1e-4 ? rv / r : 1;
  const zSc = 0.55 + (R_SCALE - 0.55) * scaleBlend;
  out.set(x * sc, z * zSc, y * sc);
}

function baseSpinAtJoin(id: number): number {
  return (joinMyr - START_MYR) * (1.8 + (id % 5) * 0.35);
}

function planetKindCode(kind: PlanetKind): number {
  return kind === "gas_giant"
    ? 4
    : kind === "ice_giant"
      ? 3
      : kind === "ocean_world"
        ? 2
        : kind === "super_earth"
          ? 1
          : 0;
}

function bodySceneRadius(
  id: number,
  visRad: number,
  massEarth: number,
  kindCode: number,
  sys: DiskSummary,
): number {
  const visR = visRad * 1.15;
  if (scaleBlend <= 0.0001) return visR;
  const p = sys.planets.find((q) => q.id === id);
  const km = p
    ? p.radius_km
    : kindCode === 4
      ? 69911 * Math.min(1.45, Math.max(0.55, Math.pow(Math.max(Math.max(massEarth, 0.001) / 317.8, 0.05), 0.12)))
      : kindCode === 3
        ? 25362 * Math.min(1.45, Math.max(0.65, Math.pow(Math.max(Math.max(massEarth, 0.001) / 17.1, 0.2), 0.28)))
        : 6371 * 1.003 * Math.pow(Math.max(massEarth, 0.001), 0.27);
  const trueR = (km / AU_KM) * R_SCALE;
  return visR * Math.pow(Math.max(trueR, 1e-7) / Math.max(visR, 1e-7), scaleBlend);
}

function baseSpin(id: number): number {
  return (0 - START_MYR) * (1.8 + (id % 5) * 0.35);
}

function ringTiltForBody(id: number, sys: DiskSummary): [number, number] {
  const p = sys.planets.find((q) => q.id === id);
  if (p) {
    const tiltRad = Math.max(0.18, Math.min(0.85, (p.axial_tilt_deg * Math.PI) / 180));
    return [tiltRad * 0.55, tiltRad * 0.35];
  }
  const tiltRad = 0.22 + (hash(id * 3 + 17) - 0.5) * 0.55;
  return [tiltRad, tiltRad * 0.5];
}

function computeOsculatingOrbit(p: DiskPlanet, sys: DiskSummary): KeplerOrbit {
  const mu = (sys.orb_gm_scale || 64.0) * sys.star_mass_solar;
  const rx = p.x0, ry = p.y0, rz = p.z0;
  const vx = p.vx0, vy = p.vy0, vz = p.vz0;
  const r0 = Math.hypot(rx, ry);
  const rMag = Math.hypot(rx, ry, rz);
  const phi0 = Math.atan2(ry, rx);
  const periodYr = Math.max(p.year_days / 365.25, 0.05);
  const fallback: KeplerOrbit = {
    a: Math.max(r0, 0.1),
    b: Math.max(r0, 0.1),
    e: 0,
    m0: phi0,
    mJoin: phi0,
    periodYr,
    px: 1, py: 0, pz: 0,
    qx: 0, qy: 1, qz: 0,
    valid: false,
    r0: Math.max(r0, 0.1),
    phi0,
    phiJoin: phi0,
    z0: rz,
  };
  if (rMag < 1e-6) return fallback;
  const hx = ry * vz - rz * vy;
  const hy = rz * vx - rx * vz;
  const hz = rx * vy - ry * vx;
  const hMag = Math.hypot(hx, hy, hz);
  if (hMag < 1e-8) return fallback;
  const v2 = vx * vx + vy * vy + vz * vz;
  const invA = 2 / rMag - v2 / mu;
  if (invA <= 1e-4) return fallback;
  const ex = (vy * hz - vz * hy) / mu - rx / rMag;
  const ey = (vz * hx - vx * hz) / mu - ry / rMag;
  const ez = (vx * hy - vy * hx) / mu - rz / rMag;
  const e = Math.hypot(ex, ey, ez);
  if (e >= 0.98) return fallback;
  const a = 1 / invA;
  const b = a * Math.sqrt(Math.max(1e-6, 1 - e * e));
  let px: number, py: number, pz: number;
  if (e > 1e-5) {
    px = ex / e; py = ey / e; pz = ez / e;
  } else {
    px = rx / rMag; py = ry / rMag; pz = rz / rMag;
  }
  const hnx = hx / hMag, hny = hy / hMag, hnz = hz / hMag;
  const qx = hny * pz - hnz * py;
  const qy = hnz * px - hnx * pz;
  const qz = hnx * py - hny * px;
  const rp = rx * px + ry * py + rz * pz;
  const rq = rx * qx + ry * qy + rz * qz;
  const E0 = Math.atan2(rq / b, rp / a + e);
  const m0 = E0 - e * Math.sin(E0);
  const orbPeriod = Math.max(Math.pow(a, 1.5) / Math.sqrt(sys.star_mass_solar), 0.05);
  return { a, b, e, m0, mJoin: m0, periodYr: orbPeriod, px, py, pz, qx, qy, qz, valid: true, r0, phi0, phiJoin: phi0, z0: rz };
}

function updateHzBandGeometry(sys: DiskSummary) {
  const pos = hzBand.geometry.attributes.position as T.BufferAttribute;
  const rIn = mapR(sys.hz_inner_au);
  const rOut = mapR(sys.hz_outer_au);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, z);
    if (len < 1e-6) continue;
    const target = i < pos.count / 2 ? rIn : rOut;
    const s = target / len;
    pos.setXYZ(i, x * s, 0, z * s);
  }
  pos.needsUpdate = true;
}

function applyScaleBlend(sys: DiskSummary) {
  const starCol = starTint(sys.star_temp_k);
  starMat.uniforms.uTint.value.copy(starCol);
  (starHalo.material as T.SpriteMaterial).color.copy(starCol);

  const sSizeVis = Math.max(
    0.42,
    Math.min(1.12, 0.66 * Math.sqrt(sys.star_radius_solar)),
  );
  const trueStarRad = sys.star_radius_solar * SOLAR_RADIUS_AU * R_SCALE;
  const sSizeTrue = trueStarRad / 0.66;
  const starScale = sSizeVis * Math.pow(Math.max(sSizeTrue, 1e-6) / sSizeVis, scaleBlend);
  starMesh.scale.setScalar(starScale);

  const hitVis = sSizeVis;
  const hitTrue = Math.max(trueStarRad / 1.45, 0.14);
  starHitMesh.scale.setScalar(hitVis + (hitTrue - hitVis) * scaleBlend);

  const haloVis = sSizeVis * 8.4;
  const haloTrue = 0.36;
  const haloScale = haloVis * Math.pow(haloTrue / haloVis, scaleBlend);
  starHalo.scale.set(haloScale, haloScale, 1);

  controls.minDistance = 0.35 * Math.pow(0.0002 / 0.35, scaleBlend);
  controls.maxDistance = 68.0 + (160.0 - 68.0) * scaleBlend;

  diskMat.uniforms.uStarTint.value.copy(starCol);
  diskMat.uniforms.uScaleBlend.value = scaleBlend;
  const diskScale = mapR(22.0);
  diskMeshA.scale.setScalar(diskScale);
  diskMeshB.scale.setScalar(diskScale);

  updateHzBandGeometry(sys);

  // Zero-allocation in-place update of osculating orbit lines during scale animation!
  for (let i = 0; i < orbitLinesGroup.children.length; i++) {
    const line = orbitLinesGroup.children[i] as T.LineLoop;
    const orb = planetOrbits[i];
    if (!orb) continue;
    const attr = line.geometry.attributes.position as T.BufferAttribute;
    for (let k = 0; k < attr.count; k++) {
      const E = (k / attr.count) * Math.PI * 2;
      if (orb.valid) {
        const cp = orb.a * (Math.cos(E) - orb.e);
        const cq = orb.b * Math.sin(E);
        auToScene(
          cp * orb.px + cq * orb.qx,
          cp * orb.py + cq * orb.qy,
          cp * orb.pz + cq * orb.qz,
          tmpVec,
        );
      } else {
        auToScene(orb.r0 * Math.cos(E), orb.r0 * Math.sin(E), orb.z0, tmpVec);
      }
      attr.setXYZ(k, tmpVec.x, tmpVec.y, tmpVec.z);
    }
    attr.needsUpdate = true;
  }
}

function sampleBodyAtJoin(id: number): [number, number, number] | undefined {
  if (!framesBuf || frameCount < 2) return undefined;
  const off = 5 + joinFrameIdx * perFrame;
  const bBase = off + 4 + rings * 2;
  const live = Math.min(maxBodies, Math.round(framesBuf[off + 2]));
  for (let k = 0; k < live; k++) {
    const o = bBase + k * bodyStride;
    if (Math.round(framesBuf[o + 7]) % 100 === id) {
      return [framesBuf[o], framesBuf[o + 1], framesBuf[o + 2]];
    }
  }
  return undefined;
}

function buildOrbitsAndPills(sys: DiskSummary) {
  if (framesBuf && frameCount >= 4) {
    joinFrameIdx = frameCount - 3; // exact keyframe (~-2.30 Myr) inside settled_kepler
    joinMyr = framesBuf[5 + joinFrameIdx * perFrame];
    joinS = timeMyrToS(joinMyr);
    joinRate = rawRateAtS(joinS);
  }
  rebuildOrbYearsTable(sys.orb_gm_scale || 64.0, sys.sim_dt_scale || 0.90);
  while (orbitLinesGroup.children.length) {
    const child = orbitLinesGroup.children.pop()!;
    if ((child as T.Line).geometry) (child as T.Line).geometry.dispose();
  }
  planetOrbits = sys.planets.map((p) => {
    const orb = computeOsculatingOrbit(p, sys);
    const jPos = sampleBodyAtJoin(p.id);
    if (jPos) {
      const [jx, jy, jz] = jPos;
      orb.phiJoin = Math.atan2(jy, jx);
      if (orb.valid) {
        const rp = jx * orb.px + jy * orb.py + jz * orb.pz;
        const rq = jx * orb.qx + jy * orb.qy + jz * orb.qz;
        const eJoin = Math.atan2(rq / orb.b, rp / orb.a + orb.e);
        orb.mJoin = eJoin - orb.e * Math.sin(eJoin);
      } else {
        orb.mJoin = orb.phiJoin;
      }
    }
    return orb;
  });
  for (const p of sys.planets) {
    const pts = new Float32Array(128 * 3);
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pts, 3));
    const line = new T.LineLoop(
      geo,
      new T.LineBasicMaterial({
        color: p.in_habitable_zone
          ? 0x62d6b9
          : p.selectable
            ? 0x6c8ba3
            : 0xa89270,
        transparent: true,
        opacity: 0.14,
      }),
    );
    line.userData.planetIndex = p.index;
    orbitLinesGroup.add(line);
  }
  applyScaleBlend(sys);

  // Star pill + every surviving planet pill (all selectable!).
  planetsEl.innerHTML = "";
  const starBtn = document.createElement("button");
  starBtn.className = "sys-pill star" + (selectedIdx === -1 ? " selected" : "");
  starBtn.setAttribute("role", "tab");
  starBtn.setAttribute("aria-selected", String(selectedIdx === -1));
  starBtn.dataset.planetIndex = "-1";
  starBtn.innerHTML = `<b>☀</b><span>${sys.star_spectral_class}-star</span><small>${fmt(sys.star_temp_k, 4)} K</small>`;
  starBtn.onclick = () => selectStar(true);
  planetsEl.append(starBtn);

  for (const p of sys.planets) {
    const btn = document.createElement("button");
    btn.className =
      "sys-pill" +
      (p.index === selectedIdx ? " selected" : "") +
      (p.in_habitable_zone ? " hz" : "") +
      (!p.selectable ? " giant" : "");
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(p.index === selectedIdx));
    btn.dataset.planetIndex = String(p.index);
    const ringBadge = p.ring_opacity > 0.12 ? " ◎" : "";
    btn.innerHTML = `<b>${p.label}</b><span>${KIND_LABELS[p.kind]}${p.in_habitable_zone ? " ★" : ""}${ringBadge}</span><small>${p.semi_major_au.toFixed(2)} AU</small>`;
    btn.onclick = () => selectPlanet(p.index, true);
    planetsEl.append(btn);
  }

  // Cache initial weighted disk maxima from Frame 0 for consistent dispersal fading.
  maxGasWeighted = 0.01;
  maxDustWeighted = 0.001;
  if (framesBuf) {
    for (let r = 0; r < rings; r++) {
      const rw = Math.pow(Math.max(sys.ring_radii_au[r] ?? 1, 0.08), 0.72);
      maxGasWeighted = Math.max(maxGasWeighted, framesBuf[5 + 4 + r] * rw);
      maxDustWeighted = Math.max(
        maxDustWeighted,
        framesBuf[5 + 4 + rings + r] * rw,
      );
    }
    // Cache exact joinFrameIdx swarm positions (zero interpolation error!).
    const jOff = 5 + joinFrameIdx * perFrame;
    const swBase = jOff + 4 + rings * 2 + maxBodies * bodyStride;
    for (let k = 0; k < nSwarm; k++) {
      const x = framesBuf[swBase + k * 4];
      const y = framesBuf[swBase + k * 4 + 1];
      const z = framesBuf[swBase + k * 4 + 2];
      const ice = framesBuf[swBase + k * 4 + 3];
      swarmInitR[k] = Math.hypot(x, y);
      swarmInitPhi[k] = Math.atan2(y, x);
      swarmInitZ[k] = z;
      swarmInitIce[k] = ice;
    }
  }

  seedEl.textContent = sys.seed;
  factsEl.textContent = `${sys.star_spectral_class} · ${fmt(sys.star_temp_k, 4)} K · HZ ${sys.hz_inner_au.toFixed(2)}–${sys.hz_outer_au.toFixed(2)} AU`;
  renderCard();
}

function renderCard() {
  if (!summary) {
    cardEl.hidden = true;
    return;
  }
  if (selectedIdx === -1) {
    cardEl.hidden = false;
    const snowAu =
      framesBuf && frameCount
        ? framesBuf[5 + frameIndexAt(Math.min(0, timeMyr))[0] * perFrame + 1]
        : summary.final_snow_line_au;
    cardEl.innerHTML = `
      <div class="sys-card-top">
        <div>
          <small>HOST STAR &nbsp;·&nbsp; CLASS ${summary.star_spectral_class}</small>
          <h3>${summary.seed}</h3>
        </div>
        <span class="sys-badge ok">Main sequence</span>
      </div>
      <dl class="sys-stats">
        <div><dt>Mass / Radius</dt><dd>${summary.star_mass_solar.toFixed(2)} M☉ · ${summary.star_radius_solar.toFixed(2)} R☉</dd></div>
        <div><dt>Temperature</dt><dd>${Math.round(summary.star_temp_k).toLocaleString("en-US")} K</dd></div>
        <div><dt>Luminosity</dt><dd>${fmt(summary.star_luminosity, 3)} L☉</dd></div>
        <div><dt>Lifetime</dt><dd>${fmt(summary.star_lifetime_gyr, 3)} Gyr</dd></div>
        <div><dt>Habitable zone</dt><dd>${summary.hz_inner_au.toFixed(2)}–${summary.hz_outer_au.toFixed(2)} AU</dd></div>
        <div><dt>Snow line</dt><dd>${snowAu.toFixed(2)} AU</dd></div>
        <div><dt>Disk mass</dt><dd>${summary.disk_mass.toFixed(2)}× MMSN</dd></div>
        <div><dt>Metallicity</dt><dd>${summary.metallicity.toFixed(2)}×</dd></div>
      </dl>
    `;
  } else {
    const p = summary.planets[selectedIdx];
    if (!p) {
      cardEl.hidden = true;
      return;
    }
    cardEl.hidden = false;
    const giantNote = p.giant_impact
      ? `${(p.giant_impact.mass_ratio * 100).toFixed(0)}% impactor @ ${formatAge(p.giant_impact.at_myr)}`
      : "Minor accretion only";
    const ringNote =
      p.ring_opacity > 0.08
        ? `${RING_LABELS[p.ring_kind] ?? "Rings"} (${p.ring_inner_r.toFixed(1)}–${p.ring_outer_r.toFixed(1)} R)`
        : "None";
    cardEl.innerHTML = `
      <div class="sys-card-top">
        <div>
          <small>PLANET ${p.label} &nbsp;·&nbsp; ${KIND_LABELS[p.kind].toUpperCase()}</small>
          <h3>${p.in_habitable_zone ? "Habitable zone ★" : p.selectable ? "Terrestrial candidate" : "Giant world"}</h3>
        </div>
        <span class="sys-badge ${p.selectable ? "ok" : "muted"}">${p.selectable ? "Simulatable" : "Gas/Ice"}</span>
      </div>
      <dl class="sys-stats">
        <div><dt>Orbit</dt><dd>${p.semi_major_au.toFixed(2)} AU · e ${p.eccentricity.toFixed(2)}</dd></div>
        <div><dt>Year / Flux</dt><dd>${Math.round(p.year_days)} d · ${Math.round(p.flux_wm2)} W/m²</dd></div>
        <div><dt>Eq. Temp</dt><dd>${Math.round(p.eq_temp_c)} °C</dd></div>
        <div><dt>Mass / Radius</dt><dd>${p.mass_earth.toFixed(2)} M⊕ · ${Math.round(p.radius_km).toLocaleString("en-US")} km</dd></div>
        <div><dt>Iron core</dt><dd>${(p.core_iron_fraction * 100).toFixed(0)}%</dd></div>
        <div><dt>Ocean cover</dt><dd>${p.selectable ? (p.ocean_frac * 100).toFixed(0) + "%" : "Envelope"}</dd></div>
        <div><dt>Tilt / Day</dt><dd>${p.axial_tilt_deg.toFixed(1)}° · ${p.rotation_period_hr.toFixed(0)} h</dd></div>
        <div><dt>Lumpiness</dt><dd>${(p.lumpiness * 100).toFixed(1)}%</dd></div>
        <div class="span2"><dt>Rings / Disk</dt><dd>${ringNote}</dd></div>
        <div class="span2"><dt>Mergers</dt><dd>${p.mergers} · ${giantNote}</dd></div>
      </dl>
      ${
        p.selectable
          ? `<button id="sysSimulate" class="sys-cta">${formatSimulateLabel(p.index)}</button>`
          : `<p class="sys-note">No solid crust to simulate — inspect its rings or choose a rocky planet for surface geology.</p>`
      }
    `;
    const simBtn = cardEl.querySelector<HTMLButtonElement>("#sysSimulate");
    if (simBtn) simBtn.onclick = () => commitPlanet(p.index);
  }
  planetsEl.querySelectorAll<HTMLButtonElement>(".sys-pill").forEach((el) => {
    const active = Number(el.dataset.planetIndex) === selectedIdx;
    el.classList.toggle("selected", active);
    el.setAttribute("aria-selected", String(active));
  });
}

function selectStar(focusCam = false) {
  selectedIdx = -1;
  trackingActive = false;
  renderCard();
  if (focusCam && !reduced.matches) {
    const ovDist = 26.4 * Math.pow(49.4 / 26.4, scaleBlend);
    const dir = new T.Vector3(0, 14.5, 22.0).normalize();
    cameraGoalOffset.copy(dir).multiplyScalar(ovDist);
    cameraFocusLerp = 1;
  }
}

function selectPlanet(idx: number, focusCam = false) {
  if (!summary || !summary.planets[idx]) return;
  selectedIdx = idx;
  trackingActive = false;
  renderCard();
  clearTimeout(prewarmSwitchTimer);
  const p = summary.planets[idx];
  if (
    p.selectable &&
    !reduced.matches &&
    !app.replay &&
    !panel.hidden &&
    !location.search.includes("noprewarm")
  ) {
    const defIdx = summary.default_planet;
    prewarmSwitchTimer = window.setTimeout(() => {
      if (panel.hidden || selectedIdx !== idx || !summary) return;
      const st = getPrewarmStatus();
      if (st?.done && st.planetIndex !== idx) return;
      if (st?.planetIndex !== idx) {
        prewarmPlanet(app.world, idx, defIdx);
      }
    }, 800);
  }
  if (focusCam && !reduced.matches) {
    const p = summary.planets[idx];
    const visRad = bodySceneRadius(
      p.id,
      p.radius_vis,
      p.mass_earth,
      planetKindCode(p.kind),
      summary,
    );
    const dist = Math.max(visRad * 7.0, 0.85 * (1 - scaleBlend));
    cameraGoalOffset.set(dist * 0.85, dist * 0.45, dist * 0.95);
    cameraFocusLerp = 1;
  }
}

function findPlanetVisualPos(idx: number): T.Vector3 | undefined {
  if (!summary) return undefined;
  const p = summary.planets[idx];
  if (!p) return undefined;
  const hit = planetHitTargets.find((h) => h.id === p.id);
  if (hit) return hit.mesh.position.clone();
  const r = mapR(p.semi_major_au);
  return new T.Vector3(r * Math.cos(p.phase_rad), 0, r * Math.sin(p.phase_rad));
}

function frameIndexAt(tMyr: number): [number, number, number] {
  if (!framesBuf || frameCount < 2) return [0, 0, 0];
  if (tMyr >= 0) return [frameCount - 1, frameCount - 1, 0];
  const clamped = Math.max(START_MYR, tMyr);
  let lo = 0;
  let hi = frameCount - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    const tm = framesBuf[5 + mid * perFrame];
    if (tm <= clamped) lo = mid;
    else hi = mid;
  }
  const t0 = framesBuf[5 + lo * perFrame];
  const t1 = framesBuf[5 + hi * perFrame];
  const alpha =
    t1 > t0 ? Math.max(0, Math.min(1, (clamped - t0) / (t1 - t0))) : 0;
  return [lo, hi, alpha];
}

// Exact C⁰/C¹-continuous osculating 3D Kepler solver from t = JOIN_MYR (-3.0 Myr) onward.
function keplerPosFromJoin(
  orb: KeplerOrbit | undefined,
  p: DiskPlanet,
  orbYears: number,
  out: T.Vector3,
) {
  if (!orb || !orb.valid) {
    const r0 = orb ? orb.r0 : Math.hypot(p.x0, p.y0);
    const phi0 = orb ? orb.phiJoin : Math.atan2(p.y0, p.x0);
    const period = Math.max(p.year_days / 365.25, 0.05);
    const phi = phi0 + (Math.PI * 2 * orbYears) / period;
    auToScene(r0 * Math.cos(phi), r0 * Math.sin(phi), p.z0, out);
    return;
  }
  const mean = orb.mJoin + (Math.PI * 2 * orbYears) / orb.periodYr;
  let E = mean + orb.e * Math.sin(mean);
  for (let i = 0; i < 6; i++) {
    E -= (E - orb.e * Math.sin(E) - mean) / (1 - orb.e * Math.cos(E));
  }
  const cp = orb.a * (Math.cos(E) - orb.e);
  const cq = orb.b * Math.sin(E);
  auToScene(
    cp * orb.px + cq * orb.qx,
    cp * orb.py + cq * orb.qy,
    cp * orb.pz + cq * orb.qz,
    out,
  );
}

function updateSceneFromTime(tMyr: number) {
  if (!summary || !framesBuf || !renderer) return;
  const clamped = Math.min(0, tMyr);
  const inUnifiedOrbit = timelineS >= joinS;
  const orbYears = orbYearsFromS(timelineS);
  const [i0, i1, alpha] = frameIndexAt(clamped);
  const off0 = 5 + i0 * perFrame;
  const off1 = 5 + i1 * perFrame;
  const tFrame0 = framesBuf[off0];
  const tFrame1 = framesBuf[off1];
  const dtFrame = Math.max(0, tFrame1 - tFrame0);
  const orbGm = (summary.orb_gm_scale || 64.0) * summary.star_mass_solar;
  const simDtScale = summary.sim_dt_scale || 0.90;
  const collapse = Math.max(0, Math.min(1, (-74 - clamped) / 26));

  starMat.uniforms.uTime.value = performance.now() * 0.001;
  starMat.uniforms.uCollapse.value = collapse;

  const snow0 = framesBuf[off0 + 1];
  const snow1 = framesBuf[off1 + 1];
  const snowAu = snow0 + (snow1 - snow0) * alpha;
  const snowVis = mapR(snowAu);
  snowRing.scale.setScalar(snowVis);
  snowRing.visible = showGuides;
  hzBand.visible = showGuides;
  diskMat.uniforms.uSnow.value = snowVis;
  diskMat.uniforms.uTime.value = Math.max(0, clamped - START_MYR);
  diskMat.uniforms.uCollapse.value = collapse;
  diskMeshA.position.y = -0.05 - collapse * 0.16;
  diskMeshB.position.y = 0.09 + collapse * 0.16;
  diskMeshA.rotation.x = 0;
  diskMeshB.rotation.x = 0;

  // Update 1D radial disk texture relative to Frame 0 max so dispersal fades realistically.
  for (let r = 0; r < rings; r++) {
    const rw = Math.pow(Math.max(summary.ring_radii_au[r] ?? 1, 0.08), 0.72);
    const g0 = framesBuf[off0 + 4 + r];
    const g1 = framesBuf[off1 + 4 + r];
    const d0 = framesBuf[off0 + 4 + rings + r];
    const d1 = framesBuf[off1 + 4 + rings + r];
    const gNorm = Math.max(
      0,
      Math.min(1, ((g0 + (g1 - g0) * alpha) * rw) / maxGasWeighted),
    );
    const dNorm = Math.max(
      0,
      Math.min(1, ((d0 + (d1 - d0) * alpha) * rw) / maxDustWeighted),
    );
    diskTexData[r * 4] = Math.round(Math.pow(gNorm, 0.58) * 255);
    diskTexData[r * 4 + 1] = Math.round(Math.pow(dNorm, 0.58) * 255);
    diskTexData[r * 4 + 2] = 0;
    diskTexData[r * 4 + 3] = 255;
  }
  diskTex.needsUpdate = true;

  // Toggleable subtle orbit lines fading in cleanly as the system clears.
  const orbitFade = showGuides
    ? Math.max(0.05, Math.min(1, (tMyr + 65) / 55))
    : 0;
  orbitLinesGroup.visible = showGuides;
  if (showGuides) {
    orbitLinesGroup.children.forEach((child) => {
      const line = child as T.LineLoop;
      const mat = line.material as T.LineBasicMaterial;
      const base = line.userData.planetIndex === selectedIdx ? 0.62 : 0.14;
      mat.opacity = base * orbitFade;
    });
  }

  // Update 1,200 planetesimals (single unified Keplerian branch for ALL s >= JOIN_S!).
  const swBase0 = off0 + 4 + rings * 2 + maxBodies * bodyStride;
  const swBase1 = off1 + 4 + rings * 2 + maxBodies * bodyStride;
  for (let k = 0; k < nSwarm; k++) {
    let x: number, y: number, z: number, ice: number;
    if (inUnifiedOrbit) {
      ice = swarmInitIce[k];
      if (ice < 0) {
        swarmPos[k * 3 + 1] = -999;
        continue;
      }
      const r = Math.max(0.1, swarmInitR[k]);
      const periodYr = Math.pow(r, 1.5) / Math.sqrt(summary.star_mass_solar);
      const phi = swarmInitPhi[k] + (Math.PI * 2 * orbYears) / periodYr;
      x = r * Math.cos(phi);
      y = r * Math.sin(phi);
      z = swarmInitZ[k];
    } else {
      ice = framesBuf[swBase0 + k * 4 + 3];
      if (ice < 0) {
        swarmPos[k * 3 + 1] = -999;
        continue;
      }
      x = framesBuf[swBase0 + k * 4];
      y = framesBuf[swBase0 + k * 4 + 1];
      z = framesBuf[swBase0 + k * 4 + 2];
      const ice1 = framesBuf[swBase1 + k * 4 + 3];
      if (ice1 >= 0 && dtFrame > 0 && alpha > 0) {
        const x1 = framesBuf[swBase1 + k * 4];
        const y1 = framesBuf[swBase1 + k * 4 + 1];
        const z1 = framesBuf[swBase1 + k * 4 + 2];
        const r0 = Math.hypot(x, y);
        const r1 = Math.hypot(x1, y1);
        const rAvg = Math.max(0.14, 0.5 * (r0 + r1));
        const phi0 = Math.atan2(y, x);
        const phi1 = Math.atan2(y1, x1);
        const omega = Math.sqrt(orbGm) / Math.pow(rAvg, 1.5);
        const expected = omega * dtFrame * simDtScale;
        let dphi = phi1 - phi0;
        const wraps = Math.round((expected - dphi) / (Math.PI * 2));
        dphi += wraps * Math.PI * 2;
        if (dphi < 0) dphi += Math.PI * 2;
        const rI = r0 + (r1 - r0) * alpha;
        const phiI = phi0 + dphi * alpha;
        x = rI * Math.cos(phiI);
        y = rI * Math.sin(phiI);
        z += (z1 - z) * alpha;
      }
    }
    const r = Math.hypot(x, y);
    auToScene(x, y, z, tmpVec);
    swarmPos[k * 3] = tmpVec.x;
    swarmPos[k * 3 + 1] = scaleBlend > 0.01 ? tmpVec.y : z * 0.6;
    swarmPos[k * 3 + 2] = tmpVec.z;
    const innerAtten = Math.min(1.0, 0.36 + 0.64 * Math.min(1.0, r / 3.5));
    if (ice >= 0.2) {
      swarmCol[k * 3] = 0.46 * innerAtten;
      swarmCol[k * 3 + 1] = 0.58 * innerAtten;
      swarmCol[k * 3 + 2] = 0.72 * innerAtten;
    } else {
      swarmCol[k * 3] = 0.56 * innerAtten;
      swarmCol[k * 3 + 1] = 0.42 * innerAtten;
      swarmCol[k * 3 + 2] = 0.30 * innerAtten;
    }
  }
  swarmPoints.geometry.attributes.position.needsUpdate = true;
  swarmPoints.geometry.attributes.color.needsUpdate = true;

  // Update bodies + rings.
  planetHitTargets = [];
  selectRing.visible = false;
  const selPlanet = selectedIdx >= 0 ? summary.planets[selectedIdx] : undefined;

  if (inUnifiedOrbit) {
    // ONE unified C⁰/C¹-continuous osculating Kepler branch for ALL t >= -3.0 Myr (no t=0 mode switch!).
    const bBase0 = off0 + 4 + rings * 2;
    const bBase1 = off1 + 4 + rings * 2;
    const live0 = Math.min(maxBodies, Math.round(framesBuf[off0 + 2]));
    const live1 = Math.min(maxBodies, Math.round(framesBuf[off1 + 2]));
    const f0ById = new Map<number, number>();
    const f1ById = new Map<number, number>();
    for (let j = 0; j < live0; j++) {
      f0ById.set(Math.round(framesBuf[bBase0 + j * bodyStride + 7]) % 100, bBase0 + j * bodyStride);
    }
    for (let j = 0; j < live1; j++) {
      f1ById.set(Math.round(framesBuf[bBase1 + j * bodyStride + 7]) % 100, bBase1 + j * bodyStride);
    }

    let k = 0;
    for (const p of summary.planets) {
      const mesh = bodyMeshes[k];
      const mat = bodyMats[k];
      const rMesh = ringMeshes[k];
      const rMat = ringMats[k];
      keplerPosFromJoin(planetOrbits[k], p, orbYears, tmpVec);
      const visRad = bodySceneRadius(
        p.id,
        p.radius_vis,
        p.mass_earth,
        planetKindCode(p.kind),
        summary,
      );
      let tempK = p.temp_k;
      let lump = p.lumpiness;
      let rIn = p.ring_inner_r;
      let rOut = p.ring_outer_r;
      let rOpSigned = p.ring_kind === 1 ? -p.ring_opacity : p.ring_opacity;
      if (tMyr < 0) {
        const o0 = f0ById.get(p.id);
        const o1 = f1ById.get(p.id);
        if (o0 !== undefined) {
          tempK = framesBuf[o0 + 5];
          lump = framesBuf[o0 + 8];
          rIn = framesBuf[o0 + 9];
          rOut = framesBuf[o0 + 10];
          rOpSigned = framesBuf[o0 + 11];
          if (o1 !== undefined && alpha > 0) {
            tempK += (framesBuf[o1 + 5] - tempK) * alpha;
            lump += (framesBuf[o1 + 8] - lump) * alpha;
            rIn += (framesBuf[o1 + 9] - rIn) * alpha;
            rOut += (framesBuf[o1 + 10] - rOut) * alpha;
            rOpSigned += (framesBuf[o1 + 11] - rOpSigned) * alpha;
          }
        }
      }
      mesh.position.copy(tmpVec);
      mesh.scale.setScalar(visRad);
      mesh.visible = true;
      mat.uniforms.uSeed.value = p.id + 1;
      mat.uniforms.uLump.value = lump;
      mat.uniforms.uTempK.value = tempK;
      mat.uniforms.uWater.value = p.water_mass_frac;
      mat.uniforms.uKind.value = planetKindCode(p.kind);
      mat.uniforms.uSpin.value =
        baseSpinAtJoin(p.id) +
        (orbYears * 365.25 * 24) / Math.max(p.rotation_period_hr, 6);
      const isSel = selectedIdx === p.index || hoveredIdx === p.id;
      mat.uniforms.uSelected.value = isSel ? 1.0 : 0.0;
      planetHitTargets.push({ id: p.id, mesh });

      const rOp = Math.abs(rOpSigned);
      const [rRotX, rRotZ] = ringTiltForBody(p.id, summary);
      if (rOp > 0.03) {
        rMesh.position.copy(tmpVec);
        rMesh.rotation.set(Math.PI / 2 + rRotX, 0, rRotZ);
        rMesh.scale.setScalar(visRad);
        rMat.uniforms.uInner.value = Math.max(1.28, rIn);
        rMat.uniforms.uOuter.value = Math.min(4.35, Math.max(1.8, rOut));
        rMat.uniforms.uOpacity.value = rOp;
        rMat.uniforms.uSilicate.value = rOpSigned < 0 ? 1.0 : 0.0;
        rMat.uniforms.uSeed.value = p.id + 1;
        rMat.uniforms.uPlanetPos.value.copy(tmpVec);
        rMat.uniforms.uPlanetRadius.value = visRad;
        rMesh.visible = true;
      } else {
        rMesh.visible = false;
      }

      if (selectedIdx === p.index) {
        selectRing.position.copy(tmpVec);
        const camDist = camera.position.distanceTo(tmpVec);
        const camRatio = camDist / Math.max(visRad, 1e-6);
        if (scaleBlend > 0.25 && camRatio > 30.0) {
          selectRing.scale.setScalar(Math.max(visRad * 1.45, camDist * 0.014));
          selectRing.rotation.set(0, 0, 0);
          (selectRing.material as T.MeshBasicMaterial).opacity = 0.65;
          selectRing.visible = true;
        } else {
          selectRing.scale.setScalar(visRad * 1.26);
          if (p.ring_opacity > 0.04) {
            selectRing.rotation.set(rRotX, 0, rRotZ);
          } else {
            selectRing.rotation.set(0, 0, 0);
          }
          const fade = Math.max(0, Math.min(1, (camRatio - 9.0) / 14.0));
          (selectRing.material as T.MeshBasicMaterial).opacity = 0.58 * fade;
          selectRing.visible = fade > 0.03;
        }
      }
      k++;
    }
    for (; k < bodyMeshes.length; k++) {
      bodyMeshes[k].visible = false;
      ringMeshes[k].visible = false;
    }
  } else {
    // Interpolate N-body keyframes across [-100, 0] Myr.
    const bBase0 = off0 + 4 + rings * 2;
    const bBase1 = off1 + 4 + rings * 2;
    const live0 = Math.min(maxBodies, Math.round(framesBuf[off0 + 2]));
    const live1 = Math.min(maxBodies, Math.round(framesBuf[off1 + 2]));
    const nextById = new Map<number, number>();
    for (let k = 0; k < live1; k++) {
      const id = Math.round(framesBuf[bBase1 + k * bodyStride + 7]) % 100;
      nextById.set(id, k);
    }

    for (let k = 0; k < bodyMeshes.length; k++) {
      const mesh = bodyMeshes[k];
      const rMesh = ringMeshes[k];
      if (k >= live0) {
        mesh.visible = false;
        rMesh.visible = false;
        continue;
      }
      const o = bBase0 + k * bodyStride;
      const enc = Math.round(framesBuf[o + 7]);
      const kindCode = Math.floor(enc / 100);
      const id = enc % 100;
      const k1 = nextById.get(id);
      let x = framesBuf[o];
      let y = framesBuf[o + 1];
      let z = framesBuf[o + 2];
      let rad = framesBuf[o + 3];
      let tempK = framesBuf[o + 5];
      let water = framesBuf[o + 6];
      let lump = framesBuf[o + 8];
      let rIn = framesBuf[o + 9];
      let rOut = framesBuf[o + 10];
      let rOpSigned = framesBuf[o + 11];
      if (k1 !== undefined && dtFrame > 0 && alpha > 0) {
        const o1 = bBase1 + k1 * bodyStride;
        const x1 = framesBuf[o1];
        const y1 = framesBuf[o1 + 1];
        const r0 = Math.hypot(x, y);
        const r1 = Math.hypot(x1, y1);
        const rAvg = Math.max(0.14, 0.5 * (r0 + r1));
        const phi0 = Math.atan2(y, x);
        const phi1 = Math.atan2(y1, x1);
        const omega = Math.sqrt(orbGm) / Math.pow(rAvg, 1.5);
        const expected = omega * dtFrame * simDtScale;
        let dphi = phi1 - phi0;
        const wraps = Math.round((expected - dphi) / (Math.PI * 2));
        dphi += wraps * Math.PI * 2;
        if (dphi < 0) dphi += Math.PI * 2;
        const rI = r0 + (r1 - r0) * alpha;
        const phiI = phi0 + dphi * alpha;
        x = rI * Math.cos(phiI);
        y = rI * Math.sin(phiI);
        z += (framesBuf[o1 + 2] - z) * alpha;
        rad += (framesBuf[o1 + 3] - rad) * alpha;
        tempK += (framesBuf[o1 + 5] - tempK) * alpha;
        water += (framesBuf[o1 + 6] - water) * alpha;
        lump += (framesBuf[o1 + 8] - lump) * alpha;
        rIn += (framesBuf[o1 + 9] - rIn) * alpha;
        rOut += (framesBuf[o1 + 10] - rOut) * alpha;
        rOpSigned += (framesBuf[o1 + 11] - rOpSigned) * alpha;
      }
      const mass = framesBuf[o + 4];
      const visRad = bodySceneRadius(id, rad, mass, kindCode, summary);
      auToScene(x, y, z, mesh.position);
      mesh.scale.setScalar(visRad);
      const isSel = selPlanet?.id === id || hoveredIdx === id;
      const mat = bodyMats[k];
      mat.uniforms.uSeed.value = id + 1;
      mat.uniforms.uLump.value = lump;
      mat.uniforms.uTempK.value = tempK;
      mat.uniforms.uWater.value = water;
      mat.uniforms.uKind.value = kindCode;
      mat.uniforms.uSpin.value = (clamped - START_MYR) * (1.8 + (id % 5) * 0.35);
      mat.uniforms.uSelected.value = isSel ? 1.0 : 0.0;
      mesh.visible = true;
      planetHitTargets.push({ id, mesh });

      const rOp = Math.abs(rOpSigned);
      const [rRotX, rRotZ] = ringTiltForBody(id, summary);
      if (rOp > 0.03) {
        const rMat = ringMats[k];
        rMesh.position.copy(mesh.position);
        rMesh.rotation.set(Math.PI / 2 + rRotX, 0, rRotZ);
        rMesh.scale.setScalar(visRad);
        rMat.uniforms.uInner.value = Math.max(1.28, rIn);
        rMat.uniforms.uOuter.value = Math.min(4.35, Math.max(1.8, rOut));
        rMat.uniforms.uOpacity.value = rOp;
        rMat.uniforms.uSilicate.value = rOpSigned < 0 ? 1.0 : 0.0;
        rMat.uniforms.uSeed.value = id + 1;
        rMat.uniforms.uPlanetPos.value.copy(mesh.position);
        rMat.uniforms.uPlanetRadius.value = visRad;
        rMesh.visible = true;
      } else {
        rMesh.visible = false;
      }

      if (selPlanet?.id === id) {
        selectRing.position.copy(mesh.position);
        const camDist = camera.position.distanceTo(mesh.position);
        const camRatio = camDist / Math.max(visRad, 1e-6);
        if (scaleBlend > 0.25 && camRatio > 30.0) {
          selectRing.scale.setScalar(Math.max(visRad * 1.45, camDist * 0.014));
          selectRing.rotation.set(0, 0, 0);
          (selectRing.material as T.MeshBasicMaterial).opacity = 0.65;
          selectRing.visible = true;
        } else {
          selectRing.scale.setScalar(visRad * 1.26);
          if (rOp > 0.03) {
            selectRing.rotation.set(rRotX, 0, rRotZ);
          } else {
            selectRing.rotation.set(0, 0, 0);
          }
          const fade = Math.max(0, Math.min(1, (camRatio - 9.0) / 14.0));
          (selectRing.material as T.MeshBasicMaterial).opacity = 0.58 * fade;
          selectRing.visible = fade > 0.03;
        }
      }
    }
  }

  // Ballistic glowing ejecta debris plumes from recent collisions (zero cartoon rings!).
  let ei = 0;
  for (const f of summary.flashes) {
    const dt = tMyr - f.at_myr;
    if (dt < 0 || dt > 5.0 || ei >= EJECTA_COUNT) continue;
    const u = dt / 5.0;
    auToScene(f.x_au, f.y_au, f.z_au, tmpVec);
    const cx = tmpVec.x;
    const cy = tmpVec.y;
    const cz = tmpVec.z;
    const burst = 16;
    for (let j = 0; j < burst && ei < EJECTA_COUNT; j++) {
      const seed = (f.at_myr + 100) * 19.7 + j * 13.3;
      const ang = hash(seed) * Math.PI * 2;
      const elev = (hash(seed + 1.7) - 0.5) * 0.65;
      const spd = (0.35 + hash(seed + 3.1) * 1.35) * (0.65 + f.energy * 0.6);
      // Slight Keplerian shear as plume spreads into a ribbon.
      const spread = u * spd * (1.0 - 0.86 * scaleBlend);
      ejectaPos[ei * 3] = cx + Math.cos(ang) * spread;
      ejectaPos[ei * 3 + 1] = cy + elev * spread * 0.45;
      ejectaPos[ei * 3 + 2] = cz + Math.sin(ang) * spread + u * u * 0.4 * (j % 2 ? 1 : -1);
      ejectaCol[ei * 3] = 1.0;
      ejectaCol[ei * 3 + 1] = 0.72 - u * 0.45;
      ejectaCol[ei * 3 + 2] = 0.32 - u * 0.22;
      ejectaSize[ei] = 0.8 + (1 - u) * 1.4;
      ejectaAlpha[ei] = (1 - u) * (1 - u) * 0.9;
      ei++;
    }
  }
  if (ei > 0 || hadEjecta) {
    for (; ei < EJECTA_COUNT; ei++) {
      ejectaAlpha[ei] = 0;
    }
    ejectaPoints.geometry.attributes.position.needsUpdate = true;
    ejectaPoints.geometry.attributes.color.needsUpdate = true;
    ejectaPoints.geometry.attributes.aSize.needsUpdate = true;
    ejectaPoints.geometry.attributes.aAlpha.needsUpdate = true;
    hadEjecta = ei > 0;
  }

  // Clock & rate HUD (cached + throttled ~10 Hz while running to avoid 60 Hz layout churn).
  const nowMs = performance.now();
  if (hudDirty || paused || nowMs - lastHudMs >= 100) {
    hudDirty = false;
    lastHudMs = nowMs;
    const ageText = formatAge(tMyr);
    if (ageText !== lastAgeText) {
      lastAgeText = ageText;
      ageEl.textContent = ageText;
    }
    const rateText = paused ? "Paused" : formatRate(currentRateMyrPerSec(timelineS));
    if (rateText !== lastRateText) {
      lastRateText = rateText;
      rateEl.textContent = rateText;
    }
    const scrubStr = String(Math.min(PLAY_PREZERO_SEC, timelineS));
    if (scrubStr !== lastScrubStr) {
      lastScrubStr = scrubStr;
      scrub.value = scrubStr;
    }
    const phaseText =
      tMyr < -74
        ? "Protostellar nebula collapse"
        : tMyr < -52
          ? "Dust rings & clumping"
          : tMyr < -26
            ? "Pebble & giant accretion"
            : tMyr < -4
              ? "Giant impacts & clearing"
              : tMyr <= 0
                ? "Settled young system"
                : "Live orbit · 1 yr / min";
    if (phaseText !== lastPhaseText) {
      lastPhaseText = phaseText;
      phaseEl.textContent = phaseText;
    }
  }
}

function resizeRenderer() {
  if (!renderer) return;
  needsResize = false;
  const w = Math.max(1, canvas.clientWidth);
  const h = Math.max(1, canvas.clientHeight);
  const dpr = Math.min(2, devicePixelRatio);
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}

function loop(now: number) {
  if (panel.hidden || !renderer) return;
  if (document.hidden) {
    lastNow = now;
    raf = requestAnimationFrame(loop);
    return;
  }
  const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  if (needsResize) resizeRenderer();

  if (swooping) {
    const u = Math.min(1, (now - swoopStart) / 560);
    const ease = u * u * (3 - 2 * u);
    camera.position.lerpVectors(swoopFrom, swoopTo, ease);
    controls.target.lerpVectors(swoopTargetFrom, swoopTargetTo, ease);
    if (u >= 1) {
      swooping = false;
      const cb = swoopCallback;
      swoopCallback = undefined;
      cb?.();
      return;
    }
  } else if (summary && !paused) {
    // One unified C²-smooth log-rate curve across -100 Myr -> 0 -> +∞ (1.0 yr/min).
    timelineS += dt * speed;
    timeMyr = sToTimeMyr(timelineS);
  }

  // Smoothly animate scale morph (Not to scale <-> True 1:1) with log-space camera zoom.
  if (scaleAnimating && summary) {
    const rawT = Math.min(1, (now - scaleAnimStart) / SCALE_ANIM_MS);
    const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
    const goal = trueScaleTarget ? 1.0 : 0.0;
    scaleBlend = scaleAnimFrom + (goal - scaleAnimFrom) * ease;
    if (rawT >= 1) {
      scaleBlend = goal;
      scaleAnimating = false;
    }
    applyScaleBlend(summary);
  }

  updateSceneFromTime(timeMyr);

  // Smooth camera tracking for selected star or moving planet (plus animated scale zoom!).
  if (!swooping) {
    const focusPos =
      selectedIdx === -1
        ? tmpVec.set(0, 0, 0)
        : findPlanetVisualPos(selectedIdx);
    if (focusPos) {
      if (scaleAnimating) {
        const rawT = Math.min(1, (now - scaleAnimStart) / SCALE_ANIM_MS);
        const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
        const dist = scaleCamFromDist * Math.pow(scaleCamToDist / Math.max(scaleCamFromDist, 1e-6), ease);
        const target = scaleCamTrackSelected && selectedIdx >= 0 ? focusPos : tmpVec.set(0, 0, 0);
        controls.target.copy(target);
        camera.position.copy(target).addScaledVector(scaleCamDir, dist);
      } else if (cameraFocusLerp > 0) {
        controls.target.lerp(focusPos, 0.12);
        const goalCam = focusPos.clone().add(cameraGoalOffset);
        camera.position.lerp(goalCam, 0.10);
        const goalDist = Math.max(0.0005, cameraGoalOffset.length());
        if (
          controls.target.distanceTo(focusPos) < goalDist * 0.006 &&
          camera.position.distanceTo(goalCam) < goalDist * 0.012
        ) {
          cameraFocusLerp = 0;
        }
      } else if (selectedIdx >= 0 && trackingActive) {
        const delta = focusPos.clone().sub(prevTrackedPos);
        controls.target.add(delta);
        camera.position.add(delta);
      }
      prevTrackedPos.copy(focusPos);
      trackingActive = true;
    }
  }

  // Dynamic camera near/far planes + star pinpoint halo so 20,000x true-scale zooms never clip.
  const camDist = camera.position.distanceTo(controls.target);
  const wantNear = scaleBlend > 0.05 ? Math.min(0.02, Math.max(1e-5, camDist * 0.04)) : 0.02;
  const wantFar = scaleBlend > 0.05 ? Math.max(520, camDist * 20) : 420;
  if (
    Math.abs(camera.near - wantNear) / Math.max(camera.near, 1e-6) > 0.15 ||
    Math.abs(camera.far - wantFar) / Math.max(camera.far, 1) > 0.25
  ) {
    camera.near = wantNear;
    camera.far = wantFar;
    camera.updateProjectionMatrix();
  }
  if (scaleBlend > 0.05 && summary) {
    const camToStar = camera.position.length();
    const sSizeVis = Math.max(0.42, Math.min(1.12, 0.66 * Math.sqrt(summary.star_radius_solar)));
    const trueStarRad = summary.star_radius_solar * SOLAR_RADIUS_AU * R_SCALE;
    const hVis = sSizeVis * 8.4;
    const hTrue = Math.min(Math.max(0.36, trueStarRad * 16), camToStar * 0.28);
    const hScale = hVis * Math.pow(Math.max(hTrue, 1e-5) / hVis, scaleBlend);
    starHalo.scale.set(hScale, hScale, 1);
  }

  controls.update();
  renderer.render(scene, camera);
  raf = requestAnimationFrame(loop);
}

function startLoop() {
  cancelAnimationFrame(raf);
  needsResize = true;
  hudDirty = true;
  lastNow = performance.now();
  raf = requestAnimationFrame(loop);
}

function pickObject(ev: PointerEvent): { type: "none" | "star" | "planet"; idx: number } {
  if (!summary || !renderer) return { type: "none", idx: -1 };
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const targets: T.Object3D[] = [
    starHitMesh,
    ...planetHitTargets.map((h) => h.mesh),
  ];
  const hits = raycaster.intersectObjects(targets, false);
  if (!hits.length) return { type: "none", idx: -1 };
  const obj = hits[0].object;
  if (obj === starHitMesh) return { type: "star", idx: -1 };
  const found = planetHitTargets.find((h) => h.mesh === obj);
  if (!found) return { type: "none", idx: -1 };
  const pIdx = summary.planets.findIndex((p) => p.id === found.id);
  return pIdx >= 0 ? { type: "planet", idx: pIdx } : { type: "none", idx: -1 };
}

function onPointerMove(ev: PointerEvent) {
  const hit = pickObject(ev);
  if (hit.type === "star") {
    hoveredIdx = -1;
    canvas.style.cursor = "pointer";
  } else if (hit.type === "planet" && summary) {
    hoveredIdx = summary.planets[hit.idx].id;
    canvas.style.cursor = "pointer";
  } else {
    hoveredIdx = -2;
    canvas.style.cursor = "grab";
  }
}

function onPointerDown(ev: PointerEvent) {
  const hit = pickObject(ev);
  if (hit.type === "star") selectStar(true);
  else if (hit.type === "planet") selectPlanet(hit.idx, false);
}

function closeImmediate() {
  clearTimeout(prewarmSwitchTimer);
  cancelAnimationFrame(raf);
  swooping = false;
  swoopCallback = undefined;
  panel.hidden = true;
  if (panel.contains(document.activeElement)) {
    $("openSystem")?.focus({ preventScroll: true });
  }
}

function commitPlanet(idx: number) {
  if (!summary) return;
  const p = summary.planets[idx];
  if (!p || !p.selectable) return;
  clearTimeout(prewarmSwitchTimer);
  const apply = () => {
    if (!hasMatchingPrewarm(app.world, p.index, summary!.default_planet)) {
      resetWorker();
    }
    app.world.overrides["origins.planet_index"] = p.index;
    closeImmediate();
    invalidate(1);
    go(1);
    notice(`Simulating Planet ${p.label} (${p.semi_major_au.toFixed(2)} AU, t = 0)`);
  };
  if (reduced.matches || !renderer) {
    apply();
    return;
  }
  const targetPos = findPlanetVisualPos(idx) ?? new T.Vector3();
  const dir = camera.position.clone().sub(controls.target).normalize();
  swoopFrom.copy(camera.position);
  swoopTo.copy(targetPos).addScaledVector(dir, Math.max(0.75, p.radius_vis * 4.5));
  swoopTargetFrom.copy(controls.target);
  swoopTargetTo.copy(targetPos);
  swoopStart = performance.now();
  swooping = true;
  swoopCallback = apply;
}

export function openSystem(forceReplay = true) {
  if (app.replay) return;
  ensureScene();
  panel.hidden = false;
  loadingEl.hidden = !!summary && activeKey === diskKeyOfWorld();
  if (forceReplay) {
    timelineS = 0;
    timeMyr = START_MYR;
    if (app.world.overrides["origins.planet_index"] === undefined) {
      selectedIdx = -1;
      trackingActive = false;
    }
    paused = reduced.matches;
    playBtn.textContent = paused ? "Play" : "Pause";
  }
  requestDisk(app.world);
  startLoop();
}

function diskKeyOfWorld() {
  return [
    app.world.master_seed,
    app.world.overrides["star.mass_solar"] ?? 1,
    app.world.overrides["origins.metallicity"] ?? 1,
    app.world.overrides["origins.disk_mass"] ?? 1,
    app.world.overrides["origins.snow_line_au"] ?? 2.7,
    app.world.overrides["origins.volatiles"] ?? 1,
    app.world.overrides["origins.al26"] ?? 1,
    app.world.overrides["origins.uthk"] ?? 1,
    app.world.overrides["origins.tides"] ?? 1,
  ].join("|");
}

onDisk((nextSummary: DiskSummary, frames: Float32Array) => {
  summary = nextSummary;
  framesBuf = frames;
  frameCount = Math.round(frames[0]);
  rings = Math.round(frames[1]);
  maxBodies = Math.round(frames[2]);
  nSwarm = Math.round(frames[3]);
  bodyStride = Math.round(frames[4]) || 12;
  perFrame = 4 + rings * 2 + maxBodies * bodyStride + nSwarm * 4;
  activeKey = diskKeyOfWorld();
  const pinned = app.world.overrides["origins.planet_index"];
  selectedIdx =
    pinned !== undefined && pinned >= 0 && pinned < nextSummary.planets.length
      ? Math.round(pinned)
      : -1;
  loadingEl.hidden = true;
  ensureScene();
  buildOrbitsAndPills(nextSummary);
  updateSceneFromTime(timeMyr);
  if (
    !reduced.matches &&
    !app.replay &&
    !panel.hidden &&
    !location.search.includes("noprewarm")
  ) {
    const targetIdx =
      pinned !== undefined &&
      pinned >= 0 &&
      pinned < nextSummary.planets.length &&
      nextSummary.planets[Math.round(pinned)]?.selectable
        ? Math.round(pinned)
        : nextSummary.planets[nextSummary.default_planet]?.selectable
          ? nextSummary.default_planet
          : (nextSummary.planets.find((p) => p.selectable)?.index ?? -1);
    if (targetIdx >= 0) {
      prewarmPlanet(app.world, targetIdx, nextSummary.default_planet);
    }
  }
});

leaveBtn.onclick = () => {
  if (
    summary &&
    app.world.overrides["origins.planet_index"] === undefined &&
    summary.default_planet >= 0
  ) {
    app.world.overrides["origins.planet_index"] = summary.default_planet;
  }
  closeImmediate();
  if (!full.frames.length && $("viewport").dataset.ready !== "1") go(1);
};
playBtn.onclick = () => {
  paused = !paused;
  playBtn.textContent = paused ? "Play" : "Pause";
  lastNow = performance.now();
};
replayBtn.onclick = () => {
  timelineS = 0;
  timeMyr = START_MYR;
  paused = false;
  playBtn.textContent = "Pause";
  lastNow = performance.now();
};
speedSel.onchange = () => {
  speed = Number(speedSel.value) || 1;
};
scrub.oninput = () => {
  timelineS = Number(scrub.value);
  timeMyr = sToTimeMyr(timelineS);
  paused = true;
  playBtn.textContent = "Play";
  updateSceneFromTime(timeMyr);
};
function setTrueScale(next: boolean, moveCamera = true, immediate = false) {
  trueScaleTarget = next;
  scaleBtn.setAttribute("aria-pressed", String(trueScaleTarget));
  scaleBtn.textContent = trueScaleTarget ? "True 1:1" : "Not to scale";
  scaleNoteEl.textContent = trueScaleTarget
    ? "True 1:1 · 1 AU = 23,481 R⊕"
    : "Not to scale · exaggerated";
  if (!summary) {
    scaleBlend = next ? 1.0 : 0.0;
    return;
  }

  const instant = immediate || reduced.matches;
  const goal = trueScaleTarget ? 1.0 : 0.0;

  // Compute start/end camera distance in log-space along the current viewing angle.
  if (moveCamera) {
    cameraFocusLerp = 0;
    scaleCamTrackSelected = selectedIdx >= 0;
    const curOff = camera.position.clone().sub(controls.target);
    scaleCamFromDist = Math.max(0.0002, curOff.length());
    if (curOff.lengthSq() > 1e-8) scaleCamDir.copy(curOff).normalize();
    else scaleCamDir.set(0, 0.55, 0.835).normalize();

    if (selectedIdx >= 0) {
      const p = summary.planets[selectedIdx];
      const visR = p.radius_vis * 1.15;
      const trueR = (p.radius_km / AU_KM) * R_SCALE;
      const targetR = trueScaleTarget ? trueR : visR;
      scaleCamToDist = trueScaleTarget ? targetR * 7.2 : Math.max(0.85, p.radius_vis * 6.8);
    } else {
      scaleCamToDist = trueScaleTarget ? Math.hypot(26.0, 42.0) : Math.hypot(14.5, 22.0);
    }
  }

  if (instant) {
    scaleBlend = goal;
    scaleAnimating = false;
    applyScaleBlend(summary);
    updateSceneFromTime(timeMyr);
    if (moveCamera) {
      trackingActive = false;
      const focus = selectedIdx >= 0 ? findPlanetVisualPos(selectedIdx) ?? new T.Vector3() : new T.Vector3();
      controls.target.copy(focus);
      camera.position.copy(focus).addScaledVector(scaleCamDir, scaleCamToDist);
      prevTrackedPos.copy(focus);
      const camDist = camera.position.distanceTo(controls.target);
      camera.near = scaleBlend > 0.05 ? Math.min(0.02, Math.max(1e-5, camDist * 0.04)) : 0.02;
      camera.far = scaleBlend > 0.05 ? Math.max(520, camDist * 20) : 420;
      camera.updateProjectionMatrix();
      controls.update();
    }
    return;
  }

  scaleAnimFrom = scaleBlend;
  scaleAnimStart = performance.now();
  scaleAnimating = true;
}

scaleBtn.onclick = () => setTrueScale(!trueScaleTarget, true, false);
guidesBtn.onclick = () => {
  showGuides = !showGuides;
  guidesBtn.setAttribute("aria-pressed", String(showGuides));
  updateSceneFromTime(timeMyr);
};
randomBtn.onclick = () => {
  clearTimeout(prewarmSwitchTimer);
  cancelPrewarm();
  input("seed").value = crypto
    .getRandomValues(new BigUint64Array(1))[0]
    .toString(16)
    .padStart(16, "0");
  delete app.world.overrides["origins.planet_index"];
  selectedIdx = -1;
  trackingActive = false;
  loadingEl.hidden = false;
  timelineS = 0;
  timeMyr = START_MYR;
  paused = false;
  playBtn.textContent = "Pause";
  applySeed();
  requestDisk(app.world);
};

$("origins").addEventListener("click", (event) => {
  if ((event.target as Element).closest("#openSystem")) openSystem(true);
});
window.addEventListener("keydown", (event) => {
  if (!panel.hidden && event.key === "Escape") closeImmediate();
});
window.addEventListener("wb:new-seed", () => {
  clearTimeout(prewarmSwitchTimer);
  cancelPrewarm();
  if (!reduced.matches && !app.replay) {
    delete app.world.overrides["origins.planet_index"];
    openSystem(true);
  }
});

// Lightweight debug handle for automated E2E verification.
(window as any).wbSystem = {
  isOpen: () => !panel.hidden,
  getPrewarm: () => getPrewarmStatus(),
  getSummary: () => summary,
  getTimeMyr: () => timeMyr,
  getRateText: () => rateEl.textContent,
  getSelected: () => selectedIdx,
  getBodyCountAt: (t: number) => {
    if (!framesBuf || !frameCount) return 0;
    const [i0] = frameIndexAt(t);
    return Math.round(framesBuf[5 + i0 * perFrame + 2]);
  },
  getBodyState: (planetIdx: number) => {
    if (!summary) return null;
    const p = summary.planets[planetIdx];
    if (!p) return null;
    const hitIdx = planetHitTargets.findIndex((h) => h.id === p.id);
    if (hitIdx < 0) return null;
    const mesh = planetHitTargets[hitIdx].mesh;
    const poolIdx = bodyMeshes.indexOf(mesh);
    if (poolIdx < 0) return null;
    const rMesh = ringMeshes[poolIdx];
    const mat = bodyMats[poolIdx];
    return {
      pos: [mesh.position.x, mesh.position.y, mesh.position.z],
      radius: mesh.scale.x,
      ringRot: rMesh.visible
        ? [rMesh.rotation.x, rMesh.rotation.y, rMesh.rotation.z]
        : null,
      tempK: mat.uniforms.uTempK.value as number,
      spin: mat.uniforms.uSpin.value as number,
    };
  },
  isTrueScale: () => trueScaleTarget,
  getScaleBlend: () => scaleBlend,
  getJoinMyr: () => joinMyr,
  getRateAtS: (s: number) => rawRateAtS(s),
  setTrueScale: (next: boolean, moveCamera = true, immediate = false) =>
    setTrueScale(next, moveCamera, immediate),
  selectStar: () => selectStar(true),
  select: (idx: number, focus = false) => selectPlanet(idx, focus),
  seek: (t: number) => {
    timeMyr = Math.max(START_MYR, t);
    timelineS = timeMyrToS(timeMyr);
    updateSceneFromTime(timeMyr);
  },
  seekS: (s: number) => {
    timelineS = Math.max(0, s);
    timeMyr = sToTimeMyr(timelineS);
    updateSceneFromTime(timeMyr);
  },
  setPaused: (p: boolean) => {
    paused = p;
    playBtn.textContent = paused ? "Play" : "Pause";
    lastNow = performance.now();
  },
  simulate: (idx: number) => commitPlanet(idx),
  skip: () => closeImmediate(),
  setCamera: (x: number, y: number, z: number, tx = 0, ty = 0, tz = 0) => {
    cameraFocusLerp = 0;
    trackingActive = false;
    camera.position.set(x, y, z);
    controls.target.set(tx, ty, tz);
    controls.update();
  },
  focusSelectedClose: () => {
    if (selectedIdx < 0 || !summary) return;
    const p = summary.planets[selectedIdx];
    const pos = findPlanetVisualPos(selectedIdx);
    if (!pos) return;
    cameraFocusLerp = 0;
    trackingActive = false;
    const visRad = bodySceneRadius(
      p.id,
      p.radius_vis,
      p.mass_earth,
      planetKindCode(p.kind),
      summary,
    );
    const d = Math.max(visRad * 6.4, 0.75 * (1 - scaleBlend));
    const toStar = pos.clone().negate().normalize();
    const side = new T.Vector3(-toStar.z, 0.36, toStar.x).normalize();
    camera.position.copy(pos).addScaledVector(toStar, d * 0.55).addScaledVector(side, d * 0.92);
    controls.target.copy(pos);
    const camDist = camera.position.distanceTo(controls.target);
    camera.near = scaleBlend > 0.05 ? Math.min(0.02, Math.max(1e-5, camDist * 0.04)) : 0.02;
    camera.far = scaleBlend > 0.05 ? Math.max(520, camDist * 20) : 420;
    camera.updateProjectionMatrix();
    controls.update();
  },
};

if (shouldOpenSystemOnBoot()) {
  openSystem(true);
}
