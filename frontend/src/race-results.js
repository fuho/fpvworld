// Produce one official result before any PB, medal, career or board writes.
// Raw times remain available for flying the actual trajectory of the ghost.
import { RaceMode, leaderboardMode } from './race-modes.js';
import { addLeaderboardEntry, getPersonalBest, getTopEntries } from './leaderboard.js';

export function scoreRace(race, event, config, penaltyLaps = 0) {
  const fullHeat = config.mode === RaceMode.N_LAPS;
  const rawMs = fullHeat ? race.rawTotalMs : event.rawMs;
  const timePenaltyMs = fullHeat ? race.timePenaltyMs : event.timePenaltyMs;
  const missedGates = fullHeat ? race.missedGates : event.missedGates;
  const practiceReason = race.practiceReason || (penaltyLaps > 0 ? 'Jump start' : null);
  return {
    lapMs: rawMs + timePenaltyMs,
    rawMs, timePenaltyMs, missedGates,
    lapCount: Math.max(0, race.lapCount - penaltyLaps),
    penaltyLaps,
    practiceReason,
    mode: config.mode,
    // A gate-by-gate comparison only makes sense for the same complete lap.
    splits: fullHeat || missedGates ? [] : race.lastSplits.slice(),
  };
}

export function recordRace(board, result, config, { courseName, droneName, specClass, samples }) {
  const mode = leaderboardMode(config);
  const pb = getPersonalBest(board, courseName, mode, droneName);
  const { lapMs, rawMs, timePenaltyMs, missedGates, splits } = result;
  const canRecord = !result.practiceReason && Number.isFinite(lapMs) && lapMs > 0;
  const isBest = canRecord && (!pb || lapMs < pb.lapMs);
  // A cut course has no valid line to follow. Preserve the last complete ghost.
  const previousLine = getTopEntries(board, courseName, mode, droneName).find(row => row.ghost?.length >= 2);
  const fastestLine = !previousLine || lapMs < previousLine.lapMs;
  const ghost = canRecord && fastestLine && !missedGates && samples?.length >= 2 ? samples : undefined;
  const added = canRecord && addLeaderboardEntry(board, {
    lapMs, rawMs, timePenaltyMs, missedGates, splits, courseName, droneName,
    mode, specClass, timestamp: Date.now(), ghost,
  }).added;
  return { added, isBest, pb, ghost, deltaMs: canRecord && pb ? lapMs - pb.lapMs : null };
}
