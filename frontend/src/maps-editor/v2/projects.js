import { readRecipe } from './recipe.js';

const stores = ['projects', 'revisions', 'thumbnails'];
let connection;
function database() {
  return (connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('fpv.studio.worlds', 1);
    request.onupgradeneeded = () => {
      for (const name of stores) request.result.createObjectStore(name);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('Close other Studio tabs and retry'));
  }).catch((error) => {
    connection = null;
    throw error;
  }));
}
async function read(store, id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const s = db.transaction(store).objectStore(store);
    const req = id ? s.get(id) : s.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export const listProjects = async () =>
  (await read('projects')).sort((a, b) => b.updated - a.updated);
export const thumbnail = (id) => read('thumbnails', id);
export async function revision(id) {
  const record = await read('revisions', id);
  if (!record) throw Error('World revision unavailable. Import its JSON in World Studio.');
  const recipe = JSON.parse(record.json);
  if (record.hash !== (await contentHash(recipe))) throw Error('Recipe checksum failed');
  return readRecipe(record.json);
}
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
}
export async function contentHash(recipe) {
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(recipe)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}
export function project(name) {
  return {
    id: crypto.randomUUID(),
    name,
    created: Date.now(),
    version: 0,
    history: [],
    pins: [],
    candidates: [],
    courses: [],
  };
}
// Validate and hash before opening a short transaction. All pointer changes,
// thumbnail writes, and retirement of superseded drafts commit together.
export async function writeProject(base, recipe, kind = 'draft', image = '', changes = {}) {
  const db = await database();
  const snapshot = recipe && readRecipe(JSON.stringify(recipe));
  const hash = snapshot && (await contentHash(snapshot));
  const id = crypto.randomUUID(),
    updated = Date.now();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    const [projects, revisions, images] = stores.map((name) => tx.objectStore(name));
    let next, error;
    tx.oncomplete = () => resolve(next);
    tx.onabort = () => reject(error ?? tx.error ?? Error('Write interrupted'));
    const lookup = projects.get(base.id);
    lookup.onsuccess = () => {
      const prior = lookup.result;
      if ((prior?.version ?? 0) !== base.version) {
        error = Error('Another tab changed this world. Fork to keep your edits.');
        tx.abort();
        return;
      }
      next = { ...structuredClone(prior ?? base), ...changes, updated, version: base.version + 1 };
      const remove = (key) => {
        if (key) {
          revisions.delete(key);
          images.delete(key);
        }
      };
      if (kind === 'discard' || kind === 'checkpoint' || kind === 'draft') {
        remove(next.draft);
        delete next.draft;
      }
      if (snapshot) {
        revisions.add(
          {
            json: JSON.stringify(snapshot),
            hash,
            project: base.id,
            generator: snapshot.generator,
            updated,
          },
          id,
        );
        if (image) images.put(image, id);
        if (kind === 'draft') next.draft = id;
        else {
          const entry = {
            id,
            updated,
            hash,
            seed: snapshot.seed,
            generator: snapshot.generator,
            gates: snapshot.gates?.length ?? 0,
            fields: [],
          };
          const bucket = kind === 'checkpoint' ? 'history' : kind;
          next[bucket].unshift(entry);
          if (kind === 'checkpoint') {
            if (next.saved) {
              const old = revisions.get(next.saved);
              old.onsuccess = () => {
                const previous = JSON.parse(old.result.json);
                entry.fields = [
                  ...new Set([...Object.keys(previous), ...Object.keys(snapshot)]),
                ].filter((k) => JSON.stringify(previous[k]) !== JSON.stringify(snapshot[k]));
                projects.put(next, base.id);
              };
            }
            next.saved = id;
            if (snapshot.gates?.length) next.courses.unshift(id);
          }
          if (kind === 'candidates' && next.candidates.length > 12)
            remove(next.candidates.pop().id);
        }
      }
      projects.put(next, base.id);
    };
  });
}

export async function portable(recipe) {
  const world = readRecipe(JSON.stringify(recipe));
  const gates = world.gates ?? [];
  delete world.gates;
  const worldHash = await contentHash(world);
  return {
    format: 'World Studio bundle',
    version: 1,
    world,
    worldHash,
    course: { gates, worldHash, hash: await contentHash({ worldHash, gates }) },
  };
}
export async function importFile(json) {
  const raw = JSON.parse(json);
  if (raw?.format !== 'World Studio bundle') return readRecipe(json);
  const { world, worldHash, course } = raw;
  if (
    raw.version !== 1 ||
    !world ||
    !course ||
    worldHash !== course.worldHash ||
    worldHash !== (await contentHash(world)) ||
    course.hash !== (await contentHash({ worldHash, gates: course.gates }))
  )
    throw Error('World or course checksum mismatch');
  return readRecipe(JSON.stringify({ ...world, gates: course.gates }));
}
