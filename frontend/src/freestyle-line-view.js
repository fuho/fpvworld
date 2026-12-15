import { setFlightDialog } from './input.js';
import { actionForEvent, keyLabel } from './keyboard-bindings.js';
import { TRICK_DEFS } from './freestyle-score.js';

function el(tag, parent, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  if (parent) parent.appendChild(node);
  return node;
}

function btn(parent, id, label, action, className, blurOnClick = false) {
  const node = el('button', parent, className, label);
  node.type = 'button';
  if (id) node.id = id;
  node.addEventListener('click', () => {
    if (blurOnClick) node.blur();
    action();
  });
  return node;
}

function shortcut(action, label) {
  const key = keyLabel(action);
  return key ? `${key} ${label}` : '';
}

function instruction(session, armed, throttle, radio) {
  if (session.holding) {
    if (!armed) {
      return throttle > 0.05
        ? 'Lower throttle to arm'
        : radio ? 'Arm at idle' : (shortcut('toggleArm', 'to arm') || 'Arm at idle');
    }
    const lift = radio ? 'Raise throttle' : 'Hold W';
    return `${lift} to ${Math.round(session.launchThrottle * 100)}% to launch`;
  }
  const remaining = session.objectives.find((o) => !o.done);
  if (!remaining) return 'Clean line! Hold smooth to finish…';
  return remaining.label;
}

export class FreestyleLineView {
  constructor(line, actions) {
    this.line = line;
    this.actions = actions; // { retry, demo, replayBest, fly, toggleCamera, trickline, leave }
    this.calloutHideAt = 0;

    this.hud = el('div', document.body, 'fline-hud');
    this.hud.id = 'freestyle-line-hud';
    const head = el('div', this.hud, 'fline-head');
    el('span', head, null, 'FREESTYLE LINE');
    el('strong', head, null, line.title);
    this.scoreEl = el('span', head, null, '');

    this.promptEl = el('div', this.hud, 'fline-prompt', '');
    this.goalsEl = el('div', this.hud, 'fline-goals');

    const row = el('div', this.hud, 'fline-actions');
    this.demoBtn = btn(row, 'fline-demo-btn', 'Watch demo', () => this.actions.demo(), null, true);
    this.replayBtn = btn(row, 'fline-replay-btn', 'Replay best', () => this.actions.replayBest(), null, true);
    this.replayBtn.hidden = true;
    this.tricksBtn = btn(row, 'fline-tricks-btn', 'Tricks', () => {
      this.tricksPanel.hidden = !this.tricksPanel.hidden;
    }, null, true);
    this.leaveBtn = btn(row, 'fline-exit-btn', 'Exit', () => this.actions.leave(), null, true);
    this.hintEl = el('span', row, 'fline-hint', '');

    this.tricksPanel = el('div', this.hud, 'fline-tricks');
    this.tricksPanel.id = 'fline-tricks-panel';
    this.tricksPanel.hidden = true;
    for (const def of Object.values(TRICK_DEFS)) {
      const item = el('div', this.tricksPanel, 'fline-trick-item');
      el('b', item, null, def.label);
      el('em', item, null, `+${def.points}`);
      el('small', item, null, def.hint);
    }

    this.calloutEl = el('div', document.body, 'fline-callout');
    this.calloutEl.id = 'freestyle-line-callout';

    this.playbackEl = el('div', document.body, 'fline-playback');
    this.playbackEl.id = 'freestyle-line-playback';
    this.playbackEl.hidden = true;
    const pbTop = el('div', this.playbackEl, 'fline-pb-top');
    const pbLeft = el('div', pbTop);
    this.pbTagEl = el('span', pbLeft, 'fline-pb-tag', '');
    this.pbTitleEl = el('span', pbLeft, 'fline-pb-title', '');
    this.pbTimeEl = el('span', pbTop, 'fline-pb-time', '0.0s / 0.0s');
    const pbBar = el('div', this.playbackEl, 'fline-pb-bar');
    this.pbFillEl = el('div', pbBar, 'fline-pb-fill');
    const pbControls = el('div', this.playbackEl, 'fline-pb-controls');
    this.pbFlyBtn = btn(pbControls, 'fline-pb-fly', 'Fly this line', () => this.actions.fly(), 'primary', true);
    this.pbRestartBtn = btn(pbControls, 'fline-pb-restart', 'Play again', () => this.actions.restartPlayback(), null, true);
    this.pbCamBtn = btn(pbControls, 'fline-pb-cam', 'View: Chase', () => this.actions.toggleCamera(), null, true);
    btn(pbControls, 'fline-pb-exit', 'Exit', () => this.actions.leave(), null, true);

    this.overlay = null;
    this.onResultKey = (e) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      const action = actionForEvent(e);
      if (e.key === 'Escape') this.actions.leave();
      else if (action === 'reset') this.actions.retry();
      else return;
      e.preventDefault();
    };
  }

  flashTrick(ev, nowMs) {
    const mult = ev.multiplier > 1 ? `  x${ev.multiplier}` : '';
    this.calloutEl.textContent = `${ev.label}  +${ev.points}${mult}`;
    this.calloutEl.style.color = ev.accent || '#fbbf24';
    this.calloutEl.style.opacity = '1';
    this.calloutHideAt = nowMs + 1000;
  }

  showPlayback(kind, title, cameraLabel = 'Chase') {
    this.clearResult();
    this.hud.hidden = true;
    this.playbackEl.hidden = false;
    this.pbTagEl.textContent = kind === 'best' ? 'BEST CLEAN LINE  ·  ' : 'DEMONSTRATION  ·  ';
    this.pbTitleEl.textContent = title || this.line.title;
    this.pbCamBtn.textContent = `View: ${cameraLabel}`;
    this.pbFillEl.style.width = '0%';
  }

  updatePlayback(frame, cameraLabel) {
    if (this.playbackEl.hidden || !frame) return;
    this.pbTimeEl.textContent = `${frame.elapsed.toFixed(1)}s / ${frame.duration.toFixed(1)}s`;
    this.pbFillEl.style.width = `${Math.round(frame.progress * 100)}%`;
    if (cameraLabel) this.pbCamBtn.textContent = `View: ${cameraLabel}`;
  }

  hidePlayback() {
    this.playbackEl.hidden = true;
    this.hud.hidden = false;
  }

  update(session, nowMs, armed, throttle, radio) {
    if (this.calloutHideAt && nowMs > this.calloutHideAt) {
      this.calloutEl.style.opacity = '0';
      this.calloutHideAt = 0;
    }
    if (session.result || !this.playbackEl.hidden) return;

    const score = Math.round(session.scorer.getScore());
    const best = session.best ? `  ·  Best ${session.best.score}` : '';
    const scoreText = (score > 0 ? `${score} pts` : '') + best;
    if (this.scoreEl.textContent !== scoreText) this.scoreEl.textContent = scoreText;

    const prompt = instruction(session, armed, throttle, radio);
    if (this.promptEl.textContent !== prompt) this.promptEl.textContent = prompt;

    const goalsSig = session.objectives.map((o) => `${o.done ? 1 : 0}:${o.label}`).join('|');
    if (this.goalsEl.dataset.sig !== goalsSig) {
      this.goalsEl.dataset.sig = goalsSig;
      this.goalsEl.replaceChildren(...session.objectives.map((o) => {
        const chip = document.createElement('span');
        chip.className = 'fline-goal' + (o.done ? ' done' : '');
        chip.textContent = `${o.done ? '✓' : '○'} ${o.label}`;
        return chip;
      }));
    }

    this.replayBtn.hidden = !session.best;
    const hint = [shortcut('reset', 'retry'), 'Esc exit'].filter(Boolean).join(' · ');
    if (this.hintEl.textContent !== hint) this.hintEl.textContent = hint;
  }

  finish(session) {
    this.clearResult();
    this.hud.hidden = true;
    this.playbackEl.hidden = true;
    const { result, best, attempts, streak, line } = session;

    this.overlay = el('div', document.body, 'fline-result');
    this.overlay.id = 'freestyle-line-result';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', 'Freestyle line result');
    setFlightDialog(this.overlay, true);

    const card = el('section', this.overlay);
    el('div', card, 'fline-sub', `Freestyle line  ·  ${line.title}`);
    el('h2', card, null, result.completed ? `${result.score} pts` : result.reason);
    if (result.completed) {
      const badge = result.improved
        ? 'New best clean line saved!'
        : result.reason || `Clean line · ${(result.durationMs / 1000).toFixed(1)} s`;
      el('span', card, 'fline-badge', badge);
    }

    const stats = el('div', card, 'fline-stats');
    for (const [label, value] of [
      ['Attempts', attempts],
      ['Clean streak', streak],
      ['Best clean', best ? `${best.score} pts` : '—'],
    ]) {
      const col = el('div', stats, null, label);
      el('strong', col, null, String(value));
    }

    const retry = btn(card, 'fline-retry', 'Retry line', () => this.actions.retry(), 'primary');
    if (best) {
      btn(card, 'fline-result-replay', 'Replay best clean line', () => this.actions.replayBest());
    }
    btn(card, 'fline-result-demo', 'Watch demonstration', () => this.actions.demo());
    btn(card, 'fline-result-trickline', 'Timed Trickline (2 min)', () => this.actions.trickline());
    btn(card, 'fline-result-leave', 'Free flight', () => this.actions.leave());
    el('p', card, 'fline-note', line.brief);

    window.addEventListener('keydown', this.onResultKey);
    retry.focus();
  }

  clearResult() {
    window.removeEventListener('keydown', this.onResultKey);
    if (!this.overlay) return;
    setFlightDialog(this.overlay, false);
    this.overlay.remove();
    this.overlay = null;
  }

  reset() {
    this.clearResult();
    this.playbackEl.hidden = true;
    this.hud.hidden = false;
    this.calloutEl.style.opacity = '0';
    this.calloutHideAt = 0;
  }

  destroy() {
    this.clearResult();
    this.hud.remove();
    this.playbackEl.remove();
    this.calloutEl.remove();
  }
}
