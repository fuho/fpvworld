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
import { time } from "./timeline";

export async function parkTimeline() {
  if (full.frames.length < 3 || app.parked || !app.orbitKey) return;
  const key = app.orbitKey,
    frames = full.frames;
  try {
    const root = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle("worldbuilder-v6", { create: true });
    const file = await root.getFileHandle(key + "-history", { create: true });
    const writer = await file.createWritable();
    for (const frame of frames)
      await writer.write(frame.data as Uint8Array<ArrayBuffer>);
    await writer.close();
    const saved = await file.getFile();
    if (
      app.step >= 4 &&
      frames === full.frames &&
      key === app.orbitKey &&
      saved.size === frames.length * frames[0].data.length
    ) {
      app.parked = saved;
      for (const f of frames.slice(1, -2)) f.data = new Uint8Array();
    }
  } catch {
    /* Keep the complete history in memory when OPFS is unavailable. */
  }
}
export async function restoreTimeline() {
  if (!app.parked || app.loadingHistory) return;
  const frames = full.frames,
    file = app.parked;
  app.loadingHistory = true;
  try {
    const data = await file.arrayBuffer(),
      stride = frames[0].data.byteLength;
    frames.forEach(
      (f, i) => (f.data = new Uint8Array(data, i * stride, stride)),
    );
    if (full.frames === frames) {
      app.parked = undefined;
      full.last = "";
      app.redraw = true;
    }
  } catch {
    if (full.frames === frames) {
      app.parked = undefined;
      app.worker?.terminate();
      app.worker = undefined;
      run();
    }
  } finally {
    app.loadingHistory = false;
  }
}
export function flushHistory() {
  if (!app.incoming.length) return;
  app.parked = undefined;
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
    if (coarse ? !app.drag || d.job !== app.previewJob : d.job !== app.job)
      return;
    if (d.type === "error") {
      if (coarse) return;
      view.interrupt();
      app.incoming = [];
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
        invalidate(1);
        go(1);
        return;
      }
      if (!coarse) app.stageKey = d.info.stageKey;
      const cold = !app.info;
      app.info = { ...schema, ...d.info };
      app.params = app.info.params;
      view.radius = app.info.constants.radius_km * 1000;
      if (cold) render();
      stats();
      return;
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
        app.orbitKey = app.info.key;
      }
      // Never replay intermediate histories over an already visible world.
      if (full.climateReady || app.incoming.length) app.incoming.push(d);
      else full.addFrame(d, app.info.constants);
      if (!coarse && app.step < 3)
        progress(
          "Plate history   " +
            Math.round(d.year) +
            " / " +
            value("tectonics.age_myr") +
            " Myr",
        );
    }
    if (d.type === "climate") {
      app.redraw = true;
      flushHistory();
      full.previewSea = 0;
      const g = full;
      g.setClimate(d, app.info.constants);
      if (g.mode === 2) g.setMode(2, view.camera);
    }
    if (d.type === "snapshot") {
      if (d.step >= 1000) {
        app.frames[d.step - 1000] = d;
        return;
      }
      if (app.step > 2 && !coarse && d.stage <= app.step - 1 && !view.cover) {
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
      download(d.blob, "worldbuilder-v6.zip");
      notice("World bundle ready");
    }
    if (d.type === "done" && !coarse) {
      flushHistory();
      view.reveal();
      progress("");
      app.dirty = Math.max(app.dirty, app.step + 1);
      app.info = { ...schema, ...d.info };
      $("viewport").dataset.ready = String(app.step);
      $("viewport").dataset.threads = String(d.threads);
      $("viewport").dataset.memory = String(d.memory);
      $("viewport").dataset.history = String(
        app.step === 1
          ? full.frames.length
          : app.step === 2
            ? 12
            : app.frames.length,
      );
      time();
      stats();
      refreshSite();
    }
  };
  return w;
}
export function run(coarse = false, exporting = false) {
  if (app.step === 1 || app.step === 6) {
    const year =
      app.step === 1
        ? value("tectonics.age_myr")
        : value("detail.ecology_sim_years") / 1000;
    const labels = $("labels").querySelectorAll("span");
    if (labels.length >= 5) {
      if (app.step === 1)
        for (let i = 0; i < 4; i++)
          labels[i].textContent =
            "−" + round((year * (4 - i)) / 4, 2) + (i ? "" : " Myr");
      else labels[4].textContent = year + " kyr";
    }
  }
  const modelStage = Math.max(1, app.step - 1);
  const id = coarse ? ++app.previewJob : ++app.job;
  if (!coarse) {
    clearTimeout(app.pending);
    app.waitingImport = false;
    $("retry").hidden = true;
    app.redraw = true;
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
  if (app.step > 2 && !exporting)
    app.selectedArea =
      app.zoomArea ?? domain(app.step, view.focus, app.world.extract);
  w.postMessage({
    job: id,
    world: app.world,
    stage: exporting ? 5 : modelStage,
    drainage: app.step === 2,
    single: location.search.includes("single"),
    domain: app.step > 2 && !exporting ? app.selectedArea : null,
    preview: coarse,
    exporting,
    compress: input("compress").checked,
    bake: app.baked,
  });
}
export function bindWorkerClient() {
  $("cancel").onclick = () => {
    view.interrupt();
    app.incoming = [];
    full.previewSea = 0;
    ++app.job;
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
