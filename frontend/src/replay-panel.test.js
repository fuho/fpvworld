import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { scrubValueToTime, _download, _onExportClick } from './replay-panel.js';

// ---------------------------------------------------------------------------
// scrubValueToTime — scrubber position → seek time in seconds
//
// Bug: the original input handler called _recorder.getDuration() without
// guarding _recorder for null, causing a TypeError when _recorder is null
// (panel constructed but recorder never initialised).  The fix extracts the
// computation into scrubValueToTime() which mirrors the guard used in
// _syncTime: `recorder ? recorder.getDuration() : 0`.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// _onExportClick — null-recorder guard (red→green)
//
// Bug: the export click handler called _recorder.exportSession() without a null
// check. If the panel is opened before initReplayPanel() sets the recorder
// (edge case), this throws TypeError.
// Fix: _onExportClick() returns early when _recorder is null.
// ---------------------------------------------------------------------------

describe('_onExportClick — null-recorder guard', () => {
  it('does NOT throw when _recorder is null (module initial state)', () => {
    // _recorder starts as null (module level). No initReplayPanel() called here.
    // Before fix: TypeError: Cannot read properties of null (reading 'exportSession')
    // After fix: returns silently.
    expect(() => _onExportClick()).not.toThrow();
  });
});

describe('scrubValueToTime', () => {
  // Stub recorder with a known duration.
  const makeRecorder = (durationSecs) => ({ getDuration: () => durationSecs });

  it('returns 0 when recorder is null (was TypeError before fix)', () => {
    // Before the fix:  (parseInt("5000",10) / 10000) * null.getDuration()
    //   → TypeError: Cannot read properties of null
    // After the fix:   (5000 / 10000) * 0 → 0
    expect(scrubValueToTime('5000', null)).toBe(0);
  });

  it('returns 0 when recorder is undefined', () => {
    expect(scrubValueToTime('5000', undefined)).toBe(0);
  });

  it('returns the correct midpoint seek time for value=5000 and duration=120s', () => {
    // 5000/10000 = 0.5 → 0.5 * 120 = 60
    const rec = makeRecorder(120);
    expect(scrubValueToTime('5000', rec)).toBe(60);
  });

  it('returns 0 at scrubber minimum (value=0)', () => {
    const rec = makeRecorder(90);
    expect(scrubValueToTime('0', rec)).toBe(0);
  });

  it('returns the full duration at scrubber maximum (value=10000)', () => {
    const rec = makeRecorder(90);
    expect(scrubValueToTime('10000', rec)).toBe(90);
  });

  it('handles numeric value (not just string)', () => {
    const rec = makeRecorder(200);
    expect(scrubValueToTime(2500, rec)).toBe(50);
  });

  it('returns 0 at any scrubber position when recorder has zero duration', () => {
    const rec = makeRecorder(0);
    expect(scrubValueToTime('7500', rec)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// _download — deferred blob URL revoke (Firefox fix)
//
// Bug: URL.revokeObjectURL was called synchronously immediately after
// a.click(), causing Firefox to receive an empty download because the blob URL
// was already invalid by the time Firefox started the download.
// Fix: revoke is wrapped in setTimeout(..., 1000) so Firefox has time to
// initiate the download before the URL is invalidated.
// ---------------------------------------------------------------------------

describe('_download — deferred blob URL revoke', () => {
  let revokeObjectURL;
  let createObjectURL;
  let originalDocument;
  let originalURL;

  beforeEach(() => {
    vi.useFakeTimers();

    // Stub URL on globalThis (node environment has no URL.createObjectURL).
    createObjectURL = vi.fn(() => 'blob:fake-url');
    revokeObjectURL = vi.fn();
    originalURL = globalThis.URL;
    globalThis.URL = class MockURL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    };

    // Stub document.createElement so the anchor click does nothing.
    originalDocument = globalThis.document;
    const fakeAnchor = { href: '', download: '', click: vi.fn() };
    globalThis.document = {
      createElement: vi.fn(() => fakeAnchor),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.URL = originalURL;
    globalThis.document = originalDocument;
  });

  it('does NOT call revokeObjectURL synchronously after click', () => {
    _download('test.json', '{}');
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('calls revokeObjectURL with the blob URL after 1000 ms', () => {
    _download('test.json', '{}');

    // Still not called before the timeout fires.
    vi.advanceTimersByTime(999);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    // Fires exactly at 1000 ms.
    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake-url');
  });
});
