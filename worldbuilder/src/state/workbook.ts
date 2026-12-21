import { View, Area } from "../view";
import { World, Param } from "./history";

export const view = new View(),
  full = view.globe;
export const origin = { center_lat: -2.31527428, center_lon: -26.51270002 };
export const histories = new Map<string, any[]>();
export const cacheKey = () => JSON.stringify([app.stageKey, app.selectedArea]);
class WorkbookState {
  liveHistory = false;
  replay?: any;
  orbitKey = "";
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
  before = 0;
  playing = false;
  stamp = 0;
  job = 0;
  diskJob = 0;
  // A submitted job owns no pixels until its data reaches the viewport.
  visibleJob = -1;
  previewPass?: { stage: number; step: number };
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
}
export const app = new WorkbookState();
export function shouldOpenSystemOnBoot(): boolean {
  const params = new URLSearchParams(location.search);
  return (
    !matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !params.has("replay") &&
    !params.has("example")
  );
}
