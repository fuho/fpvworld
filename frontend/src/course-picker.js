// Browse local and remote courses without touching the live world. Changing
// venues is committed only on Start, through the same tab handoff as Fly.
import { getRuntime } from './app-runtime.js';
import { setFlightDialog } from './input.js';
import { loadCourses, deserializeCourse } from './gate-editor.js';
import { sceneFromQuery } from './venue.js';
import { VENUES } from './flight-menu.js';
import { leaderboardMode, RaceMode } from './race-modes.js';
import { RaceRuleset } from './race-start.js';
import { TINY_COURSE_ID, isTinyDrone } from './bundled-challenges/index.js';
import { loadLeaderboard } from './leaderboard.js';
import { MEDAL_GLYPH, medalFor } from './training-medals.js';
import { formatLapTime } from './race.js';
import { SPEC_CLASSES, classForDrone } from './spec-class.js';
import { loadGateCollisionMode, saveGateCollisionMode, areGatesVirtual } from './gate-collision-mode.js';
import { coursePreview, previewSvg, elevationProfile, elevationSvg } from './course-preview.js';
import { bestGhostEntry, courseStandings, challengesAt, loadAlderCourse } from './course-catalog.js';
import './course-picker.css';

const MODE_OPTIONS = [
  { label: 'Time trial', mode: RaceMode.TIME_TRIAL, laps: 1 },
  { label: '3-lap race', mode: RaceMode.N_LAPS, laps: 3 },
  { label: '5-lap race', mode: RaceMode.N_LAPS, laps: 5 },
  { label: 'Gate rush', mode: RaceMode.GATE_RUSH, laps: 1 },
  { label: 'Elimination', mode: RaceMode.ELIMINATION, laps: 1 },
];

export function _boardHasGhostForCourse(board, name, mode, boardClass) {
  return !!_getBestGhostSamples(board, name, mode, boardClass);
}

export function _getBestGhostSamples(board, name, mode, boardClass) {
  return bestGhostEntry(courseStandings(board, name, mode, boardClass))?.ghost ?? null;
}

export function _buildPbLine(pb, tiers) {
  if (!Number.isFinite(pb?.lapMs)) return '';
  const medal = tiers && medalFor(pb.lapMs, tiers);
  return 'Your best: ' + (medal ? MEDAL_GLYPH[medal] + ' ' : '') + formatLapTime(pb.lapMs);
}

let panelEl = null;

export function hideCoursePicker() {
  if (!panelEl) return;
  setFlightDialog(panelEl, false);
  panelEl.close();
  panelEl.remove();
  panelEl = null;
}

export function showCoursePicker(onStart, onChallenge) {
  if (panelEl) return;
  panelEl = document.createElement('dialog');
  panelEl.id = 'course-picker-panel';
  panelEl.setAttribute('aria-labelledby', 'cp-title');
  panelEl.addEventListener('cancel', e => {
    e.preventDefault();
    hideCoursePicker();
  });
  const craft = getRuntime('fpvActiveDrone')?.();
  const spec = classForDrone(craft);
  const draft = {
    onStart, onChallenge, craft, scene: sceneFromQuery(window.location.search),
    tab: 'challenges', boardClass: spec === 'Open' ? 'All' : spec,
    ruleset: RaceRuleset.STRICT, gateMode: loadGateCollisionMode(), modeIndex: 0,
    selected: new Map(),
  };
  document.body.appendChild(panelEl);
  _render(draft);
  setFlightDialog(panelEl, true);
  panelEl.showModal();
}

function _render(draft) {
  const saved = draft.tab === 'mycourses';
  panelEl.innerHTML = `
    <header>
      <h1 id="cp-title">Race</h1>
      <nav aria-label="Course source">
        <button id="cp-tab-challenges" aria-pressed="${!saved}">Challenges</button>
        <button id="cp-tab-mycourses" aria-pressed="${saved}">My courses</button>
      </nav>
      <span class="cp-quad"></span>
      <button id="cp-cancel" aria-label="Close course picker" title="Close (Esc)">×</button>
    </header>
    <div class="cp-sites" aria-label="Flying site" ${saved ? 'hidden' : ''}>
      ${VENUES.map(site => `<button data-venue="${site.id}" aria-pressed="${draft.scene === site.id}"
          style="background-image:linear-gradient(12deg,#061321ea,#03152033),url('/venues/${site.id}.webp')">${site.name}</button>`).join('')}
    </div>
    <div class="cp-main"></div>
    <footer>
      <label>Missed gates<select id="cp-ruleset">
        <option value="strict">Go back</option><option value="+5s">+5 s per gate</option>
      </select></label>
      <label>Gate frames<select id="cp-gate-collision">
        <option value="auto">Auto</option><option value="virtual">Virtual</option><option value="physical">Solid</option>
      </select></label>
      <label>Leaderboard<select id="cp-spec-class">
        ${SPEC_CLASSES.map(c => `<option value="${c}">${c === 'All' ? 'All classes' : c}</option>`).join('')}
      </select></label>
      <div class="cp-actions"></div>
    </footer>`;
  panelEl.querySelector('.cp-quad').textContent = draft.craft?.name ?? '';
  const errLine = document.createElement('div');
  errLine.id = 'cp-error';
  errLine.setAttribute('role', 'alert');
  panelEl.appendChild(errLine);

  const switchTab = tab => {
    if (draft.tab === tab) return;
    draft.tab = tab;
    _render(draft);
    panelEl.querySelector('#cp-tab-' + tab).focus();
  };
  panelEl.querySelector('#cp-tab-challenges').addEventListener('click', () => switchTab('challenges'));
  panelEl.querySelector('#cp-tab-mycourses').addEventListener('click', () => switchTab('mycourses'));
  for (const [id, key] of [['cp-ruleset','ruleset'], ['cp-gate-collision','gateMode'], ['cp-spec-class','boardClass']]) {
    const input = panelEl.querySelector('#' + id);
    input.value = draft[key];
    input.onchange = () => {
      draft[key] = input.value;
      if (key !== 'ruleset') draft.refresh?.();
    };
  }
  draft.refresh = null;
  if (saved && !Object.keys(loadCourses(window.localStorage)).length) {
    _renderEmpty();
    return;
  }
  panelEl.querySelector('#cp-cancel').onclick = hideCoursePicker;
  if (saved) {
    _renderMyCourses(draft);
    return;
  }
  for (const button of panelEl.querySelectorAll('[data-venue]')) {
    button.onclick = () => {
      draft.scene = button.dataset.venue;
      for (const site of panelEl.querySelectorAll('[data-venue]')) {
        site.setAttribute('aria-pressed', String(site === button));
      }
      _renderChallenges(draft);
    };
  }
  _renderChallenges(draft);
}

function _renderEmpty() {
  panelEl.querySelector('.cp-main').innerHTML = `<section class="cp-empty">
    <h2>No saved courses yet</h2>
    <p>Open Tools → Gate / course editor to build and save a course.</p>
  </section>`;
  panelEl.querySelector('footer').hidden = true;
  panelEl.querySelector('#cp-cancel').addEventListener('click', hideCoursePicker);
}

function showPreview(element, course, category, draft, tiers = null, description = '') {
  const trace = coursePreview(course.gates);
  const virtual = areGatesVirtual(draft.gateMode, category);
  element.innerHTML = `
    <div class="cp-kicker"></div>
    <h2></h2>
    <p class="cp-description"></p>
    <div class="cp-map"></div>
    <div class="cp-stats"><span>${course.gates.length} gates · ${Math.round(trace.length)} m · ${Math.round(trace.climb)} m climb</span>
      <button class="cp-chart-toggle" type="button"></button>
    </div>
    ${tiers ? `<div class="cp-tiers">${['bronze', 'silver', 'gold'].map(medal =>
      `<span><i class="cp-${medal}"></i>${medal} <b>${tiers[medal] / 1000} s</b></span>`).join('')}</div>` : ''}
    <div class="cp-record"></div>`;
  element.querySelector('.cp-kicker').textContent = category + ' · ' + (virtual ? 'Virtual gates' : 'Solid gates');
  element.querySelector('h2').textContent = course.name;
  element.querySelector('.cp-description').textContent = description;
  const chart = element.querySelector('.cp-map');
  const toggle = element.querySelector('.cp-chart-toggle');
  const showChart = () => {
    chart.innerHTML = draft.elevation ? elevationSvg(elevationProfile(course.gates)) : previewSvg(trace);
    toggle.textContent = draft.elevation ? 'Show route' : 'Gate heights';
    toggle.setAttribute('aria-pressed', String(!!draft.elevation));
  };
  toggle.onclick = () => { draft.elevation = !draft.elevation; showChart(); };
  showChart();
  element.scrollTop = 0;
}

function showRecord(element, rows, tiers, ghostButton) {
  const best = rows[0], line = bestGhostEntry(rows);
  element.querySelector('.cp-record').textContent = best
    ? _buildPbLine(best, tiers) + ' · ' + best.droneName
    : 'No time in this class yet';
  ghostButton.hidden = !line;
  ghostButton.title = line ? line.droneName + ' · ' + formatLapTime(line.lapMs) : '';
}

async function _renderChallenges(draft) {
  const main = panelEl.querySelector('.cp-main');
  const actions = panelEl.querySelector('.cp-actions');
  const error = panelEl.querySelector('#cp-error');
  error.textContent = '';
  actions.replaceChildren();
  draft.refresh = null;
  const { scene } = draft;
  let alderCourse;
  if (scene === 'alder') {
    main.textContent = 'Loading valley route…';
    try {
      alderCourse = await loadAlderCourse();
    } catch {
      if (main.isConnected && draft.scene === scene) main.textContent = 'Cannot load this route. Select Alder Valley to retry.';
      return;
    }
    if (!main.isConnected || draft.scene !== scene) return;
  }
  const catalog = challengesAt(scene, alderCourse);
  let current = draft.selected.get(scene) ?? catalog[0];
  const board = loadLeaderboard();
  const tiny = isTinyDrone(draft.craft);
  main.innerHTML = '<div id="cp-challenge-list" aria-label="Courses"></div><section class="cp-details" aria-live="polite"></section>';
  const list = main.querySelector('#cp-challenge-list');
  const details = main.querySelector('.cp-details');
  actions.innerHTML = '<button class="cp-race-ghost">Race ghost</button><button class="cp-challenge-start cp-primary">Start race</button>';
  const start = actions.querySelector('.cp-challenge-start');
  const ghost = actions.querySelector('.cp-race-ghost');
  for (const [i, challenge] of catalog.entries()) {
    const button = document.createElement('button');
    button.className = 'cp-route';
    button.dataset.id = challenge.id;
    if (catalog.length <= 3) {
      button.classList.add('cp-featured');
      button.innerHTML = '<span></span><strong></strong><div class="cp-thumb">' +
        previewSvg(coursePreview(challenge.course.gates)) + '</div><small></small>';
    } else button.innerHTML = '<span></span><strong></strong><small></small>';
    button.firstChild.textContent = String(i + 1).padStart(2, '0');
    button.querySelector('strong').textContent = challenge.course.name;
    button.onclick = () => {
      current = challenge;
      draft.selected.set(scene, current);
      draft.refresh();
    };
    list.appendChild(button);
  }
  draft.refresh = () => {
    error.textContent = '';
    for (const [i, button] of Array.from(list.children).entries()) {
      const c = catalog[i];
      button.setAttribute('aria-pressed', String(c === current));
      const best = courseStandings(board, c.course.name, RaceMode.TIME_TRIAL, draft.boardClass)[0];
      const medal = best && medalFor(best.lapMs, c.tiers);
      button.lastChild.textContent = medal ? MEDAL_GLYPH[medal]
        : c.id === TINY_COURSE_ID && tiny ? 'Whoop' : c.category;
    }
    const { course, category, tiers, description, id } = current;
    showPreview(details, course, category, draft, tiers, description);
    showRecord(details, courseStandings(board, course.name, RaceMode.TIME_TRIAL, draft.boardClass), tiers, ghost);
    start.dataset.id = ghost.dataset.id = id;
    start.classList.toggle('cp-alder-start', scene === 'alder');
    start.textContent = scene === sceneFromQuery(location.search) ? 'Start race'
      : 'Race at ' + VENUES.find(v => v.id === scene).name;
  };
  const launch = withGhost => {
    const message = draft.onChallenge(current, {
      ruleset: draft.ruleset, boardClass: draft.boardClass, withGhost, gateMode: draft.gateMode,
    });
    if (message) error.textContent = message;
    else hideCoursePicker();
  };
  start.onclick = () => launch(false);
  ghost.onclick = () => launch(true);
  list.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' && event.target.dataset.id === current.id) {
      event.preventDefault();
      if (!event.repeat) start.click();
      return;
    }
    const index = Array.from(list.children).indexOf(event.target);
    const move = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: catalog.length - 1 };
    if (!(event.key in move)) return;
    event.preventDefault();
    const button = list.children[Math.max(0, Math.min(catalog.length - 1, move[event.key]))];
    button.focus();
    button.click();
  };
  draft.refresh();
  list.querySelector('[aria-pressed=true]').scrollIntoView({ block: 'nearest' });
}

function _renderMyCourses(draft) {
  const main = panelEl.querySelector('.cp-main');
  const actions = panelEl.querySelector('.cp-actions');
  main.innerHTML = `<section class="cp-saved">
    <label>Course<select id="cp-course"></select></label>
    <fieldset id="cp-modes"><legend>Race mode</legend>
      ${MODE_OPTIONS.map(({ label }, i) => `<label><input type="radio" name="cp-mode" value="${i}" ${draft.modeIndex === i ? 'checked' : ''}>${label}</label>`).join('')}
    </fieldset></section><section class="cp-details"></section>`;
  actions.innerHTML = '<button id="cp-ghost">Race ghost</button><button id="cp-start" class="cp-primary">Start race</button>';
  const courseSelect = main.querySelector('#cp-course');
  for (const name of Object.keys(loadCourses(window.localStorage)).sort()) courseSelect.add(new Option(name, name));
  if (draft.savedName) courseSelect.value = draft.savedName;
  const ghost = actions.querySelector('#cp-ghost');
  const error = panelEl.querySelector('#cp-error');
  const details = main.querySelector('.cp-details');
  const mode = () => MODE_OPTIONS[draft.modeIndex];
  function readCourse() {
    error.textContent = '';
    const name = courseSelect.value;
    try {
      const course = deserializeCourse(loadCourses(window.localStorage)[name]);
      if (!course.gates.length) throw new Error('Add gates to this course first.');
      return { ...course, name };
    } catch (e) {
      error.textContent = 'Load failed. ' + e.message;
      return null;
    }
  }
  function _updateGhostBtnVisibility() {
    const board = loadLeaderboard();
    const course = readCourse();
    actions.querySelector('#cp-start').disabled = !course;
    details.replaceChildren();
    ghost.hidden = true;
    if (!course) return;
    showPreview(details, course, 'Custom', draft, null, mode().label);
    showRecord(details, courseStandings(board, course.name, leaderboardMode(mode()), draft.boardClass), null, ghost);
  }
  draft.refresh = _updateGhostBtnVisibility;
  courseSelect.onchange = () => {
    draft.savedName = courseSelect.value;
    draft.refresh();
  };
  for (const radio of main.querySelectorAll('input[name="cp-mode"]')) {
    radio.onchange = () => {
      draft.modeIndex = Number(radio.value);
      draft.refresh();
    };
  }
  function startSavedCourse(withGhost) {
    const course = readCourse();
    if (!course) return;
    const { mode: key, laps } = mode();
    const config = { mode: key, laps, ruleset: draft.ruleset, boardClass: draft.boardClass, category: 'custom' };
    const selected = withGhost ? _getBestGhostSamples(loadLeaderboard(), course.name, leaderboardMode(config), draft.boardClass) : null;
    saveGateCollisionMode(draft.gateMode);
    hideCoursePicker();
    draft.onStart(course.name, course.gates, config, undefined, undefined, course.world, selected);
  }
  panelEl.querySelector('#cp-start').addEventListener('click', () => startSavedCourse(false));
  ghost.onclick = () => startSavedCourse(true);
  draft.refresh();
}
