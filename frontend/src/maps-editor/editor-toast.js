/**
 * editor-toast.js — lightweight transient toast notification for the map editor.
 *
 * Importable without side-effects: no top-level DOM or window access.
 * All DOM interaction is deferred to call time and guarded so the module
 * can be safely imported under vitest's Node environment.
 *
 * Usage:
 *   import { showEditorToast } from './editor-toast.js';
 *   showEditorToast('Map saved');
 *   showEditorToast('Exported!', { duration: 3000 });
 */

const DEFAULT_DURATION_MS = 2000;

/**
 * Show a brief toast message that auto-dismisses.
 *
 * @param {string} message  - Text to display in the toast.
 * @param {{ duration?: number }} [opts]
 *   duration — how long (ms) before the toast auto-removes (default 2000).
 * @returns {HTMLElement|null} The created element, or null when DOM unavailable.
 */
export function showEditorToast(message, opts = {}) {
  // Guard: skip gracefully in non-browser / test environments without a real body.
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  if (!document.body || typeof document.body.appendChild !== 'function') {
    return null;
  }

  const duration = typeof opts.duration === 'number' ? opts.duration : DEFAULT_DURATION_MS;

  const toast = document.createElement('div');
  toast.style.cssText = [
    'position:fixed', 'bottom:40px', 'left:50%', 'transform:translateX(-50%)',
    'background:#19f0a5', 'color:#07140f', 'padding:6px 16px',
    'border-radius:4px', 'font-size:12px', 'z-index:999', 'pointer-events:none',
  ].join(';');
  toast.textContent = message;

  document.body.appendChild(toast);
  setTimeout(() => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  }, duration);

  return toast;
}
