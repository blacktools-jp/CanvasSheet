import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('clipboard-control');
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
    { field: 'desc', header: 'Desc', width: 200, locked: true }, // Locked col
  ];
  const data = [
    { id: 1, name: 'Item 1', desc: 'D1' },
    { id: 2, name: 'Item 2', desc: 'D2' },
    { id: 3, name: 'Item 3', desc: 'D3' },
  ];

  let pasteCallbackCalled = false;
  let pasteCallbackResult = true;
  let pasteCallbackError = false;

  const sheet = new CanvasSheet(host, {
    columns: cols,
    data: data,
    appendEmptyRow: false,
    onPaste: (event, selections) => {
      pasteCallbackCalled = true;
      if (pasteCallbackError) {
        throw new Error('Test exception in onPaste');
      }
      return pasteCallbackResult;
    }
  });

  // Helper to get raw data
  const getRaw = () => sheet.getRawData().map(r => ({ id: r.id, name: r.name, desc: r.desc }));

  // ==========================================
  // Test Cases
  // ==========================================

  // --- Case 1: getSelections() Normal and Empty ---
  // Arrange
  let selectionsEmpty = sheet.getSelections();

  // Act
  sheet._selectCell(0, 0); // select (0,0)
  let selectionsSingle = sheet.getSelections();

  // Triangulation: select range (1, 0) to (2, 1)
  sheet._selectCell(2, 1); // Set anchor to (2,1)
  sheet._selectCell(1, 0, { extend: true }); // select 1,0 to 2,1
  let selectionsRangeB = sheet.getSelections();

  // --- Case 2: setRangeValue() Normal and Triangulation ---
  // Arrange
  const beforeRangeVal = getRaw();

  // Act
  sheet.setRangeValue(0, 0, 2, 2, 'Value A'); // set value A
  const afterRangeValA = getRaw();

  // Undo (Act)
  sheet._undo();
  const afterUndoA = getRaw();

  // Triangulation (Act)
  sheet.setRangeValue(1, 1, 2, 1, 'Value B'); // set value B
  const afterRangeValB = getRaw();

  // --- Case 3: setRangeValue() Locked checks ---
  // Act
  sheet.setRangeValue(0, 0, 3, 3, 'LockTest'); // Should skip desc (locked)
  const afterLockedVal = getRaw();

  // --- Case 4: setRangeValue() Validation and clamp ---
  // Act
  sheet.setRangeValue(-5, -5, 2, 2, 'ClampTest'); // Clamped to 0,0
  const afterClampVal = getRaw();

  // Act (Zero rowCount)
  const beforeZero = getRaw();
  sheet.setRangeValue(0, 0, 0, 2, 'ZeroTest');
  const afterZero = getRaw();

  // --- Case 5: onPaste callback ---
  // Arrange
  pasteCallbackCalled = false;
  pasteCallbackResult = false; // Block paste

  // Act
  // Simulate _handlePaste
  const mockEvent = {
    preventDefault: () => {},
    clipboardData: {
      getData: (type) => type === 'text/plain' ? 'Pasted\tVal' : ''
    }
  };
  sheet._handlePaste(mockEvent);
  const afterBlockedPaste = getRaw();
  const blockedCalled = pasteCallbackCalled;

  // Arrange
  pasteCallbackCalled = false;
  pasteCallbackResult = true; // Allow paste
  sheet._selectCell(0, 0);

  // Act
  sheet._handlePaste(mockEvent);
  const afterAllowedPaste = getRaw();
  const allowedCalled = pasteCallbackCalled;

  // Arrange
  pasteCallbackCalled = false;
  pasteCallbackError = true; // Exception in paste callback
  sheet._selectCell(0, 0);

  // Act & Assert exception safety
  let exceptionCaught = false;
  try {
    sheet._handlePaste(mockEvent);
  } catch (err) {
    exceptionCaught = true;
  }
  const afterExceptionPaste = getRaw(); // Should still paste

  // Arrange
  pasteCallbackCalled = false;
  pasteCallbackError = false;
  pasteCallbackResult = true;
  sheet._selectCell(0, 1); // target starts at name (col 1), so next col (col 2, desc) is locked

  // Act
  const beforeLockedPaste = getRaw();
  const mockEventLocked = {
    preventDefault: () => {},
    clipboardData: {
      getData: (type) => type === 'text/plain' ? 'PastedName\tPastedDesc' : ''
    }
  };
  sheet._handlePaste(mockEventLocked);
  const afterLockedPaste = getRaw(); // Should be completely unchanged because col 2 is locked

  return {
    selectionsEmpty,
    selectionsSingle,
    selectionsRangeB,
    beforeRangeVal,
    afterRangeValA,
    afterUndoA,
    afterRangeValB,
    afterLockedVal,
    afterClampVal,
    afterZero,
    beforeZero,
    blockedCalled,
    afterBlockedPaste,
    allowedCalled,
    afterAllowedPaste,
    exceptionCaught,
    afterExceptionPaste,
    beforeLockedPaste,
    afterLockedPaste,
    hasGetSelections: typeof sheet.getSelections === 'function',
    hasSetRangeValue: typeof sheet.setRangeValue === 'function',
  };
});

await browser.close();

// Assertions:
// Case 1: getSelections
assert(results.hasGetSelections, 'sheet.getSelections should exist');
if (results.hasGetSelections) {
  assert(results.selectionsEmpty.length === 0, 'Empty selections returns empty array');
  assert(results.selectionsSingle.length === 1, 'Single selection returns array of 1');
  assert(results.selectionsSingle[0].row === 0 && results.selectionsSingle[0].col === 0 && results.selectionsSingle[0].rowCount === 1 && results.selectionsSingle[0].colCount === 1, 'Single selection coordinates correct');
  
  // Triangulation
  assert(results.selectionsRangeB.length === 1, 'Range selection B returns array of 1');
  assert(results.selectionsRangeB[0].row === 1 && results.selectionsRangeB[0].col === 0 && results.selectionsRangeB[0].rowCount === 2 && results.selectionsRangeB[0].colCount === 2, `Range selection B coordinates correct: expected row=1 col=0 rowCount=2 colCount=2, got ${JSON.stringify(results.selectionsRangeB[0])}`);
}

// Case 2: setRangeValue and Triangulation
assert(results.hasSetRangeValue, 'sheet.setRangeValue should exist');
if (results.hasSetRangeValue) {
  // Value A range value check
  assert(results.afterRangeValA[0].id === 'Value A' && results.afterRangeValA[0].name === 'Value A' &&
         results.afterRangeValA[1].id === 'Value A' && results.afterRangeValA[1].name === 'Value A', 'Range value A correctly applied');
  
  // Undo check
  assert(results.afterUndoA[0].id === 1 && results.afterUndoA[0].name === 'Item 1' &&
         results.afterUndoA[1].id === 2 && results.afterUndoA[1].name === 'Item 2', 'Undo successfully rolls back setRangeValue');

  // Triangulation: Value B range value check
  assert(results.afterRangeValB[0].name === 'Item 1' &&
         results.afterRangeValB[1].name === 'Value B' &&
         results.afterRangeValB[2].name === 'Value B', 'Triangulated range value B correctly applied');
}

// Case 3: Locked checks (desc column was locked)
assert(results.afterLockedVal[0].desc === 'D1' && results.afterLockedVal[1].desc === 'D2' && results.afterLockedVal[2].desc === 'D3', 'Locked columns are skipped by setRangeValue');

// Case 4: Validation and clamp
assert(results.afterClampVal[0].id === 'ClampTest' && results.afterClampVal[0].name === 'ClampTest' &&
       results.afterClampVal[1].id === 'ClampTest' && results.afterClampVal[1].name === 'ClampTest', 'Negative values are clamped and applied safely');
assert(JSON.stringify(results.afterZero) === JSON.stringify(results.beforeZero), 'Zero size rowCount changes nothing');

// Case 5: onPaste callback
assert(results.blockedCalled === true, 'onPaste callback is called for block');
assert(JSON.stringify(results.afterBlockedPaste) === JSON.stringify(results.afterClampVal), 'onPaste returning false blocks default paste');
assert(results.allowedCalled === true, 'onPaste callback is called for allow');
assert(results.afterAllowedPaste[0].id === 'Pasted' && results.afterAllowedPaste[0].name === 'Val', 'onPaste returning true allows default paste');
assert(results.exceptionCaught === false, 'onPaste callback throwing exception does not bubble up');
assert(results.afterExceptionPaste[0].id === 'Pasted' && results.afterExceptionPaste[0].name === 'Val', 'onPaste callback throwing exception allows default paste to complete');

// Case 6: Paste cancellation on locked cell
assert(JSON.stringify(results.afterLockedPaste) === JSON.stringify(results.beforeLockedPaste), 'Paste with locked cell target cancels entire paste');

assert(pageErrors.length === 0, 'No page errors should be fired');

finish();
