import { atlasSize, gridSpec, STEP } from './recipe.js';

export function spacingOptions(current) {
  const values = [1, 2, 4, 5, 8, 10, 12, 16, 20, 25, 32, 40, 50, 64];
  if (current && !values.includes(current)) values.push(current);
  return (
    '<option value="auto">Auto</option>' +
    values
      .sort((a, b) => a - b)
      .map((n) => `<option value="${n}" ${n === current ? 'selected' : ''}>${n} m</option>`)
      .join('')
  );
}

// Raw recipes stay exact. Only an interactive size request may be fitted.
// Prefer a divisor of both sides near the target density. When no such
// spacing exists, round outwards so resizing never crops an extra landmark.
export function fitGrid(width, depth, choice = 'auto', brushResolution = 1) {
  if (![width, depth].every((n) => Number.isSafeInteger(n) && n >= 4))
    return { error: 'Enter whole metres, at least 4 m on each side.' };
  const candidate = (spacing) =>
    gridSpec({
      width: Math.ceil(width / spacing) * spacing,
      depth: Math.ceil(depth / spacing) * spacing,
      spacing,
      brushResolution,
    });
  const manual = choice === 'auto' ? null : candidate(Number(choice));
  if (manual?.valid) return manual;
  const target = Math.min(64, Math.max(STEP, Math.ceil(Math.sqrt(width * depth) / 512)));
  const choices = [];
  for (let spacing = 1; spacing <= 64; spacing++) {
    const g = candidate(spacing);
    if (!g.valid) continue;
    const padded = g.width !== width || g.depth !== depth;
    const exactAndLight = !padded && g.cells <= 512 * 512 && spacing <= target;
    const score = exactAndLight
      ? -spacing / target
      : Math.abs(Math.log2(spacing / target)) + (padded ? 0.65 : 0);
    choices.push({ g, score });
  }
  const best = choices.sort((a, b) => a.score - b.score)[0]?.g;
  if (!best)
    return {
      error:
        'This shape needs more grid samples than the renderer supports. Reduce the longer side or split the world.',
    };
  return { ...best, adjusted: !!manual };
}

export function describeGrid(g, width, depth, brushResolution = 1) {
  if (!g.valid) return g.error;
  const notes = [];
  if (g.adjusted) notes.push('Spacing adjusted to fit');
  if (width !== g.width || depth !== g.depth) notes.push('Rounded up to whole cells');
  const paint = atlasSize(g, brushResolution);
  if (paint.density < brushResolution) notes.push('Paint at ' + paint.density.toFixed(2) + ' px/m');
  return [
    g.width + ' × ' + g.depth + ' m',
    ((g.width * g.depth) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' km²',
    g.spacing + ' m grid',
    g.cells.toLocaleString('en-US') + ' cells',
    '~' + g.mib + ' MiB',
    ...notes,
  ].join(' · ');
}
