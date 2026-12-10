import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('hit-test');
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
  const sheet = new CanvasSheet(host, { columns: cols, data: data, appendEmptyRow: false });

  const rect = sheet.canvas.getBoundingClientRect();

  // Test targets (clientX, clientY)
  // Row header width is 50, header height is 28, row height is 24.
  // Col 0 width is 100, Col 1 width is 200.

  // 1. Data cells (Normal)
  const cell0_0 = sheet.hitTest ? sheet.hitTest(rect.left + 50 + 50, rect.top + 28 + 12) : undefined;
  const cell1_1 = sheet.hitTest ? sheet.hitTest(rect.left + 50 + 150, rect.top + 28 + 36) : undefined;

  // 2. Column headers
  const header0 = sheet.hitTest ? sheet.hitTest(rect.left + 50 + 50, rect.top + 10) : undefined;
  const header1 = sheet.hitTest ? sheet.hitTest(rect.left + 50 + 150, rect.top + 10) : undefined;

  // 3. Row headers
  const rowHeader0 = sheet.hitTest ? sheet.hitTest(rect.left + 25, rect.top + 28 + 12) : undefined;
  const rowHeader1 = sheet.hitTest ? sheet.hitTest(rect.left + 25, rect.top + 28 + 36) : undefined;

  // 4. Out of bounds
  const outOfBounds = sheet.hitTest ? sheet.hitTest(rect.left - 10, rect.top - 10) : undefined;

  return {
    hasMethod: typeof sheet.hitTest === 'function',
    cell0_0,
    cell1_1,
    header0,
    header1,
    rowHeader0,
    rowHeader1,
    outOfBounds,
  };
});

await browser.close();

// AAA Pattern Comments applied conceptually. 
// Assertions:
assert(results.hasMethod, 'CanvasSheet should expose a public hitTest method');

if (results.hasMethod) {
  // Test Data cell 0,0
  assert(results.cell0_0 !== null && typeof results.cell0_0 === 'object', 'cell0_0 should not be null');
  assert(results.cell0_0?.row === 0, `cell0_0 row should be 0 (got ${results.cell0_0?.row})`);
  assert(results.cell0_0?.col === 0, `cell0_0 col should be 0 (got ${results.cell0_0?.col})`);
  assert(results.cell0_0?.isHeader === false, 'cell0_0 should not be header');
  assert(results.cell0_0?.isRowHeader === false, 'cell0_0 should not be row header');

  // Test Data cell 1,1 (Triangulation)
  assert(results.cell1_1 !== null && typeof results.cell1_1 === 'object', 'cell1_1 should not be null');
  assert(results.cell1_1?.row === 1, `cell1_1 row should be 1 (got ${results.cell1_1?.row})`);
  assert(results.cell1_1?.col === 1, `cell1_1 col should be 1 (got ${results.cell1_1?.col})`);
  assert(results.cell1_1?.isHeader === false, 'cell1_1 should not be header');
  assert(results.cell1_1?.isRowHeader === false, 'cell1_1 should not be row header');

  // Test Column header 0
  assert(results.header0 !== null && typeof results.header0 === 'object', 'header0 should not be null');
  assert(results.header0?.row === -1, `header0 row should be -1 (got ${results.header0?.row})`);
  assert(results.header0?.col === 0, `header0 col should be 0 (got ${results.header0?.col})`);
  assert(results.header0?.isHeader === true, 'header0 should be header');
  assert(results.header0?.isRowHeader === false, 'header0 should not be row header');

  // Test Column header 1 (Triangulation)
  assert(results.header1 !== null && typeof results.header1 === 'object', 'header1 should not be null');
  assert(results.header1?.row === -1, `header1 row should be -1 (got ${results.header1?.row})`);
  assert(results.header1?.col === 1, `header1 col should be 1 (got ${results.header1?.col})`);
  assert(results.header1?.isHeader === true, 'header1 should be header');
  assert(results.header1?.isRowHeader === false, 'header1 should not be row header');

  // Test Row header 0
  assert(results.rowHeader0 !== null && typeof results.rowHeader0 === 'object', 'rowHeader0 should not be null');
  assert(results.rowHeader0?.row === 0, `rowHeader0 row should be 0 (got ${results.rowHeader0?.row})`);
  assert(results.rowHeader0?.col === -1, `rowHeader0 col should be -1 (got ${results.rowHeader0?.col})`);
  assert(results.rowHeader0?.isHeader === false, 'rowHeader0 should not be header');
  assert(results.rowHeader0?.isRowHeader === true, 'rowHeader0 should be row header');

  // Test Row header 1 (Triangulation)
  assert(results.rowHeader1 !== null && typeof results.rowHeader1 === 'object', 'rowHeader1 should not be null');
  assert(results.rowHeader1?.row === 1, `rowHeader1 row should be 1 (got ${results.rowHeader1?.row})`);
  assert(results.rowHeader1?.col === -1, `rowHeader1 col should be -1 (got ${results.rowHeader1?.col})`);
  assert(results.rowHeader1?.isHeader === false, 'rowHeader1 should not be header');
  assert(results.rowHeader1?.isRowHeader === true, 'rowHeader1 should be row header');

  // Test Out of bounds
  assert(results.outOfBounds === null, 'outOfBounds should be null');
} else {
  console.log('Skipping assertions as hitTest method is missing (Expected Red state)');
}

assert(pageErrors.length === 0, 'No page errors should be fired');

finish();
