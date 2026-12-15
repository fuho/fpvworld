import * as T from 'three';
let atlas;
export function trimAtlas() {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  rect(0, 0, 256, 256, '#ecdaba');
  for (const x of [18, 134])
    for (const y of [18, 134]) {
      rect(x, y, 104, 104, '#263039');
      const g = ctx.createLinearGradient(x, y, x + 64, y + 90);
      g.addColorStop(0, '#1c3037');
      g.addColorStop(0.58, '#62828b');
      g.addColorStop(0.6, '#46585d');
      g.addColorStop(1, '#243b42');
      rect(x + 4, y + 6, 96, 96, g);
    }
  for (let y = 0; y < 256; y += 16)
    for (let x = 256; x < 512; x += 16) {
      rect(x, y, 16, 16, '#a4a4a4');
      const t = 206 + Math.sin(y * 11 + x) * 16;
      rect(x + 1, y + 2, 15, 14, 'rgb(' + t + ',' + t + ',' + t + ')');
      rect(x + 1, y + 2, 2, 14, '#eeeeee');
    }
  atlas = new T.CanvasTexture(c);
  atlas.anisotropy = 8;
  return atlas;
}
export function windowPanel() {
  const geo = new T.BoxGeometry();
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.49 + 0.005);
  return geo;
}
