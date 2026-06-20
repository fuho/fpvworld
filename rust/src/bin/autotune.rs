//! Headless (native, non-WASM) automatic PID tuner CLI.
//!
//! Loads a drone JSON, flies a deterministic scripted step-response program in
//! an empty world (optionally with wind), measures the step response, and
//! optimizes P/I/D/FF on all three axes with a deterministic Nelder-Mead
//! simplex toward a weighted objective. Writes the tuned PIDs as JSON and
//! prints a before/after report.
//!
//! Usage:
//!   autotune <drone.json> [options]
//!
//! Options:
//!   --iters N        iteration budget for the optimizer (default 120)
//!   --tol  F         convergence tolerance on the objective spread (default 1e-3)
//!   --wind           fly the test in a steady breeze + light turbulence
//!   --profile NAME   objective feel-profile: balanced | racy | smooth (default balanced)
//!   --all-profiles   tune all three profiles and write each (overrides --profile)
//!   --out PATH       write tuned PIDs JSON here (default: stdout-only)
//!   --bbl PATH       also fly the TUNED config and write a Betaflight .bbl log
//!                    here (openable in Blackbox Explorer). For --all-profiles
//!                    this is a stem: PATH.<profile>.bbl
//!   --quiet          suppress the human-readable report (still writes --out)
//!
//! Examples:
//!   autotune ../frontend/drones/micro_whoop.json --iters 150 --out tuning-output/micro_whoop.balanced.json
//!   autotune ../frontend/drones/nazgul5_v3.json --all-profiles --out tuning-output/nazgul5_v3

use std::process::ExitCode;

use fpv_physics::analysis::AxisSummary;
use fpv_physics::drone::DroneConfig;
use fpv_physics::pid::{PidConfig, PidProfile};
use fpv_physics::tuner::{self, default_wind, TuneOpts, TuneResult, Weights};

struct Args {
    json_path: String,
    iters: usize,
    tol: f64,
    wind: bool,
    profile: String,
    all_profiles: bool,
    out: Option<String>,
    bbl: Option<String>,
    quiet: bool,
}

fn parse_args() -> Result<Args, String> {
    let mut a = std::env::args().skip(1);
    let mut json_path: Option<String> = None;
    let mut iters = 120usize;
    let mut tol = 1e-3;
    let mut wind = false;
    let mut profile = "balanced".to_string();
    let mut all_profiles = false;
    let mut out: Option<String> = None;
    let mut bbl: Option<String> = None;
    let mut quiet = false;

    while let Some(arg) = a.next() {
        match arg.as_str() {
            "--iters" => {
                iters = a
                    .next()
                    .ok_or("--iters needs a value")?
                    .parse()
                    .map_err(|_| "--iters must be an integer")?;
            }
            "--tol" => {
                tol = a
                    .next()
                    .ok_or("--tol needs a value")?
                    .parse()
                    .map_err(|_| "--tol must be a number")?;
            }
            "--wind" => wind = true,
            "--profile" => profile = a.next().ok_or("--profile needs a value")?,
            "--all-profiles" => all_profiles = true,
            "--out" => out = Some(a.next().ok_or("--out needs a value")?),
            "--bbl" => bbl = Some(a.next().ok_or("--bbl needs a value")?),
            "--quiet" => quiet = true,
            "-h" | "--help" => return Err("help".to_string()),
            other => {
                if other.starts_with("--") {
                    return Err(format!("unknown flag: {other}"));
                }
                if json_path.is_some() {
                    return Err(format!("unexpected extra argument: {other}"));
                }
                json_path = Some(other.to_string());
            }
        }
    }

    Ok(Args {
        json_path: json_path.ok_or("missing <drone.json> path")?,
        iters,
        tol,
        wind,
        profile,
        all_profiles,
        out,
        bbl,
        quiet,
    })
}

const USAGE: &str = "\
autotune <drone.json> [--iters N] [--tol F] [--wind]
         [--profile balanced|racy|smooth] [--all-profiles]
         [--out PATH] [--bbl PATH] [--quiet]";

fn main() -> ExitCode {
    let args = match parse_args() {
        Ok(a) => a,
        Err(e) => {
            if e == "help" {
                println!("{USAGE}");
                return ExitCode::SUCCESS;
            }
            eprintln!("error: {e}\n\n{USAGE}");
            return ExitCode::FAILURE;
        }
    };

    let json = match std::fs::read_to_string(&args.json_path) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("error: cannot read {}: {e}", args.json_path);
            return ExitCode::FAILURE;
        }
    };
    let base: DroneConfig = match serde_json::from_str(&json) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("error: invalid drone JSON {}: {e}", args.json_path);
            return ExitCode::FAILURE;
        }
    };

    let wind = if args.wind { Some(default_wind()) } else { None };
    let opts = TuneOpts {
        max_iters: args.iters,
        tol: args.tol,
        wind,
    };

    let profiles: Vec<&str> = if args.all_profiles {
        vec!["balanced", "racy", "smooth"]
    } else {
        vec![args.profile.as_str()]
    };

    for prof in &profiles {
        let weights = match Weights::named(prof) {
            Some(w) => w,
            None => {
                eprintln!("error: unknown profile '{prof}' (use balanced|racy|smooth)");
                return ExitCode::FAILURE;
            }
        };

        if !args.quiet {
            println!("\n=== Tuning {} :: profile '{}' ===", base.name, prof);
            if args.wind {
                println!("(wind: steady breeze + light turbulence)");
            }
        }

        let result = tuner::tune(&base, &weights, &opts);
        let profile = tuner::params_to_profile(&result.best_params);

        if !args.quiet {
            print_report(&base, &result, &profile);
        }

        // Resolve the output path. For --all-profiles, --out is a stem and we
        // append .<profile>.json; otherwise --out is the literal file.
        if let Some(out) = &args.out {
            let path = if args.all_profiles {
                format!("{out}.{prof}.json")
            } else {
                out.clone()
            };
            if let Err(e) = write_output(&path, &base, prof, &profile, &result) {
                eprintln!("error: cannot write {path}: {e}");
                return ExitCode::FAILURE;
            }
            if !args.quiet {
                println!("wrote tuned PIDs -> {path}");
            }
        }

        // Optionally fly the tuned config once more and dump a Betaflight .bbl
        // so the result can be inspected natively in Blackbox Explorer.
        if let Some(bbl) = &args.bbl {
            let mut tuned_cfg = base.clone();
            tuned_cfg.fc.pid = profile.clone();
            let bytes = tuner::fly_for_blackbox(&tuned_cfg, wind);
            let path = if args.all_profiles {
                format!("{bbl}.{prof}.bbl")
            } else {
                bbl.clone()
            };
            if let Err(e) = write_bbl(&path, &bytes) {
                eprintln!("error: cannot write {path}: {e}");
                return ExitCode::FAILURE;
            }
            if !args.quiet {
                println!("wrote blackbox ({} bytes) -> {path}", bytes.len());
            }
        }
    }

    ExitCode::SUCCESS
}

/// Write raw `.bbl` bytes, creating parent dirs as needed.
fn write_bbl(path: &str, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = std::path::Path::new(path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    std::fs::write(path, bytes)
}

fn fmt_summary(s: &AxisSummary) -> String {
    if s.step_count == 0 {
        return "  (no clean steps)".to_string();
    }
    format!(
        "  rise {:>6.1} ms  overshoot {:>5.1}%  settle {:>6.1} ms  ssErr {:>5.1}%  osc {:>3.0}  (n={})",
        s.rise_ms, s.overshoot_pct, s.settle_ms, s.ss_err_pct, s.oscillations, s.step_count
    )
}

fn print_report(base: &DroneConfig, r: &TuneResult, tuned: &PidProfile) {
    let axes = ["roll", "pitch", "yaw"];
    println!(
        "objective: {:.4} -> {:.4}  ({:.1}% reduction, {} iters)",
        r.start_objective,
        r.best_objective,
        if r.start_objective > 0.0 {
            (1.0 - r.best_objective / r.start_objective) * 100.0
        } else {
            0.0
        },
        r.iterations
    );
    println!("\n  metrics (before -> after):");
    for (i, ax) in axes.iter().enumerate() {
        println!("  [{ax}]");
        println!("    before: {}", fmt_summary(&r.start_summaries[i]).trim_start());
        println!("    after : {}", fmt_summary(&r.best_summaries[i]).trim_start());
    }
    println!("\n  PIDs (before -> after):");
    let before = &base.fc.pid;
    let row = |ax: &str, b: &PidConfig, t: &PidConfig| {
        println!(
            "    {ax:<6} P {:>5.1}->{:>5.1}  I {:>5.1}->{:>5.1}  D {:>4.1}->{:>4.1}  FF {:>6.1}->{:>6.1}",
            b.p, t.p, b.i, t.i, b.d, t.d, b.ff, t.ff
        );
    };
    row("roll", &before.roll, &tuned.roll);
    row("pitch", &before.pitch, &tuned.pitch);
    row("yaw", &before.yaw, &tuned.yaw);
}

/// Write a self-contained tuned-PID report JSON. We deliberately do NOT edit
/// the source drone JSON (another team owns those); this is a standalone
/// artifact under the rust crate's tuning-output directory.
fn write_output(
    path: &str,
    base: &DroneConfig,
    profile_name: &str,
    tuned: &PidProfile,
    r: &TuneResult,
) -> std::io::Result<()> {
    if let Some(parent) = std::path::Path::new(path).parent() {
        std::fs::create_dir_all(parent)?;
    }
    let pid_json = |c: &PidConfig| {
        serde_json::json!({ "p": c.p, "i": c.i, "d": c.d, "ff": c.ff })
    };
    let summ_json = |s: &AxisSummary| {
        if s.step_count == 0 {
            serde_json::json!({ "step_count": 0 })
        } else {
            serde_json::json!({
                "step_count": s.step_count,
                "rise_ms": s.rise_ms,
                "overshoot_pct": s.overshoot_pct,
                "settle_ms": s.settle_ms,
                "ss_err_pct": s.ss_err_pct,
                "oscillations": s.oscillations,
            })
        }
    };
    let doc = serde_json::json!({
        "drone": base.name,
        "profile": profile_name,
        "tuned_pid": {
            "roll": pid_json(&tuned.roll),
            "pitch": pid_json(&tuned.pitch),
            "yaw": pid_json(&tuned.yaw),
        },
        "original_pid": {
            "roll": pid_json(&base.fc.pid.roll),
            "pitch": pid_json(&base.fc.pid.pitch),
            "yaw": pid_json(&base.fc.pid.yaw),
        },
        "objective": {
            "before": r.start_objective,
            "after": r.best_objective,
            "iterations": r.iterations,
        },
        "metrics_before": {
            "roll": summ_json(&r.start_summaries[0]),
            "pitch": summ_json(&r.start_summaries[1]),
            "yaw": summ_json(&r.start_summaries[2]),
        },
        "metrics_after": {
            "roll": summ_json(&r.best_summaries[0]),
            "pitch": summ_json(&r.best_summaries[1]),
            "yaw": summ_json(&r.best_summaries[2]),
        },
    });
    std::fs::write(path, serde_json::to_string_pretty(&doc)?)?;
    Ok(())
}
