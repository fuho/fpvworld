// Challenge identity survives a site load. Only ids and choices travel in
// the link. Geometry, tiers and ghosts come from the destination's catalog.
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';
import { RaceRuleset } from './race-start.js';
import { SPEC_CLASSES, filterBySpecClass } from './spec-class.js';

let alder;
export async function loadAlderCourse() {
  if (!alder) {
    const [{ alderValley }, { buildRaceCourse }] = await Promise.all([
      import('./maps-editor/alder-valley.js'),
      import('./maps-editor/send-to-race.js'),
    ]);
    alder ??= buildRaceCourse(alderValley());
  }
  return alder;
}

export function challengesAt(scene, alderCourse) {
  if (scene === 'alder') {
    if (!alderCourse) return [];
    return [{
      id: 'alder-valley', scene, category: 'intermediate',
      description: 'Follow the river north, climb over the crossing and return along the eastern bank.',
      course: { name: alderCourse.name, gates: alderCourse.gates, theme: 0x4de2a8 },
      tiers: { gold: 22000, silver: 30000, bronze: 42000 },
    }];
  }
  return BUNDLED_CHALLENGES.filter(c => (c.scene ?? 'island') === scene);
}

export const CHALLENGE_PARAMS = ['challenge', 'rule', 'board', 'ghost'];

export function challengeParams(challenge, { ruleset, boardClass, withGhost }) {
  return {
    challenge: challenge.id, rule: ruleset, board: boardClass,
    ...(withGhost ? { ghost: 'best' } : {}),
  };
}

export function readChallenge(query, scene, alderCourse) {
  const challenge = challengesAt(scene, alderCourse).find(c => c.id === query.get('challenge'));
  if (!challenge) return null;
  const boardClass = query.get('board');
  return {
    challenge,
    options: {
      ruleset: query.get('rule') === RaceRuleset.PLUS_5S ? RaceRuleset.PLUS_5S : RaceRuleset.STRICT,
      boardClass: SPEC_CLASSES.includes(boardClass) ? boardClass : 'All',
      withGhost: query.get('ghost') === 'best',
    },
  };
}

// A board filter is a view across quads. It never sets the class stamped on
// a lap, which is always derived from the quad the pilot actually flew.
export function courseStandings(board, courseName, mode, boardClass = 'All') {
  const prefix = `${courseName}::${mode}::`;
  const rows = [];
  for (const [key, list] of Object.entries(board?.entries ?? {})) {
    if (key.startsWith(prefix) && Array.isArray(list)) rows.push(...list);
  }
  return filterBySpecClass(rows, boardClass).sort((a, b) => a.lapMs - b.lapMs);
}

export function bestGhostEntry(rows) {
  return rows.find(row => Array.isArray(row.ghost) && row.ghost.length >= 2 && !row.missedGates);
}
