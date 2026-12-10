import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
const ctx = browser.defaultBrowserContext();
await ctx.overridePermissions('http://localhost:8765', ['clipboard-read', 'clipboard-write']);

page.on('pageerror', err => console.log('PAGE ERR:', err.message));

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 500));

// --- Test 1: Phantom row visible & selectable ---
const before = await page.evaluate(() => window.sheet.rowCount());
console.log('Real rows:', before);
const displayCount = await page.evaluate(() => window.sheet._displayRowCount());
console.log(`Display count (with phantom): ${displayCount} (expected ${before + 1})`);

// --- Test 2: Edit phantom row materializes ---
await page.evaluate(() => {
  // Select the phantom row (last view index)
  const phantomR = window.sheet._rowOrder.length;
  window.sheet._sel = { anchor: { r: phantomR, c: 1 }, focus: { r: phantomR, c: 1 }, type: 'cell' };
  window.sheet._ensureVisible(phantomR, 1);
  window.sheet._scheduleRender();
  window.sheet.focus();
});
await new Promise(r => setTimeout(r, 200));
// Type into phantom
await page.keyboard.press('a');
await new Promise(r => setTimeout(r, 100));
await page.keyboard.type('Phantom Test');
await page.keyboard.press('Enter');
await new Promise(r => setTimeout(r, 300));

const after1 = await page.evaluate(() => window.sheet.rowCount());
const lastReal = await page.evaluate(() => {
  const data = window.sheet.getData();
  return data[data.length - 1];
});
const changes1 = await page.evaluate(() => window.sheet.getChanges());
console.log(`After editing phantom: rows=${after1}, last.name=${lastReal.name}`);
console.log(`Changes after phantom edit: inserted=${changes1.inserted.length} modified=${changes1.modified.length}`);

// --- Test 3: Insert-paste via row copy ---
// First, select rows 2-4 (real row headers) and copy
await page.evaluate(() => {
  window.sheet._sel = {
    anchor: { r: 2, c: 0 },
    focus: { r: 4, c: window.sheet.columnCount() - 1 },
    type: 'row',
  };
  window.sheet._scheduleRender();
  window.sheet.focus();
});
await new Promise(r => setTimeout(r, 100));

// Copy
await page.keyboard.down('Control');
await page.keyboard.press('c');
await page.keyboard.up('Control');
await new Promise(r => setTimeout(r, 300));

// Verify lastCopy set
const lastCopy = await page.evaluate(() => {
  const lc = window.sheet._lastCopy;
  return lc ? { selType: lc.selType, srcH: lc.srcH, srcW: lc.srcW } : null;
});
console.log(`After row copy: lastCopy=${JSON.stringify(lastCopy)}`);

// Now go to row 10 and paste — should INSERT 3 rows at position 10
const beforePaste = await page.evaluate(() => window.sheet.rowCount());
await page.evaluate(() => {
  window.sheet._sel = { anchor: { r: 10, c: 0 }, focus: { r: 10, c: 0 }, type: 'cell' };
  window.sheet.focus();
});
await new Promise(r => setTimeout(r, 100));
await page.keyboard.down('Control');
await page.keyboard.press('v');
await page.keyboard.up('Control');
await new Promise(r => setTimeout(r, 400));

const afterPaste = await page.evaluate(() => window.sheet.rowCount());
console.log(`Rows before paste-insert: ${beforePaste}, after: ${afterPaste} (expected +3)`);

const sel = await page.evaluate(() => JSON.parse(JSON.stringify(window.sheet._sel)));
console.log(`Selection after paste-insert: ${JSON.stringify(sel)}`);

// Verify the inserted content
const insertedRows = await page.evaluate(() => {
  return window.sheet.getData().slice(10, 13).map(r => ({ name: r.name, product: r.product }));
});
console.log(`Inserted rows: ${JSON.stringify(insertedRows)}`);

// Undo paste-insert
await page.keyboard.down('Control');
await page.keyboard.press('z');
await page.keyboard.up('Control');
await new Promise(r => setTimeout(r, 200));
const afterUndo = await page.evaluate(() => window.sheet.rowCount());
console.log(`After undo of paste-insert: ${afterUndo} (expected ${beforePaste})`);

await page.screenshot({ path: 'test/phantom-paste.png' });

await browser.close();
