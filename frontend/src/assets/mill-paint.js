// Mill Run's painted surfaces. All graphics are seeded and baked once on
// load. The building uses four shared maps irrespective of the bay count.
import * as THREE from 'three';
import { makeRng, mesh } from './_kit.js';

function paint(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  draw(ctx, makeRng(3705));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// Cast slab joints, tie holes, streaks of rust from the fixings and paint
// worn back to the aggregate. Upper half of the sheet also tiles on the roof.
function concrete(ctx, rng) {
  const { width: size } = ctx.canvas;
  const image = ctx.createImageData(size, size);
  const bytes = image.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const v = 179 + (rng() - 0.5) * 43;
      bytes[i] = v + 5;
      bytes[i+1] = v;
      bytes[i+2] = v - 9;
      bytes[i+3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  // Wall height is 9 m. A stripe at 2 m gives a reference even without OSD.
  const stripe = size * (1 - 2 / 9);
  ctx.fillStyle = 'rgba(0,89,101,.84)';
  ctx.fillRect(0, stripe, size, size - stripe);
  ctx.fillRect(0, stripe - 24, size, 10);
  ctx.fillStyle = '#e0cfab';
  ctx.fillRect(0, stripe - 14, size, 14);
  for (let i = 0; i < 1600; i++) {
    const x = rng() * size, y = stripe - 25 + rng() * 260;
    ctx.fillStyle = 'rgba(179,171,153,.6)';
    ctx.fillRect(x, y, 0.5 + rng() * 7, rng() * 3);
  }
  for (let x = 0; x < size; x += 256) {
    for (let y = 0; y < size; y += 128) {
      ctx.fillStyle = `rgba(57,42,34,${0.02 + rng()*0.1})`;
      ctx.fillRect(x, y, 256, 128);
      ctx.strokeStyle = 'rgba(41,36,32,.32)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, 256, 128);
      for (const dx of [16, 240]) for (const dy of [16, 112]) {
        ctx.fillStyle = 'rgba(49,39,34,.5)';
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, 2.8, 0, Math.PI * 2);
        ctx.fill();
        if (rng() < 0.37) {
          ctx.fillStyle = 'rgba(105,55,18,.24)';
          ctx.fillRect(x + dx - 1, y + dy, 2 + rng() * 2, 8 + rng() * 61);
        }
      }
    }
  }
  for (let i = 0; i < 450; i++) {
    const x = rng()*size, y = rng()*size;
    const dark = rng() < 0.65 ? '64,47,37' : '235,228,198';
    ctx.fillStyle = `rgba(${dark},.048)`;
    ctx.fillRect(x, y, 2 + rng() * 30, 8 + rng() * 155);
  }
  const shade = ctx.createLinearGradient(0, 0, 0, size);
  shade.addColorStop(0, 'rgba(22,25,32,.44)');
  shade.addColorStop(0.17, 'rgba(22,25,32,0)');
  shade.addColorStop(0.83, 'rgba(22,25,32,0)');
  shade.addColorStop(1, 'rgba(22,25,32,.57)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, size, size);
}

// Re-project adjacent box faces in metres. A cut for a window or a door
// removes only the appropriate piece of the paint, with no floating decal.
function surface(group, source, material, roof = false) {
  for (const part of group.children) {
    if (part.material !== source) continue;
    const { position: p, normal: n, uv } = part.geometry.attributes;
    for (let i = 0; i < p.count; i++) {
      const x = part.position.x + p.getX(i);
      const y = part.position.y + p.getY(i);
      const z = part.position.z + p.getZ(i);
      const u = Math.abs(n.getX(i)) > 0.5 ? z : x;
      const v = Math.abs(n.getY(i)) > 0.5 ? z : y;
      uv.setXY(i, u / 12, roof ? v / 8 : v / 9);
    }
    part.material = material;
  }
}

function bayStencils(ctx, rng) {
  for (let bay = 0; bay < 2; bay++) {
    ctx.save();
    ctx.translate(256 + bay * 512, 256);
    ctx.fillStyle = bay ? '#ea5226' : '#017f8b';
    ctx.fillRect(-238, -220, 476, 440);
    ctx.fillStyle = '#fff6db';
    ctx.textAlign = 'center';
    ctx.font = '900 345px sans-serif';
    ctx.fillText(bay ? 'B' : 'A', 0, 68);
    ctx.fillRect(-164, 112, 328, 11);
    ctx.font = 'bold 47px sans-serif';
    ctx.fillText(bay ? 'S O U T H' : 'N O R T H', 0, 183);
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 960; i++) {
      ctx.fillRect(-240 + rng()*480, -220 + rng()*440, 0.7 + rng()*6, 1 + rng()*4);
    }
    ctx.restore();
  }
}

function floorWear(ctx, rng, columns, walls) {
  // Canvas units are metres, looking down with north at the top.
  ctx.scale(ctx.canvas.width / 40, ctx.canvas.height / 60);
  ctx.translate(20, 30);
  function stain(x, z, w, d, alpha, rotation = 0) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(rotation);
    ctx.scale(w, d);
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    shade.addColorStop(0, `rgba(16,14,18,${alpha})`);
    shade.addColorStop(1, 'rgba(16,14,18,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  for (const z of columns) for (const side of [-1, 1]) {
    stain(side * 10, -z, 2.6, 2.6, 0.58);
    stain(side * 10, -z, 1.1, 1.1, 0.83);
  }
  for (const [, x, y, yaw] of walls) {
    stain(x, -y, 6, 1.4, 0.56, -yaw);
    stain(x, -y, 5, 0.46, 0.88, -yaw);
  }
  for (let i = 0; i < 30; i++) {
    const x = (rng()-0.5)*39, z = (rng()-0.5)*60;
    stain(x, z, 0.3 + rng()*1.7, 0.25 + rng(), 0.34);
    for (let j = 0; j < 11; j++) stain(x + rng()-0.5, z + rng()-0.5, 0.24, 0.16, rng()*0.6);
  }
  // Old forklift tyre arcs. Nothing rises above the collision plane.
  for (let i = 0; i < 4; i++) for (const side of [-1, 1]) {
    const offset = side * 0.72 + (rng() - 0.5) * 0.12;
    ctx.strokeStyle = 'rgba(19,18,23,.19)';
    ctx.lineWidth = 0.21;
    ctx.beginPath();
    ctx.moveTo(-2.2 + offset, 30);
    ctx.bezierCurveTo(-3 + offset, 15, -3 + offset, 9, 6, 8 + offset);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(2.4 + offset, -30);
    ctx.bezierCurveTo(3 + offset, -16, 5 + offset, -7, -4, -7 + offset);
    ctx.stroke();
  }
  // Worn ticks in both directions. The pilot crosses one pair every 3 m.
  for (const side of [-1, 1]) {
    for (let z = -30; z <= 30; z += 3) {
      ctx.fillStyle = 'rgba(251,241,207,.85)';
      const width = z % 6 === 0 ? 1.25 : 0.58;
      ctx.fillRect(side * 6.35, z - 0.12, -side * width, 0.24);
    }
    ctx.fillStyle = 'rgba(255,215,100,.9)';
    for (let i = 0; i < 19; i++) {
      ctx.save();
      ctx.translate(-5.65 + i * 0.63, side * 27.8);
      ctx.transform(1, 0, 0.58*side, 1, 0, 0);
      ctx.fillRect(-0.15, -0.5, 0.3, 1);
      ctx.restore();
    }
  }
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (let i = 0; i < 3200; i++) ctx.fillRect(rng()*40 - 20, rng()*60 - 30, rng()*0.16, rng()*0.08);
}

export function createMillPaint() {
  if (typeof document === 'undefined' || !document.createElement?.('canvas')?.getContext?.('2d')) return null;
  const panel = paint(1024, 1024, concrete);
  panel.wrapS = panel.wrapT = THREE.RepeatWrapping;
  const wall = new THREE.MeshLambertMaterial({ map: panel });
  // Tile the unpainted part of the cast finish across roof and ceiling.
  const slab = paint(512, 512, ctx => ctx.drawImage(panel.image, 256, 128, 512, 512, 0, 0, 512, 512));
  slab.wrapS = slab.wrapT = THREE.RepeatWrapping;
  const roof = new THREE.MeshLambertMaterial({ map: slab, color: 0xbfc6ce });
  const sign = new THREE.MeshLambertMaterial({ map: paint(1024, 512, bayStencils), alphaTest: 0.46 });
  return {
    wall: (group, source) => surface(group, source, wall),
    roof: (group, source) => surface(group, source, roof, true),
    addDetails(root, columns, walls) {
      for (const end of [-1, 1]) for (const side of [-1, 1]) for (const facing of [-1, 1]) {
        const geo = new THREE.PlaneGeometry(4.5, 4.5);
        const uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i)/2 + (end > 0 ? 0.5 : 0));
        const bay = mesh(geo, sign, side * (end < 0 ? 14 : 10), 4.7, end * 30 + facing * 0.25);
        if (facing < 0) bay.rotation.y = Math.PI;
        bay.userData.noCastShadow = true;
        root.add(bay);
      }
      const map = paint(1024, 1536, (ctx, rng) => floorWear(ctx, rng, columns, walls));
      const wear = mesh(new THREE.PlaneGeometry(40, 60), new THREE.MeshLambertMaterial({
        transparent: true, depthWrite: false, map,
      }), 0, 0.011, 0);
      wear.rotation.x = -Math.PI / 2;
      wear.userData.noCastShadow = true;
      root.add(wear);
    },
  };
}
