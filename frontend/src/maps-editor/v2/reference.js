import { parameters } from './parameters.js';
import { registerWindow, openWindow } from '../../window-chrome.js';
const $ = (id) => document.getElementById(id);
const groups = ['frame', 'flow', 'forest', 'placement', 'brushSize', 'render', 'flight'];
const sections = {
  Relief: 'uplift',
  'Inspect terrain': 'inspect',
  Shape: 'relief',
  'Geology & weathering': 'geology',
  Rendering: 'render',
  'Sculpt in Paint': 'sculpt',
  Preset: 'preset',
  'Map layers': 'layers',
  'Runoff & storage': 'infiltration',
  'Local rainfall': 'rain',
  'Inspect habitat': 'inspect',
  'Local brushes in Paint': 'ecology',
  'Generate settlements': 'count',
  'Selected town': 'selected',
  'Architecture & roads': 'connection',
  'District locks & parcels': 'locks',
  'All settlements': 'growth',
  'Demand & suggestions': 'population_total',
  'Land use & services': 'agriculture',
  Surface: 'surface',
  Sculpt: 'sculpt',
  Ecology: 'ecology',
  Planning: 'planning',
  'Stroke order': 'strokes',
  'Start pad': 'pad',
  Course: 'course',
  'New world': 'frame',
  'Map size': 'shape',
  'Rename world': 'name',
  'Resize or resample': 'spacing',
};
export function dock(el, initial = 'float') {
  const key = 'studio.dock.' + el.dataset.win;
  const pick = document.createElement('select');
  pick.setAttribute('aria-label', 'Dock ' + el.querySelector('.win-title').textContent);
  for (const side of ['left', 'right', 'float'])
    pick.add(new Option(side[0].toUpperCase() + side.slice(1), side));
  el.querySelector('.win-controls').prepend(pick);
  const place = (side) => {
    pick.value = side;
    el.dataset.dock = side;
    $(side === 'float' ? 'window-layer' : 'dock-' + side).append(el);
  };
  let saved;
  try {
    saved = localStorage.getItem(key);
  } catch {
    /* Storage is optional in private windows. */
  }
  place(['left', 'right', 'float'].includes(saved) ? saved : initial);
  pick.onchange = () => {
    place(pick.value);
    try {
      localStorage.setItem(key, pick.value);
    } catch {
      /* Storage is optional in private windows. */
    }
  };
  el.querySelector('.win-titlebar').addEventListener(
    'pointerdown',
    (e) => {
      if (el.dataset.dock !== 'float' && !e.target.closest('.win-controls'))
        e.stopImmediatePropagation();
    },
    true,
  );
}
export function referencePane() {
  const main = document.querySelector('main');
  for (const side of ['left', 'right']) {
    const column = document.createElement('div');
    column.id = 'dock-' + side;
    column.className = 'studio-dock';
    if (side === 'left') main.prepend(column);
    else main.append(column);
  }
  const aside = main.querySelector('aside');
  [...$('stages').children].forEach((item, i) => (item.title = parameters[groups[i]].hint));
  aside.id = 'properties';
  const properties = registerWindow(aside, {
    title: 'Inspector',
    defaultSize: { width: 342, height: 620 },
    defaultPos: { left: 12, top: 60 },
  });
  dock(properties.el, 'left');
  properties.el.querySelector('.win-close').remove();
  openWindow('properties');
  const body = document.createElement('div');
  body.id = 'reference';
  body.innerHTML =
    '<input type="search" placeholder="Search Studio help" aria-label="Search help"><div></div>';
  const search = body.firstChild,
    results = body.lastChild;
  const panel = registerWindow(body, {
    title: 'Studio help',
    defaultSize: { width: 365, height: 510 },
    defaultPos: { right: 12, top: 64 },
    startOpen: false,
    persistOpen: true,
    onClose: () => {
      if (location.hash.startsWith('#help/'))
        history.replaceState(null, '', location.pathname + location.search);
    },
  });
  dock(panel.el, 'right');
  const show = (topic) => {
    const q = search.value.toLowerCase().trim();
    const list = Object.values(parameters).filter((p) =>
      [p.key, p.title, p.help, p.docs, p.group].join(' ').toLowerCase().includes(q),
    );
    results.replaceChildren();
    if (!list.length) results.textContent = 'No matching settings.';
    for (const p of list) {
      const article = document.createElement('details');
      article.open = p.key === topic || list.length === 1;
      const info = [
        p.bounds && p.bounds.slice(0, 2).join(' – '),
        p.units,
        p.key === 'relief' ? 'Default Auto' : p.initial != null ? 'Default ' + p.initial : '',
      ]
        .filter(Boolean)
        .join(' · ');
      article.innerHTML = `<summary><small>${p.group}</small> ${p.title}</summary><p>${p.help}</p><p>${p.docs}</p><small>${info}</small> <a href="#help/${p.key}">Link</a>`;
      results.append(article);
    }
    results.scrollTop = 0;
    results.querySelector('[open]')?.scrollIntoView({ block: 'nearest' });
  };
  search.oninput = () => show();
  function open(topic) {
    openWindow('reference');
    search.value = '';
    show(topic);
    if (!topic) search.focus();
  }
  function link() {
    if (location.hash.startsWith('#help/')) open(location.hash.slice(6));
  }
  window.addEventListener('hashchange', link);
  $('help-guide').onclick = () => open();
  show();
  link();
  for (const [id, key] of [
    ['navigation', 'navigation'],
    ['layer', 'layers'],
  ]) {
    const select = $(id);
    select.title = parameters[key].hint;
    const hint = document.createElement('button');
    hint.type = 'button';
    hint.className = 'question';
    hint.dataset.topic = key;
    hint.title = select.title;
    hint.setAttribute('aria-label', 'Help for ' + parameters[key].title);
    select.after(hint);
  }
  const tip = document.createElement('div');
  tip.popover = 'auto';
  tip.id = 'quick-help';
  document.body.append(tip);
  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('[data-topic]');
      if (!btn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const p = parameters[btn.dataset.topic];
      const box = btn.getBoundingClientRect();
      const modal = btn.closest('dialog');
      (modal ?? document.body).append(tip);
      tip.innerHTML = `<strong>${p.title}</strong><p>${p.help}</p><a href="#help/${p.key}">Learn more →</a>`;
      tip.lastChild.onclick = () => {
        tip.hidePopover();
        if (modal) {
          window.open(location.pathname + location.search + '#help/' + p.key, '_blank', 'noopener');
          return false;
        }
        if (location.hash === '#help/' + p.key) open(p.key);
      };
      tip.showPopover();
      tip.style.left =
        Math.max(6, Math.min(innerWidth - tip.offsetWidth - 8, box.left - 16)) + 'px';
      tip.style.top =
        Math.max(6, Math.min(innerHeight - tip.offsetHeight - 8, box.bottom + 4)) + 'px';
    },
    true,
  );
  const decorate = (root) => {
    for (const label of root.querySelectorAll('label,h2,h3,summary,.knob .row span')) {
      if (label.dataset.annotated) continue;
      const input = label.control ?? label.closest('.knob')?.querySelector('[data-exact]');
      const key = input?.dataset.key ?? input?.dataset.exact ?? input?.name;
      const section = label.textContent.split(' · ')[0].trim();
      const topic = input?.name === 'anchor' ? 'resizeAnchor' : (key ?? sections[section]);
      const p = parameters[topic] ?? parameters[groups[$('inspector').dataset.stage] ?? 'frame'];
      label.dataset.annotated = 'true';
      label.title = p.hint;
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.topic = p.key;
      button.title = p.hint;
      button.setAttribute('aria-label', 'Help for ' + p.title);
      button.className = 'question';
      if (input && label.contains(input)) {
        const caption = document.createElement('span');
        while (label.firstChild && label.firstChild !== input) caption.append(label.firstChild);
        caption.append(button);
        input.before(caption);
      } else label.append(button);
    }
  };
  for (const root of [$('inspector'), $('dialog')]) {
    new MutationObserver(() => decorate(root)).observe(root, { childList: true });
  }
}
