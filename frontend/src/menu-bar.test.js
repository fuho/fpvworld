import { describe, it, expect } from 'vitest';
import { MENU, prettyKey } from './menu-bar.js';
import { ROLE_ACTIONS } from './controller-mapping.js';
import { KEY_MAP } from './input.js';

// Every menu item must either fire a real action — one that some role or key
// already names — or open a standalone page via a root-relative href — or
// carry an onClick handler (e.g. scene picker, fullscreen). Guards against
// typos and against an action being renamed out from under the menu.
const KNOWN = new Set([...Object.values(ROLE_ACTIONS), ...Object.values(KEY_MAP)]);

describe('menu bar', () => {
  it('every item fires a known role/key action or opens a link or has onClick', () => {
    for (const group of MENU) {
      for (const item of group.items) {
        if (item.href) {
          expect(item.href.startsWith('/'), `${group.title} → "${item.label}" (${item.href})`).toBe(true);
        } else if (item.onClick) {
          expect(typeof item.onClick, `${group.title} → "${item.label}" onClick must be a function`).toBe('function');
        } else {
          expect(KNOWN.has(item.action), `${group.title} → "${item.label}" (${item.action})`).toBe(true);
        }
      }
    }
  });

  it('has no duplicate group titles', () => {
    const titles = MENU.map((g) => g.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('every item has a non-empty label', () => {
    for (const group of MENU) {
      for (const item of group.items) {
        expect(item.label && item.label.length).toBeTruthy();
      }
    }
  });

  it('prettyKey renders codes as their key glyph', () => {
    expect(prettyKey('KeyZ')).toBe('Z');
    expect(prettyKey('Digit0')).toBe('0');
    expect(prettyKey('Semicolon')).toBe(';');
    expect(prettyKey('BracketLeft')).toBe('[');
    expect(prettyKey('Backquote')).toBe('`');
    expect(prettyKey(undefined)).toBe('');
  });

  it('prettyKey collapses left/right modifier variants (canonical merge from help-overlay)', () => {
    expect(prettyKey('ShiftLeft')).toBe('Shift');
    expect(prettyKey('ShiftRight')).toBe('Shift');
    expect(prettyKey('ControlLeft')).toBe('Ctrl');
    expect(prettyKey('ControlRight')).toBe('Ctrl');
  });
});
