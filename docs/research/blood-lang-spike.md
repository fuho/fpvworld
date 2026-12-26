# Blood Language Rewrite Spike (`anomalyco/blood`)

**Date:** 2026-12-26  
**Status:** Parked — **do not rewrite** (revisit criteria below)  
**Toolchain tested:** `blood 0.0.24 (store vintage #e480e909)` (`macos-arm64`)  
**Host:** macOS `26.7.1` (`arm64`, Apple Silicon), `/opt/homebrew/bin/wasm-ld`, `/usr/bin/clang`, Node.js (V8)  
**Spike artifact:** branch `spike/blood-lang`, commit `f422e18` (`spikes/blood-physics/`)

---

## Decision & Verdict

We prototyped a faithful vertical slice of the 1 kHz FPV flight-control loop (`Pt1Filter` + `PidController` + Quad-X mixer/airmode) in Blood, compiled it to native and `wasm32-unknown-unknown`, and benchmarked it against a mirrored Rust slice. **Rewriting the app in Blood is not worth it today.**

| Scope | Verdict | Rationale |
|---|---|---|
| **Full-stack rewrite** (~190k LOC, incl. 137k LOC Three.js/TS/JS frontend) | **Hard No** | Loses Three.js, WebGL2, WebAudio, Gamepad API, and Vite/Vitest/Playwright. Blood's `pkg/ui` is native Metal/Vulkan (`pkg/ui/web` is only a 2D UI wire protocol, ABI v2 — not a 3D scene engine). |
| **WorldBuilder Rust → Blood WASM** (`28,235` LOC, 8 crates) | **Blocked** | Blood `0.0.24` WASM is **single-threaded only** (`Tasks.width() == 1`; `PoolTasks` runs inline on `wasm32`). WorldBuilder relies on `rayon` + `wasm-bindgen-rayon` (6-thread `SharedArrayBuffer` workers), `serde_json` (`float_roundtrip`), and bit-exact native↔WASM BLAKE3 parity (`std.hash.blake3` is explicitly unaudited). |
| **FPV Sim Rust → Blood WASM** (`24,882` LOC, 43 `wasm_bindgen` items) | **Not worth it (yet)** | Clean ergonomics, bit-exact `f64` parity, and fast incremental builds on pure math, but no `wasm-bindgen` / `serde-wasm-bindgen` / `js-sys` / `web-sys` equivalent and pre-alpha churn with no backward compatibility before 1.0. |

---

## Empirical Measurements (Vertical Slice)

Ported slice: `Pt1Filter` (`rust/src/filters.rs`), `PidConfig` / `PidTerms` / `PidController` with exact Betaflight scales, D-on-measurement, I-term relax, anti-windup clamp (`±0.3`), and feedforward (`rust/src/pid.rs`), plus Quad-X `mix_motors` and `apply_airmode` (`rust/src/mixer.rs`).

- **Correctness & tests:** Passed `blood check` on the first run; **11/11 tests passed** (5 PID tests, 1 `@derive(std.Json)` roundtrip test, 4 mixer/airmode tests, 1 VM property test × 8 seeds). `blood lint` reported 1 advice item (`large_copy_struct` on 168 B `PidController`, limit 64 B).
- **Numerical parity vs. Rust native:** **Bit-exact (`diff = 0.000e+0`)** across Blood native, Blood `wasm32`, Rust native, and Rust `wasm32` for all 5 checks:
  - `step` (`300.0`, 500 steps, `dt = 0.001`): `300.00640189329005`
  - `settle` (300 warm + 500 settle): `0.00974619345992785`
  - `sat_i` (10,000 steps saturated): `0.3`
  - `air_diff` (airmode zero-throttle differential): `0.2`
  - `bench_checksum` (1,000,000 steps): `74559317.22549413`

### Build & Test Speed (wall clock)

| Operation | Blood `0.0.24` | Rust |
|---|---|---|
| Clean native release build (slice) | **0.50 s** | 2.04 s |
| Clean `wasm32` release build (slice) | 3.92 s (default release) | 0.43 s |
| Subsequent `wasm32` `--opt s` / `--opt z` (`--lto thin`) | **0.23 s** / **0.18 s** | — |
| Cold unit test run | — (11 passed after check) | 12.92 s (`rust/` crate incl. `web-sys`) |
| Warm incremental test (1-line comment edit) | **0.078 s** (`cached=11`) | 1.22 s (`cargo test --lib pid`) |
| Warm incremental WASM build (1-line comment edit) | **0.041 s** | — |

### WASM Binary Size (Slice vs. Real App Context)

| Artifact | Raw | `gzip -9` | Notes |
|---|---|---|---|
| `rust_slice_ref.wasm` (`opt-level="s"`, LTO, strip, no `wasm-opt`) | 3,822 B | 1,680 B | Exports only `memory` + 5 functions |
| `blood_physics.wasm` (`--release`) | 14,078 B | 5,449 B | Includes runtime (`blood_alloc`, `blood_free`, `__blood_last_trap_ptr`, `__wasm_call_ctors`) + overflow checks |
| `blood_physics_s.wasm` (`--opt s --lto thin`) | 10,747 B | 4,825 B | Smallest balanced slice |
| `blood_physics_z.wasm` (`--opt z --lto thin`) | 9,692 B | 4,575 B | Fixed runtime floor dominates at 10 KB scale |
| *Context:* `rust/pkg/fpv_physics_bg.wasm` | 726,124 B | 297,141 B | Real FPV sim (`wasm-bindgen` + `serde` + `wasm-opt -Oz`) |
| *Context:* `worldbuilder/public/single/planet_wasm_bg.wasm` | 2,051,821 B | 603,883 B | Single-threaded WorldBuilder |
| *Context:* `worldbuilder/public/threaded/planet_wasm_bg.wasm` | 2,524,629 B | 664,972 B | Threaded WorldBuilder (`wasm-bindgen-rayon`) |

Blood's fixed allocator/trap runtime adds ~3 KB gzipped on a tiny slice — negligible at real-app scale (300–665 KB gzipped).

### Runtime Throughput (1,000,000 1 kHz Steps, Median of 5 Runs)

| Target | Median (ms) | Notes |
|---|---|---|
| Rust native (`opt-level="s"`, LTO) | 26.29 ms | Overflow checks off |
| Blood native (`--release`) | 31.46 ms | Integer overflow checks on by default |
| Blood `wasm32` (`--release`, Node V8) | **22.15 ms** | Effectively tied with Rust in V8 |
| Rust `wasm32` (`opt-level="s"`, Node V8) | 22.32 ms | |
| Blood `wasm32` (`--opt s --lto thin`, Node V8) | 23.56 ms | |

---

## Confirmed Capabilities & Benefits (`blood 0.0.24`)

- **Zero-lifetime ownership ergonomics:** Clean syntax, string interpolation, `let` mutable by default, explicit `mut`/`move` at call sites, `@derive(Copy, Eq, std.Json)`.
- **Fast incremental caching:** Definition-addressed store gave `0.078 s` cached tests and `0.041 s` incremental WASM builds.
- **Built-in property testing & effects:** `test "..." (seed: u64, mut t: std.Tape)` with VM shrinking and `--replay` tokens; `needs { ... }` / `provide { ... }` capability tracking maps cleanly to deterministic clocks, RNG, and headless I/O.
- **Broad math/data stdlib:** `std.f64` covers `sin`/`cos`/`tan`/`asin`/`acos`/`atan2`/`hypot`/`exp`/`ln`/`pow`/`cbrt`/`erf`/`erfc`/`fma`/`lerp`/`smoothstep`/`signum`/`rem_euclid`/`copysign`/`to_f16`/`to_bits`/`from_bits`; plus `std.f16`, `std.simd` (WASM SIMD128 enabled by default), `std.json` (derive + zero-alloc `Cursor`), `std.hash.blake3`, and `pkg/math` (`Vec3`, `Mat3`, `Mat4`, `Quat`, `Aabb`, `Ray`).
- **Actionable lints:** `blood lint` caught `large_copy_struct` on `PidController` automatically.

---

## Hard Blockers & Risks for This Repo

1. **Single-threaded WASM only (blocks WorldBuilder):** `Tasks.width() == 1` and `PoolTasks` executes inline on `wasm32`. WorldBuilder requires 6-thread `SharedArrayBuffer` workers (`rayon` + `wasm-bindgen-rayon`).
2. **Pre-alpha stability & safety gaps:** Blood's own docs warn of no backward compatibility before 1.0, known gaps in the ownership checker, and unaudited `std.hash.blake3` / crypto.
3. **No `wasm-bindgen` ecosystem (manual C-ABI plumbing):** `--emit cdylib --target wasm32-unknown-unknown` emits a bare `.wasm` with zero JS or `.d.ts` glue. Replacing 43 FPV sim exports and 7 WorldBuilder exports would require hand-maintained `blood_alloc`/`blood_free`, `(ptr, len)` marshaling, no slice returns (out-pointers or packed `u64`), `u32 >>> 0` / `BigInt` conversions, `__wasm_call_ctors()`, and typed-array view refreshes on `memory.grow`.
4. **No browser 3D stack:** Nothing replaces the 137k LOC Three.js / WebGL2 / WebAudio / Gamepad / HTML frontend.
5. **Platform & contributor friction:** Prebuilt toolchains cover macOS 15+ arm64, Linux x86-64-v3, and Linux arm64 (Windows experimental), adding CI and onboarding overhead vs. Rust/`wasm-pack`/Node.
6. **Determinism verification cost:** WorldBuilder enforces bit-exact native↔WASM BLAKE3 parity relying on `libm` and `serde_json::float_roundtrip`. Full cross-target transcendental determinism and JSON float round-tripping in Blood would need independent verification.

---

## Revisit Criteria

Consider Blood only for a **new, isolated compute sidecar** once all of these hold:

1. Blood reaches **1.0** (stable ABI/syntax, ownership-checker gaps closed).
2. Blood ships **WASM threads** (`+atomics,+bulk-memory`, `SharedArrayBuffer` worker pool).
3. An official **`wasm-bindgen`-style JS/TS binding generator** exists (strings, JSON, typed arrays, `.d.ts`), or the target module has a minimal scalar/buffer C-ABI.
4. `std.hash.blake3` is independently audited and `std.f64` cross-platform determinism is verified against `libm`.
