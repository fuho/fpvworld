// campaign-screen.js — Azores Circuit campaign panel (DOM layer)
//
// Reads player-profile + campaignData, renders a list of stages with
// locked/next/done + earned medal. Milestone drone rewards unlock automatically
// when a stage is first completed. Shows a completion summary when all stages
// are cleared.
//
// Toggle behaviour: calling showCampaignScreen() when the panel is already open
// closes it (same pattern as showPlayerProfile).
//
// Guard: DOM work is deferred — this file is safe to import in headless tests
// as long as showCampaignScreen() is not called.

import { loadProfile } from './player-profile.js';
import {
  CAMPAIGN_STAGES,
  getCampaignStatus,
  isCampaignComplete,
  getCampaignSummary,
  applyDroneRewards,
  loadCampaignData,
  saveCampaignData,
  MEDAL_GLYPH,
} from './campaign.js';

const PANEL_ID = 'campaign-screen-panel';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function _medalCell(medal) {
  if (!medal) return '<span style="color:#444">—</span>';
  return `<span title="${medal}">${MEDAL_GLYPH[medal] ?? medal}</span>`;
}

function _statusIcon(status) {
  if (status === 'completed') return '<span style="color:#4cff7a">✓</span>';
  if (status === 'next')      return '<span style="color:#00e0ff">▶</span>';
  return '<span style="color:#555">🔒</span>';
}

function _typeLabel(type) {
  return type === 'drill' ? 'Drill' : 'Race';
}

// ---------------------------------------------------------------------------
// Panel builder
// ---------------------------------------------------------------------------

function _buildPanel(profile, campaignData) {
  const statuses = getCampaignStatus(profile, campaignData);
  const complete = isCampaignComplete(statuses);
  const summary  = complete ? getCampaignSummary(statuses) : null;

  // Rows
  const rows = statuses.map((s, i) => {
    const locked = s.status === 'locked';
    const rowStyle = locked
      ? 'opacity:0.45;'
      : '';
    const rewardHtml = s.droneReward
      ? `<span title="Drone reward: ${s.droneReward}" style="color:${s.droneUnlocked ? '#ffd700' : '#555'};margin-left:6px">${s.droneUnlocked ? '🚁' : '🔒'}</span>`
      : '';
    return `
      <div class="cs-row" style="display:flex;align-items:center;padding:5px 4px;border-bottom:1px solid #1a1a40;gap:6px;${rowStyle}">
        <span style="min-width:18px;text-align:center">${i + 1}</span>
        <span style="min-width:16px;text-align:center">${_statusIcon(s.status)}</span>
        <span style="flex:1;color:#e8f0ff">${s.title}</span>
        <span style="min-width:36px;text-align:center;font-size:11px;color:#7a9cc2">${_typeLabel(s.type)}</span>
        <span style="min-width:22px;text-align:center">${_medalCell(s.earnedMedal)}</span>
        ${rewardHtml}
      </div>`;
  }).join('');

  // Completion banner
  const completionHtml = complete && summary ? `
    <div style="margin-top:12px;padding:10px;background:#0a2a10;border:1px solid #4cff7a;border-radius:6px;color:#4cff7a;text-align:center">
      <div style="font-size:14px;font-weight:bold;letter-spacing:0.08em">🏆 AZORES CIRCUIT COMPLETE</div>
      <div style="margin-top:6px;font-size:12px;color:#c0ffd8">
        ${MEDAL_GLYPH.gold} ×${summary.goldCount}
        &nbsp;${MEDAL_GLYPH.silver} ×${summary.silverCount}
        &nbsp;${MEDAL_GLYPH.bronze} ×${summary.bronzeCount}
      </div>
      ${summary.droneUnlocks.length ? `<div style="margin-top:6px;font-size:11px;color:#ffd700">Drones unlocked: ${summary.droneUnlocks.join(', ')}</div>` : ''}
    </div>` : '';

  // Legend
  const legendHtml = `
    <div style="display:flex;gap:14px;font-size:11px;color:#7a9cc2;margin-bottom:8px">
      <span>▶ = next</span>
      <span>✓ = done</span>
      <span>🔒 = locked</span>
      <span>🚁 = drone reward</span>
    </div>`;

  return { rows, completionHtml, legendHtml };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/// Toggle the campaign screen panel. Idempotent — calling while open closes.
export function showCampaignScreen(store = globalThis.localStorage) {
  const existing = typeof document !== 'undefined' && document.getElementById(PANEL_ID);
  if (existing) { existing.parentNode?.removeChild(existing); return; }
  if (typeof document === 'undefined') return;

  const profile = loadProfile(store);
  const campaignData = loadCampaignData(store);

  // Unlock any newly-earned drone rewards and persist.
  const statuses = getCampaignStatus(profile, campaignData);
  const newUnlocks = applyDroneRewards(statuses, campaignData);
  if (newUnlocks.length) saveCampaignData(campaignData, store);

  const { rows, completionHtml, legendHtml } = _buildPanel(profile, campaignData);

  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  Object.assign(panel.style, {
    position: 'fixed',
    top: '50%', left: '50%',
    transform: 'translate(-50%, -50%)',
    background: 'rgba(8, 10, 28, 0.97)',
    border: '1px solid #2a2a6a',
    borderRadius: '8px',
    padding: '16px 20px',
    minWidth: '370px',
    maxWidth: '480px',
    maxHeight: '80vh',
    overflowY: 'auto',
    color: '#cfe3ff',
    fontFamily: '"Courier New", monospace',
    fontSize: '13px',
    zIndex: '9500',
    pointerEvents: 'auto',
  });

  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <span style="font-weight:bold;letter-spacing:0.12em;color:#00e0ff">AZORES CIRCUIT</span>
      <button id="cs-close" style="background:none;border:none;color:#778;font-size:16px;cursor:pointer">&#x2715;</button>
    </div>
    <div style="color:#7a9cc2;font-size:11px;margin-bottom:10px">Complete each stage to unlock the next. Hit bronze or better to clear.</div>
    ${legendHtml}
    <div id="cs-rows">${rows}</div>
    ${completionHtml}
  `;

  const container = document.getElementById('ui-overlay') || document.body;
  container.appendChild(panel);

  panel.querySelector('#cs-close').addEventListener('click', () => {
    panel.parentNode?.removeChild(panel);
  });

  const onKey = (e) => {
    if (e.key === 'Escape') {
      panel.parentNode?.removeChild(panel);
      window.removeEventListener('keydown', onKey);
    }
  };
  window.addEventListener('keydown', onKey);
}
