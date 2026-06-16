//! Epic 4 — Part C: UIUC Propeller Calibration
//!
//! Parses advance-ratio sweep files from the UIUC Propeller Database subset
//! (docs/research/realism-gap/datasets/uiuc-propeller/quad-props-3in-5in/)
//! and fits polynomial C_T(J) and C_P(J) models using ordinary least squares.
//!
//! ⚠ Reynolds number caveat (important):
//!   UIUC rigs spin props at ~1.5k–7k RPM (Re ≈ 5×10⁴).
//!   A 5" racing quad spins at 20k–30k RPM (Re ≈ 2×10⁵).
//!   Use UIUC data for the *functional form* of C_T/C_P vs advance ratio J
//!   and as a sanity anchor — NOT as Re-matched absolute coefficients.
//!   Final absolute scaling must be tied to thrust-stand data (MQTB)
//!   or the existing k_thrust anchor.
//!
//! ⚠ Coverage gap:
//!   Nothing below 3". Sub-3" whoop props (31–40 mm) have no public
//!   wind-tunnel data. For whoop/cinewhoop presets use MQTB-style
//!   thrust-stand points + the k·ω² anchor, flagged as extrapolated.
//!
//! Run with:
//!   cargo test --test test_uiuc_calibration -- --nocapture

// WASM has no std::fs; guard all file-I/O behind this attribute.
// The whole test body is inside #[cfg(not(target_arch = "wasm32"))].

// ─── Constants ─────────────────────────────────────────────────────────────────

/// Polynomial degree for the C_T(J) and C_P(J) fits.
const POLY_DEGREE: usize = 2;

/// Minimum number of pooled data points required to attempt a fit.
const MIN_POINTS: usize = 10;

// ─── Dataset path ──────────────────────────────────────────────────────────────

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
        .join("uiuc-propeller")
        .join("quad-props-3in-5in")
        .join("UIUC-propDB")
        .join("volume-2")
        .join("data")
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

/// Returns true for advance-ratio sweep files (excludes *_geom.txt and
/// *_static_*.txt — those have a different column layout).
#[cfg(not(target_arch = "wasm32"))]
fn is_sweep_file(path: &std::path::Path) -> bool {
    let name = match path.file_name().and_then(|n| n.to_str()) {
        Some(n) => n,
        None => return false,
    };
    name.ends_with(".txt") && !name.contains("_geom") && !name.contains("_static")
}

/// Parse a single advance-ratio sweep file.
/// Expected column layout: `J  CT  CP  eta` (whitespace-separated).
/// Lines starting with `#`, `J`, or blank are skipped.
#[cfg(not(target_arch = "wasm32"))]
fn parse_sweep(path: &std::path::Path) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let content = match std::fs::read_to_string(path) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("UIUC | could not read {}: {e}", path.display());
            return (Vec::new(), Vec::new(), Vec::new());
        }
    };

    let mut js = Vec::new();
    let mut cts = Vec::new();
    let mut cps = Vec::new();

    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 3 {
            continue;
        }
        // Skip header row (first column is "J" text, not a number).
        let j: f64 = match cols[0].parse() {
            Ok(v) => v,
            Err(_) => continue,
        };
        let ct: f64 = match cols[1].parse() {
            Ok(v) => v,
            Err(_) => continue,
        };
        let cp: f64 = match cols[2].parse() {
            Ok(v) => v,
            Err(_) => continue,
        };
        // Sanity: J should be in a plausible advance-ratio range [0, 1.5].
        if !(0.0..=1.5).contains(&j) {
            continue;
        }
        js.push(j);
        cts.push(ct);
        cps.push(cp);
    }

    (js, cts, cps)
}

/// Fit a polynomial of degree `d` to (x, y) via normal equations.
/// Returns coefficients [a0, a1, ..., ad].
/// Uses Gaussian elimination with partial pivoting on the 3×3 Vandermonde
/// normal equations — no external crate needed.
#[cfg(not(target_arch = "wasm32"))]
fn poly_fit(xs: &[f64], ys: &[f64], d: usize) -> Option<Vec<f64>> {
    let n = d + 1;
    assert_eq!(xs.len(), ys.len());
    if xs.len() < n {
        return None;
    }

    // Build augmented matrix [AᵀA | Aᵀy], row-major, width w = n+1.
    let w = n + 1;
    let mut mat = vec![0.0f64; n * w];

    for (&x, &y) in xs.iter().zip(ys.iter()) {
        let mut basis = vec![1.0f64; n];
        for k in 1..n {
            basis[k] = basis[k - 1] * x;
        }
        for i in 0..n {
            for j in 0..n {
                mat[i * w + j] += basis[i] * basis[j];
            }
            mat[i * w + n] += basis[i] * y;
        }
    }

    // Gaussian elimination with partial pivoting.
    for col in 0..n {
        // Find row with largest pivot in column `col`.
        let pivot = (col..n).max_by(|&r1, &r2| {
            mat[r1 * w + col]
                .abs()
                .partial_cmp(&mat[r2 * w + col].abs())
                .unwrap()
        })?;

        if mat[pivot * w + col].abs() < 1e-15 {
            return None; // singular matrix
        }

        // Swap rows `col` and `pivot`.
        if col != pivot {
            for k in 0..w {
                mat.swap(col * w + k, pivot * w + k);
            }
        }

        // Eliminate below.
        let div = mat[col * w + col];
        for row in (col + 1)..n {
            let factor = mat[row * w + col] / div;
            for k in col..w {
                let sub = factor * mat[col * w + k];
                mat[row * w + k] -= sub;
            }
        }
    }

    // Back-substitution.
    let mut x = vec![0.0f64; n];
    for i in (0..n).rev() {
        let mut s = mat[i * w + n];
        for j in (i + 1)..n {
            s -= mat[i * w + j] * x[j];
        }
        x[i] = s / mat[i * w + i];
    }
    Some(x)
}

/// Evaluate polynomial at x.
#[cfg(not(target_arch = "wasm32"))]
fn poly_eval(coeffs: &[f64], x: f64) -> f64 {
    let mut y = 0.0;
    let mut xi = 1.0;
    for &c in coeffs {
        y += c * xi;
        xi *= x;
    }
    y
}

// ─── Test ─────────────────────────────────────────────────────────────────────

#[test]
fn uiuc_fit_ct_cp_polynomials() {
    // WASM: skip (no filesystem access).
    #[cfg(target_arch = "wasm32")]
    {
        return;
    }

    #[cfg(not(target_arch = "wasm32"))]
    {
        let data_dir = dataset_dir();

        if !data_dir.exists() {
            // TODO: Reproduce the dataset subset per DATASETS.md §1:
            //   curl -o UIUC-propDB.zip
            //     https://m-selig.ae.illinois.edu/props/download/UIUC-propDB.zip
            //   Unzip into docs/research/realism-gap/datasets/uiuc-propeller/
            //     quad-props-3in-5in/
            println!(
                "UIUC_CAL | TODO: dataset directory not found at {}\n\
                 Reproduce per DATASETS.md §1 and re-run.",
                data_dir.display()
            );
            return;
        }

        // Collect all advance-ratio sweep files.
        let entries: Vec<std::path::PathBuf> = std::fs::read_dir(&data_dir)
            .expect("read dataset dir")
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| is_sweep_file(p))
            .collect();

        if entries.is_empty() {
            println!(
                "UIUC_CAL | TODO: no sweep files found in {}; check dataset extraction.",
                data_dir.display()
            );
            return;
        }

        println!(
            "UIUC_CAL | Found {} advance-ratio sweep files in {}",
            entries.len(),
            data_dir.display()
        );

        // Pool all (J, CT, CP) samples.
        let mut all_j: Vec<f64> = Vec::new();
        let mut all_ct: Vec<f64> = Vec::new();
        let mut all_cp: Vec<f64> = Vec::new();

        for path in &entries {
            let (js, cts, cps) = parse_sweep(path);
            all_j.extend_from_slice(&js);
            all_ct.extend_from_slice(&cts);
            all_cp.extend_from_slice(&cps);
        }

        let j_min = all_j.iter().cloned().fold(f64::INFINITY, f64::min);
        let j_max = all_j.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
        println!(
            "UIUC_CAL | Pooled {} data points (J range: [{:.3}, {:.3}])",
            all_j.len(),
            j_min,
            j_max,
        );

        if all_j.len() < MIN_POINTS {
            println!(
                "UIUC_CAL | TODO: only {} data points — need at least {MIN_POINTS} for a fit.",
                all_j.len()
            );
            return;
        }

        // Fit C_T(J) = a0 + a1·J + a2·J².
        let ct_coeffs = poly_fit(&all_j, &all_ct, POLY_DEGREE)
            .expect("C_T polynomial fit failed (singular system?)");

        // Fit C_P(J) = b0 + b1·J + b2·J².
        let cp_coeffs = poly_fit(&all_j, &all_cp, POLY_DEGREE)
            .expect("C_P polynomial fit failed (singular system?)");

        // Sum-of-squared residuals for quality reporting.
        let ct_ssr: f64 = all_j
            .iter()
            .zip(all_ct.iter())
            .map(|(&j, &ct)| (ct - poly_eval(&ct_coeffs, j)).powi(2))
            .sum();
        let cp_ssr: f64 = all_j
            .iter()
            .zip(all_cp.iter())
            .map(|(&j, &cp)| (cp - poly_eval(&cp_coeffs, j)).powi(2))
            .sum();

        println!("UIUC_CAL | --- Polynomial fit results (degree {POLY_DEGREE}) ---");
        println!(
            "UIUC_CAL | C_T(J) = {:.6} + ({:.6})·J + ({:.6})·J²   SSR={ct_ssr:.6}",
            ct_coeffs[0], ct_coeffs[1], ct_coeffs[2]
        );
        println!(
            "UIUC_CAL | C_P(J) = {:.6} + ({:.6})·J + ({:.6})·J²   SSR={cp_ssr:.6}",
            cp_coeffs[0], cp_coeffs[1], cp_coeffs[2]
        );

        let ct_at_zero = poly_eval(&ct_coeffs, 0.0);
        let ct_at_high = poly_eval(&ct_coeffs, 0.8);
        println!(
            "UIUC_CAL | C_T at J=0.0: {ct_at_zero:.4}  C_T at J=0.8: {ct_at_high:.4}"
        );

        // ⚠ Reynolds caveat: UIUC data at 1.5k–7k RPM (Re ~5×10⁴).
        // 5" racing quad runs at 20k–30k RPM (Re ~2×10⁵).
        // Use ONLY for functional shape of C_T(J)/C_P(J), NOT absolute values.
        // Final absolute scaling must use MQTB data or the k_thrust anchor.
        println!(
            "UIUC_CAL | ⚠ Re caveat: UIUC data is at 1.5k-7k RPM (Re ~5e4); \
             racing quads run at 20k-30k RPM (Re ~2e5). \
             Use shape only, not absolute coefficients."
        );

        let cp_at_zero = poly_eval(&cp_coeffs, 0.0);
        println!(
            "UIUC_CAL | C_P at J=0.0: {cp_at_zero:.4}"
        );

        // ── Aerodynamic sanity assertions ──────────────────────────────────────

        // 1. Static thrust coefficient must be positive (prop produces thrust
        //    at zero forward speed).
        assert!(
            ct_at_zero > 0.0,
            "C_T at J=0 must be positive (got {ct_at_zero:.4})"
        );

        // 2. C_T must decrease from J≈0 to J=0.8 (thrust drops as forward speed
        //    grows relative to tip speed — standard prop aerodynamics).
        assert!(
            ct_at_high < ct_at_zero,
            "C_T must decrease with J: C_T(0)={ct_at_zero:.4}, C_T(0.8)={ct_at_high:.4}"
        );

        // 3. C_T at J=0 must be within the physically plausible range for typical
        //    quad props [0.05, 0.35]. Values outside this indicate a bad fit or
        //    non-prop data in the dataset.
        assert!(
            (0.05..=0.35).contains(&ct_at_zero),
            "C_T at J=0 = {ct_at_zero:.4} is outside plausible quad-prop range [0.05, 0.35]"
        );

        // 4. C_P at J=0 must be positive (prop consumes power at zero advance ratio).
        assert!(
            cp_at_zero > 0.0,
            "C_P at J=0 must be positive (got {cp_at_zero:.4})"
        );

        println!(
            "UIUC_CAL | PASS — C_T(0)={ct_at_zero:.4} in [0.05, 0.35]; \
             C_T(0.8)={ct_at_high:.4} < C_T(0); C_P(0)={cp_at_zero:.4} > 0"
        );
    }
}
