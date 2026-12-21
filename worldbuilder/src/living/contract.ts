import { inflateSync } from "fflate";

/** Exact byte stride of `MacroKeyframeCell` emitted by `planet-living`. */
export const LIVING_KEYFRAME_STRIDE = 20;

/** Bit flags stored at byte offset 15 of every `MacroKeyframeCell`. */
export const LIVING_FLAGS = {
  ACTIVE_HUB: 1 << 0,
  RUIN_SITE: 1 << 1,
  SHOCKED: 1 << 2,
  DEPLETED: 1 << 3,
  EMERGED_LAND: 1 << 4,
  GLACIATED: 1 << 5,
} as const;

export const LIVING_MATERIALS = [
  { id: 0, label: "Stone" },
  { id: 1, label: "Timber" },
  { id: 2, label: "Clay" },
  { id: 3, label: "Lime" },
  { id: 4, label: "Iron" },
  { id: 5, label: "Hydraulic concrete" },
  { id: 6, label: "Fuel" },
] as const;

export const LIVING_OPFS_GROUP = 8;

export interface SubstepBand {
  name: string;
  start_before_yr: number;
  end_before_yr: number;
  dt_yr: number;
  keyframe_stride: number;
}

export interface LivingWorldConfig {
  seed_salt: number;
  materials: Record<string, number>;
  biosphere: Record<string, number>;
  evolution: {
    macro_k: number;
    schedule: SubstepBand[];
    ref_dt_yr: number;
    pop_log_cap: number;
    ice_barrier_m: number;
    innovation: number;
    trade_openness: number;
    stewardship: number;
    expansionism: number;
    drift_rate: number;
    shock_strength: number;
    inundation_ruin_bump: number;
    hub_pop_threshold: number;
    ruin_flag_threshold: number;
    seed_pop_density: number;
    pop_growth_rate: number;
    ruin_decay_rate: number;
    graph: Record<string, number>;
    polity: Record<string, number>;
  };
  transport: Record<string, number>;
  earthworks: Record<string, number>;
  morphology: Record<string, number>;
  grammars: Record<string, number>;
  realization: Record<string, number>;
}

export interface SettlementSummary {
  node_idx: number;
  ico_id: number;
  lat_deg: number;
  lon_deg: number;
  pop_density: number;
  t_furnace_c: number;
  ruin: number;
  polity_id: number;
  emerged: boolean;
}

export interface LivingMacroTotals {
  final_pop_density_sum: number;
  emerged_nodes: number;
  glaciated_nodes: number;
  active_hubs: number;
  ruin_sites: number;
  polity_count: number;
  border_edges: number;
  endogenous_ruin_events: number;
  inundation_ruin_events: number;
  max_t_furnace_c: number;
  mean_t_furnace_c: number;
  deposit_count: number;
}

export interface LivingMacroSummary {
  world_key: string;
  config_blake3: string;
  state_blake3: string;
  macro_k: number;
  n_ico: number;
  n_active: number;
  frame_count: number;
  frame_years: number[];
  band_boundaries_yr: number[];
  pop_log_cap: number;
  totals: LivingMacroTotals;
  top_settlements: SettlementSummary[];
}

export interface LivingDiffSummary {
  baseline_blake3: string;
  counterfactual_blake3: string;
  diff_blake3: string;
  changed_nodes: number;
  total_nodes: number;
  delta_pop_sum: number;
  mean_abs_delta_t_furnace_c: number;
  delta_polities: number;
  delta_ruin_sites: number;
}

export interface LivingTopologyBuffers {
  /** Three.js Y-up unit sphere positions (`n_active * 3`). */
  positions: Float32Array;
  /** `[lat_rad, lon_rad, z_m, coast_dist_km]` (`n_active * 4`). */
  meta: Float32Array;
  /** Active node -> icosphere vertex ID (`n_active`). */
  icoIds: Uint32Array;
  /** Icosphere vertex ID -> active node index or `-1` (`n_ico`). */
  icoToNode: Int32Array;
  /** Icosphere shell triangle indices (`T_k * 3`). */
  triangles: Uint32Array;
  /** `[before_yr, sea_level_m, ice_01]` (`frame_count * 3`). */
  seaLevelCurve: Float32Array;
}

export interface PinnedCenter {
  id: string;
  label: string;
  lat: number;
  lon: number;
  span_m: number;
}

export interface DecodedKeyframeCell {
  popDensity: number;
  ruin: number;
  cap: [number, number, number, number, number];
  traits: [number, number, number, number];
  stocks: [number, number, number];
  flags: number;
  polityId: number;
  styleSeed: number;
}

export function decodePopDensity(popQ: number, popLogCap: number): number {
  return Math.expm1((popQ / 65535) * Math.log1p(Math.max(1, popLogCap)));
}

export function furnaceTempC(cTherm: number): number {
  const c = Math.max(0, Math.min(1, cTherm));
  return 250 + 1650 * Math.pow(c, 1.4);
}

/** Decode a single `20 B` little-endian `MacroKeyframeCell`. */
export function decodeKeyframeCell(
  bytes: Uint8Array,
  nodeIdx: number,
  popLogCap: number,
): DecodedKeyframeCell {
  const o = nodeIdx * LIVING_KEYFRAME_STRIDE;
  const popQ = bytes[o] | (bytes[o + 1] << 8);
  const polityId = bytes[o + 16] | (bytes[o + 17] << 8);
  const styleSeed = bytes[o + 18] | (bytes[o + 19] << 8);
  return {
    popDensity: decodePopDensity(popQ, popLogCap),
    ruin: bytes[o + 2] / 255,
    cap: [
      bytes[o + 3] / 255,
      bytes[o + 4] / 255,
      bytes[o + 5] / 255,
      bytes[o + 6] / 255,
      bytes[o + 7] / 255,
    ],
    traits: [
      bytes[o + 8] / 255,
      bytes[o + 9] / 255,
      bytes[o + 10] / 255,
      bytes[o + 11] / 255,
    ],
    stocks: [bytes[o + 12] / 255, bytes[o + 13] / 255, bytes[o + 14] / 255],
    flags: bytes[o + 15],
    polityId,
    styleSeed,
  };
}

/**
 * OPFS-backed 8-frame Deflate+XOR archive for Living World keyframes.
 * Mirrors V7.1's `EpochStore` paging semantics with automatic Blob fallback.
 */
export class LivingKeyframeStore {
  private offsets: number[] = [0];
  private cached = new Map<number, Uint8Array[]>();
  private disk?: File;
  private persistJob?: Promise<void>;

  constructor(
    public readonly key: string,
    private readonly packed: Blob[],
  ) {
    for (const b of packed) this.offsets.push(this.offsets.at(-1)! + b.size);
    this.persistJob = this.persist();
  }

  get frameCount(): number {
    return this.packed.length;
  }

  get totalPackedBytes(): number {
    return this.offsets.at(-1) ?? 0;
  }

  get ready(): Promise<void> {
    return this.persistJob ?? Promise.resolve();
  }

  private async persist(): Promise<void> {
    try {
      const root = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle("worldbuilder-v7", { create: true });
      const handle = await root.getFileHandle(this.key + "-living", {
        create: true,
      });
      const stream = await handle.createWritable();
      for (let i = 0; i < this.packed.length; i += LIVING_OPFS_GROUP) {
        await stream.write(
          new Blob(this.packed.slice(i, i + LIVING_OPFS_GROUP)),
        );
      }
      await stream.close();
      const file = await handle.getFile();
      if (file.size === this.totalPackedBytes) this.disk = file;
    } catch {
      /* OPFS unavailable; fall back transparently to in-memory packed Blobs. */
    }
  }

  async frame(frameIdx: number): Promise<Uint8Array> {
    const i = Math.max(0, Math.min(this.packed.length - 1, frameIdx));
    const block = Math.floor(i / LIVING_OPFS_GROUP);
    const local = i % LIVING_OPFS_GROUP;
    let group = this.cached.get(block);
    if (!group) {
      group = await this.decodeBlock(block);
      // Keep current + neighboring blocks resident only.
      for (const other of this.cached.keys()) {
        if (Math.abs(other - block) > 2) this.cached.delete(other);
      }
      this.cached.set(block, group);
    }
    return group[local];
  }

  private async decodeBlock(block: number): Promise<Uint8Array[]> {
    const start = block * LIVING_OPFS_GROUP;
    const list = this.packed.slice(start, start + LIVING_OPFS_GROUP);
    const begin = this.offsets[start];
    const end = this.offsets[start + list.length];
    let bytes: ArrayBuffer | undefined;
    try {
      bytes = await this.disk?.slice(begin, end).arrayBuffer();
    } catch {
      this.disk = undefined;
    }
    bytes ??= await new Blob(list).arrayBuffer();
    const out: Uint8Array[] = [];
    for (let j = 0; j < list.length; j++) {
      const off = this.offsets[start + j] - begin;
      const v = inflateSync(new Uint8Array(bytes, off, list[j].size));
      if (j > 0) {
        const prev = out[j - 1];
        for (let k = 0; k < v.length; k++) v[k] ^= prev[k];
      }
      out.push(v);
    }
    return out;
  }
}

export type LivingWorkerRequest =
  | { job: number; livingAction: "config" }
  | {
      job: number;
      livingAction: "run";
      world: unknown;
      config: Partial<LivingWorldConfig> | Record<string, unknown>;
      preview?: boolean;
      single?: boolean;
    }
  | { job: number; livingAction: "corridors"; frameIdx: number; maxSegs?: number }
  | { job: number; livingAction: "price"; frameIdx: number; materialId: number }
  | { job: number; livingAction: "pinBaseline" }
  | { job: number; livingAction: "clearBaseline" }
  | {
      job: number;
      livingAction: "diff";
      config: Partial<LivingWorldConfig> | Record<string, unknown>;
    }
  | { job: number; livingAction: "centerDetail"; lat: number; lon: number; radius_m: number }
  | { job: number; livingAction: "exportFpv"; lat: number; lon: number; span_m: number };
