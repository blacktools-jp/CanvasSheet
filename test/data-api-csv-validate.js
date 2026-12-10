/**
 * data-api-csv-validate.js — getCSV / validate / hasDuplicates / getKey / getKeyValues 網羅テスト
 *
 * 実際の dataApiMixin をインポートし、最小限のモックオブジェクトに適用して
 * CSV 出力・PK バリデーション・キー生成の振る舞いを検証する。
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
    _pkFields: options.pkFields || [],
    _pkFieldSet: new Set(options.pkFields || []),
    _pkOptionFields: [],
    _deletedRows: options.deletedRows || [],
    _rowState: new Map(),
    _originalKeys: new Map(),
    _uniqueCache: new Map(),
    // getCSV が依存する _formatValue のスタブ
    _formatValue(val, _col) { return val == null ? '' : String(val); },
    _invalidateStyleCache() {},
    _scheduleRender() {},
  };
  obj._rowOrder = obj._data.map((_, i) => i);
  // 実際のミックスインメソッドを合成（スタブメソッドは保持）
  for (const key of Object.keys(dataApiMixin)) {
    if (key === '_invalidateStyleCache' || key === '_scheduleRender') continue;
    if (key === '_formatValue') continue; // スタブを保持
    obj[key] = dataApiMixin[key];
  }
  return obj;
}

console.log('--- data-api-csv-validate: getCSV / validate / hasDuplicates / getKey ---');

// =========================================================================
// getCSV
// =========================================================================

// Test 1: 正常系A — 基本的な CSV 出力 (ヘッダー + データ、カンマ区切り)
{
  // Arrange
  const mock = createMock({
    columns: [
      { field: 'name', header: '名前' },
      { field: 'age', header: '年齢' },
    ],
    data: [
      { name: '太郎', age: 30 },
      { name: '花子', age: 25 },
    ],
  });

  // Act
  const csv = mock.getCSV();

  // Assert
  const lines = csv.split('\r\n');
  ok(lines.length === 3, 'getCSV() → ヘッダー1行 + データ2行 = 3行');
  ok(lines[0] === '"名前","年齢"', 'getCSV() → ヘッダー行が正しい');
  ok(lines[1] === '"太郎","30"', 'getCSV() → データ1行目が正しい');
  ok(lines[2] === '"花子","25"', 'getCSV() → データ2行目が正しい');
}

// Test 2: 正常系B (三角測量) — TSV 出力 (delimiter: '\t')
{
  // Arrange
  const mock = createMock({
    columns: [
      { field: 'a', header: 'A' },
      { field: 'b', header: 'B' },
    ],
    data: [{ a: '1', b: '2' }],
  });

  // Act
  const tsv = mock.getCSV({ delimiter: '\t' });

  // Assert
  const lines = tsv.split('\r\n');
  ok(lines[0] === '"A"\t"B"', 'getCSV(delimiter: tab) → TSV ヘッダー');
  ok(lines[1] === '"1"\t"2"', 'getCSV(delimiter: tab) → TSV データ行');
}

// Test 3: 正常系C — skipHeader: true
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'x', header: 'X' }],
    data: [{ x: 'val' }],
  });

  // Act
  const csv = mock.getCSV({ skipHeader: true });

  // Assert
  const lines = csv.split('\r\n');
  ok(lines.length === 1, 'getCSV(skipHeader:true) → データ行のみ');
  ok(lines[0] === '"val"', 'getCSV(skipHeader:true) → ヘッダーなし');
}

// Test 4: 境界値 — フィールド値にダブルクォートを含む → エスケープ
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'text', header: 'Text' }],
    data: [{ text: 'He said "hello"' }],
  });

  // Act
  const csv = mock.getCSV();

  // Assert
  const lines = csv.split('\r\n');
  ok(lines[1] === '"He said ""hello"""', 'ダブルクォートが ""（RFC4180）にエスケープされる');
}

// Test 5: 境界値 — null/undefined 値 → 空文字列として出力
{
  // Arrange
  const mock = createMock({
    columns: [
      { field: 'a', header: 'A' },
      { field: 'b', header: 'B' },
    ],
    data: [{ a: null, b: undefined }],
  });

  // Act
  const csv = mock.getCSV();

  // Assert
  const lines = csv.split('\r\n');
  ok(lines[1] === '"",""', 'null/undefined → 空文字列 ""');
}

// =========================================================================
// validate
// =========================================================================

// Test 6: 正常系A — PK 未設定 → 空配列
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [{ id: 1 }],
    pkFields: [],
  });

  // Act
  const errors = mock.validate();

  // Assert
  ok(errors.length === 0, 'validate() PK未設定 → 空配列');
}

// Test 7: 正常系B (三角測量) — PK 設定済み・重複なし → 空配列
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [{ id: 'A' }, { id: 'B' }],
    pkFields: ['id'],
  });

  // Act
  const errors = mock.validate();

  // Assert
  ok(errors.length === 0, 'validate() 重複なし → 空配列');
}

// Test 8: 異常系 — PK 空値行 → pk-empty エラー
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [{ id: '' }, { id: 'B' }],
    pkFields: ['id'],
  });

  // Act
  const errors = mock.validate();

  // Assert
  ok(errors.length > 0, 'validate() PK空値 → エラーあり');
  ok(errors[0].type === 'pk-empty', 'validate() PK空値 → type="pk-empty"');
  ok(errors[0].message.includes('空'), 'validate() PK空値 → メッセージに「空」を含む');
}

// Test 9: 異常系 — PK 重複 → duplicate エラー (最初と2番目の両方にエラー報告)
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [{ id: 'X' }, { id: 'X' }],
    pkFields: ['id'],
  });

  // Act
  const errors = mock.validate();

  // Assert
  ok(errors.length >= 2, 'validate() PK重複 → 2件以上のエラー');
  ok(errors.every(e => e.type === 'duplicate'), 'validate() PK重複 → 全て type="duplicate"');
  ok(errors.some(e => e.viewRow === 0), 'validate() → 最初の行にもエラー報告');
  ok(errors.some(e => e.viewRow === 1), 'validate() → 2番目の行にもエラー報告');
}

// =========================================================================
// hasDuplicates
// =========================================================================

// Test 10: 正常系A — PK 未設定 → false
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [{ id: 1 }],
    pkFields: [],
  });

  // Act
  const result = mock.hasDuplicates();

  // Assert
  ok(result === false, 'hasDuplicates() PK未設定 → false');
}

// Test 11: 正常系B (三角測量) — 重複なし → false
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
    pkFields: ['id'],
  });

  // Act
  const result = mock.hasDuplicates();

  // Assert
  ok(result === false, 'hasDuplicates() 重複なし → false');
}

// Test 12: 異常系 — 重複あり → true
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [{ id: 'A' }, { id: 'A' }],
    pkFields: ['id'],
  });

  // Act
  const result = mock.hasDuplicates();

  // Assert
  ok(result === true, 'hasDuplicates() 重複あり → true');
}

// Test 13: 境界値 — PK値が空の行はスキップして重複判定しない
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [{ id: '' }, { id: '' }],
    pkFields: ['id'],
  });

  // Act
  const result = mock.hasDuplicates();

  // Assert
  ok(result === false, 'hasDuplicates() 空値行はスキップ → false');
}

// =========================================================================
// getKey / getKeyValues
// =========================================================================

// Test 14: 正常系A — getKey(row) → PK 値をエスケープ付きで連結
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'a' }, { field: 'b' }],
    data: [],
    pkFields: ['a', 'b'],
  });

  // Act
  const key = mock.getKey({ a: '1', b: '2' });

  // Assert
  ok(typeof key === 'string', 'getKey() → 文字列');
  ok(key.includes('1'), 'getKey() → 値 "1" を含む');
  ok(key.includes('2'), 'getKey() → 値 "2" を含む');
}

// Test 15: 境界値 — PK 値に区切り文字 "|" を含む → エスケープされて衝突しない
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [],
    pkFields: ['id'],
  });

  // Act
  const key1 = mock.getKey({ id: 'a|b' });
  const key2 = mock.getKey({ id: 'a' });

  // Assert
  ok(key1 !== key2, 'getKey() → "|" を含む値と含まない値は異なるキーになる');
}

// Test 16: 異常系 — getKey(null) → null
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [],
    pkFields: ['id'],
  });

  // Act
  const key = mock.getKey(null);

  // Assert
  ok(key === null, 'getKey(null) → null');
}

// Test 17: 異常系 — PK 未設定時 getKey(row) → null
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'id' }],
    data: [],
    pkFields: [],
  });

  // Act
  const key = mock.getKey({ id: '1' });

  // Assert
  ok(key === null, 'getKey() PK未設定 → null');
}

// Test 18: 正常系 — getKeyValues(row) → [{field, value}] 配列
{
  // Arrange
  const mock = createMock({
    columns: [{ field: 'a' }, { field: 'b' }],
    data: [],
    pkFields: ['a', 'b'],
  });

  // Act
  const kv = mock.getKeyValues({ a: '10', b: '20' });

  // Assert
  ok(Array.isArray(kv), 'getKeyValues() → 配列');
  ok(kv.length === 2, 'getKeyValues() → PK 数分の要素');
  ok(kv[0].field === 'a' && kv[0].value === '10', 'getKeyValues()[0] → { field:"a", value:"10" }');
  ok(kv[1].field === 'b' && kv[1].value === '20', 'getKeyValues()[1] → { field:"b", value:"20" }');
}

// Test 19: 異常系 — getKeyValues(null) → 空配列
{
  // Arrange
  const mock = createMock({ pkFields: ['id'] });

  // Act
  const kv = mock.getKeyValues(null);

  // Assert
  ok(Array.isArray(kv) && kv.length === 0, 'getKeyValues(null) → 空配列');
}

// =========================================================================
// hasChanges
// =========================================================================

// Test 20: 正常系A — 変更なし → false
{
  // Arrange
  const mock = createMock({ data: [{ id: 1 }] });

  // Act
  const result = mock.hasChanges();

  // Assert
  ok(result === false, 'hasChanges() 変更なし → false');
}

// Test 21: 正常系B (三角測量) — rowState あり → true
{
  // Arrange
  const mock = createMock({ data: [{ id: 1 }] });
  mock._rowState.set(0, 'modified');

  // Act
  const result = mock.hasChanges();

  // Assert
  ok(result === true, 'hasChanges() rowState あり → true');
}

// Test 22: 正常系C — deletedRows あり → true
{
  // Arrange
  const mock = createMock({ data: [{ id: 1 }] });
  mock._deletedRows.push({ id: 99 });

  // Act
  const result = mock.hasChanges();

  // Assert
  ok(result === true, 'hasChanges() deletedRows あり → true');
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
