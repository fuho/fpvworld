/**
 * part-library.js — in-memory registry of drone parts.
 * One seeded instance of each of the 5 part types.
 * Also exports a simple DOM part-picker panel.
 */
import { createPart, PART_TYPES } from './part-schema.js';

// Registry: keyed by "type:id", e.g. "frame:standard_5in"
const registry = new Map();

export function registerPart(id, part) {
  registry.set(`${part.type}:${id}`, part);
  return id;
}

export function getPart(type, id) {
  return registry.get(`${type}:${id}`);
}

export function listParts(type) {
  const prefix = `${type}:`;
  return [...registry.entries()]
    .filter(([key]) => key.startsWith(prefix))
    .map(([, part]) => part);
}

export function listAllParts() {
  return [...registry.values()];
}

// Seed one instance of each part type
const SEEDS = {
  frame:       { id: 'standard_5in',  params: { wheelbase_m: 0.232, arm_length_m: 0.116, weight_g: 126.6 } },
  arm:         { id: 'arm_5in',       params: { length_m: 0.116, weight_g: 15 } },
  camera_hood: { id: 'hood_30deg',    params: { angle_deg: 30, weight_g: 8 } },
  battery:     { id: 'lipo_6s_1300',  params: { cell_count: 6, capacity_mah: 1300, c_rating: 120, weight_g: 200 } },
  foot:        { id: 'foot_std',      params: { height_m: 0.01, weight_g: 2 } },
};

// Register all seeds at module load
for (const [type, { id, params }] of Object.entries(SEEDS)) {
  registerPart(id, createPart(type, params));
}

/**
 * mountPartPicker(containerEl, onSelect)
 * Renders a simple part picker panel into containerEl.
 * onSelect(part) is called when user clicks a part button.
 * Uses the same DOM style as configurator-panel.js.
 */
export function mountPartPicker(containerEl, onSelect) {
  containerEl.innerHTML = '';
  for (const [, part] of registry) {
    const btn = document.createElement('button');
    btn.style.cssText = 'width:100%;margin-bottom:4px;text-align:left;padding:6px 8px;';
    btn.textContent = `${part.type} — ${part.params.weight_g ?? '?'}g`;
    btn.dataset.partType = part.type;
    btn.addEventListener('click', () => onSelect(part));
    containerEl.appendChild(btn);
  }
}

export { PART_TYPES };
