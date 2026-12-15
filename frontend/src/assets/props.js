// Props world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 43. wooden crate --------------------------------------------------------

export function createCrate(seed = 1, { size = 1 } = {}) {
  const rng = makeRng(seed);
  const actualSize = size * range(rng, 0.9, 1.1);
  const group = new THREE.Group();
  const colliders = [];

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

  // Slat detail: horizontal planks on each face between the corner posts
  // 3 visible planks per face for a real wood-crate look
  const slatCount = 3;
  const slatH = (postH - edgeH * 2 - 0.02) / slatCount;
  // Slat wood — pick from a small palette of warm wood tones
  const slatPalette = [0x8a6f4d, 0x907550, 0x846848, 0x9a7855, 0x886a46];
  const slatMat = new THREE.MeshLambertMaterial({
    color: slatPalette[Math.floor(rng() * slatPalette.length)],
  });
  const slatGapMat = new THREE.MeshLambertMaterial({ color: 0x2a1a0a });
  for (let sl = 0; sl < slatCount; sl++) {
    const sy = lidThick + edgeH + sl * slatH + slatH * 0.5 + 0.01;
    const slatW = actualSize - frameW * 2;
    // Front and back face
    for (const zs of [-1, 1]) {
      const slat = mesh(new THREE.BoxGeometry(slatW, slatH * 0.85, frameW * 0.5), slatMat,
        0, sy, zs * (actualSize / 2 - frameW * 0.25));
      group.add(slat);
      // Gap line between slats (slightly recessed dark strip)
      if (sl < slatCount - 1) {
        group.add(mesh(new THREE.BoxGeometry(slatW, 0.01, frameW * 0.55), slatGapMat,
          0, sy + slatH * 0.5, zs * (actualSize / 2 - frameW * 0.25)));
      }
    }
    // Left and right face
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(frameW * 0.5, slatH * 0.85, slatW), slatMat,
        xs * (actualSize / 2 - frameW * 0.25), sy, 0));
    }
  }

  // Metal corner hardware — small dark L-brackets at the 8 corners
  const hardwareMat = new THREE.MeshLambertMaterial({ color: 0x555550 });
  const hw = frameW * 1.1;
  for (const xs of [-1, 1]) for (const zs of [-1, 1]) for (const ys of [0, 1]) {
    const cy = ys === 0 ? lidThick : actualSize - lidThick;
    // Horizontal plate
    group.add(mesh(new THREE.BoxGeometry(hw, 0.03, hw), hardwareMat,
      xs * (actualSize / 2 - hw / 2), cy, zs * (actualSize / 2 - hw / 2)));
  }

  // Stencil mark — a thin quad on one face simulating paint markings
  const stencilMat = new THREE.MeshLambertMaterial({
    color: 0x222222,
    transparent: true,
    opacity: 0.45,
  });
  group.add(mesh(new THREE.BoxGeometry(actualSize * 0.4, actualSize * 0.12, 0.01), stencilMat,
    0, actualSize * 0.5, -(actualSize / 2 + 0.001)));

  // Weathering — water-stain streaks and a scuffed/dented patch. Patches sit
  // flush on the face surface so they never push past the actualSize footprint.
  const stainMat = new THREE.MeshLambertMaterial({ color: 0x4a3a22 });
  const dentMat  = new THREE.MeshLambertMaterial({ color: 0x5a4830 });
  for (let s = 0; s < 1 + Math.floor(rng() * 3); s++) {
    const face = Math.floor(rng() * 4);
    const sx = face === 0 ? -1 : face === 1 ? 1 : 0;
    const sz = face === 2 ? -1 : face === 3 ? 1 : 0;
    const offset = actualSize / 2 + 0.001;
    const stainH = actualSize * range(rng, 0.2, 0.45);
    const along = range(rng, -actualSize * 0.25, actualSize * 0.25);
    if (sx !== 0) {
      group.add(mesh(new THREE.BoxGeometry(0.006, stainH, actualSize * 0.05), stainMat,
        sx * offset, actualSize * range(rng, 0.4, 0.6), along));
    } else {
      group.add(mesh(new THREE.BoxGeometry(actualSize * 0.05, stainH, 0.006), stainMat,
        along, actualSize * range(rng, 0.4, 0.6), sz * offset));
    }
  }
  // Dented/gouged patch on a random side
  {
    const da = rng() < 0.5 ? -1 : 1;
    group.add(mesh(
      new THREE.BoxGeometry(actualSize * range(rng, 0.12, 0.22), actualSize * range(rng, 0.1, 0.18), 0.012),
      dentMat,
      da * (actualSize / 2 - 0.006), actualSize * range(rng, 0.35, 0.65), range(rng, -actualSize * 0.2, actualSize * 0.2),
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

  // Posts — slightly varied lean and colour
  const postCount = panels + 1;
  for (let i = 0; i < postCount; i++) {
    const x = (i - panels / 2) * panelW;
    const lean = range(rng, -0.08, 0.08);

    // Per-post wood colour — palette of weathered wood tones
    const postPalette = [0x8a6f45, 0x907550, 0x826848, 0x9a7a52, 0x7e6442];
    const postMat = new THREE.MeshLambertMaterial({
      color: postPalette[i % postPalette.length],
    });
    const post = mesh(
      new THREE.CylinderGeometry(postR, postR * 1.15, postH, 8),
      postMat,
      x + lean, postH / 2, 0,
    );
    group.add(post);

    // Post cap — pyramid tip
    const capMat = new THREE.MeshLambertMaterial({ color: 0xb09060 });
    const postCap = mesh(
      new THREE.ConeGeometry(postR * 1.1, postR * 1.5, 4),
      capMat,
      x + lean, postH + postR * 0.75, 0,
    );
    postCap.rotation.y = Math.PI / 4;
    group.add(postCap);

    colliders.push({
      type: 'capsule',
      a: threeToPhys(x + lean, 0, 0),
      b: threeToPhys(x + lean, postH, 0),
      radius: postR * 1.1,
    });
  }

  // Horizontal rails — two per panel with picket weave
  const railHeights = [0.38, 0.82];
  const picketCount = Math.round(panelW / 0.12);
  const picketMat = new THREE.MeshLambertMaterial({ color: 0x9a8050 });

  for (let i = 0; i < panels; i++) {
    const x0 = (i - panels / 2) * panelW;
    const x1 = (i + 1 - panels / 2) * panelW;
    const railLen = Math.abs(x1 - x0);

    for (const railY of railHeights) {
      // Rail colour variation — pick from a tight wood palette
      const railPalette = [0x8a6f45, 0x8e7448, 0x866a42, 0x907650, 0x88704a];
      const railColour = railPalette[(i * 3 + Math.floor(rng() * 3)) % railPalette.length];
      const railMat = new THREE.MeshLambertMaterial({ color: railColour });
      const rail = mesh(
        new THREE.BoxGeometry(railLen, railD, railW),
        railMat,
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

    // Picket verticals between posts — thin slats
    for (let pk = 1; pk < picketCount; pk++) {
      // Occasional broken/missing picket for a weathered, gap-toothed fence
      if (rng() < 0.08) continue;
      const pkx = x0 + pk * (railLen / picketCount);
      let pkH = 0.95 + range(rng, -0.03, 0.03); // slight height variation
      // Some pickets are snapped short (top broken off)
      const broken = rng() < 0.12;
      if (broken) pkH *= range(rng, 0.45, 0.7);
      // Weathered greyed pickets mixed in with the warm-wood palette
      const picketPalette = [0x9a8050, 0xa08858, 0x927848, 0x9e8254, 0x8c7845, 0x988e78];
      const pickMat = new THREE.MeshLambertMaterial({
        color: picketPalette[(pk + (rng() < 0.3 ? 5 : 0)) % picketPalette.length],
      });
      const picket = mesh(
        new THREE.BoxGeometry(0.04, pkH, 0.025),
        pickMat,
        pkx, pkH / 2 + 0.02, 0.0005,
      );
      picket.rotation.z = range(rng, -0.02, 0.02); // slight warp
      group.add(picket);

      // Knot / crack mark on a few pickets (small dark recessed dot)
      if (!broken && rng() < 0.3) {
        group.add(mesh(
          new THREE.BoxGeometry(0.012, 0.012, 0.004),
          new THREE.MeshLambertMaterial({ color: 0x3a2a14 }),
          pkx, range(rng, 0.2, pkH * 0.9), 0.014,
        ));
      }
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

  // Fluted base — stepped rings for a decorative foundation
  const baseMat = new THREE.MeshLambertMaterial({ color: 0x4a5060 });
  group.add(mesh(new THREE.CylinderGeometry(poleR * 3.5, poleR * 4.5, 0.18, 8), baseMat,
    lean, 0.09, 0));
  group.add(mesh(new THREE.CylinderGeometry(poleR * 2.5, poleR * 3.5, 0.12, 8), baseMat,
    lean, 0.24, 0));
  group.add(mesh(new THREE.CylinderGeometry(poleR * 1.8, poleR * 2.5, 0.1, 8), baseMat,
    lean, 0.35, 0));

  // Tall pole — fluted (octagonal, not round) for visual interest
  const pole = mesh(
    new THREE.CylinderGeometry(poleR * 0.85, poleR * 1.5, height - 0.4, 8),
    MAT.metalDark,
    lean, 0.4 + (height - 0.4) / 2, 0,
  );
  group.add(pole);

  // Weathering: rust streaks bleeding down the pole + a peeling-paint patch.
  // Sleeves hug the pole radius so the collider footprint is unchanged.
  const rustMat = new THREE.MeshLambertMaterial({ color: 0x6a4128 });
  for (let s = 0; s < 2 + Math.floor(rng() * 2); s++) {
    const sy = range(rng, 0.5, height * 0.7);
    group.add(mesh(
      new THREE.CylinderGeometry(poleR * 1.06, poleR * 1.45, height * range(rng, 0.06, 0.16), 8),
      rustMat, lean, sy, 0,
    ));
  }
  // Faded/peeling paint patch low on the pole
  group.add(mesh(
    new THREE.CylinderGeometry(poleR * 1.5 + 0.003, poleR * 1.5 + 0.003, height * range(rng, 0.05, 0.1), 8),
    new THREE.MeshLambertMaterial({ color: 0x7a7e84 }),
    lean, range(rng, 0.5, 1.2), 0,
  ));

  colliders.push({
    type: 'capsule',
    a: threeToPhys(lean, 0, 0),
    b: threeToPhys(lean, height, 0),
    radius: poleR * 1.2,
  });

  // Curved arm — two segments with more graceful sweep
  const armLen = height * 0.3;
  const armThick = poleR * 0.7;
  const arm1 = mesh(
    new THREE.CylinderGeometry(armThick * 0.8, armThick, armLen * 0.6, 6),
    MAT.metal,
    lean + armLen * 0.2, height - armThick * 0.5, 0,
  );
  arm1.rotation.z = -0.65;
  group.add(arm1);

  const arm2 = mesh(
    new THREE.BoxGeometry(armLen * 0.55, armThick * 0.9, armThick * 0.9),
    MAT.metal,
    lean + armLen * 0.72, height + armLen * 0.1, 0,
  );
  group.add(arm2);

  // Lamp housing — elongated with shade
  const lampR = height * 0.08;
  const lampH = lampR * 0.7;
  const lampHousingMat = new THREE.MeshLambertMaterial({ color: 0x707878 });
  const lampHousing = mesh(
    new THREE.CylinderGeometry(lampR * 1.05, lampR * 0.9, lampH, 12),
    lampHousingMat,
    lean + armLen - lampR * 0.5, height - lampR * 0.3, 0,
  );
  group.add(lampHousing);

  // Lamp visor/shade overhanging the housing
  const visorMat = new THREE.MeshLambertMaterial({ color: 0x505055 });
  group.add(mesh(new THREE.CylinderGeometry(lampR * 1.3, lampR * 0.85, 0.06, 12),
    visorMat,
    lean + armLen - lampR * 0.5, height - lampR * 0.3 + lampH / 2 + 0.01, 0));

  // Emissive warm-white glow fill
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe090 });
  const glowSphere = new THREE.Mesh(
    new THREE.SphereGeometry(lampR * 0.45, 8, 6),
    glowMat,
  );
  glowSphere.position.set(lean + armLen - lampR * 0.5, height - lampR * 0.3, 0);
  group.add(glowSphere);

  // Hanging lamp diffuser ring (frosted-look disc under the housing)
  const diffuserMat = new THREE.MeshLambertMaterial({ color: 0xfffae8, transparent: true, opacity: 0.82 });
  group.add(mesh(new THREE.CylinderGeometry(lampR * 0.85, lampR * 0.85, 0.025, 12),
    diffuserMat,
    lean + armLen - lampR * 0.5, height - lampR * 0.3 - lampH / 2 - 0.01, 0));

  return { group, colliders };
}

// --- 46. tyre stack --------------------------------------------------------

export function createTyreStack(seed = 1, { count = 3 } = {}) {
  const rng = makeRng(seed);
  // Independent wear stream so mud/fade detail never shifts the per-tyre
  // offset that feeds the sphere colliders.
  const wear = makeRng(seed ^ 0x9e3779b9);
  const group = new THREE.Group();
  const colliders = [];

  const tyreR = 0.36;
  const tyreRad = 0.12;
  const tyreSlotH = tyreRad * 2.1;

  // Sidewall tread mat — slightly lighter than the tyre body
  const treadMat = new THREE.MeshLambertMaterial({ color: 0x2a2a2a });
  const hubMat = new THREE.MeshLambertMaterial({ color: 0x888880 });

  for (let i = 0; i < count; i++) {
    const y = tyreRad + i * tyreSlotH;
    const rotY = rng() * Math.PI * 2;
    // Slight lateral offset for a naturally stacked feel
    const offX = range(rng, -0.04, 0.04);
    const offZ = range(rng, -0.04, 0.04);

    // All per-tyre detail goes into a sub-group: keeps group.children.length === count
    const tyreGroup = new THREE.Group();
    tyreGroup.position.set(offX, y, offZ);

    // Main tyre torus — more tube segments for rounder section
    const tyre = mesh(
      new THREE.TorusGeometry(tyreR, tyreRad, 14, 22),
      MAT.tire,
      0, 0, 0,
    );
    tyre.rotation.x = Math.PI / 2;
    tyre.rotation.y = rotY;
    tyreGroup.add(tyre);

    // Tread pattern: radial tread blocks around the circumference (16 blocks)
    const treadCount = 16;
    const treadH = tyreRad * 0.22;
    const treadW = (Math.PI * tyreR * 2) / treadCount * 0.55;
    for (let tr = 0; tr < treadCount; tr++) {
      const ta = (tr / treadCount) * Math.PI * 2 + rotY;
      const tx = Math.cos(ta) * tyreR;
      const tz = Math.sin(ta) * tyreR;
      const tread = mesh(
        new THREE.BoxGeometry(treadW, treadH, tyreRad * 1.85),
        treadMat,
        tx, 0, tz,
      );
      tread.rotation.y = ta;
      tyreGroup.add(tread);
    }

    // Valve stem — tiny cylinder protruding from the inner rim
    const valveStem = mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.06, 5),
      new THREE.MeshLambertMaterial({ color: 0x888880 }),
      Math.cos(rotY) * (tyreR - tyreRad * 0.4), 0,
      Math.sin(rotY) * (tyreR - tyreRad * 0.4),
    );
    valveStem.rotation.z = Math.PI / 2;
    valveStem.rotation.y = rotY;
    tyreGroup.add(valveStem);

    // Rim / hub disc (inner fill to suggest the wheel cavity)
    const hub = mesh(
      new THREE.CylinderGeometry(tyreR * 0.55, tyreR * 0.55, tyreRad * 0.3, 10),
      hubMat,
      0, 0, 0,
    );
    hub.rotation.x = Math.PI / 2;
    tyreGroup.add(hub);

    // Weathering: dried-mud splatter clumps and a sun-faded sidewall arc, both
    // hugging the torus radius so the sphere collider footprint is unchanged.
    const mudMat = new THREE.MeshLambertMaterial({ color: 0x5a4a32 });
    const mudN = Math.floor(wear() * 4); // 0-3 mud clumps
    for (let m = 0; m < mudN; m++) {
      const ma = wear() * Math.PI * 2;
      const clump = mesh(
        new THREE.IcosahedronGeometry(tyreRad * range(wear, 0.18, 0.34), 0),
        mudMat,
        Math.cos(ma) * tyreR, range(wear, -tyreRad * 0.4, tyreRad * 0.4), Math.sin(ma) * tyreR,
      );
      clump.scale.set(1, range(wear, 0.5, 0.8), 1);
      tyreGroup.add(clump);
    }
    // Faded grey sidewall patch (cracked-rubber look)
    if (wear() < 0.6) {
      const fa = wear() * Math.PI * 2;
      const fade = mesh(
        new THREE.TorusGeometry(tyreR, tyreRad * 0.55, 4, 6, range(wear, 0.6, 1.4)),
        new THREE.MeshLambertMaterial({ color: 0x4a4a48 }),
        0, 0, 0,
      );
      fade.rotation.x = Math.PI / 2;
      fade.rotation.z = fa;
      tyreGroup.add(fade);
    }

    group.add(tyreGroup);

    colliders.push({
      type: 'sphere',
      center: threeToPhys(offX, y, offZ),
      radius: tyreR * 1.1,
    });
  }

  return { group, colliders };
}
