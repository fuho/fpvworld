import { describe, expect, it } from 'vitest';
import { coursePreview, previewSvg } from './course-preview.js';

describe('race map', () => {
  it('keeps north up, aspect ratio and a start and finish margin', () => {
    const map = coursePreview([{ center: [4, -7, 1] }, { center: [7, -3, 1] }]);
    const [[sx, sy], [fx, fy]] = map.points;
    expect(sy - fy).toBe(128);
    expect(fx - sx).toBe(96);
    expect(fy).toBe(22);
    expect(map.length).toBe(5);
    expect(previewSvg(map)).toContain('rotate(-53)');
  });
  it('includes stacked gates, climbs and descents in actual distances', () => {
    const map = coursePreview([0,12,4,7].map(z => ({ center: [0,0,z] })));
    expect(map).toMatchObject({ minZ: 0, maxZ: 12, length: 23, climb: 15 });
    expect(map.points[0]).toEqual(map.points.at(-1));
    expect(previewSvg(map)).not.toMatch(/NaN|Infinity/);
  });
  it('only includes finite data from imported courses', () => {
    expect(coursePreview([null, {}, { center: [NaN,0,0] }, { center: ['bad',1,1] }])).toBeNull();
    expect(previewSvg(null)).toBe('');
    expect(previewSvg(coursePreview([{ center: [1,1,1] }]))).toContain('<svg');
  });
});
