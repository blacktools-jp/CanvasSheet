import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', err => console.log('PAGE ERR:', err.message));

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 400));

// 1) hasChanges initially false
let r = await page.evaluate(() => ({
  has: window.sheet.hasChanges(),
  c: window.sheet.getChanges(),
}));
console.log('1) initial hasChanges:', r.has, 'lens:', {
  m: r.c.modified.length, i: r.c.inserted.length, d: r.c.deleted.length,
});

// 2) edit a cell
await page.evaluate(() => {
  const s = window.sheet;
  s._sel = { anchor: { r: 0, c: 1 }, focus: { r: 0, c: 1 }, type: 'cell' };
  s._execEdit([{ dataIdx: s._rowOrder[0], field: 'name', oldVal: s._data[s._rowOrder[0]].name, newVal: 'edited-name' }]);
});
r = await page.evaluate(() => ({ has: window.sheet.hasChanges(), c: window.sheet.getChanges() }));
console.log('2) after edit: hasChanges =', r.has, 'modified[0] =', r.c.modified[0]?.name);

// 3) undo => state cleared
await page.evaluate(() => window.sheet._undo());
r = await page.evaluate(() => ({ has: window.sheet.hasChanges(), c: window.sheet.getChanges() }));
console.log('3) after undo: hasChanges =', r.has, 'modified.len =', r.c.modified.length);

// 4) redo => state restored
await page.evaluate(() => window.sheet._redo());
r = await page.evaluate(() => ({ has: window.sheet.hasChanges(), c: window.sheet.getChanges() }));
console.log('4) after redo: hasChanges =', r.has, 'modified[0] =', r.c.modified[0]?.name);

// 5) insert + delete tracking
await page.evaluate(() => {
  window.sheet.insertRow(0); // insert at top
});
r = await page.evaluate(() => {
  const c = window.sheet.getChanges();
  return { ins: c.inserted.length, mod: c.modified.length };
});
console.log('5) after insertRow(0): inserted =', r.ins, 'modified =', r.mod);

// 6) delete the row we just inserted -> should not appear in `deleted` (was a session insert)
await page.evaluate(() => {
  const s = window.sheet;
  s._sel = { anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 }, type: 'cell' };
  s._deleteSelectedRows();
});
r = await page.evaluate(() => {
  const c = window.sheet.getChanges();
  return { ins: c.inserted.length, mod: c.modified.length, del: c.deleted.length };
});
console.log('6) after delete-of-inserted: inserted =', r.ins, 'deleted =', r.del);

// 7) delete an original row -> should appear in `deleted`
await page.evaluate(() => {
  const s = window.sheet;
  s._sel = { anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 }, type: 'cell' };
  s._deleteSelectedRows();
});
r = await page.evaluate(() => {
  const c = window.sheet.getChanges();
  return { ins: c.inserted.length, mod: c.modified.length, del: c.deleted.length, delName: c.deleted[0]?.name };
});
console.log('7) after delete-of-original: deleted =', r.del, 'delName =', r.delName);

// 8) undo the delete -> deleted should be cleared
await page.evaluate(() => window.sheet._undo());
r = await page.evaluate(() => {
  const c = window.sheet.getChanges();
  return { del: c.deleted.length };
});
console.log('8) after undo of delete: deleted =', r.del);

// 9) markClean
await page.evaluate(() => window.sheet.markClean());
r = await page.evaluate(() => window.sheet.hasChanges());
console.log('9) after markClean: hasChanges =', r);

// 10) cellStyle / rowStyle render — make a cell red bg, take screenshot
await page.evaluate(() => {
  const s = window.sheet;
  // Direct override on view row 1, col 2
  const dataIdx = s._rowOrder[1];
  s.setCellStyle(dataIdx, 2, { bg: '#ffcccc', bold: true, color: '#a00000' });
  // Column-level style on price column (5) — bold when > 30000
  s._columns[4].cellStyle = (v) => (typeof v === 'number' && v > 30000) ? { bg: '#fff7cc', bold: true } : null;
  // Row-level style on row 3
  s._rowStyle = (row, viewIdx) => viewIdx === 3 ? { bg: '#e8f5e9' } : null;
  s.refresh();
});
await new Promise(r => setTimeout(r, 200));
await page.screenshot({ path: 'test/changes-styles.png' });
console.log('10) styles screenshot saved test/changes-styles.png');

await browser.close();
