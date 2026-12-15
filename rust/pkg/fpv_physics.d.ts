/* tslint:disable */
/* eslint-disable */

export class WasmSimulation {
    free(): void;
    [Symbol.dispose](): void;
    add_controller(): number;
    add_drone(preset_name: string): number;
    add_drone_from_json(json: string): number;
    /**
     * Register the river segments produced by the JS river-trace so the
     * physics knows where the river water surface is for splash detection.
     *
     * `json` is a JSON array of objects matching `RiverSegment`:
     *   `[{ cx, cy, half_along, half_across, yaw_rad, surface_z }, ...]`
     *
     * This replaces any previously registered river segments. Call once after
     * `buildWorldLayout` has traced the river; drones spawned later inherit the
     * river automatically via the shared terrain reference.
     * Returns the number of segments registered.
     */
    add_river_segments(json: string): number;
    arm_drone(drone_id: number): void;
    bind_controller(controller_id: number, drone_id: number): boolean;
    disarm_drone(drone_id: number): void;
    drone_count(): number;
    /**
     * Betaflight .bbl bytes of the drone's last (or in-progress) blackbox
     * session; empty array when nothing has been recorded.
     */
    export_blackbox(drone_id: number): Uint8Array;
    /**
     * Raw recorded blackbox frames (engine-native units) for the autotune
     * analyzer — no .bbl encode/decode round-trip. Empty array if nothing is
     * recorded yet.
     */
    get_blackbox_frames(drone_id: number): any;
    get_drone_config(drone_id: number): any;
    get_drone_state(drone_id: number): any;
    /**
     * Static world geometry (gates) so the renderer draws exactly what the
     * physics collides with.
     */
    get_gates(): any;
    /**
     * Launch pad dimensions (origin-centered) so the renderer can draw the
     * concrete slab whose plateau is baked into the terrain heightfield.
     */
    get_launch_pad(): any;
    /**
     * Terrain heightfield; the renderer displaces its ground mesh from the
     * same grid the physics grounds against.
     */
    get_terrain(): any;
    list_drones(): Uint32Array;
    static list_presets(): any[];
    constructor();
    /**
     * Predicted flight for the next `horizon_s` seconds assuming the
     * drone's controller input stays as it is now: a detached copy of the
     * physics engine is stepped at `dt`, sampling every `stride` steps.
     * Crashes don't stop it — the path continues through the tumble.
     * Flat samples of 8 in the physics frame: [x, y, z, qx, qy, qz, qw,
     * event] with event = 1.0 when that window hit terrain/geometry.
     */
    predict_trajectory(drone_id: number, horizon_s: number, dt: number, stride: number): Float64Array;
    remove_controller(id: number): boolean;
    remove_drone(id: number): boolean;
    /**
     * Field repair: full LiPo + fresh props with the craft left where it is.
     * Backs the "fix" key / TX role — recover from a drained pack or chipped
     * props mid-session without the reset-to-spawn teleport.
     */
    repair_drone(drone_id: number): void;
    reset_drone(drone_id: number): void;
    /**
     * Sample the terrain height at physics coordinates (x, y) in metres.
     * Delegates to `Terrain::height_at` which clamps out-of-bounds coordinates
     * to the grid boundary, so this never panics. Returns 0.0 on a flat world
     * (the default before terrain is loaded).
     */
    sample_height(x: number, y: number): number;
    set_controller_input(controller_id: number, throttle: number, yaw: number, pitch: number, roll: number, armed: boolean, aux1: number, aux2: number): void;
    set_drone_config(drone_id: number, json: string): void;
    set_drone_position(drone_id: number, x: number, y: number, z: number): void;
    /**
     * Face the (disarmed) drone toward a world heading by setting its
     * orientation to a yaw-only rotation about world +Z. `yaw_rad` follows the
     * gate/river heading convention (0 = facing +Y/north, clockwise positive),
     * so body forward (+Y) ends up pointing along `(sin yaw, cos yaw, 0)`.
     * Used by the race start so the craft is staged pointing down the course at
     * gate 0 instead of always facing north. Call AFTER reset_drone() and
     * BEFORE arm() — the FC snaps its attitude estimate to whatever orientation
     * is current at the first post-arm tick (see realistic.rs reset_fc()).
     */
    set_drone_yaw(drone_id: number, yaw_rad: number): void;
    /**
     * Install the collidable gates for an armed race course so the drone bounces
     * off the frames (the open center stays passable — gates are tori). Reuses
     * the SAME gate-physics path as the baked world gates: `World::set_gates`
     * swaps `world.gates`, which `World::resolve_collisions` reads every step.
     *
     * `json` is a JSON array of gates matching `world::Gate`:
     *   `[{ center:[x,y,z], yaw_rad, pitch_rad?, roll_rad?, radius_m,
     *      tube_radius_m }, ...]`
     * `pitch_rad`/`roll_rad` are optional (default 0), so a flat yaw-only course
     * works unchanged and a banked/tilted gate collides as it renders.
     *
     * Pass an empty array (`[]`) to clear gate physics when the race ends.
     * Returns the number of gates installed.
     */
    set_gates(json: string): number;
    /**
     * God mode: the drone never crashes or impact-disarms and its battery
     * state of charge is frozen (voltage sag from current still applies).
     */
    set_god_mode(drone_id: number, enabled: boolean): void;
    /**
     * Replace the world terrain with one built from a TerrainSpec JSON produced
     * by the map editor's `toTerrainSpec(doc)`.  The new terrain is fanned out
     * to every live drone engine immediately, exactly as `set_river_segments` does.
     * HARD RULE: does NOT call Terrain::generate or alter any physics constant.
     */
    set_terrain_from_json(spec_json: string): void;
    /**
     * Turtle (flip-over-after-crash) mode: while armed, stick deflection
     * spins the motor pair on that side in reverse to flip the craft back
     * upright. Toggle off and re-arm to fly away.
     */
    set_turtle_mode(drone_id: number, enabled: boolean): void;
    /**
     * Steady prevailing wind for the whole world (m/s, physics frame:
     * x = right/east, y = forward/north, z = up). Pushed to every drone and
     * inherited by drones spawned later. Couples through aerodynamic drag, so
     * a hovering quad drifts downwind.
     */
    set_wind(x: number, y: number, z: number): void;
    /**
     * World turbulence: per-axis gust stddev (m/s) and correlation time (s).
     * Larger sigma = bumpier air; larger tau = slower, longer gust-eddies.
     */
    set_wind_turbulence(sx: number, sy: number, sz: number, tx: number, ty: number, tz: number): void;
    /**
     * Install the procedural world's collision primitives (JSON array of
     * capsule/sphere/box shapes in the physics frame, as produced by the
     * frontend world layout). Every drone's contact hull then resolves
     * against them. Returns how many shapes were installed.
     */
    set_world_colliders(json: string): number;
    step(dt: number): void;
    /**
     * Arm a one-cosine gust (peak m/s vector, rise s, hold s) on every drone.
     */
    trigger_wind_gust(x: number, y: number, z: number, rise: number, hold: number): void;
    unbind_controller(controller_id: number): void;
}

export function init(): void;

/**
 * Decode a .bbl exported by this sim into per-frame replay arrays
 * (time, per-motor RPM/duty, throttle, vbat) for the /audiolab page.
 */
export function parse_blackbox(bytes: Uint8Array): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_wasmsimulation_free: (a: number, b: number) => void;
    readonly init: () => void;
    readonly parse_blackbox: (a: number, b: number) => [number, number, number];
    readonly wasmsimulation_add_controller: (a: number) => number;
    readonly wasmsimulation_add_drone: (a: number, b: number, c: number) => [number, number, number];
    readonly wasmsimulation_add_drone_from_json: (a: number, b: number, c: number) => [number, number, number];
    readonly wasmsimulation_add_river_segments: (a: number, b: number, c: number) => [number, number, number];
    readonly wasmsimulation_arm_drone: (a: number, b: number) => [number, number];
    readonly wasmsimulation_bind_controller: (a: number, b: number, c: number) => number;
    readonly wasmsimulation_disarm_drone: (a: number, b: number) => [number, number];
    readonly wasmsimulation_drone_count: (a: number) => number;
    readonly wasmsimulation_export_blackbox: (a: number, b: number) => [number, number, number, number];
    readonly wasmsimulation_get_blackbox_frames: (a: number, b: number) => [number, number, number];
    readonly wasmsimulation_get_drone_config: (a: number, b: number) => [number, number, number];
    readonly wasmsimulation_get_drone_state: (a: number, b: number) => [number, number, number];
    readonly wasmsimulation_get_gates: (a: number) => [number, number, number];
    readonly wasmsimulation_get_launch_pad: (a: number) => [number, number, number];
    readonly wasmsimulation_get_terrain: (a: number) => [number, number, number];
    readonly wasmsimulation_list_drones: (a: number) => [number, number];
    readonly wasmsimulation_list_presets: () => [number, number];
    readonly wasmsimulation_new: () => number;
    readonly wasmsimulation_predict_trajectory: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasmsimulation_remove_controller: (a: number, b: number) => number;
    readonly wasmsimulation_remove_drone: (a: number, b: number) => number;
    readonly wasmsimulation_repair_drone: (a: number, b: number) => [number, number];
    readonly wasmsimulation_reset_drone: (a: number, b: number) => [number, number];
    readonly wasmsimulation_sample_height: (a: number, b: number, c: number) => number;
    readonly wasmsimulation_set_controller_input: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly wasmsimulation_set_drone_config: (a: number, b: number, c: number, d: number) => [number, number];
    readonly wasmsimulation_set_drone_position: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly wasmsimulation_set_drone_yaw: (a: number, b: number, c: number) => [number, number];
    readonly wasmsimulation_set_gates: (a: number, b: number, c: number) => [number, number, number];
    readonly wasmsimulation_set_god_mode: (a: number, b: number, c: number) => [number, number];
    readonly wasmsimulation_set_terrain_from_json: (a: number, b: number, c: number) => [number, number];
    readonly wasmsimulation_set_turtle_mode: (a: number, b: number, c: number) => [number, number];
    readonly wasmsimulation_set_wind: (a: number, b: number, c: number, d: number) => void;
    readonly wasmsimulation_set_wind_turbulence: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly wasmsimulation_set_world_colliders: (a: number, b: number, c: number) => [number, number, number];
    readonly wasmsimulation_step: (a: number, b: number) => void;
    readonly wasmsimulation_trigger_wind_gust: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly wasmsimulation_unbind_controller: (a: number, b: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
