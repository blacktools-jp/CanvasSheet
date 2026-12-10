import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', err => console.log('PAGE ERR:', err.message));

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 400));

// Inject test harness
const r = await page.evaluate(async () => {
  const sheet = window.sheet;
  let savePayloads = [];

  sheet.setOnSave(async (payload) => {
    savePayloads.push(payload);
    return true;
  });

  // 1) No-op delta save (no changes)
  let result1 = await sheet.save({ mode: 'delta' });

  // 2) Edit a cell, then delta save
  sheet._sel = { anchor: { r: 0, c: 1 }, focus: { r: 0, c: 1 }, type: 'cell' };
  sheet._execEdit([{ dataIdx: sheet._rowOrder[0], field: 'name', oldVal: sheet.getData()[0].name, newVal: 'X-edit' }]);
  let result2 = await sheet.save({ mode: 'delta' });
  let stateAfter2 = sheet.hasChanges();

  // 3) Insert a row, full save
  sheet.insertRow(0);
  let result3 = await sheet.save({ mode: 'full' });
  let stateAfter3 = sheet.hasChanges();

  // 4) Force save when no changes (should still call handler)
  let result4 = await sheet.save({ mode: 'delta', force: true });

  // 5) onSave throws → markClean NOT called
  sheet.setOnSave(async () => { throw new Error('network down'); });
  sheet._execEdit([{ dataIdx: sheet._rowOrder[0], field: 'name', oldVal: sheet.getData()[0].name, newVal: 'will-fail' }]);
  let threw = false;
  try { await sheet.save({ mode: 'delta' }); }
  catch (e) { threw = e.message; }
  let stateAfter5 = sheet.hasChanges();

  // 6) No onSave configured
  sheet.setOnSave(null);
  let threwNoHandler = false;
  try { await sheet.save(); }
  catch (e) { threwNoHandler = e.message; }

  return {
    result1, // null (no changes)
    payload2: savePayloads[0], // delta with modified
    result2, // true
    stateAfter2, // false (auto-marked clean)
    payload3: savePayloads[1], // full
    result3, // true
    stateAfter3, // false
    payload4: savePayloads[2], // delta with no changes (forced)
    result4, // true
    threw, // 'network down'
    stateAfter5, // true (still dirty due to error)
    threwNoHandler, // 'options.onSave is not configured'
  };
});

console.log('1) No-op delta save (no changes): result =', JSON.stringify(r.result1), '  (expected: null)');
console.log('2) Delta save after edit:');
console.log('   payload:', JSON.stringify({ mode: r.payload2.mode, modified: r.payload2.changes.modified.length, inserted: r.payload2.changes.inserted.length, deleted: r.payload2.changes.deleted.length }));
console.log('   result =', r.result2, ' hasChangesAfter =', r.stateAfter2, ' (expected: true / false)');
console.log('3) Full save after insert:');
console.log('   payload mode=', r.payload3.mode, ' data.length =', r.payload3.data.length);
console.log('   hasChangesAfter =', r.stateAfter3, ' (expected: false)');
console.log('4) Force delta with no changes:');
console.log('   payload:', JSON.stringify({ mode: r.payload4.mode, m: r.payload4.changes.modified.length }), '(expected: empty arrays)');
console.log('5) onSave throws → state preserved:');
console.log('   threw =', r.threw, ' (expected: "network down")');
console.log('   stateAfter5 =', r.stateAfter5, ' (expected: true)');
console.log('6) No onSave configured: threw =', r.threwNoHandler);

await browser.close();
