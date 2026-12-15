/* @ts-self-types="./fpv_physics.d.ts" */

export class WasmSimulation {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        WasmSimulationFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_wasmsimulation_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    add_controller() {
        const ret = wasm.wasmsimulation_add_controller(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {string} preset_name
     * @returns {number}
     */
    add_drone(preset_name) {
        const ptr0 = passStringToWasm0(preset_name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmsimulation_add_drone(this.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * @param {string} json
     * @returns {number}
     */
    add_drone_from_json(json) {
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmsimulation_add_drone_from_json(this.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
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
     * @param {string} json
     * @returns {number}
     */
    add_river_segments(json) {
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmsimulation_add_river_segments(this.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * @param {number} drone_id
     */
    arm_drone(drone_id) {
        const ret = wasm.wasmsimulation_arm_drone(this.__wbg_ptr, drone_id);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} controller_id
     * @param {number} drone_id
     * @returns {boolean}
     */
    bind_controller(controller_id, drone_id) {
        const ret = wasm.wasmsimulation_bind_controller(this.__wbg_ptr, controller_id, drone_id);
        return ret !== 0;
    }
    /**
     * @param {number} drone_id
     */
    disarm_drone(drone_id) {
        const ret = wasm.wasmsimulation_disarm_drone(this.__wbg_ptr, drone_id);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @returns {number}
     */
    drone_count() {
        const ret = wasm.wasmsimulation_drone_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Betaflight .bbl bytes of the drone's last (or in-progress) blackbox
     * session; empty array when nothing has been recorded.
     * @param {number} drone_id
     * @returns {Uint8Array}
     */
    export_blackbox(drone_id) {
        const ret = wasm.wasmsimulation_export_blackbox(this.__wbg_ptr, drone_id);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Raw recorded blackbox frames (engine-native units) for the autotune
     * analyzer — no .bbl encode/decode round-trip. Empty array if nothing is
     * recorded yet.
     * @param {number} drone_id
     * @returns {any}
     */
    get_blackbox_frames(drone_id) {
        const ret = wasm.wasmsimulation_get_blackbox_frames(this.__wbg_ptr, drone_id);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return takeFromExternrefTable0(ret[0]);
    }
    /**
     * @param {number} drone_id
     * @returns {any}
     */
    get_drone_config(drone_id) {
        const ret = wasm.wasmsimulation_get_drone_config(this.__wbg_ptr, drone_id);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return takeFromExternrefTable0(ret[0]);
    }
    /**
     * @param {number} drone_id
     * @returns {any}
     */
    get_drone_state(drone_id) {
        const ret = wasm.wasmsimulation_get_drone_state(this.__wbg_ptr, drone_id);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return takeFromExternrefTable0(ret[0]);
    }
    /**
     * Static world geometry (gates) so the renderer draws exactly what the
     * physics collides with.
     * @returns {any}
     */
    get_gates() {
        const ret = wasm.wasmsimulation_get_gates(this.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return takeFromExternrefTable0(ret[0]);
    }
    /**
     * Launch pad dimensions (origin-centered) so the renderer can draw the
     * concrete slab whose plateau is baked into the terrain heightfield.
     * @returns {any}
     */
    get_launch_pad() {
        const ret = wasm.wasmsimulation_get_launch_pad(this.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return takeFromExternrefTable0(ret[0]);
    }
    /**
     * Terrain heightfield; the renderer displaces its ground mesh from the
     * same grid the physics grounds against.
     * @returns {any}
     */
    get_terrain() {
        const ret = wasm.wasmsimulation_get_terrain(this.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return takeFromExternrefTable0(ret[0]);
    }
    /**
     * @returns {Uint32Array}
     */
    list_drones() {
        const ret = wasm.wasmsimulation_list_drones(this.__wbg_ptr);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {any[]}
     */
    static list_presets() {
        const ret = wasm.wasmsimulation_list_presets();
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    constructor() {
        const ret = wasm.wasmsimulation_new();
        this.__wbg_ptr = ret;
        WasmSimulationFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Predicted flight for the next `horizon_s` seconds assuming the
     * drone's controller input stays as it is now: a detached copy of the
     * physics engine is stepped at `dt`, sampling every `stride` steps.
     * Crashes don't stop it — the path continues through the tumble.
     * Flat samples of 8 in the physics frame: [x, y, z, qx, qy, qz, qw,
     * event] with event = 1.0 when that window hit terrain/geometry.
     * @param {number} drone_id
     * @param {number} horizon_s
     * @param {number} dt
     * @param {number} stride
     * @returns {Float64Array}
     */
    predict_trajectory(drone_id, horizon_s, dt, stride) {
        const ret = wasm.wasmsimulation_predict_trajectory(this.__wbg_ptr, drone_id, horizon_s, dt, stride);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * @param {number} id
     * @returns {boolean}
     */
    remove_controller(id) {
        const ret = wasm.wasmsimulation_remove_controller(this.__wbg_ptr, id);
        return ret !== 0;
    }
    /**
     * @param {number} id
     * @returns {boolean}
     */
    remove_drone(id) {
        const ret = wasm.wasmsimulation_remove_drone(this.__wbg_ptr, id);
        return ret !== 0;
    }
    /**
     * Field repair: full LiPo + fresh props with the craft left where it is.
     * Backs the "fix" key / TX role — recover from a drained pack or chipped
     * props mid-session without the reset-to-spawn teleport.
     * @param {number} drone_id
     */
    repair_drone(drone_id) {
        const ret = wasm.wasmsimulation_repair_drone(this.__wbg_ptr, drone_id);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} drone_id
     */
    reset_drone(drone_id) {
        const ret = wasm.wasmsimulation_reset_drone(this.__wbg_ptr, drone_id);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Sample the terrain height at physics coordinates (x, y) in metres.
     * Delegates to `Terrain::height_at` which clamps out-of-bounds coordinates
     * to the grid boundary, so this never panics. Returns 0.0 on a flat world
     * (the default before terrain is loaded).
     * @param {number} x
     * @param {number} y
     * @returns {number}
     */
    sample_height(x, y) {
        const ret = wasm.wasmsimulation_sample_height(this.__wbg_ptr, x, y);
        return ret;
    }
    /**
     * @param {number} controller_id
     * @param {number} throttle
     * @param {number} yaw
     * @param {number} pitch
     * @param {number} roll
     * @param {boolean} armed
     * @param {number} aux1
     * @param {number} aux2
     */
    set_controller_input(controller_id, throttle, yaw, pitch, roll, armed, aux1, aux2) {
        wasm.wasmsimulation_set_controller_input(this.__wbg_ptr, controller_id, throttle, yaw, pitch, roll, armed, aux1, aux2);
    }
    /**
     * @param {number} drone_id
     * @param {string} json
     */
    set_drone_config(drone_id, json) {
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmsimulation_set_drone_config(this.__wbg_ptr, drone_id, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * @param {number} drone_id
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    set_drone_position(drone_id, x, y, z) {
        const ret = wasm.wasmsimulation_set_drone_position(this.__wbg_ptr, drone_id, x, y, z);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Face the (disarmed) drone toward a world heading by setting its
     * orientation to a yaw-only rotation about world +Z. `yaw_rad` follows the
     * gate/river heading convention (0 = facing +Y/north, clockwise positive),
     * so body forward (+Y) ends up pointing along `(sin yaw, cos yaw, 0)`.
     * Used by the race start so the craft is staged pointing down the course at
     * gate 0 instead of always facing north. Call AFTER reset_drone() and
     * BEFORE arm() — the FC snaps its attitude estimate to whatever orientation
     * is current at the first post-arm tick (see realistic.rs reset_fc()).
     * @param {number} drone_id
     * @param {number} yaw_rad
     */
    set_drone_yaw(drone_id, yaw_rad) {
        const ret = wasm.wasmsimulation_set_drone_yaw(this.__wbg_ptr, drone_id, yaw_rad);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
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
     * @param {string} json
     * @returns {number}
     */
    set_gates(json) {
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmsimulation_set_gates(this.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * God mode: the drone never crashes or impact-disarms and its battery
     * state of charge is frozen (voltage sag from current still applies).
     * @param {number} drone_id
     * @param {boolean} enabled
     */
    set_god_mode(drone_id, enabled) {
        const ret = wasm.wasmsimulation_set_god_mode(this.__wbg_ptr, drone_id, enabled);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Replace the world terrain with one built from a TerrainSpec JSON produced
     * by the map editor's `toTerrainSpec(doc)`.  The new terrain is fanned out
     * to every live drone engine immediately, exactly as `set_river_segments` does.
     * HARD RULE: does NOT call Terrain::generate or alter any physics constant.
     * @param {string} spec_json
     */
    set_terrain_from_json(spec_json) {
        const ptr0 = passStringToWasm0(spec_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmsimulation_set_terrain_from_json(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Turtle (flip-over-after-crash) mode: while armed, stick deflection
     * spins the motor pair on that side in reverse to flip the craft back
     * upright. Toggle off and re-arm to fly away.
     * @param {number} drone_id
     * @param {boolean} enabled
     */
    set_turtle_mode(drone_id, enabled) {
        const ret = wasm.wasmsimulation_set_turtle_mode(this.__wbg_ptr, drone_id, enabled);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Steady prevailing wind for the whole world (m/s, physics frame:
     * x = right/east, y = forward/north, z = up). Pushed to every drone and
     * inherited by drones spawned later. Couples through aerodynamic drag, so
     * a hovering quad drifts downwind.
     * @param {number} x
     * @param {number} y
     * @param {number} z
     */
    set_wind(x, y, z) {
        wasm.wasmsimulation_set_wind(this.__wbg_ptr, x, y, z);
    }
    /**
     * World turbulence: per-axis gust stddev (m/s) and correlation time (s).
     * Larger sigma = bumpier air; larger tau = slower, longer gust-eddies.
     * @param {number} sx
     * @param {number} sy
     * @param {number} sz
     * @param {number} tx
     * @param {number} ty
     * @param {number} tz
     */
    set_wind_turbulence(sx, sy, sz, tx, ty, tz) {
        wasm.wasmsimulation_set_wind_turbulence(this.__wbg_ptr, sx, sy, sz, tx, ty, tz);
    }
    /**
     * Install the procedural world's collision primitives (JSON array of
     * capsule/sphere/box shapes in the physics frame, as produced by the
     * frontend world layout). Every drone's contact hull then resolves
     * against them. Returns how many shapes were installed.
     * @param {string} json
     * @returns {number}
     */
    set_world_colliders(json) {
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.wasmsimulation_set_world_colliders(this.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * @param {number} dt
     */
    step(dt) {
        wasm.wasmsimulation_step(this.__wbg_ptr, dt);
    }
    /**
     * Arm a one-cosine gust (peak m/s vector, rise s, hold s) on every drone.
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} rise
     * @param {number} hold
     */
    trigger_wind_gust(x, y, z, rise, hold) {
        wasm.wasmsimulation_trigger_wind_gust(this.__wbg_ptr, x, y, z, rise, hold);
    }
    /**
     * @param {number} controller_id
     */
    unbind_controller(controller_id) {
        wasm.wasmsimulation_unbind_controller(this.__wbg_ptr, controller_id);
    }
}
if (Symbol.dispose) WasmSimulation.prototype[Symbol.dispose] = WasmSimulation.prototype.free;

export function init() {
    wasm.init();
}

/**
 * Decode a .bbl exported by this sim into per-frame replay arrays
 * (time, per-motor RPM/duty, throttle, vbat) for the /audiolab page.
 * @param {Uint8Array} bytes
 * @returns {any}
 */
export function parse_blackbox(bytes) {
    const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.parse_blackbox(ptr0, len0);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return takeFromExternrefTable0(ret[0]);
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg_Error_ef53bc310eb298a0: function(arg0, arg1) {
            const ret = Error(getStringFromWasm0(arg0, arg1));
            return ret;
        },
        __wbg_String_8564e559799eccda: function(arg0, arg1) {
            const ret = String(arg1);
            const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
        },
        __wbg___wbindgen_throw_1506f2235d1bdba0: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbg_new_ce1ab61c1c2b300d: function() {
            const ret = new Object();
            return ret;
        },
        __wbg_new_d90091b82fdf5b91: function() {
            const ret = new Array();
            return ret;
        },
        __wbg_set_6be42768c690e380: function(arg0, arg1, arg2) {
            arg0[arg1] = arg2;
        },
        __wbg_set_dca99999bba88a9a: function(arg0, arg1, arg2) {
            arg0[arg1 >>> 0] = arg2;
        },
        __wbindgen_cast_0000000000000001: function(arg0) {
            // Cast intrinsic for `F64 -> Externref`.
            const ret = arg0;
            return ret;
        },
        __wbindgen_cast_0000000000000002: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_cast_0000000000000003: function(arg0) {
            // Cast intrinsic for `U64 -> Externref`.
            const ret = BigInt.asUintN(64, arg0);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset + 0, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
        },
    };
    return {
        __proto__: null,
        "./fpv_physics_bg.js": import0,
    };
}

const WasmSimulationFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_wasmsimulation_free(ptr, 1));

function getArrayF64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

function getArrayJsValueFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    const mem = getDataViewMemory0();
    const result = [];
    for (let i = ptr; i < ptr + 4 * len; i += 4) {
        result.push(wasm.__wbindgen_externrefs.get(mem.getUint32(i, true)));
    }
    wasm.__externref_drop_slice(ptr, len);
    return result;
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    return decodeText(ptr >>> 0, len);
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
    numBytesDecoded += len;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
        cachedTextDecoder.decode();
        numBytesDecoded = len;
    }
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat64ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = module.ok && expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('fpv_physics_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
