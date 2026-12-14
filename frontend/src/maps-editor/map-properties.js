/**
 * map-properties.js — Map Properties panel for the Map Editor sidebar.
 *
 * Mounts into the existing #map-props div and provides:
 *   - Name field
 *   - Origin section (lat/lon/alt_m/x_m/y_m)
 *   - Dimensions section with Resize button
 *   - Readonly grid readout (cols × rows)
 *
 * Exports:
 *   mountMapProperties(container, getDoc, onDocChanged)
 *   refreshMapProperties(doc)
 *   remapHeightfield(oldDoc, newWidth_m, newHeight_m, newSpacing_m)  — also used by tests
 */

// ---------------------------------------------------------------------------
// Remap logic (exported for unit tests)
// ---------------------------------------------------------------------------

/**
 * Given old doc and new dimensions, produce new heights and zones with
 * the overlapping region preserved. New area is zero-filled.
 *
 * @param {import('./map-doc.js').MapDoc} oldDoc
 * @param {number} newWidth_m
 * @param {number} newHeight_m
 * @param {number} newSpacing_m
 * @returns {{ newCols: number, newRows: number, newHeights: Float32Array, newZones: Uint8Array }}
 */
export function remapHeightfield(oldDoc, newWidth_m, newHeight_m, newSpacing_m) {
  const newCols = Math.round(newWidth_m / newSpacing_m) + 1;
  const newRows = Math.round(newHeight_m / newSpacing_m) + 1;
  const newHeights = new Float32Array(newCols * newRows);
  const newZones   = new Uint8Array(newCols * newRows);
  const newLandUse = new Uint8Array(newCols * newRows);
  const copyC = Math.min(oldDoc.cols, newCols);
  const copyR = Math.min(oldDoc.rows, newRows);
  for (let r = 0; r < copyR; r++) {
    for (let c = 0; c < copyC; c++) {
      newHeights[r * newCols + c] = oldDoc.heights[r * oldDoc.cols + c];
      newZones[r * newCols + c]   = oldDoc.zones[r * oldDoc.cols + c];
      newLandUse[r * newCols + c] = oldDoc.landUse?.[r * oldDoc.cols + c] ?? 0;
    }
  }
  return { newCols, newRows, newHeights, newZones, newLandUse };
}

// ---------------------------------------------------------------------------
// Inline styles (dark theme matching editor.html)
// ---------------------------------------------------------------------------

const S = {
  section: 'margin-bottom:12px',
  sectionTitle: [
    'font-size:11px', 'color:#6e7681', 'text-transform:uppercase',
    'letter-spacing:1.5px', 'margin-bottom:6px', 'display:block',
  ].join(';'),
  label: 'font-size:10px;color:#6e7681;display:block;margin-bottom:2px',
  input: [
    'width:100%', 'background:#1a1e25', 'color:#c9d1d9',
    'border:1px solid #2a2f38', 'border-radius:3px',
    'padding:3px 6px', 'font-size:12px', 'font-family:inherit',
    'box-sizing:border-box', 'margin-bottom:6px',
  ].join(';'),
  readout: 'font-size:11px;color:#6e7681;margin-bottom:6px',
  btn: [
    'width:100%', 'background:#1a1e25', 'color:#19f0a5',
    'border:1px solid #19f0a5', 'border-radius:3px',
    'padding:4px 8px', 'font-size:12px', 'font-family:inherit',
    'cursor:pointer', 'margin-top:4px',
  ].join(';'),
};

// ---------------------------------------------------------------------------
// Module-level refs so refreshMapProperties can reach the inputs
// ---------------------------------------------------------------------------

let _inputs = null;    // { name, lat, lon, alt_m, x_m, y_m, width_m, height_m, spacing_m }
let _readout = null;   // the cols×rows readout element

// ---------------------------------------------------------------------------
// mountMapProperties
// ---------------------------------------------------------------------------

/**
 * Mount the Map Properties panel into the given container element.
 *
 * @param {HTMLElement} container        the #map-props div
 * @param {() => import('./map-doc.js').MapDoc} getDoc   returns current doc
 * @param {(doc, needsFullRebuild: boolean) => void} onDocChanged
 */
export function mountMapProperties(container, getDoc, onDocChanged) {
  if (!container) return;
  container.innerHTML = '';

  // ── Helper to create a labeled input ────────────────────────────────────
  function makeInput(labelText, type, attrs, onChange) {
    const lbl = document.createElement('label');
    lbl.style.cssText = S.label;
    lbl.textContent = labelText;

    const inp = document.createElement('input');
    inp.type = type;
    inp.style.cssText = S.input;
    Object.assign(inp, attrs);

    inp.addEventListener('change', onChange);
    lbl.appendChild(inp);
    return { wrapper: lbl, inp };
  }

  // ── Section: Name ─────────────────────────────────────────────────────────
  const nameSection = document.createElement('div');
  nameSection.style.cssText = S.section;

  const nameTitle = document.createElement('span');
  nameTitle.className = 'panel-title';
  nameTitle.style.cssText = S.sectionTitle;
  nameTitle.textContent = 'Name';
  nameSection.appendChild(nameTitle);

  const { wrapper: nameWrapper, inp: nameInp } = makeInput('Map name', 'text', {}, (e) => {
    const doc = getDoc();
    if (doc) {
      doc.name = e.target.value;
      onDocChanged(doc, false);
    }
  });
  nameSection.appendChild(nameWrapper);

  container.appendChild(nameSection);

  // ── Section: Origin ───────────────────────────────────────────────────────
  const originSection = document.createElement('div');
  originSection.style.cssText = S.section;

  const originTitle = document.createElement('span');
  originTitle.className = 'panel-title';
  originTitle.style.cssText = S.sectionTitle;
  originTitle.textContent = 'Geo Origin';
  originSection.appendChild(originTitle);

  function makeOriginInput(labelText, key, step) {
    return makeInput(labelText, 'number', { step: String(step) }, (e) => {
      const doc = getDoc();
      if (!doc) return;
      const val = e.target.value === '' ? null : Number(e.target.value);
      doc.origin[key] = val;
      onDocChanged(doc, false);
    });
  }

  const { wrapper: latWrapper, inp: latInp }   = makeOriginInput('Latitude',   'lat',   0.000001);
  const { wrapper: lonWrapper, inp: lonInp }   = makeOriginInput('Longitude',  'lon',   0.000001);
  const { wrapper: altWrapper, inp: altInp }   = makeOriginInput('Altitude (m)', 'alt_m', 0.1);
  const { wrapper: xmWrapper, inp: xmInp }     = makeOriginInput('X offset (m)', 'x_m',  1);
  const { wrapper: ymWrapper, inp: ymInp }     = makeOriginInput('Y offset (m)', 'y_m',  1);

  originSection.appendChild(latWrapper);
  originSection.appendChild(lonWrapper);
  originSection.appendChild(altWrapper);
  originSection.appendChild(xmWrapper);
  originSection.appendChild(ymWrapper);

  container.appendChild(originSection);

  // ── Section: Dimensions ───────────────────────────────────────────────────
  const dimSection = document.createElement('div');
  dimSection.style.cssText = S.section;

  const dimTitle = document.createElement('span');
  dimTitle.className = 'panel-title';
  dimTitle.style.cssText = S.sectionTitle;
  dimTitle.textContent = 'Dimensions';
  dimSection.appendChild(dimTitle);

  const { wrapper: wWrapper, inp: wInp } = makeInput('Width (m)', 'number', { min: '32', max: '4096', step: '1' }, () => {});
  const { wrapper: hWrapper, inp: hInp } = makeInput('Height (m)', 'number', { min: '32', max: '4096', step: '1' }, () => {});
  const { wrapper: sWrapper, inp: sInp } = makeInput('Spacing (m)', 'number', { min: '0.5', max: '16', step: '0.5' }, () => {});

  dimSection.appendChild(wWrapper);
  dimSection.appendChild(hWrapper);
  dimSection.appendChild(sWrapper);

  // Readonly grid readout
  _readout = document.createElement('div');
  _readout.style.cssText = S.readout;
  dimSection.appendChild(_readout);

  // Resize button
  const resizeBtn = document.createElement('button');
  resizeBtn.style.cssText = S.btn;
  resizeBtn.textContent = 'Resize';
  resizeBtn.addEventListener('click', () => {
    const doc = getDoc();
    if (!doc) return;

    const newWidth_m   = Math.max(32, Math.min(4096, parseFloat(wInp.value)  || doc.width_m));
    const newHeight_m  = Math.max(32, Math.min(4096, parseFloat(hInp.value)  || doc.height_m));
    const newSpacing_m = Math.max(0.5, Math.min(16,  parseFloat(sInp.value)  || doc.spacing_m));

    const { newCols, newRows, newHeights, newZones, newLandUse } = remapHeightfield(doc, newWidth_m, newHeight_m, newSpacing_m);

    doc.width_m   = newWidth_m;
    doc.height_m  = newHeight_m;
    doc.spacing_m = newSpacing_m;
    doc.cols      = newCols;
    doc.rows      = newRows;
    doc.heights   = newHeights;
    doc.zones     = newZones;
    doc.landUse   = newLandUse;
    delete doc.infrastructure;

    _updateReadout(doc);
    onDocChanged(doc, true);
  });
  dimSection.appendChild(resizeBtn);

  container.appendChild(dimSection);

  // ── Store input refs for refreshMapProperties ──────────────────────────────
  _inputs = {
    name:    nameInp,
    lat:     latInp,
    lon:     lonInp,
    alt_m:   altInp,
    x_m:     xmInp,
    y_m:     ymInp,
    width_m: wInp,
    height_m: hInp,
    spacing_m: sInp,
  };

  // ── Populate from current doc ──────────────────────────────────────────────
  const initialDoc = getDoc();
  if (initialDoc) _populateInputs(initialDoc);
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function _updateReadout(doc) {
  if (!_readout) return;
  const square = doc.cols === doc.rows;
  _readout.textContent = `Grid: ${doc.cols} × ${doc.rows}${square ? ' (square)' : ' (non-square)'}`;
}

function _populateInputs(doc) {
  if (!_inputs) return;

  _inputs.name.value = doc.name ?? '';

  const origin = doc.origin ?? {};
  _inputs.lat.value   = origin.lat   != null ? String(origin.lat)   : '';
  _inputs.lon.value   = origin.lon   != null ? String(origin.lon)   : '';
  _inputs.alt_m.value = origin.alt_m != null ? String(origin.alt_m) : '0';
  _inputs.x_m.value   = origin.x_m  != null ? String(origin.x_m)   : '0';
  _inputs.y_m.value   = origin.y_m  != null ? String(origin.y_m)   : '0';

  _inputs.width_m.value   = String(doc.width_m);
  _inputs.height_m.value  = String(doc.height_m);
  _inputs.spacing_m.value = String(doc.spacing_m);

  _updateReadout(doc);
}

// ---------------------------------------------------------------------------
// refreshMapProperties — call after New/Load to sync UI to new doc
// ---------------------------------------------------------------------------

/**
 * Refresh all input values to reflect the given doc (e.g. after New/Load).
 *
 * @param {import('./map-doc.js').MapDoc} doc
 */
export function refreshMapProperties(doc) {
  if (!doc) return;
  _populateInputs(doc);
}
