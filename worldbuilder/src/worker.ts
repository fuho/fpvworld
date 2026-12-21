import { deflateSync, Zip, ZipDeflate, ZipPassThrough, strToU8 } from "fflate";
import type { Studio } from "../public/single/planet_wasm";
let studio: Studio,
  moduleReady: Promise<any>,
  threads = 1,
  instance: WebAssembly.Memory;
let job = 0,
  busy = false,
  latest: any;
let lastFrame = 0,
  frameInterval = 140,
  index = 0;
let previous: Uint8Array | undefined;
// The diagnostics belong to a solved planet, never a camera or a tile.
let measurement: { key: string; report: unknown } | undefined;
Object.assign(globalThis, {
  frameDue: () => performance.now() - lastFrame >= frameInterval,
  tileFrame: (
    stage: number,
    step: number,
    w: number,
    h: number,
    vertices: Float32Array,
  ) => {
    lastFrame = performance.now();
    send("snapshot", { vertices, stage, step, w, h }, [vertices.buffer]);
  },
  orbitFrame: (
    year: number,
    budget: string,
    data: Uint8Array,
    points: Float32Array,
    indices: Uint32Array,
    plumes: Float32Array,
  ) => {
    if (year === 0) index = 0;
    const delta = data.slice();
    if (index++ % 8 && previous)
      for (let i = 0; i < delta.length; i++) delta[i] ^= previous[i];
    previous = data.slice();
    const packed = new Blob([
      deflateSync(delta, { level: 1 }) as Uint8Array<ArrayBuffer>,
    ]);
    send(
      "era",
      {
        packed,
        year,
        budget: JSON.parse(budget),
        data,
        points,
        indices,
        plumes,
      },
      [data.buffer, points.buffer, indices.buffer, plumes.buffer],
    );
  },
});
function send(
  type: string,
  payload: Record<string, unknown> = {},
  transfer: Transferable[] = [],
) {
  postMessage({ type, job, threads, ...payload }, { transfer });
}
async function boot(parallel: boolean) {
  const load = (variant: string) =>
    import(/* @vite-ignore */ "/" + variant + "/planet_wasm.js");
  if (parallel && self.crossOriginIsolated) {
    try {
      const wasm = await load("threaded");
      instance = (await wasm.default()).memory;
      const size = Math.max(
        2,
        Math.min(6, (navigator.hardwareConcurrency || 4) - 1),
      );
      await Promise.race([
        wasm.initThreadPool(size),
        new Promise((_, reject) => setTimeout(reject, 5000)),
      ]);
      threads = size;
      return wasm;
    } catch (error) {
      console.warn("Thread pool unavailable", error);
    }
  }
  const wasm = await load("single");
  instance = (await wasm.default()).memory;
  return wasm;
}
const disk = async () => {
  try {
    return await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle("worldbuilder-v8", { create: true });
  } catch {
    return null;
  }
};
async function restore(
  stage: number,
  w: number,
  h: number,
  y: number,
  count: number,
) {
  const root = await disk();
  if (!root) return;
  const keys: string[] = JSON.parse(studio.required(stage, w, h, y, count));
  for (const key of keys.slice(0, 40)) {
    try {
      const handle = await root.getFileHandle(key);
      const file = await handle.getFile();
      studio.restore(key, new Uint8Array(await file.arrayBuffer()));
    } catch {
      /* Miss or interrupted write. Rust computes the canonical tile. */
    }
  }
}
async function persist() {
  if (!studio.evicted()) return;
  const root = await disk();
  while (studio.evicted()) {
    const key = studio.evicted(),
      bytes = studio.take_tile();
    try {
      const file = await root?.getFileHandle(key, { create: true });
      const writer = await file?.createWritable();
      await writer?.write(bytes as Uint8Array<ArrayBuffer>);
      await writer?.close();
    } catch {
      /* A full or disabled OPFS leaves the deterministic in-memory path intact. */
    }
  }
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
function packLivingFrames(count: number): Blob[] {
  const packed: Blob[] = [];
  let prev: Uint8Array | undefined;
  for (let i = 0; i < count; i++) {
    const raw = studio.living_keyframe_bytes(i);
    const delta = raw.slice();
    if (i % 8 && prev && prev.length === delta.length) {
      for (let k = 0; k < delta.length; k++) delta[k] ^= prev[k];
    }
    prev = raw;
    packed.push(new Blob([deflateSync(delta, { level: 1 }) as Uint8Array<ArrayBuffer>]));
  }
  return packed;
}
async function runLiving(d: any) {
  job = d.job;
  const action = d.livingAction;
  const wasm = await (moduleReady ??= boot(!d.preview && !d.single));
  if (action === "run") {
    const model = structuredClone(d.world);
    const json = JSON.stringify(model);
    if (!studio) {
      studio = new wasm.Studio(json, !!d.preview);
      send("metadata", JSON.parse(studio.metadata()));
    }
    const done = studio.update(json, !!d.preview);
    studio.watch_globe(false);
    for (let i = done; i < 4; i++) {
      send("progress", {
        message: [
          "Moving plates",
          "Folding strata",
          "Solving climate",
          "Routing rivers",
        ][i],
      });
      studio.advance();
      await tick();
      if (latest) return;
    }
    send("progress", { message: "Evolving 50 ka → Present" });
    const summaryJson = studio.run_living_macro(JSON.stringify(d.config ?? {}));
    const summary = JSON.parse(summaryJson);
    const positions = studio.living_topology_positions();
    const meta = studio.living_topology_meta();
    const icoIds = studio.living_topology_ico_ids();
    const icoToNode = studio.living_topology_ico_to_node();
    const triangles = studio.living_topology_triangles();
    const seaLevelCurve = studio.living_sea_level_curve();
    const packed = packLivingFrames(summary.frame_count);
    const corridors = studio.living_corridors(summary.frame_count - 1, 220);
    send(
      "living_ready",
      {
        summary,
        positions,
        meta,
        icoIds,
        icoToNode,
        triangles,
        seaLevelCurve,
        packed,
        corridors,
        memory: instance.buffer.byteLength,
      },
      [
        positions.buffer,
        meta.buffer,
        icoIds.buffer,
        icoToNode.buffer,
        triangles.buffer,
        seaLevelCurve.buffer,
        corridors.buffer,
      ],
    );
    return;
  }
  if (!studio) {
    throw new Error("Initialize WorldBuilder before calling Living World action: " + action);
  }
  if (action === "config") {
    send("living_config", { config: JSON.parse(studio.living_default_config()) });
  } else if (action === "corridors") {
    const corridors = studio.living_corridors(d.frameIdx ?? 0, d.maxSegs ?? 220);
    send("living_corridors", { frameIdx: d.frameIdx ?? 0, corridors }, [corridors.buffer]);
  } else if (action === "price") {
    const prices = studio.living_price_field(d.frameIdx ?? 0, d.materialId ?? 0);
    send(
      "living_price",
      { frameIdx: d.frameIdx ?? 0, materialId: d.materialId ?? 0, prices },
      [prices.buffer],
    );
  } else if (action === "pinBaseline") {
    const baseline = JSON.parse(studio.living_pin_baseline());
    send("living_baseline", { baseline });
  } else if (action === "clearBaseline") {
    studio.living_clear_baseline();
    send("living_baseline", { baseline: null });
  } else if (action === "diff") {
    const overlay = studio.living_diff_overlay(JSON.stringify(d.config ?? {}));
    const summary = JSON.parse(studio.living_diff_summary());
    send("living_diff", { overlay, summary }, [overlay.buffer]);
  } else if (action === "centerDetail") {
    const bundle = studio.living_center_detail(d.lat, d.lon, d.radius_m ?? 960);
    send("living_center_detail", { lat: d.lat, lon: d.lon, bundle }, [bundle.buffer]);
  } else if (action === "exportFpv") {
    const span = d.span_m ?? 960;
    const bundle = studio.living_center_detail(d.lat, d.lon, span);
    const mapdoc = studio.living_export_mapdoc(d.lat, d.lon, span);
    const colliders = studio.living_export_colliders(d.lat, d.lon, span);
    send(
      "living_export_fpv",
      { lat: d.lat, lon: d.lon, span_m: span, bundle, mapdoc, colliders },
      [bundle.buffer],
    );
  }
}
async function runDisk(d: any) {
  const wasm = await (moduleReady ??= boot(!d.single));
  const json = JSON.stringify(structuredClone(d.world));
  if (!studio) {
    studio = new wasm.Studio(json, false);
    send("metadata", JSON.parse(studio.metadata()));
  } else {
    studio.update(json, false);
  }
  const summary = JSON.parse(studio.disk_summary());
  const frames = studio.disk_frames();
  postMessage(
    { type: "disk", diskJob: d.diskJob, summary, frames },
    { transfer: [frames.buffer] },
  );
}
async function run(d: any) {
  job = d.job;
  lastFrame = -Infinity;
  frameInterval = d.reconstructing ? 250 : 140;
  const wasm = await (moduleReady ??= boot(!d.preview && !d.single));
  const model = structuredClone(d.world);
  if (d.domain) model.extract = d.domain;
  const e = model.extract;
  const strip = !!(
    !d.preview &&
    d.stage === 5 &&
    !d.bake &&
    !d.exporting &&
    e &&
    e.width_m * e.height_m > 2e6
  );
  if (strip)
    model.overrides = {
      ...model.overrides,
      "detail.epoch_count": Math.min(
        8,
        model.overrides?.["detail.epoch_count"] ?? 25,
      ),
    };
  const json = JSON.stringify(model);
  if (!studio) {
    studio = new wasm.Studio(json, d.preview);
    send("metadata", JSON.parse(studio.metadata()));
  }
  const done = studio.update(json, d.preview);
  studio.interactive(strip);
  const info = JSON.parse(studio.info());
  info.globeKey = studio.artifact_key(1);
  info.stageKey = studio.artifact_key(d.stage ?? 1) + (strip ? "-strip" : "");
  send("info", { info });
  if (d.validate || (d.preview && d.stage === 1)) return;
  studio.watch_globe(!d.exporting && (d.stage === 1 || !d.preview));
  for (let i = done; i < 4; i++) {
    send("progress", {
      message: [
        "Moving plates",
        "Folding strata",
        "Solving climate",
        "Routing rivers",
      ][i],
    });
    studio.advance();
    previous = undefined;
    await tick();
    if (latest) return;
  }
  if (!d.preview && !d.exporting && measurement?.key !== info.key) {
    measurement = { key: info.key, report: JSON.parse(studio.planet_statistics()) };
  }
  if (d.exporting) await bundle(e, d.compress);
  else if (d.stage === 1) {
    const climate = studio.weather(),
      rivers = studio.rivers();
    const nodes = studio.drainage_nodes(),
      indices = studio.drainage_indices();
    const parents = studio.parents(),
      strikes = JSON.parse(studio.strikes()),
      changes = studio.impact_changes(),
      cooling = studio.cooling();
    const lakes = studio.lake_mesh(),
      lakeIndices = studio.lake_indices();
    const cycle = studio.ice_cycle(),
      winds = studio.winds(),
      lowstand = studio.lowstand();
    send(
      "climate",
      {
        climate,
        parents,
        strikes,
        changes,
        cooling,
        lakes,
        lakeIndices,
        nodes,
        indices,
        rivers,
        cycle,
        winds,
        lowstand,
        ...JSON.parse(studio.recent()),
        budgets: JSON.parse(studio.info()).cycle,
      },
      [
        climate.buffer,
        parents.buffer,
        changes.buffer,
        cooling.buffer,
        lakes.buffer,
        lakeIndices.buffer,
        rivers.buffer,
        cycle.buffer,
        winds.buffer,
        nodes.buffer,
        indices.buffer,
      ],
    );
  } else {
    const stage = d.stage;
    const scale =
      (d.preview ? 128 : [0, 0, 512, 640, 768, 896][stage]) /
      Math.max(e.width_m, e.height_m);
    const w = Math.max(4, Math.round(scale * e.width_m)),
      h = Math.max(4, Math.round(scale * e.height_m));
    send("progress", {
      message: [
        "",
        "",
        "Tracing watersheds",
        "Carving valleys",
        "Simulating runoff",
        d.bake ? "Baking full resolution" : "Growing soil and biomass",
      ][stage],
    });
    if (!d.preview && !strip) await restore(stage, w, h, 0, h);
    const replay =
      !d.preview && !d.histories?.includes(JSON.stringify([info.stageKey, e]));
    const vertices = studio.view(stage, w, h, replay, !!d.reconstructing);
    send(
      "terrain",
      {
        vertices,
        w,
        h,
        stage,
        strip,
        spacing: studio.view_spacing(stage, w, h),
        preview: d.preview,
      },
      [vertices.buffer],
    );
    await persist();
  }
  send("done", {
    info: {
      ...JSON.parse(studio.info()),
      stageKey: info.stageKey,
      statistics: measurement?.key === info.key ? measurement?.report : undefined,
    },
    memory: instance.buffer.byteLength,
    preview: d.preview,
  });
}
async function bundle(e: any, compress: boolean) {
  const height = Math.round(e.height_m / e.output_resolution_m);
  const width = Math.round(e.width_m / e.output_resolution_m);
  const step = Math.max(1, Math.min(128, Math.floor(500000 / width)));
  const chunks: Blob[][] = Array.from({ length: 15 }, () => []);
  studio.reset_export();
  for (let y = 0; y < height; y += step) {
    send("progress", {
      message: "Exporting rows · " + Math.round((100 * y) / height) + "%",
    });
    const first = Math.max(0, y - 1);
    await restore(
      5,
      width,
      height,
      first,
      Math.min(height, y + step + 1) - first,
    );
    studio.export_rows(y, Math.min(step, height - y));
    send("memory", {
      bytes: instance.buffer.byteLength,
      rows: y + Math.min(step, height - y),
    });
    for (let i = 0; i < 15; i++)
      chunks[i].push(new Blob([studio.plane(i).buffer as ArrayBuffer]));
    await persist();
    await tick();
    if (latest) return;
  }
  send("progress", { message: "Verifying binary files" });
  const result: Blob[] = [];
  const zip = new Zip((err, bytes) => {
    if (err) throw err;
    result.push(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  });
  for (const [name, start, end] of [
    ["elevation.bin", 0, 2],
    ["soil_hydro.bin", 2, 11],
    ["masks.bin", 11, 15],
  ] as const) {
    const file = compress
      ? new ZipDeflate(name, { level: 1 })
      : new ZipPassThrough(name);
    zip.add(file);
    for (let i = start; i < end; i++) {
      for (const blob of chunks[i]) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        studio.hash(bytes);
        file.push(bytes);
      }
      chunks[i] = [];
    }
    file.push(new Uint8Array(), true);
    studio.finish_file();
  }
  send("progress", { message: "Tracing hydrology vectors" });
  for (const [name, text] of [
    ["manifest.json", studio.manifest()],
    ["hydrology_vectors.geojson", studio.vectors()],
    ["sparse_3d_volumes.json", '{"version":1,"volumes":[]}'],
  ]) {
    const f = new ZipPassThrough(name);
    zip.add(f);
    f.push(strToU8(text), true);
  }
  zip.end();
  send("download", {
    windowLoads: Array.from(studio.window_loads()),
    blob: new Blob(result, { type: "application/zip" }),
  });
}
self.onmessage = async ({ data }) => {
  latest = data;
  if (busy) return;
  busy = true;
  while (latest) {
    const task = latest;
    latest = null;
    try {
      if (task.diskAction) await runDisk(task);
      else if (task.livingAction) await runLiving(task);
      else await run(task);
    } catch (err) {
      send("error", { message: String(err) });
    }
  }
  busy = false;
};
