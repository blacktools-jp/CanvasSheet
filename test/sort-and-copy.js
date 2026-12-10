import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('sort-and-copy');
const { browser, page, pageErrors } = await newPage(puppeteer, {
  clipboard: true,
  settleMs: 500,
});

// Patch navigator.clipboard.write / writeText to capture what the page tries
// to put on the clipboard. The native API throws "Write permission denied" for
// synthetic events without user activation in headless Chrome, so we replace it
// with a stub that records the payload. This lets us verify both code paths
// (Ctrl+C → _handleCopy via canvas event, context-menu → _copyViaCommand) without
// relying on flaky navigator.clipboard.readText().
await page.evaluate(() => {
  window._clipText = null;
  const mockClipboard = {
    writeText: (t) => { window._clipText = t; return Promise.resolve(); },
    write: async (items) => {
      for (const it of items) {
        try {
          const blob = await it.getType('text/plain');
          if (blob) window._clipText = await blob.text();
        } catch {}
      }
      return Promise.resolve();
    },
    readText: () => Promise.resolve(window._clipText || '')
  };
  Object.defineProperty(navigator, 'clipboard', {
    value: mockClipboard,
    configurable: true,
    writable: true
  });
});

// Compute click coordinates from the canvas's bounding rect and the sheet's own
// geometry rather than hard-coded pixel offsets — the page chrome height varies
// between local Chrome and the CI runner's headless Chrome (locale-driven font
// fallbacks), which shifts every absolute y coordinate by ~one row.
async function clickColHeader(viewCol, { withShift = false } = {}) {
  const { x, y } = await page.evaluate(c => {
    const sheet = window.sheet;
    const canvas = document.querySelector('canvas.cs-canvas');
    const r = canvas.getBoundingClientRect();
    // _colX returns absolute X within the canvas (already includes rowHeaderWidth).
    return {
      x: r.x + sheet._colX(c) + sheet._colWidth(c) / 2,
      y: r.y + sheet._headerHeight / 2,
    };
  }, viewCol);
  if (withShift) await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  if (withShift) await page.keyboard.up('Shift');
}
async function clickRowHeader(viewRow, { withShift = false } = {}) {
  const { x, y } = await page.evaluate(r => {
    const sheet = window.sheet;
    const canvas = document.querySelector('canvas.cs-canvas');
    const cr = canvas.getBoundingClientRect();
    return {
      x: cr.x + sheet._rowHeaderWidth / 2,
      y: cr.y + sheet._rowY(r) + sheet._rowHeight / 2,
    };
  }, viewRow);
  if (withShift) await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  if (withShift) await page.keyboard.up('Shift');
}

// --- Single-column sort cycle on col 2 ("機種"): off -> asc -> desc -> off ---
await clickColHeader(2);
await new Promise(r => setTimeout(r, 300));
let sort1 = await page.evaluate(() => window.sheet._sort);
assert(
  Array.isArray(sort1) && sort1.length === 1 && sort1[0].col === 2 && sort1[0].dir === 'asc',
  `1st header click -> [{col:2,dir:"asc"}] (got ${JSON.stringify(sort1)})`,
);

await clickColHeader(2);
await new Promise(r => setTimeout(r, 300));
let sort2 = await page.evaluate(() => window.sheet._sort);
assert(
  Array.isArray(sort2) && sort2.length === 1 && sort2[0].col === 2 && sort2[0].dir === 'desc',
  `2nd header click -> [{col:2,dir:"desc"}] (got ${JSON.stringify(sort2)})`,
);

await clickColHeader(2);
await new Promise(r => setTimeout(r, 300));
let sort3 = await page.evaluate(() => window.sheet._sort);
assert(sort3 === null, `3rd header click -> null (got ${JSON.stringify(sort3)})`);

// --- Row selection + Ctrl+C copy ---
// Click row 2 header, shift-click row 5 header → 4 contiguous rows.
await clickRowHeader(2);
await new Promise(r => setTimeout(r, 100));
await clickRowHeader(5, { withShift: true });
await new Promise(r => setTimeout(r, 100));

const sel = await page.evaluate(() => JSON.parse(JSON.stringify(window.sheet._sel)));
assert(sel && sel.type === 'row', `row-header selection type === "row" (got ${sel?.type})`);
assert(
  sel && Math.min(sel.anchor.r, sel.focus.r) === 2 && Math.max(sel.anchor.r, sel.focus.r) === 5,
  `row selection spans rows 2..5 (got ${JSON.stringify(sel)})`,
);

// Dispatch a synthetic 'copy' event directly on the canvas. Puppeteer's
// keyboard.press('c') with Ctrl down does not reliably translate into a 'copy'
// ClipboardEvent in headless Chrome, but the listener path is what we want to
// verify — so we trigger it explicitly. _handleCopy populates window.sheet._lastCopy
// synchronously regardless of clipboard write success.
await page.evaluate(() => {
  window.sheet._lastCopy = null;
  document.querySelector('canvas.cs-canvas')
    .dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true }));
});
await new Promise(r => setTimeout(r, 200));

const lc = await page.evaluate(() => window.sheet._lastCopy);
assert(lc && typeof lc.tsv === 'string' && lc.tsv.length > 0, `Ctrl+C populates _lastCopy.tsv (got ${JSON.stringify(lc).slice(0, 80)})`);
const clipLines = (lc?.tsv ?? '').split(/\r?\n/).filter(Boolean);
assert(clipLines.length === 4, `copy TSV has 4 rows (got ${clipLines.length})`);
assert(clipLines.length > 0 && clipLines.every(l => l.includes('\t')), 'each copy TSV row contains tabs');
assert(lc?.selType === 'row', `_lastCopy.selType === "row" (got ${lc?.selType})`);
assert(lc?.srcH === 4, `_lastCopy.srcH === 4 (got ${lc?.srcH})`);

// --- Context-menu copy on a cell range ---
await page.mouse.click(400, 200);
await new Promise(r => setTimeout(r, 100));
await page.keyboard.down('Shift');
await page.mouse.click(600, 280);
await page.keyboard.up('Shift');
await new Promise(r => setTimeout(r, 100));

await page.mouse.click(500, 240, { button: 'right' });
await new Promise(r => setTimeout(r, 250));

const menuItem = await page.$('.cs-context-menu-item');
assert(menuItem !== null, 'context menu opened (.cs-context-menu-item found)');

if (menuItem) {
  // Context-menu copy uses _copyViaCommand (navigator.clipboard.write), which
  // does NOT touch _lastCopy. Check the patched clipboard stub instead.
  await page.evaluate(() => { window._clipText = null; });
  await menuItem.click();
  await new Promise(r => setTimeout(r, 400));
  const ctxClip = await page.evaluate(() => window._clipText);
  assert(typeof ctxClip === 'string' && ctxClip.length > 0, `context-menu copy writes to clipboard (got "${(ctxClip ?? '').slice(0, 60)}")`);
  assert((ctxClip ?? '').includes('\t'), 'context-menu copy TSV contains tab');
}

assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);

await browser.close();
finish();
