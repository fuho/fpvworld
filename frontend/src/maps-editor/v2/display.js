const types = {
  water: ['Water', 'M2 7q3-3 6 0t6 0 7 0M2 12q3-3 6 0t6 0 7 0M2 17q3-3 6 0t6 0 7 0'],
  trees: ['Trees', 'M12 2l-6 9h3l-5 7h16l-5-7h3L12 2M12 18v4'],
  cover: ['Ground cover', 'M3 9q5 1 7 11h4q1-8 7-11M12 20V4m3 9 2-8M9 13 6 6'],
  buildings: ['Buildings', 'M3 21V10L12 3l9 7v11H3M10 21v-8h4v8'],
  roads: ['Roads and bridges', 'M8 3 3 21M16 3l5 18M12 4v3m0 4v3m0 4v3'],
  gates: ['Race gates', 'M5 22V3l14 3-14 7'],
};
export function displayControls(svg) {
  return Object.entries(types)
    .map(
      ([key, [name, path]]) =>
        `<label class="object-toggle" title="${name}"><input type="checkbox" checked aria-label="${name}" data-show="${key}">${svg(path)}</label>`,
    )
    .join('');
}
export const visibility = Object.fromEntries(Object.keys(types).map((key) => [key, true]));
export function applyVisibility(view, objects, layer, all = false) {
  view.layer.value = layer;
  view.showRoads.value = Number(all || visibility.roads);
  view.waterMesh.visible = all || visibility.water;
  for (const [key, group] of Object.entries(objects.groups)) group.visible = all || visibility[key];
}
