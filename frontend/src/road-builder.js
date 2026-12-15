// Shared road, bridge and utility geometry for the island and custom maps.
import * as THREE from 'three';
import { createPowerPole, createWireSpan, createBridge, placeColliders } from './world-assets.js';
import { anchorWorld } from './world-layout-math.js';
import { riverTangentAt as riverTangent } from './rivers.js';
import { ROAD_MAT, LANE_MAT, ROAD_SHOULDER_MAT, ROAD_MARK_MAT, ROAD_EDGE_MAT } from './world-materials.js';

export function createRoadBuilder({ root, colliders, groundH, roadSamples = [], bridgesPlaced = [], polesPlaced = [] }) {
  // The road centre controls the entire cross section, including paint.
  // Crown drains to both shoulders and disappears at a flat bridge seat.
  function crown(offset, i, count, startDeck, endDeck) {
    if ((i === 0 && startDeck) || (i === count - 1 && endDeck)) return 0;
    return 0.015 * Math.abs(offset);
  }
  function ribbonAlong(pts, width, mat, lift = 0.07, grade = groundH, startDeck, endDeck) {
    if (pts.length < 2) return;
    const asphalt = mat === ROAD_MAT || mat === LANE_MAT;
    if (asphalt) {
      const pos = [], idx = [], uv = [];
      // Square the final cross-section to the deck. A normal computed
      // from the curved approach alone leaves a wedge missing at one edge.
      function tangent(i) {
        const deck = i === 0 ? startDeck : i === pts.length - 1 ? endDeck : null;
        return deck ? [Math.cos(deck.yaw), Math.sin(deck.yaw)] : riverTangent(pts, i);
      }
      const offsets = [-width / 2, 0, width / 2];
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        roadSamples.push({ px, py, clearance: (width / 2 + 1.0) ** 2 });
        const [tx, ty] = tangent(i);
        const nx = -ty, ny = tx;
        for (const sShift of offsets) {
          const vx = px + nx * sShift, vy = py + ny * sShift;
          uv.push(vx / 4, vy / 4);
          pos.push(vx, grade(px, py) + lift - crown(sShift, i, pts.length, startDeck, endDeck), -vy);
        }
        if (i > 0) {
          const b = i * 3;
          idx.push(
            b - 3, b, b - 2, b, b + 1, b - 2,
            b - 2, b + 1, b - 1, b + 1, b + 2, b - 1,
          );
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      root.add(m);

      // Gravel/packed-earth road shoulders softening the asphalt edge into turf/sand.
      const shoulderW = mat === ROAD_MAT ? 0.95 : 0.60;
      for (const side of [-1, 1]) {
        const sPos = [], sIdx = [], sUv = [];
        for (let i = 0; i < pts.length; i++) {
          const [px, py] = pts[i];
          const [tx, ty] = tangent(i);
          const nx = -ty, ny = tx;
          const inner = (width / 2 - 0.08) * side;
          const wobble = 0.18 * Math.sin(px * 0.27 + py * 0.19);
          const outer = (width / 2 + shoulderW + wobble) * side;
          const [aOff, bOff] = side > 0 ? [inner, outer] : [outer, inner];
          const [aLift, bLift] = side > 0 ? [lift - 0.015, 0.02] : [0.02, lift - 0.015];
          for (const [off, lf] of [[aOff, aLift], [bOff, bLift]]) {
            const vx = px + nx * off, vy = py + ny * off;
            sUv.push(vx / 4, vy / 4);
            // The outer verge falls to terrain, forming a solid embankment
            // instead of a floating sheet along a raised bridge approach.
            const z = off === outer ? groundH(vx, vy)
              : grade(px, py) - crown(off, i, pts.length, startDeck, endDeck);
            sPos.push(vx, z + lf, -vy);
          }
          if (i > 0) {
            const b = i * 2;
            sIdx.push(b - 2, b, b - 1, b, b + 1, b - 1);
          }
        }
        const sGeo = new THREE.BufferGeometry();
        sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
        sGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
        sGeo.setIndex(sIdx);
        sGeo.computeVertexNormals();
        const sm = new THREE.Mesh(sGeo, ROAD_SHOULDER_MAT);
        sm.receiveShadow = true;
        root.add(sm);
      }
      return;
    }

    const pos = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      const [tx, ty] = riverTangent(pts, i); // centered-difference tangent
      const nx = -ty, ny = tx;
      for (const sShift of [-width / 2, width / 2]) {
        const vx = px + nx * sShift, vy = py + ny * sShift;
        pos.push(vx, grade(vx, vy, i) + lift, -vy);
      }
      if (i > 0) {
        const b = i * 2;
        idx.push(b - 2, b, b - 1, b, b + 1, b - 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    root.add(m);
  }

  // Road markings: yellow centre-line dashes + white edge stripes along `pts`.
  // Dashes are separate thin quads so they survive the static-mesh merge.
  // `dashLen` and `gapLen` in metres; stripes are continuous thin ribbons.
  function roadMarkings(pts, roadWidth = 4, grade = groundH, startDeck, endDeck) {
    if (pts.length < 2) return;
    const markLift = 0.09; // just above the asphalt
    const edgeW = 0.18;    // white edge stripe width
    const dashW = 0.14;    // yellow dash width
    const dashLen = 3.0;   // metres painted
    const gapLen = 4.5;    // metres gap

    // Edge stripes: continuous white ribbons along each shoulder.
    for (const side of [-1, 1]) {
      const edgeOffset = (roadWidth / 2 - edgeW / 2 - 0.1) * side;
      const sidePts = pts.map(([px, py], i) => {
        const deck = i === 0 ? startDeck : i === pts.length - 1 ? endDeck : null;
        const [tx, ty] = deck ? [Math.cos(deck.yaw), Math.sin(deck.yaw)] : riverTangent(pts, i);
        const nx = -ty, ny = tx;
        return [px + nx * edgeOffset, py + ny * edgeOffset];
      });
      ribbonAlong(sidePts, edgeW, ROAD_EDGE_MAT, markLift, (_x, _y, i) =>
        grade(...pts[i]) - crown(edgeOffset, i, pts.length, startDeck, endDeck));
    }

    // Centre-line dashes: walk the pts arc-length and emit short quads.
    let inDash = true;
    let dashAcc = 0;
    const dashPos = [], dashIdx = [];
    let baseIdx = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const segLen = Math.hypot(bx - ax, by - ay);
      let walked = 0;
      while (walked < segLen) {
        const phase = inDash ? dashLen : gapLen;
        const remaining = phase - dashAcc;
        const step = Math.min(remaining, segLen - walked);
        const t0 = walked / segLen, t1 = (walked + step) / segLen;

        if (inDash) {
          // Emit a quad for this sub-segment.
          const interpPts = [
            [ax + (bx - ax) * t0, ay + (by - ay) * t0],
            [ax + (bx - ax) * t1, ay + (by - ay) * t1],
          ];
          const z0 = grade(ax, ay), z1 = grade(bx, by);
          for (const [j, [px, py]] of interpPts.entries()) {
            // Use the per-segment tangent for the half-normal.
            const [tx, ty] = riverTangent(pts, i);
            const nx = -ty, ny = tx;
            for (const sShift of [-dashW / 2, dashW / 2]) {
              const vx = px + nx * sShift, vy = py + ny * sShift;
              dashPos.push(vx, z0 + (j ? t1 : t0) * (z1 - z0) + markLift, -vy);
            }
          }
          dashIdx.push(baseIdx, baseIdx + 2, baseIdx + 1, baseIdx + 2, baseIdx + 3, baseIdx + 1);
          baseIdx += 4;
        }

        dashAcc += step;
        walked += step;
        if (dashAcc >= phase) {
          dashAcc = 0;
          inDash = !inDash;
        }
      }
    }
    if (dashPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(dashPos, 3));
      geo.setIndex(dashIdx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, ROAD_MARK_MAT);
      m.receiveShadow = true;
      root.add(m);
    }
  }


  function drawRoad({ bridges, dryRuns, width }, junctions, junction = null) {
    for (const bridge of bridges) {
      const { cx, cy, yaw, zBase, span, deckH } = bridge;
      const steps = Math.ceil(span);
      for (let i = 0; i <= steps; i++) {
        const d = span * (i / steps - 0.5);
        roadSamples.push({ px: cx + d * Math.cos(yaw), py: cy + d * Math.sin(yaw), clearance: (width / 2 + 1) ** 2 });
      }
      const b = createBridge(50 + bridgesPlaced.length, {
        span, deckH, width: width + 1, groundAt: (x, y) => groundH(
          cx + x * Math.cos(yaw) - y * Math.sin(yaw),
          cy + x * Math.sin(yaw) + y * Math.cos(yaw),
        ) - zBase,
      });
      b.group.position.set(cx, zBase, -cy);
      b.group.rotation.y = yaw;
      root.add(b.group);
      colliders.push(...placeColliders(b.colliders, [cx, cy, zBase], yaw, 1));
      bridgesPlaced.push({ ...bridge, x: cx, y: cy });
      // Continue both edge stripes and dashes across the deck slab.
      roadMarkings([bridge.entry, bridge.exit], width, () => bridge.deckTop - 0.07, bridge, bridge);

      // Bridge-approach wing posts flanking both shoulders at entry & exit so
      // crossings read immediately as turn references from FPV at speed.
      const postWhite = new THREE.MeshLambertMaterial({ color: 0xeee9dd });
      const postBand = new THREE.MeshLambertMaterial({ color: 0xe87a24 });
      const tx = Math.cos(yaw), ty = Math.sin(yaw);
      const nx = -ty, ny = tx;
      const lat = width / 2 + 0.82;
      for (const [endPt, dir] of [[bridge.entry, -1], [bridge.exit, 1]]) {
        for (const back of [1.8, 5.2]) {
          for (const side of [-1, 1]) {
            const px = endPt[0] + tx * dir * back + nx * side * lat;
            const py = endPt[1] + ty * dir * back + ny * side * lat;
            const pz = groundH(px, py);
            const postH = 1.05;
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.20, postH, 0.20), postWhite);
            post.position.set(px, pz + postH * 0.5 - 0.08, -py);
            post.rotation.y = yaw;
            post.castShadow = true;
            post.receiveShadow = true;
            root.add(post);
            const band = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.22), postBand);
            band.position.set(px, pz + postH * 0.72 - 0.08, -py);
            band.rotation.y = yaw;
            root.add(band);
          }
        }
      }
    }
    for (const [i, run] of dryRuns.entries()) {
      // Bring pavement, paint and verges up to exactly the same deck height.
      const ramps = [bridges[i - 1], bridges[i]].filter(Boolean);
      // A curved approach can swing back beside a bridge. Limit the rise to
      // the near bank, with distance measured out from the deck end.
      const grade = (x, y) => {
        const h = groundH(x, y);
        let z = h;
        for (const bridge of ramps) {
          const [ax, ay] = bridge === bridges[i] ? bridge.entry : bridge.exit;
          const d = Math.hypot(x - ax, y - ay);
          // A preserved water cell can pull the bilinear sample down at the
          // bank. Continue the graded bed there and meet the deck exactly.
          if (d >= 5) continue;
          const seat = bridge.deckTop - 0.07;
          z = Math.max(seat - d * 0.18, Math.min(z, seat + d * 0.18));
        }
        return z;
      };
      ribbonAlong(run, width, ROAD_MAT, 0.07, grade, bridges[i - 1], bridges[i]);
      // Split paint at each junction. Filtering the points would draw
      // a straight chord across the gap when the markings resume.
      let paint = [];
      function paintSection() {
        roadMarkings(paint, width, grade,
          paint[0] === run[0] ? bridges[i - 1] : null,
          paint.at(-1) === run.at(-1) ? bridges[i] : null);
      }
      for (const point of run) {
        if (junctions.some(hub => {
          const radius = hub === junction ? 7.5 : 4;
          return (point[0] - hub[0]) ** 2 + (point[1] - hub[1]) ** 2 < radius ** 2;
        })) {
          paintSection();
          paint = [];
        } else {
          paint.push(point);
        }
      }
      paintSection();
    }
  }

  // ==== power lines: poles face the run, wires hang between real anchors ====

  function powerRun(pts) {
    let prevArmX = null, prevArmY = null;
    polesPlaced.push(...pts);
    const poles = pts.map(([x, y], i) => {
      const pa = pts[Math.max(0, i - 1)];
      const pb = pts[Math.min(pts.length - 1, i + 1)];
      // Crossarm perpendicular to the wire run; keep handedness consistent along the run
      // so outer wires never twist/cross between poles.
      let yaw = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) + Math.PI / 2;
      const ax = Math.cos(yaw), ay = Math.sin(yaw);
      if (prevArmX !== null && (ax * prevArmX + ay * prevArmY) < 0) {
        yaw += Math.PI;
      }
      prevArmX = Math.cos(yaw);
      prevArmY = Math.sin(yaw);
      const asset = createPowerPole(700 + ((x * 7 + y * 13) | 0), { height: 10.5 });
      const z = groundH(x, y) - 0.08;
      asset.group.position.set(x, z, -y);
      asset.group.rotation.y = yaw;
      root.add(asset.group);
      colliders.push(...placeColliders(asset.colliders, [x, y, z], yaw, 1));
      return { asset, px: x, py: y, z, yaw };
    });
    for (let i = 0; i < poles.length - 1; i++) {
      // Connect all 3 primary top-arm insulators
      for (let w = 0; w < poles[i].asset.wireAnchors.length; w++) {
        const pa = anchorWorld(poles[i], poles[i].asset.wireAnchors[w]);
        const pb = anchorWorld(poles[i + 1], poles[i + 1].asset.wireAnchors[w]);
        const span = createWireSpan(pa, pb, { sag: 0.65 });
        root.add(span.group);
        colliders.push(...span.colliders);
      }
      // Connect both secondary lower-arm neutral/service insulators too
      const lowerA = poles[i].asset.lowerWireAnchors || [];
      const lowerB = poles[i + 1].asset.lowerWireAnchors || [];
      for (let w = 0; w < Math.min(lowerA.length, lowerB.length); w++) {
        const pa = anchorWorld(poles[i], lowerA[w]);
        const pb = anchorWorld(poles[i + 1], lowerB[w]);
        const span = createWireSpan(pa, pb, { sag: 0.50 });
        root.add(span.group);
        colliders.push(...span.colliders);
      }
    }
  }

  return { drawRoad, ribbonAlong, powerRun };
}
