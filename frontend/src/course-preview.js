// Render a plan view from the actual ordered gate centres, never from an
// illustration of the site. No GPU, display list, or race tracker required.
export function coursePreview(gates, { width = 400, height = 172 } = {}) {
  const valid = gates?.filter(g => Array.isArray(g?.center) && g.center.length === 3 && g.center.every(Number.isFinite));
  if (!valid?.length) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let length = 0, climb = 0;
  for (const [i, { center: [x, y, z] }] of valid.entries()) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    if (i) {
      const [px, py, pz] = valid[i - 1].center;
      length += Math.hypot(x - px, y - py, z - pz);
      climb += Math.max(0, z - pz);
    }
  }
  const pad = 22;
  const scale = Math.min((width - 2*pad) / Math.max(1, maxX - minX), (height - 2*pad) / Math.max(1, maxY - minY));
  const points = valid.map(({ center: [x, y] }) => [
    Math.round(width / 2 + (x - (maxX + minX)/2) * scale),
    Math.round(height / 2 - (y - (maxY + minY)/2) * scale),
  ]);
  return { points, width, height, length, climb, minZ, maxZ };
}

export function previewSvg(preview) {
  if (!preview) return '';
  const { points, width, height } = preview;
  const path = points.map(p => p.join(',')).join(' ');
  const [sx, sy] = points[0], [fx, fy] = points.at(-1);
  const close = Math.hypot(fx-sx, fy-sy) < 14;
  // Arrows on long legs survive downscaling. Stack markers on vertical
  // gates coincide in plan view, so leave a ring at the shared position.
  let arrows = '', markers = '';
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i], [u, v] = points[i-1];
    const d = Math.hypot(x-u, y-v);
    if (d >= 36) {
      const angle = Math.round(Math.atan2(y-v, x-u) * 180/Math.PI);
      arrows += `<path transform="translate(${(x+u)/2} ${(y+v)/2}) rotate(${angle})" d="M-3 -4 2 0 -3 4" />`;
    }
    if (i + 1 < points.length) markers += `<circle cx="${x}" cy="${y}" r="${d < 4 ? 7 : 4}"/>`;
  }
  return `<svg class="course-trace" role="img" aria-label="Course from above, north up. Start in green, finish in gold."
      viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <g fill="none" stroke-linejoin="round" stroke-linecap="round">
      <polyline stroke="#081822" stroke-width="8" points="${path}"/>
      <polyline stroke="#5fead4" stroke-width="3" points="${path}"/>
      <g stroke="white" stroke-width="2.4">${arrows}</g>
      <g stroke="#c6fff7" stroke-width="2" fill="#13333d">${markers}</g>
    </g>
    <circle cx="${sx}" cy="${sy}" r="7" stroke="#092432" stroke-width="2" fill="#5fead4"/>
    ${close ? `<circle stroke="#ffc36d" stroke-width="2" fill="none" cx="${fx}" cy="${fy}" r="10"/>` :
      `<rect x="${fx-6}" y="${fy-6}" width="12" height="12" rx="2" fill="#ffc36d" stroke="#362516" stroke-width="2"/>`}
    <path d="M${width-25} 12l5 14 -5 -3 -5 3Z" fill="#b9c9d6"/>
    <text x="${width-25}" y="39" text-anchor="middle" fill="#b9c9d6" font-size="10">N</text>
  </svg>`;
}
