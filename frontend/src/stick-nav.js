/**
 * stick-nav.js — Controller Tree-Menu Navigator driven by self-centering
 * Pitch (Up/Down) and Roll (Left/Right) sticks, with Schmitt-trigger
 * anti-bounce hysteresis, vertical auto-repeat, slider-step mode, and
 * Long-Hold Right (Confirm/Accept) / Long-Hold Left (Back/Exit) with live
 * visual progress feedback (`0..1`).
 *
 * Works identically on:
 * - Mode 2 / Mode 1 FPV RC radios (RadioMaster Pocket, Boxer, TX16S — Pitch/Roll)
 * - Standard Xbox / PlayStation gamepads (Left stick or D-pad fallback)
 */

export const STICK_ENGAGE = 0.60;
export const STICK_RELEASE = 0.25;
export const REPEAT_DELAY_MS = 340;
export const REPEAT_INTERVAL_MS = 115;
export const LONG_HOLD_MS = 620;

/**
 * Extract normalized self-centering `{ pitch, roll }` in `[-1, 1]` from any
 * connected gamepad + optional `ControllerMapping`.
 * Pitch: `+1 = Up`, `-1 = Down`. Roll: `+1 = Right`, `-1 = Left`.
 */
export function readMenuStickAxes(gamepad, mapping = null) {
  if (!gamepad) return { pitch: 0, roll: 0 };

  let pitch = 0;
  let roll = 0;

  // 1) Mapped FPV RC radio (uses calibrated self-centering Pitch & Roll channels!)
  if (mapping && typeof mapping.getMappedInput === 'function') {
    const m = mapping.getMappedInput(gamepad);
    if (Number.isFinite(m?.pitch)) pitch = m.pitch;
    if (Number.isFinite(m?.roll)) roll = m.roll;
  } else if (Array.isArray(gamepad.axes)) {
    // 2) Unmapped standard gamepad fallback (left stick X/Y)
    roll = gamepad.axes[0] ?? 0;
    pitch = -(gamepad.axes[1] ?? 0);
  }

  // 3) Standard Gamepad D-pad (buttons 12=Up, 13=Down, 14=Left, 15=Right)
  const btns = gamepad.buttons;
  if (Array.isArray(btns) && btns.length >= 16) {
    if (btns[12]?.pressed) pitch = 1;
    else if (btns[13]?.pressed) pitch = -1;
    if (btns[15]?.pressed) roll = 1;
    else if (btns[14]?.pressed) roll = -1;
  }

  return {
    pitch: Math.max(-1, Math.min(1, Number.isFinite(pitch) ? pitch : 0)) || 0,
    roll: Math.max(-1, Math.min(1, Number.isFinite(roll) ? roll : 0)) || 0,
  };
}

export class StickNavController {
  /**
   * @param {object} callbacks
   * @param {(delta: number) => void} [callbacks.onMove]      - Vertical cursor move (-1 up, +1 down)
   * @param {() => void} [callbacks.onRight]                  - Short tap right (enter / activate / step +)
   * @param {() => void} [callbacks.onLeft]                   - Short tap left (back / step -)
   * @param {() => void} [callbacks.onLongRight]              - Long hold right (confirm / launch)
   * @param {() => void} [callbacks.onLongLeft]               - Long hold left (discard / close)
   * @param {() => boolean} [callbacks.isSliderFocused]       - When true, horizontal hold steps continuously instead of firing long-hold exit/confirm
   * @param {(info: { dir: 'left'|'right'|null, progress: number }) => void} [callbacks.onHoldProgress]
   */
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.dir = null; // 'up' | 'down' | 'left' | 'right' | null
    this.heldMs = 0;
    this.nextRepeatMs = REPEAT_DELAY_MS;
    this.longFired = false;
    this._lastProgress = -1;
    this._lastProgressDir = null;
  }

  reset() {
    this.dir = null;
    this.heldMs = 0;
    this.nextRepeatMs = REPEAT_DELAY_MS;
    this.longFired = false;
    this._emitProgress(null, 0);
  }

  _emitProgress(dir, progress) {
    const clamped = Math.max(0, Math.min(1, progress));
    if (dir === this._lastProgressDir && Math.abs(clamped - this._lastProgress) < 0.015) return;
    this._lastProgressDir = dir;
    this._lastProgress = clamped;
    this.cb.onHoldProgress?.({ dir, progress: clamped });
  }

  /**
   * Advance the Schmitt-trigger state machine by `dtMs` milliseconds with live
   * `{ pitch, roll }` in `[-1, 1]`.
   */
  step(pitch, roll, dtMs) {
    const dt = Math.max(0, Math.min(100, Number.isFinite(dtMs) ? dtMs : 16));
    const ap = Math.abs(pitch);
    const ar = Math.abs(roll);

    if (this.dir === null) {
      // Wait for either axis to decisively cross ENGAGE threshold
      if (ap >= STICK_ENGAGE && ap >= ar) {
        this.dir = pitch > 0 ? 'up' : 'down';
        this.heldMs = 0;
        this.nextRepeatMs = REPEAT_DELAY_MS;
        this.longFired = false;
        this.cb.onMove?.(this.dir === 'up' ? -1 : 1);
      } else if (ar >= STICK_ENGAGE) {
        this.dir = roll > 0 ? 'right' : 'left';
        this.heldMs = 0;
        this.nextRepeatMs = REPEAT_DELAY_MS;
        this.longFired = false;
        if (this.cb.isSliderFocused?.()) {
          // On sliders, fire immediately on cross and auto-repeat smoothly while held!
          if (this.dir === 'right') this.cb.onRight?.();
          else this.cb.onLeft?.();
        }
      }
      return;
    }

    // Check release below hysteresis threshold for the currently latched direction
    const activeMag = this.dir === 'up' ? pitch
      : this.dir === 'down' ? -pitch
      : this.dir === 'right' ? roll
      : -roll;

    if (activeMag < STICK_RELEASE) {
      const prev = this.dir;
      const wasLong = this.longFired;
      const onSlider = Boolean(this.cb.isSliderFocused?.());
      this.dir = null;
      this.heldMs = 0;
      this.longFired = false;
      this._emitProgress(null, 0);

      // Short horizontal tap fires on clean release before LONG_HOLD_MS
      if (!wasLong && !onSlider) {
        if (prev === 'right') this.cb.onRight?.();
        else if (prev === 'left') this.cb.onLeft?.();
      }
      return;
    }

    // Still held cleanly above RELEASE
    this.heldMs += dt;

    if (this.dir === 'up' || this.dir === 'down') {
      if (this.heldMs >= this.nextRepeatMs) {
        this.nextRepeatMs += REPEAT_INTERVAL_MS;
        this.cb.onMove?.(this.dir === 'up' ? -1 : 1);
      }
      return;
    }

    // Horizontal held: either continuous slider stepping OR Long-Hold Confirm/Exit!
    if (this.cb.isSliderFocused?.()) {
      this._emitProgress(null, 0);
      if (this.heldMs >= this.nextRepeatMs) {
        this.nextRepeatMs += REPEAT_INTERVAL_MS;
        if (this.dir === 'right') this.cb.onRight?.();
        else this.cb.onLeft?.();
      }
      return;
    }

    if (!this.longFired) {
      // Only show hold bar once past brief tap grace (120 ms) so quick taps look crisp
      if (this.heldMs > 120) {
        const p = (this.heldMs - 120) / (LONG_HOLD_MS - 120);
        this._emitProgress(this.dir, p);
      }
      if (this.heldMs >= LONG_HOLD_MS) {
        this.longFired = true;
        this._emitProgress(null, 0);
        if (this.dir === 'right') this.cb.onLongRight?.();
        else this.cb.onLongLeft?.();
      }
    }
  }
}
