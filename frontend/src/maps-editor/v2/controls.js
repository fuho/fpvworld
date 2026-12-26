import { defaults, sculpt, geology } from './recipe.js';
import { parameters, tools } from './parameters.js';
export { tools };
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
      'connection',
      'forest',
      'count',
      'settlement_seed',
      'site_density',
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
export function knob(key, value, recipe = defaults) {
  const {
    title,
    bounds: [min, max, step],
    initial,
  } = parameters[key];
  const drop = key === 'relief';
  const auto = drop && (value ?? recipe.relief) === 0;
  const disabled = auto ? 'disabled' : '';
  if (auto) value = recipe.manualRelief ?? initial;
  const axis = key === 'basin_east' ? 0 : key === 'basin_north' ? 1 : null;
  const half = Math.ceil((axis === 0 ? recipe.width : recipe.depth) / 2);
  const center = axis == null ? 0 : -Math.round(recipe.origin[axis]);
  const low = axis == null ? min : Math.max(min, Math.min(value ?? initial, center - half));
  const high = axis == null ? max : Math.min(max, Math.max(value ?? initial, center + half));
  const log = key === 'population',
    slider = (v) => sliderValue(key, v);
  value ??= initial;
  return `<div class="knob"><div class="row"><span>${title}</span>${drop ? `<label class="drop-auto" data-annotated="true">Auto<input type="checkbox" aria-label="Auto drop" id="drop-auto" ${auto ? 'checked' : ''}></label>` : ''}<input ${disabled} aria-label="${title} exact" type="number" step="${step}" min="${min}" max="${max}" value="${value}" data-exact="${key}"><button aria-label="Reset ${title}" title="Reset to ${drop ? 'Auto' : initial}" data-reset="${key}" data-value="${drop ? 0 : initial}">↺</button></div><input ${disabled} aria-label="${title}" type="range" data-key="${key}" min="${log ? 0 : low}" max="${log ? 1000 : high}" step="${log ? 1 : step}" value="${slider(value)}" list="default-${key}"><datalist id="default-${key}"><option value="${slider(initial)}"></option></datalist>${log ? '<button data-reset="population" data-value="0">Deactivate · 0</button>' : ''}</div>`;
}
export function readSlider(el) {
  return el.dataset.key === 'population' ? Math.round(10 ** (+el.value / 250)) : +el.value;
}
