# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.1] - 2026-06-06

### Fixed
- Stick containers now render as squares instead of circles
- WASM state serialization now correctly converts glam types (DVec3, DQuat) to JavaScript objects
- WASM initialization deprecation warning resolved
- Added null checks in UI update to prevent crashes
- Added gamepad connection event logging for debugging

## [0.1.0] - 2026-06-06

### Added
- Initial project structure (Rust/WASM + Three.js frontend)
- Rust physics core with swappable engine trait
- SimplePhysics engine (gravity + thrust)
- Drone config types (frame, motors, props, battery)
- Controller input types (Mode 2)
- Three preset drones: Micro Whoop (65mm), CineLog35 V2 (3.5"), Mini Freestyle (5")
- Frontend: Vite dev server, Three.js renderer, gamepad input, FPV/SPV cameras
- Stick position overlay UI
- Centralized physics constants
