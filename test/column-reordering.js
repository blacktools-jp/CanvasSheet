import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('column-reordering');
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
    { id: 3, name: 'C Item 3', desc: 'D3' },
    { id: 1, name: 'A Item 1', desc: 'D1' },
    { id: 2, name: 'B Item 2', desc: 'D2' },
  ];

  let movedEvent = null;

  const sheet = new CanvasSheet(host, {
    columns: cols,
    data: data,
    appendEmptyRow: false,
    allowColumnMove: true,
    columnMoveSkipHidden: true,
    onColumnMoved: (from, to) => {
      movedEvent = { from, to };
    }
  });

  // --- Case 1: Initial Order ---
  const initialOrder = sheet.getColumnOrder();

  // --- Case 2: moveColumn API & Callback ---
  sheet.moveColumn(1, 3); // Move name (col 1) to end (after col 2)
  const orderAfterMove = sheet.getColumnOrder();
  const eventAfterMove = { ...movedEvent };
  movedEvent = null;

  // --- Case 3: setColumnOrder API ---
  sheet.setColumnOrder([2, 0, 1]); // Desc, ID, Name
  const orderAfterSet = sheet.getColumnOrder();

  // --- Case 4: Sort Index Remapping ---
  // Currently columns are: Desc (orig 2), ID (orig 0), Name (orig 1)
  // Let's sort by ID (which is visual index 1)
  sheet._toggleSort(1, false);
  const sortBeforeMove = JSON.parse(JSON.stringify(sheet._sort)); // expect col: 1

  // Move ID (visual index 1) to visual index 0 (front)
  sheet.moveColumn(1, 0);
  const sortAfterMove = JSON.parse(JSON.stringify(sheet._sort)); // expect remapped to col: 0

  // --- Case 5: Filter Index Remapping ---
  // Currently columns are: ID (orig 0), Desc (orig 2), Name (orig 1)
  // Let's set a filter on Desc (visual index 1)
  sheet._filters.set(1, { values: new Set(['D1']) });
  const filtersBeforeMove = Array.from(sheet._filters.keys()); // expect [1]

  // Move Desc (visual index 1) to visual index 2
  sheet.moveColumn(1, 3);
  const filtersAfterMove = Array.from(sheet._filters.keys()); // expect [2]

  // --- Case 6: Drag Skip Hidden Columns ---
  // Hide col 1 (which is Name now? Wait, columns are currently: ID (orig 0), Name (orig 1), Desc (orig 2) because we moved Desc (visual 1) to index 2 (after visual 2))
  // Let's verify current order
  const currentOrder = sheet.getColumnOrder(); // ID (0), Name (1), Desc (2)
  sheet.setColumnVisible(1, false); // Hide Name (col 1)

  // Calculate drop index when dragging col 0 (ID) to clientX coordinates
  // midpoint of visible columns
  const insertIndexSkip = sheet._insertColIdxAtClientX(sheet._colX(2) + 20); // target falls inside hidden Name col (orig 1)
  // With columnMoveSkipHidden = true, it should snap/skip past column 1 to column 2

  // Now verify with columnMoveSkipHidden = false
  sheet._columnMoveSkipHidden = false;
  const insertIndexNoSkip = sheet._insertColIdxAtClientX(sheet._colX(2) + 20);

  return {
    initialOrder,
    orderAfterMove,
    eventAfterMove,
    orderAfterSet,
    sortBeforeMove,
    sortAfterMove,
    filtersBeforeMove,
    filtersAfterMove,
    currentOrder,
    insertIndexSkip,
    insertIndexNoSkip,
  };
});

await browser.close();

// Assertions:
assert(JSON.stringify(results.initialOrder) === '[0,1,2]', 'Initial column order is [0,1,2]');
assert(JSON.stringify(results.orderAfterMove) === '[0,2,1]', `Column order after move is [0,2,1], got ${JSON.stringify(results.orderAfterMove)}`);
assert(results.eventAfterMove.from === 1 && results.eventAfterMove.to === 3, 'onColumnMoved callback received correct indexes');
assert(JSON.stringify(results.orderAfterSet) === '[2,0,1]', 'setColumnOrder successfully set order to [2,0,1]');

// Remapping assertions
assert(results.sortBeforeMove[0].col === 1, 'Sort is applied on col index 1');
assert(results.sortAfterMove[0].col === 0, `Sort index remapped to col index 0 after move (got ${results.sortAfterMove[0].col})`);
assert(JSON.stringify(results.filtersBeforeMove) === '[1]', 'Filter is applied on col index 1');
assert(JSON.stringify(results.filtersAfterMove) === '[2]', `Filter index remapped to col index 2 after move (got ${JSON.stringify(results.filtersAfterMove)})`);

// Skip hidden columns assertions
assert(results.insertIndexSkip === 2, `With columnMoveSkipHidden = true, drag target snaps to visible col 2 (got ${results.insertIndexSkip})`);
assert(results.insertIndexNoSkip === 1, `With columnMoveSkipHidden = false, drag target allows hidden col 1 (got ${results.insertIndexNoSkip})`);

assert(pageErrors.length === 0, 'No page errors should be fired');

finish();
