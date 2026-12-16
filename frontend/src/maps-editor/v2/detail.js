// A 4 × 4 patch uses all 16 boundary vertices even beside a full-detail
// neighbor. Preserve shorelines, earthworks and rough terrain at any range.
export function distantIndices({ grid, ground, water, bed }, row, col, size) {
  const { rows, cols } = grid;
  const endX = Math.min(cols - 1, col + size),
    endY = Math.min(rows - 1, row + size);
  const out = [];
  function simplify(k) {
    const mid = ground[k + 2 * cols + 2],
      dx = (ground[k + 2 * cols + 4] - ground[k + 2 * cols]) / 4,
      dy = (ground[k + 4 * cols + 2] - ground[k + 2]) / 4;
    for (let y = 0; y <= 4; y++)
      for (let x = 0; x <= 4; x++) {
        const i = k + x + y * cols;
        if (
          water[i] >= ground[i] ||
          bed[i] !== ground[i] ||
          Math.abs(ground[i] - mid - (x - 2) * dx - (y - 2) * dy) > 0.12
        )
          return false;
      }
    return true;
  }
  for (let y = row; y < endY; y += 4)
    for (let x = col; x < endX; x += 4) {
      const k = y * cols + x;
      if (x + 4 <= endX && y + 4 <= endY && simplify(k)) {
        const mid = k + 2 * cols + 2;
        for (let j = 0; j < 4; j++) {
          const left = k + j * cols,
            bottom = k + 4 * cols + j;
          out.push(
            mid,
            left,
            left + cols,
            mid,
            bottom,
            bottom + 1,
            mid,
            left + 4 + cols,
            left + 4,
            mid,
            k + j + 1,
            k + j,
          );
        }
      } else {
        for (let v = y; v < Math.min(endY, y + 4); v++)
          for (let u = x; u < Math.min(endX, x + 4); u++) {
            const i = v * cols + u;
            out.push(i, i + cols, i + 1, i + cols, i + cols + 1, i + 1);
          }
      }
    }
  return out;
}

// Clip to 64-pixel tile boundaries in the atlas. Canvas and WebGL count
// rows from opposite ends. Include the antialiased edge of the brush.
export function dirtyTiles({ points, radius }, { width, depth }, canvas) {
  const sx = canvas.width / width,
    sy = canvas.height / depth;
  let left = canvas.width,
    top = canvas.height,
    right = 0,
    bottom = 0;
  for (const [x, y] of points) {
    const u = (x + width / 2) * sx,
      v = (depth / 2 - y) * sy;
    left = Math.min(left, u - radius * sx - 2);
    right = Math.max(right, u + radius * sx + 2);
    top = Math.min(top, v - radius * sy - 2);
    bottom = Math.max(bottom, v + radius * sy + 2);
  }
  left = Math.max(0, Math.floor(left / 64) * 64);
  top = Math.max(0, Math.floor(top / 64) * 64);
  right = Math.min(canvas.width, Math.ceil(right / 64) * 64);
  bottom = Math.min(canvas.height, Math.ceil(bottom / 64) * 64);
  return { left, top, w: right - left, h: bottom - top, dstY: canvas.height - bottom };
}
