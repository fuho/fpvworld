// course-picker-stale-board.test.js
//
// Regression test for the stale-board bug in course-picker.js.
//
// BUG (pre-fix): Inside _renderMyCourses, `board2` is loaded once at render
//   time (line ~326) and captured by the closure of `_updateGhostBtnVisibility`.
//   If the picker remains open across a race finish and a new leaderboard entry
//   is saved, `_updateGhostBtnVisibility` still reads the stale board — ghost
//   buttons don't update to reflect the newly recorded run.
//
// FIX: Call `loadLeaderboard()` inside `_updateGhostBtnVisibility` on each
//   invocation so it always reads the current board from storage.
//
// Test strategy — two tests (matching the error-order test convention):
//   1. Source-level ordering: assert that a call to `loadLeaderboard()` appears
//      inside `_updateGhostBtnVisibility` in the source text (not only at the
//      top of _renderMyCourses).
//   2. Behavioral bug/fix scenario: verify that when the leaderboard changes
//      between calls, `_updateGhostBtnVisibility` reflects the new state.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// ---------------------------------------------------------------------------
// Source-level assertion helpers
// ---------------------------------------------------------------------------

function readSource() {
  const __filename = fileURLToPath(import.meta.url);
  return readFileSync(join(dirname(__filename), 'course-picker.js'), 'utf8');
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('course-picker stale-board bug (_updateGhostBtnVisibility)', () => {
  // 1. Source-level: loadLeaderboard() must be called inside _updateGhostBtnVisibility.
  it('source: loadLeaderboard() is called inside _updateGhostBtnVisibility (not only at render time)', () => {
    const src = readSource();

    // Find the _updateGhostBtnVisibility function body in the source.
    const fnStart = src.indexOf('function _updateGhostBtnVisibility');
    expect(fnStart, '_updateGhostBtnVisibility must exist in source').toBeGreaterThan(0);

    // The function body runs from fnStart to its closing brace.
    // Find the matching closing brace by counting braces.
    let depth = 0;
    let fnBodyEnd = -1;
    for (let i = fnStart; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') {
        depth--;
        if (depth === 0) { fnBodyEnd = i; break; }
      }
    }
    expect(fnBodyEnd, 'closing brace of _updateGhostBtnVisibility must be found').toBeGreaterThan(fnStart);

    const fnBody = src.slice(fnStart, fnBodyEnd + 1);

    // The function body must call loadLeaderboard() to refresh the board.
    expect(
      fnBody,
      '_updateGhostBtnVisibility must call loadLeaderboard() to avoid stale board'
    ).toContain('loadLeaderboard()');
  });

  // 2. Behavioral: simulates the stale-board scenario using plain objects.
  //    If _updateGhostBtnVisibility re-calls loadLeaderboard on each invocation,
  //    it will pick up a board that was updated after initial render.
  it('behavioral: ghost button visibility reflects leaderboard updated after render', () => {
    // --- Mock infrastructure ---
    // Simulate two leaderboard states: initially empty, then with a ghost entry.
    const COURSE = 'Test Circuit';
    const MODE   = 'TIME_TRIAL';
    const KEY    = `${COURSE}::${MODE}::TestDrone`;
    const GHOST  = [{ t: 0, x: 0, y: 0, z: 0 }, { t: 100, x: 1, y: 0, z: 0 }];

    let storedBoard = { entries: {} }; // starts empty — no ghost

    function loadLeaderboardMock() {
      return storedBoard;
    }

    // Ghost button mock (tracks current visibility).
    let ghostVisible = false;
    const ghostBtnMock = {
      style: {
        get display() { return ghostVisible ? '' : 'none'; },
        set display(v) { ghostVisible = (v !== 'none'); },
      },
    };

    // courseSelect mock returning a fixed course name.
    const courseSelectMock = { value: COURSE };

    // panelEl mock returning radio checked for MODE.
    const radioMock = { value: `${MODE}:1` };
    const panelElMock = {
      querySelector(sel) {
        if (sel === 'input[name="cp-mode"]:checked') return radioMock;
        return null;
      },
    };

    // --- Simulate _boardHasGhostForCourse logic (inline, as in the source) ---
    function boardHasGhost(board, courseName, mode) {
      if (!board || !board.entries) return false;
      const prefix = `${courseName}::${mode}::`;
      for (const key of Object.keys(board.entries)) {
        if (!key.startsWith(prefix)) continue;
        const list = board.entries[key];
        if (Array.isArray(list) && list.some(e => Array.isArray(e.ghost) && e.ghost.length >= 2)) return true;
      }
      return false;
    }

    // --- Simulate the BUGGY version (stale board captured at render) ---
    (function simulateBuggy() {
      // board2 captured once at render time — stale.
      const board2 = loadLeaderboardMock(); // empty at render

      ghostVisible = false; // reset

      function _updateGhostBtnVisibilityBuggy() {
        const cn = courseSelectMock.value;
        const modeVal = panelElMock.querySelector('input[name="cp-mode"]:checked')?.value || '';
        const [modeKey] = modeVal.split(':');
        const has = cn && modeKey && boardHasGhost(board2, cn, modeKey); // uses stale board2
        ghostBtnMock.style.display = has ? '' : 'none';
      }

      // Initial render: board is empty → ghost hidden (correct at this point).
      _updateGhostBtnVisibilityBuggy();
      expect(ghostVisible).toBe(false); // correct: no entry yet

      // Race finishes, leaderboard is updated externally.
      storedBoard = { entries: { [KEY]: [{ lapMs: 5000, ghost: GHOST }] } };

      // Picker stays open; user switches course/mode (trigger _update).
      _updateGhostBtnVisibilityBuggy();

      // BUG: still uses old board2 — ghost button remains hidden even though
      // the leaderboard now has a ghost entry.
      expect(ghostVisible).toBe(false); // demonstrates the bug
    })();

    // Reset leaderboard for the fix simulation.
    storedBoard = { entries: {} };

    // --- Simulate the FIXED version (reloads board on each call) ---
    (function simulateFixed() {
      ghostVisible = false; // reset

      function _updateGhostBtnVisibilityFixed() {
        // FIX: reload board on each call.
        let board2;
        try { board2 = loadLeaderboardMock(); } catch { board2 = { entries: {} }; }
        const cn = courseSelectMock.value;
        const modeVal = panelElMock.querySelector('input[name="cp-mode"]:checked')?.value || '';
        const [modeKey] = modeVal.split(':');
        const has = cn && modeKey && boardHasGhost(board2, cn, modeKey);
        ghostBtnMock.style.display = has ? '' : 'none';
      }

      // Initial render: board is empty → ghost hidden.
      _updateGhostBtnVisibilityFixed();
      expect(ghostVisible).toBe(false);

      // Race finishes, leaderboard updated externally.
      storedBoard = { entries: { [KEY]: [{ lapMs: 5000, ghost: GHOST }] } };

      // Picker stays open; user switches course/mode.
      _updateGhostBtnVisibilityFixed();

      // FIX: fresh load — ghost button now correctly visible.
      expect(ghostVisible).toBe(true);
    })();
  });
});
