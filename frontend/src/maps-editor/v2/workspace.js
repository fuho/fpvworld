import { referencePane, dock } from './reference.js';
import '../../app-chrome.css';
import {
  registerWindow,
  toggleWindow,
  isWindowOpen,
  closeWindow,
  openWindow,
} from '../../window-chrome.js';

const $ = (id) => document.getElementById(id);
export function toolbar(svg) {
  return `<nav id="menu-bar">
  <div class="brand">${svg('M1 18L9 4l8 14M6 18l6-10 3-4 8 14H1')} World Studio <small>V2</small></div>
  <div id="menu-bar-inner">
    <button class="menu-group" id="files" aria-controls="file-menu">File</button>
    <div class="menu-dropdown" id="file-menu">
      <button id="new">New world</button><button id="browse">Open projects</button>
      <button id="rename">Rename world</button><button id="versions">Version history</button>
      <hr><button id="open">Import recipe</button><input id="file" type="file" accept=".json" hidden>
      <button id="save">Export JSON</button><hr><a href="/maps/editor">Classic editor</a>
    </div>
    <button class="menu-group" aria-controls="view-menu">View</button>
    <div class="menu-dropdown" id="view-menu">
      <label class="menu-item">Navigation <select aria-label="Navigation preset" id="navigation"></select></label><button id="show-reports">Diagnostics</button><button id="reset-display">Show all objects</button>
      <button id="terrain-only">Terrain only</button><button id="reset-camera">Fit map</button>
    </div>
    <button class="menu-group" aria-controls="flight-menu">Flight</button>
    <div class="menu-dropdown" id="flight-menu">
      <button id="free-flight">Free flight in simulator ↗</button><button id="course">Race &amp; start pad</button><hr>
      <button id="fly" disabled>Assisted preview · keyboard only</button>
    </div>
  </div>
  <button id="help-guide" title="Search Studio help">Help</button>
  <button id="project" aria-controls="library">${svg('M2 6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v10H2zM3 10h18')}Projects</button>
  <div class="identity"><b id="world-name">Valley 42</b><span id="storage" role="status"></span></div>
  <div class="space"></div>
  <div class="history"><button id="undo" aria-label="↶ Undo" title="Undo (Ctrl or ⌘ Z)">↶ <span>Undo</span></button><button id="redo" aria-label="↷ Redo" title="Redo (Ctrl or ⌘ Shift Z)">↷ <span>Redo</span></button></div>
  <button id="checkpoint" title="Save a checkpoint (Ctrl or ⌘ S)">Save</button>
  <button id="play" aria-label="Play in simulator" class="primary" data-action="main" disabled>▶ <span>Fly in main sim ↗</span></button></nav>`;
}

export function workspace() {
  referencePane();
  const triggers = [...document.querySelectorAll('#menu-bar .menu-group')];
  let active;
  function close() {
    if (!active) return;
    $(active.getAttribute('aria-controls')).classList.remove('open');
    active.setAttribute('aria-expanded', 'false');
    active.classList.remove('active');
    active = null;
  }
  for (const button of triggers) {
    button.setAttribute('aria-expanded', 'false');
    const menu = $(button.getAttribute('aria-controls'));
    for (const item of menu.querySelectorAll('button,a')) item.classList.add('menu-item');
    button.onclick = () => {
      const opening = active !== button;
      close();
      if (!opening) return;
      active = button;
      button.setAttribute('aria-expanded', 'true');
      button.classList.add('active');
      menu.classList.add('open');
      const rect = button.getBoundingClientRect();
      menu.style.left = Math.max(0, Math.min(innerWidth - menu.offsetWidth - 5, rect.left)) + 'px';
      menu.style.top = rect.bottom + 'px';
    };
    menu.addEventListener('click', (e) => {
      if (!e.target.closest('label')) close();
    });
  }
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.menu-dropdown,.menu-group')) close();
  });
  document.addEventListener('focusin', (e) => {
    if (!e.target.closest('.menu-dropdown,.menu-group')) close();
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.key !== 'Escape' ||
        document.querySelector('dialog[open], :popover-open') ||
        document.body.classList.contains('fly')
      )
        return;
      if (e.target.matches('input[type=range]')) return;
      if (active) {
        active.focus();
        close();
      } else if (isWindowOpen('library')) closeWindow('library');
      else if (isWindowOpen('reports') && !e.target.closest('#inspector') && $('tool').hidden)
        closeWindow('reports');
      else return;
      e.stopImmediatePropagation();
    },
    true,
  );
  function panel(id, title, size, pos, trigger) {
    const body = $(id);
    const sync = () => $(trigger).setAttribute('aria-expanded', String(isWindowOpen(id)));
    const { el } = registerWindow(body, {
      title,
      defaultSize: size,
      defaultPos: pos,
      onOpen: sync,
      onClose: sync,
    });
    dock(el);
    el.setAttribute('aria-label', title);
    el.setAttribute('role', 'region');
    el.querySelector('.win-close').setAttribute('aria-label', 'Close ' + title);
    const bringForward = () => {
      el.style.zIndex = '1';
      for (const sibling of el.parentElement.children)
        if (sibling !== el) sibling.style.zIndex = '0';
    };
    el.addEventListener('pointerdown', bringForward);
    window.addEventListener('resize', () => {
      if (isWindowOpen(id)) fitPanel(el);
    });
    body.addEventListener('studio-open', bringForward);
    sync();
  }
  panel(
    'reports',
    'Diagnostics',
    { width: 318, height: 440 },
    { right: 16, top: 118 },
    'diagnostics',
  );
  panel(
    'library',
    'World projects',
    { width: 750, height: 490 },
    { left: Math.max(8, (innerWidth - 750) / 2), top: Math.max(54, (innerHeight - 490) / 2) },
    'project',
  );
  $('show-reports').onclick = $('diagnostics').onclick = () => {
    toggleWindow('reports');
    if (isWindowOpen('reports')) showPanel('reports');
  };
  $('reset-camera').onclick = () => $('view').querySelector('[data-action=Map]').click();
  $('free-flight').onclick = () => $('play').click();
  $('course').onclick = () => $('stages').lastElementChild.click();
}
export function showPanel(id) {
  openWindow(id);
  const el = $(id).parentElement;
  fitPanel(el);
  $(id).dispatchEvent(new Event('studio-open'));
}
function fitPanel(el) {
  if (el.dataset.dock !== 'float') return;
  const r = el.getBoundingClientRect();
  const top = $('menu-bar').offsetHeight + 4;
  if (r.right > innerWidth || r.left < 0 || r.top < top || r.bottom > innerHeight) {
    el.style.left = Math.max(0, Math.min(r.left, innerWidth - r.width - 5)) + 'px';
    el.style.top = Math.max(top, Math.min(r.top, innerHeight - r.height - 4)) + 'px';
    el.style.right = 'auto';
  }
}
