import { coursePreview, previewSvg } from './course-preview.js';
import { isTurnMarker } from './gate-types.js';
import { setFlightDialog } from './input.js';
import { actionForEvent, keyLabel } from './keyboard-bindings.js';
import { formatSplitDelta } from './race-modes.js';

const seconds = ms => (ms / 1000).toFixed(3) + ' s';
const leg = i => 'G' + (i + 1) + ' → G' + (i + 2);

function element(tag, parent, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  parent.appendChild(el);
  return el;
}

function button(parent, id, label, action) {
  const el = element('button', parent, null, label);
  el.type = 'button';
  el.id = id;
  el.addEventListener('click', action);
  return el;
}

export function addSectorPicker(parent, plan, launch) {
  const section = element('section', parent, 'sector-picker');
  const { gates, sectors, suggested, loss } = plan;
  element('h2', section, null, 'Practice a sector');
  element('p', section, null, (loss ? 'Most time lost vs PB' : 'Longest sector') + ' · ' + leg(suggested));
  const map = element('div', section, 'sector-route');
  const preview = coursePreview(gates, { width: 350, height: 128 });
  map.innerHTML = previewSvg(preview);
  const title = element('div', section, 'sector-row sector-header');
  for (const text of ['Gates', 'This lap', 'vs PB']) element('span', title, null, text);
  const list = element('div', section, 'sector-list');
  const rows = sectors.map(({ index, sectorMs, deltaMs }) => {
    const row = button(list, 'sector-' + index, '', () => select(index));
    row.className = 'sector-row';
    element('span', row, null, leg(index));
    element('span', row, null, seconds(sectorMs));
    element('span', row, deltaMs > 0 ? 'lost' : deltaMs < 0 ? 'gained' : '',
      deltaMs === null ? '—' : formatSplitDelta(deltaMs));
    return row;
  });
  let selected;
  const start = button(section, 'practice-sector', '', () => launch(selected));
  element('p', section, 'sector-note', 'Practice times stay off the leaderboard.');
  function select(index) {
    selected = index;
    rows.forEach((row, i) => row.setAttribute('aria-pressed', i === index ? 'true' : 'false'));
    start.textContent = 'Practice ' + leg(index);
    const [a, b] = preview.points.slice(index, index + 2);
    const svg = map.querySelector('svg');
    svg.querySelector('.sector-highlight')?.remove();
    // Only numeric coordinates from the course projection go into the SVG.
    svg.insertAdjacentHTML('beforeend', `<g class="sector-highlight" stroke="#ffc36d" fill="#192637">
      <path d="M${a.join(' ')}L${b.join(' ')}" stroke-width="5"/>
      <circle cx="${a[0]}" cy="${a[1]}" r="6" stroke-width="3"/>
      <circle cx="${b[0]}" cy="${b[1]}" r="7" stroke-width="3" fill="#ffc36d"/>
    </g>`);
  }
  select(suggested);
  return () => {
    const row = rows[suggested];
    list.scrollTop = row.offsetTop - (list.clientHeight - row.clientHeight) / 2;
  };
}

function shortcut(action, label) {
  const key = keyLabel(action);
  return key ? key + ' ' + label : '';
}

function instruction(session, armed, throttle, radio) {
  if (session.holding) {
    if (!armed) return throttle > 0.05 ? 'Lower throttle to arm' :
      radio ? 'Arm at idle' : (shortcut('toggleArm', 'to arm') || 'Arm at idle');
    const lift = radio ? 'Raise throttle' : 'Hold W';
    return lift + ' to ' + Math.round(session.launchThrottle * 100) + '% to launch';
  }
  const i = session.nextGate, gate = session.plan.gates[i];
  const action = isTurnMarker(gate)
    ? 'Keep flag on your ' + gate.side
    : 'Cross gate ' + (i + 1);
  return action + (session.tracker.running ? ' to finish' : ' to start');
}

export class SectorView {
  constructor({ retry, next, race, leave }) {
    this.actions = { retry, next, race, leave };
    this.hud = element('div', document.body, 'sector-hud');
    this.label = element('div', this.hud);
    this.prompt = element('strong', this.hud);
    this.hint = element('div', this.hud);
    this.key = e => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      const action = actionForEvent(e);
      if (e.key === 'Escape') leave();
      else if (action === 'reset') retry();
      else if (action === 'quickRestartRace') race();
      else return;
      e.preventDefault();
    };
  }

  update(session, now, armed, throttle, radio) {
    if (session.result) return;
    const label = 'Practice  ·  ' + leg(session.index) + '  ·  ' +
      (session.ghost?.length >= 2 ? 'Ghost ' : 'Target ') + seconds(session.targetMs);
    const timer = session.tracker.running ? seconds(session.tracker.currentLapMs(now)) + '  ·  ' : '';
    const prompt = timer + instruction(session, armed, throttle, radio);
    if (this.label.textContent !== label) this.label.textContent = label;
    if (this.prompt.textContent !== prompt) this.prompt.textContent = prompt;
    const hint = [shortcut('reset', 'retry'), shortcut('quickRestartRace', 'full race')].filter(Boolean).join('  ·  ');
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
  }

  finish(session) {
    this.hud.hidden = true;
    const { index, result, record, plan } = session;
    const { ms, reason, deltaMs } = result;
    this.overlay = element('div', document.body, 'sector-result');
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', 'Practice result');
    setFlightDialog(this.overlay, true);
    const card = element('section', this.overlay);
    element('div', card, null, 'Sector practice  ·  ' + leg(index));
    element('h2', card, null, reason || seconds(ms));
    if (deltaMs !== null) {
      element('strong', card, deltaMs > 0 ? 'lost' : 'gained',
        formatSplitDelta(deltaMs) + ' s vs target  ·  ' + seconds(session.targetMs));
    }
    const stats = element('div', card, 'sector-stats');
    for (const [label, value] of [['Attempts', record.attempts], ['Clean streak', record.streak],
      ['Best', record.bestMs === null ? '—' : seconds(record.bestMs)]]) {
      const field = element('div', stats, null, label);
      element('strong', field, null, String(value));
    }
    const retry = button(card, 'sector-retry', 'Retry ' + leg(index), this.actions.retry);
    if (plan.sectors.length > 1) {
      const next = (index + 1) % plan.sectors.length;
      button(card, 'sector-next', 'Next sector  ·  ' + leg(next), () => this.actions.next(next));
    }
    button(card, 'sector-race', 'Restart full race', this.actions.race);
    button(card, 'sector-leave', 'Free flight', this.actions.leave);
    element('p', card, 'sector-note', 'Practice only  ·  Leaderboard unchanged');
    window.addEventListener('keydown', this.key);
    retry.focus();
  }

  reset() {
    this.hud.hidden = false;
    window.removeEventListener('keydown', this.key);
    if (!this.overlay) return;
    setFlightDialog(this.overlay, false);
    this.overlay.remove();
    this.overlay = null;
  }

  destroy() {
    this.reset();
    this.hud.remove();
  }
}
