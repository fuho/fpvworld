/**
 * help-panel.js — Floating help overlay for the Map Editor.
 *
 * Exports:
 *   mountHelpPanel(container)  — creates the panel DOM, starts hidden
 *   toggleHelpPanel()          — shows/hides the panel
 *
 * The markdown content is inlined (no fetch required, avoiding Vite /docs
 * serving complexity). The renderer is a minimal regex-based converter:
 *   ## → h3, ### → h4, **bold** → strong, - list → ul/li,
 *   `code` → code, fenced ```blocks``` → pre>code, blank lines → <p> breaks.
 */

// ---------------------------------------------------------------------------
// Inlined help content (from docs/maps-editor-help.md)
// ---------------------------------------------------------------------------

const HELP_MD = `
# FPV Map Editor — Help

## Overview

The FPV Map Editor lets you sculpt terrain heightfields, paint zone types, and place world objects. Maps are stored locally and can be exported as \`.map.json\` files for use in the simulator.

## File Operations

| Action | Shortcut |
|--------|----------|
| New map | Ctrl+N |
| Open / Load | Ctrl+O |
| Save (local) | Ctrl+S |
| Export JSON | Ctrl+E |

**Save** stores the map in your browser's localStorage. **Export JSON** downloads a \`.map.json\` file you can share or reload later.

## Tools

| Tool | Shortcut | Description |
|------|----------|-------------|
| Select | V | Select mode (no painting) |
| Raise | H | Raise terrain under brush |
| Lower | L | Lower terrain under brush |
| Flatten | F | Pull terrain toward a target height (first-sample; hold Shift for rolling average) |
| Smooth | S | Relax/smooth terrain toward neighbour average |
| Plateau | P | Set terrain to an absolute height (Ctrl-click terrain to sample; replaces Water) |
| Zone Paint | Z | Paint zone type (Grass/Sand/Water/Gravel/Rocks) |
| Objects | O | Object placement mode |

Left button sculpts/places; right & middle buttons orbit in 3D. Water is no
longer a separate tool — use **Plateau** with the target at (or just below) the
water level; terrain pushed below the line renders as water.

## Brush Controls

- **Radius**: Size of the brush in grid cells (1–20)
- **Strength**: Per-stamp amount / lerp rate (0.05–1.0)
- **Falloff**: Edge sharpness — exponent in 1−(d/r)^p (0.5 soft … 4 hard stamp; 2 = dome)
- **Tgt H**: Plateau target height in metres (or Ctrl-click the terrain to sample it)
- **Zone**: Target zone type for Zone Paint tool

## View

| Action | Shortcut |
|--------|----------|
| Toggle 2D/3D | Tab |
| Show/hide grid | G |
| Frame map | Home |
| Map Properties | M |
| Help | ? |

## Map Properties

Edit map **name**, **geo-origin** (lat/lon/alt), and **dimensions** (width, height, spacing). Clicking **Resize** rebuilds the heightfield — data in the overlapping region is preserved.

Non-square maps (different width_m and height_m) are fully supported.

## Zones

| Zone | Value | Description |
|------|-------|-------------|
| Grass | 0 | Default terrain |
| Sand | 1 | Sandy surface |
| Water | 2 | Water/lake area |
| Gravel | 3 | Gravel surface |
| Rocks | 4 | Rocky terrain |

## Camera Controls

**2D mode**: scroll to zoom, drag to pan.

**3D mode**: orbit (left-drag), pan (right-drag or Ctrl+drag), zoom (scroll).

## Test Fly

Test Fly launches the simulator with your current map. Press Escape or use the sim controls to return to the editor.
`.trim();

// ---------------------------------------------------------------------------
// Minimal markdown → HTML converter
// ---------------------------------------------------------------------------

function mdToHtml(md) {
  const lines = md.split('\n');
  const out = [];
  let inUl = false;
  let inPre = false;
  let inTable = false;
  let preLines = [];

  function flushUl() {
    if (inUl) { out.push('</ul>'); inUl = false; }
  }
  function flushTable() {
    if (inTable) { out.push('</table>'); inTable = false; }
  }

  function inlineMarkup(text) {
    // **bold**
    text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // `code`
    text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
    return text;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Fenced code blocks
    if (line.startsWith('```')) {
      if (!inPre) {
        flushUl();
        flushTable();
        inPre = true;
        preLines = [];
      } else {
        out.push('<pre><code>' + preLines.map(escHtml).join('\n') + '</code></pre>');
        inPre = false;
      }
      continue;
    }
    if (inPre) {
      preLines.push(line);
      continue;
    }

    // Tables (lines containing |)
    if (line.includes('|')) {
      const cells = line.split('|').filter((_, idx, arr) => idx > 0 && idx < arr.length - 1);
      // Separator row (---|---)
      if (cells.every(c => /^[-: ]+$/.test(c))) continue;

      flushUl();
      if (!inTable) {
        out.push('<table style="border-collapse:collapse;width:100%;margin-bottom:8px;font-size:11px">');
        inTable = true;
      }
      const tag = out.some(l => l === '<table style="border-collapse:collapse;width:100%;margin-bottom:8px;font-size:11px">') && !out.some(l => l.includes('<td')) ? 'th' : 'td';
      const isHeader = !out.some(l => l.includes('<td'));
      const tdStyle = 'padding:3px 6px;border:1px solid #2a2f38;text-align:left;';
      const row = cells.map(c => `<${isHeader ? 'th' : 'td'} style="${tdStyle}">${inlineMarkup(c.trim())}</${isHeader ? 'th' : 'td'}>`).join('');
      out.push(`<tr>${row}</tr>`);
      continue;
    } else {
      flushTable();
    }

    // Headings
    if (line.startsWith('### ')) {
      flushUl();
      out.push(`<h4 style="color:#c9d1d9;font-size:12px;margin:10px 0 4px">${escHtml(line.slice(4))}</h4>`);
      continue;
    }
    if (line.startsWith('## ')) {
      flushUl();
      out.push(`<h3 style="color:#19f0a5;font-size:13px;margin:12px 0 4px;letter-spacing:0.5px">${escHtml(line.slice(3))}</h3>`);
      continue;
    }
    if (line.startsWith('# ')) {
      flushUl();
      out.push(`<h2 style="color:#19f0a5;font-size:14px;margin:0 0 8px;letter-spacing:1px">${escHtml(line.slice(2))}</h2>`);
      continue;
    }

    // List items
    if (line.startsWith('- ')) {
      if (!inUl) { out.push('<ul style="margin:0 0 8px 16px;padding:0">'); inUl = true; }
      out.push(`<li style="margin-bottom:3px">${inlineMarkup(escHtml(line.slice(2)))}</li>`);
      continue;
    } else {
      flushUl();
    }

    // Blank line → paragraph separator
    if (line.trim() === '') {
      out.push('<p style="margin:0 0 6px"></p>');
      continue;
    }

    // Regular paragraph text
    out.push(`<p style="margin:0 0 4px">${inlineMarkup(escHtml(line))}</p>`);
  }

  flushUl();
  flushTable();
  return out.join('\n');
}

function escHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Panel reference
// ---------------------------------------------------------------------------

let _panel = null;

// ---------------------------------------------------------------------------
// mountHelpPanel
// ---------------------------------------------------------------------------

/**
 * Create the help panel DOM and append it to the given container (usually
 * document.body). Starts hidden. Call toggleHelpPanel() to show/hide.
 *
 * @param {HTMLElement} container
 */
export function mountHelpPanel(container) {
  if (document.getElementById('editor-help-panel')) return;

  const panel = document.createElement('div');
  panel.id = 'editor-help-panel';
  panel.setAttribute('data-editor-ui', '1');
  panel.style.cssText = [
    'display:none',
    'position:fixed',
    'top:8px',
    'right:260px',           // right of sidebar (sidebar is 240px wide + some gap)
    'width:340px',
    'max-height:calc(100vh - 60px)',
    'overflow-y:auto',
    'background:#14171c',
    'border:1px solid #2a2f38',
    'border-radius:6px',
    'padding:14px 16px 16px',
    'z-index:500',
    'color:#c9d1d9',
    'font-size:12px',
    'font-family:\'SF Mono\',\'Menlo\',monospace',
    'box-shadow:0 8px 32px rgba(0,0,0,0.6)',
    'box-sizing:border-box',
  ].join(';');

  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close help');
  closeBtn.style.cssText = [
    'position:absolute',
    'top:8px',
    'right:10px',
    'background:none',
    'border:none',
    'color:#6e7681',
    'font-size:18px',
    'cursor:pointer',
    'line-height:1',
    'padding:2px 6px',
  ].join(';');
  closeBtn.addEventListener('click', () => { panel.style.display = 'none'; });

  // Content
  const content = document.createElement('div');
  content.innerHTML = mdToHtml(HELP_MD);

  panel.appendChild(closeBtn);
  panel.appendChild(content);

  (container || document.body).appendChild(panel);
  _panel = panel;
}

// ---------------------------------------------------------------------------
// toggleHelpPanel
// ---------------------------------------------------------------------------

/**
 * Show or hide the help panel. If the panel hasn't been mounted yet, does
 * nothing (caller must call mountHelpPanel first).
 */
export function toggleHelpPanel() {
  const p = _panel || document.getElementById('editor-help-panel');
  if (!p) return;
  p.style.display = p.style.display === 'none' ? 'block' : 'none';
}
