/**
 * data-api-format.js — getColumnFormat / setColumnFormat / setColumnStyle 網羅テスト
 *
 * 実際の dataApiMixin をインポートし、最小限のモックオブジェクトに適用して
 * パブリック API の振る舞いを検証する。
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
function createMock(columns = []) {
  const obj = {
    _columns: columns.map(c => ({ ...c })),
    _uniqueCache: new Map(),
    // _invalidateStyleCache / _scheduleRender のスタブ（呼び出し追跡用）
    _invalidated: false,
    _rendered: false,
    _invalidateStyleCache() { this._invalidated = true; },
    _scheduleRender() { this._rendered = true; },
  };
  // 実際のミックスインメソッドを合成（_invalidateStyleCache はスタブ優先なのでミックスイン版は上書きされない）
  for (const key of Object.keys(dataApiMixin)) {
    if (key === '_invalidateStyleCache') continue; // スタブを保持
    obj[key] = dataApiMixin[key];
  }
  return obj;
}

console.log('--- data-api-format: getColumnFormat / setColumnFormat / setColumnStyle ---');

// =========================================================================
// getColumnFormat
// =========================================================================

// Test 1: 正常系A — フィールド名指定で書式取得
{
  // Arrange
  const mock = createMock([
    { field: 'price', numberFormat: '¥#,##0', dateFormat: null, format: null },
    { field: 'rate', numberFormat: '0.0%' },
  ]);

  // Act
  const fmt = mock.getColumnFormat('price');

  // Assert
  ok(fmt !== null, 'getColumnFormat("price") は null ではない');
  ok(fmt.numberFormat === '¥#,##0', 'getColumnFormat("price").numberFormat === "¥#,##0"');
}

// Test 2: 正常系B (三角測量) — インデックス指定で同じ結果
{
  // Arrange
  const mock = createMock([
    { field: 'price', numberFormat: '¥#,##0' },
    { field: 'rate', numberFormat: '0.0%' },
  ]);

  // Act
  const fmt = mock.getColumnFormat(1);

  // Assert
  ok(fmt !== null, 'getColumnFormat(1) は null ではない');
  ok(fmt.numberFormat === '0.0%', 'getColumnFormat(1).numberFormat === "0.0%"');
}

// Test 3: 異常系 — 存在しないフィールド名 → null
{
  // Arrange
  const mock = createMock([{ field: 'price' }]);

  // Act
  const fmt = mock.getColumnFormat('nonExistent');

  // Assert
  ok(fmt === null, 'getColumnFormat("nonExistent") → null');
}

// Test 4: 異常系 — 範囲外インデックス → null
{
  // Arrange
  const mock = createMock([{ field: 'price' }]);

  // Act
  const fmt = mock.getColumnFormat(999);

  // Assert
  ok(fmt === null, 'getColumnFormat(999) → null');
}

// Test 5: 境界値 — _columns が null/undefined 時 → null
{
  // Arrange
  const mock = createMock([]);
  mock._columns = null;

  // Act
  const fmt = mock.getColumnFormat('any');

  // Assert
  ok(fmt === null, 'getColumnFormat() with _columns=null → null');
}

// =========================================================================
// setColumnFormat
// =========================================================================

// Test 6: 正常系A — 文字列指定 → numberFormat 更新
{
  // Arrange
  const mock = createMock([{ field: 'price', numberFormat: '¥#,##0' }]);

  // Act
  mock.setColumnFormat('price', '#,##0.00');

  // Assert
  ok(mock._columns[0].numberFormat === '#,##0.00', 'setColumnFormat(string) → numberFormat 更新');
  ok(mock._invalidated === true, 'setColumnFormat → _invalidateStyleCache 呼び出し');
  ok(mock._rendered === true, 'setColumnFormat → _scheduleRender 呼び出し');
}

// Test 7: 正常系B (三角測量) — 関数指定 → format 更新
{
  // Arrange
  const mock = createMock([{ field: 'price' }]);
  const customFn = (v) => `$${v}`;

  // Act
  mock.setColumnFormat('price', customFn);

  // Assert
  ok(mock._columns[0].format === customFn, 'setColumnFormat(function) → format 更新');
}

// Test 8: 正常系C — オブジェクト指定 → 各プロパティ個別更新
{
  // Arrange
  const mock = createMock([{ field: 'date' }]);

  // Act
  mock.setColumnFormat('date', { dateFormat: 'YYYY/MM/DD', numberFormat: '#,##0' });

  // Assert
  ok(mock._columns[0].dateFormat === 'YYYY/MM/DD', 'setColumnFormat(object) → dateFormat 更新');
  ok(mock._columns[0].numberFormat === '#,##0', 'setColumnFormat(object) → numberFormat 更新');
}

// Test 9: 異常系 — 存在しない列 → 例外なし
{
  // Arrange
  const mock = createMock([{ field: 'price' }]);

  // Act & Assert
  assert.doesNotThrow(() => {
    mock.setColumnFormat('nonExistent', '#,##0');
  }, 'setColumnFormat(nonExistent) → 例外なし');
  ok(true, 'setColumnFormat("nonExistent") → 例外なしで無視');
}

// Test 10: 異常系 — _columns が null 時 → 例外なし
{
  // Arrange
  const mock = createMock([]);
  mock._columns = null;

  // Act & Assert
  assert.doesNotThrow(() => {
    mock.setColumnFormat('any', '#,##0');
  }, 'setColumnFormat() with _columns=null → 例外なし');
  ok(true, 'setColumnFormat() with _columns=null → 例外なしで無視');
}

// =========================================================================
// setColumnStyle
// =========================================================================

// Test 11: 正常系A — スタイル設定
{
  // Arrange
  const mock = createMock([{ field: 'price', style: null }]);

  // Act
  mock.setColumnStyle('price', { bg: '#ff0' });

  // Assert
  ok(mock._columns[0].style !== null, 'setColumnStyle → style が null ではない');
  ok(mock._columns[0].style.bg === '#ff0', 'setColumnStyle → bg が "#ff0"');
}

// Test 12: 正常系B (三角測量) — 既存スタイルへの追加マージ
{
  // Arrange
  const mock = createMock([{ field: 'price', style: { bg: '#ff0' } }]);

  // Act
  mock.setColumnStyle('price', { bold: true });

  // Assert
  ok(mock._columns[0].style.bg === '#ff0', 'setColumnStyle(追加) → 既存 bg 保持');
  ok(mock._columns[0].style.bold === true, 'setColumnStyle(追加) → bold が追加');
}

// Test 13: 異常系 — null 指定でリセット
{
  // Arrange
  const mock = createMock([{ field: 'price', style: { bg: '#ff0' } }]);

  // Act
  mock.setColumnStyle('price', null);

  // Assert
  ok(mock._columns[0].style === null, 'setColumnStyle(null) → style が null にリセット');
}

// Test 14: 異常系 — 存在しない列 → 例外なし
{
  // Arrange
  const mock = createMock([{ field: 'price' }]);

  // Act & Assert
  assert.doesNotThrow(() => {
    mock.setColumnStyle('nonExistent', { bg: '#000' });
  }, 'setColumnStyle(nonExistent) → 例外なし');
  ok(true, 'setColumnStyle("nonExistent") → 例外なしで無視');
}

// Test 15: 副作用検証 — setColumnStyle がキャッシュ無効化とレンダーを呼ぶ
{
  // Arrange
  const mock = createMock([{ field: 'price' }]);

  // Act
  mock.setColumnStyle('price', { color: 'red' });

  // Assert
  ok(mock._invalidated === true, 'setColumnStyle → _invalidateStyleCache 呼び出し');
  ok(mock._rendered === true, 'setColumnStyle → _scheduleRender 呼び出し');
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
