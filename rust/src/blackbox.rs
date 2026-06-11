//! Betaflight-compatible blackbox recorder.
//!
//! Records one frame per FC loop while armed and exports a .bbl byte stream
//! that Betaflight Blackbox Explorer / blackbox_decode / PIDtoolbox accept.
//! Frames alternate I (intra, absolute values) and P (inter, predicted)
//! exactly like a real log with `I interval:2` — the Explorer's stats code
//! requires at least one P frame to exist (it reads stats.frame.P
//! unconditionally), so an I-only log renders a black canvas.
//!
//! Encodings kept deliberately simple and declared in the header:
//! I frames use zero predictors with plain signed/unsigned variable-byte;
//! P frames use predictor INC for loopIteration (null encoding),
//! straight-line for time, and previous-value for everything else, all
//! signed-VB residuals — the standard predictors every parser implements.
//!
//! Axis order/signs follow BF: 0=roll (right+), 1=pitch (nose up+),
//! 2=yaw (right+). Units: gyro/setpoint deg/s, PID terms in BF pid units
//! (mix x1000), vbat 0.01 V, amperage 0.01 A, motors 0..2047, rcCommand
//! sticks x500 (throttle 1000..2000). Motor RPM rides in debug[0..3].

use crate::drone::DroneConfig;
use crate::rates::{RateConfig, RateCurve};

/// One FC loop worth of data, in engine-native units (converted at export).
#[derive(Debug, Clone, Copy, Default)]
pub struct BbFrame {
    pub time_s: f64,
    /// roll, pitch, yaw in BF order/signs, deg/s.
    pub gyro: [f64; 3],
    pub setpoint: [f64; 3],
    /// Smoothed sticks: roll, pitch, yaw in -1..1 (BF signs), throttle 0..1.
    pub rc: [f64; 4],
    pub throttle: f64,
    /// PID terms per axis in motor-mix units.
    pub axis_p: [f64; 3],
    pub axis_i: [f64; 3],
    pub axis_d: [f64; 3],
    pub axis_f: [f64; 3],
    /// Motor duties post-mixer, 0..1.
    pub motor: [f64; 4],
    pub rpm: [f64; 4],
    pub vbat_v: f64,
    pub amperage_a: f64,
}

/// Field layout shared by the header and both frame writers.
/// (name, unsigned) — unsigned fields use UVB in I frames.
const FIELDS: [(&str, bool); 35] = [
    ("loopIteration", true),
    ("time", true),
    ("axisP[0]", false),
    ("axisP[1]", false),
    ("axisP[2]", false),
    ("axisI[0]", false),
    ("axisI[1]", false),
    ("axisI[2]", false),
    ("axisD[0]", false),
    ("axisD[1]", false),
    ("axisD[2]", false),
    ("axisF[0]", false),
    ("axisF[1]", false),
    ("axisF[2]", false),
    ("rcCommand[0]", false),
    ("rcCommand[1]", false),
    ("rcCommand[2]", false),
    ("rcCommand[3]", true),
    ("setpoint[0]", false),
    ("setpoint[1]", false),
    ("setpoint[2]", false),
    ("setpoint[3]", true),
    ("vbatLatest", true),
    ("amperageLatest", false),
    ("gyroADC[0]", false),
    ("gyroADC[1]", false),
    ("gyroADC[2]", false),
    ("motor[0]", true),
    ("motor[1]", true),
    ("motor[2]", true),
    ("motor[3]", true),
    ("debug[0]", false),
    ("debug[1]", false),
    ("debug[2]", false),
    ("debug[3]", false),
];

const N_FIELDS: usize = FIELDS.len();

/// ~6 minutes at 1 kHz; recording stops (flagged) when full.
const MAX_FRAMES: usize = 360_000;

#[derive(Debug, Default)]
pub struct Blackbox {
    frames: Vec<BbFrame>,
    recording: bool,
    truncated: bool,
    time_s: f64,
}

impl Blackbox {
    pub fn new() -> Self {
        Self::default()
    }

    /// Start a fresh session (called on arm).
    pub fn start(&mut self) {
        self.frames.clear();
        self.recording = true;
        self.truncated = false;
        self.time_s = 0.0;
    }

    /// End the session, keeping the frames for export (called on disarm).
    pub fn stop(&mut self) {
        self.recording = false;
    }

    pub fn is_recording(&self) -> bool {
        self.recording
    }

    pub fn frame_count(&self) -> usize {
        self.frames.len()
    }

    pub fn push(&mut self, mut frame: BbFrame, dt: f64) {
        if !self.recording {
            return;
        }
        if self.frames.len() >= MAX_FRAMES {
            self.truncated = true;
            return;
        }
        frame.time_s = self.time_s;
        self.time_s += dt;
        self.frames.push(frame);
    }

    /// Serialize the recorded session as a .bbl byte stream.
    pub fn export(&self, config: &DroneConfig, looptime_us: u32) -> Vec<u8> {
        let mut out = Vec::with_capacity(4096 + self.frames.len() * 40);
        self.write_header(&mut out, config, looptime_us);

        // History mirrors the Explorer's parser: after an I frame both
        // history slots point at it; each P frame then shifts them.
        let mut prev = [0i64; N_FIELDS];
        let mut prev2 = [0i64; N_FIELDS];
        for (i, f) in self.frames.iter().enumerate() {
            let q = quantize(i as u32, f);
            if i % 2 == 0 {
                write_iframe(&mut out, &q);
                prev = q;
                prev2 = q;
            } else {
                write_pframe(&mut out, &q, &prev, &prev2);
                prev2 = prev;
                prev = q;
            }
        }
        out.extend_from_slice(b"E\xffEnd of log\x00");
        out
    }

    fn write_header(&self, out: &mut Vec<u8>, config: &DroneConfig, looptime_us: u32) {
        let names: Vec<&str> = FIELDS.iter().map(|(n, _)| *n).collect();
        let i_signed: Vec<&str> = FIELDS.iter().map(|(_, u)| if *u { "0" } else { "1" }).collect();
        let i_encoding: Vec<&str> = FIELDS.iter().map(|(_, u)| if *u { "1" } else { "0" }).collect();
        let i_predictor = vec!["0"; N_FIELDS].join(",");
        // P: loopIteration INC/null, time straight-line/SVB, rest previous/SVB.
        let mut p_predictor = vec!["1"; N_FIELDS];
        p_predictor[0] = "6";
        p_predictor[1] = "2";
        let mut p_encoding = vec!["0"; N_FIELDS];
        p_encoding[0] = "9";

        let fc = &config.fc;
        // BF header units: rc_rates and rates are value/10 for Actual rates
        // (center 70 -> 7), value*100 for the classic curve; expo always *100.
        let rate_triple = |f: fn(&RateConfig) -> f64| {
            format!(
                "{:.0},{:.0},{:.0}",
                f(&fc.rates.roll),
                f(&fc.rates.pitch),
                f(&fc.rates.yaw)
            )
        };
        let (rates_type, rc_rates, rates, rc_expo) = match fc.rates.roll.curve {
            RateCurve::Actual => (
                3,
                rate_triple(|r| r.center_sensitivity / 10.0),
                rate_triple(|r| r.max_rate / 10.0),
                rate_triple(|r| r.expo * 100.0),
            ),
            RateCurve::Betaflight => (
                0,
                rate_triple(|r| r.rc_rate * 100.0),
                rate_triple(|r| r.super_rate * 100.0),
                rate_triple(|r| r.expo * 100.0),
            ),
        };
        let pid_triple = |p: &crate::pid::PidConfig| {
            format!("{:.0},{:.0},{:.0}", p.p, p.i, p.d)
        };

        let mut h = String::new();
        h.push_str("H Product:Blackbox flight data recorder by Nicholas Sherlock\n");
        h.push_str("H Data version:2\n");
        h.push_str("H I interval:2\n");
        h.push_str("H P interval:1/1\n");
        h.push_str(&format!("H Field I name:{}\n", names.join(",")));
        h.push_str(&format!("H Field I signed:{}\n", i_signed.join(",")));
        h.push_str(&format!("H Field I predictor:{i_predictor}\n"));
        h.push_str(&format!("H Field I encoding:{}\n", i_encoding.join(",")));
        h.push_str(&format!("H Field P predictor:{}\n", p_predictor.join(",")));
        h.push_str(&format!("H Field P encoding:{}\n", p_encoding.join(",")));
        h.push_str("H Firmware type:Cleanflight\n");
        h.push_str("H Firmware revision:Betaflight 4.3.0 (FPVSIM) SIM\n");
        h.push_str("H Firmware date:Jan  1 2026 00:00:00\n");
        h.push_str("H Board information:FPVSIM\n");
        h.push_str("H Log start datetime:0000-01-01T00:00:00.000+00:00\n");
        h.push_str(&format!("H Craft name:{}\n", config.name));
        h.push_str(&format!("H looptime:{looptime_us}\n"));
        h.push_str("H gyro_sync_denom:1\n");
        h.push_str("H pid_process_denom:1\n");
        h.push_str("H acc_1G:2048\n");
        h.push_str("H gyro_scale:0x3f800000\n");
        h.push_str("H minthrottle:1000\n");
        h.push_str("H maxthrottle:2000\n");
        h.push_str("H motorOutput:0,2047\n");
        h.push_str("H debug_mode:0\n");
        h.push_str("H features:0\n");
        h.push_str("H fields_disabled_mask:0\n");
        h.push_str("H motor_poles:12\n");
        h.push_str("H vbat_scale:110\n");
        h.push_str("H vbatcellvoltage:330,350,430\n");
        h.push_str(&format!(
            "H vbatref:{}\n",
            (config.battery.cell_count.max(1) * 420)
        ));
        h.push_str("H currentSensor:0,400\n");
        h.push_str("H thr_mid:50\n");
        h.push_str("H thr_expo:0\n");
        h.push_str("H deadband:0\n");
        h.push_str("H yaw_deadband:0\n");
        h.push_str(&format!("H rates_type:{rates_type}\n"));
        h.push_str(&format!("H rc_rates:{rc_rates}\n"));
        h.push_str(&format!("H rc_expo:{rc_expo}\n"));
        h.push_str(&format!("H rates:{rates}\n"));
        h.push_str("H rate_limits:1998,1998,1998\n");
        h.push_str(&format!("H rollPID:{}\n", pid_triple(&fc.pid.roll)));
        h.push_str(&format!("H pitchPID:{}\n", pid_triple(&fc.pid.pitch)));
        h.push_str(&format!("H yawPID:{}\n", pid_triple(&fc.pid.yaw)));
        h.push_str(&format!(
            "H ff_weight:{:.0},{:.0},{:.0}\n",
            fc.pid.roll.ff, fc.pid.pitch.ff, fc.pid.yaw.ff
        ));
        h.push_str(&format!(
            "H levelPID:{:.0},0,0\n",
            fc.level_strength * 10.0
        ));
        if self.truncated {
            h.push_str("H Sim note:log truncated at frame cap\n");
        }
        out.extend_from_slice(h.as_bytes());
    }
}

/// Convert a frame to the integer field values, in FIELDS order.
fn quantize(iteration: u32, f: &BbFrame) -> [i64; N_FIELDS] {
    let mut q = [0i64; N_FIELDS];
    let mut i = 0;
    let mut put = |v: f64| {
        q[i] = v.round() as i64;
        i += 1;
    };
    put(iteration as f64);
    put(f.time_s * 1e6);
    for v in f.axis_p {
        put(v * 1000.0);
    }
    for v in f.axis_i {
        put(v * 1000.0);
    }
    for v in f.axis_d {
        put(v * 1000.0);
    }
    for v in f.axis_f {
        put(v * 1000.0);
    }
    for v in &f.rc[..3] {
        put(v * 500.0);
    }
    put(1000.0 + f.rc[3].clamp(0.0, 1.0) * 1000.0);
    for v in f.setpoint {
        put(v);
    }
    put(f.throttle.clamp(0.0, 1.0) * 1000.0);
    put((f.vbat_v * 100.0).max(0.0));
    put(f.amperage_a * 100.0);
    for v in f.gyro {
        put(v);
    }
    for v in f.motor {
        put(v.clamp(0.0, 1.0) * 2047.0);
    }
    for v in f.rpm {
        put(v);
    }
    q
}

fn write_iframe(out: &mut Vec<u8>, q: &[i64; N_FIELDS]) {
    out.push(b'I');
    for (i, (_, unsigned)) in FIELDS.iter().enumerate() {
        if *unsigned {
            write_uvb(out, q[i] as u32);
        } else {
            write_svb(out, q[i] as i32);
        }
    }
}

fn write_pframe(out: &mut Vec<u8>, q: &[i64; N_FIELDS], prev: &[i64; N_FIELDS], prev2: &[i64; N_FIELDS]) {
    out.push(b'P');
    // Field 0 (loopIteration): predictor INC, null encoding - no bytes.
    // Field 1 (time): straight-line predictor.
    write_svb(out, (q[1] - (2 * prev[1] - prev2[1])) as i32);
    for i in 2..N_FIELDS {
        write_svb(out, (q[i] - prev[i]) as i32);
    }
}

/// Unsigned variable-byte: 7 bits per byte, high bit = continuation.
fn write_uvb(out: &mut Vec<u8>, mut v: u32) {
    loop {
        let b = (v & 0x7f) as u8;
        v >>= 7;
        if v != 0 {
            out.push(b | 0x80);
        } else {
            out.push(b);
            break;
        }
    }
}

/// Signed variable-byte: zigzag then unsigned VB.
fn write_svb(out: &mut Vec<u8>, v: i32) {
    write_uvb(out, ((v << 1) ^ (v >> 31)) as u32);
}

/// Per-frame replay data in physical units, decoded from a .bbl produced by
/// `export`. Only the fields the /audiolab sound-replay rig needs.
#[derive(Debug, Default, serde::Serialize)]
pub struct ReplayLog {
    pub craft_name: String,
    pub looptime_us: u32,
    pub time_s: Vec<f64>,
    /// Per-motor RPM (logged in debug[0..3]).
    pub rpm: [Vec<f64>; 4],
    /// Per-motor duty 0..1 (motor[0..3] / 2047).
    pub duty: [Vec<f64>; 4],
    /// Mixer throttle 0..1 (setpoint[3] / 1000).
    pub throttle: Vec<f64>,
    pub vbat_v: Vec<f64>,
}

/// Decode a .bbl produced by `export` for audio replay. Mirrors the
/// Explorer's parser; returns None on malformed input instead of panicking
/// (this feeds user uploads in the lab). The unit tests keep their own
/// independent decoder so export verification stays separate from this code.
pub fn decode_replay(bytes: &[u8]) -> Option<ReplayLog> {
    fn uvb(buf: &[u8], pos: &mut usize) -> Option<u32> {
        let mut v: u32 = 0;
        let mut shift = 0u32;
        loop {
            let b = *buf.get(*pos)?;
            *pos += 1;
            v |= ((b & 0x7f) as u32).checked_shl(shift)?;
            if b & 0x80 == 0 {
                return Some(v);
            }
            shift += 7;
            if shift > 28 {
                return None;
            }
        }
    }
    fn svb(buf: &[u8], pos: &mut usize) -> Option<i32> {
        let u = uvb(buf, pos)?;
        Some(((u >> 1) as i32) ^ -((u & 1) as i32))
    }
    let idx = |name: &str| FIELDS.iter().position(|(n, _)| *n == name).unwrap();
    let (i_time, i_thr, i_vbat, i_motor, i_rpm) = (
        idx("time"),
        idx("setpoint[3]"),
        idx("vbatLatest"),
        idx("motor[0]"),
        idx("debug[0]"),
    );

    let mut log = ReplayLog::default();
    let mut pos = 0;
    while bytes.get(pos) == Some(&b'H') {
        let end = bytes[pos..].iter().position(|&b| b == b'\n')? + pos;
        let line = std::str::from_utf8(&bytes[pos..end]).ok()?;
        if let Some(v) = line.strip_prefix("H Craft name:") {
            log.craft_name = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("H looptime:") {
            log.looptime_us = v.trim().parse().unwrap_or(0);
        }
        pos = end + 1;
    }

    let (mut prev, mut prev2) = ([0i64; N_FIELDS], [0i64; N_FIELDS]);
    loop {
        let mut q = [0i64; N_FIELDS];
        match *bytes.get(pos)? {
            b'I' => {
                pos += 1;
                for (i, (_, unsigned)) in FIELDS.iter().enumerate() {
                    q[i] = if *unsigned {
                        uvb(bytes, &mut pos)? as i64
                    } else {
                        svb(bytes, &mut pos)? as i64
                    };
                }
                prev = q;
                prev2 = q;
            }
            b'P' => {
                pos += 1;
                q[0] = prev[0] + 1;
                q[1] = svb(bytes, &mut pos)? as i64 + 2 * prev[1] - prev2[1];
                for i in 2..N_FIELDS {
                    q[i] = svb(bytes, &mut pos)? as i64 + prev[i];
                }
                prev2 = prev;
                prev = q;
            }
            b'E' => break,
            _ => return None,
        }
        log.time_s.push(q[i_time] as f64 / 1e6);
        log.throttle.push(q[i_thr] as f64 / 1000.0);
        log.vbat_v.push(q[i_vbat] as f64 / 100.0);
        for m in 0..4 {
            log.duty[m].push(q[i_motor + m] as f64 / 2047.0);
            log.rpm[m].push(q[i_rpm + m] as f64);
        }
    }
    if log.time_s.is_empty() {
        return None;
    }
    Some(log)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::presets::micro_whoop::create_micro_whoop_config;

    fn read_uvb(buf: &[u8], pos: &mut usize) -> u32 {
        let mut v: u32 = 0;
        let mut shift = 0;
        loop {
            let b = buf[*pos];
            *pos += 1;
            v |= ((b & 0x7f) as u32) << shift;
            if b & 0x80 == 0 {
                return v;
            }
            shift += 7;
        }
    }

    fn read_svb(buf: &[u8], pos: &mut usize) -> i32 {
        let u = read_uvb(buf, pos);
        ((u >> 1) as i32) ^ -((u & 1) as i32)
    }

    fn test_frame(i: usize) -> BbFrame {
        BbFrame {
            gyro: [100.0 + i as f64, -50.0, 25.0],
            setpoint: [120.0, -40.0, 20.0],
            rc: [0.5, -0.25, 0.1, 0.65],
            throttle: 0.65,
            axis_p: [0.01, 0.02, -0.03],
            vbat_v: 4.05,
            amperage_a: 2.5,
            motor: [0.5, 0.6, 0.7, 0.8],
            rpm: [20000.0 + 10.0 * i as f64, 21000.0, 22000.0, 23000.0],
            ..Default::default()
        }
    }

    /// Decode the data section like the Explorer would, returning rows.
    fn decode(bytes: &[u8]) -> Vec<[i64; N_FIELDS]> {
        let mut pos = 0;
        // Skip header lines.
        while bytes[pos] == b'H' {
            pos = bytes.iter().skip(pos).position(|&b| b == b'\n').unwrap() + pos + 1;
        }
        let mut rows: Vec<[i64; N_FIELDS]> = Vec::new();
        let (mut prev, mut prev2) = ([0i64; N_FIELDS], [0i64; N_FIELDS]);
        loop {
            match bytes[pos] {
                b'I' => {
                    pos += 1;
                    let mut q = [0i64; N_FIELDS];
                    for (i, (_, unsigned)) in FIELDS.iter().enumerate() {
                        q[i] = if *unsigned {
                            read_uvb(bytes, &mut pos) as i64
                        } else {
                            read_svb(bytes, &mut pos) as i64
                        };
                    }
                    prev = q;
                    prev2 = q;
                    rows.push(q);
                }
                b'P' => {
                    pos += 1;
                    let mut q = [0i64; N_FIELDS];
                    q[0] = prev[0] + 1; // INC predictor, null encoding
                    q[1] = read_svb(bytes, &mut pos) as i64 + 2 * prev[1] - prev2[1];
                    for i in 2..N_FIELDS {
                        q[i] = read_svb(bytes, &mut pos) as i64 + prev[i];
                    }
                    prev2 = prev;
                    prev = q;
                    rows.push(q);
                }
                b'E' => break,
                other => panic!("unexpected frame byte {other} at {pos}"),
            }
        }
        rows
    }

    #[test]
    fn test_vb_roundtrip() {
        let mut buf = Vec::new();
        let values = [0i32, 1, -1, 63, -64, 300, -670, 1_000_000, i32::MIN / 2];
        for v in values {
            write_svb(&mut buf, v);
        }
        let mut pos = 0;
        for v in values {
            assert_eq!(read_svb(&buf, &mut pos), v);
        }
        assert_eq!(pos, buf.len());
    }

    #[test]
    fn test_export_decodes_back_exactly() {
        let mut bb = Blackbox::new();
        bb.start();
        for i in 0..11 {
            bb.push(test_frame(i), 0.001);
        }
        bb.stop();

        let bytes = bb.export(&create_micro_whoop_config(), 1000);
        let header_end = bytes
            .windows(2)
            .position(|w| w[0] == b'\n' && (w[1] == b'I'))
            .unwrap()
            + 1;
        let header = std::str::from_utf8(&bytes[..header_end]).unwrap();
        assert!(header.contains("H Field I name:loopIteration,time,axisP[0]"));
        assert!(header.contains("H Field P predictor:6,2,1"));
        assert!(header.contains("H I interval:2"));
        assert!(header.contains("H rates_type:3"));
        assert!(header.contains("H rollPID:62,123,9"));
        for line in header.trim_end().lines() {
            assert!(line.starts_with("H "), "bad header line: {line}");
        }

        // I and P frames alternate.
        let markers: Vec<u8> = {
            let mut m = Vec::new();
            let mut pos = header_end;
            // crude scan: decode() validates layout; just check first two markers
            m.push(bytes[pos]);
            pos += 1;
            while bytes[pos] != b'P' && bytes[pos] != b'I' && bytes[pos] != b'E' {
                pos += 1;
            }
            m.push(bytes[pos]);
            m
        };
        assert_eq!(markers[0], b'I');

        // Full decode must reproduce every quantized value.
        let rows = decode(&bytes[header_end..]);
        assert_eq!(rows.len(), 11);
        for (i, row) in rows.iter().enumerate() {
            let expect = quantize(i as u32, &bb.frames[i]);
            assert_eq!(row, &expect, "row {i} mismatch");
        }
        // Spot-check values: time strictly increasing 1000 us steps.
        assert_eq!(rows[0][1], 0);
        assert_eq!(rows[5][1], 5000);
        assert!(bytes.ends_with(b"E\xffEnd of log\x00"));
    }

    #[test]
    fn test_decode_replay_roundtrip() {
        let mut bb = Blackbox::new();
        bb.start();
        for i in 0..50 {
            bb.push(test_frame(i), 0.001);
        }
        bb.stop();
        let bytes = bb.export(&create_micro_whoop_config(), 1000);

        let log = decode_replay(&bytes).expect("replay decode");
        assert_eq!(log.time_s.len(), 50);
        assert_eq!(log.looptime_us, 1000);
        assert!(!log.craft_name.is_empty());
        assert!((log.time_s[10] - 0.010).abs() < 1e-6);
        assert!((log.rpm[0][10] - 20100.0).abs() < 0.5);
        assert!((log.duty[0][0] - 0.5).abs() < 0.001);
        assert!((log.throttle[0] - 0.65).abs() < 0.001);
        assert!((log.vbat_v[0] - 4.05).abs() < 0.011);

        assert!(decode_replay(b"garbage").is_none());
        // Truncated input must not panic (Option path) — exercising it:
        let _ = decode_replay(&bytes[..bytes.len() - 20]);
    }

    #[test]
    fn test_push_only_while_recording() {
        let mut bb = Blackbox::new();
        bb.push(BbFrame::default(), 0.001);
        assert_eq!(bb.frame_count(), 0);
        bb.start();
        bb.push(BbFrame::default(), 0.001);
        bb.stop();
        bb.push(BbFrame::default(), 0.001);
        assert_eq!(bb.frame_count(), 1);
        bb.start();
        assert_eq!(bb.frame_count(), 0);
    }
}
