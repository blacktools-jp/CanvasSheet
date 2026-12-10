import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('primary-key');
const { browser, page, pageErrors } = await newPage(puppeteer, {
  viewport: { width: 1100, height: 700, deviceScaleFactor: 1 },
  settleMs: 200,
});

const r = await page.evaluate(async () => {
  const { CanvasSheet } = await import('/src/CanvasSheet.js');

  const host = document.querySelector('#grid');
  host.innerHTML = '';

  // ---- Test 1: column.primaryKey marker ----
  const cols1 = [
    { field: 'order_no', header: '注文番号', primaryKey: true },
    { field: 'line_no',  header: '行番号',   primaryKey: true, type: 'number' },
    { field: 'product',  header: '商品' },
  ];
  const data1 = [
    { order_no: 'A001', line_no: 1, product: 'Widget' },
    { order_no: 'A001', line_no: 2, product: 'Gear' },
    { order_no: 'A002', line_no: 1, product: 'Bolt' },
  ];
  const sheet1 = new CanvasSheet(host, { columns: cols1, data: data1, appendEmptyRow: false });
  const pkFields1 = sheet1.getPrimaryKeyFields();
  const key0 = sheet1.getKey(data1[0]);
  const kv0 = sheet1.getKeyValues(data1[0]);
  const noPkKey = sheet1.getKey({});
  const errs1 = sheet1.validate();
  const dup1 = sheet1.hasDuplicates();

  // ---- Test 2: options.primaryKey form ----
  host.innerHTML = '';
  const sheet2 = new CanvasSheet(host, {
    primaryKey: ['code'],
    columns: [
      { field: 'code', header: 'Code' },
      { field: 'name', header: 'Name' },
    ],
    data: [
      { code: 'X', name: 'one' },
      { code: 'X', name: 'two' },   // duplicate
      { code: '',  name: 'empty' }, // pk-empty
    ],
    appendEmptyRow: false,
  });
  const pkFields2 = sheet2.getPrimaryKeyFields();
  const errs2 = sheet2.validate();
  const dup2 = sheet2.hasDuplicates();
  const errTypes2 = errs2.map(e => `${e.row}:${e.field}:${e.type}`);

  // ---- Test 3: union of column.primaryKey + options.primaryKey ----
  host.innerHTML = '';
  const sheet3 = new CanvasSheet(host, {
    primaryKey: ['b'],
    columns: [
      { field: 'a', primaryKey: true },
      { field: 'b' },
      { field: 'c' },
    ],
    data: [{ a: 1, b: 2, c: 3 }],
    appendEmptyRow: false,
  });
  const pkFields3 = sheet3.getPrimaryKeyFields();

  // ---- Test 4: save payload _key/_originalKey ----
  host.innerHTML = '';
  const payloads = [];
  const sheet4 = new CanvasSheet(host, {
    columns: [
      { field: 'order_no', primaryKey: true },
      { field: 'product' },
    ],
    data: [
      { order_no: 'O1', product: 'p1' },
      { order_no: 'O2', product: 'p2' },
      { order_no: 'O3', product: 'p3' },
    ],
    appendEmptyRow: false,
    onSave: async (p) => { payloads.push(JSON.parse(JSON.stringify(p))); return true; },
  });

  sheet4._execEdit([{ dataIdx: sheet4._rowOrder[0], field: 'product', oldVal: 'p1', newVal: 'p1-edited' }]);
  sheet4._execEdit([{ dataIdx: sheet4._rowOrder[1], field: 'order_no', oldVal: 'O2', newVal: 'O2x' }]);
  sheet4.insertRow();
  const newIdx = sheet4._rowOrder[sheet4._rowOrder.length - 1];
  sheet4._execEdit([{ dataIdx: newIdx, field: 'order_no', oldVal: '', newVal: 'O9' }]);
  sheet4._execEdit([{ dataIdx: newIdx, field: 'product',  oldVal: '', newVal: 'p9' }]);
  let o3View = -1;
  for (let i = 0; i < sheet4.rowCount(); i++) {
    const di = sheet4._rowOrder[i];
    if (sheet4._data[di].order_no === 'O3') { o3View = i; break; }
  }
  sheet4.deleteRow(o3View);
  await sheet4.save({ mode: 'delta' });

  return {
    pkFields1, key0, kv0, noPkKey, errs1, dup1,
    pkFields2, dup2, errTypes2,
    pkFields3,
    saved: payloads[0],
  };
});

// Test 1
assert(JSON.stringify(r.pkFields1) === JSON.stringify(['order_no', 'line_no']), `pkFields1 === ["order_no","line_no"] (got ${JSON.stringify(r.pkFields1)})`);
assert(typeof r.key0 === 'string' && r.key0.includes('A001'), `getKey(row0) contains "A001" (got ${r.key0})`);
// getKeyValues returns [{field, value}, ...]
const kv0ByField = Object.fromEntries((r.kv0 ?? []).map(o => [o.field, o.value]));
assert(kv0ByField.order_no === 'A001' && kv0ByField.line_no === 1, `getKeyValues(row0) maps order_no=A001,line_no=1 (got ${JSON.stringify(r.kv0)})`);
assert(typeof r.noPkKey === 'string', `getKey({}) returns a string (got ${typeof r.noPkKey})`);
assert(Array.isArray(r.errs1) && r.errs1.length === 0, `validate() on clean data returns [] (got ${JSON.stringify(r.errs1)})`);
assert(r.dup1 === false, `hasDuplicates() on clean data === false (got ${r.dup1})`);

// Test 2
assert(JSON.stringify(r.pkFields2) === JSON.stringify(['code']), `pkFields2 === ["code"] (got ${JSON.stringify(r.pkFields2)})`);
assert(r.dup2 === true, `hasDuplicates() detects duplicates (got ${r.dup2})`);
assert(r.errTypes2.includes('0:code:duplicate'), `errors include 0:code:duplicate (got ${JSON.stringify(r.errTypes2)})`);
assert(r.errTypes2.includes('1:code:duplicate'), `errors include 1:code:duplicate (got ${JSON.stringify(r.errTypes2)})`);
assert(r.errTypes2.includes('2:code:pk-empty'), `errors include 2:code:pk-empty (got ${JSON.stringify(r.errTypes2)})`);

// Test 3
assert(JSON.stringify(r.pkFields3) === JSON.stringify(['a', 'b']), `pkFields3 union === ["a","b"] (got ${JSON.stringify(r.pkFields3)})`);

// Test 4: save payload
const saved = r.saved;
assert(saved && saved.mode === 'delta', `save mode === "delta" (got ${saved?.mode})`);
const modified = saved?.changes?.modified ?? [];
const inserted = saved?.changes?.inserted ?? [];
const deleted = saved?.changes?.deleted ?? [];

const modO1 = modified.find(m => m.order_no === 'O1');
assert(!!modO1, 'modified contains row O1');
assert(modO1?.product === 'p1-edited', `O1.product === "p1-edited" (got ${modO1?.product})`);
assert(modO1?._key?.order_no === 'O1', `O1._key.order_no === "O1" (got ${modO1?._key?.order_no})`);
assert(!modO1?._originalKey, `O1 has no _originalKey (non-PK edit)`);

const modO2 = modified.find(m => m.order_no === 'O2x');
assert(!!modO2, 'modified contains row O2x (renamed from O2)');
assert(modO2?._key?.order_no === 'O2x', `O2x._key.order_no === "O2x" (got ${modO2?._key?.order_no})`);
assert(modO2?._originalKey?.order_no === 'O2', `O2x._originalKey.order_no === "O2" (got ${modO2?._originalKey?.order_no})`);

const insO9 = inserted.find(m => m.order_no === 'O9');
assert(!!insO9, 'inserted contains O9');
assert(insO9?.product === 'p9', `O9.product === "p9" (got ${insO9?.product})`);
assert(insO9?._key?.order_no === 'O9', `O9._key.order_no === "O9" (got ${insO9?._key?.order_no})`);

const delO3 = deleted.find(m => m.order_no === 'O3');
assert(!!delO3, 'deleted contains O3');
assert(delO3?._key?.order_no === 'O3', `O3._key.order_no === "O3" (got ${delO3?._key?.order_no})`);
assert(delO3?._originalKey?.order_no === 'O3', `O3._originalKey.order_no === "O3" (got ${delO3?._originalKey?.order_no})`);

assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);

await browser.close();
finish();
