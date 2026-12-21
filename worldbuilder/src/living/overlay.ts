import * as T from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { geo, release } from "../shared";
import {
  decodeKeyframeCell,
  furnaceTempC,
  LIVING_FLAGS as F,
  type LivingTopologyBuffers,
  type PinnedCenter,
} from "./contract";

export const livingLayers = [
  "Surface + Civilization",
  "Polities & Borders",
  "Population & Urban Hubs",
  "Thermal Capability (T_furnace °C)",
  "Ruins & Palimpsest",
  "Material Prices P_m(x, t)",
  "Counterfactual Diff (B − A)",
];
// The diff packet holds four independent Present fields per active node.
export const diffFields = [
  {
    label: "Furnace temperature",
    limit: 100,
    legend: "Δ furnace · −100 / 0 / +100 °C",
  },
  {
    label: "Log population",
    limit: 0.2,
    legend: "Δ log population · −0.2 / 0 / +0.2",
  },
  {
    label: "Polity change",
    limit: 1,
    legend: "Gray unchanged · Orange changed",
  },
  {
    label: "Ruin intensity",
    limit: 0.5,
    legend: "Δ ruin intensity · −0.5 / 0 / +0.5",
  },
];
export const ramps = [
  [],
  [],
  ["#28365e", "#147b95", "#54deba", "#ffe191", "#ff7647"],
  ["#53449a", "#ba477d", "#f86d46", "#ffd465", "#fff6d2"],
  ["#423537", "#a45b2a", "#ffb140", "#fff2ad"],
  ["#29478b", "#32b5c3", "#f3dd83", "#ed684c"],
  ["#24e2fd", "#455164", "#ff8e36"],
];
const scales = ramps.map((colors) =>
  colors.map((hex) => new T.Color(hex).convertLinearToSRGB()),
);
const ink = new T.Color();
function ramp(layer: number, x: number) {
  const scale = scales[layer];
  const pos = T.MathUtils.clamp(x, 0, 1) * (scale.length - 1);
  const i = Math.min(Math.floor(pos), scale.length - 2);
  return ink.lerpColors(scale[i], scale[i + 1], pos - i);
}

function markers(color: string, size: number, ring = false) {
  const points = new T.Points(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      uniforms: { tint: { value: new T.Color(color).convertLinearToSRGB() } },
      vertexShader: `
      void main(){
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 1.002, 1.);
        gl_PointSize = ${size.toFixed(1)};
      }`,
      fragmentShader: `
      uniform vec3 tint;
      void main(){
        float d = length(gl_PointCoord - .5) * 2.;
        if(d > 1. ${ring ? "|| (d < .5 && d > .19)" : ""}) discard;
        gl_FragColor = vec4(mix(tint, vec3(.04,.07,.12), smoothstep(.66,.8,d)),1.);
      }`,
      transparent: true,
      depthWrite: false,
    }),
  );
  points.renderOrder = ring ? 11 : 8.5;
  points.visible = false;
  return points;
}
function setPoints(points: T.Points, xyz: number[]) {
  points.visible = xyz.length > 0;
  let attr = points.geometry.getAttribute("position");
  if (!attr || attr.array.length < xyz.length) {
    points.geometry.dispose();
    points.geometry = new T.BufferGeometry();
    attr = new T.Float32BufferAttribute(xyz, 3);
    points.geometry.setAttribute("position", attr);
    points.frustumCulled = false;
  } else {
    attr.array.set(xyz);
    attr.needsUpdate = true;
  }
  points.geometry.setDrawRange(0, xyz.length / 3);
}

export class LivingOverlay {
  readonly group = new T.Group();
  private hubs = markers("#fffcc6", 8);
  private ruins = markers("#ffc161", 7);
  private pins = markers("#73ffe2", 18, true);
  private routes = new T.Group();
  private cells: number[] = [];
  private neighbors: number[] = [];
  private colors: T.BufferAttribute;
  private edge: T.BufferAttribute;
  private readonly positions: Float32Array;

  constructor(topology: LivingTopologyBuffers, globe: Float32Array) {
    const { triangles, icoToNode, positions } = topology;
    this.positions = positions;
    const xyz: number[] = [];
    // The finer V7 icosphere retains the parent indices. Use those directions
    // for inactive ocean corners so even a one-node island has a closed cell.
    const point = (id: number) => {
      const n = icoToNode[id];
      return new T.Vector3().fromArray(
        n < 0 ? globe : positions,
        3 * (n < 0 ? id : n),
      );
    };
    for (let t = 0; t < triangles.length; t += 3) {
      const ids = triangles.subarray(t, t + 3);
      if (ids.every((id) => icoToNode[id] < 0)) continue;
      const p = Array.from(ids, point);
      const center = p[0].clone().add(p[1]).add(p[2]).normalize();
      // Two wedges per active corner form the dual of the icosphere.
      for (let j = 0; j < 3; j++) {
        const node = icoToNode[ids[j]];
        if (node < 0) continue;
        for (const k of [(j + 1) % 3, (j + 2) % 3]) {
          const mid = p[j].clone().add(p[k]).normalize();
          xyz.push(...p[j].toArray(), ...mid.toArray(), ...center.toArray());
          this.cells.push(node);
          this.neighbors.push(icoToNode[ids[k]]);
        }
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    this.colors = new T.BufferAttribute(
      new Float32Array(this.cells.length * 12),
      4,
    );
    this.edge = new T.BufferAttribute(
      new Float32Array(this.cells.length * 3),
      1,
    );
    geometry.setAttribute("tint", this.colors);
    geometry.setAttribute("edge", this.edge);
    const shell = new T.Mesh(
      geometry,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
        vertexShader: `
        attribute vec4 tint;
        attribute float edge;
        varying vec4 col;
        varying float dist;
        void main(){
          col = tint;
          dist = edge;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 1.0006, 1.);
        }`,
        fragmentShader: `
        varying vec4 col;
        varying float dist;
        void main(){
          float interior = smoothstep(0.,max(.001,fwidth(dist)*1.1),dist);
          gl_FragColor = vec4(mix(vec3(.035,.06,.10),col.rgb,interior),col.a);
        }`,
      }),
    );
    shell.renderOrder = 7.5;
    this.group.add(shell, this.routes, this.hubs, this.ruins, this.pins);
  }

  paint(
    bytes: Uint8Array,
    cap: number,
    layer: number,
    field?: Float32Array,
    diffField = 1,
  ) {
    const hubs: number[] = [],
      ruins: number[] = [];
    const count = this.positions.length / 3;
    const rgba = new Float32Array(count * 4);
    const ids = new Uint16Array(count);
    for (let i = 0; i < count; i++) {
      const cell = decodeKeyframeCell(bytes, i, cap);
      const { flags, polityId: id } = cell;
      const active = !!(flags & F.EMERGED_LAND);
      const site = !!(flags & F.RUIN_SITE);
      const xyz = this.positions.subarray(i * 3, i * 3 + 3);
      if ((layer === 0 || layer === 2) && flags & F.ACTIVE_HUB)
        hubs.push(...xyz);
      if ((layer === 0 || layer === 4) && site) ruins.push(...xyz);
      if (!active && layer !== 4 && layer !== 6) continue;
      let alpha = 0.84;
      if (layer < 2) {
        ids[i] = id;
        if (id) ink.setHSL((id * 0.618034) % 1, 0.77, 0.64);
        else ink.setRGB(0.29, 0.36, 0.44);
        alpha = layer === 0 ? (id ? 0.36 : 0) : id ? 0.95 : 0.24;
      } else if (layer === 2) {
        ramp(layer, Math.log1p(cell.popDensity) / Math.log1p(Math.max(1, cap)));
      } else if (layer === 3) {
        ramp(layer, (furnaceTempC(cell.cap[1]) - 250) / 1650);
        alpha = 0.72;
      } else if (layer === 4) {
        ramp(layer, site ? Math.max(0.65, cell.ruin) : cell.ruin);
        alpha = site ? 0.94 : 0.17 + cell.ruin * 0.7;
      } else if (layer === 5 && field) {
        ramp(layer, field[i]);
      } else if (layer === 6 && field) {
        const delta = field[i * 4 + diffField] / diffFields[diffField].limit;
        ramp(layer, 0.5 + delta * 0.5);
        alpha = Math.min(0.95, 0.38 + Math.abs(delta) * 2);
      } else continue;
      ink.toArray(rgba, i * 4);
      rgba[i * 4 + 3] = alpha;
    }
    for (let j = 0; j < this.cells.length; j++) {
      const i = this.cells[j],
        o = 4 * i;
      const border = layer === 1 && ids[i] && ids[i] !== ids[this.neighbors[j]];
      for (let k = 0; k < 3; k++) {
        this.colors.setXYZW(
          3 * j + k,
          rgba[o],
          rgba[o + 1],
          rgba[o + 2],
          rgba[o + 3],
        );
        this.edge.setX(3 * j + k, border && k ? 0 : 1);
      }
    }
    this.colors.needsUpdate = this.edge.needsUpdate = true;
    setPoints(this.hubs, hubs);
    setPoints(this.ruins, ruins);
    this.routes.visible = layer === 0;
  }

  setPins(pins: PinnedCenter[]) {
    setPoints(
      this.pins,
      pins.flatMap((p) => geo(p.lat, p.lon).toArray()),
    );
  }

  corridors(data: Float32Array) {
    release(this.routes);
    for (const kind of [0, 1]) {
      const xyz: number[] = [],
        colors: number[] = [];
      const tint = new T.Color(kind ? "#61eaff" : "#ffd282");
      for (let i = 0; i < data.length; i += 8) {
        if (data[i + 7] !== kind) continue;
        const a = new T.Vector3().fromArray(data, i);
        const b = new T.Vector3().fromArray(data, i + 3);
        const color = tint.clone().multiplyScalar(0.22 + 0.78 * data[i + 6]);
        // Long sea links must follow the surface instead of cutting through it.
        const steps = Math.ceil(a.angleTo(b) / 0.04);
        let last = a.clone().multiplyScalar(1.0014);
        for (let j = 1; j <= steps; j++) {
          const next = a
            .clone()
            .lerp(b, j / steps)
            .setLength(1.0014);
          xyz.push(...last.toArray(), ...next.toArray());
          colors.push(...color.toArray(), ...color.toArray());
          last = next;
        }
      }
      if (!xyz.length) continue;
      const lines = new LineSegments2(
        new LineSegmentsGeometry().setPositions(xyz).setColors(colors),
        new LineMaterial({
          vertexColors: true,
          linewidth: kind ? 1.65 : 2,
          transparent: true,
          depthWrite: false,
          opacity: 0.9,
        }),
      );
      lines.renderOrder = 8;
      this.routes.add(lines);
    }
  }

  dispose() {
    this.group.removeFromParent();
    release(this.group);
  }
}
