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
import { time, stop, setDate } from "./timeline";

import { positionReplay, restoreReplay } from "./review";
import { EpochStore } from "./archive";
let archive: EpochStore | undefined;
let globeJob = -1;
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
  w.onmessage = ({ data: d }) => {
    if (d.type === "metadata") {
      schema = d;
      view.terrain.setRocks(d.stacks, d.rocks);
      return;
    }
    if (d.type === "disk") {
      if (d.diskJob === app.diskJob) diskListener?.(d.summary, d.frames);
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
        full.addFrame(d, app.info.constants);
        if (!app.playing) {
          app.liveHistory = true;
          setDate(Math.max(0, value("tectonics.age_myr") - d.year) * 1e6);
          if (!app.replay) time();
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
        if (histories.has(key)) app.frames = histories.get(key)!;
        else if (app.frames.length) {
          histories.set(key, app.frames);
          if (histories.size > 6)
            histories.delete(histories.keys().next().value!);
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
  return w;
}
export function run(coarse = false, exporting = false) {
  const isLiving = app.step === 7;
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
  app.incoming = [];
  app.liveHistory = false;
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
    app.incoming = [];
    app.liveHistory = false;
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
