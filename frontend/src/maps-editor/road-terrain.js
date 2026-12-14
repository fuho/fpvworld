import { ZONE } from './map-doc.js';
import { gradeRoads } from '../road-grade.js';
import { validInfrastructure } from '../infrastructure-layout.js';

// Always start from the sculpted map. Preview, undo and re-export never
// accumulate another layer of earthworks on the document itself.
export function gradedMap(doc, plan = doc.infrastructure) {
  if (!validInfrastructure(plan)) return doc;
  return gradeRoads(doc, plan.roads, {
    northFirst: true, protectedAt: (_x, _y, i) => doc.zones?.[i] === ZONE.WATER,
  });
}
