import { limits, defaults, siteDefaults, sculpt, geology } from './recipe.js';
export const tools = {
  brushSize: [1, 96, 1, 18],
  strength: [0.05, 4, 0.05, 1],
  falloff: [0.25, 4, 0.25, 1],
};
export const siteKeys = [
  'population',
  'radius',
  'speed',
  'kind',
  'style',
  'reuse',
  'units',
  'priority',
  'prosperity',
  'name',
];
export function impact(key) {
  if (['agriculture', 'service_range'].includes(key))
    return 'Land use and services · road network cached';
  if (key === 'style') return 'Appearance only · roads and water cached';
  if (key === 'flow' || key === 'evaporation' || key === 'meander' || sculpt.includes(key))
    return 'Channels and planning · erosion cached';
  if (
    siteKeys.includes(key) ||
    [
      'growth',
      'forest',
      'count',
      'household',
      'vacancy',
      'temperature',
      'transition',
      'high_flow',
      'flood_bias',
      'population_total',
      'regrowth',
    ].includes(key)
  )
    return 'Habitat and planning · water cached';
  if (['chunk', 'detail', 'texture', 'brushResolution'].includes(key))
    return 'Display · terrain and plan cached';
  if (key in tools) return 'Brush settings · drag on terrain to apply';
  if (geology.includes(key) || key in defaults) return 'Erosion → drainage → habitat → settlements';
  return '';
}
export function sliderValue(key, value) {
  return key === 'population' ? Math.round(Math.log10(Math.max(1, value)) * 250) : value;
}
export function knob(key, title, value) {
  const [min, max, step] = tools[key] ?? limits[key],
    initial = tools[key]?.[3] ?? defaults[key] ?? siteDefaults[key];
  const log = key === 'population',
    slider = (v) => sliderValue(key, v);
  value ??= initial;
  return `<div class="knob"><div class="row"><span>${title}</span><input aria-label="${title} exact" type="number" step="${step}" min="${min}" max="${max}" value="${value}" data-exact="${key}"><button aria-label="Reset ${title}" title="Reset to ${initial}" data-reset="${key}" data-value="${initial}">↺</button></div><input aria-label="${title}" type="range" data-key="${key}" min="${log ? 0 : min}" max="${log ? 1000 : max}" step="${log ? 1 : step}" value="${slider(value)}" list="default-${key}"><datalist id="default-${key}"><option value="${slider(initial)}"></option></datalist>${log ? '<button data-reset="population" data-value="0">Deactivate · 0</button>' : ''}</div>`;
}
export function readSlider(el) {
  return el.dataset.key === 'population' ? Math.round(10 ** (+el.value / 250)) : +el.value;
}
