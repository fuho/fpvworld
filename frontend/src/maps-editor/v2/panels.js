import {
  atlasSize,
  gridSpec,
  sculpt,
  geology,
  planning,
  ecology,
  palette,
  contacts,
} from './recipe.js';
import {
  census,
  estimateCapacity,
  auditRoutes,
  lockConflicts,
  REJECT_REASONS,
  REJECT_COLORS,
} from './analysis.js';
import { legs } from './course.js';
import { escapeText } from './library.js';

export function worldPanel(r, bake, knob, options, buttons) {
  return `<h2>Landscape</h2>
 <div class="dimensions"><span>${r.width} × ${r.depth} m · ${r.spacing} m grid</span><button data-action="resize">Resize</button></div>
 <label>Landform<select data-key="frame">${options(['valley', 'island', 'continental'], r.frame)}</select></label>
 <div class="seed-row"><label for="seed">Seed</label><input id="seed" type="number" min="0" max="4294967295" data-key="seed" value="${r.seed}"><button data-action="shuffle" title="Try a new seed and keep the previous one in Shuffles">Shuffle</button><button data-action="pin" title="Keep this version in World projects → Pinned">Pin</button></div>
 <h3>Relief</h3>
 ${knob('uplift')}${knob('scale')}${knob('ridge')}
 <h3>Inspect terrain</h3><div class="grid trio">${buttons(['measure', 'section', 'inspect'])}</div>
 <label>Grid overlay<select data-key="grid">${options(['Off', '10 m', '50 m', '100 m', 'Chunk seams'])}</select></label>
 <details><summary>Shape · metres</summary>${knob('relief')}
 ${r.frame === 'valley' ? knob('floor') + knob('wall') + knob('gradient') + knob('basin') + knob('basin_east') + knob('basin_north') + knob('basin_size') + knob('sill') : r.frame === 'island' ? knob('aspect') + knob('coast') + knob('shelf') : ''}</details>
 <details><summary>Geology & weathering</summary>${knob('band')}${knob('dip')}${knob('resistance')}${knob('wind')}${knob('direction')}</details>
 <h3>Sculpt in Paint</h3><div class="grid trio">${buttons(['raise', 'flatten', 'spine'])}</div>
 <h3>Preset</h3><p>Replace the landscape and all edits with island seed 1.</p><button data-action="bore">Island tunnel preset</button>`;
}
export function renderingPanel(r, knob) {
  const g = gridSpec(r);
  return ` <h2>Rendering</h2><p>${g.cols} × ${g.rows} samples · ${g.cells.toLocaleString()} cells</p>${knob('chunk')}${knob('detail')}${knob('texture')}${knob('brushResolution')}<p id="paint-size">Paint atlas · ${atlasSize(r, r.brushResolution).width} × ${atlasSize(r, r.brushResolution).depth} px</p>`;
}
export function paintPanel(
  r,
  { knob, buttons, mode, layer, radius, strength, falloff, subtract, clearCover, physical },
) {
  const surface = layer in palette;
  const hint = {
    raise: '+' + (strength * 6).toFixed(2) + ' m peak change',
    lower: '−' + (strength * 6).toFixed(2) + ' m peak change',
    grade: 'Drag between two heights to grade the slope.',
    flatten: 'The first point sets the target height.',
    erase: 'Removes surface color. Edit the stroke to remove traction or clearing.',
  }[layer];
  return `<h2>Paint & sculpt</h2>
 <div class="grid">${buttons(['orbit', 'brush'], mode)}</div>
 ${[
   ['Surface', Object.keys(palette)],
   ['Sculpt', [...sculpt, ...geology]],
   ['Ecology', ecology],
   ['Planning', planning],
 ]
   .map(
     ([label, list]) =>
       `<details data-palette="${label}" ${list.includes(layer) ? 'open' : ''}><summary>${label}${list.includes(layer) ? ' · ' + layer : ''}</summary><div class="grid">${buttons(list, layer)}</div></details>`,
   )
   .join('')}
 <h3>Brush settings · ${layer}</h3>
 ${knob('brushSize', radius)}
 ${surface ? '' : knob('strength', strength) + knob('falloff', falloff)}
 ${surface && layer !== 'erase' ? '<div class="grid">' + buttons(['clear cover'], clearCover ? 'clear cover' : '') + (Object.hasOwn(contacts, layer) ? buttons(['physical'], physical ? 'physical' : '') : '') + '</div><p>Paint changes color by default. Enable traction to change ground grip where sampled.</p>' : ''}
 ${hint ? '<p id="brush-hint">' + hint + '</p>' : ''}
 ${!surface && !sculpt.includes(layer) ? buttons(['subtract'], subtract ? 'subtract' : '') : ''}
 <h3>Stroke order · ${r.strokes.length}</h3>${r.strokes.length ? '' : '<p>Drag on the map to add your first stroke.</p>'}${r.strokes.map((s, i) => `<div class="stroke" data-index="${i}">${i + 1} ${s.layer} ${buttons([s.hidden ? 'show' : 'hide', 'solo', '↑', '↓', '×'])}</div>`).join('')}`;
}
export function waterAudit(bake) {
  if (!bake?.plan?.drainage) return '';
  const { checked, culverts, blocked } = bake.plan.drainage;
  return `<details id="drainage"><summary>Drainage audit · ${culverts} culverts · ${blocked.length} blocked</summary>
 <p>${checked} stream cells checked · ${culverts} culverts placed · ${blocked.length} unresolved obstructions</p>
 <div class="exports">${blocked.map(([x, y], i) => `<button data-blocked="${i}">Focus ${Math.round(x)} E, ${Math.round(y)} N</button>`).join('')}</div>
 </details>`;
}

export function settlementPanel(r, bake, sites, site, showRejects = false, buttons = () => '') {
  if (!bake) return '';
  const { plan } = bake;
  const report = (s) => census(s, plan.houses.filter((h) => h.owner === s.id).length, r);
  const totals = sites.map(report);
  const sum = (k) => totals.reduce((n, row) => n + row[k], 0);
  const short = r.placement === 'automatic' ? Math.max(0, r.count - sites.length) : 0;
  let body = `<details id="town-report"><summary>Settlement report · ${sites.length} sites</summary><p>Map · ${sum('housed')} / ${sum('target')} housed · ${sum('capacity')} capacity · ${sum('unmet')} unmet<br>${sites.length} sites${short ? ` · Requested ${r.count} · found ${sites.length} · ${short} short (spacing/suitability)` : ''} · ${plan.failures.length} routes failed</p>`;
  const { services, fields } = plan;
  if (plan.houses.length)
    body += `<p>${services.hubs} civic hubs · ${services.jobs} local jobs · ${services.served} / ${plan.houses.length} buildings within reach by road<br>${['core', 'infill', 'extension'].map((era) => plan.houses.filter((h) => h.era === era).length + ' ' + era).join(' · ')}${r.agriculture ? '<br>' + ['crop', 'pasture', 'woodland', 'orchard'].map((type) => fields.filter((f) => f.type === type).length + ' ' + type).join(' · ') : ''}</p>`;
  const audit = (bake.audit ??= auditRoutes(bake));
  const conflicts = lockConflicts(plan, sites, r.features?.buildings);
  const candidates = plan.alternatives[plan.sites.findIndex((s) => s.id === site?.id)] ?? [];
  const classes = [...new Set(plan.roads.map((r) => r.class))]
    .map((c) => {
      const group = plan.roads.filter((r) => r.class === c),
        spec = group[0].spec;
      return (
        group.length +
        ' ' +
        (spec
          ? spec.name +
            ' · ' +
            spec.width +
            ' m · ' +
            spec.speed_kmh +
            ' km/h · ' +
            spec.surface +
            ' · ' +
            spec.bridge +
            ' · ' +
            spec.radius +
            ' m turn · ' +
            Math.round(spec.grade * 100) +
            '% grade'
          : c)
      );
    })
    .join('<br>');
  const walls = plan.walls?.length ?? 0;
  const redev = plan.redeveloped?.length ?? 0;
  body += `<p class="warning">${conflicts.join(' ')}</p>
 <details><summary>Access & earthworks</summary>
 <p>${classes} · ${walls} retaining walls · ${redev} redeveloped</p>
 <p>${new Set(audit.components).size} components · ${plan.sites.map((s, i) => escapeText(s.name || s.id) + ' → ' + (audit.components[i] + 1)).join(' · ')}</p>
 <p>Ranked parent estimates · ${candidates.map(([i, cost]) => escapeText(plan.sites[i].id) + ' ' + Math.round(cost)).join(', ') || 'none'}</p>
 <p>${Math.round(audit.cut)} m³ cut · ${Math.round(audit.fill)} m³ fill · ${audit.wheel} grade flags · ${audit.crossfall} crossfall flags · ${audit.turns} sharp turns · ${audit.drainage} potential drainage obstructions</p>
 ${plan.failures.map(([a, b], i) => '<p>' + a + ' → ' + b + ' · ' + (plan.failureReasons?.[i] ?? 'no feasible route within water, span and land constraints') + '</p>').join('')}
 ${redev ? '<p>Redeveloped: ' + plan.redeveloped.map((item) => escapeText(item.owner) + ' (' + item.reason + ')').join(', ') + '</p>' : ''}
 ${plan.routes.map((c) => '<p>' + c.class + ' · ' + Math.round(c.distance) + ' m · cost ' + Math.round(c.total) + '<br>Land ' + Math.round(c.land) + ' + grade ' + Math.round(c.grade) + ' + crossing ' + Math.round(c.crossing) + ' − reuse ' + Math.round(c.reuse) + '</p>').join('')}
 </details>`;
  if (r.population_total)
    body +=
      '<p>Suggested total · ' +
      r.population_total +
      ' requested · ' +
      Math.max(0, r.population_total - sum('target')) +
      ' unallocated</p>';
  if (plan.rejects?.length) {
    body += `<div class="grid">${buttons(['rejected lots'], showRejects ? 'rejected lots' : '')}</div>`;
    if (showRejects) {
      body +=
        '<div class="legend">' +
        REJECT_REASONS.map(
          (name, idx) =>
            `<span><i class="swatch" style="background:#${REJECT_COLORS[idx].toString(16).padStart(6, '0')}"></i>${name}</span>`,
        ).join('') +
        '</div>';
    }
  }
  body += '</details>';
  if (!site) return body;
  const n = plan.sites.findIndex((s) => s.id === site.id);
  const row = report(site);
  const reasons = Object.entries(plan.rejected[n] ?? {}).sort((a, b) => b[1] - a[1]);
  const rejectedTotal = reasons.reduce((acc, [, v]) => acc + v, 0);
  const builtCount = plan.houses.filter((h) => h.owner === site.id).length;
  const estimate = estimateCapacity(bake, site);
  body += `<details id="site-report"><summary>Site capacity · ${row.housed} / ${row.target} housed</summary><p>${escapeText(site.name || 'Selected site')} · ${row.housed} / ${row.target} housed · ${row.capacity} capacity · ${row.unmet} unmet<br>${row.occupied} households + ${row.vacant} vacant · ${row.units} / ${row.needed} units built (${builtCount} accepted, ${rejectedTotal} rejected)<br>Land + access estimate ~${estimate} units</p>
 <details><summary>${row.unmet ? (site.accepted ? 'Shortfall accepted' : 'Limited by ' + (reasons[0]?.[0] ?? 'growth or frontage')) : 'Target met'}</summary>
 <p>Rejected candidates · ${reasons.map(([k, v]) => k + ' ' + v).join(' · ') || 'none'}<br>${plan.demand[n] ?? 0} buildings requested this phase</p></details></details>`;
  return body;
}
export function waypoints(site) {
  let body = '';
  if (site.via?.length) {
    body +=
      '<details open><summary>Via points (' +
      site.via.length +
      ')</summary>' +
      site.via
        .map(
          ([vx, vy], i) =>
            `<div class="stroke" data-via-index="${i}">Via ${i + 1} (${Math.round(vx)}, ${Math.round(vy)}) <button data-via-action="move">Move</button><button data-via-action="up">↑</button><button data-via-action="down">↓</button><button data-via-action="remove">×</button></div>`,
        )
        .join('') +
      '</details>';
  }
  return body;
}
export function flightChecks(report, buttons) {
  const { issues, blocked, alternative, canRace, gates } = report;
  const count = issues.filter(Boolean).length;
  const segments = legs(gates);
  const flaggedLegs = segments.filter((l) => l.flag);
  const length = Math.round(segments.reduce((n, leg) => n + leg.distance, 0));
  const ready = `
 <div class="readiness ${blocked ? 'warning' : ''}">${blocked ? 'Free flight blocked · ' + blocked : 'Free flight ready'}</div>
 <div class="readiness ${!canRace && gates.length >= 2 ? 'warning' : ''}">${canRace ? 'Race ready' : gates.length < 2 ? (gates.length ? 'Add one more gate to race' : 'Add two gates to race') : report.raceBlocked ? 'Race pad · ' + report.raceBlocked : count + ' gate conflicts'}${gates.length >= 2 ? ' · ' + gates.length + ' gates · ' + length + ' m' : ''}</div>
 `;
  const warnings = `
 ${count || alternative ? '<div class="grid">' + buttons([...(count ? ['repair'] : []), ...(alternative ? ['alternative'] : [])]) + '</div>' : ''}
 ${count ? `<details id="conflicts"><summary class="warning">Review ${count} gate conflict${count === 1 ? '' : 's'}</summary><div class="exports">${issues.map((reason, i) => (reason ? `<button data-conflict="${i}">Gate ${i + 1} · ${reason}</button>` : '')).join('')}</div></details>` : ''}
 ${blocked || (report.raceBlocked && gates.length >= 2) ? '<p>Place a clear start pad or move the first gate.</p>' : ''}
 `;
  const flags = ` ${flaggedLegs.length ? `<details id="legs"><summary>Course legs · ${flaggedLegs.length} flagged</summary><div class="exports">${flaggedLegs.map((l) => `<button data-conflict="${l.to}">Gate ${l.from + 1}→${l.to + 1} · ${l.flag}</button>`).join('')}</div></details>` : ''}`;
  return { ready, warnings, flags };
}
export function flightPanel(report, r, buttons, options, gate) {
  if (!report) return '<p>Waiting for landscape…</p>';
  const { gates, blocked } = report;
  return `<button class="primary wide" data-action="race" aria-label="Send to Race" disabled>Send to Race ↗</button>
 <p>${gates.length < 2 ? 'Place at least two gates or generate a scenic course.' : 'Opens a timed race in the simulator. Review the flight checks in Diagnostics.'}</p>
 <details id="pad" ${blocked ? 'open' : ''}><summary>Start pad · ${r.spawn ? 'custom' : 'automatic'}</summary>
 <div class="grid">${buttons(['pad', 'auto pad'])}</div>
 ${r.spawn ? `<label>Pad heading °<input type="number" data-key="padYaw" step="any" value="${Math.round((r.spawn.yaw_rad * 180) / Math.PI)}"></label>` : ''}</details>
 ${
   r.features?.gates === false
     ? '<p>Enable Race gates in the viewport to edit the course.</p>'
     : `
 <h3>Course</h3>
 <button class="wide" data-action="scenic">Auto-route scenic course</button>
 <div class="grid">${buttons(['orbit', 'add', ...(gate ? ['move', 'delete'] : [])])}</div>
 ${
   gate
     ? `<div class="dimensions"><label>Gate<select data-key="gate">${options(
         gates.map((_, i) => 'Gate ' + (i + 1)),
         'Gate ' + (gates.indexOf(gate) + 1),
       )}</select></label><button data-action="focus">Focus</button></div>
 <div class="gate-fields">
 <label>Elevation · m<input type="number" step=".1" min="-500" max="1000" data-key="elevation" value="${gate.center[2].toFixed(1)}"></label>
 <label>Heading · °<input type="number" min="-360" max="360" step="1" data-key="heading" value="${Math.round((gate.yaw_rad * 180) / Math.PI)}"></label>
 <label>Radius · m<input type="number" min=".5" max="6" step=".1" data-key="size" value="${gate.radius_m.toFixed(1)}"></label></div>
 <label>Anchor<select data-key="anchor">${options(['absolute', 'terrain', 'water', 'bridge', 'bore'], gate.anchor ?? 'absolute')}</select></label>
 <div class="grid">${buttons([gate.locked ? 'unlock gate' : 'lock gate', 'insert', 'earlier', 'later', 'regenerate', 'reverse', ...(gates.length >= 3 ? ['optimize order'] : [])])}</div>`
     : '<p>Choose Add, then click the map to place gates in order. Or generate a route from the landscape.</p>'
 }
 `
 }
 `;
}
