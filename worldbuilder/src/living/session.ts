import { app, full, view } from "../state/workbook";
import { $, format, type Place } from "../view";
import { download, notice, progress } from "../main";
import { stop, time } from "../timeline";
import { text } from "../ui/common";
import {
  livingPanel,
  updateComparison,
  updatePins,
  livingLegend,
} from "./panel";
import { LivingOverlay } from "./overlay";
import {
  LivingKeyframeStore,
  type LivingMacroSummary,
  type LivingDiffSummary,
  type LivingWorldConfig,
  type LivingTopologyBuffers,
  type PinnedCenter,
  type LivingWorkerRequest,
} from "./contract";

type Ready = LivingTopologyBuffers & {
  type: "living_ready";
  packed: Blob[];
  corridors: Float32Array;
  summary: LivingMacroSummary;
  memory: number;
  threads: number;
};
type Response =
  | Ready
  | { type: "living_config"; config: LivingWorldConfig }
  | { type: "living_baseline"; baseline: LivingMacroSummary | null }
  | { type: "living_diff"; summary: LivingDiffSummary; overlay: Float32Array }
  | { type: "living_corridors"; frameIdx: number; corridors: Float32Array }
  | {
      type: "living_price";
      frameIdx: number;
      materialId: number;
      prices: Float32Array;
    }
  | {
      type: "living_export_fpv";
      bundle: Uint8Array<ArrayBuffer>;
      mapdoc: string;
      colliders: string;
    };

type Action<T> = T extends unknown ? Omit<T, "job"> : never;
function send(action: Action<LivingWorkerRequest>) {
  app.worker!.postMessage({ job: app.job, ...action });
}

class LivingSession {
  defaults?: LivingWorldConfig;
  config?: LivingWorldConfig;
  summary?: LivingMacroSummary;
  baseline?: LivingMacroSummary;
  diff?: Extract<Response, { type: "living_diff" }>;
  pins: PinnedCenter[] = [];
  material = 0;
  diffField = 1;
  index = 238;
  curve?: Float32Array;
  ready = false;
  private owner?: Worker;
  private world = "";
  private store?: LivingKeyframeStore;
  private overlay?: LivingOverlay;
  private routes?: { index: number; data: Float32Array };
  private bytes?: Uint8Array;
  private prices?: Float32Array;
  private compareTimer = 0;
  private request = 0;
  private comparing = false;
  private edited = false;

  enter() {
    // The local extract is downstream of the macro world. Moving it must
    // preserve the archive, centers and baseline on the round trip from 6.
    const { extract, ...world } = app.world;
    const key = JSON.stringify(world);
    if (this.world !== key || this.owner !== app.worker) {
      if (this.world !== key) {
        this.pins = [];
        this.config = undefined;
        view.livingFocus = undefined;
      }
      this.world = key;
      this.owner = app.worker;
      this.baseline = this.diff = this.summary = undefined;
      this.overlay?.dispose();
      this.overlay =
        this.store =
        this.curve =
        this.bytes =
        this.routes =
          undefined;
    }
    if (!this.defaults) send({ livingAction: "config" });
    else if (!this.store) this.run();
    else {
      view.home();
      this.showPresent();
    }
  }

  leave() {
    clearTimeout(this.compareTimer);
    this.request++;
    this.comparing = this.ready = false;
    if (this.overlay) this.overlay.group.visible = false;
    full.livingClimate = undefined;
    delete $("viewport").dataset.livingFrame;
  }

  run(reset = false) {
    if (!this.defaults) return;
    stop();
    clearTimeout(this.compareTimer);
    this.comparing = this.ready = false;
    this.request++;
    this.diff = undefined;
    this.routes = undefined;
    if (reset || !this.config) this.config = structuredClone(this.defaults);
    if (
      this.baseline &&
      this.baseline.macro_k !== this.config.evolution.macro_k
    ) {
      this.baseline = undefined;
      if (app.layer === 6) $("map0").click();
    }
    ++app.job;
    delete $("viewport").dataset.ready;
    delete $("viewport").dataset.livingFrame;
    $("retry").hidden = true;
    progress("Evolving 50 ka → Present");
    this.store = undefined;
    livingPanel();
    time();
    send({
      livingAction: "run",
      world: app.world,
      config: this.config,
      single: location.search.includes("single"),
    });
  }

  private showPresent() {
    const summary = this.summary!;
    const place = view.livingFocus ?? view.focus[3];
    text("location", format(place));
    const data = $("viewport").dataset;
    data.history = String(summary.frame_count);
    data.livingState = summary.state_blake3;
    this.overlay!.group.visible = true;
    this.overlay!.setPins(this.pins);
    this.ready = true;
    app.visibleJob = app.job;
    data.ready = "7";
    progress("");
    livingPanel();
    this.seek(summary.frame_count - 1);
    if (this.baseline && !this.diff) this.compare();
  }

  receive(d: Response) {
    switch (d.type) {
      case "living_config":
        this.defaults = d.config;
        this.run();
        break;
      case "living_ready": {
        this.summary = d.summary;
        this.curve = d.seaLevelCurve;
        this.store = new LivingKeyframeStore(d.summary.state_blake3, d.packed);
        this.overlay?.dispose();
        this.overlay = new LivingOverlay(d, full.points);
        full.group.add(this.overlay.group);
        this.routes = { index: d.summary.frame_count - 1, data: d.corridors };
        const first = d.summary.top_settlements[0];
        if (!view.livingFocus && first) {
          view.livingFocus = {
            center_lat: first.lat_deg,
            center_lon: first.lon_deg,
          };
          view.home();
        }
        $("viewport").dataset.threads = String(d.threads);
        $("viewport").dataset.memory = String(d.memory);
        this.showPresent();
        break;
      }
      case "living_corridors":
        if (d.frameIdx === this.index) {
          this.routes = { index: this.index, data: d.corridors };
          if (this.bytes) this.overlay?.corridors(d.corridors);
          app.redraw = true;
        }
        break;
      case "living_price":
        if (d.frameIdx === this.index && d.materialId === this.material) {
          this.prices = d.prices;
          this.paint();
        }
        break;
      case "living_baseline":
        this.baseline = d.baseline ?? undefined;
        this.diff = undefined;
        if (this.baseline) {
          this.config!.evolution.macro_k = this.baseline.macro_k;
          this.compare();
        } else {
          clearTimeout(this.compareTimer);
          if (app.layer === 6) $("map0").click();
          updateComparison();
        }
        break;
      case "living_diff":
        this.comparing = false;
        if (!this.baseline) return;
        if (this.edited) this.compare();
        else {
          this.diff = d;
          updateComparison();
          if (app.layer === 6) this.paint();
        }
        break;
      case "living_export_fpv":
        download(new Blob([d.bundle]), "WBLW_V1.bin");
        download(
          new Blob([d.mapdoc], { type: "application/json" }),
          "mapdoc-v2.json",
        );
        download(
          new Blob([d.colliders], { type: "application/json" }),
          "colliders.json",
        );
        notice("FPV export ready · 3 files");
        break;
    }
  }

  pinBaseline(clear: boolean) {
    send({ livingAction: clear ? "clearBaseline" : "pinBaseline" });
  }

  compare() {
    if (!this.baseline || !this.ready) return;
    this.diff = undefined;
    this.edited = true;
    updateComparison();
    if (app.layer === 6) this.paint();
    clearTimeout(this.compareTimer);
    this.compareTimer = window.setTimeout(() => {
      if (this.comparing || !this.baseline || !this.config) return;
      this.edited = false;
      this.comparing = true;
      send({ livingAction: "diff", config: this.config });
    }, 250);
  }

  pin({ center_lat: lat, center_lon: lon }: Place) {
    if (!this.ready) return;
    this.pins.unshift({
      id: crypto.randomUUID(),
      label: format({ center_lat: lat, center_lon: lon }),
      lat,
      lon,
      span_m: 960,
    });
    this.refreshPins();
    document.querySelector("aside")!.classList.add("show");
    $("livingPins").scrollIntoView({ block: "nearest" });
  }

  refreshPins() {
    this.overlay?.setPins(this.pins);
    updatePins();
  }

  export({ lat, lon, span_m }: PinnedCenter) {
    send({ livingAction: "exportFpv", lat, lon, span_m });
  }

  layer() {
    if (!this.ready) return;
    if (app.layer === 6 && (app.playing || app.before)) {
      stop();
      this.seek(this.summary!.frame_count - 1);
    } else {
      this.requestField();
      this.paint();
      time();
    }
  }

  private requestField() {
    const frameIdx = this.index;
    if (app.layer === 5) {
      this.prices = undefined;
      send({ livingAction: "price", frameIdx, materialId: this.material });
    } else if (app.layer === 0 && this.routes?.index !== frameIdx) {
      send({ livingAction: "corridors", frameIdx });
    }
  }

  seek(index: number) {
    if (!this.ready || !this.store) return;
    const ticket = ++this.request;
    this.index = index;
    delete $("viewport").dataset.livingFrame;
    this.bytes = this.prices = undefined;
    app.before = this.summary!.frame_years[index];
    time();
    this.requestField();
    this.store
      .frame(index)
      .then((bytes) => {
        if (ticket !== this.request) return;
        this.bytes = bytes;
        this.paint();
      })
      .catch((error) => {
        if (ticket !== this.request) return;
        stop();
        notice("Could not read living frame · " + error);
      });
  }

  private paint() {
    if (!this.bytes || !this.ready) return;
    const layer = app.layer;
    const field = layer === 5 ? this.prices : this.diff?.overlay;
    if (layer === 0)
      this.overlay!.corridors(
        this.routes?.index === this.index
          ? this.routes.data
          : new Float32Array(),
      );
    this.overlay!.paint(
      this.bytes,
      this.summary!.pop_log_cap,
      layer,
      field,
      this.diffField,
    );
    full.livingClimate = {
      level: this.curve![3 * this.index + 1],
      ice: this.curve![3 * this.index + 2],
      thematic: layer !== 0,
    };
    $("viewport").dataset.livingFrame = String(this.index);
    livingLegend();
    app.redraw = true;
  }
}
export const living = new LivingSession();
