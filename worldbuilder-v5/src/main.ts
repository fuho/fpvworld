import diagonal from "../examples/diagonal.json";
import bend from "../examples/bend.json";
import junction from "../examples/junction.json";
import { api, observatory } from "./observatory";
import { compare } from "./comparison";
import { resetFor, refreshReset } from "./reset";
import { debugWand } from "./debug";
import { site, riverSite } from "./site";
import { origins } from "./origins";
import {
  createIcons,
  Inbox,
  WandSparkles,
  Fingerprint,
  Dices,
  FolderOpen,
  Save,
  Download,
  RotateCcw,
  ArrowLeft,
  ArrowRight,
  PanelLeft,
  Waves,
  Layers,
  ChevronDown,
  Plus,
  Minus,
  Scan,
  X,
  Play,
  Pause,
  LockKeyhole,
  Globe2,
  Mountain,
  CloudSun,
  Box,
  Slice,
  Sun,
  MapPin,
  Sprout,
  Wind,
  Earth,
  Shell,
} from "lucide";
import {
  View,
  $,
  Place,
  Area,
  domain,
  titleSize,
  format,
  pointInArea,
} from "./view";
import { hints, paramHint } from "./hints";

const icons = () =>
  createIcons({
    icons: {
      Inbox,
      WandSparkles,
      Fingerprint,
      Dices,
      FolderOpen,
      Save,
      Download,
      RotateCcw,
      ArrowLeft,
      ArrowRight,
      PanelLeft,
      Waves,
      Layers,
      ChevronDown,
      Plus,
      Minus,
      Scan,
      X,
      Play,
      Pause,
      LockKeyhole,
      Globe2,
      Mountain,
      CloudSun,
      Box,
      Slice,
      Sun,
      MapPin,
      Sprout,
      Wind,
      Earth,
      Shell,
    },
  });
const icon = (name: string) => '<i data-lucide="' + name + '"></i>';
const input = (id: string) => $<HTMLInputElement>(id);
const text = (id: string, v: string) => ($(id).textContent = v);
const check = (id: string) => input(id).checked;
const round = (x: number, n = 3) => Number(x.toFixed(n));
const steps = [
  "",
  "Planet & tectonics",
  "Weather & rivers",
  "Continental",
  "Regional",
  "Mesoscale",
  "Local extract",
];
const titles = [
  "",
  steps[1],
  "Weather & global rivers",
  "Continental watershed",
  "Regional landforms",
  "Mesoscale basin",
  "Local extract & ecology",
];
type World = {
  schema_version: number;
  master_seed: string;
  extract: Area;
  overrides: Record<string, number>;
  solvers: Record<string, string>;
  seed_override?: Record<string, string>;
};
type Param = {
  key: string;
  stage: number;
  tier: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  label: string;
  default: number;
};
let redraw = true;
const view = new View(),
  full = view.globe;
let liveHistory = false;
let replay: any;
const replayId = Number(new URLSearchParams(location.search).get("replay"));
function restoreReplay(r: any) {
  const c = view.camera,
    d = r.display;
  c.position.fromArray(r.camera.position);
  c.up.fromArray(r.camera.up);
  c.fov = r.camera.fov;
  c.updateProjectionMatrix();
  view.controls.target.fromArray(r.camera.target);
  view.controls.update();
  c.updateMatrixWorld();
  mode = r.mode;
  layer = r.layer;
  t = r.t;
  view.water = d.water;
  view.cut = d.cut;
  view.slice = d.slice;
  view.terrain.relief = d.relief;
  full.u.grid.value = d.grid;
  full.u.ghost.value = view.terrain.u.ghost.value = d.ghost;
  full.clouds = d.clouds;
  full.wind = d.wind;
  full.windLayer = d.windLayer;
  full.rain = d.rain;
  full.u.season.value = d.season;
  full.opacity = d.opacity.slice();
  full.setMode(step === 1 ? mode : 0, c);
  (step <= 2 ? full : view.terrain).u.layer.value = layer;
  $("water").classList.toggle("on", view.water);
  $("water").setAttribute("aria-pressed", String(view.water));
  input("speed").value = String(r.speed);
  refreshReset(input("speed"));
  views();
  layers();
  icons();
  time();
  setLayersOpen(!!r.interface?.layersOpen);
  $("controls")
    .querySelectorAll("details")
    .forEach(
      (section, i) =>
        (section.open = r.interface?.sections[i]?.open ?? section.open),
    );
  $("scroll").scrollTop = r.interface?.scroll ?? 0;
  void compare(view, replayId, r, stageKey);
}
const origin = { center_lat: 21.9977109, center_lon: -49.1371855 };
let world: World = {
  schema_version: 2,
  master_seed: "atlas",
  extract: {
    ...origin,
    width_m: 1000,
    height_m: 1000,
    heading_deg: 0,
    output_resolution_m: 1,
  },
  overrides: {},
  solvers: {},
};
const defaultArea = { ...world.extract };
// Named test recipes are separate from the immutable report replays.
const sample = new Map([
  ["diagonal", diagonal],
  ["bend", bend],
  ["junction", junction],
]).get(new URLSearchParams(location.search).get("example") ?? "");
if (sample && !replayId) {
  world = structuredClone(sample);
  input("seed").value = world.master_seed;
}
let step = 1,
  t = 1,
  playing = false,
  stamp = 0,
  job = 0,
  pending = 0,
  drag = false,
  info: any,
  previewJob = 0,
  toastId = 0;
let params: Param[] = [],
  dirty = 1,
  frames: any[] = [],
  baked = false,
  worker: Worker | undefined,
  previewWorker: Worker | undefined;
let zoomArea: Area | undefined,
  zoomTimer = 0;
let mode = 0,
  layer = 0,
  selectedArea: Area,
  waitingImport = false,
  wasPreview = false;
const histories = new Map<string, any[]>();
let stageKey = "",
  orbitKey = "",
  parked: File | undefined,
  loadingHistory = false;
const cacheKey = () => JSON.stringify([stageKey, selectedArea]);
async function parkTimeline() {
  if (full.frames.length < 3 || parked || !orbitKey) return;
  const key = orbitKey,
    frames = full.frames;
  try {
    const root = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle("worldbuilder-v5", { create: true });
    const file = await root.getFileHandle(key + "-history", { create: true });
    const writer = await file.createWritable();
    for (const frame of frames)
      await writer.write(frame.data as Uint8Array<ArrayBuffer>);
    await writer.close();
    const saved = await file.getFile();
    if (
      step >= 4 &&
      frames === full.frames &&
      key === orbitKey &&
      saved.size === frames.length * frames[0].data.length
    ) {
      parked = saved;
      for (const f of frames.slice(1, -2)) f.data = new Uint8Array();
    }
  } catch {
    /* Keep the complete history in memory when OPFS is unavailable. */
  }
}
async function restoreTimeline() {
  if (!parked || loadingHistory) return;
  const frames = full.frames,
    file = parked;
  loadingHistory = true;
  try {
    const data = await file.arrayBuffer(),
      stride = frames[0].data.byteLength;
    frames.forEach(
      (f, i) => (f.data = new Uint8Array(data, i * stride, stride)),
    );
    if (full.frames === frames) {
      parked = undefined;
      full.last = "";
      redraw = true;
    }
  } catch {
    if (full.frames === frames) {
      parked = undefined;
      worker?.terminate();
      worker = undefined;
      run();
    }
  } finally {
    loadingHistory = false;
  }
}
function notice(message: string) {
  clearTimeout(toastId);
  text("toast", message);
  $("toast").hidden = false;
  toastId = window.setTimeout(() => ($("toast").hidden = true), 3600);
}
view.notice = notice;
function setFocus() {
  view.forgetWeather();
  view.focus = Array.from({ length: 7 }, () => ({
    center_lat: world.extract.center_lat,
    center_lon: world.extract.center_lon,
  }));
  view.extract = world.extract;
}
setFocus();
view.home();

// Store inputs and intermediate focus positions only. Meshes, camera,
// playback and the worker cache are deliberately outside edit history.
const snapshot = () => JSON.stringify([world, view.focus]);
let currentEdit = snapshot();
const past: string[] = [],
  future: string[] = [];
function editButtons() {
  $<HTMLButtonElement>("undo").disabled = !past.length;
  $<HTMLButtonElement>("redo").disabled = !future.length;
}
function checkpoint() {
  if (drag || view.drag) return;
  const next = snapshot();
  if (next === currentEdit) return;
  past.push(currentEdit);
  if (past.length > 50) past.shift();
  currentEdit = next;
  future.length = 0;
  editButtons();
}
function restoreEdit(from: string[], to: string[]) {
  if (!from.length || drag || view.drag) return;
  const scroll = $("scroll").scrollTop;
  const panel = document.querySelector("aside")!.classList.contains("show");
  to.push(currentEdit);
  currentEdit = from.pop()!;
  view.forgetWeather();
  [world, view.focus] = JSON.parse(currentEdit);
  view.extract = world.extract;
  input("seed").value = world.master_seed;
  full.previewSea = 0;
  waitingImport = false;
  invalidate(1);
  go(step);
  if (panel) document.querySelector("aside")!.classList.add("show");
  $("scroll").scrollTop = scroll;
  editButtons();
}
$("undo").onclick = () => restoreEdit(past, future);
$("redo").onclick = () => restoreEdit(future, past);
window.addEventListener("pointerup", checkpoint);
window.addEventListener("pointercancel", checkpoint);
function value(key: string) {
  return (
    world.overrides[key] ?? params.find((d) => d.key === key)?.default ?? 0
  );
}
function place(p: Place, heading?: number) {
  const pos = {
    center_lat: round(p.center_lat, 7),
    center_lon: round(p.center_lon, 7),
  };
  for (let i = step + 1; i <= 6; i++) view.focus[i] = pos;
  Object.assign(world.extract, pos);
  if (heading !== undefined) world.extract.heading_deg = round(heading, 1);
  for (const [k, v] of Object.entries(world.extract))
    if ($(k)) {
      input(k).value = String(v);
      refreshReset(input(k));
    }
  invalidate(step + 1);
  clearTimeout(siteTimer);
  siteTimer = window.setTimeout(refreshSite, 90);
}
let siteTimer = 0;
function refreshSite() {
  clearTimeout(siteTimer);
  if (step < 2) return;
  const ready = $("viewport").dataset.ready === String(step);
  const map = view.terrain;
  $("sitePanel").hidden = false;
  $("findRiver").hidden = step === 6;
  $<HTMLButtonElement>("findRiver").disabled = !ready;
  text("siteLabel", step === 6 ? "View centre · final" : "Focus · present");
  $("site").innerHTML = ready ? site(view) : "Waiting for map";
  text(
    "mesh",
    !ready
      ? ""
      : step === 2
        ? "Air · 163,842 cells   /   Flow · 655,362"
        : map.w +
          " × " +
          map.h +
          " display samples" +
          (map.reduced ? " · reduced solve" : ""),
  );
}
$("findRiver").onclick = () => {
  const p = riverSite(view);
  if (!p) {
    notice("No wet channel found here. Try a wider map.");
    return;
  }
  place(p);
  if (step === 2) {
    view.home();
    $("views").querySelectorAll("button")[1].click();
  }
  text("location", format(p));
  refreshSite();
};
view.onSelect = place;
view.onResize = (width, height) => {
  const e = world.extract;
  const unit = e.output_resolution_m;
  const limit = Math.min(65536, Math.floor(2e6 / unit));
  const pixels = (m: number) =>
    Math.min(limit, Math.max(1, Math.round(m / unit)));
  let cols = pixels(width),
    rows = pixels(height);
  if (cols * rows > 32e6) {
    const factor = Math.sqrt(32e6 / (cols * rows));
    cols = Math.floor(cols * factor);
    rows = Math.floor(rows * factor);
  }
  e.width_m = cols * unit;
  e.height_m = rows * unit;
  place(e);
  outputInfo();
};
$("previousFrame").onclick = () => navigate(step - 1);
$("nextFrame").onclick = () => navigate(step + 1);
view.onSlice = (v) => {
  if ($("slice")) {
    input("slice").value = String(v);
    fill(input("slice"));
    refreshReset(input("slice"));
  }
};
function invalidate(from: number) {
  checkpoint();
  if (zoomArea) leaveZoom(false);
  dirty = Math.min(dirty, from);
  baked = false;

  document
    .querySelectorAll("nav button")
    .forEach((el, i) =>
      el.classList.toggle("visited", i + 1 < dirty && i + 1 !== step),
    );
}
function progress(s: string) {
  $("progress").hidden = !s;
  $("viewport").setAttribute("aria-busy", String(!!s));
  text("message", s);
}
$("progress").querySelector("span")!.id = "message";
function leaveZoom(reload: boolean) {
  zoomArea = undefined;
  $("whole").hidden = true;
  view.home();
  if (reload) run();
}
$("whole").onclick = () => leaveZoom(true);
view.onZoom = () => {
  clearTimeout(zoomTimer);
  if (step !== 6 || baked || zoomArea || !$("progress").hidden) return;
  zoomTimer = window.setTimeout(() => {
    const e = world.extract;
    if (
      step !== 6 ||
      zoomArea ||
      baked ||
      e.width_m * e.height_m <= 2e6 ||
      !$("progress").hidden
    )
      return;
    const length = Math.max(e.width_m, e.height_m),
      m = length / 2;
    const extent =
      view.controls.getDistance() *
      m *
      2 *
      Math.tan((view.camera.fov * Math.PI) / 360);
    const w = Math.min(
      e.width_m,
      Math.ceil(extent * view.camera.aspect * 1.35),
    );
    const h = Math.min(e.height_m, Math.ceil(extent * 1.7));
    if (w * h > 2e6 || w < e.output_resolution_m || h < e.output_resolution_m)
      return;
    const margin = (x: number, lim: number) => Math.min(lim, Math.max(-lim, x));
    const center = pointInArea(
      e,
      margin(view.controls.target.x * m, (e.width_m - w) / 2),
      margin(-view.controls.target.z * m, (e.height_m - h) / 2),
      view.radius,
    );
    zoomArea = { ...e, ...center, width_m: w, height_m: h };
    $("whole").hidden = false;
    view.home();
    run();
  }, 350);
};
function displayBudget() {
  const box = $("budget");
  const b = step <= 2 ? full.budget(step, liveHistory ? 1 : t) : undefined;
  box.hidden = !b;
  const early = step === 1 && t < 1 && b;
  $("pastEnergy").hidden = !early;
  if (early) {
    full.u.meanTemp.value = early.mean;
    text(
      "pastEnergy",
      Math.round(early.flux).toLocaleString("en-US") +
        " W/m² · " +
        round(early.mean, 1) +
        " °C",
    );
  } else if (info) full.u.meanTemp.value = info.constants.mean_temp_c;
  if (!b) return;
  const html =
    "<span>Ocean <b>" +
    round(b.coverage * 100, 1) +
    "%</b></span><span>Sea level <b>" +
    (b.level >= 0 ? "+" : "") +
    round(b.level, 1) +
    " m</b></span><span>Frozen <b>" +
    round((100 * (b.ice + b.snow)) / Math.max(1, b.total), 2) +
    "%</b></span>";
  if (box.innerHTML !== html) box.innerHTML = html;
  box.title =
    "Sea level relative to the present. Liquid equivalent in km³\nOcean " +
    Math.round(b.ocean / 1e9).toLocaleString() +
    " · Land ice " +
    Math.round(b.ice / 1e9).toLocaleString() +
    " · Snow " +
    Math.round(b.snow / 1e9).toLocaleString() +
    "\nTotal " +
    Math.round(b.total / 1e9).toLocaleString();
}
function connect(coarse: boolean) {
  const w = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  w.onerror = (e) => {
    w.terminate();
    if (coarse) {
      if (w === previewWorker) previewWorker = undefined;
      return;
    }
    if (w !== worker) return;
    worker = undefined;
    waitingImport = false;
    liveHistory = false;
    view.interrupt();
    $("retry").hidden = false;
    notice(e.message || "Worker failed to load");
    progress("");
  };
  w.onmessage = ({ data: d }) => {
    if (coarse ? !drag || d.job !== previewJob : d.job !== job) return;
    if (d.type === "error") {
      if (coarse) return;
      replay = undefined;
      view.interrupt();
      liveHistory = false;
      full.previewSea = 0;
      if (!coarse && !waitingImport) $("retry").hidden = false;
      notice(d.message);
      progress("");
      waitingImport = false;
      return;
    }
    if (d.type === "info") {
      if (waitingImport && !coarse) {
        waitingImport = false;
        world = {
          ...d.info.world,
          overrides: d.info.world.overrides ?? {},
          solvers: d.info.world.solvers ?? {},
        };
        input("seed").value = world.master_seed;
        setFocus();
        if (replay) view.focus = structuredClone(replay.focus);
        invalidate(1);
        go(replay?.step ?? 1);
        return;
      }
      if (!coarse) stageKey = d.info.stageKey;
      const cold = !info;
      info = d.info;
      params = info.params;
      view.radius = info.constants.radius_km * 1000;
      if (cold) render();
      stats();
      return;
    }
    if (d.type === "progress") {
      if (!coarse) progress(d.message);
      return;
    }
    if (d.type === "era") {
      redraw = true;
      if (coarse) return;
      if (d.year === 0) orbitKey = info.key;
      parked = undefined;
      full.addFrame(d, info.constants);
      if (step === 1) {
        liveHistory = true;
        t = Math.min(1, d.year / Math.max(1e-9, value("tectonics.age_myr")));
        time();
      }
      if (!coarse && step < 3)
        progress(
          "Plate history   " +
            Math.round(d.year) +
            " / " +
            value("tectonics.age_myr") +
            " Myr",
        );
    }
    if (d.type === "climate") {
      redraw = true;
      liveHistory = false;
      full.previewSea = 0;
      const g = full;
      g.setClimate(d, info.constants);
      if (g.mode === 2) g.setMode(2, view.camera);
    }
    if (d.type === "snapshot") {
      if (d.step >= 1000) {
        frames[d.step - 1000] = d;
        return;
      }
      if (step > 2 && !coarse && d.stage <= step - 1 && !view.cover) {
        view.terrain.show(d, selectedArea, []);
        progress(
          [
            "",
            "",
            "Mapping basins",
            "Carving valleys",
            "Hydraulic pass",
            "Ecology epoch",
          ][d.stage] + (d.step ? "  " + d.step : ""),
        );
      }
    }
    if (d.type === "terrain") {
      if (!coarse) {
        const key = cacheKey();
        if (histories.has(key)) frames = histories.get(key)!;
        else if (frames.length) {
          histories.set(key, frames);
          if (histories.size > 6)
            histories.delete(histories.keys().next().value!);
        }
      }
      view.terrain.show(d, selectedArea, coarse ? [] : frames);
      text(
        "scale",
        titleSize(selectedArea.width_m) +
          " × " +
          titleSize(selectedArea.height_m) +
          (d.strip
            ? " · Strip preview"
            : zoomArea
              ? " · Local detail"
              : baked
                ? " · Baked"
                : ""),
      );
      stats();
    }
    if (d.type === "download") {
      download(d.blob, "worldbuilder-v5.zip");
      notice("World bundle ready");
    }
    if (d.type === "done" && !coarse) {
      liveHistory = false;
      view.reveal();
      progress("");
      dirty = Math.max(dirty, step + 1);
      info = d.info;
      $("viewport").dataset.ready = String(step);
      $("viewport").dataset.threads = String(d.threads);
      $("viewport").dataset.memory = String(d.memory);
      $("viewport").dataset.history = String(
        step === 1 ? full.frames.length : step === 2 ? 12 : frames.length,
      );
      if (replay) {
        const r = replay;
        replay = undefined;
        restoreReplay(r);
      }
      time();
      stats();
      refreshSite();
    }
  };
  return w;
}
function run(coarse = false, exporting = false) {
  if (step === 1 || step === 6) {
    const year =
      step === 1
        ? value("tectonics.age_myr")
        : value("detail.ecology_sim_years") / 1000;
    const labels = $("labels").querySelectorAll("span");
    if (labels.length >= 5) {
      if (step === 1)
        for (let i = 0; i < 4; i++)
          labels[i].textContent =
            "−" + round((year * (4 - i)) / 4, 2) + (i ? "" : " Myr");
      else labels[4].textContent = year + " kyr";
    }
  }
  const modelStage = Math.max(1, step - 1);
  const id = coarse ? ++previewJob : ++job;
  if (!coarse) {
    liveHistory = false;
    clearTimeout(pending);
    waitingImport = false;
    $("retry").hidden = true;
    redraw = true;
    if (!exporting) frames = [];
    progress(
      exporting ? "Preparing export" : "Computing " + steps[step].toLowerCase(),
    );
    delete $("viewport").dataset.ready;
    refreshSite();
  }
  const w = coarse
    ? (previewWorker ??= connect(true))
    : (worker ??= connect(false));
  if (step > 2 && !exporting)
    selectedArea = zoomArea ?? domain(step, view.focus, world.extract);
  w.postMessage({
    job: id,
    world,
    stage: exporting ? 5 : modelStage,
    drainage: step === 2,
    single: location.search.includes("single"),
    domain: step > 2 && !exporting ? selectedArea : null,
    preview: coarse,
    exporting,
    bake: baked,
  });
}
function change() {
  delete $("viewport").dataset.ready;
  refreshSite();
  invalidate(step);
  stop();
  clearTimeout(pending);
  if (drag) {
    wasPreview = true;
    run(true);
  } else pending = window.setTimeout(() => run(), 200);
}
function releaseDrag() {
  if (!drag) return;
  drag = false;
  checkpoint();
  if (wasPreview) {
    wasPreview = false;
    redraw = true;
    clearTimeout(pending);
    pending = window.setTimeout(() => run(), 200);
  }
}
window.addEventListener("pointerup", releaseDrag);
window.addEventListener("pointercancel", releaseDrag);
function stats() {
  if (!info) return;
  const c = info.constants;
  const tint = c.star_temp_k / 5778;
  full.u.meanTemp.value = c.mean_temp_c;
  full.u.lapse.value = c.gravity_g * 0.0065;
  full.u.thermalGradient.value = c.thermal_gradient;
  displayBudget();
  for (const u of [full.u, view.terrain.u])
    u.tint.value.set(
      Math.min(1.08, 1.43 - 0.43 * tint),
      Math.min(1, 0.7 + 0.3 * tint),
      Math.min(1.1, tint),
    );
  const r = view.terrain.range;
  const sphereCell = (count: number) =>
    c.radius_km * 1000 * Math.sqrt((4 * Math.PI) / count);
  const cells = [sphereCell(163842), sphereCell(655362), ...c.spacing];
  document.querySelectorAll<HTMLElement>(".resolution").forEach((tag, i) => {
    const m = cells[i];
    tag.textContent =
      "≈ " + (m >= 1000 ? round(m / 1000, 1) + " km" : round(m, 1) + " m");
    tag.textContent += " / cell";
    if (i + 1 === step) $("counter").dataset.cell = tag.textContent;
    tag.title =
      [
        "Plate history",
        "Drainage",
        "Watershed",
        "Landforms",
        "Basin",
        "Full local solve",
      ][i] +
      " · approximate ground distance between neighbouring simulation samples at full resolution. Smaller cells resolve finer features.";
  });
  const metrics =
    step === 1
      ? [
          ["Radius", Math.round(c.radius_km).toLocaleString("en-US") + " km"],
          ["Gravity", c.gravity_g.toFixed(2) + " g"],
        ]
      : step === 2
        ? [
            ["Mean surface", round(c.mean_temp_c, 1) + " °C"],
            ["Wind cells", c.wind_cells + " / hemi"],
          ]
        : [
            [
              "Elevation",
              view.terrain.domain
                ? Math.round(r[0]) + "–" + Math.round(r[1]) + " m"
                : "Calculating…",
            ],
            [
              view.terrain.reduced ? "Preview cell" : "Model cell",
              round(view.terrain.spacing || c.spacing[step - 3], 2) + " m",
            ],
          ];
  $("stats").innerHTML = metrics
    .map(
      ([label, v]) =>
        '<div class="metric">' + label + "<strong>" + v + "</strong></div>",
    )
    .join("");
  if (step >= 3 && view.terrain.spacing) {
    const map = view.terrain;
    $("stats").title =
      "Display mesh " +
      map.w +
      " × " +
      map.h +
      " · nominal solver spacing " +
      round(map.spacing, 2) +
      " m";
  } else $("stats").title = "";
  if (step < 3)
    text(
      "scale",
      Math.round(c.radius_km * 2).toLocaleString("en-US") + " km diameter",
    );
  if (step === 1) $("origins").innerHTML = origins(c, value, world.overrides);
}
function fill(el: HTMLInputElement) {
  el.style.setProperty(
    "--pct",
    (100 * (+el.value - Number(el.min))) / (+el.max - Number(el.min)) + "%",
  );
}
function slider(p: Param, root: HTMLElement) {
  const el = document.createElement("div");
  el.className = "slider";
  const percent = p.unit === "%";
  const factor = percent ? 100 : 1;
  const special = p.key.startsWith("override.");
  const v = value(p.key);
  el.innerHTML =
    '<div class="field"><label for="' +
    p.key +
    '">' +
    p.label +
    '</label><div class="value"><input aria-label="' +
    p.label +
    ' value" type="number" min="' +
    p.min * factor +
    '" max="' +
    p.max * factor +
    '" step="' +
    p.step * factor +
    '"><span>' +
    p.unit.trim() +
    '</span></div></div><input id="' +
    p.key +
    '" type="range" min="' +
    p.min +
    '" max="' +
    p.max +
    '" step="' +
    p.step +
    '" value="' +
    v +
    '">';
  root.append(el);
  const [num, range] = el.querySelectorAll("input");
  if (p.key === "tectonics.age_myr") {
    num.max = "1000000";
    range.max = String(Math.max(v, p.max));
    range.step = "any";
    range.value = String(v);
  }
  const hint = paramHint(p.key, p.label);
  range.title = num.title = el.querySelector("label")!.title = hint;
  let startOcean = v;
  let heights: Float32Array | undefined;
  function refresh() {
    num.value = String(round(+range.value * factor, 5));
    num.style.width = Math.max(3, num.value.length + 0.4) + "ch";
    fill(range);
    refreshReset(range);
  }
  function edit() {
    if (p.key === "tectonics.age_myr" && drag)
      range.value = String(Math.round(+range.value));
    const x = +range.value;
    if (p.key === "planet.ocean_frac" && heights && drag) {
      const sea = (v: number) =>
        heights![Math.round(v * (heights!.length - 1))];
      full.previewSea = sea(x) - sea(startOcean);
    }
    if (!special && x === p.default) delete world.overrides[p.key];
    else world.overrides[p.key] = x;
    refresh();
    change();
  }
  range.onpointerdown = () => {
    drag = true;
    if (p.key === "planet.ocean_frac" && full.frames.length) {
      startOcean = +range.value;
      const data = full.frames.at(-1)!.data;
      heights = Float32Array.from(
        { length: data.length / 6 },
        (_, i) => ((data[6 * i] | (data[6 * i + 1] << 8)) << 16) >> 16,
      ).sort();
    }
  };
  range.oninput = edit;
  num.onchange = () => {
    if (!num.value || !Number.isFinite(+num.value)) {
      refresh();
      return;
    }
    if (p.key === "tectonics.age_myr")
      range.max = String(Math.max(p.max, Math.min(+num.max, +num.value)));
    range.value = String(+num.value / factor);
    edit();
  };
  const cb = document.createElement("input");
  resetFor(
    range,
    special ? "automatic" : round(p.default * factor, 5) + p.unit,
    p.label,
    () => {
      if (p.key === "tectonics.age_myr") range.max = String(p.max);
      range.value = String(p.default);
      delete world.overrides[p.key];
      if (special) {
        cb.checked = false;
        range.disabled = num.disabled = true;
      }
      full.previewSea = 0;
      refresh();
      change();
    },
    () => (special ? p.key in world.overrides : value(p.key) !== p.default),
  );
  if (special) {
    cb.type = "checkbox";
    cb.title = "Override " + p.label;
    cb.checked = p.key in world.overrides;
    el.querySelector("label")!.prepend(cb, " ");
    range.disabled = num.disabled = !cb.checked;
    cb.onchange = () => {
      range.disabled = num.disabled = !cb.checked;
      if (cb.checked) edit();
      else {
        delete world.overrides[p.key];
        range.value = String(p.default);
        refresh();
        change();
      }
    };
  }
  refresh();
}
function scope(p: Param) {
  if (p.stage >= 2) return p.stage + 1;
  return /^(atmo|climate)\.|^override\.(mean|wind|density)/.test(p.key) ? 2 : 1;
}
const groups: Record<string, string[]> = {
  planet: ["Planet", "earth"],
  tectonics: ["Tectonics", "mountain"],
  star: ["Star & orbit", "sun"],
  atmo: ["Atmosphere", "cloud-sun"],
  watershed: ["Watershed", "waves"],
  regional: ["Geomorphology", "mountain"],
  meso: ["Surface processes", "wind"],
  detail: ["Ecology", "sprout"],
};
function group(k: string) {
  const [label, i] = groups[k] ?? [k, "map-pin"];
  return '<div class="group">' + icon(i) + label + "</div>";
}
function grid(e: Area) {
  return [e.width_m, e.height_m].map((size) =>
    Math.round(size / e.output_resolution_m),
  );
}
function outputInfo() {
  if (!$("outputInfo")) return;
  const [cols, rows] = grid(world.extract);
  const px = cols * rows;
  $("outputInfo").textContent =
    cols.toLocaleString("en-US") +
    " × " +
    rows.toLocaleString("en-US") +
    " px · " +
    round((px * 35) / 1e6, 3) +
    " MB of rasters";
  $("outputInfo").title =
    "Before vectors and working memory. Export samples the full local model.";
  if ($("bake"))
    $("bake").textContent = info
      ? "Bake full model · " + round(info.constants.spacing[3], 2) + " m cells"
      : "Bake full model";
}
function focusFields() {
  const target = step === 6 ? world.extract : view.target();
  const html =
    '<div class="coordinates">' +
    Object.entries({
      center_lat: "Latitude (°)",
      center_lon: "Longitude (°)",
      ...(step >= 5
        ? {
            width_m: "Width (m)",
            height_m: "Height (m)",
            heading_deg: "Heading (°)",
            output_resolution_m: "Spacing (m)",
          }
        : {}),
    })
      .map(
        ([k, label]) =>
          '<label class="entry">' +
          label +
          '<input type="number" step="any" id="' +
          k +
          '" value="' +
          (k.startsWith("center")
            ? target[k as keyof Place]
            : world.extract[k as keyof Area]) +
          '"></label>',
      )
      .join("") +
    "</div>";
  $("controls").innerHTML =
    group(
      step >= 5
        ? "Extract"
        : steps[step + 1] +
            " focus · " +
            (step === 2 ? "625" : step === 3 ? "80" : "10") +
            " km",
    ) + html;
  if (step >= 5)
    $("controls").insertAdjacentHTML("beforeend", '<p id="outputInfo"></p>');
  outputInfo();
  for (const field of $("controls").querySelectorAll("input")) {
    field.onchange = () => {
      const k = field.id as keyof Area;
      if (!field.value || !Number.isFinite(+field.value)) {
        render();
        return;
      }
      const updated = { ...world.extract, [k]: +field.value };
      const [cols, rows] = grid(updated);
      if (
        Math.abs(updated.center_lat) > 90 ||
        Math.abs(updated.center_lon) > 180 ||
        Math.min(updated.width_m, updated.height_m) <= 0 ||
        updated.output_resolution_m < 0.25 ||
        updated.output_resolution_m > 5000 ||
        Math.max(updated.width_m, updated.height_m) > 2e6 ||
        Math.min(cols, rows) < 1 ||
        Math.max(cols, rows) > 65536 ||
        cols * rows > 32e6
      ) {
        notice(
          "Use valid coordinates, ≤2,000 km per side, 0.25–5,000 m spacing and 1–65,536 px per side (32 MP total).",
        );
        field.value = String(
          k.startsWith("center")
            ? (step === 6 ? world.extract : view.target())[k as keyof Place]
            : world.extract[k],
        );
        return;
      }
      if (k === "center_lat" || k === "center_lon")
        place({
          ...(step === 6 ? world.extract : view.target()),
          [k]: +field.value,
        });
      else {
        world.extract[k] = +field.value;
        invalidate(6);
      }
      outputInfo();
      if (step === 6) change();
    };
    const key = field.id as keyof Area;
    resetFor(field, defaultArea[key], field.parentElement!.textContent!.trim());
  }
}
const folded = new Map<string, boolean>();
function folds() {
  const controls = $("controls");
  for (const heading of controls.querySelectorAll<HTMLElement>(
    ":scope > .group",
  )) {
    const drawer = document.createElement("details");
    const summary = document.createElement("summary");
    summary.className = "group";
    summary.id = heading.id;
    summary.append(...heading.childNodes);
    drawer.append(summary);
    heading.replaceWith(drawer);
    while (
      drawer.nextElementSibling &&
      !drawer.nextElementSibling.matches(".group,details")
    )
      drawer.append(drawer.nextElementSibling);
    drawer.open = true;
  }
  controls.querySelectorAll("details").forEach((drawer, i) => {
    const id = step + "-" + i;
    if (folded.has(id)) drawer.open = !folded.get(id);
    drawer.ontoggle = () => folded.set(id, !drawer.open);
  });
}
function render() {
  refreshReset(input("seed"));
  $("origins").hidden = step !== 1;
  $("sitePanel").hidden = step === 1;
  text(
    "guide",
    [
      "",
      "Set the star and orbit, then shape the crust. Scrub time to see the plates move.",
      "Trace rain to rivers. Click the globe to choose a 625 km watershed.",
      "Follow a trunk river or ridge. Place the 80 km frame to study glacial and coastal erosion.",
      "Inspect valley walls in Cutaway. Choose a 10 km basin for sediment transport.",
      "Drag the gold corners to resize the local map. Drag the round handle to rotate it.",
      "Test plant growth against flooding and soil loss. Export always uses the whole footprint.",
    ][step],
  );
  text("counter", "Step 0" + step + " / 06");
  document.querySelector("h1")!.textContent = titles[step];
  $("steps").innerHTML = steps
    .slice(1)
    .map(
      (s, i) =>
        '<button data-step="' +
        (i + 1) +
        '" class="' +
        (step === i + 1 ? "current" : i + 1 < dirty ? "visited" : "") +
        '"><b>' +
        (i + 1) +
        "</b>" +
        s +
        "</button>",
    )
    .join("");
  $("steps")
    .querySelectorAll("button")
    .forEach((b, i) => {
      b.onclick = () => navigate(i + 1);
      if (i + 1 === step) b.setAttribute("aria-current", "step");
      const tag = document.createElement("span");
      tag.className = "resolution";
      b.append(tag);
    });
  $("controls").replaceChildren();
  if (step > 1) focusFields();
  else {
    $("controls").innerHTML = '<div id="jump"><small>Jump to</small></div>';
    for (const [k, label] of [
      ["star", "Orbit"],
      ["planet", "Planet"],
      ["tectonics", "Plates"],
    ]) {
      const b = document.createElement("button");
      b.textContent = label;
      b.title = "Jump to " + groups[k][0];
      b.onclick = () => {
        const section = $("section-" + k);
        if (!section) return;
        (section.parentElement as HTMLDetailsElement).open = true;
        $("jump")
          .querySelectorAll("button")
          .forEach((other) => other.classList.toggle("active", other === b));
        section.scrollIntoView({ block: "start" });
        section.focus({ preventScroll: true });
      };
      $("jump").append(b);
    }
  }
  const list = params.filter((p) => scope(p) === step);
  for (const tier of [0, 1, 2]) {
    let root = $("controls");
    const subset = list
      .filter((p) => p.tier === tier)
      .sort(
        (a, b) =>
          Number(b.key === "tectonics.age_myr") -
          Number(a.key === "tectonics.age_myr"),
      );
    if (tier === 1 && !subset.length) continue;
    if (tier) {
      const drawer = document.createElement("details");
      drawer.innerHTML =
        "<summary>" +
        (tier === 1 ? "Minor parameters" : "Physics & solver overrides") +
        "</summary>";
      root.append(drawer);
      root = drawer;
    }
    const sections = [
      [],
      ["star", "planet", "tectonics"],
      ["atmo"],
      ["watershed"],
      ["regional"],
      ["meso"],
      ["detail"],
    ][step];
    for (const k of sections) {
      const items = subset.filter(
        (p) =>
          p.key.startsWith(k + ".") ||
          (k === "tectonics" && p.key.startsWith("geology.")) ||
          (k === "star" && p.key.startsWith("orbit.")) ||
          (k === "atmo" && p.key.startsWith("climate.")),
      );
      if (!tier && items.length) {
        root.insertAdjacentHTML("beforeend", group(k));
        const heading = root.lastElementChild as HTMLElement;
        heading.id = "section-" + k;
        heading.tabIndex = -1;
      }
      if (k === "star")
        items.sort(
          (a, b) =>
            Number(b.key === "star.mass_solar") -
            Number(a.key === "star.mass_solar"),
        );
      for (const p of items) {
        slider(p, root);
      }
    }
    for (const p of subset.filter((p) =>
      /^(override|fluvial|topology)\./.test(p.key),
    ))
      slider(p, root);
    if (tier === 2 && info) {
      for (const i of [[], [0, 1, 2], [3, 4], [5], [6], [7], [8]][step]) {
        const sel = document.createElement("select"),
          k = info.names[i];
        sel.setAttribute("aria-label", k);
        for (const v of [info.ids[i], info.alternates[i]].filter(Boolean))
          sel.add(new Option(v, v));
        sel.value = world.solvers[k] ?? info.ids[i];
        sel.disabled = !info.alternates[i];
        sel.onchange = () => {
          if (sel.value === info.ids[i]) delete world.solvers[k];
          else world.solvers[k] = sel.value;
          change();
        };
        const label = document.createElement("label");
        label.textContent = k.replaceAll("_", " ");
        label.append(sel);
        root.append(label);
        if (!sel.disabled) resetFor(sel, info.ids[i], k);
      }
    }
  }
  $("back").hidden = step === 1;
  $("next").innerHTML =
    step === 6
      ? icon("download") + "Export bundle"
      : "Next · " + steps[step + 1] + icon("arrow-right");
  if (step === 6) {
    const b = document.createElement("button");
    b.id = "bake";
    b.className = "primary";
    b.style.cssText = "width:100%;margin-top:16px;height:38px";
    b.onclick = () => {
      if (zoomArea) leaveZoom(false);
      baked = true;
      run();
    };
    $("outputInfo").after(b);
    outputInfo();
  }
  folds();
  $("previousFrame").title = "Previous · " + steps[step - 1];
  $("nextFrame").title =
    "Open " + steps[step + 1] + " at the selected footprint";
  $("frameSize").title =
    step === 5
      ? "Drag the square corners to resize the local map and the round handle to rotate it."
      : "Fixed size of the next map. Drag the rectangle to move it.";
  $("timeline").hidden = step === 3;
  $("lock").hidden = step !== 1;
  displayBudget();
  text(
    "help",
    step === 1
      ? "Drag to orbit  ·  Scroll to zoom"
      : step === 5
        ? "Corners resize  ·  Circle rotates"
        : step === 6
          ? "Drag to orbit  ·  Scroll to zoom"
          : "Click to place focus  ·  Drag to orbit",
  );
  text("location", format(step < 3 ? view.focus[3] : view.focus[step]));
  const labels = [
    [],
    [
      "−" + value("tectonics.age_myr") + " Myr",
      "−" + round(value("tectonics.age_myr") * 0.75, 1),
      "−" + round(value("tectonics.age_myr") * 0.5, 1),
      "−" + round(value("tectonics.age_myr") * 0.25, 1),
      "Present",
    ],
    ["LGM", "−15 kyr", "−10 kyr", "−5 kyr", "Present"],
    [],
    ["−2 Myr", "−1.5", "−1", "−0.5", "Present"],
    ["−50 kyr", "−37.5", "−25", "−12.5", "Present"],
    [
      "0 yr",
      "25%",
      "50%",
      "75%",
      value("detail.ecology_sim_years") / 1000 + " kyr",
    ],
  ][step];
  $("labels").innerHTML = labels.map((v) => "<span>" + v + "</span>").join("");
  stats();
  views();
  layers();
  icons();
  time();
}
const opacityDefaults = [...full.opacity];
function views() {
  const options =
    step === 1
      ? [
          ["Surface", "earth"],
          ["Interior", "shell"],
          ["Cutaway", "slice"],
        ]
      : step === 2
        ? [
            ["Weather", "cloud-sun"],
            ["Rivers", "waves"],
          ]
        : [
            ["Terrain", "mountain"],
            ["Cutaway", "slice"],
          ];
  $("views").innerHTML = options
    .map(
      ([label, i], k) =>
        '<button class="' +
        (mode === k ? "active" : "") +
        '">' +
        icon(i) +
        label +
        "</button>",
    )
    .join("");
  $("views")
    .querySelectorAll("button")
    .forEach(
      (b, i) =>
        (b.onclick = () => {
          mode = i;
          if (step === 1) full.setMode(i, view.camera);
          if (step === 2) {
            full.clouds = full.wind = i === 0;
            layer = i === 1 ? 7 : 0;
            full.u.layer.value = layer;
            layers();
          }
          view.cut = step >= 3 && mode === 1;
          views();
          icons();
        }),
    );
  $("views")
    .querySelectorAll("button")
    .forEach((b, i) => b.setAttribute("aria-pressed", String(i === mode)));
  const pane = $("inspect");
  pane.hidden = mode === 0 || step === 2;
  pane.innerHTML = "";
  function range(
    id: string,
    label: string,
    v: number,
    on: (v: number) => void,
  ) {
    const el = document.createElement("label");
    el.textContent = label;
    const control = document.createElement("input");
    control.type = "range";
    control.min = id === "slice" ? ".06" : "0";
    control.max = "1";
    control.step = ".01";
    control.value = String(v);
    control.id = id;
    control.oninput = () => {
      fill(control);
      on(+control.value);
    };
    fill(control);
    el.append(control);
    pane.append(el);
    resetFor(
      control,
      id === "slice" ? 0.72 : opacityDefaults[+id.slice(-1)],
      label,
    );
  }
  if (step === 1 && mode === 1)
    [
      "Atmosphere & clouds",
      "Oceans & crust",
      "Upper mantle",
      "Outer core",
    ].forEach((s, i) =>
      range("opacity" + i, s, full.opacity[i], (v) => (full.opacity[i] = v)),
    );
  if (step === 1 && mode === 2 && info) {
    const c = info.constants;
    pane.innerHTML =
      "<small>Interior profile</small>" +
      [
        ["Crust & roots", "#95654b", ""],
        ["Transition", "#c4552d", round(c.transition_km, 0) + " km"],
        ["Outer core", "#ff9c45", round(c.outer_core * c.radius_km, 0) + " km"],
        ["Inner core", "#fff2b5", round(c.inner_core * c.radius_km, 0) + " km"],
      ]
        .map(
          ([s, col, v]) =>
            '<div class="row"><i style="background:' +
            col +
            ';height:8px;width:8px;border-radius:50%"></i>' +
            s +
            " " +
            v +
            "</div>",
        )
        .join("");
  }
  if (step >= 3 && view.cut)
    range("slice", "Section position", view.slice, (v) => (view.slice = v));
}
function layers() {
  const names =
    step === 1
      ? [
          "Surface",
          "Elevation & bathymetry",
          "Plates & subduction",
          "Crust thickness",
        ]
      : step === 2
        ? [
            "Surface",
            "Elevation & bathymetry",
            "Precipitation",
            "Temperature",
            "Glacial ice",
            "Drainage & salt basins",
          ]
        : [
            "Surface",
            "Elevation & bathymetry",
            "Rivers & flow",
            "Fertility",
            "Humus depth",
            "Groundwater depth",
            "Insolation",
            "Slope",
            "Flood & hazards",
            "Biomass",
            "Soil moisture",
            "Surface material",
            "Sediment depth",
          ];
  const ids = step === 2 ? [0, 1, 4, 5, 6, 7] : names.map((_, i) => i);
  if (step >= 3 && step < 6) {
    for (let i = ids.length - 1; i >= 0; i--) {
      if (![0, 1, 2, 7, 11, 12].includes(ids[i])) {
        ids.splice(i, 1);
        names.splice(i, 1);
      }
    }
  }
  const legend = () => {
    $("legend").hidden = layer === 0;
    const keys =
      step === 1
        ? [
            "",
            "Blue depths · Green lowlands · White peaks",
            "Plate colors · Orange subduction",
            "Thin 5 km → Thick 58 km",
          ]
        : step === 2
          ? [
              "",
              "Blue depths · Green lowlands · White peaks",
              "",
              "",
              "Dry → 1,000 → 3,700 mm/yr",
              "Cold −24 → Warm 38 °C",
              "Ice · cyan at 1,200 m",
              "Cyan rivers ≥1,100 m³/s · Thicker lines carry more flow · Blue lakes · Amber salt basins",
            ]
          : [
              "",
              "Lowest → Highest in view",
              "Cyan · water and strong flow",
              "Low → High fertility",
              "0 → 33 cm humus",
              "Surface → 10 m deep",
              "Shade → Full sun",
              "Level → 48° or steeper",
              "Blue flood · Mint spring · Red unstable",
              "Bare → Dense cover",
              "Dry → Saturated",
              "Gray resistant · Rust erodible",
              "Bare → 3 m sediment",
            ];
    const ramps =
      step === 1
        ? ["", "", "", "#192e45,#ffa151"]
        : step === 2
          ? ["", "", "", "", "#bf7d36,#29b599,#173bbf", "#0a2663,#fc6629"]
          : [
              "",
              "#1f455e,#f0c469",
              "",
              "#70381c,#82e864",
              "#bd8552,#291008",
              "#21b8eb,#a35c26",
              "#2b2466,#ffca36",
              "#38995c,#eb3d1f",
              "",
              "#9e7146,#36d496",
              "#aa693b,#38bcff",
              "#7b8998,#ef7950",
              "#604a3d,#f9dc89",
            ];
    text("legend", keys[layer] ?? "");
    if (ramps[layer])
      $("legend").style.setProperty(
        "--ramp",
        "linear-gradient(90deg," + ramps[layer] + ")",
      );
    $("legend").classList.toggle("ramp", !!ramps[layer]);
  };
  legend();
  const pop = $("popover");
  pop.innerHTML =
    '<small>Map layer</small><select id="layer" aria-label="Map layer">' +
    names
      .map((n, i) => '<option value="' + ids[i] + '">' + n + "</option>")
      .join("") +
    "</select>";
  input("layer").value = String(layer);
  input("layer").onchange = () => {
    layer = +input("layer").value;
    legend();
    (step < 3 ? full : view.terrain).u.layer.value = layer;
    if (step === 2) {
      mode = layer === 7 ? 1 : 0;
      full.clouds = full.wind = layer === 0;
      input("wind").checked = full.wind;
      input("clouds").checked = full.clouds;
      refreshReset(input("wind"));
      refreshReset(input("clouds"));
      views();
      icons();
    }
  };
  resetFor(input("layer"), "0", "map layer");
  function toggle(
    id: string,
    label: string,
    v: boolean,
    change: (b: boolean) => void,
  ) {
    pop.insertAdjacentHTML(
      "beforeend",
      '<label class="row"><input type="checkbox" id="' +
        id +
        '" ' +
        (v ? "checked" : "") +
        ">" +
        label +
        "</label>",
    );
    input(id).onchange = () => change(check(id));
    resetFor(input(id), ["clouds", "wind", "ghost"].includes(id), label);
  }
  if (step < 3) {
    toggle(
      "grid",
      "Graticule",
      full.u.grid.value,
      (v) => (full.u.grid.value = v),
    );
    toggle("clouds", "Cloud layers", full.clouds, (v) => (full.clouds = v));
  }
  if (step === 2) {
    toggle("wind", "Wind streamlines", full.wind, (v) => (full.wind = v));
    pop.insertAdjacentHTML(
      "beforeend",
      '<select id="windLayer" aria-label="Wind layer"><option value="0">Surface · 0–2 km</option><option value="1">Clouds · 2–7 km</option><option value="2">Jets · 7–14 km</option></select>',
    );
    input("windLayer").value = String(full.windLayer);
    input("windLayer").onchange = () =>
      (full.windLayer = +input("windLayer").value);
    resetFor(input("windLayer"), "0", "wind layer");
    toggle("rain", "Rain", full.rain, (v) => (full.rain = v));
    pop.insertAdjacentHTML(
      "beforeend",
      '<label>Season · winter to summer<input type="range" id="season" min="-1" max="1" step=".01" value="' +
        full.u.season.value +
        '"></label>',
    );
    input("season").oninput = () => {
      full.u.season.value = +input("season").value;
      fill(input("season"));
    };
    fill(input("season"));
    resetFor(input("season"), 0, "season");
  }
  if (step >= 3) {
    pop.insertAdjacentHTML(
      "beforeend",
      '<label>Vertical exaggeration<input id="relief" type="range" min="0.1" max="6" step=".05" value="' +
        view.terrain.relief +
        '"></label>',
    );
    input("relief").oninput = () => {
      view.terrain.relief = +input("relief").value;
      fill(input("relief"));
      input("relief").title =
        "Vertical scale " +
        round(view.terrain.relief, 2) +
        "×. Set to 1 for true proportions.";
    };
    fill(input("relief"));
    resetFor(input("relief"), 1, "vertical exaggeration");
  }
  toggle("ghost", "Ghost shoreline", full.u.ghost.value, (v) => {
    full.u.ghost.value = view.terrain.u.ghost.value = v;
  });
}
async function navigate(next: number) {
  if (step === next) {
    if (!$("retry").hidden) run();
    return;
  }
  stop();
  clearTimeout(zoomTimer);
  const from = step;
  if ((await view.align(next, parked ? 1 : t)) && step === from) go(next, true);
}
function go(next: number, aligned = false) {
  if (!aligned) view.interrupt();
  clearTimeout(zoomTimer);
  zoomArea = undefined;
  $("whole").hidden = true;
  if (next !== 6) baked = false;
  if (step === 6 && next < 6) invalidate(6);
  clearTimeout(pending);
  stop();
  redraw = true;
  const backToWeather = aligned && next === 2 && step > 2;
  step = view.step = next;
  t = 1;
  mode = layer = 0;
  view.cut = false;
  full.setMode(0, view.camera);
  full.u.layer.value = view.terrain.u.layer.value = 0;
  full.clouds = true;
  full.wind = true;
  full.u.season.value = 0;
  setLayersOpen(false);
  document.querySelector("aside")!.classList.remove("show");
  if (step > 2) {
    view.terrain.clear();
    view.terrain.domain = null;
  }
  if (step >= 4) void parkTimeline();
  else if (step < 3) void restoreTimeline();
  view.home(backToWeather);
  render();
  $("scroll").scrollTop = 0;
  if (replay && step === 6) {
    baked = !!replay.baked;
    zoomArea = replay.zoomArea;
    $("whole").hidden = !zoomArea;
  }
  run();
}
function time() {
  displayBudget();
  const elapsed = round(
    (1 - t) * [0, value("tectonics.age_myr"), 21, 0, 2000, 50][step],
    2,
  );
  text(
    "now",
    step === 6
      ? round((t * value("detail.ecology_sim_years")) / 1000, 1) + " kyr"
      : !elapsed
        ? "Present"
        : "−" + elapsed + (step === 1 ? " Myr" : " kyr"),
  );
  input("time").value = String(t);
  fill(input("time"));
  refreshReset(input("time"));
  $<HTMLButtonElement>("lock").disabled =
    playing || t === 1 || !$("progress").hidden;
}
function stop() {
  playing = false;
  $("play").innerHTML = icon("play");
  icons();
  $("play").setAttribute("aria-label", "Play");
}
$("play").onclick = () => {
  if (playing) {
    stop();
    time();
    return;
  }
  if (t >= 1) t = 0;
  playing = true;
  $("play").innerHTML = icon("pause");
  $("play").setAttribute("aria-label", "Pause");
  icons();
};
input("time").oninput = () => {
  if (playing) stop();
  t = +input("time").value;
  time();
};
$("lock").onclick = () => {
  world.overrides["tectonics.age_myr"] = round(
    value("tectonics.age_myr") * t,
    3,
  );
  invalidate(1);
  go(1);
};
function setLayersOpen(open: boolean) {
  $("popover").hidden = !open;
  $("layers").setAttribute("aria-expanded", String(open));
}
$("layers").onclick = () => setLayersOpen($("popover").hidden);
$("viewport").addEventListener(
  "pointerdown",
  (e) => {
    if (e.target !== view.canvas) return;
    setLayersOpen(false);
    document.querySelector("aside")!.classList.remove("show");
  },
  true,
);
$("water").onclick = () => {
  $("water").classList.toggle("on", (view.water = !view.water));
  $("water").setAttribute("aria-pressed", String(view.water));
};
document.onkeydown = (e) => {
  if ($("comparison")) return;
  const target = e.target as Element;
  if (
    (e.metaKey || e.ctrlKey) &&
    !e.altKey &&
    e.key.toLowerCase() === "z" &&
    !target.matches("input:not([type=range]), textarea, [contenteditable]")
  ) {
    e.preventDefault();
    $(e.shiftKey ? "redo" : "undo").click();
    return;
  }
  if (e.key === "Escape" && !$("popover").hidden) {
    setLayersOpen(false);
    $("layers").focus();
    return;
  }
  if (
    (e.target as Element).matches(
      "input:not([type=range]):not([type=checkbox]),select,textarea",
    ) ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey
  )
    return;
  if (e.key.toLowerCase() === "w" && !e.repeat) $("water").click();
  if (e.key === "Escape") {
    setLayersOpen(false);
    document.querySelector("aside")!.classList.remove("show");
  }
  if (
    e.code === "Space" &&
    step !== 3 &&
    !target.matches("button,summary,input[type=checkbox]")
  ) {
    e.preventDefault();
    $("play").click();
  }
};
$("panel").onclick = () =>
  document.querySelector("aside")!.classList.toggle("show");
$("next").onclick = () => (step === 6 ? run(false, true) : navigate(step + 1));
$("back").onclick = () => navigate(step - 1);
$("export").onclick = () => (step === 6 ? run(false, true) : navigate(6));
$("reset").onclick = () => {
  for (const p of params) if (scope(p) === step) delete world.overrides[p.key];
  if (info)
    for (const i of [[], [0, 1, 2], [3, 4], [5], [6], [7], [8]][step])
      delete world.solvers[info.names[i]];
  invalidate(step);
  go(step);
};
$("cancel").onclick = () => {
  view.interrupt();
  liveHistory = false;
  full.previewSea = 0;
  ++job;
  worker?.terminate();
  worker = undefined;
  progress("");
  waitingImport = false;
  clearTimeout(pending);
  $("retry").hidden = false;
  notice("Calculation stopped. The map may be incomplete.");
};
$("retry").onclick = () => run();
function applySeed() {
  const seed = input("seed").value.trim();
  if (new TextEncoder().encode(seed).length > 128) {
    notice("Use a seed of up to 128 UTF-8 bytes");
    return;
  }
  if (!seed || seed === world.master_seed) {
    input("seed").value = world.master_seed;
    refreshReset(input("seed"));
    return;
  }
  view.forgetWeather();
  input("seed").value = world.master_seed = seed;
  refreshReset(input("seed"));
  delete world.seed_override;
  invalidate(1);
  go(1);
}
$("applySeed").onclick = applySeed;
input("seed").onkeydown = (e) => {
  if (e.key === "Enter") applySeed();
  if (e.key === "Escape") {
    input("seed").value = world.master_seed;
    refreshReset(input("seed"));
  }
};
$("random").onclick = () => {
  input("seed").value = crypto
    .getRandomValues(new BigUint64Array(1))[0]
    .toString(16)
    .padStart(16, "0");
  applySeed();
};
function download(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
$("save").onclick = () => {
  const recipe = structuredClone(world);
  if (info)
    info.names.forEach(
      (k: string, i: number) => (recipe.solvers[k] ??= info.ids[i]),
    );
  download(
    new Blob([JSON.stringify(recipe, null, 2)], { type: "application/json" }),
    "worldbuilder-v5.json",
  );
};
$("open").onclick = () => input("file").click();
input("file").onchange = async () => {
  const file = input("file").files?.[0];
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    clearTimeout(pending);
    waitingImport = true;
    (worker ??= connect(false)).postMessage({
      job: ++job,
      world: json.world ?? json,
      validate: true,
      single: location.search.includes("single"),
      preview: false,
    });
  } catch {
    notice("Choose a JSON descriptor or manifest");
  }
  input("file").value = "";
};

view.controls.addEventListener("change", () => (redraw = true));
for (const event of ["click", "input", "resize", "keydown", "pointerup"])
  window.addEventListener(event, () => (redraw = true));
new ResizeObserver(() => (redraw = true)).observe(view.canvas);
function draw(ms: number) {
  if (playing) {
    t = Math.min(
      1,
      t + (Math.min(ms - stamp, 100) * +input("speed").value) / 24000,
    );
    if (t === 1) {
      stop();
      redraw = true;
    }
    time();
  }
  stamp = ms;
  if (redraw || playing || step !== 1 || view.drag) {
    redraw = false;
    view.draw(parked || liveHistory ? 1 : t, ms / 1000);
  }
  requestAnimationFrame(draw);
}
resetFor(input("seed"), "atlas", "seed", () => {
  input("seed").value = "atlas";
  applySeed();
});
resetFor(input("speed"), "1", "playback speed");
resetFor(input("time"), 1, "timeline");
const openIssues = observatory();
debugWand(
  view,
  () => ({
    world,
    focus: view.focus,
    step,
    stage: steps[step],
    mode,
    layer,
    t,
    playing,
    speed: +input("speed").value,
    zoomArea,
    baked,
    liveHistory,
    clock: view.lastClock,
    selection: view.polygon.map((p) => p.toArray()),
    site: step >= 2 ? $("site").innerText : undefined,
    budget: step <= 2 ? full.budget(step, liveHistory ? 1 : t) : undefined,
    interface: {
      scroll: $("scroll").scrollTop,
      layersOpen: !$("popover").hidden,
      sections: [...$("controls").querySelectorAll("details")].map((d) => ({
        name: d.querySelector("summary")?.textContent,
        open: d.open,
      })),
    },
    parameters: Object.fromEntries(params.map((p) => [p.key, value(p.key)])),
    solvers:
      info &&
      Object.fromEntries(
        info.names.map((name: string, i: number) => [
          name,
          world.solvers[name] ?? info.ids[i],
        ]),
      ),
    constants: info?.constants,
    stageKey,
    orbitKey,
    calculation: $("message").textContent,
    worker: { ...$("viewport").dataset },
    camera: {
      position: view.camera.position.toArray(),
      up: view.camera.up.toArray(),
      target: view.controls.target.toArray(),
      fov: view.camera.fov,
    },
    display: {
      water: view.water,
      cut: view.cut,
      slice: view.slice,
      relief: view.terrain.relief,
      grid: full.u.grid.value,
      ghost: full.u.ghost.value,
      clouds: full.clouds,
      wind: full.wind,
      windLayer: full.windLayer,
      rain: full.rain,
      season: full.u.season.value,
      opacity: full.opacity,
    },
    domain: step > 2 ? selectedArea : undefined,
  }),
  download,
  openIssues,
);
hints();
render();
if (replayId > 0 && Number.isSafeInteger(replayId)) {
  progress("Loading report #" + replayId);
  api(replayId + "/report")
    .then((r) => {
      replay = r;
      waitingImport = true;
      (worker ??= connect(false)).postMessage({
        job: ++job,
        world: r.world,
        validate: true,
        single: location.search.includes("single"),
        preview: false,
      });
    })
    .catch((e) => {
      notice(String(e));
      run();
    });
} else if (sample) {
  baked = true;
  go(6);
} else run();
requestAnimationFrame(draw);
