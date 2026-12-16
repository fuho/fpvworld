import { closeWindow, isWindowOpen } from '../../window-chrome.js';
import { showPanel } from './workspace.js';
import {
  listProjects,
  project,
  writeProject,
  thumbnail,
  revision,
  portable,
  importFile,
} from './projects.js';
import { defaults } from './recipe.js';
import { fitGrid, describeGrid, spacingOptions } from './sizing.js';

export const escapeText = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const $ = (id) => document.getElementById(id);
export function exportJSON(recipe) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(recipe)], { type: 'application/json' }));
  link.download = recipe.world
    ? 'course-' + recipe.world.seed + '.json'
    : 'world-' + recipe.seed + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function library({ current, replace, capture, compare, ready }) {
  let active = project('Valley 42'),
    dirty = false,
    pending = 0,
    queue = Promise.resolve(),
    failed = false;
  const notices =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('fpv.studio.worlds') : null;
  const dialog = $('dialog');
  const browser = $('library');
  const hideBrowser = () => closeWindow('library');
  const state = (message) => {
    $('storage').textContent = message;
    $('world-name').textContent = active.name;
    $('world-name').title = active.name;
    $('project').title = active.name + ' · Open projects, pins and history';
    $('storage').title = dirty
      ? 'Draft autosaved in this browser. Save creates a checkpoint.'
      : 'Projects and checkpoints live in this browser.';
    $('storage').classList.toggle('draft', dirty);
  };
  function error(e) {
    failed = true;
    state('Failed · export JSON');
    $('storage').title = e.message;
    $('failure').hidden = false;
    $('reason').textContent = e.message;
  }
  notices?.addEventListener('message', ({ data }) => {
    if (active.id === data.id && active.version < data.version)
      error(Error('Another tab changed this world. Fork your edits.'));
  });
  function save(kind = 'draft', recipe = current(), changes = {}) {
    const source = active.id,
      snapshot = recipe && structuredClone(recipe);
    if (kind === 'draft') dirty = true;
    pending++;
    state('Saving…');
    let image = '';
    if (snapshot && kind !== 'draft' && ready(snapshot)) {
      try {
        image = capture();
      } catch {
        /* A thumbnail must never prevent recovery. */
      }
    }
    const task = queue
      .then(async () => {
        if (active.id !== source) throw Error('Project changed during save');
        if (!active.saved && kind !== 'checkpoint')
          active = await writeProject(active, defaults, 'checkpoint');
        active = await writeProject(active, snapshot, kind, image, changes);
        notices?.postMessage({ id: active.id, version: active.version });
        dirty = !!active.draft;
        failed = false;
        $('failure').hidden = true;
        return active;
      })
      .catch((e) => {
        error(e);
        return null;
      })
      .finally(() => {
        pending--;
        if (!pending && !failed) state(dirty ? 'Draft autosaved' : 'Saved locally');
      });
    queue = task;
    return task;
  }
  function activate(record, recipe, isNew = false) {
    hideBrowser();
    dialog.close();
    active = record;
    dirty = !!record.draft;
    failed = false;
    $('failure').hidden = true;
    state(dirty ? 'Draft restored' : 'Saved locally');
    replace(recipe, isNew);
  }
  async function fork(recipe = current(), name = active.name + ' copy', isNew = false) {
    await queue;
    activate(project(name), structuredClone(recipe), isNew);
    return save('checkpoint', recipe);
  }
  async function guard() {
    await queue;
    if (!dirty && !failed) return true;
    const choice = $('guard');
    choice.returnValue = 'cancel';
    choice.showModal();
    const result = await new Promise(
      (resolve) => (choice.onclose = () => resolve(choice.returnValue)),
    );
    if (result === 'save') return !!(await save('checkpoint'));
    if (result === 'branch') {
      const copy = project(active.name + ' copy');
      try {
        await writeProject(copy, current(), 'checkpoint', ready(current()) ? capture() : '');
        return true;
      } catch (e) {
        error(e);
        return false;
      }
    }
    if (result === 'discard') {
      if (failed) {
        failed = false;
        dirty = false;
        return true;
      }
      return !!(await save('discard', null));
    }
    return false;
  }
  async function open(p, id = p.draft ?? p.saved, copy = false) {
    const r = await revision(id);
    if (!copy && p.id === active.id && !failed) {
      hideBrowser();
      return;
    }
    if (!copy && !(await guard())) return;
    if (copy && failed && !(await guard())) return;
    if (copy) return fork(r, p.name + ' copy');
    const latest = (await listProjects()).find((v) => v.id === p.id);
    if (!latest || latest.deleted) throw Error('Project moved to trash');
    const head = latest.draft ?? latest.saved;
    activate(latest, head === id ? r : await revision(head));
  }
  function rename(name, saveName) {
    dialog.innerHTML =
      '<h2>Rename world</h2><form><label>Name<input name="name" required maxlength="80"></label><div class="dialog-actions"><button type="button">Cancel</button><button class="primary">Rename</button></div></form>';
    const form = dialog.querySelector('form');
    const field = form.elements.namedItem('name');
    field.value = name;
    form.querySelector('button').onclick = () => dialog.close();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!field.value.trim()) return;
      dialog.close();
      try {
        await saveName(field.value.trim());
      } catch (err) {
        error(err);
      }
    };
    dialog.showModal();
    field.select();
  }
  function newWorld() {
    hideBrowser();
    dialog.innerHTML = `<h2>New world</h2><form id="new-world">
 <p>Choose your starting landscape. Adjust the landscape in Terrain and settlements in Towns.</p>
 <label>Name <input name="name" required maxlength="80" value="New valley"></label>
 <label>Landscape<select name="frame"><option value="valley">Valley</option><option value="island">Island</option><option value="continental">Continental</option></select></label>
 <div class="seed-row"><label for="new-seed">Seed</label><input id="new-seed" name="seed" type="number" min="0" max="4294967295" required value="42"><button type="button" id="randomize">Shuffle</button></div>
 <label>Settlements<select name="placement"><option value="automatic">Automatic</option><option value="wilderness">Wilderness</option></select></label>
 <h3>Map size</h3>
 <label>Shape <select name="shape"><option>Square</option><option>2048 × 1024</option><option>1024 × 2048</option><option>4096 × 4096</option><option>8192 × 4096</option><option>Custom</option></select></label>
 <label>Width · m<input name="width" type="number" required min="4" value="1024"></label>
 <label>Depth · m<input name="depth" type="number" required min="4" value="1024" readonly></label>
 <label>Spacing · m<select name="spacing">${spacingOptions()}</select></label>
 <p id="cost" role="status"></p><div class="dialog-actions"><button type="button" id="cancel">Cancel</button><button type="submit" class="primary">Create world</button></div></form>`;
    const form = $('new-world'),
      f = form.elements;
    $('cancel').onclick = () => dialog.close();
    let autoName = true;
    $('randomize').onclick = () => {
      f.seed.value = crypto.getRandomValues(new Uint32Array(1))[0];
      update();
    };
    function update(e) {
      if (e?.target === f.namedItem('name')) autoName = false;
      if (autoName) f.namedItem('name').value = 'New ' + f.frame.value;
      if (e?.target === f.shape && f.shape.value.includes('×'))
        [f.width.value, f.depth.value] = f.shape.value.split(' × ');
      if ([f.width, f.depth].includes(e?.target) && f.shape.value.includes('×'))
        f.shape.value = 'Custom';
      f.depth.readOnly = f.shape.value === 'Square';
      if (f.depth.readOnly) f.depth.value = f.width.value;
      const width = +f.width.value,
        depth = +f.depth.value;
      const g = fitGrid(width, depth, f.spacing.value);
      $('cost').classList.toggle('warning', !g.valid || !!g.adjusted);
      $('cost').textContent = describeGrid(g, width, depth);
      form.querySelector('[type=submit]').disabled = !g.valid;
      if (!g.valid) return;
      return {
        ...structuredClone(defaults),
        width: g.width,
        depth: g.depth,
        spacing: g.spacing,
        seed: +f.seed.value,
        frame: f.frame.value,
        placement: f.placement.value,
      };
    }
    form.oninput = update;
    update();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const r = update();
      if (r && (await guard()))
        await fork(r, f.namedItem('name').value.trim() || 'New world', true);
    };
    if (!dialog.open) dialog.showModal();
  }
  async function hub(tab = 'Recent', owner = active) {
    await queue;
    browser.innerHTML = `<div id="tabs"></div><div class="collection"><div class="collection-head"><h2>${tab === 'Revisions' ? escapeText(owner.name) + ' · History' : tab}</h2><button id="hub-new">New world</button><button id="hub-import">Import</button></div><section></section></div>`;
    showPanel('library');
    const root = browser.querySelector('section');
    function button(parent, title, fn, selected) {
      const b = document.createElement('button');
      b.textContent = title;
      b.classList.toggle('selected', !!selected);
      if (parent.id === 'tabs') b.setAttribute('aria-pressed', String(!!selected));
      parent.append(b);
      b.onclick = async () => {
        try {
          await fn();
        } catch (e) {
          hideBrowser();
          error(e);
        }
      };
      return b;
    }
    for (const key of ['Recent', 'Pinned', 'Shuffles', 'Revisions', 'Courses', 'Trash'])
      button($('tabs'), key, () => hub(key), tab === key);
    $('hub-new').onclick = newWorld;
    $('hub-import').onclick = () => {
      hideBrowser();
      $('file').click();
    };
    let records;
    try {
      records = await listProjects();
    } catch (e) {
      root.textContent = e.message + ' · Export JSON to keep a portable copy.';
      return;
    }
    for (const p of records) {
      if (!!p.deleted !== (tab === 'Trash')) continue;
      const entries =
        tab === 'Courses'
          ? p.history.filter((item) => p.courses.includes(item.id))
          : tab === 'Revisions'
            ? p.id === owner.id
              ? p.history
              : []
            : tab === 'Pinned'
              ? p.pins
              : tab === 'Shuffles'
                ? p.candidates
                : [{ id: p.draft ?? p.saved, updated: p.updated }];
      for (const item of entries) {
        if (!root.isConnected) return;
        const card = document.createElement('article');
        root.append(card);
        const info = document.createElement('div');
        card.append(info);
        info.innerHTML =
          '<b>' +
          escapeText(p.name) +
          '</b><br>' +
          new Date(item.updated).toLocaleString() +
          (item.fields
            ? ' · Seed ' +
              item.seed +
              ' · Generator ' +
              item.generator +
              '<br>' +
              escapeText(item.fields.join(', '))
            : p.draft
              ? ' · Draft'
              : '');
        let src = await thumbnail(item.id);
        if (
          !src &&
          p.id === active.id &&
          item.id === (active.draft ?? active.saved) &&
          ready(current())
        ) {
          try {
            src = capture();
          } catch {
            /* The project remains available without a thumbnail. */
          }
        }
        if (!src && p.saved && tab === 'Recent') src = await thumbnail(p.saved);
        if (src) {
          const img = new Image();
          img.src = src;
          card.prepend(img);
        } else {
          const placeholder = document.createElement('span');
          placeholder.className = 'no-thumb';
          placeholder.textContent = '◇';
          card.prepend(placeholder);
        }
        const actions = document.createElement('div');
        actions.className = 'project-actions';
        card.append(actions);
        const change = async (changes) => {
          if (p.id === active.id) {
            if (!(await save('metadata', null, changes))) return;
          } else {
            const next = await writeProject(p, null, 'metadata', '', changes);
            notices?.postMessage(next);
          }
          await hub(tab, owner);
        };
        if (p.deleted) {
          button(actions, 'Restore', () => change({ deleted: false }));
          continue;
        }
        if (tab === 'Recent') {
          if (p.id === active.id && !failed) {
            card.classList.add('current');
            info.append(' · Current');
          }
          button(actions, 'Open', () => open(p)).classList.add('primary');
          button(actions, 'Duplicate', () => open(p, item.id, true));
          button(actions, 'Rename', () => rename(p.name, (name) => change({ name })));
          button(actions, 'History', () => hub('Revisions', p));
          button(actions, 'Trash', async () => {
            if (active.id === p.id) {
              if (!(await guard())) return;
              if (active.id === p.id) {
                if (!(await save('metadata', null, { deleted: true }))) return;
                activate(project('Valley 42'), structuredClone(defaults));
                return;
              }
            }
            await change({ deleted: true });
          });
        } else {
          button(actions, 'Restore as copy', () => open(p, item.id, true));
          button(actions, 'Compare', async () => {
            const r = await revision(item.id);
            hideBrowser();
            compare(r);
          });
          if (tab === 'Courses')
            button(actions, 'Export bundle', async () =>
              exportJSON(await portable(await revision(item.id))),
            );
          button(actions, 'Copy seed', () => navigator.clipboard.writeText(String(item.seed)));
        }
      }
    }
    if (!root.childElementCount)
      root.textContent = {
        Recent: 'Save a checkpoint or edit your first world to keep it in this browser.',
        Pinned: 'Use Pin beside the terrain seed to keep a version here.',
        Revisions: 'Use Save to create a checkpoint for this world.',
        Courses: 'Save a world with gates to export a course bundle here.',
        Shuffles: 'Shuffle the terrain seed to keep the previous version here.',
        Trash: 'No deleted worlds.',
      }[tab];
  }
  $('project').onclick = () => (isWindowOpen('library') ? hideBrowser() : hub());
  $('browse').onclick = () => hub();
  $('versions').onclick = () => hub('Revisions');
  $('rename').onclick = () => rename(active.name, (name) => save('metadata', null, { name }));
  $('new').onclick = newWorld;
  $('fork').onclick = () => fork();
  $('retry-save').onclick = () => save();
  $('checkpoint').onclick = () => save('checkpoint');
  $('save').onclick = () => exportJSON(current());
  $('open').onclick = () => {
    hideBrowser();
    $('file').click();
  };
  $('file').onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 4000000) throw Error('Recipe exceeds 4 MB');
      const r = await importFile(await file.text());
      if (await guard()) await fork(r, file.name.replace(/\.json$/i, '').slice(0, 80));
    } catch (e) {
      $('status').textContent = e.message;
    } finally {
      e.target.value = '';
    }
  };
  window.addEventListener('beforeunload', (e) => {
    if (pending || failed) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  document.querySelector('nav a').onclick = async (e) => {
    e.preventDefault();
    if (await guard()) location.href = e.target.href;
  };
  state('Local only');
  async function resume() {
    try {
      const latest = (await listProjects()).find((p) => !p.deleted);
      if (latest) {
        const r = await revision(latest.draft ?? latest.saved);
        if (!active.version && !pending && !dirty) activate(latest, r);
      }
    } catch (e) {
      error(e);
    }
  }
  return { save, guard, fork, hub, resume };
}
