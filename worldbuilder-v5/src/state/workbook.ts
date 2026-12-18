import { View, Area } from "../view";
import { World, Param } from "./history";

export const view = new View(),
  full = view.globe;
export const origin = { center_lat: 21.9900915, center_lon: -49.1389802 };
export const histories = new Map<string, any[]>();
export const cacheKey = () => JSON.stringify([app.stageKey, app.selectedArea]);
class WorkbookState {
  redraw = true;
  incoming: any[] = [];
  world: World = {
    schema_version: 3,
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
  step = 1;
  t = 1;
  playing = false;
  stamp = 0;
  job = 0;
  pending = 0;
  drag = false;
  info: any;
  previewJob = 0;
  toastId = 0;
  params: Param[] = [];
  dirty = 1;
  frames: any[] = [];
  baked = false;
  worker: Worker | undefined;
  previewWorker: Worker | undefined;
  zoomArea: Area | undefined;
  zoomTimer = 0;
  mode = 0;
  layer = 0;
  selectedArea: Area = this.world.extract;
  waitingImport = false;
  wasPreview = false;
  stageKey = "";
  orbitKey = "";
  parked: File | undefined;
  loadingHistory = false;
}
export const app = new WorkbookState();
