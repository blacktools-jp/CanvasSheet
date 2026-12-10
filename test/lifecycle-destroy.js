import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('lifecycle-destroy');
const { browser, page, pageErrors } = await newPage(puppeteer, {
  viewport: { width: 1100, height: 700, deviceScaleFactor: 1 },
  settleMs: 200,
});

const results = await page.evaluate(async () => {
  const { CanvasSheet } = await import('/src/CanvasSheet.js?t=' + Date.now());

  const host = document.querySelector('#grid');
  host.innerHTML = '';

  const cols = [
    { field: 'id', header: 'ID', width: 100 },
    { field: 'name', header: 'Name', width: 200 }
  ];
  const data = [
    { id: 1, name: 'Item 1' },
    { id: 2, name: 'Item 2' }
  ];

  // Helper to create a fresh sheet
  const createSheet = () => {
    host.innerHTML = '';
    return new CanvasSheet(host, { columns: cols, data: data });
  };

  const results = {};

  // --- Case 1: Normal Destroy (Nullification & DOM removal) ---
  let sheet = createSheet();
  if (typeof sheet.destroy !== 'function') {
    return { error: 'destroy is not a function' };
  }

  const canvasBefore = sheet.canvas;
  const roBefore = sheet._ro;
  
  results.destroyStr = sheet.destroy.toString();
  sheet.destroy();
  
  results.isDestroyedSet = sheet._isDestroyed === true;
  results.canvasIsNull = sheet.canvas === null;
  results.roIsNull = sheet._ro === null;
  results.containerIsEmpty = host.innerHTML === '';

  // --- Case 2: Idempotency (calling twice) ---
  let doubleDestroyThrows = false;
  try {
    sheet.destroy();
  } catch (e) {
    doubleDestroyThrows = true;
  }
  results.doubleDestroyThrows = doubleDestroyThrows;

  // --- Case 3: Use-after-free guards on public API ---
  let apiThrowsAfterDestroy = false;
  try {
    sheet.setRangeValue(0, 0, 1, 1, 'test');
    sheet.setData([{ id: 3, name: 'Item 3' }]);
    sheet.hitTest(100, 100);
    sheet.setColumnOrder(['name', 'id']);
  } catch (e) {
    apiThrowsAfterDestroy = true;
  }
  results.apiThrowsAfterDestroy = apiThrowsAfterDestroy;

  // --- Case 4: Event listener memory leak prevention (Mock test) ---
  // If listeners are removed, triggering a document mousedown shouldn't crash
  // since the canvas and context are null.
  let eventThrows = false;
  try {
    document.dispatchEvent(new MouseEvent('mousedown', { clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 10, clientY: 10 }));
  } catch (e) {
    eventThrows = true;
  }
  results.eventThrows = eventThrows;

  return results;
});

await browser.close();

console.log("DESTROY_FN_BODY:\n", results.destroyStr);

// Assertions
if (results.error) {
  assert(false, `Method missing: ${results.error}`);
} else {
  // Case 1
  assert(results.isDestroyedSet === true, 'sheet._isDestroyed should be true after destroy()');
  assert(results.canvasIsNull === true, 'sheet.canvas should be null after destroy()');
  assert(results.roIsNull === true, 'sheet._ro should be null after destroy()');
  assert(results.containerIsEmpty === true, 'container.innerHTML should be empty after destroy()');

  // Case 2
  assert(results.doubleDestroyThrows === false, 'Calling destroy() twice should not throw (Idempotency)');

  // Case 3
  assert(results.apiThrowsAfterDestroy === false, 'Calling public APIs after destroy() should not throw (Use-after-free guard)');

  // Case 4
  assert(results.eventThrows === false, 'Triggering document/window events after destroy() should not throw');
}

assert(pageErrors.length === 0, 'No page errors should be fired');
finish();
