import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', err => console.log('PAGE ERR:', err.message));
page.on('console', m => {
  if (m.type() === 'error') console.log('CONSOLE ERR:', m.text());
});

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 500));

// --- Test 1: Small paste (under threshold) stays sync ---
console.log('--- Small paste (sync) ---');
const r1 = await page.evaluate(async () => {
  const sheet = window.sheet;
  sheet._sel = { anchor: { r: 0, c: 1 }, focus: { r: 0, c: 1 }, type: 'cell' };
  const matrix = Array.from({ length: 10 }, (_, i) => [`small-${i}`]);
  const start = performance.now();
  const result = sheet._pasteMatrix(matrix);
  const sync = result === undefined; // sync returns undefined, async returns Promise
  return { sync, elapsed: (performance.now() - start).toFixed(1), data: sheet.getData()[0].name };
});
console.log(`Small: sync=${r1.sync}, elapsed=${r1.elapsed}ms, first=${r1.data}`);

// --- Test 2: Large paste triggers chunked mode ---
console.log('\n--- Large paste (chunked, 10000 cells = 1000 rows × 10 cols) ---');
const largeRowCount = 1000;
const colCount = 10;
const tsv = Array.from({ length: largeRowCount }, (_, i) =>
  Array.from({ length: colCount }, (_, j) => `r${i}c${j}`).join('\t')
).join('\r\n');

const r2 = await page.evaluate(async (tsvData, total) => {
  const sheet = window.sheet;
  sheet._sel = { anchor: { r: 100, c: 0 }, focus: { r: 100, c: 0 }, type: 'cell' };
  const matrix = sheet._parseTSV(tsvData);

  const progressEvents = [];
  sheet._onProgress = (done, t) => progressEvents.push({ done, total: t });

  const before = { rows: sheet.rowCount(), changes: sheet.getChanges() };
  const start = performance.now();
  const promise = sheet._pasteMatrix(matrix);
  const isPromise = promise && typeof promise.then === 'function';

  // Wait for it
  if (isPromise) await promise;

  const elapsed = (performance.now() - start).toFixed(0);
  return {
    isPromise,
    elapsed,
    rowsBefore: before.rows,
    rowsAfter: sheet.rowCount(),
    progressCalls: progressEvents.length,
    firstProgress: progressEvents[0],
    lastProgress: progressEvents[progressEvents.length - 1],
    changesInserted: sheet.getChanges().inserted.length,
    changesModified: sheet.getChanges().modified.length,
  };
}, tsv, largeRowCount * colCount);

console.log(JSON.stringify(r2, null, 2));

// --- Test 3: Undo of chunked paste rolls back everything ---
console.log('\n--- Undo of chunked paste ---');
const r3 = await page.evaluate(() => {
  const sheet = window.sheet;
  const beforeUndo = sheet.rowCount();
  sheet._undo();
  return { before: beforeUndo, after: sheet.rowCount() };
});
console.log(`Rows before undo: ${r3.before}, after: ${r3.after}`);

// --- Test 4: Cancel via AbortSignal (large payload for reliable timing) ---
console.log('\n--- Cancellation via AbortSignal (50000 cells) ---');
const bigTsv = Array.from({ length: 5000 }, (_, i) =>
  Array.from({ length: 10 }, (_, j) => `R${i}C${j}`).join('\t')
).join('\r\n');
const r4 = await page.evaluate(async (tsvData) => {
  const sheet = window.sheet;
  sheet.markClean();
  const dataBefore = sheet.getData().slice(0, 3).map(r => r.name);
  sheet._sel = { anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 }, type: 'cell' };
  const matrix = sheet._parseTSV(tsvData);
  const shape = sheet._computePasteShape(matrix);

  const rowsBefore = sheet.rowCount();
  const ctrl = new AbortController();

  // Pre-abort to guarantee cancellation regardless of timing
  setTimeout(() => ctrl.abort(), 50);

  await sheet._pasteMatrixChunked(matrix, shape, { signal: ctrl.signal });

  return {
    rowsBefore,
    rowsAfter: sheet.rowCount(),
    dataBefore,
    dataAfter: sheet.getData().slice(0, 3).map(r => r.name),
    changes: sheet.getChanges(),
  };
}, bigTsv);
console.log(`Cancel test: rowsBefore=${r4.rowsBefore}, rowsAfter=${r4.rowsAfter}`);
console.log(`  dataBefore: ${r4.dataBefore.join(', ')}`);
console.log(`  dataAfter:  ${r4.dataAfter.join(', ')}`);
console.log(`  changes after cancel: inserted=${r4.changes.inserted.length}, modified=${r4.changes.modified.length}`);
console.log(`  rolled back correctly: ${r4.rowsBefore === r4.rowsAfter && r4.changes.inserted.length === 0 && r4.changes.modified.length === 0 ? 'YES' : 'NO'}`);

await page.screenshot({ path: 'test/chunked-paste.png' });
await browser.close();
console.log('\nDone.');
