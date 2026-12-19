import diagonal from "../examples/diagonal.json";
import bend from "../examples/bend.json";
import junction from "../examples/junction.json";
import { api, observatory } from "./observatory";
import { compare } from "./comparison";
import { refreshReset } from "./reset";
import { debugWand } from "./debug";
import { app, view, full } from "./state/workbook";
import { $ } from "./view";
import { time, modelTime, setDate, axis } from "./timeline";
import { views, layers } from "./ui/layers";
import { input, icons, steps } from "./ui/common";
import { setLayersOpen, value, download, go, notice, progress } from "./main";
import { connect, run } from "./worker-client";
const replayId = Number(new URLSearchParams(location.search).get("replay"));
// Position the live reconstruction before the first frame arrives. The
// comparison and saved date still require the complete simulation.
export function positionReplay(r: any) {
  const c = view.camera;
  view.water = r.display.water;
  $("water").classList.toggle("on", view.water);
  $("water").setAttribute("aria-pressed", String(view.water));
  full.u.grid.value = r.display.grid;
  view.terrain.relief = r.display.relief;
  c.position.fromArray(r.camera.position);
  c.up.fromArray(r.camera.up);
  c.fov = r.camera.fov;
  c.updateProjectionMatrix();
  view.controls.target.fromArray(r.camera.target);
  view.controls.update();
  c.updateMatrixWorld();
}
export function restoreReplay(r: any) {
  positionReplay(r);
  const step = app.step;
  const c = view.camera,
    d = r.display;
  const mode = (app.mode = r.mode);
  const layer = (app.layer = r.layer);
  // Earlier reports stored a fraction of their selected solver pass.
  const legacy = r.cursor ?? r.t ?? 1;
  const cAxis = axis();
  setDate(
    r.beforeYears ??
      (r.genesis >= 0
        ? cAxis.age - r.genesis * (cAxis.age - cAxis.solid)
        : (1 - legacy) *
          [
            0,
            cAxis.solid,
            1e5,
            1e4,
            1e4,
            1e3,
            value("detail.ecology_sim_years"),
          ][step]),
  );
  input("autoScale").checked = r.autoScale ?? true;
  view.cut = d.cut;
  view.slice = d.slice;
  full.u.ghost.value = view.terrain.u.ghost.value = d.ghost;
  full.clouds = d.clouds;
  full.wind = d.wind;
  full.windBands = d.windBands ?? 1 << (d.windLayer ?? 0);
  full.vectors = d.vectors ?? true;
  full.section.follow = d.followPlanet ?? true;
  full.section.strength.value = d.wallOpacity ?? 0.76;
  full.rain = d.rain;
  full.u.season.value = d.season;
  full.opacity = d.opacity.slice();
  full.setMode(step === 1 ? mode : 0, c, d.cutFrame);
  if (step === 1 && mode === 2 && Number.isFinite(d.opening))
    full.section.setOpening(d.opening);
  (step <= 2 ? full : view.terrain).u.layer.value = layer;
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
  void compare(view, replayId, r, app.stageKey);
}
export function startReview() {
  const openIssues = observatory();
  debugWand(
    view,
    (camera) => {
      if (app.visibleJob !== app.job || view.cover) return;
      const {
        world,
        step,
        mode,
        layer,
        playing,
        zoomArea,
        baked,
        liveHistory,
        params,
        info,
        stageKey,
        orbitKey,
        selectedArea,
      } = app;
      // During a solve the newest displayed sample has texture coordinate
      // 1 in an incomplete archive. Replay needs its full-history date.
      const year = liveHistory ? full.frames.at(-1)?.year : undefined;
      const solid = axis().solid;
      const before =
        year === undefined ? app.before : Math.max(0, solid - year * 1e6);
      const t = year === undefined || !solid ? modelTime() : 1 - before / solid;
      const globePreview = liveHistory && step !== 1;
      const shownStep = globePreview ? 1 : step;
      return {
        autoScale: input("autoScale").checked,
        beforeYears: before,
        cursor: axis().position(before),
        frame: {
          job: app.job,
          yearMyr: year,
          terrain: app.previewPass,
          complete: $("viewport").dataset.ready === String(step),
        },
        genesis: full.genesis,
        world,
        focus: view.focus,
        step: shownStep,
        stage: steps[shownStep],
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
        budget:
          shownStep <= 2
            ? full.budget(shownStep, liveHistory ? 1 : t)
            : undefined,
        interface: {
          scroll: $("scroll").scrollTop,
          layersOpen: !$("popover").hidden,
          sections: [...$("controls").querySelectorAll("details")].map((d) => ({
            name: d.querySelector("summary")?.textContent,
            open: d.open,
          })),
        },
        parameters: Object.fromEntries(
          params.map((p) => [p.key, value(p.key)]),
        ),
        solvers:
          info &&
          Object.fromEntries(
            info.names.map((name: string, i: number) => [
              name,
              world.solvers[name] ?? info.ids[i],
            ]),
          ),
        constants: info?.constants,
        stageKey: globePreview ? info.globeKey : stageKey,
        orbitKey,
        calculation: $("message").textContent,
        worker: { ...$("viewport").dataset },
        camera: {
          position: camera.position.toArray(),
          up: camera.up.toArray(),
          target:
            camera === view.camera ? view.controls.target.toArray() : [0, 0, 0],
          fov: camera.fov,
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
          windBands: full.windBands,
          windLayer: Math.max(0, Math.floor(Math.log2(full.windBands || 1))),
          vectors: full.vectors,
          opening: full.section.opening,
          cutFrame: [
            full.section.direction.toArray(),
            full.section.tangent.toArray(),
          ],
          followPlanet: full.section.follow,
          wallOpacity: full.section.strength.value,
          rain: full.rain,
          season: full.u.season.value,
          opacity: full.opacity,
        },
        domain: shownStep > 2 ? selectedArea : undefined,
      };
    },
    download,
    openIssues,
  );
}
export function loadReview() {
  // Named test recipes are separate from the immutable report replays.
  const sample = new Map([
    ["diagonal", diagonal],
    ["bend", bend],
    ["junction", junction],
  ]).get(new URLSearchParams(location.search).get("example") ?? "");
  if (replayId > 0 && Number.isSafeInteger(replayId)) {
    progress("Loading report #" + replayId);
    api(replayId + "/report")
      .then((r) => {
        app.replay = r;
        app.waitingImport = true;
        (app.worker ??= connect(false)).postMessage({
          job: ++app.job,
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
    app.world = { ...structuredClone(sample), schema_version: 3, solvers: {} };
    input("seed").value = app.world.master_seed;
    view.extract = app.world.extract;
    view.focus = Array.from({ length: 7 }, () => ({ ...app.world.extract }));
    app.baked = true;
    go(6);
  } else run();
}
