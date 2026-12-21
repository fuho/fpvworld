import { living } from "./living/session";
import { refreshReset, resetFor } from "./reset";
import { startReview, loadReview } from "./review";
import { outputInfo } from "./ui/panels";
import { app, view, full } from "./state/workbook";
import { text, round, input } from "./ui/common";
import { $, Place, format, pointInArea } from "./view";
import { site, riverSite } from "./site";
import { fill, scope } from "./ui/panels";
import { checkpoint, bindHistory } from "./state/history";
import { run, connect, bindWorkerClient, resetWorker } from "./worker-client";
import {
  stop,
  draw,
  bindTimeline,
  modelTime,
  time,
  setDate,
  axis,
} from "./timeline";
import { render } from "./ui/workbook";
import { hints } from "./hints";

export function notice(message: string) {
  clearTimeout(app.toastId);
  text("toast", message);
  $("toast").hidden = false;
  app.toastId = window.setTimeout(() => ($("toast").hidden = true), 3600);
}
view.notice = notice;
export function setFocus() {
  view.forgetWeather();
  view.focus = Array.from({ length: 7 }, () => ({
    center_lat: app.world.extract.center_lat,
    center_lon: app.world.extract.center_lon,
  }));
  view.extract = app.world.extract;
}
setFocus();
view.home();
bindWorkerClient();
bindTimeline();
bindHistory();
export function value(key: string): number {
  if (key === "planet.age_gyr" && "tectonics.age_myr" in app.world.overrides)
    return (
      (Math.min((app.world.overrides[key] ?? 4.54) * 1000, 100) +
        app.world.overrides["tectonics.age_myr"]) /
      1000
    );
  if (key === "tectonics.age_myr")
    return (
      app.world.overrides[key] ??
      Math.max(0, value("planet.age_gyr") * 1000 - 100)
    );
  return (
    app.world.overrides[key] ??
    app.info?.derived?.[key] ??
    app.params.find((d) => d.key === key)?.default ??
    0
  );
}
export function place(p: Place, heading?: number) {
  const pos = {
    center_lat: round(p.center_lat, 7),
    center_lon: round(p.center_lon, 7),
  };
  for (let i = app.step + 1; i <= 6; i++) view.focus[i] = pos;
  Object.assign(app.world.extract, pos);
  if (app.step === 6) {
    view.focus[6] = pos;
    text("location", format(pos));
  }
  if (heading !== undefined) app.world.extract.heading_deg = round(heading, 1);
  for (const [k, v] of Object.entries(app.world.extract))
    if ($(k)) {
      input(k).value = String(v);
      refreshReset(input(k));
    }
  invalidate(app.step + 1);
  clearTimeout(siteTimer);
  siteTimer = window.setTimeout(refreshSite, 90);
}
export let siteTimer = 0;
export function refreshSite() {
  clearTimeout(siteTimer);
  if (app.step < 2 || app.step === 7) return;
  const ready = $("viewport").dataset.ready === String(app.step);
  const map = view.terrain;
  $("sitePanel").hidden = false;
  $("findRiver").hidden = app.step === 6;
  $<HTMLButtonElement>("findRiver").disabled = !ready;
  text("siteLabel", app.step === 6 ? "View centre · final" : "Focus · present");
  $("site").innerHTML = ready ? site(view) : "Waiting for map";
  text(
    "mesh",
    !ready
      ? ""
      : app.step === 2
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
  if (app.step === 2) {
    view.home();
    $("map7").click();
  }
  text("location", format(p));
  refreshSite();
};
view.onSelect = (p, heading) =>
  app.step === 7 ? living.pin(p) : place(p, heading);
view.onResize = (width, height) => {
  const e = app.world.extract;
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
$("previousFrame").onclick = () => navigate(app.step - 1);
$("nextFrame").onclick = () => navigate(app.step + 1);
view.onPlane = () => {
  app.redraw = true;
};
view.canvas.addEventListener("pointermove", () => {
  if (full.mode === 2) app.redraw = true;
});
view.canvas.addEventListener("pointerleave", () => {
  if (full.mode === 2) app.redraw = true;
});
view.onSlice = (v) => {
  if ($("slice")) {
    input("slice").value = String(v);
    fill(input("slice"));
    refreshReset(input("slice"));
  }
};
export function invalidate(from: number) {
  checkpoint();
  if (app.zoomArea) leaveZoom(false);
  app.dirty = Math.min(app.dirty, from);
  app.baked = false;

  document
    .querySelectorAll("nav button")
    .forEach((el, i) =>
      el.classList.toggle("visited", i + 1 < app.dirty && i + 1 !== app.step),
    );
}
export function progress(s: string) {
  $("progress").hidden = !s;
  $("viewport").setAttribute("aria-busy", String(!!s));
  text("message", s);
}
$("progress").querySelector("span")!.id = "message";
export function leaveZoom(reload: boolean) {
  app.zoomArea = undefined;
  $("whole").hidden = true;
  view.home();
  if (reload) run();
}
$("whole").onclick = () => leaveZoom(true);
view.onZoom = () => {
  clearTimeout(app.zoomTimer);
  if (app.step !== 6 || app.baked || app.zoomArea || !$("progress").hidden)
    return;
  app.zoomTimer = window.setTimeout(() => {
    const e = app.world.extract;
    if (
      app.step !== 6 ||
      app.zoomArea ||
      app.baked ||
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
    app.zoomArea = { ...e, ...center, width_m: w, height_m: h };
    $("whole").hidden = false;
    view.home();
    run();
  }, 350);
};
export function change() {
  // Retire the old job immediately, including the debounce interval.
  ++app.job;
  delete $("viewport").dataset.ready;
  refreshSite();
  invalidate(app.step);
  stop();
  clearTimeout(app.pending);
  if (app.drag) {
    app.wasPreview = true;
    run(true);
  } else app.pending = window.setTimeout(() => run(), 200);
}
export function releaseDrag() {
  if (!app.drag) return;
  app.drag = false;
  checkpoint();
  if (app.wasPreview) {
    app.wasPreview = false;
    app.redraw = true;
    clearTimeout(app.pending);
    app.pending = window.setTimeout(() => run(), 200);
  }
}
window.addEventListener("pointerup", releaseDrag);
window.addEventListener("pointercancel", releaseDrag);
export async function navigate(next: number) {
  const sys = document.getElementById("system");
  if (sys && !sys.hidden && $("viewport").dataset.ready !== "1") {
    notice("Select a rocky planet and click Simulate first");
    return;
  }
  if (app.step === next) {
    if (!$("retry").hidden) run();
    return;
  }
  stop();
  clearTimeout(app.zoomTimer);
  const from = app.step;
  if (from === 7 || next === 7) {
    go(next);
    return;
  }
  if ((await view.align(next, modelTime())) && app.step === from) {
    const oldest =
      next === 1
        ? axis().age
        : next === 6
          ? value("detail.ecology_sim_years")
          : axis().marks[next];
    const target = Math.min(oldest, app.before);
    if (target < app.before)
      notice("Moved to the earliest available date at this resolution.");
    go(next, true, target);
  }
}
export function go(next: number, aligned = false, cursor?: number) {
  if (app.step === 7) living.leave();
  if (!aligned) view.interrupt();
  clearTimeout(app.zoomTimer);
  app.zoomArea = undefined;
  $("whole").hidden = true;
  if (next !== 6) app.baked = false;
  if (app.step === 6 && next < 6) invalidate(6);
  clearTimeout(app.pending);
  if (cursor === undefined) stop();
  full.genesis = -1;
  app.redraw = true;
  const returning = aligned && next === 2 && app.step > 2;
  app.step = view.step = next;
  setDate(cursor ?? 0);
  app.mode = app.layer = 0;
  view.cut = false;
  full.setMode(0, view.camera);
  full.u.layer.value = view.terrain.u.layer.value = 0;
  setLayersOpen(false);
  document.querySelector("aside")!.classList.remove("show");
  if (app.step > 2) {
    view.terrain.clear();
    view.terrain.domain = null;
  }

  view.home(returning);
  if (app.replay && app.step === 6) {
    app.baked = !!app.replay.baked;
    app.zoomArea = app.replay.zoomArea;
    $("whole").hidden = !app.zoomArea;
  }
  render();
  $("scroll").scrollTop = 0;
  run();
}
export function setLayersOpen(open: boolean) {
  $("popover").hidden = !open;
  $("inspect").hidden = open || app.step === 2 || app.mode === 0;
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
  if ($("comparison") || document.querySelector("dialog[open]")) return;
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
    !target.matches("button,summary,input[type=checkbox]")
  ) {
    e.preventDefault();
    $("play").click();
  }
};
$("panel").onclick = () =>
  document.querySelector("aside")!.classList.toggle("show");
$("next").onclick = () =>
  app.step === 6 ? run(false, true) : navigate(app.step === 7 ? 6 : app.step + 1);
$("back").onclick = () => navigate(app.step - 1);
$("export").onclick = () => (app.step === 6 ? run(false, true) : navigate(6));
$("reset").onclick = () => {
  if (app.step === 7) return living.run(true);
  for (const p of app.params)
    if (scope(p) === app.step) delete app.world.overrides[p.key];
  if (app.info)
    for (const i of [[], [0, 1, 2, 9], [3, 4], [5], [6], [7], [8]][app.step])
      delete app.world.solvers[app.info.names[i]];
  invalidate(app.step);
  go(app.step);
};
export function applySeed() {
  const seed = input("seed").value.trim();
  if (new TextEncoder().encode(seed).length > 128) {
    notice("Use a seed of up to 128 UTF-8 bytes");
    return;
  }
  if (!seed || seed === app.world.master_seed) {
    input("seed").value = app.world.master_seed;
    return;
  }
  input("seed").value = app.world.master_seed = seed;
  view.forgetWeather();
  refreshReset(input("seed"));
  delete app.world.seed_override;
  invalidate(1);
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches && !app.replay) {
    resetWorker();
    stop();
    delete $("viewport").dataset.ready;
    progress("");
    full.frames = [];
    window.dispatchEvent(new Event("wb:new-seed"));
    return;
  }
  go(1);
  window.dispatchEvent(new Event("wb:new-seed"));
}
$("applySeed").onclick = applySeed;
input("seed").onkeydown = (e) => {
  if (e.key === "Enter") applySeed();
  if (e.key === "Escape") {
    input("seed").value = app.world.master_seed;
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
export function download(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
$("save").onclick = () => {
  const recipe = structuredClone(app.world);
  if (app.info)
    app.info.names.forEach(
      (k: string, i: number) => (recipe.solvers[k] ??= app.info.ids[i]),
    );
  download(
    new Blob([JSON.stringify(recipe, null, 2)], { type: "application/json" }),
    "worldbuilder.json",
  );
};
$("open").onclick = () => input("file").click();
input("file").onchange = async () => {
  const file = input("file").files?.[0];
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    clearTimeout(app.pending);
    app.waitingImport = true;
    (app.worker ??= connect(false)).postMessage({
      job: ++app.job,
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

view.controls.addEventListener("change", () => (app.redraw = true));
for (const event of ["click", "input", "resize", "keydown", "pointerup"])
  window.addEventListener(event, () => (app.redraw = true));
new ResizeObserver(() => (app.redraw = true)).observe(view.canvas);
resetFor(input("seed"), "atlas", "seed", () => {
  input("seed").value = "atlas";
  applySeed();
});
resetFor(input("speed"), "1", "playback speed");
resetFor(
  input("time"),
  "present",
  "timeline",
  () => {
    stop();
    if (app.step === 7) return living.seek(Number(input("time").max));
    full.genesis = -1;
    setDate(0);
    app.redraw = true;
    time();
  },
  () => app.before > 0,
);
startReview();
hints();
render();
loadReview();
requestAnimationFrame(draw);
