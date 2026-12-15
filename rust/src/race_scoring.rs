//! Sub-frame ordered gate crossing, aperture geometry, turn-marker side checks,
//! and lap/split timing — compiled into Rust/WASM.

use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

const MARKER_PASS_RADIUS_M: f64 = 12.0;
const PLANE_EPS: f64 = 1e-5;
const MISSED_GATE_PENALTY_MS: f64 = 5000.0;

#[derive(Deserialize, Clone)]
pub struct GateDef {
    pub center: [f64; 3],
    #[serde(default)]
    pub yaw_rad: f64,
    #[serde(default)]
    pub pitch_rad: f64,
    #[serde(default)]
    pub roll_rad: f64,
    #[serde(default = "default_radius")]
    pub radius_m: f64,
    #[serde(default)]
    pub tube_radius_m: f64,
    #[serde(default)]
    pub r#type: Option<String>,
    #[serde(default)]
    pub side: Option<String>,
}

fn default_radius() -> f64 {
    1.5
}

fn is_turn_marker(gate: &GateDef) -> bool {
    matches!(gate.r#type.as_deref(), Some("flag") | Some("pylon"))
}

fn gate_shape(gate: &GateDef) -> &'static str {
    match gate.r#type.as_deref().unwrap_or("square") {
        "round" | "hoop" | "whoop_hoop" => "round",
        "tri" => "tri",
        "penta" => "penta",
        "hexa" => "hexa",
        "octa" => "octa",
        "flag" | "pylon" => "flag",
        _ => "square",
    }
}

pub fn gate_normal(gate: &GateDef) -> [f64; 3] {
    let yaw = if gate.yaw_rad.is_finite() { gate.yaw_rad } else { 0.0 };
    let pitch = if gate.pitch_rad.is_finite() { gate.pitch_rad } else { 0.0 };
    let cp = pitch.cos();
    [yaw.sin() * cp, yaw.cos() * cp, pitch.sin()]
}

fn inside_opening(gate: &GateDef, offset: [f64; 3]) -> bool {
    let yaw = gate.yaw_rad;
    let pitch = gate.pitch_rad;
    let roll = gate.roll_rad;
    let (sy, cy) = yaw.sin_cos();
    let (sp, cp) = pitch.sin_cos();
    let (sr, cr) = roll.sin_cos();

    let right = [cy * cr - sy * sp * sr, -sy * cr - cy * sp * sr, cp * sr];
    let up = [-cy * sr - sy * sp * cr, sy * sr - cy * sp * cr, cp * cr];

    let x = right[0] * offset[0] + right[1] * offset[1] + right[2] * offset[2];
    let y = up[0] * offset[0] + up[1] * offset[1] + up[2] * offset[2];
    let r = gate.radius_m;
    let tube = gate.tube_radius_m;

    match gate_shape(gate) {
        "square" => x.abs().max(y.abs()) <= r - tube,
        "round" => x.hypot(y) <= r - tube,
        shape => {
            let sides = match shape {
                "tri" => 3,
                "penta" => 5,
                "hexa" => 6,
                "octa" => 8,
                _ => return false,
            };
            let limit = r * (PI / sides as f64).cos() - tube;
            for i in 0..sides {
                let a = (2 * i + 1) as f64 * PI / sides as f64;
                if x * a.cos() + y * a.sin() > limit {
                    return false;
                }
            }
            true
        }
    }
}

#[inline]
fn plane_signed_distance(gate: &GateDef, axis: [f64; 3], p: [f64; 3]) -> f64 {
    let c = gate.center;
    (p[0] - c[0]) * axis[0] + (p[1] - c[1]) * axis[1] + (p[2] - c[2]) * axis[2]
}

#[derive(Clone, Copy)]
struct Hit {
    fraction: f64,
    correct: bool,
}

fn crossing(gate: &GateDef, axis: [f64; 3], prev: [f64; 3], cur: [f64; 3]) -> Option<Hit> {
    let d_prev = plane_signed_distance(gate, axis, prev);
    let d_cur = plane_signed_distance(gate, axis, cur);
    if !(d_prev < -PLANE_EPS && d_cur >= -PLANE_EPS) {
        return None;
    }
    let fraction = (d_prev / (d_prev - d_cur)).min(1.0);
    let offset = [
        prev[0] + (cur[0] - prev[0]) * fraction - gate.center[0],
        prev[1] + (cur[1] - prev[1]) * fraction - gate.center[1],
        prev[2] + (cur[2] - prev[2]) * fraction - gate.center[2],
    ];
    if !is_turn_marker(gate) {
        return if inside_opening(gate, offset) {
            Some(Hit { fraction, correct: true })
        } else {
            None
        };
    }
    let [x, y, z] = offset;
    let axial = x * axis[0] + y * axis[1] + z * axis[2];
    if x * x + y * y + z * z - axial * axial > MARKER_PASS_RADIUS_M * MARKER_PASS_RADIUS_M {
        return None;
    }
    let left = [-gate.yaw_rad.cos(), gate.yaw_rad.sin(), 0.0];
    let lateral = x * left[0] + y * left[1] + z * left[2];
    let is_right = gate
        .side
        .as_deref()
        .map(|s| s.eq_ignore_ascii_case("right"))
        .unwrap_or(false);
    let correct = if is_right { lateral > 0.0 } else { lateral < 0.0 };
    Some(Hit { fraction, correct })
}

#[derive(Serialize)]
pub struct GateCrossing {
    pub index: usize,
    pub fraction: f64,
    pub ms: f64,
}

#[derive(Serialize)]
pub struct RaceUpdateEvent {
    #[serde(rename = "passedGate")]
    pub passed_gate: Option<usize>,
    #[serde(rename = "lapCompleted")]
    pub lap_completed: bool,
    #[serde(rename = "lapMs")]
    pub lap_ms: Option<f64>,
    #[serde(rename = "isBest")]
    pub is_best: bool,
    #[serde(rename = "wrongSide")]
    pub wrong_side: bool,
    #[serde(rename = "missedGates")]
    pub missed_gates: usize,
    #[serde(rename = "gateCredits")]
    pub gate_credits: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "rawMs")]
    pub raw_ms: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "timePenaltyMs")]
    pub time_penalty_ms: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crossings: Option<Vec<GateCrossing>>,
}

#[derive(Serialize)]
pub struct RaceStateSnapshot {
    #[serde(rename = "nextGate")]
    pub next_gate: usize,
    #[serde(rename = "lapStartMs")]
    pub lap_start_ms: Option<f64>,
    pub splits: Vec<f64>,
    #[serde(rename = "lastLapMs")]
    pub last_lap_ms: Option<f64>,
    #[serde(rename = "lastSplits")]
    pub last_splits: Vec<f64>,
    #[serde(rename = "bestLapMs")]
    pub best_lap_ms: Option<f64>,
    #[serde(rename = "lapCount")]
    pub lap_count: usize,
    #[serde(rename = "rawTotalMs")]
    pub raw_total_ms: f64,
    #[serde(rename = "missedGates")]
    pub missed_gates: usize,
    #[serde(rename = "timePenaltyMs")]
    pub time_penalty_ms: f64,
    #[serde(rename = "practiceReason")]
    pub practice_reason: Option<String>,
    #[serde(rename = "dnfReason")]
    pub dnf_reason: Option<String>,
}

pub struct RaceEngine {
    gates: Vec<GateDef>,
    axes: Vec<[f64; 3]>,
    separate_start: bool,
    pub next_gate: usize,
    pub lap_start_ms: Option<f64>,
    pub splits: Vec<f64>,
    pub last_lap_ms: Option<f64>,
    pub last_splits: Vec<f64>,
    pub best_lap_ms: Option<f64>,
    pub lap_count: usize,
    pub raw_total_ms: f64,
    pub missed_gates: usize,
    pub time_penalty_ms: f64,
    pub practice_reason: Option<String>,
    pub dnf_reason: Option<String>,
    prev_pos: Option<[f64; 3]>,
    prev_ms: Option<f64>,
}

impl RaceEngine {
    pub fn new(gates: Vec<GateDef>, best_lap_ms: Option<f64>, separate_start: bool) -> Self {
        let axes = gates.iter().map(gate_normal).collect();
        Self {
            gates,
            axes,
            separate_start,
            next_gate: 0,
            lap_start_ms: None,
            splits: Vec::new(),
            last_lap_ms: None,
            last_splits: Vec::new(),
            best_lap_ms: best_lap_ms.filter(|&v| v > 0.0),
            lap_count: 0,
            raw_total_ms: 0.0,
            missed_gates: 0,
            time_penalty_ms: 0.0,
            practice_reason: None,
            dnf_reason: None,
            prev_pos: None,
            prev_ms: None,
        }
    }

    pub fn set_gates(&mut self, gates: Vec<GateDef>, separate_start: bool) {
        self.separate_start = separate_start;
        self.axes = gates.iter().map(gate_normal).collect();
        self.gates = gates;
        self.reset();
    }

    pub fn reset(&mut self) {
        self.next_gate = 0;
        self.lap_start_ms = None;
        self.splits.clear();
        self.last_lap_ms = None;
        self.last_splits.clear();
        self.lap_count = 0;
        self.raw_total_ms = 0.0;
        self.missed_gates = 0;
        self.time_penalty_ms = 0.0;
        self.practice_reason = None;
        self.dnf_reason = None;
        self.break_segment();
    }

    pub fn break_segment(&mut self) {
        self.prev_pos = None;
        self.prev_ms = None;
    }

    pub fn mark_practice(&mut self, reason: String) {
        if self.practice_reason.is_none() {
            self.practice_reason = Some(reason);
        }
    }

    pub fn set_best_lap_ms(&mut self, ms: Option<f64>) {
        self.best_lap_ms = ms.filter(|&v| v > 0.0);
    }

    pub fn dnf(&mut self) -> &'static str {
        self.dnf_reason = Some("DNF — crashed".to_string());
        self.lap_start_ms = None;
        "DNF — crashed"
    }

    pub fn advance_to_finish(&mut self) -> usize {
        if self.gates.is_empty() || self.lap_start_ms.is_none() {
            return 0;
        }
        let last = self.gates.len() - 1;
        if self.next_gate >= last {
            return 0;
        }
        let skipped = last - self.next_gate;
        self.next_gate = last;
        skipped
    }

    pub fn update(&mut self, pos: [f64; 3], now_ms: f64, plus_5s: bool) -> RaceUpdateEvent {
        let mut event = RaceUpdateEvent {
            passed_gate: None,
            lap_completed: false,
            lap_ms: None,
            is_best: false,
            wrong_side: false,
            missed_gates: 0,
            gate_credits: 0,
            started: None,
            raw_ms: None,
            time_penalty_ms: None,
            crossings: None,
        };
        if self.dnf_reason.is_some() || self.gates.is_empty() {
            return event;
        }
        let (prev, prev_ms) = match (self.prev_pos, self.prev_ms) {
            (Some(p), Some(t)) => (p, t),
            _ => {
                self.prev_pos = Some(pos);
                self.prev_ms = Some(now_ms);
                return event;
            }
        };
        self.prev_pos = Some(pos);
        self.prev_ms = Some(now_ms);

        let n = self.gates.len();
        let last = n - 1;
        let finish = if plus_5s {
            crossing(&self.gates[last], self.axes[last], prev, pos)
        } else {
            None
        };

        let mut credits = 0usize;
        let mut after = -1.0f64;
        while credits < n {
            let mut hit = crossing(&self.gates[self.next_gate], self.axes[self.next_gate], prev, pos);
            if let Some(h) = hit {
                if h.fraction <= after {
                    hit = None;
                }
            }
            if let Some(h) = hit {
                if !h.correct {
                    event.wrong_side = true;
                }
            }
            if self.lap_start_ms.is_some() && self.next_gate < last {
                if let Some(fh) = finish {
                    if fh.correct && fh.fraction > after {
                        let hit_earlier = hit.map(|h| h.correct && h.fraction <= fh.fraction).unwrap_or(false);
                        if !hit_earlier {
                            event.missed_gates = self.advance_to_finish();
                            hit = Some(fh);
                        }
                    }
                }
            }
            let h = match hit {
                Some(h) if h.correct => h,
                _ => break,
            };

            let passed = self.next_gate;
            after = h.fraction;
            // Match JS Math.round (half toward +Infinity), e.g. -0.5 -> 0.
            let at = (prev_ms + (now_ms - prev_ms) * after + 0.5).floor();
            event
                .crossings
                .get_or_insert_with(Vec::new)
                .push(GateCrossing {
                    index: passed,
                    fraction: after,
                    ms: at,
                });
            event.passed_gate = Some(passed);
            credits += 1;

            if passed == 0 && self.lap_start_ms.is_none() {
                event.started = Some(true);
                self.lap_start_ms = Some(at);
                self.splits.clear();
                self.next_gate = if n > 1 { 1 } else { 0 };
                if n == 1 {
                    break;
                }
                continue;
            }

            let lap_start = match self.lap_start_ms {
                Some(s) => s,
                None => break,
            };

            self.splits.push(at - lap_start);

            if passed == last {
                let raw_ms = at - lap_start;
                let penalty_ms = event.missed_gates as f64 * MISSED_GATE_PENALTY_MS;
                let lap_ms = raw_ms + penalty_ms;
                event.raw_ms = Some(raw_ms);
                event.time_penalty_ms = Some(penalty_ms);
                self.raw_total_ms += raw_ms;
                self.missed_gates += event.missed_gates;
                self.time_penalty_ms += penalty_ms;
                self.last_lap_ms = Some(lap_ms);
                self.last_splits = if event.missed_gates > 0 {
                    Vec::new()
                } else {
                    self.splits.clone()
                };
                self.lap_count += 1;
                event.lap_completed = true;
                event.lap_ms = Some(lap_ms);

                if self.practice_reason.is_none()
                    && lap_ms > 0.0
                    && self.best_lap_ms.map(|b| lap_ms < b).unwrap_or(true)
                {
                    self.best_lap_ms = Some(lap_ms);
                    event.is_best = true;
                }

                if self.separate_start {
                    self.lap_start_ms = None;
                    self.splits.clear();
                    self.next_gate = 0;
                    break;
                }
                self.lap_start_ms = Some(at);
                self.splits.clear();
                self.next_gate = if n > 1 { 1 } else { 0 };
                break;
            } else {
                self.next_gate = passed + 1;
            }
        }
        event.gate_credits = credits;
        event
    }

    pub fn state(&self) -> RaceStateSnapshot {
        RaceStateSnapshot {
            next_gate: self.next_gate,
            lap_start_ms: self.lap_start_ms,
            splits: self.splits.clone(),
            last_lap_ms: self.last_lap_ms,
            last_splits: self.last_splits.clone(),
            best_lap_ms: self.best_lap_ms,
            lap_count: self.lap_count,
            raw_total_ms: self.raw_total_ms,
            missed_gates: self.missed_gates,
            time_penalty_ms: self.time_penalty_ms,
            practice_reason: self.practice_reason.clone(),
            dnf_reason: self.dnf_reason.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sub_frame_crossing_is_rate_independent() {
        let gates = vec![
            GateDef {
                center: [0.0, 0.0, 3.0],
                yaw_rad: 0.0,
                pitch_rad: 0.0,
                roll_rad: 0.0,
                radius_m: 2.0,
                tube_radius_m: 0.1,
                r#type: None,
                side: None,
            },
            GateDef {
                center: [0.0, 11.0, 3.0],
                yaw_rad: 0.0,
                pitch_rad: 0.0,
                roll_rad: 0.0,
                radius_m: 2.0,
                tube_radius_m: 0.1,
                r#type: None,
                side: None,
            },
        ];
        for hz in [20, 60, 144] {
            let mut tracker = RaceEngine::new(gates.clone(), None, true);
            let mut lap_ms = None;
            let dt_ms = 1000.0 / hz as f64;
            for step in 0..100 {
                let t_ms = step as f64 * dt_ms;
                let y = -1.0 + 23.0 * (t_ms / 1000.0);
                let ev = tracker.update([0.0, y, 3.0], t_ms, false);
                if ev.lap_completed {
                    lap_ms = ev.lap_ms;
                    break;
                }
            }
            assert_eq!(lap_ms, Some(479.0), "hz={}", hz);
        }
    }
}
