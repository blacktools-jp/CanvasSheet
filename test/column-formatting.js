// Unit test for column formatting features
// Run with: node test/column-formatting.js

import { rendererMixin } from '../src/render/renderer.js';
import { dataApiMixin } from '../src/core/data-api.js';

let passes = 0;
let failures = 0;

function assert(cond, msg) {
  if (cond) {
    passes++;
    console.log(`ok   : ${msg}`);
  } else {
    failures++;
    console.error(`FAIL : ${msg}`);
  }
}

// Dummy host object combining dataApiMixin and rendererMixin for pure unit testing
function createDummySheet(columns = [], data = []) {
  const sheet = {
    _columns: columns.map(c => ({ ...c })),
    _data: data,
    _rowOrder: data.map((_, i) => i),
    _invalidateStyleCacheCalls: 0,
    _scheduleRenderCalls: 0,

    _invalidateStyleCache() {
      this._invalidateStyleCacheCalls++;
      for (const col of this._columns) {
        if (col._styleCache) col._styleCache.clear();
        if (col._fmtCache) col._fmtCache.clear();
      }
    },
    _scheduleRender() {
      this._scheduleRenderCalls++;
    },
    ...dataApiMixin,
    ...rendererMixin,
  };
  return sheet;
}

console.log('--- Testing Column Formatting (TDD Red Phase) ---');

const cols = [
  { field: 'id',     header: 'ID',    width: 80 },
  { field: 'price',  header: '価格',  width: 120, numberFormat: '¥#,##0' },
  { field: 'rate',   header: '率',    width: 100, numberFormat: '0.0%' },
  { field: 'date',   header: '日付',  width: 140, dateFormat: 'YYYY-MM-DD' },
  { field: 'status', header: '状態',  width: 100, style: { bg: '#ffebee', color: '#c62828' } },
];

const sheet = createDummySheet(cols, []);

// 1. col.numberFormat 三角測量 (Triangulation)
const colPrice = sheet._columns[1];
const fmtPrice1 = sheet._formatValue(1500, colPrice);
const fmtPrice2 = sheet._formatValue(250000, colPrice);
assert(fmtPrice1 === '¥1,500', `col.numberFormat '¥#,##0' (1500) -> '¥1,500' (got '${fmtPrice1}')`);
assert(fmtPrice2 === '¥250,000', `col.numberFormat '¥#,##0' (250000) -> '¥250,000' (got '${fmtPrice2}')`);

const colRate = sheet._columns[2];
const fmtRate1 = sheet._formatValue(0.123, colRate);
const fmtRate2 = sheet._formatValue(0.85, colRate);
assert(fmtRate1 === '12.3%', `col.numberFormat '0.0%' (0.123) -> '12.3%' (got '${fmtRate1}')`);
assert(fmtRate2 === '85.0%', `col.numberFormat '0.0%' (0.85) -> '85.0%' (got '${fmtRate2}')`);

// 2. col.dateFormat 三角測量 (Triangulation)
const colDate = sheet._columns[3];
const fmtDate1 = sheet._formatValue(new Date(2026, 6, 23), colDate);
const fmtDate2 = sheet._formatValue(new Date(2026, 0, 5), colDate);
assert(fmtDate1 === '2026-07-23', `col.dateFormat 'YYYY-MM-DD' (2026-07-23) -> '2026-07-23' (got '${fmtDate1}')`);
assert(fmtDate2 === '2026-01-05', `col.dateFormat 'YYYY-MM-DD' (2026-01-05) -> '2026-01-05' (got '${fmtDate2}')`);

// 3. getColumnFormat / setColumnFormat API
assert(typeof sheet.getColumnFormat === 'function', 'sheet.getColumnFormat is defined');
const initialFmt = sheet.getColumnFormat ? sheet.getColumnFormat('price') : null;
assert(initialFmt && initialFmt.numberFormat === '¥#,##0', `getColumnFormat('price') returns initial format`);

assert(typeof sheet.setColumnFormat === 'function', 'sheet.setColumnFormat is defined');
if (sheet.setColumnFormat) {
  sheet.setColumnFormat('price', { numberFormat: '#,##0.00' });
}
const updatedFmtPrice = sheet._formatValue(1234.5, sheet._columns[1]);
assert(updatedFmtPrice === '1,234.50', `setColumnFormat updates format to '#,##0.00' (got '${updatedFmtPrice}')`);

// 4. setColumnStyle API
assert(typeof sheet.setColumnStyle === 'function', 'sheet.setColumnStyle is defined');
if (sheet.setColumnStyle) {
  sheet.setColumnStyle('status', { bg: '#e8f5e9' });
}
const updatedStyleStatus = sheet._columns[4].style;
assert(updatedStyleStatus && updatedStyleStatus.bg === '#e8f5e9', `setColumnStyle updates column style bg`);

// 5. Pattern cache consistency & >5000 eviction
{
  const colCacheTest = { field: 'v', numberFormat: '0.00' };
  const a1 = sheet._formatValue(12.3, colCacheTest);
  colCacheTest._fmtCache?.clear();
  const a2 = sheet._formatValue(12.3, colCacheTest);
  assert(a1 === '12.30' && a2 === '12.30', `pattern cache repeat hit produces '12.30'`);

  // Trigger >5000 distinct pattern eviction and verify formatting remains exact
  for (let i = 0; i < 5010; i++) {
    const c = { field: 'v', numberFormat: `P${i}#,##0.0` };
    sheet._formatValue(1000, c);
  }
  const afterEvict = sheet._formatValue(1500, { field: 'v', numberFormat: '¥#,##0' });
  assert(afterEvict === '¥1,500', `pattern cache after >5000 eviction formats '¥1,500' (got '${afterEvict}')`);
}

console.log(`\nResults: ${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
