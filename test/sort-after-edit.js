import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', err => console.log('PAGE ERR:', err.message));

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 400));

// --- Test 1: edit a non-sort column → no reorder ---
const r1 = await page.evaluate(() => {
  const sheet = window.sheet;
  // Sort by qty ascending
  sheet._sort = { col: 3, dir: 'asc' };
  sheet._applySort();
  sheet._scheduleRender();
  // Pick first row, edit 'name' (not the sort column)
  const before = sheet.getData()[0];
  sheet._sel = { anchor: { r: 0, c: 1 }, focus: { r: 0, c: 1 }, type: 'cell' };
  sheet._execEdit([{ dataIdx: sheet._rowOrder[0], field: 'name', oldVal: before.name, newVal: 'X-name' }]);
  const after = sheet.getData()[0];
  return { same: before.id === after.id, qtyBefore: before.qty, qtyAfter: after.qty };
});
console.log('Edit non-sort col, row stays:', r1);

// --- Test 2: edit the sort column → row jumps to new position ---
const r2 = await page.evaluate(() => {
  const sheet = window.sheet;
  // Confirm sorted ascending by qty
  const sortedQty = sheet.getData().slice(0, 5).map(r => r.qty);
  // Select first row, edit qty to a very large value (should jump to end)
  const firstDataIdx = sheet._rowOrder[0];
  const oldQty = sheet._data[firstDataIdx].qty;
  sheet._sel = { anchor: { r: 0, c: 3 }, focus: { r: 0, c: 3 }, type: 'cell' };
  sheet._execEdit([{ dataIdx: firstDataIdx, field: 'qty', oldVal: oldQty, newVal: 999999 }]);
  // Now find the row in the new order
  const newPos = sheet._rowOrder.indexOf(firstDataIdx);
  const lastRow = sheet.getData()[sheet.rowCount() - 1];
  const selAfter = sheet._sel ? { r: sheet._sel.anchor.r, c: sheet._sel.anchor.c } : null;
  return { sortedQty, newPos, lastQty: lastRow.qty, selAfter, expectedLast: sheet.rowCount() - 1 };
});
console.log('Edit sort col, row jumps to end:');
console.log(`  before(qty asc): ${r2.sortedQty}`);
console.log(`  new position: ${r2.newPos} (expected ${r2.expectedLast})`);
console.log(`  last row qty: ${r2.lastQty} (expected 999999)`);
console.log(`  selection followed: ${JSON.stringify(r2.selAfter)}`);

// --- Test 3: autoApplyFilter (opt-in) ---
const r3 = await page.evaluate(() => {
  const sheet = window.sheet;
  sheet._autoApplyFilter = true;
  sheet.setFilteringMode('api');
  sheet.setFilter('city', v => v === '東京');
  const visibleBefore = sheet.rowCount();
  // Edit a visible row's city away from 東京 → should disappear
  const dataIdx = sheet._rowOrder[0];
  sheet._sel = { anchor: { r: 0, c: 5 }, focus: { r: 0, c: 5 }, type: 'cell' };
  sheet._execEdit([{ dataIdx, field: 'city', oldVal: '東京', newVal: '大阪' }]);
  return { visibleBefore, visibleAfter: sheet.rowCount() };
});
console.log('Auto-apply filter (opt-in):', JSON.stringify(r3));
console.log(`  rows decreased: ${r3.visibleAfter < r3.visibleBefore ? 'YES' : 'NO'}`);

await browser.close();
console.log('Done.');
