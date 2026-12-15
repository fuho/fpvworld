// Five measured channels, one reversible draft. A pilot can try the setup
// from the flight menu or the advanced controller panel.
import { setFlightDialog, getActiveGamepad, getControllerMapping, setSetupRadio } from './input.js';
import { keyLabel } from './keyboard-bindings.js';
import { applyDeadzone } from './controller-mapping.js';
import {
  STICK_ROLES, beginCapture, sampleCapture, calibrationDraft, conflictFor, findControl, readAxis,
} from './radio-calibration.js';
import './calibration-wizard.css';

// Retained for clients analysing batches of recorded controller samples.
// Live calibration uses directed sweeps, so it can also measure polarity.
const MIN_VARIANCE = 0.01;

// ---- pure helpers -----------------------------------------------------------

// Compute variance of an array of numbers.
function variance(arr) {
  if (arr.length < 2) return 0;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  return arr.reduce((s, v) => s + (v - mean) ** 2, 0) / arr.length;
}

// Given an array of {axisValues: number[]} snapshots, return the index of the
// axis with the highest variance, or -1 if no axis moved enough to register.
export function detectPeakAxis(samples) {
  if (!samples || samples.length < 2) return -1;
  const axisCount = samples[0].axisValues.length;
  let peakIdx = -1;
  let peakVar = MIN_VARIANCE; // must beat this to be selected
  for (let i = 0; i < axisCount; i++) {
    const vals = samples.map(s => s.axisValues[i]);
    const v = variance(vals);
    if (v > peakVar) { peakVar = v; peakIdx = i; }
  }
  return peakIdx;
}

const steps = [...STICK_ROLES, 'arm'];
const instructions = {
  throttle: 'Start at idle. Raise throttle all the way, then lower it to idle.',
  yaw: 'From centre, move yaw fully right, fully left, then let it centre.',
  pitch: 'From centre, push pitch fully forward, pull back, then let it centre.',
  roll: 'From centre, move roll fully right, fully left, then let it centre.',
  arm: 'Flip your arm switch or press a button once. Keep the sticks still.',
};
const label = role => role[0].toUpperCase() + role.slice(1);
const channel = a => a ? (a.source === 'buttons' ? 'Button ' : 'Axis ') + a.index : 'Keyboard';
const throttlePercent = v => Math.round((1 + v) * 50) + '%';
let close = null;
export function isCalibrationWizardOpen() { return !!close; }
export function closeCalibrationWizard() { close?.(); }

export function openCalibrationWizard(mapping, getPad = getActiveGamepad) {
  if (!mapping || close) return;
  const previous = document.activeElement;
  const base = mapping.exportData();
  const answers = [];
  let i = 0, capture, candidate, frame, online;
  let paintLive = () => {};
  const root = document.createElement('div');
  root.id = 'calibration-wizard';
  root.innerHTML = `
    <section class="cal-card" role="dialog" aria-modal="true" aria-labelledby="cal-title">
      <header><span>Radio setup</span><span class="cal-prog"></span>
        <button class="cal-close" aria-label="Cancel setup" title="Cancel setup (Esc)">×</button></header>
      <div class="cal-meter"></div>
      <p class="cal-radio"></p>
      <h2 tabindex="-1" id="cal-title"></h2>
      <p class="cal-instructions"></p>
      <div class="cal-body"></div>
      <div class="cal-feedback"><span id="cal-status" role="status"></span>
        <button class="cal-again">Reset step</button></div>
      <footer>
        <button class="cal-back">Back</button>
        <button class="cal-skip"></button>
        <button class="cal-next">Next</button>
      </footer>
    </section>`;
  document.body.appendChild(root);
  setSetupRadio(mapping.controllerId);
  setFlightDialog(root, true);
  const el = selector => root.querySelector(selector);
  const title = el('#cal-title'), description = el('.cal-instructions');
  const body = el('.cal-body'), status = el('#cal-status');
  const next = el('.cal-next'), keep = el('.cal-skip'), reset = el('.cal-again');
  el('.cal-radio').textContent = mapping.controllerId.replace(/\s*\(Vendor:.*$/i, '').trim();
  const updateText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

  function livePad() {
    const gp = getPad();
    // Never edit a new controller that inherited this USB slot. A reconnect
    // of the same model can continue with the already confirmed channels.
    return gp && gp.connected !== false && gp.id === mapping.controllerId &&
      gp.axes.length === mapping.axisCount && gp.buttons.length === mapping.buttonCount ? gp : null;
  }

  function review() {
    const draft = calibrationDraft(base, answers);
    const controls = steps.map(role => findControl(draft, role));
    title.textContent = 'Check your controls';
    description.textContent = 'Move both sticks. Up should raise throttle or pitch forward. Reverse any channel that moves the wrong way.';
    body.innerHTML = `
      <div class="cal-sticks" aria-hidden="true">
        <div><div class="cal-grid"><i></i></div>Yaw · Throttle</div>
        <div><div class="cal-grid"><i></i></div>Roll · Pitch</div>
      </div>
      <div class="cal-summary">${controls.map((a, index) => `
        <div><strong>${label(steps[index])}</strong><span>${channel(a)}</span><output></output>
        ${a && index < 4 ? `<label><input type="checkbox" data-reverse="${steps[index]}" ${a.inverted ? 'checked' : ''}> Reverse</label>` : ''}
        </div>`).join('')}</div>
      <p class="cal-changes"></p>`;
    const removed = [...base.axes, ...base.buttons].filter(a => a.role !== 'none' &&
      !steps.includes(a.role) && !findControl(draft, a.role)).map(a => a.role);
    el('.cal-changes').textContent = removed.length ? 'Replaces ' + removed.join(', ') + ' on the chosen channels.' : '';
    const outputs = body.querySelectorAll('output');
    const dots = body.querySelectorAll('.cal-grid i');
    const reverse = body.querySelectorAll('input');
    const values = [0, 0, 0, 0];
    const move = (dot, x, y) => {
      dot.style.left = (50 + x * 44) + '%';
      dot.style.top = (50 - y * 44) + '%';
    };
    paintLive = gp => {
      for (const box of reverse) {
        const a = controls[steps.indexOf(box.dataset.reverse)];
        a.inverted = draft.axes[a.index].inverted = box.checked;
      }
      for (let j = 0; j < 4; j++) {
        const a = controls[j];
        const raw = a ? readAxis(a, gp.axes[a.index]) : (j ? 0 : -1);
        values[j] = j ? applyDeadzone(raw) : raw;
        updateText(outputs[j], a ? (j ? Math.round(values[j]*100) + '%' : throttlePercent(raw)) : '—');
      }
      move(dots[0], values[1], values[0]);
      move(dots[1], values[3], values[2]);
      const arm = controls[4];
      updateText(outputs[4], !arm ? (keyLabel('toggleArm') || 'Unbound') :
        arm.source === 'buttons' ? (gp.buttons[arm.index].pressed ? 'On' : 'Off') :
          gp.axes[arm.index] > 0.5 ? 'High' : gp.axes[arm.index] < -0.5 ? 'Low' : 'Mid');
      next.disabled = (values[0] + 1) / 2 > 0.05;
      updateText(status, next.disabled ? 'Lower throttle to idle before saving.' :
        controls[0] ? 'Idle verified · Ready to save' : 'Keyboard throttle · Ready to save');
    };
    next.onclick = () => {
      const gp = livePad();
      if (!gp) return;
      paintLive(gp);
      if (next.disabled) return;
      const active = getControllerMapping();
      const target = active?.controllerId === mapping.controllerId ? active : mapping;
      target.applyPreset(draft);
      closeCalibrationWizard();
    };
  }

  function listen(gp, role) {
    title.textContent = role === 'arm' ? 'Arm switch' : label(role);
    description.textContent = instructions[role];
    const previousControl = findControl(calibrationDraft(base, answers), role);
    keep.textContent = previousControl ? 'Keep ' + channel(previousControl) : 'Use keyboard';
    keep.onclick = () => advance(previousControl);
    body.innerHTML = `
      <div class="cal-axes">${Array.from(gp.axes, (_, idx) => `
        <div><span>Axis ${idx}</span><div class="cal-line"><i></i></div><output></output></div>`).join('')}</div>
      ${role === 'arm' ? `<div class="cal-buttons">${Array.from(gp.buttons, (_, idx) => `<span>B${idx}</span>`).join('')}</div>` : ''}`;
    const rows = [...body.querySelectorAll('.cal-axes > div')].map(row =>
      ({ row, marker: row.querySelector('i'), out: row.querySelector('output') }));
    const buttons = body.querySelectorAll('.cal-buttons span');
    capture = beginCapture(gp);
    status.textContent = 'Listening for ' + (role === 'arm' ? 'a switch or button…' : 'a full sweep…');
    paintLive = pad => {
      if (!candidate || candidate.range) {
        const choice = sampleCapture(capture, pad, role);
        if (choice) candidate = choice;
      }
      for (const [j, { row, marker, out }] of rows.entries()) {
        const raw = pad.axes[j];
        marker.style.left = (raw + 1) * 50 + '%';
        updateText(out, raw.toFixed(2));
        row.classList.toggle('detected', candidate?.source === 'axes' && candidate.index === j);
      }
      buttons.forEach((b, j) => b.classList.toggle('pressed', pad.buttons[j].pressed));
      if (!candidate) return;
      const other = conflictFor(answers, candidate);
      next.disabled = !!(other || candidate.error);
      updateText(status, candidate.error || (other
        ? `${channel(candidate)} already controls ${other}. Reset to try again.`
        : `${channel(candidate)} · ${label(role)}${candidate.inverted ? ' · Reversed' : ''}`));
    };
    next.onclick = () => {
      if (!next.disabled && livePad()) advance(candidate);
    };
  }

  function render(gp) {
    const role = steps[i];
    candidate = null;
    online = !!gp;
    next.disabled = true;
    next.textContent = role ? (i === 4 ? 'Review' : 'Next') : 'Save controls';
    keep.hidden = reset.hidden = !role || !online;
    el('.cal-back').textContent = i ? 'Back' : 'Cancel';
    el('.cal-prog').textContent = role ? `${i + 1} / ${steps.length}` : 'Review';
    el('.cal-meter').style.setProperty('--progress', (role ? (i + 1) * 20 : 100) + '%');
    if (!online) {
      title.textContent = 'Radio disconnected';
      description.textContent = 'Reconnect the same radio and move a stick to continue. Confirmed steps are kept until you cancel.';
      status.textContent = 'Waiting for the original radio…';
      body.replaceChildren();
    } else if (role) listen(gp, role);
    else review();
    title.focus();
  }

  function advance(choice) {
    answers.push(choice);
    i++;
    render(livePad());
  }
  function tick() {
    const gp = livePad();
    if (!!gp !== online) render(gp);
    if (gp) paintLive(gp);
    frame = requestAnimationFrame(tick);
  }
  function keydown(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeCalibrationWizard();
  }
  close = () => {
    close = null;
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', keydown, true);
    setSetupRadio(null);
    setFlightDialog(root, false);
    root.remove();
    previous?.focus?.();
  };
  el('.cal-close').onclick = close;
  root.onclick = e => { if (e.target === root) closeCalibrationWizard(); };
  el('.cal-back').onclick = () => {
    if (!i) return closeCalibrationWizard();
    answers.pop();
    i--;
    render(livePad());
  };
  reset.onclick = () => render(livePad());
  window.addEventListener('keydown', keydown, true);
  render(livePad());
  tick();
}
