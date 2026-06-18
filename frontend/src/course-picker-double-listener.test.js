// course-picker-double-listener.test.js — regression test for the
// double-listener bug in _renderEmpty.
//
// BUG (pre-fix): When "My Courses" is empty, _renderEmpty attached click
// listeners to the tab buttons (lines 426-433). _render then ALSO attached
// them immediately after _renderMyCourses returned (lines 163-170). Result:
// every tab click fired _render twice → loadLeaderboard / loadCourses
// double-fired on every tab switch.
//
// FIX: Removed the duplicate addEventListener wiring from _renderEmpty.
// _render is the single owner of tab-listener wiring.
//
// Test strategy — source-level assertions (same idiom as course-picker-stale-board):
//   1. _renderEmpty must NOT contain addEventListener for tab buttons.
//   2. _render must contain the tab-listener wiring (it remains the canonical owner).
//   3. _renderEmpty body must not reference '#cp-tab-challenges' or '#cp-tab-mycourses'
//      via querySelector (proves the duplicate wiring was fully removed).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// ---------------------------------------------------------------------------
// Source-level helpers
// ---------------------------------------------------------------------------

function readSource() {
  const __filename = fileURLToPath(import.meta.url);
  return readFileSync(join(dirname(__filename), 'course-picker.js'), 'utf8');
}

/**
 * Extract the body of a named function from source text.
 * Returns the substring from the `function <name>(` to its matching closing brace,
 * inclusive. Returns '' if not found.
 */
function extractFunctionBody(src, fnName) {
  const markerIdx = src.indexOf(`function ${fnName}(`);
  if (markerIdx === -1) return '';
  // Walk forward from the first '{' after the marker.
  let start = src.indexOf('{', markerIdx);
  if (start === -1) return '';
  let depth = 0;
  let end = -1;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  return end === -1 ? '' : src.slice(markerIdx, end + 1);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('course-picker double-listener fix (_renderEmpty tab buttons)', () => {
  it('_renderEmpty must exist in source', () => {
    const src = readSource();
    expect(src).toContain('function _renderEmpty(');
  });

  it('_render must exist in source', () => {
    const src = readSource();
    expect(src).toContain('function _render(');
  });

  it('_renderEmpty does NOT wire tab-button click listeners (fix: duplicate removed)', () => {
    const src = readSource();
    const body = extractFunctionBody(src, '_renderEmpty');
    expect(body, '_renderEmpty body must be extractable').not.toBe('');

    // The duplicate wiring queried for '#cp-tab-challenges' or '#cp-tab-mycourses'
    // inside _renderEmpty. After the fix, neither should be present.
    expect(body).not.toContain('#cp-tab-challenges');
    expect(body).not.toContain('#cp-tab-mycourses');
  });

  it('_renderEmpty does NOT call addEventListener for tab switching (fix: no double listener)', () => {
    const src = readSource();
    const body = extractFunctionBody(src, '_renderEmpty');
    expect(body, '_renderEmpty body must be extractable').not.toBe('');

    // Before the fix, _renderEmpty had two addEventListener calls that referenced
    // `activeTab = 'challenges'` and `activeTab = 'mycourses'` then called _render.
    // After the fix, _renderEmpty adds exactly ONE listener: the cancel button.
    // Count the addEventListener calls in the _renderEmpty body.
    const listenerMatches = body.match(/addEventListener/g) || [];
    expect(
      listenerMatches.length,
      '_renderEmpty should have exactly 1 addEventListener (for #cp-cancel only)'
    ).toBe(1);
  });

  it('_render is the single canonical owner of tab-listener wiring', () => {
    const src = readSource();
    const body = extractFunctionBody(src, '_render');
    expect(body, '_render body must be extractable').not.toBe('');

    // _render must wire both tab buttons
    expect(body).toContain('#cp-tab-challenges');
    expect(body).toContain('#cp-tab-mycourses');
    expect(body).toContain('addEventListener');
  });

  it('source: tab-button queries in _renderEmpty are gone (structural double-check)', () => {
    const src = readSource();
    const renderEmptyBody = extractFunctionBody(src, '_renderEmpty');

    // Before fix: _renderEmpty had exactly 3 addEventListener calls
    // (cancel + challenges-tab + mycourses-tab). After fix: only cancel.
    const listenersInEmpty = (renderEmptyBody.match(/addEventListener/g) || []).length;
    expect(listenersInEmpty).toBe(1); // only the cancel button

    // Before fix: the body contained the pattern `activeTab = 'challenges'`
    // inside a tab-click listener. After fix it must not.
    expect(renderEmptyBody).not.toContain("activeTab = 'challenges'");
    expect(renderEmptyBody).not.toContain("activeTab = 'mycourses'");
  });
});
