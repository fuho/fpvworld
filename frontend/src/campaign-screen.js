// Azores Circuit. Profiles own best times and medals. This view only selects
// a stage, and validates it again when the pilot presses Start.
import { setFlightDialog } from './input.js';
import { loadProfile } from './player-profile.js';
import { getJsonDroneName } from './drone-library.js';
import { coursePreview, previewSvg } from './course-preview.js';
import {
  CAMPAIGN_STAGES, campaignProgress, campaignTarget, getCampaignSummary,
  isCampaignComplete, nextCampaignStage,
} from './campaign.js';
import './campaign-screen.css';

let launch = null;
let close = null;
export function configureCampaign(callback) { launch = callback; }
const position = stage => CAMPAIGN_STAGES.findIndex(s => s.id === stage.id) + 1;
const twoDigits = num => String(num).padStart(2, '0');
const time = ms => (ms / 1000).toFixed(ms % 1000 ? 3 : 0) + ' s';

export function startCampaignStage(id, store = globalThis.localStorage) {
  const stage = campaignProgress(loadProfile(store), store).find(s => s.id === id);
  const target = campaignTarget(stage);
  if (!launch || !target || stage.status === 'locked') return false;
  close?.();
  launch(stage, target);
  return true;
}

export function campaignResult(id, profile, store = globalThis.localStorage) {
  if (!id) return null;
  const stages = campaignProgress(profile || loadProfile(store), store);
  const stage = stages.find(s => s.id === id);
  if (!stage) return null;
  const next = nextCampaignStage(stages, id);
  return {
    number: position(stage), total: stages.length,
    milestone: stage.droneUnlocked ? getJsonDroneName(stage.droneReward) : null,
    nextTitle: next?.title,
    advance: next ? () => startCampaignStage(next.id, store) : null,
    overview: () => showCampaignScreen(store),
  };
}

function stageArt(target) {
  if (target.challenge) {
    const trace = coursePreview(target.challenge.course.gates);
    return `<div class="cs-map">${previewSvg(trace)}</div>
      <p class="cs-stats">${trace.points.length} gates · ${Math.round(trace.length)} m between centres · ${Math.round(trace.climb)} m climb</p>`;
  }
  const drill = target.drill;
  const p = drill.params;
  const summary = p.boxHalfM ? `${2 * p.boxHalfM.x} m wide · ${p.holdDurationMs / 1000} s on target`
    : p.requiredGates ? `${p.requiredGates} gates · ${p.timeLimitMs / 1000} s limit`
      : `${p.minSpeedMs} m/s · ${p.holdDurationMs / 1000} s at speed`;
  return `<div class="cs-landscape"><span>Island</span></div><p class="cs-stats">${summary}</p>`;
}

export function showCampaignScreen(store = globalThis.localStorage) {
  if (close) { close(); return; }
  if (typeof document === 'undefined') return;
  const previous = document.activeElement;
  const stages = campaignProgress(loadProfile(store), store);
  const complete = isCampaignComplete(stages);
  const summary = getCampaignSummary(stages);
  const cleared = stages.filter(s => s.status === 'completed').length;
  const current = stages.findIndex(s => s.status === 'next');
  let selected = current < 0 ? stages.length - 1 : current;
  const panel = document.createElement('div');
  panel.id = 'campaign-screen-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'cs-title');
  panel.innerHTML = `
    <article class="cs-card">
      <header>
        <div><small>${complete ? 'Circuit complete' : 'Island campaign'}</small>
          <h1 id="cs-title">Azores Circuit</h1></div>
        <div class="cs-count">
          <strong>${cleared} / ${stages.length}</strong> cleared
          <div class="cs-track">${stages.map(s => `<i class="${s.status}"></i>`).join('')}</div>
        </div>
        <button id="cs-close" aria-label="Close circuit" title="Back to flight (Esc)">×</button>
      </header>
      <div class="cs-main">
        <div id="cs-rows" role="group" aria-label="Campaign stages">
          ${stages.map((s, i) => `
            <button type="button" class="cs-row ${s.status}" data-stage="${s.id}" aria-controls="cs-details">
              <span>${twoDigits(i+1)}</span> <strong>${s.title}</strong>
              <span class="cs-state ${s.earnedMedal || ''}">${s.earnedMedal || (s.status === 'next' ? 'Next' : 'Locked')}</span>
            </button>`).join('')}
        </div>
        <section id="cs-details" aria-live="polite"></section>
      </div>
      <footer>${complete
        ? `${summary.goldCount} gold · ${summary.silverCount} silver · ${summary.bronzeCount} bronze · Replay any stage to improve your best.`
        : 'Earn bronze or better to unlock the next stage. Your best times also count outside the circuit.'}</footer>
    </article>`;
  document.body.appendChild(panel);
  setFlightDialog(panel, true);
  const rows = [...panel.querySelectorAll('.cs-row')];
  const details = panel.querySelector('#cs-details');

  function select(index, focus = false) {
    selected = index;
    const stage = stages[index];
    const target = campaignTarget(stage);
    rows.forEach((row, i) => {
      row.setAttribute('aria-pressed', String(i === index));
      row.tabIndex = i === index ? 0 : -1;
    });
    const locked = stage.status === 'locked';
    const action = locked ? `Clear stage ${twoDigits(current + 1)} first` :
      (stage.status === 'completed' ? 'Replay' : 'Start') + (target.drill ? ' drill' : ' race');
    details.innerHTML = `
      <small>Stage ${twoDigits(index + 1)} · ${target.drill ? 'Training' : 'Time trial'}</small>
      <h2>${stage.title}</h2>
      <p class="cs-brief">${stage.brief}</p>
      ${stageArt(target)}
      <div class="cs-tiers">${['bronze','silver','gold'].map(medal => `
        <span><i class="${medal}"></i>${medal}<b>${time(target.tiers[medal])}</b></span>`).join('')}</div>
      <p class="cs-record">${stage.bestMs ? `Best ${time(stage.bestMs)}` : 'No time yet'}
        ${stage.droneReward ? ` · ${stage.droneUnlocked ? 'Earned' : 'Reward'} · ${getJsonDroneName(stage.droneReward)}` : ''}</p>
      <button id="cs-start" type="button" ${locked ? 'disabled' : ''}>${action}${locked ? '' : ' →'}</button>`;
    details.querySelector('#cs-start').onclick = () => startCampaignStage(stage.id, store);
    details.scrollTop = 0;
    if (focus) rows[index].focus({ preventScroll: true });
    rows[index].scrollIntoView({ block: 'nearest' });
  }

  function keydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    const direction = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (direction) {
      event.preventDefault();
      select(Math.max(0, Math.min(stages.length-1, selected + direction)), true);
    }
    if (event.key === 'Enter' && rows[selected] === event.target) {
      event.preventDefault();
      details.querySelector('#cs-start').click();
    }
  }
  close = () => {
    close = null;
    setFlightDialog(panel, false);
    panel.remove();
    previous?.focus?.();
  };
  panel.addEventListener('keydown', keydown);
  panel.querySelector('#cs-close').onclick = close;
  panel.onclick = e => { if (e.target === panel) close(); };
  rows.forEach((row, i) => { row.onclick = () => select(i, true); });
  select(selected);
  details.querySelector('#cs-start').focus({ preventScroll: true });
}
