import { geo, ll } from "./shared";
import { View, Place, pointInArea } from "./view";

const rounded = (x: number, digits = 1) => Number(x.toFixed(digits));
const percent = (x: number) => rounded(100 * x) + "%";

function nearest(
  data: Float32Array,
  stride: number,
  p: Place,
  channel = false,
) {
  const v = geo(p.center_lat, p.center_lon);
  let best = -Infinity,
    index = -1;
  for (let i = 0; i < data.length; i += stride) {
    if (channel && (data[i + 3] <= 0 || data[i + 4] < 1100 || data[i + 5] > 1))
      continue;
    // Prefer inland reaches. Coastal cells can resolve to seabed on the next grid.
    const score =
      data[i] * v.x +
      data[i + 1] * v.y +
      data[i + 2] * v.z -
      (channel && data[i + 3] < 180 ? 0.02 : 0);
    if (score > best) {
      best = score;
      index = i;
    }
  }
  return index;
}

// The focus follows the selection box, even when it has moved away from
// the parent map's centre. Terrain samples live at pixel centres.
export function site(view: View): string {
  const { step, terrain, globe } = view;
  if (step === 2) {
    const target = view.target();
    const i = nearest(globe.nodes, 7, target);
    const k = (nearest(globe.points, 3, target) / 3) * 16;
    const a = globe.nodes,
      b = globe.weather;
    if (i < 0 || !b || k < 0) return "";
    const kind =
      a[i + 3] < 0
        ? "Ocean"
        : a[i + 5] > 1
          ? a[i + 6]
            ? "Salt basin"
            : "Lake"
          : "Land";
    return (
      kind +
      " · " +
      Math.round(a[i + 3]) +
      " m · " +
      rounded(b[k]) +
      " °C<br>" +
      Math.round(b[k + 1]) +
      " mm/yr · " +
      Math.round(a[i + 4]).toLocaleString() +
      " m³/s"
    );
  }
  const { domain, w, h, data } = terrain;
  if (!domain || !w) return "";
  let x = 0,
    y = 0;
  if (step !== 6) {
    const target = view.target(),
      v = geo(target.center_lat, target.center_lon);
    if (v.dot(geo(domain.center_lat, domain.center_lon)) <= 0)
      return "Focus outside this map";
    const local = view.local(v);
    x = local.x / domain.width_m;
    y = local.y / domain.height_m;
    if (Math.max(Math.abs(x), Math.abs(y)) > 0.5)
      return "Focus outside this map";
  }
  const index = (s: number, n: number) =>
    Math.min(n - 1, Math.floor((s + 0.5) * n));
  const k = 16 * (index(y, h) * w + index(x, w));
  const z = data[k + 15],
    water = data[k + 3];
  const kind =
    z < 0 && water > 0 ? "Below datum" : water > 0.05 ? "Water" : "Land";
  const height =
    kind + " · " + rounded(z) + " m · " + rounded(data[k + 14]) + " °C";
  return (
    height +
    "<br>" +
    (step === 6
      ? "Moisture " +
        percent(data[k + 6]) +
        " · Biomass " +
        percent(data[k + 9])
      : "Depth " +
        rounded(water, 2) +
        " m · " +
        rounded(data[k + 4], 2) +
        " m³/s")
  );
}

export function riverSite(view: View): Place | undefined {
  const { globe, terrain, step } = view;
  if (step === 2) {
    const k = nearest(globe.nodes, 7, view.target(), true);
    if (k >= 0) return ll(geo(0, 0).fromArray(globe.nodes, k));
    return;
  }
  const { w, h, data, domain } = terrain;
  const target = view.target();
  const p = view.local(geo(target.center_lat, target.center_lon));
  let best = -Infinity,
    result;
  const margin =
    step === 3
      ? 40000
      : step === 4
        ? 5000
        : Math.min(
            2000,
            Math.max(view.extract.width_m, view.extract.height_m) / 2,
          );
  for (let k = 0; k < data.length; k += 16) {
    const q = data[k + 4];
    if (data[k + 15] <= 0 || data[k + 3] < 0.05 || q < 1) continue;
    const u = ((((k / 16) % w) + 0.5) / w - 0.5) * domain.width_m;
    const v = (0.5 - (Math.floor(k / 16 / w) + 0.5) / h) * domain.height_m;
    if (
      Math.abs(u) + margin > domain.width_m / 2 ||
      Math.abs(v) + margin > domain.height_m / 2
    )
      continue;
    const score =
      ((data[k + 15] < 40 ? 0.12 : 1) * Math.min(q, 220)) /
      (1 + (Math.hypot(u - p.x, v + p.y) * 12) / domain.width_m);
    if (score > best) {
      best = score;
      result = pointInArea(domain, u, v, view.radius);
    }
  }
  return result;
}

// Include a few nearby model samples, independent of screen shading and
// camera zoom. The local display array holds the final solved epoch.
export function inspectPoint(view: View, p: Place) {
  const { step, globe, terrain } = view;
  if (step === 1) {
    const i = nearest(globe.points, 3, p) / 3;
    const a = globe.surface.getAttribute("eraA"),
      b = globe.surface.getAttribute("eraB");
    if (i < 0 || !a || !b) return;
    const t = globe.u.timeMix.value;
    return {
      mesh: "plate",
      cell: i,
      elevation_m: rounded(a.getX(i) * (1 - t) + b.getX(i) * t),
      plate: (t < 0.5 ? a : b).getZ(i),
    };
  }
  if (step === 2) {
    const i = nearest(globe.nodes, 7, p);
    if (i < 0) return;
    return {
      mesh: "present drainage",
      cell: i / 7,
      elevation_m: rounded(globe.nodes[i + 3]),
      flow_m3s: rounded(globe.nodes[i + 4], 2),
      lake_m: rounded(globe.nodes[i + 5]),
    };
  }
  const { domain: d, w, h, data } = terrain;
  if (!d || !w) return;
  const delta = view.local(geo(p.center_lat, p.center_lon));
  const angle = (d.heading_deg * Math.PI) / 180;
  const x = Math.floor(
    (0.5 +
      (delta.x * Math.cos(angle) + delta.y * Math.sin(angle)) / d.width_m) *
      w,
  );
  const y = Math.floor(
    (0.5 +
      (delta.y * Math.cos(angle) - delta.x * Math.sin(angle)) / d.height_m) *
      h,
  );
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const k = (y * w + x) * 16;
  return {
    mesh: "final display",
    x,
    y,
    elevation_m: rounded(data[k + 15]),
    water_m: rounded(data[k + 3], 3),
    flow_m3s: rounded(data[k + 4], 2),
    moisture: rounded(data[k + 6], 3),
    biomass: rounded(data[k + 9], 3),
  };
}
