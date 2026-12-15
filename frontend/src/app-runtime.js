// Module-scoped internal runtime registry.
// Internal UI modules (menu-bar, flight-actions, finish-screen, weather, etc.)
// exchange live handles here instead of leaking raw simulation/cheat globals
// onto `window.fpv*` in production builds.
//
// In development (`import.meta.env.DEV`), automated E2E (`navigator.webdriver`),
// or when explicitly opted in via `?debug`, handles are also mirrored onto
// `window` for devtools inspection and Playwright harness access.

const _registry = Object.create(null);

export function shouldExposeDebugGlobals() {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) return true;
  } catch { /* ignore */ }
  if (typeof process !== 'undefined' && process.env?.VITEST) return true;
  if (typeof navigator !== 'undefined' && navigator.webdriver === true) return true;
  if (typeof location !== 'undefined' && typeof location.search === 'string') {
    const params = new URLSearchParams(location.search);
    if (params.has('debug')) return true;
  }
  return false;
}

export function setRuntime(key, value) {
  _registry[key] = value;
  if (typeof window !== 'undefined' && shouldExposeDebugGlobals()) {
    window[key] = value;
  }
  return value;
}

export function getRuntime(key) {
  if (_registry[key] !== undefined) return _registry[key];
  if (typeof window !== 'undefined' && window[key] !== undefined) {
    return window[key];
  }
  return undefined;
}

export function clearRuntime(key) {
  delete _registry[key];
  if (typeof window !== 'undefined' && shouldExposeDebugGlobals()) {
    delete window[key];
  }
}
