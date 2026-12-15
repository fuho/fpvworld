//! Frame-rate-independent 7-trick FPV freestyle recognizer and combo engine —
//! compiled into Rust/WASM and shared across Free Flight, Trickline, and Venue Lines.

use serde::Serialize;
use std::collections::BTreeMap;
use std::f64::consts::PI;

const FULL_TURN: f64 = PI * 2.0;
const HALF_TURN: f64 = PI * 0.78;
const CROSS_AXIS_LIMIT: f64 = 0.62 * FULL_TURN;
const REVERSAL_RATE: f64 = 1.2;
const POWER_LOOP_MIN_SPEED: f64 = 6.5;
const LOOP_RISE_M: f64 = 2.0;
const LOOP_RETURN_M: f64 = 1.5;

const SPLIT_S_WINDOW_S: f64 = 2.6;
const SPLIT_S_MIN_DROP_M: f64 = 2.8;

const DIVE_ENTER_VZ: f64 = -7.5;
const DIVE_MIN_DROP_M: f64 = 6.0;
const DIVE_RECOVER_VZ: f64 = -2.0;

const INVERTED_UP_Z: f64 = -0.50;
const INVERTED_MIN_ALT_M: f64 = 1.5;
const INVERTED_MIN_TIME_S: f64 = 0.75;

const PROX_MAX_OBSTACLE_M: f64 = 3.5;
const PROX_MAX_GROUND_M: f64 = 3.2;
const PROX_MIN_ALT_M: f64 = 0.35;
const PROX_MIN_SPEED: f64 = 7.5;
const PROX_MIN_TIME_S: f64 = 0.8;

const COMBO_WINDOW_S: f64 = 4.0;
const COMBO_MAX_MULT: u32 = 8;
const CALLOUT_DURATION_S: f64 = 2.6;

fn trick_meta(kind: &str) -> (&'static str, f64, &'static str) {
    match kind {
        "power_loop" => ("POWER LOOP", 220.0, "#5eead4"),
        "roll" => ("ROLL", 120.0, "#7dd3fc"),
        "flip" => ("FLIP", 150.0, "#a78bfa"),
        "split_s" => ("SPLIT-S", 260.0, "#fbbf24"),
        "dive_drop" => ("DIVE DROP", 160.0, "#fb923c"),
        "inverted_hang" => ("INVERTED HANG", 180.0, "#f472b6"),
        "proximity_skim" => ("PROXIMITY SKIM", 140.0, "#34d399"),
        _ => ("TRICK", 0.0, "#ffffff"),
    }
}

#[derive(Serialize, Clone)]
pub struct TrickEvent {
    #[serde(rename = "type")]
    pub kind: String,
    pub label: String,
    pub accent: String,
    pub points: f64,
    pub multiplier: u32,
    pub combo: u32,
    pub t: f64,
}

#[derive(Serialize)]
pub struct FreestyleState {
    pub score: f64,
    pub combo: u32,
    pub multiplier: u32,
    #[serde(rename = "bestCombo")]
    pub best_combo: u32,
    #[serde(rename = "comboRemaining")]
    pub combo_remaining: f64,
    pub counts: BTreeMap<String, u32>,
    #[serde(rename = "lastTrick")]
    pub last_trick: Option<TrickEvent>,
    #[serde(rename = "proximityProgress")]
    pub proximity_progress: f64,
}

#[derive(Serialize)]
pub struct FreestyleSummary {
    pub score: f64,
    pub counts: BTreeMap<String, u32>,
    #[serde(rename = "bestCombo")]
    pub best_combo: u32,
    #[serde(rename = "totalTricks")]
    pub total_tricks: u32,
}

#[derive(Clone, Copy)]
struct LoopArc {
    start: f64,
    peak: f64,
    speed: f64,
    inverted: bool,
}

pub fn compute_body_up_z(qx: f64, qy: f64, qz: f64, qw: f64) -> f64 {
    let len2 = qx * qx + qy * qy + qz * qz + qw * qw;
    if len2 < 1e-8 {
        return 1.0;
    }
    1.0 - (2.0 * (qx * qx + qy * qy)) / len2
}

fn frame_rates(
    previous: Option<[f64; 4]>,
    q: Option<[f64; 4]>,
    gyro: [f64; 3],
    dt: f64,
) -> (f64, f64) {
    let gyro_mag = (gyro[0] * gyro[0] + gyro[1] * gyro[1] + gyro[2] * gyro[2]).sqrt();
    let (a, b) = match (previous, q) {
        (Some(a), Some(b)) if gyro_mag * dt <= PI => (a, b),
        _ => return (gyro[0], gyro[1]),
    };
    let w = a[3] * b[3] + a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let x = a[3] * b[0] - a[0] * b[3] - a[1] * b[2] + a[2] * b[1];
    let y = a[3] * b[1] - a[1] * b[3] - a[2] * b[0] + a[0] * b[2];
    let z = a[3] * b[2] - a[2] * b[3] - a[0] * b[1] + a[1] * b[0];
    let n = (x * x + y * y + z * z).sqrt();
    if !(n + w).is_finite() {
        return (gyro[0], gyro[1]);
    }
    let scale = if n < 1e-10 {
        0.0
    } else {
        (if w < 0.0 { -2.0 } else { 2.0 }) * n.atan2(w.abs()) / (n * dt)
    };
    (x * scale, y * scale)
}

fn step_full_turn(
    mut accum: f64,
    mut cross: f64,
    rate: f64,
    other_rate: f64,
    dt: f64,
) -> (f64, f64, bool, bool) {
    let reversed = rate.abs() > REVERSAL_RATE && rate * accum < 0.0 && accum.abs() > 0.15;
    let settled = accum.abs() < 1.3 && rate.abs() < 0.25;
    if reversed || settled {
        accum = 0.0;
        cross = 0.0;
    }
    accum += rate * dt;
    if accum.abs() > 0.15 {
        cross += other_rate.abs() * dt;
    } else {
        cross = 0.0;
    }
    let mut completed = false;
    if accum.abs() >= FULL_TURN - 0.10 {
        completed = cross <= CROSS_AXIS_LIMIT;
        accum -= accum.signum() * FULL_TURN;
        cross = 0.0;
    }
    (accum, cross, completed, reversed || settled)
}

pub struct FreestyleEngine {
    roll_accum: f64,
    pitch_accum: f64,
    roll_cross: f64,
    pitch_cross: f64,
    arc: Option<LoopArc>,
    previous_orientation: Option<[f64; 4]>,

    split_s_armed: bool,
    split_s_time_s: f64,
    split_s_start_alt: f64,
    split_s_pitch_accum: f64,

    diving: bool,
    dive_start_alt: f64,

    inverted_time: f64,
    inverted_scored: bool,

    proximity_time: f64,
    skim_scored: bool,
    clear_time: f64,

    pub score: f64,
    pub combo: u32,
    pub best_combo: u32,
    last_trick_t: f64,
    last_trick: Option<TrickEvent>,
    counts: BTreeMap<String, u32>,
}

impl Default for FreestyleEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl FreestyleEngine {
    pub fn new() -> Self {
        let mut s = Self {
            roll_accum: 0.0,
            pitch_accum: 0.0,
            roll_cross: 0.0,
            pitch_cross: 0.0,
            arc: None,
            previous_orientation: None,
            split_s_armed: false,
            split_s_time_s: 0.0,
            split_s_start_alt: 0.0,
            split_s_pitch_accum: 0.0,
            diving: false,
            dive_start_alt: 0.0,
            inverted_time: 0.0,
            inverted_scored: false,
            proximity_time: 0.0,
            skim_scored: false,
            clear_time: 0.0,
            score: 0.0,
            combo: 0,
            best_combo: 0,
            last_trick_t: f64::NEG_INFINITY,
            last_trick: None,
            counts: BTreeMap::new(),
        };
        s.init_counts();
        s
    }

    fn init_counts(&mut self) {
        self.counts.clear();
        for k in [
            "power_loop",
            "roll",
            "flip",
            "split_s",
            "dive_drop",
            "inverted_hang",
            "proximity_skim",
        ] {
            self.counts.insert(k.to_string(), 0);
        }
    }

    fn multiplier_for(chain: u32) -> u32 {
        chain.clamp(1, COMBO_MAX_MULT)
    }

    fn clear_motion(&mut self) {
        self.roll_accum = 0.0;
        self.pitch_accum = 0.0;
        self.roll_cross = 0.0;
        self.pitch_cross = 0.0;
        self.previous_orientation = None;
        self.arc = None;
        self.split_s_armed = false;
        self.split_s_time_s = 0.0;
        self.split_s_pitch_accum = 0.0;
        self.diving = false;
        self.inverted_time = 0.0;
        self.inverted_scored = false;
        self.proximity_time = 0.0;
        self.clear_time = 0.0;
        self.skim_scored = false;
    }

    pub fn reset(&mut self) {
        self.clear_motion();
        self.score = 0.0;
        self.combo = 0;
        self.best_combo = 0;
        self.last_trick_t = f64::NEG_INFINITY;
        self.last_trick = None;
        self.init_counts();
    }

    fn land(&mut self, kind: &str, t_sec: f64) -> TrickEvent {
        let (label, base_points, accent) = trick_meta(kind);
        let in_window = (t_sec - self.last_trick_t) <= COMBO_WINDOW_S;
        self.combo = if in_window { self.combo + 1 } else { 1 };
        if self.combo > self.best_combo {
            self.best_combo = self.combo;
        }
        self.last_trick_t = t_sec;
        let multiplier = Self::multiplier_for(self.combo);
        let points = base_points * multiplier as f64;
        self.score += points;
        *self.counts.entry(kind.to_string()).or_insert(0) += 1;
        let ev = TrickEvent {
            kind: kind.to_string(),
            label: label.to_string(),
            accent: accent.to_string(),
            points,
            multiplier,
            combo: self.combo,
            t: t_sec,
        };
        self.last_trick = Some(ev.clone());
        ev
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update(
        &mut self,
        pos_z: f64,
        vel_x: f64,
        vel_y: f64,
        vel_z: f64,
        gyro_x: f64,
        gyro_y: f64,
        gyro_z: f64,
        has_quat: bool,
        qx: f64,
        qy: f64,
        qz: f64,
        qw: f64,
        agl: f64,
        obstacle_dist: f64,
        crashed: bool,
        armed: bool,
        on_ground: bool,
        dt: f64,
        now_ms: f64,
    ) -> Vec<TrickEvent> {
        let mut events = Vec::new();
        if !dt.is_finite() || dt <= 0.0 {
            return events;
        }
        let t_sec = now_ms / 1000.0;

        if self.combo > 0 && (t_sec - self.last_trick_t) > COMBO_WINDOW_S {
            self.combo = 0;
        }

        if crashed || !armed || on_ground {
            self.clear_motion();
            self.combo = 0;
            self.last_trick = None;
            self.last_trick_t = f64::NEG_INFINITY;
            return events;
        }

        let q = if has_quat { Some([qx, qy, qz, qw]) } else { None };
        let (pitch_rate, roll_rate) =
            frame_rates(self.previous_orientation, q, [gyro_x, gyro_y, gyro_z], dt);
        self.previous_orientation = q;

        let speed_xy = vel_x.hypot(vel_y);
        let up_z = if has_quat {
            compute_body_up_z(qx, qy, qz, qw)
        } else {
            1.0
        };

        // 1. Split-S
        if !self.split_s_armed {
            if up_z < -0.45
                && self.roll_accum.abs() >= HALF_TURN
                && self.roll_accum.abs() < FULL_TURN * 0.85
                && agl >= 3.0
            {
                self.split_s_armed = true;
                self.split_s_time_s = 0.0;
                self.split_s_start_alt = pos_z;
                self.split_s_pitch_accum = 0.0;
            }
        } else {
            self.split_s_time_s += dt;
            self.split_s_pitch_accum += pitch_rate * dt;
            if self.split_s_time_s > SPLIT_S_WINDOW_S || agl < 0.4 {
                self.split_s_armed = false;
                self.split_s_pitch_accum = 0.0;
            } else if up_z > 0.45
                && self.split_s_pitch_accum.abs() >= HALF_TURN
                && (self.split_s_start_alt - pos_z) >= SPLIT_S_MIN_DROP_M
            {
                events.push(self.land("split_s", t_sec));
                self.arc = None;
                self.diving = false;
                self.split_s_armed = false;
                self.split_s_pitch_accum = 0.0;
                self.roll_accum = 0.0;
                self.pitch_accum = 0.0;
                self.roll_cross = 0.0;
                self.pitch_cross = 0.0;
            }
        }

        // 2. Full 360° Roll
        let (ra, rc, r_done, _) =
            step_full_turn(self.roll_accum, self.roll_cross, roll_rate, pitch_rate, dt);
        self.roll_accum = ra;
        self.roll_cross = rc;
        if r_done {
            self.split_s_armed = false;
            self.pitch_cross = 0.0;
            events.push(self.land("roll", t_sec));
        }

        // 3. Full 360° Power Loop vs Flip
        let (pa, pc, p_done, p_restarted) =
            step_full_turn(self.pitch_accum, self.pitch_cross, pitch_rate, roll_rate, dt);
        if p_restarted {
            self.arc = None;
        }
        if self.arc.is_none() && pitch_rate.abs() >= 0.6 {
            self.arc = Some(LoopArc {
                start: pos_z,
                peak: pos_z,
                speed: 0.0,
                inverted: false,
            });
        }
        if let Some(arc) = self.arc.as_mut() {
            arc.peak = arc.peak.max(pos_z);
            arc.speed = arc.speed.max(speed_xy);
            arc.inverted |= up_z < -0.5;
        }
        self.pitch_accum = pa;
        self.pitch_cross = pc;
        if p_done {
            self.roll_cross = 0.0;
            let is_loop = self
                .arc
                .map(|a| {
                    a.inverted
                        && a.speed >= POWER_LOOP_MIN_SPEED
                        && a.peak - a.start >= LOOP_RISE_M
                        && a.peak - pos_z >= LOOP_RETURN_M
                })
                .unwrap_or(false);
            events.push(self.land(if is_loop { "power_loop" } else { "flip" }, t_sec));
            self.arc = None;
        } else if self.pitch_accum.abs() < 0.1 && pitch_rate.abs() < 0.6 {
            self.arc = None;
        }

        // 4. Dive Drop
        if !self.diving && vel_z <= DIVE_ENTER_VZ {
            self.diving = true;
            self.dive_start_alt = pos_z;
        } else if self.diving {
            let dropped = self.dive_start_alt - pos_z;
            if agl < 0.4 {
                self.diving = false;
            } else if vel_z >= DIVE_RECOVER_VZ {
                if dropped >= DIVE_MIN_DROP_M {
                    events.push(self.land("dive_drop", t_sec));
                }
                self.diving = false;
            }
        }

        // 5. Inverted Hang
        if up_z <= INVERTED_UP_Z && agl >= INVERTED_MIN_ALT_M {
            self.inverted_time += dt;
            if self.inverted_time >= INVERTED_MIN_TIME_S && !self.inverted_scored {
                events.push(self.land("inverted_hang", t_sec));
                self.inverted_scored = true;
            }
        } else {
            self.inverted_time = 0.0;
            if up_z > -0.25 {
                self.inverted_scored = false;
            }
        }

        // 6. Proximity Skim
        let moving = speed_xy >= PROX_MIN_SPEED && agl >= PROX_MIN_ALT_M;
        let near = moving && (agl <= PROX_MAX_GROUND_M || obstacle_dist <= PROX_MAX_OBSTACLE_M);
        if near {
            self.clear_time = 0.0;
            self.proximity_time += dt;
            if self.proximity_time >= PROX_MIN_TIME_S && !self.skim_scored {
                events.push(self.land("proximity_skim", t_sec));
                self.skim_scored = true;
            }
        } else {
            self.clear_time += dt;
            self.proximity_time = 0.0;
            if self.clear_time >= 0.3 {
                self.skim_scored = false;
            }
        }

        events
    }

    pub fn proximity_progress(&self) -> f64 {
        (self.proximity_time / PROX_MIN_TIME_S).min(1.0)
    }

    pub fn multiplier(&self) -> u32 {
        Self::multiplier_for(self.combo)
    }

    pub fn state(&self, now_ms: f64) -> FreestyleState {
        let t_sec = now_ms / 1000.0;
        let active_combo = if self.combo > 0 && (t_sec - self.last_trick_t) <= COMBO_WINDOW_S {
            self.combo
        } else {
            0
        };
        let active_callout = self
            .last_trick
            .as_ref()
            .filter(|ev| (t_sec - ev.t) <= CALLOUT_DURATION_S)
            .cloned();
        FreestyleState {
            score: self.score.round(),
            combo: active_combo,
            multiplier: Self::multiplier_for(active_combo),
            best_combo: self.best_combo,
            combo_remaining: if active_combo > 0 {
                (1.0 - (t_sec - self.last_trick_t) / COMBO_WINDOW_S).max(0.0)
            } else {
                0.0
            },
            counts: self.counts.clone(),
            last_trick: active_callout,
            proximity_progress: self.proximity_progress(),
        }
    }

    pub fn summary(&self) -> FreestyleSummary {
        let total: u32 = self.counts.values().sum();
        FreestyleSummary {
            score: self.score,
            counts: self.counts.clone(),
            best_combo: self.best_combo,
            total_tricks: total,
        }
    }
}
