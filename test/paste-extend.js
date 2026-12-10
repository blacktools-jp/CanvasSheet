import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('paste-extend');
const { browser, page, pageErrors } = await newPage(puppeteer, {
  clipboard: true,
  settleMs: 500,
});

const before = await page.evaluate(() => window.sheet.rowCount());
assert(before === 500, `initial rowCount === 500 (got ${before})`);

// Select cell at row 495, then paste 10 rows starting there.
// View has 500 visible rows (+ phantom). Pasting at row 495 should extend by 5 rows.
await page.evaluate(() => {
  window.sheet._sel = { anchor: { r: 495, c: 1 }, focus: { r: 495, c: 1 }, type: 'cell' };
  window.sheet._ensureVisible(495, 1);
  window.sheet._scheduleRender();
  window.sheet.focus();
});
await new Promise(r => setTimeout(r, 300));

await page.evaluate(() => {
  const matrix = Array.from({ length: 10 }, (_, i) =>
    [`pasted-name-${i + 1}`, `pasted-product-${i + 1}`, String((i + 1) * 100)],
  );
  window.sheet._pasteMatrix(matrix);
});
await new Promise(r => setTimeout(r, 500));

const after = await page.evaluate(() => window.sheet.rowCount());
assert(after === before + 5, `rowCount after paste === ${before + 5} (got ${after})`);

// Check the last pasted rows landed at the expected positions.
const lastRows = await page.evaluate(() => {
  const data = window.sheet.getData();
  return data.slice(-12);
});
const pastedNames = lastRows.map(r => r.name).filter(Boolean);
assert(
  pastedNames.some(n => /^pasted-name-\d+$/.test(n)),
  `last rows contain pasted-name-* entries (got ${JSON.stringify(pastedNames.slice(0, 5))})`,
);

// Undo restores the original row count.
await page.keyboard.down('Control');
await page.keyboard.press('z');
await page.keyboard.up('Control');
await new Promise(r => setTimeout(r, 400));

const afterUndo = await page.evaluate(() => window.sheet.rowCount());
assert(afterUndo === before, `rowCount after Ctrl+Z === ${before} (got ${afterUndo})`);

assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);

await browser.close();
finish();
