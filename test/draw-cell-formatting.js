import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('draw-cell-formatting');
const { browser, page, pageErrors } = await newPage(puppeteer, {
  viewport: { width: 1100, height: 700, deviceScaleFactor: 1 },
  settleMs: 200,
});

const results = await page.evaluate(async () => {
  const { CanvasSheet } = await import('/src/CanvasSheet.js');

  const host = document.querySelector('#grid');
  host.innerHTML = '';

  const cols = [
    { field: 'id',   header: 'ID',   width: 100 },
    { field: 'name', header: 'Name', width: 200 },
  ];
  const data = [
    { id: 1, name: 'Item 1' },
    { id: 2, name: 'Item 2' },
  ];

  let onDrawCellCalls = [];
  let onDrawCellLayoutCalls = [];

  // Case 1: default layout affects false
  const sheetA = new CanvasSheet(host, {
    columns: cols,
    data: data,
    appendEmptyRow: false,
    onDrawCell: (ctx, r, c, val, style) => {
      onDrawCellCalls.push({ r, c, val });
      if (r === 0 && c === 1) {
        style.backColor = '#ff0000';
        style.foreColor = '#00ff00';
        style.bold = true;
        style.font = '24px serif';
      }
    },
    onDrawCellAffectsLayout: false,
  });

  // Trigger autofit column
  sheetA._autoFitColumn(1);
  const layoutCallsCountA = onDrawCellCalls.filter(x => x.val === 'Item 1' && x.r === 0).length;
  // Clear call logs
  onDrawCellCalls = [];

  // Case 2: layout affects true
  const sheetB = new CanvasSheet(host, {
    columns: cols,
    data: data,
    appendEmptyRow: false,
    onDrawCell: (ctx, r, c, val, style) => {
      onDrawCellLayoutCalls.push({ r, c, val });
      if (r === 0 && c === 1) {
        style.font = '50px sans-serif'; // Huge font
      }
    },
    onDrawCellAffectsLayout: true,
  });

  // Measure text with autoFitColumn
  let widthBeforeAutoFit = sheetB._columns[1].width;
  sheetB._autoFitColumn(1);
  let widthAfterAutoFit = sheetB._columns[1].width;
  const layoutCallsCountB = onDrawCellLayoutCalls.filter(x => x.val === 'Item 1' && x.r === 0).length;

  return {
    layoutCallsCountA,
    layoutCallsCountB,
    widthBeforeAutoFit,
    widthAfterAutoFit,
  };
});

await browser.close();

// Assertions:
assert(results.layoutCallsCountA === 0, 'onDrawCell is not evaluated during layout when onDrawCellAffectsLayout is false');
assert(results.layoutCallsCountB > 0, 'onDrawCell is evaluated during layout when onDrawCellAffectsLayout is true');
assert(results.widthAfterAutoFit > 120, `Column auto-fitted width reflects onDrawCell 50px font size change (got ${results.widthAfterAutoFit})`);

assert(pageErrors.length === 0, 'No page errors should be fired');

finish();
