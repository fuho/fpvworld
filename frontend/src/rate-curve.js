// Pure-JS port of rust/src/rates.rs — maps stick deflection [-1, 1] to the
// target angular rate in deg/s for each Betaflight rate-curve type. Kept in
// plain JS (not WASM) so the FC-tuning rate graph can plot live as the user
// edits raw BF integers, and so the curve math is unit-testable on its own.
//
// The five formulas are verbatim ports of `target_rate_deg_s` in rates.rs,
// which are themselves verbatim from `betaflight/src/main/fc/rc.c`. Inputs are
// the raw Betaflight rate-profile integers exactly as stored in the config:
//   rc_rate   — BF rcRates[axis] (0-255)
//   rc_expo   — BF rcExpo[axis]  (0-100)
//   super_rate— BF rates[axis]   (0-255)
// Their interpretation changes per curve, which is why the raw table doesn't
// move when you switch curves — only this mapping does.

export const RATE_CURVES = ['betaflight', 'raceflight', 'kiss', 'actual', 'quick'];

// BF applies extra gain to classic rc_rate above 2.0 (RC_RATE_INCREMENTAL).
const RC_RATE_INCREMENTAL = 14.54;
// BF setpoint-rate clamp (SETPOINT_RATE_LIMIT), deg/s. KISS/QUICK clamp here.
const SETPOINT_RATE_LIMIT = 1998.0;

function clamp(x, lo, hi) {
  return Math.max(lo, Math.min(hi, x));
}
function power3(x) {
  return x * x * x;
}
function power5(x) {
  return x * x * x * x * x;
}

/// Map stick position in [-1, 1] to target rate in deg/s, per the selected
/// curve. `cfg` is { curve, rc_rate, rc_expo, super_rate, quick_rates_rc_expo }.
/// Mirrors RateConfig::target_rate_deg_s in rust/src/rates.rs.
export function targetRateDegS(cfg, stick) {
  const curve = RATE_CURVES.includes(cfg.curve) ? cfg.curve : 'actual';
  const x = clamp(stick, -1.0, 1.0);
  const xa = Math.abs(x);
  const rcRate = Number(cfg.rc_rate) || 0;
  const expo = Number(cfg.rc_expo) || 0; // 0..100
  const rates = Number(cfg.super_rate) || 0; // raw 0..255
  // BF default for quick_rates_rc_expo is true (see default_quick_rates_rc_expo).
  const quickRcExpo = cfg.quick_rates_rc_expo === undefined ? true : !!cfg.quick_rates_rc_expo;

  switch (curve) {
    case 'betaflight': {
      const e = expo / 100.0;
      const f = x * power3(xa) * e + x * (1.0 - e);
      let rc = rcRate / 100.0;
      if (rc > 2.0) {
        rc += RC_RATE_INCREMENTAL * (rc - 2.0);
      }
      let angle = 200.0 * rc * f;
      const superFactor = 1.0 / clamp(1.0 - xa * (rates / 100.0), 0.01, 1.0);
      angle *= superFactor;
      return angle;
    }
    case 'raceflight': {
      const curved = (1.0 + 0.01 * expo * (x * x - 1.0)) * x;
      let angle = 10.0 * rcRate * curved;
      angle *= 1.0 + clamp(xa * rates * 0.01, 0.0, 0.99);
      return angle;
    }
    case 'kiss': {
      const curvef = expo / 100.0;
      const useRates = 1.0 / clamp(1.0 - xa * (rates / 100.0), 0.01, 1.0);
      const cmd = (power3(x) * curvef + x * (1.0 - curvef)) * (rcRate / 1000.0);
      return clamp(2000.0 * useRates * cmd, -SETPOINT_RATE_LIMIT, SETPOINT_RATE_LIMIT);
    }
    case 'actual': {
      const e = expo / 100.0;
      const ex = xa * (power5(x) * e + x * (1.0 - e));
      const centerSensitivity = rcRate * 10.0;
      const stickMovement = Math.max(rates * 10.0 - centerSensitivity, 0.0);
      return x * centerSensitivity + stickMovement * ex;
    }
    case 'quick': {
      const rc = rcRate * 2.0;
      if (rc < 1e-9) {
        return 0.0;
      }
      const maxDps = Math.max(rates * 10.0, rc);
      const e = expo / 100.0;
      const superFactorConfig = (maxDps / rc - 1.0) / (maxDps / rc);
      if (quickRcExpo) {
        const curveV = power3(x) * e + x * (1.0 - e);
        const superFactor = 1.0 / clamp(1.0 - xa * superFactorConfig, 0.01, 1.0);
        return clamp(curveV * rc * superFactor, -SETPOINT_RATE_LIMIT, SETPOINT_RATE_LIMIT);
      }
      const curveV = power3(xa) * e + xa * (1.0 - e);
      const superFactor = 1.0 / clamp(1.0 - curveV * superFactorConfig, 0.01, 1.0);
      return clamp(x * rc * superFactor, -SETPOINT_RATE_LIMIT, SETPOINT_RATE_LIMIT);
    }
    default:
      return 0.0;
  }
}

/// Maximum commanded rate in deg/s (at full stick). All curves are monotone and
/// odd, so the peak is the value at |stick| = 1. Mirrors max_rate_deg_s.
export function maxRateDegS(cfg) {
  return Math.abs(targetRateDegS(cfg, 1.0));
}

/// Sample the curve at `n` evenly spaced points over [-1, 1], returning an array
/// of { x, y } where y is deg/s. Convenience for the graph renderer.
export function sampleCurve(cfg, n = 81) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const x = -1.0 + (2.0 * i) / (n - 1);
    pts.push({ x, y: targetRateDegS(cfg, x) });
  }
  return pts;
}
