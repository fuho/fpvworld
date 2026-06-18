// Vitest global setup — runs before every test file in the Node environment.
// Stub browser APIs that controller-mapping.js touches at import/construction time.

import { vi } from 'vitest';

// --- localStorage stub ---
const store = {};
global.localStorage = {
  getItem: vi.fn(key => (key in store ? store[key] : null)),
  setItem: vi.fn((key, val) => { store[key] = val; }),
  removeItem: vi.fn(key => { delete store[key]; }),
  clear: vi.fn(() => { for (const k of Object.keys(store)) delete store[k]; }),
};

// --- minimal document stub ---
// createElement returns an element-like object with style, id, appendChild, and
// textContent (with HTML-escaping) so that DOM-building code in race-hud.js and
// similar modules can run without a full jsdom environment.
global.document = {
  createElement: vi.fn(tag => {
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      innerHTML: '',
      style: { cssText: '', display: '', fontSize: '' },
      appendChild: vi.fn(),
    };
    Object.defineProperty(el, 'textContent', {
      set(v) { this.innerHTML = String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
      get() { return this.innerHTML; },
    });
    return el;
  }),
  getElementById: vi.fn(() => null),
};
