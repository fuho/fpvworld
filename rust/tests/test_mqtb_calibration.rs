//! Epic 4 — Part D: MQTB Motor Cross-Check
//!
//! Parses HTML tables from the MiniQuadTestBench (MQTB) dataset files and
//! cross-checks the sim's electrical motor model against steady-state bench
//! measurements at each throttle point (100 % / 75 % / 50 % / 25 % / IDLE).
//!
//! The MQTB dataset contains:
//!   - motor-uid-235: Xilo 2207 2550 kV   (4S, DAL/HQ 5" tri-blade props)
//!   - motor-uid-259: Emax Eco 2306 2400 kV
//!   - motor-uid-287: Five33 Headsup 2207 1950 kV
//!
//! ⚠ Gap: MQTB publishes only steady-state operating points, not spin-up
//!   time series. Motor inertia J (≈150 ms spin-to-90%) is NOT calibratable
//!   from this data; keep the J ≈ 2e-6 kg·m² assumption.
//!
//! Cross-check methodology:
//!   1. Parse thrust_g, amps, volts, rpms from MQTB HTML for each throttle
//!      point and each prop tested.
//!   2. For each throttle point compute a sim prediction using the simple
//!      k·ω² motor model from motor.rs (kv, R, max_thrust from a reference
//!      config) and compare.
//!   3. Log match/mismatch within 30 % tolerance — do NOT hard-assert pass/fail,
//!      just report (the purpose is delta visibility, not gating CI).
//!
//! If dataset files are missing, log a TODO and return.
//!
//! Run with:
//!   cargo test --test test_mqtb_calibration -- --nocapture

// All logic is gated behind #[cfg(not(target_arch = "wasm32"))] because it
// uses std::fs to read the HTML files.

/// Parsed steady-state operating point from MQTB.
#[derive(Debug, Clone)]
#[allow(dead_code)]
struct MqtbPoint {
    throttle_label: &'static str,
    throttle_frac: f64,
    thrust_g: f64,
    amps: f64,
    volts: f64,
    rpms: f64,
}

/// Sim motor prediction at a given throttle fraction.
/// Uses the simplified k·ω² model: at duty `d`, steady-state rpm ≈ kv × V × d.
/// Thrust ≈ max_thrust × d² (quadratic in duty).
/// Current ≈ (V × d - rpm / kv_rad) / R.
#[derive(Debug, Clone)]
#[allow(dead_code)]
struct SimPrediction {
    throttle_frac: f64,
    predicted_thrust_g: f64,
    predicted_amps: f64,
    predicted_rpm: f64,
}

/// Reference motor parameters representing a 2207/2306 class motor on 4S
/// (the class MQTB covers).  These are approximate midpoints derived from
/// the existing sim preset configs for 5" freestyle builds.
///
/// TODO: Once MQTB-specific configs are added to the drone JSON files, read
/// the parameters from there instead of this hardcoded reference.
struct MotorRef {
    /// KV rating (RPM/V).
    kv: f64,
    /// Phase resistance (Ω).
    resistance_ohm: f64,
    /// Max thrust at full throttle (N).  Derived from 5" freestyle preset.
    max_thrust_n: f64,
    /// Number of poles (for back-EMF calculation).
    #[allow(dead_code)]
    poles: u32,
}

const MOTOR_2207_2550KV: MotorRef = MotorRef {
    kv: 2550.0,
    resistance_ohm: 0.095,
    max_thrust_n: 7.848, // N (from mini_freestyle.json, F-03 corrected)
    poles: 12,
};

const MOTOR_2207_1950KV: MotorRef = MotorRef {
    kv: 1950.0,
    resistance_ohm: 0.12,
    max_thrust_n: 7.0,
    poles: 12,
};

const MOTOR_2306_2400KV: MotorRef = MotorRef {
    kv: 2400.0,
    resistance_ohm: 0.1,
    max_thrust_n: 7.5,
    poles: 14,
};

fn sim_predict(motor: &MotorRef, duty: f64, volts: f64) -> SimPrediction {
    use std::f64::consts::PI;
    let kv_rad = motor.kv * PI / 30.0; // RPM/V → rad/s/V
    // Steady-state RPM (open-circuit approximation, then correct for back-EMF)
    // omega = (duty × V × kv_rad) / (1 + kv_rad × R × duty / V)  [simplified]
    // For small R the denominator ≈ 1.
    let omega = duty * volts * kv_rad; // rad/s, no-load
    let rpm = omega * 30.0 / PI;
    // Thrust: quadratic in duty (not RPM) as in the sim motor model.
    // max_thrust is at duty=1; T = max_thrust × duty².
    let thrust_n = motor.max_thrust_n * duty * duty;
    let thrust_g = thrust_n * 1000.0 / 9.80665;
    // Phase current: I = (duty × V - back_emf) / R
    let back_emf = omega / kv_rad; // = duty × V in no-load case
    // Use loaded speed (back-emf at duty×V) minus resistance drop
    let loaded_omega = omega / (1.0 + kv_rad * motor.resistance_ohm); // crude correction
    let loaded_back_emf = loaded_omega / kv_rad;
    let phase_current = ((duty * volts - loaded_back_emf) / motor.resistance_ohm).max(0.0);
    // Battery current = duty × phase_current (synchronous buck model)
    let battery_current = duty * phase_current;
    let loaded_rpm = loaded_omega * 30.0 / PI;

    SimPrediction {
        throttle_frac: duty,
        predicted_thrust_g: thrust_g,
        predicted_amps: battery_current,
        predicted_rpm: loaded_rpm,
    }
}

/// Very lightweight HTML table parser.  Returns all cell values matching the
/// given CSS class, in document order.
fn parse_cells_by_class<'a>(html: &'a str, class: &str) -> Vec<&'a str> {
    let marker = format!("class=\"{class}\">");
    let mut results = Vec::new();
    let mut pos = 0;
    while let Some(start) = html[pos..].find(&marker) {
        let abs_start = pos + start + marker.len();
        if let Some(end) = html[abs_start..].find('<') {
            let cell = html[abs_start..abs_start + end].trim();
            if !cell.is_empty() {
                results.push(cell);
            }
            pos = abs_start + end;
        } else {
            break;
        }
    }
    results
}

/// Parse the MQTB HTML file for a given motor, returning one MqtbPoint per
/// throttle level (using median values across all tested props to reduce
/// prop-specific variation).
///
/// The MQTB 75%/50%/25%/IDLE tables have a simplified layout:
///   thrust | amps | volts | rpms
/// (one row per tested prop, no colspan headers).
/// The 100% table has an extended layout with Max/AvgMax columns — we take
/// the "Max(g)" thrust and "Max(A)" current as representative.
///
/// If parsing fails, returns an empty vec and logs the issue.
fn parse_mqtb(html: &str) -> Vec<MqtbPoint> {
    // The five throttle sections in document order:
    // 100%, 75%, 50%, 25%, IDLE
    // We detect section boundaries by searching for `class="title">` cells.
    // Each section's data rows come after the header row.

    let throttle_labels: [(&str, f64); 5] = [
        ("100%", 1.00),
        ("75%",  0.75),
        ("50%",  0.50),
        ("25%",  0.25),
        ("IDLE", 0.10), // IDLE is approximately 10% throttle on a typical ESC
    ];

    let mut points = Vec::new();

    // Walk through the HTML looking for throttle section markers.
    // Each section contains data rows with class="thrust", "amps", "volts", "rpms".
    let mut search_pos = 0;

    for &(label, frac) in &throttle_labels {
        // Find the section header cell for this throttle level.
        let marker = format!("class=\"title\">{label}</td>");
        let section_start = match html[search_pos..].find(&marker) {
            Some(s) => search_pos + s + marker.len(),
            None => {
                eprintln!("MQTB | section {label} not found in HTML");
                continue;
            }
        };

        // Find the end of this section (next <table> or end of string).
        let section_end = html[section_start..]
            .find("</table>")
            .map(|e| section_start + e)
            .unwrap_or(html.len());

        let section = &html[section_start..section_end];

        // Extract all values by class within this section.
        let thrusts: Vec<f64> = parse_cells_by_class(section, "thrust")
            .into_iter()
            .filter_map(|s| s.parse().ok())
            .collect();
        let amps: Vec<f64> = parse_cells_by_class(section, "amps")
            .into_iter()
            .filter_map(|s| s.parse().ok())
            .collect();
        let voltses: Vec<f64> = parse_cells_by_class(section, "volts")
            .into_iter()
            .filter_map(|s| s.parse().ok())
            .collect();
        let rpms: Vec<f64> = parse_cells_by_class(section, "rpms")
            .into_iter()
            .filter_map(|s| s.parse().ok())
            .collect();

        // Derive medians (representative single value across props).
        let median = |mut v: Vec<f64>| -> Option<f64> {
            if v.is_empty() {
                return None;
            }
            v.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let mid = v.len() / 2;
            Some(if v.len() % 2 == 0 {
                (v[mid - 1] + v[mid]) / 2.0
            } else {
                v[mid]
            })
        };

        let thrust_g = match median(thrusts) { Some(v) => v, None => continue };
        let amps_med  = match median(amps)    { Some(v) => v, None => continue };
        let volts_med = match median(voltses) { Some(v) => v, None => continue };
        let rpms_med  = match median(rpms)    { Some(v) => v, None => continue };

        points.push(MqtbPoint {
            throttle_label: label,
            throttle_frac: frac,
            thrust_g,
            amps: amps_med,
            volts: volts_med,
            rpms: rpms_med,
        });

        search_pos = section_end;
    }

    points
}

/// Log a cross-check row with MATCH / MISMATCH (within ±30% tolerance).
fn log_crosscheck(
    motor_name: &str,
    tp: &str,
    metric: &str,
    bench: f64,
    sim: f64,
) {
    let pct = if bench.abs() > 1e-9 {
        (sim - bench) / bench * 100.0
    } else {
        0.0
    };
    let status = if pct.abs() <= 30.0 { "MATCH" } else { "MISMATCH" };
    println!(
        "MQTB | {motor_name:<20} | {tp:>4} | {metric:<12} | bench={bench:>8.1} | \
         sim={sim:>8.1} | delta={pct:>+7.1}% | {status}"
    );
}

#[cfg(not(target_arch = "wasm32"))]
fn dataset_dir() -> std::path::PathBuf {
    let manifest = std::env::var("CARGO_MANIFEST_DIR")
        .expect("CARGO_MANIFEST_DIR must be set by cargo");
    std::path::PathBuf::from(manifest)
        .join("..")
        .join("docs")
        .join("research")
        .join("realism-gap")
        .join("datasets")
        .join("mqtb")
}

#[test]
fn mqtb_motor_crosscheck() {
    #[cfg(target_arch = "wasm32")]
    {
        // File I/O not available on WASM; MQTB calibration runs on native only.
        return;
    }

    #[cfg(not(target_arch = "wasm32"))]
    {
        let data_dir = dataset_dir();

        if !data_dir.exists() {
            // TODO: Re-download MQTB HTML files per DATASETS.md §2:
            //   curl -o mqtb/motor-uid-235.html \
            //     "https://www.miniquadtestbench.com/assets/components/motordata/motorinfo.php?uid=235"
            println!(
                "MQTB | TODO: dataset directory not found at {}\n\
                 Re-download per DATASETS.md §2.",
                data_dir.display()
            );
            return;
        }

        let test_cases: &[(&str, &str, &MotorRef)] = &[
            ("Xilo2207-2550kv", "motor-uid-235.html", &MOTOR_2207_2550KV),
            ("Emax2306-2400kv", "motor-uid-259.html", &MOTOR_2306_2400KV),
            ("Five33-2207-1950kv", "motor-uid-287.html", &MOTOR_2207_1950KV),
        ];

        let mut any_file_loaded = false;

        for &(motor_name, filename, motor_ref) in test_cases {
            let path = data_dir.join(filename);
            if !path.exists() {
                println!(
                    "MQTB | TODO: {} not found at {} — skipping.",
                    motor_name,
                    path.display()
                );
                continue;
            }

            let html = match std::fs::read_to_string(&path) {
                Ok(s) => s,
                Err(e) => {
                    println!("MQTB | TODO: could not read {}: {e}", path.display());
                    continue;
                }
            };

            let points = parse_mqtb(&html);
            if points.is_empty() {
                println!("MQTB | TODO: no data parsed from {} — check HTML format.", filename);
                continue;
            }

            any_file_loaded = true;
            println!("MQTB | {motor_name}: parsed {} throttle points", points.len());

            for pt in &points {
                let duty = pt.throttle_frac;
                let volts = pt.volts;
                let pred = sim_predict(motor_ref, duty, volts);

                log_crosscheck(motor_name, pt.throttle_label, "thrust_g", pt.thrust_g, pred.predicted_thrust_g);
                log_crosscheck(motor_name, pt.throttle_label, "amps",     pt.amps,     pred.predicted_amps);
                log_crosscheck(motor_name, pt.throttle_label, "rpm",      pt.rpms,     pred.predicted_rpm);
            }

            // ── Hard assertions: active when MQTB data is present ──────────
            // At 100% throttle, sim thrust must be within a physically plausible
            // range of bench measurement: 0.2×–5.0× (loose, regression detection).
            // When MQTB data IS loaded, this is a hard gate — the sim must not
            // deviate by more than 5× in either direction.
            if let Some(full_pt) = points.iter().find(|p| p.throttle_label == "100%") {
                let pred = sim_predict(motor_ref, 1.0, full_pt.volts);
                let ratio = pred.predicted_thrust_g / full_pt.thrust_g.max(1.0);
                println!(
                    "MQTB | {motor_name:<20} | 100% | thrust ratio sim/bench={ratio:.2}× \
                     (acceptable 0.2–5.0)"
                );
                assert!(
                    (0.2..=5.0).contains(&ratio),
                    "MQTB ASSERT FAIL: {motor_name} 100% thrust ratio {ratio:.2}× \
                     is outside the 0.2–5.0× gate — motor config needs updating."
                );
            }
        }

        if !any_file_loaded {
            // TODO: All MQTB HTML files are missing. Re-download per DATASETS.md §2.
            println!("MQTB | TODO: no MQTB files could be loaded; cross-check skipped entirely.");
        } else {
            println!(
                "MQTB | Cross-check complete — hard assertions ACTIVE \
                 (thrust ratio gate 0.2–5.0× enforced for each loaded motor)."
            );
        }
    }
}
