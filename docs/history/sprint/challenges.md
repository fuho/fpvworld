# Sprint: Challenge Content & Sharing (Wave 4)

Branch: `sprint/challenges`  
Base: `integration` at `60a9d5e`  
Epics: #4 Challenge/scenario layer · #5 Course export-import share string

---

## Features shipped

### #4 — Bundled challenge courses

**New file:** `frontend/src/bundled-challenges/index.js`

Five curated courses are exported as `BUNDLED_CHALLENGES`, each carrying full gate
data in `serializeCourse` format (schema 1) plus challenge metadata:

| id | category | gates | description |
|----|----------|-------|-------------|
| `shoreline-sprint` | beginner | 5 | Sweeping shoreline circuit on large gates |
| `power-loop-pier` | intermediate | 6 | Oval with a stacked power-loop gate pair |
| `technical-slalom` | technical | 8 | Tight left/right chicane on small gates |
| `island-circuit` | advanced | 10 | Full perimeter orbit, medium/large mix |
| `cliff-dive` | advanced | 7 | Ridge-to-shoreline elevation drama |

`CHALLENGE_CATEGORIES` is also exported: `['beginner', 'intermediate', 'advanced', 'technical']`.

#### Medal tier field shape (for Manager J's `medalFor()` helper)

Every entry in `BUNDLED_CHALLENGES` carries:

```js
tiers: {
  gold:   <number>,   // target lap/race time in milliseconds — best
  silver: <number>,   // milliseconds — intermediate
  bronze: <number>,   // milliseconds — achievable
}
```

Invariant enforced by tests: `gold < silver < bronze`, all positive numbers.
These are meant to be passed directly to `medalFor(value, tiers)` as the second
argument — the field names (`gold`, `silver`, `bronze`) are intentional so the
helper can key into them by name.

`onStart` in `course-picker.js` now accepts an optional 4th argument `tiers` when
launched from the Challenges tab:

```js
onStart(courseName, gates, { mode: RaceMode.TIME_TRIAL, laps: 1 }, challenge.tiers)
```

**Course picker** (`frontend/src/course-picker.js`) was extended with a tab bar.
The panel now opens on the **Challenges** tab by default, showing all bundled
courses with tier targets formatted as `🥇 45.0s  🥈 60.0s  🥉 80.0s`. The
existing **My Courses** tab is reached via the second tab button.

---

### #5 — Course share string (base64 copy-paste)

**Modified file:** `frontend/src/gate-editor.js`

Two new exported pure functions added in the course-data section (before the DOM
panel code):

```js
// Encode a course to a compact base64 string for sharing via clipboard/chat.
export function courseToShareString(name, gates) { ... }

// Decode a share string back to { name, gates }.
// Throws descriptively on bad base64, bad JSON, or schema mismatch.
export function courseFromShareString(str) { ... }
```

The encoding wraps `serializeCourse` → JSON → base64 (browser: `btoa`/
`encodeURIComponent`, Node/test: `Buffer.from`). Decoding reverses and delegates
to `deserializeCourse` for schema + gate validation.

Two UI buttons were added to the gate editor panel (below Export/Import JSON):

- **Copy share string** — encodes the current working course and writes to
  `navigator.clipboard`; falls back to `prompt()` if clipboard access is denied.
- **Paste share string** — reads from `navigator.clipboard` (or `prompt()` fallback),
  decodes, and loads the course into the editor.

---

## Files touched

| File | Change |
|------|--------|
| `frontend/src/bundled-challenges/index.js` | NEW — 5 curated courses + helpers |
| `frontend/src/bundled-challenges/index.test.js` | NEW — 75 tests |
| `frontend/src/gate-editor.js` | Added `courseToShareString`, `courseFromShareString`, 2 UI buttons + handlers |
| `frontend/src/gate-editor.test.js` | Added import + 15 share-string tests |
| `frontend/src/course-picker.js` | Tab bar, Challenges tab, 4-arg `onStart` |
| `docs/sprint/challenges.md` | This file |

`controller-mapping.js` was **NOT touched** — the Challenges tab is triggered
from the existing `showCoursePicker` call path; no new TX-reachable role action
was added. If a future TX-reachable "open challenges" shortcut is needed, add a
`challenges` entry to `ROLE_ACTIONS` in `controller-mapping.js`.

---

## Quality gate results

- `npm test`: **44 files, 995 tests — all passed** (was 43/920 at base)
- `npm run build`: **clean, 0 errors, 121 modules**
