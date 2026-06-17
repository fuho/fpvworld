// Props world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 43. wooden crate --------------------------------------------------------

export function createCrate(seed = 1, { size = 1 } = {}) {
  const rng = makeRng(seed);
  const actualSize = size * range(rng, 0.9, 1.1);
  const group = new THREE.Group();
  const colliders = [];

  // Main body: a lid slab on top and bottom frame.
  const lidThick = actualSize * 0.08;
  const frameW = actualSize * 0.06;

  // Top lid slab.
  group.add(mesh(
    new THREE.BoxGeometry(actualSize, lidThick, actualSize),
    MAT.wood,
    0, actualSize - lidThick / 2, 0,
  ));

  // Bottom slab.
  group.add(mesh(
    new THREE.BoxGeometry(actualSize, lidThick, actualSize),
    MAT.wood,
    0, lidThick / 2, 0,
  ));

  // Four corner posts (vertical edge strips).
  const half = actualSize / 2 - frameW / 2;
  const postH = actualSize - lidThick;
  for (const xs of [-1, 1]) {
    for (const zs of [-1, 1]) {
      group.add(mesh(
        new THREE.BoxGeometry(frameW, postH, frameW),
        MAT.bark,
        xs * half, lidThick + postH / 2, zs * half,
      ));
    }
  }

  // Edge trim strips (horizontal, running along each side).
  const edgeH = actualSize * 0.15;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(frameW, edgeH, actualSize - frameW),
      MAT.wood,
      xs * (actualSize / 2 - frameW / 2), lidThick + edgeH / 2 + actualSize * 0.15, 0,
    ));
  }
  for (const zs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(actualSize - frameW, edgeH, frameW),
      MAT.wood,
      0, lidThick + edgeH / 2 + actualSize * 0.15, zs * (actualSize / 2 - frameW / 2),
    ));
  }

  colliders.push({
    type: 'box',
    center: threeToPhys(0, actualSize / 2, 0),
    half: [actualSize / 2, actualSize / 2, actualSize / 2],
    yaw: 0,
  });

  return { group, colliders };
}

// --- 44. wooden fence -------------------------------------------------------

export function createFencePanel(seed = 1, { panels = 3, panelW = 2 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const postR = 0.06;
  const postH = 1.2;
  const railW = 0.04;
  const railD = 0.03;

  // Create panels worth of posts (panels + 1 posts).
  const postCount = panels + 1;
  for (let i = 0; i < postCount; i++) {
    const x = (i - panels / 2) * panelW;
    const lean = range(rng, -0.08, 0.08);
    const post = mesh(
      new THREE.CylinderGeometry(postR, postR, postH, 8),
      MAT.wood,
      x + lean, postH / 2, 0,
    );
    group.add(post);

    colliders.push({
      type: 'capsule',
      a: threeToPhys(x + lean, 0, 0),
      b: threeToPhys(x + lean, postH, 0),
      radius: postR * 1.1,
    });
  }

  // Add horizontal rails between posts (two per panel).
  const railHeights = [0.4, 0.8];
  for (let i = 0; i < panels; i++) {
    const x0 = (i - panels / 2) * panelW;
    const x1 = (i + 1 - panels / 2) * panelW;
    const railLen = Math.abs(x1 - x0);

    for (const railY of railHeights) {
      const rail = mesh(
        new THREE.BoxGeometry(railLen, railD, railW),
        MAT.bark,
        (x0 + x1) / 2, railY, 0,
      );
      group.add(rail);

      colliders.push({
        type: 'box',
        center: threeToPhys((x0 + x1) / 2, railY, 0),
        half: [railLen / 2, railW / 2, railD / 2],
        yaw: 0,
      });
    }
  }

  return { group, colliders };
}

// --- 45. street lamp post ---------------------------------------------------

export function createLampPost(seed = 1, { height = 5 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const poleR = 0.03;
  const lean = range(rng, -0.12, 0.12);

  // Tall pole.
  const pole = mesh(
    new THREE.CylinderGeometry(poleR, poleR, height, 8),
    MAT.metalDark,
    lean, height / 2, 0,
  );
  group.add(pole);

  colliders.push({
    type: 'capsule',
    a: threeToPhys(lean, 0, 0),
    b: threeToPhys(lean, height, 0),
    radius: poleR * 1.2,
  });

  // Horizontal arm extending from the top.
  const armLen = height * 0.3;
  const armThick = poleR * 0.6;
  const arm = mesh(
    new THREE.BoxGeometry(armLen, armThick, armThick),
    MAT.metal,
    lean + armLen / 2, height - armThick / 2, 0,
  );
  group.add(arm);

  // Lamp housing at the end of the arm: a flattened cylinder.
  const lampR = height * 0.08;
  const lampH = lampR * 0.6;
  const lampHousing = mesh(
    new THREE.CylinderGeometry(lampR, lampR, lampH, 12),
    MAT.metal,
    lean + armLen - lampR * 0.5, height - lampR * 0.3, 0,
  );
  group.add(lampHousing);

  // Tiny glow-hint sphere inside the lamp.
  const glowSphere = mesh(
    new THREE.SphereGeometry(lampR * 0.4, 8, 8),
    MAT.gateAlt,
    lean + armLen - lampR * 0.5, height - lampR * 0.3, 0,
  );
  group.add(glowSphere);

  return { group, colliders };
}

// --- 46. tyre stack --------------------------------------------------------

export function createTyreStack(seed = 1, { count = 3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const tyreR = 0.36;
  const tyreRad = 0.12;

  const tyreSlotH = tyreRad * 2.1; // vertical height per tyre when laid flat
  for (let i = 0; i < count; i++) {
    const y = tyreRad + i * tyreSlotH;
    const rotY = rng() * Math.PI * 2;

    const tyre = mesh(
      new THREE.TorusGeometry(tyreR, tyreRad, 10, 16),
      MAT.tire,
      0, y, 0,
    );
    // Lay the torus flat (torus is in XY plane by default; rotate to XZ).
    tyre.rotation.x = Math.PI / 2;
    tyre.rotation.y = rotY;
    group.add(tyre);

    colliders.push({
      type: 'sphere',
      center: threeToPhys(0, y, 0),
      radius: tyreR * 1.1,
    });
  }

  return { group, colliders };
}
