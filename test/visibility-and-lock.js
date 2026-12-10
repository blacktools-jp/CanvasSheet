import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('visibility-and-lock');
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
    { field: 'desc', header: 'Desc', width: 200 },
  ];
  const data = [
    { id: 1, name: 'Item 1', desc: 'D1' },
    { id: 2, name: 'Item 2', desc: 'D2' },
    { id: 3, name: 'Item 3', desc: 'D3' },
  ];

  const sheet = new CanvasSheet(host, {
    columns: cols,
    data: data,
    appendEmptyRow: false,
  });

  // Helper to get raw data
  const getRaw = () => sheet.getRawData().map(r => ({ id: r.id, name: r.name, desc: r.desc }));

  // ==========================================
  // Test Cases
  // ==========================================

  // --- Case 1: Column Visibility ---
  // Act
  let col1WidthBefore = sheet._colWidth(1);
  sheet.setColumnVisible(1, false); // hide Name col
  let col1WidthAfter = sheet._colWidth(1);

  // Triangulation: hide/show col 2
  sheet.setColumnVisible(2, false);
  let col2WidthHidden = sheet._colWidth(2);
  sheet.setColumnVisible(2, true);
  let col2WidthRestored = sheet._colWidth(2);

  // Select on hidden col snap check
  sheet.setColumnVisible(1, false); // ensure Name is hidden
  sheet._selectCell(0, 1); // target hidden col 1
  let snappedCol = sheet._sel ? sheet._sel.anchor.c : -1;

  // Move selection skipping hidden col
  sheet._selectCell(0, 0); // start at col 0
  sheet._moveSelection(0, 1); // move right by 1
  let movedCol = sheet._sel ? sheet._sel.anchor.c : -1; // should skip col 1 to col 2

  // All hidden columns infinite loop guard
  sheet.setColumnVisible(0, false);
  sheet.setColumnVisible(2, false); // Now all cols 0, 1, 2 are hidden
  let loopCheckCompleted = false;
  try {
    sheet._moveSelection(0, 1);
    loopCheckCompleted = true;
  } catch (err) {
    loopCheckCompleted = false;
  }

  // Restore visibility for lock tests
  sheet.setColumnVisible(0, true);
  sheet.setColumnVisible(1, true);
  sheet.setColumnVisible(2, true);

  // --- Case 2: Column & Cell Lock Edit Guard ---
  // Act (Column lock)
  sheet.setColumnLocked(1, true); // Lock Name col
  sheet._selectCell(0, 1);
  let colEditStarted = sheet._startEdit(0, 1); // Should return false or not start editing (this._edit remains null)
  let colEditState = !!sheet._edit;

  // Act (Cell lock)
  sheet.setColumnLocked(1, false); // unlock col
  sheet.setCellLocked(0, 1, true); // Lock only cell (0,1)
  sheet._selectCell(0, 1);
  let cellEditStarted0_1 = sheet._startEdit(0, 1);
  let cellEditState0_1 = !!sheet._edit;

  sheet._selectCell(1, 1); // cell (1,1) is not locked
  let cellEditStarted1_1 = sheet._startEdit(1, 1);
  let cellEditState1_1 = !!sheet._edit;
  if (sheet._edit) sheet._cancelEdit();

  // --- Case 3: Clear selection (Delete key) guard ---
  // Act
  sheet._selectCell(0, 1); // cell (0,1) is locked
  sheet._clearSelection();
  let lockedCellCleared = sheet.getRawData()[0].name === ''; // should be false (value not cleared)

  sheet._selectCell(1, 1); // cell (1,1) is not locked
  sheet._clearSelection();
  let normalCellCleared = sheet.getRawData()[1].name === ''; // should be true (cleared)

  // --- Case 4: deleteRow memory leak cleanup ---
  // Arrange
  let lockSizeBeforeDelete = sheet._lockedCells.size;
  sheet.deleteRow(0); // Delete row 0 (which has cell (0,1) locked)
  let lockSizeAfterDelete = sheet._lockedCells.size;

  return {
    col1WidthBefore,
    col1WidthAfter,
    col2WidthHidden,
    col2WidthRestored,
    snappedCol,
    movedCol,
    loopCheckCompleted,
    colEditState,
    cellEditState0_1,
    cellEditState1_1,
    lockedCellCleared,
    normalCellCleared,
    lockSizeBeforeDelete,
    lockSizeAfterDelete,
    hasSetColumnVisible: typeof sheet.setColumnVisible === 'function',
    hasSetColumnLocked: typeof sheet.setColumnLocked === 'function',
    hasSetCellLocked: typeof sheet.setCellLocked === 'function',
  };
});

await browser.close();

// Assertions:
assert(results.hasSetColumnVisible, 'sheet.setColumnVisible should exist');
if (results.hasSetColumnVisible) {
  assert(results.col1WidthBefore === 200, 'Column 1 width is initially 200');
  assert(results.col1WidthAfter === 0, 'Column 1 width is 0 when hidden');
  
  // Triangulation
  assert(results.col2WidthHidden === 0, 'Column 2 width is 0 when hidden (triangulation)');
  assert(results.col2WidthRestored === 200, 'Column 2 width is restored when visible');

  // Snapping and Selection Move
  assert(results.snappedCol !== 1, 'Selection snaps away from hidden columns');
  assert(results.movedCol === 2, `Selection moves over hidden col 1 to col 2 (got ${results.movedCol})`);
  assert(results.loopCheckCompleted === true, 'No infinite loop when all columns are hidden');
}

assert(results.hasSetColumnLocked, 'sheet.setColumnLocked should exist');
assert(results.hasSetCellLocked, 'sheet.setCellLocked should exist');
if (results.hasSetColumnLocked && results.hasSetCellLocked) {
  // Lock guards
  assert(results.colEditState === false, 'Editing is blocked on locked column');
  assert(results.cellEditState0_1 === false, 'Editing is blocked on locked cell');
  assert(results.cellEditState1_1 === true, 'Editing is allowed on unlocked cell in same column');

  // Clear guard
  assert(results.lockedCellCleared === false, 'Locked cell values are not cleared by Delete/Backspace');
  assert(results.normalCellCleared === true, 'Normal cell values are cleared by Delete/Backspace');

  // DeleteRow cleanup
  assert(results.lockSizeBeforeDelete === 1, 'Lock size before delete is 1');
  assert(results.lockSizeAfterDelete === 0, 'Lock is cleaned up after row is deleted to prevent memory leak');
}

assert(pageErrors.length === 0, 'No page errors should be fired');

finish();
