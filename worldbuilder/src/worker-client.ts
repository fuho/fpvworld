import { living } from "./living/session";
import { full, app, view, cacheKey, histories } from "./state/workbook";
import { $, titleSize, domain } from "./view";
import {
  notice,
  progress,
  setFocus,
  invalidate,
  go,
  value,
  download,
  refreshSite,
} from "./main";
import { input, text, round, steps } from "./ui/common";
import { render } from "./ui/workbook";
import { stats } from "./ui/panels";
import { time, stop, setDate, notifyLiveEra, resetLiveEra } from "./timeline";

import { positionReplay, restoreReplay } from "./review";
import { EpochStore } from "./archive";
let archive: EpochStore | undefined;
const MAX_HISTORY_BYTES = 48 * 1024 * 1024;
const MAX_HISTORY_ENTRIES = 3;

function historyBytes(frames: any[]): number {
  let bytes = 0;
  for (const f of frames) bytes += f?.vertices?.byteLength ?? 0;
  return bytes;
}

function pruneHistories() {
  let total = 0;
  for (const frames of histories.values()) total += historyBytes(frames);
  while (
    histories.size > 1 &&
    (histories.size > MAX_HISTORY_ENTRIES || total > MAX_HISTORY_BYTES)
  ) {
    const oldestKey = histories.keys().next().value!;
    total -= historyBytes(histories.get(oldestKey)!);
    histories.delete(oldestKey);
  }
}

let globeJob = -1;
type PrewarmState = {
  key: string;
  job: number;
  planetIndex: number;
  defaultPlanetIndex: number;
  info?: any;
  frames: any[];
  climate?: any;
  done?: any;
  progressMsg: string;
  handle?: (d: any) => void;
};
let prewarm: PrewarmState | undefined;
function sortedRecord(rec: Record<string, any> | undefined): [string, any][] {
  return Object.entries(rec ?? {}).sort(([a], [b]) => a.localeCompare(b));
}
function prewarmKey(world: any, defaultPlanetIdx: number): string {
  const overrides = { ...(world?.overrides ?? {}) };
  if (overrides["origins.planet_index"] === undefined && defaultPlanetIdx >= 0) {
    overrides["origins.planet_index"] = defaultPlanetIdx;
  }
  return JSON.stringify([
    world?.master_seed ?? "",
    sortedRecord(overrides),
    sortedRecord(world?.solvers),
  ]);
}
export function getPrewarmStatus() {
  if (!prewarm) return null;
  return {
    planetIndex: prewarm.planetIndex,
    frames: prewarm.frames.length,
    done: !!prewarm.done,
  };
}
export function hasMatchingPrewarm(
  world: any,
  planetIndex: number,
  defaultPlanetIndex: number,
): boolean {
  if (!prewarm) return false;
  const candidate = {
    ...world,
    overrides: { ...(world?.overrides ?? {}), "origins.planet_index": planetIndex },
  };
  return prewarmKey(candidate, defaultPlanetIndex) === prewarm.key;
}
function emitPrewarm() {
  window.dispatchEvent(
    new CustomEvent("wb:prewarm", {
      detail: getPrewarmStatus(),
    }),
  );
}
export function cancelPrewarm() {
  if (!prewarm) return;
  prewarm = undefined;
  globeJob = -1;
  app.worker?.terminate();
  app.worker = undefined;
  emitPrewarm();
}
export function prewarmPlanet(
  baseWorld: any,
  planetIndex: number,
  defaultPlanetIndex: number,
) {
  if (app.replay || app.step !== 1 || $("viewport").dataset.ready === "1") return;
  const targetWorld = structuredClone(baseWorld);
  targetWorld.overrides = {
    ...(targetWorld.overrides ?? {}),
    "origins.planet_index": planetIndex,
  };
  const key = prewarmKey(targetWorld, defaultPlanetIndex);
  if (prewarm?.key === key) return;
  if (prewarm) {
    prewarm = undefined;
    app.worker?.terminate();
    app.worker = undefined;
  }
  const id = ++app.job;
  const w = (app.worker ??= connect(false));
  prewarm = {
    key,
    job: id,
    planetIndex,
    defaultPlanetIndex,
    frames: [],
    progressMsg: "Precomputing planet & tectonics",
  };
  globeJob = id;
  emitPrewarm();
  w.postMessage({
    job: id,
    world: targetWorld,
    reconstructing: false,
    stage: 1,
    drainage: false,
    single: location.search.includes("single"),
    domain: null,
    preview: false,
    exporting: false,
    compress: false,
    bake: false,
    histories: [],
  });
}
let diskListener: ((summary: any, frames: Float32Array) => void) | undefined;
let diskWorker: Worker | undefined;
export function onDisk(fn: (summary: any, frames: Float32Array) => void) {
  diskListener = fn;
}
export function requestDisk(world = app.world) {
  const id = ++app.diskJob;
  const w = (diskWorker ??= (() => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data: d }) => {
      if (d.type === "disk" && d.diskJob === app.diskJob) {
        diskListener?.(d.summary, d.frames);
      } else if (d.type === "error") {
        notice(d.message);
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      diskWorker = undefined;
      notice(e.message || "Formation worker failed to load");
    };
    return worker;
  })());
  w.postMessage({
    diskAction: "simulate",
    diskJob: id,
    world,
    single: true,
  });
}
export function flushHistory() {
  if (app.liveHistory) {
    app.liveHistory = false;
    resetLiveEra();
    setDate(0);
  }
  if (archive) {
    full.archive = archive;
    archive.finish();
  }
  if (!app.incoming.length) return;

  for (const frame of app.incoming) full.addFrame(frame, app.info.constants);
  app.incoming = [];
  app.redraw = true;
}
export function connect(coarse: boolean) {
  const w = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  w.onerror = (e) => {
    w.terminate();
    if (coarse) {
      if (w === app.previewWorker) app.previewWorker = undefined;
      return;
    }
    if (w !== app.worker) return;
    app.worker = undefined;
    app.waitingImport = false;
    app.incoming = [];
    app.liveHistory = false;
    app.replay = undefined;
    stop();
    view.interrupt();
    $("retry").hidden = false;
    notice(e.message || "Worker failed to load");
    progress("");
  };
  let schema: {
    params: import("./state/history").Param[];
    names: string[];
    ids: string[];
    alternates: string[];
  };
  const handleMessage = (d: any) => {
    if (d.type === "metadata") {
      schema = d;
      view.terrain.setRocks(d.stacks, d.rocks);
      return;
    }
    if (d.type === "disk") {
      if (d.diskJob === app.diskJob) diskListener?.(d.summary, d.frames);
      return;
    }
    // Isolated speculative prewarm buffer: never mutates app.info / full.frames / data-ready
    // while Stage 0 is open, so the solar system stays pristine until the user clicks Simulate.
    if (!coarse && prewarm && d.job === prewarm.job) {
      if (d.type === "info") {
        prewarm.info = { ...schema, ...d.info };
      } else if (d.type === "progress") {
        prewarm.progressMsg = d.message;
      } else if (d.type === "era") {
        prewarm.frames.push(d);
        emitPrewarm();
      } else if (d.type === "climate") {
        prewarm.climate = d;
      } else if (d.type === "done") {
        prewarm.done = d;
        emitPrewarm();
      } else if (d.type === "error") {
        prewarm = undefined;
        emitPrewarm();
      }
      return;
    }
    if (coarse ? !app.drag || d.job !== app.previewJob : d.job !== app.job)
      return;
    if (!coarse && app.step === 7 && d.type.startsWith("living_")) {
      living.receive(d);
      return;
    }
    if (d.type === "error") {
      if (coarse) return;
      globeJob = -1;
      stop();
      view.interrupt();
      app.incoming = [];
      app.liveHistory = false;
      app.replay = undefined;
      full.previewSea = 0;
      if (!coarse && !app.waitingImport) $("retry").hidden = false;
      notice(d.message);
      progress("");
      app.waitingImport = false;
      return;
    }
    if (d.type === "info") {
      if (app.waitingImport && !coarse) {
        app.waitingImport = false;
        app.world = {
          ...d.info.world,
          overrides: d.info.world.overrides ?? {},
          solvers: d.info.world.solvers ?? {},
        };
        input("seed").value = app.world.master_seed;
        setFocus();
        if (app.replay) view.focus = structuredClone(app.replay.focus);
        invalidate(1);
        go(app.replay?.step ?? 1);
        return;
      }
      if (!coarse) app.stageKey = d.info.stageKey;
      const cold = !app.info;
      app.info = { ...schema, ...d.info };
      app.params = app.info.params;
      // Match the present-to-maximum temperature anomaly in global::climate.
      full.u.coolingC.value =
        6 *
        value("climate.glacial_intensity") *
        (0.7 +
          0.25 * app.info.constants.season_factor +
          3 * value("orbit.eccentricity"));
      view.radius = app.info.constants.radius_km * 1000;
      if (app.replay && !coarse) positionReplay(app.replay);
      if (cold) render();
      else if (!app.drag && app.step === 1)
        for (const [key, val] of Object.entries(d.info.derived)) {
          const range = input(key);
          if (!range || key in app.world.overrides) continue;
          range.value = String(val);
          const num = range
            .closest(".slider")!
            .querySelector("input[type=number]") as HTMLInputElement;
          num.value = String(
            round(
              Number(val) *
                (key === "planet.ocean_frac" ||
                key === "planet.core_iron_fraction"
                  ? 100
                  : 1),
              4,
            ),
          );
        }
      stats();
      return;
    }
    if (d.type === "memory" && !coarse) {
      $("viewport").dataset.memory = String(d.bytes);
    }
    if (d.type === "progress") {
      if (!coarse) progress(d.message);
      return;
    }
    if (d.type === "era") {
      app.redraw = true;
      if (coarse) return;
      if (d.year === 0) {
        app.incoming = [];
        delete $("viewport").dataset.archive;
        archive = new EpochStore(app.info.key, () => {
          app.redraw = true;
        });
        app.orbitKey = app.info.key;
        if (!full.climateReady || app.step === 1 || app.replay)
          full.archive = archive;
      }
      archive?.append(d);
      // Replays start cold. Show the evolving world even for a regional
      // request, then switch to its terrain as soon as the first tile lands.
      if (app.step === 1 || app.replay) {
        app.visibleJob = d.job;
        const prevYear =
          full.frames.length > 0 ? full.frames[full.frames.length - 1].year : -1;
        full.addFrame(d, app.info.constants);
        if (!app.playing) {
          app.liveHistory = true;
          if (!app.replay && !view.reducedMotion) {
            notifyLiveEra(d.year, prevYear);
            if (full.frames.length <= 1) {
              setDate(Math.max(0, value("tectonics.age_myr") - d.year) * 1e6);
              time();
            }
          } else {
            setDate(Math.max(0, value("tectonics.age_myr") - d.year) * 1e6);
            if (!app.replay) time();
          }
        }
      } else if (full.climateReady || app.incoming.length) app.incoming.push(d);
      else full.addFrame(d, app.info.constants);
      if (app.step < 3 || app.replay)
        progress(
          (app.replay ? "Rebuilding planet · " : "Planet age   ") +
            Math.round(
              d.year +
                (value("planet.age_gyr") * 1000 - value("tectonics.age_myr")),
            ) +
            " / " +
            Math.round(value("planet.age_gyr") * 1000) +
            " Myr",
        );
    }
    if (d.type === "climate") {
      app.redraw = true;
      flushHistory();
      full.previewSea = 0;
      const g = full;
      g.setClimate(d, app.info.constants);
    }
    if (d.type === "snapshot") {
      if (d.step >= 1000) {
        app.frames[d.step - 1000] = d;
        return;
      }
      if (app.step > 2 && !coarse && d.stage <= app.step - 1 && !view.cover) {
        if (app.replay && app.liveHistory) flushHistory();
        app.visibleJob = d.job;
        app.previewPass = { stage: d.stage, step: d.step };
        view.terrain.show(d, app.selectedArea, []);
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
        if (app.replay && app.liveHistory) flushHistory();
        const key = cacheKey();
        if (histories.has(key)) {
          const cached = histories.get(key)!;
          histories.delete(key);
          histories.set(key, cached);
          app.frames = cached;
        } else if (app.frames.length) {
          histories.set(key, app.frames);
          pruneHistories();
        }
      }
      view.terrain.show(d, app.selectedArea, coarse ? [] : app.frames);
      text(
        "scale",
        titleSize(app.selectedArea.width_m) +
          " × " +
          titleSize(app.selectedArea.height_m) +
          (d.strip
            ? " · Strip preview"
            : app.zoomArea
              ? " · Local detail"
              : app.baked
                ? " · Baked"
                : ""),
      );
      stats();
    }
    if (d.type === "download") {
      $("viewport").dataset.windowLoads = JSON.stringify(d.windowLoads);
      download(d.blob, "worldbuilder.zip");
      notice("World bundle ready");
    }
    if (d.type === "done" && !coarse) {
      flushHistory();
      view.reveal();
      progress("");
      globeJob = -1;
      app.dirty = Math.max(app.dirty, app.step === 7 ? 3 : app.step + 1);
      app.info = { ...schema, ...d.info };
      app.visibleJob = d.job;
      app.previewPass = undefined;
      app.redraw = true;
      if (app.step === 7) {
        if (app.replay) {
          const replay = app.replay;
          app.replay = undefined;
          restoreReplay(replay);
        }
        living.enter();
        return;
      }
      $("viewport").dataset.ready = String(app.step);
      $("viewport").dataset.threads = String(d.threads);
      $("viewport").dataset.memory = String(d.memory);
      $("viewport").dataset.history = String(
        app.step === 1
          ? full.frames.length
          : app.step === 2
            ? full.recent.length
            : app.frames.length,
      );
      time();
      stats();
      refreshSite();
      if (app.replay) {
        const r = app.replay;
        app.replay = undefined;
        restoreReplay(r);
      }
    }
  };
  (w as any).__wbHandle = handleMessage;
  w.onmessage = ({ data }) => handleMessage(data);
  return w;
}
export function run(coarse = false, exporting = false) {
  const isLiving = app.step === 7;
  // Promote matching speculative prewarm from Stage 0 with zero wasted work.
  if (!coarse && !exporting && app.step === 1 && !app.replay && prewarm) {
    if (prewarmKey(app.world, prewarm.defaultPlanetIndex) === prewarm.key) {
      const pw = prewarm;
      prewarm = undefined;
      if (
        app.world.overrides["origins.planet_index"] === undefined &&
        pw.planetIndex >= 0
      ) {
        app.world.overrides["origins.planet_index"] = pw.planetIndex;
      }
      app.job = globeJob = pw.job;
      clearTimeout(app.pending);
      app.waitingImport = false;
      app.liveHistory = false;
      $("retry").hidden = true;
      app.redraw = true;
      app.previewPass = undefined;
      app.frames = [];
      delete $("viewport").dataset.ready;
      const replayMsg = (app.worker as any)?.__wbHandle;
      if (replayMsg) {
        if (pw.info) replayMsg({ type: "info", job: pw.job, info: pw.info });
        for (const f of pw.frames) replayMsg(f);
        pw.frames.length = 0;
        if (pw.climate) replayMsg(pw.climate);
        if (pw.done) {
          replayMsg(pw.done);
        } else {
          progress(pw.progressMsg || "Computing planet & tectonics");
          refreshSite();
        }
        return;
      }
    } else {
      cancelPrewarm();
    }
  }
  // A globe already in flight must finish streaming its epochs. Replacing
  // its job mid-stream would discard the topology before Step 7 can use it.
  if (isLiving && globeJob === app.job && app.worker) return;
  const modelStage = isLiving ? 1 : Math.max(1, app.step - 1);
  const id = coarse ? ++app.previewJob : ++app.job;
  if (!coarse) {
    clearTimeout(app.pending);
    app.waitingImport = false;
    app.liveHistory = false;
    $("retry").hidden = true;
    app.redraw = true;
    app.previewPass = undefined;
    if (!exporting) app.frames = [];
    progress(
      exporting
        ? "Preparing export"
        : "Computing " + steps[app.step].toLowerCase(),
    );
    delete $("viewport").dataset.ready;
    refreshSite();
  }
  const w = coarse
    ? (app.previewWorker ??= connect(true))
    : (app.worker ??= connect(false));
  if (isLiving && full.climateReady && app.dirty > 2 && !app.replay) {
    living.enter();
    return;
  }
  if (!coarse && modelStage === 1) globeJob = id;
  if (!view.orbital && !exporting)
    app.selectedArea =
      app.zoomArea ?? domain(app.step, view.focus, app.world.extract);
  w.postMessage({
    job: id,
    world: app.world,
    reconstructing: !!app.replay,
    stage: exporting ? 5 : modelStage,
    drainage: app.step === 2,
    single: location.search.includes("single"),
    domain: !view.orbital && !exporting ? app.selectedArea : null,
    preview: coarse,
    exporting,
    compress: input("compress").checked,
    bake: app.baked,
    histories: [...histories.keys()],
  });
}
export function resetWorker() {
  stop();
  view.interrupt();
  prewarm = undefined;
  histories.clear();
  app.incoming = [];
  app.liveHistory = false;
  resetLiveEra();
  full.previewSea = 0;
  globeJob = -1;
  app.worker?.terminate();
  app.worker = undefined;
  clearTimeout(app.pending);
}
export function bindWorkerClient() {
  $("cancel").onclick = () => {
    stop();
    view.interrupt();
    prewarm = undefined;
    app.incoming = [];
    app.liveHistory = false;
    resetLiveEra();
    full.previewSea = 0;
    ++app.job;
    if (app.step === 7) living.leave();
    app.worker?.terminate();
    app.worker = undefined;
    progress("");
    app.waitingImport = false;
    clearTimeout(app.pending);
    $("retry").hidden = false;
    notice("Calculation stopped. The map may be incomplete.");
  };
  $("retry").onclick = () => run();
}
