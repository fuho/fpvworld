import { describe, it, expect } from 'vitest';
import {
  createWaterQuery,
  smoothRoadSpline,
  routeTerrainRoad,
  splitRoadAtWater,
  offsetShoulderPath,
  selectVillageLane,
} from './road-network.js';

describe('road-network.js', () => {
  it('smoothRoadSpline eliminates sharp polygonal kinks along curved waypoints', () => {
    const raw = [[0, 0], [30, 0], [30, 30], [60, 30]];
    const smooth = smoothRoadSpline(raw, { stepM: 2.5 });
    expect(smooth.length).toBeGreaterThan(20);
    // Measure max turning angle between consecutive segments — must be smooth (< 25°)
    let maxTurn = 0;
    for (let i = 1; i < smooth.length - 1; i++) {
      const ax = smooth[i][0] - smooth[i - 1][0];
      const ay = smooth[i][1] - smooth[i - 1][1];
      const bx = smooth[i + 1][0] - smooth[i][0];
      const by = smooth[i + 1][1] - smooth[i][1];
      const dot = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
      const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
      if (angle > maxTurn) maxTurn = angle;
    }
    expect(maxTurn).toBeLessThan(0.45); // < 25.8 deg per 2.5 m step (no 90° kinks!)
  });

  it('splitRoadAtWater never emits wet road points and builds a bridge across rivers/lakes', () => {
    // Pond of radius 8 centered at (30, 0)
    const groundH = (x, y) => (Math.hypot(x - 30, y) < 8 ? -0.5 : 2.0);
    const wq = createWaterQuery({
      groundH,
      waterLevel: -1.0,
      lakes: [{ cx: 30, cy: 0, radius: 8, surfaceZ: 0.5 }],
    });
    const pts = smoothRoadSpline([[0, 0], [30, 0], [60, 0]], { stepM: 2.0 });
    const { dryRuns, bridges } = splitRoadAtWater(pts, wq, { groundH });

    expect(dryRuns.length).toBe(2);
    expect(bridges.length).toBe(1);
    expect(bridges[0].span).toBeGreaterThan(15);
    expect(bridges[0].deckTop).toBeGreaterThan(0.5 + 1.4);
    for (const run of dryRuns) {
      for (const [x, y] of run) {
        expect(wq.waterAt(x, y).wet).toBe(false);
      }
    }
  });

  it('routeTerrainRoad bends around a steep hill in organic mode and cuts straighter in planned mode', () => {
    // Steep cone hill centered at (50, 0)
    const groundH = (x, y) => Math.max(0, 26 - Math.hypot(x - 50, y) * 0.9);
    const wq = createWaterQuery({ groundH, waterLevel: -2 });
    const organic = routeTerrainRoad([0, 0], [100, 0], { groundH, waterQuery: wq, style: 0.0, gridStep: 8 });
    const planned = routeTerrainRoad([0, 0], [100, 0], { groundH, waterQuery: wq, style: 1.0, gridStep: 8 });
    const maxYOrganic = Math.max(...organic.map((p) => Math.abs(p[1])));
    const maxYPlanned = Math.max(...planned.map((p) => Math.abs(p[1])));
    expect(maxYOrganic).toBeGreaterThan(12); // skirts around the hill
    expect(maxYOrganic).toBeGreaterThanOrEqual(maxYPlanned);
  });

  it('routeTerrainRoad routes around an inland lake instead of wading through it', () => {
    const groundH = (x, y) => (Math.hypot(x - 50, y) < 12 ? -0.5 : 2.0);
    const wq = createWaterQuery({
      groundH,
      waterLevel: -2,
      lakes: [{ cx: 50, cy: 0, radius: 12, surfaceZ: 0.4 }],
    });
    const path = routeTerrainRoad([10, 0], [90, 0], { groundH, waterQuery: wq, style: 0.4, gridStep: 8 });
    const smooth = smoothRoadSpline(path, { stepM: 2.5 });
    const wetCount = smooth.filter(([x, y]) => wq.waterAt(x, y).wet).length;
    expect(wetCount).toBe(0);
  });

  it('offsetShoulderPath keeps power poles on dry ground along a road', () => {
    const groundH = (x, y) => (y > 2 ? -2.0 : 2.0); // water to the north
    const wq = createWaterQuery({ groundH, waterLevel: -1.0 });
    const roadPts = smoothRoadSpline([[0, 0], [40, 0], [80, 0]], { stepM: 3 });
    const poles = offsetShoulderPath(roadPts, { offsetM: 4, spacingM: 20, side: 1, waterQuery: wq });
    expect(poles.length).toBeGreaterThanOrEqual(3);
    for (const [x, y] of poles) {
      expect(wq.isDry(x, y)).toBe(true);
    }
  });

  it('detects a flooded verge between river samples even with a dry centreline', () => {
    const groundH = () => 0;
    const water = createWaterQuery({
      groundH, river: { pts: [[0, 4], [20, 4]], zs: [1, 1] }, riverWidthAt: () => 2,
    });
    const pts = smoothRoadSpline([[-10, 0], [30, 0]], { stepM: 1 });
    expect(water.isDry(10, 0)).toBe(true);
    expect(water.isDry(10, 3)).toBe(false);
    const { bridges } = splitRoadAtWater(pts, water, { groundH, halfWidth: 3 });
    expect(bridges).toHaveLength(1);
    expect(bridges[0].deckTop).toBeGreaterThan(2.4);
  });

  it('rejects impossible crossings without leaving two disconnected road stubs', () => {
    const groundH = x => Math.abs(x) < 30 ? -4 : 1;
    const waterQuery = createWaterQuery({ groundH });
    const ends = [[-60, 0], [60, 0]];
    const plan = splitRoadAtWater(smoothRoadSpline(ends), waterQuery, { groundH });
    expect(plan).toEqual({ dryRuns: [], bridges: [], blocked: true });
    expect(routeTerrainRoad(...ends, { groundH, waterQuery, bounds: 70 })).toEqual([]);
  });

  it('splitRoadAtWater with gridSpacing steps bridge seats onto fully dry terrain cells', () => {
    // Channel spans x in [-4.5, 4.5]; a dry point at x = -5.1 sits in cell [-6, -4]
    // whose x = -4 corner is still wet, so gridSpacing = 2 steps the seat to <= -6.
    const groundH = (x) => (Math.abs(x) < 4.5 ? -2.0 : 2.0);
    const wq = createWaterQuery({ groundH, waterLevel: -1.0 });
    const pts = smoothRoadSpline([[-20, 0], [20, 0]], { stepM: 1.0 });
    const { bridges } = splitRoadAtWater(pts, wq, { groundH, halfWidth: 2, gridSpacing: 2 });
    expect(bridges).toHaveLength(1);
    for (const [x, y] of [bridges[0].entry, bridges[0].exit]) {
      const x0 = Math.floor(x / 2) * 2, y0 = Math.floor(y / 2) * 2;
      for (const gx of [x0, x0 + 2]) for (const gy of [y0, y0 + 2]) {
        expect(wq.isDry(gx, gy)).toBe(true);
      }
    }
  });

  it('selectVillageLane rotates onto a level contour instead of cutting into a steep slope', () => {
    // Steep E-W mountain slope (z grows fast with -x), completely flat N-S (along y).
    const groundH = (x) => Math.max(0, -x * 0.45);
    const picked = selectVillageLane({
      candidates: [[0, 0]],
      headings: [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4],
      lengths: [24, 36, 48],
      groundH,
      isDry: () => true,
      preferredHub: [0, 0],
      preferredHeading: 0,
      preferredLength: 44,
      minPlots: 1,
    });
    expect(picked).toBeTruthy();
    // Should choose the N-S contour (heading = PI/2), not the E-W cliff (heading = 0).
    expect(Math.abs(picked.heading - Math.PI / 2)).toBeLessThan(0.01);
    expect(picked.maxCut).toBeLessThan(2.5);
  });
});
