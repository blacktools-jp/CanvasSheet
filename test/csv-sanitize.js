/**
 * csv-sanitize.js — getCSV() の CSV 数式インジェクション対策 (csvSanitize オプション) テスト
 *
 * 実際の dataApiMixin をインポートし、最小限のモックオブジェクトに適用して
 * 危険な先頭文字 (=, +, -, @, TAB, CR) が付与された値が getCSV() でどう扱われるかを検証する。
 */
import assert from 'node:assert';
import { dataApiMixin } from '../src/core/data-api.js';

let passed = 0;
let failed = 0;
const ok = (cond, msg) => {
  if (cond) { passed++; console.log(`ok  : ${msg}`); }
  else { failed++; console.error(`FAIL: ${msg}`); }
};

/** 最小限のモックオブジェクトを生成し、dataApiMixin を合成する */
function createMock(options = {}) {
  const obj = {
    _columns: (options.columns || []).map(c => ({ ...c })),
    _data: (options.data || []).map(r => ({ ...r })),
    _rowOrder: [],
    _csvSanitize: options.csvSanitize !== false, // デフォルト true
    _formatValue(val, _col) { return val == null ? '' : String(val); },
    _invalidateStyleCache() {},
    _scheduleRender() {},
  };
  obj._rowOrder = obj._data.map((_, i) => i);
  for (const key of Object.keys(dataApiMixin)) {
    if (key === '_invalidateStyleCache' || key === '_scheduleRender') continue;
    if (key === '_formatValue') continue;
    obj[key] = dataApiMixin[key];
  }
  return obj;
}

console.log('--- csv-sanitize: getCSV() CSV formula injection sanitization ---');

// Test 1: 正常系A (三角測量: 値A) — "=" で始まる値 → 先頭に ' が付与される
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: '=HYPERLINK("http://evil","x")' }],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"'=HYPERLINK(""http://evil"",""x"")"`, 'getCSV() → "=" 始まりの値に \' が前置される');
}

// Test 2: 正常系B (三角測量: 値B) — "@" で始まる値 → 先頭に ' が付与される
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: '@SUM(1,1)' }],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"'@SUM(1,1)"`, 'getCSV() → "@" 始まりの値に \' が前置される');
}

// Test 3: 正常系C — "+" で始まる値 → 先頭に ' が付与される
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: "+cmd|'/c calc'!A1" }],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"'+cmd|'/c calc'!A1"`, 'getCSV() → "+" 始まりの値に \' が前置される');
}

// Test 4: 境界値 — "-" で始まる値 → 先頭に ' が付与される
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: '-2+3+cmd|/c calc' }],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"'-2+3+cmd|/c calc"`, 'getCSV() → "-" 始まりの値に \' が前置される');
}

// Test 5: 境界値 — TAB / CR で始まる値 → 先頭に ' が付与される
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: '\t=1+1' }, { x: '\r=1+1' }],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"'\t=1+1"`, 'getCSV() → TAB 始まりの値に \' が前置される');
  ok(lines[2] === `"'\r=1+1"`, 'getCSV() → CR 始まりの値に \' が前置される');
}

// Test 5b: 負数・符号付き数値は数式になり得ないため変換されない（データ破壊の防止）
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [
      { x: -123 },
      { x: '-1.5' },
      { x: '+42' },
      { x: '-2.5e3' },
      { x: '-.5' },
    ],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"-123"`, 'getCSV() → 負の整数は変換されない');
  ok(lines[2] === `"-1.5"`, 'getCSV() → 負の小数は変換されない');
  ok(lines[3] === `"+42"`, 'getCSV() → 正符号付き整数は変換されない');
  ok(lines[4] === `"-2.5e3"`, 'getCSV() → 指数表記の負数は変換されない');
  ok(lines[5] === `"-.5"`, 'getCSV() → 先頭ドットの負数は変換されない');
}

// Test 5c: 数値で始まるが数値ではない値は引き続きサニタイズされる
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: '-1+cmd|/c calc' }, { x: '+1-2-cmd' }],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"'-1+cmd|/c calc"`, 'getCSV() → 数値で始まる数式ペイロードはサニタイズされる');
  ok(lines[2] === `"'+1-2-cmd"`, 'getCSV() → 正符号で始まる数式ペイロードはサニタイズされる');
}

// Test 6: ヘッダーセルも対象になる
{
  const mock = createMock({
    columns: [{ field: 'x', header: '=EVIL()' }],
    data: [{ x: 'ok' }],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[0] === `"'=EVIL()"`, 'getCSV() → 危険なヘッダーにも \' が前置される');
}

// Test 7: 正常系 — 危険な文字で始まらない値は変更されない
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: 'normal value' }],
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"normal value"`, 'getCSV() → 通常の値は変更されない');
}

// Test 8: csvSanitize: false → サニタイズ無効化 (後方互換)
{
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: '=HYPERLINK("http://evil","x")' }],
    csvSanitize: false,
  });

  const csv = mock.getCSV();
  const lines = csv.split('\r\n');
  ok(lines[1] === `"=HYPERLINK(""http://evil"",""x"")"`, 'getCSV({csvSanitize:false}) → サニタイズされない（従来動作）');
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
