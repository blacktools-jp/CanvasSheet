/**
 * filter-sort-logic.js — _evalCondition / _filterKey / _compareValues 網羅テスト
 *
 * 実際の filterSortMixin をインポートし、最小限のモックオブジェクトに適用して
 * フィルタ条件評価・キー変換・値比較の純粋ロジックを検証する。
 */
import assert from 'node:assert';
import { filterSortMixin } from '../src/core/filter-sort.js';

let passed = 0;
let failed = 0;
const ok = (cond, msg) => {
  if (cond) { passed++; console.log(`ok  : ${msg}`); }
  else { failed++; console.error(`FAIL: ${msg}`); }
};

/** filterSortMixin メソッドを持つ最小限のモックオブジェクト */
function createMock() {
  const obj = {};
  Object.assign(obj, filterSortMixin);
  return obj;
}

console.log('--- filter-sort-logic: _evalCondition / _filterKey / _compareValues ---');

// =========================================================================
// _evalCondition — テキスト系
// =========================================================================

// Test 1: 正常系A — text-contains 一致
{
  // Arrange
  const mock = createMock();
  const cond = { type: 'text-contains', value: 'hello', value2: null };

  // Act
  const result = mock._evalCondition(cond, 'say hello world');

  // Assert
  ok(result === true, 'text-contains "hello" in "say hello world" → true');
}

// Test 2: 正常系B (三角測量) — text-contains 不一致
{
  // Arrange
  const mock = createMock();
  const cond = { type: 'text-contains', value: 'xyz', value2: null };

  // Act
  const result = mock._evalCondition(cond, 'hello');

  // Assert
  ok(result === false, 'text-contains "xyz" in "hello" → false');
}

// Test 3: text-starts — 前方一致
{
  // Arrange
  const mock = createMock();

  // Act
  const r1 = mock._evalCondition({ type: 'text-starts', value: 'hel', value2: null }, 'Hello');
  const r2 = mock._evalCondition({ type: 'text-starts', value: 'xyz', value2: null }, 'Hello');

  // Assert
  ok(r1 === true, 'text-starts "hel" in "Hello" → true (大小文字無視)');
  ok(r2 === false, 'text-starts "xyz" in "Hello" → false');
}

// Test 4: text-ends — 後方一致
{
  // Arrange
  const mock = createMock();

  // Act
  const r1 = mock._evalCondition({ type: 'text-ends', value: 'llo', value2: null }, 'Hello');
  const r2 = mock._evalCondition({ type: 'text-ends', value: 'xyz', value2: null }, 'Hello');

  // Assert
  ok(r1 === true, 'text-ends "llo" in "Hello" → true');
  ok(r2 === false, 'text-ends "xyz" in "Hello" → false');
}

// Test 5: text-equals — 完全一致 (大小文字無視)
{
  // Arrange
  const mock = createMock();

  // Act
  const r1 = mock._evalCondition({ type: 'text-equals', value: 'hello', value2: null }, 'HELLO');
  const r2 = mock._evalCondition({ type: 'text-equals', value: 'hello', value2: null }, 'world');

  // Assert
  ok(r1 === true, 'text-equals "hello" vs "HELLO" → true (case-insensitive)');
  ok(r2 === false, 'text-equals "hello" vs "world" → false');
}

// Test 6: text-contains — 値が null → 空文字列として扱う
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._evalCondition({ type: 'text-contains', value: '', value2: null }, null);

  // Assert
  ok(result === true, 'text-contains "" in null → true (null は空文字列扱い)');
}

// =========================================================================
// _evalCondition — 数値系
// =========================================================================

// Test 7: 正常系A — num-eq 一致
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._evalCondition({ type: 'num-eq', value: 42, value2: null }, 42);

  // Assert
  ok(result === true, 'num-eq 42 == 42 → true');
}

// Test 8: 正常系B (三角測量) — num-neq 不一致
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._evalCondition({ type: 'num-neq', value: 42, value2: null }, 99);

  // Assert
  ok(result === true, 'num-neq 99 != 42 → true');
}

// Test 9: num-lt / num-lte / num-gt / num-gte
{
  // Arrange
  const mock = createMock();

  // Act & Assert
  ok(mock._evalCondition({ type: 'num-lt', value: 10, value2: null }, 5) === true, 'num-lt 5 < 10 → true');
  ok(mock._evalCondition({ type: 'num-lt', value: 10, value2: null }, 10) === false, 'num-lt 10 < 10 → false');
  ok(mock._evalCondition({ type: 'num-lte', value: 10, value2: null }, 10) === true, 'num-lte 10 <= 10 → true');
  ok(mock._evalCondition({ type: 'num-gt', value: 10, value2: null }, 15) === true, 'num-gt 15 > 10 → true');
  ok(mock._evalCondition({ type: 'num-gt', value: 10, value2: null }, 10) === false, 'num-gt 10 > 10 → false');
  ok(mock._evalCondition({ type: 'num-gte', value: 10, value2: null }, 10) === true, 'num-gte 10 >= 10 → true');
}

// Test 10: num-between — 範囲内・範囲外
{
  // Arrange
  const mock = createMock();

  // Act & Assert
  ok(mock._evalCondition({ type: 'num-between', value: 1, value2: 10 }, 5) === true, 'num-between 5 in [1,10] → true');
  ok(mock._evalCondition({ type: 'num-between', value: 1, value2: 10 }, 1) === true, 'num-between 1 in [1,10] → true (境界)');
  ok(mock._evalCondition({ type: 'num-between', value: 1, value2: 10 }, 10) === true, 'num-between 10 in [1,10] → true (境界)');
  ok(mock._evalCondition({ type: 'num-between', value: 1, value2: 10 }, 11) === false, 'num-between 11 in [1,10] → false');
}

// Test 11: 境界値 — num-between value/value2 反転 → lo/hi 自動正規化
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._evalCondition({ type: 'num-between', value: 10, value2: 1 }, 5);

  // Assert
  ok(result === true, 'num-between reversed (10, 1) → lo=1, hi=10 に自動正規化 → 5 in range → true');
}

// Test 12: 異常系 — num-* に非数値 → false
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._evalCondition({ type: 'num-eq', value: 42, value2: null }, 'not-a-number');

  // Assert
  ok(result === false, 'num-eq に非数値 "not-a-number" → false');
}

// Test 13: 境界値 — 条件値が空 (value == null) → 全通過 true
{
  // Arrange
  const mock = createMock();

  // Act
  const r1 = mock._evalCondition({ type: 'text-contains', value: null, value2: null }, 'anything');
  const r2 = mock._evalCondition({ type: 'text-contains', value: '', value2: null }, 'anything');
  const r3 = mock._evalCondition({ type: 'num-eq', value: null, value2: null }, 42);

  // Assert
  ok(r1 === true, '条件値 null → 全通過 true');
  ok(r2 === true, '条件値 "" → 全通過 true');
  ok(r3 === true, 'num-eq 条件値 null → 全通過 true');
}

// =========================================================================
// _filterKey
// =========================================================================

// Test 14: 正常系A — null → 空文字列
{
  // Arrange
  const mock = createMock();

  // Act
  const key = mock._filterKey(null);

  // Assert
  ok(key === '', '_filterKey(null) → ""');
}

// Test 15: 正常系B (三角測量) — 文字列 → そのまま
{
  // Arrange
  const mock = createMock();

  // Act
  const key = mock._filterKey('hello');

  // Assert
  ok(key === 'hello', '_filterKey("hello") → "hello"');
}

// Test 16: 境界値 — 空文字列 → 空文字列
{
  // Arrange
  const mock = createMock();

  // Act
  const key = mock._filterKey('');

  // Assert
  ok(key === '', '_filterKey("") → ""');
}

// Test 17: 正常系 — Date → ISO文字列
{
  // Arrange
  const mock = createMock();
  const d = new Date('2026-01-15T00:00:00.000Z');

  // Act
  const key = mock._filterKey(d);

  // Assert
  ok(key === d.toISOString(), '_filterKey(Date) → ISO文字列');
}

// Test 18: 正常系 — 数値 → 文字列変換
{
  // Arrange
  const mock = createMock();

  // Act
  const key = mock._filterKey(42);

  // Assert
  ok(key === '42', '_filterKey(42) → "42"');
}

// =========================================================================
// _compareValues
// =========================================================================

// Test 19: 正常系A — 数値比較 (1, 2) → 負数
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._compareValues(1, 2);

  // Assert
  ok(result < 0, '_compareValues(1, 2) → 負数');
}

// Test 20: 正常系B (三角測量) — 数値比較 (2, 1) → 正数
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._compareValues(2, 1);

  // Assert
  ok(result > 0, '_compareValues(2, 1) → 正数');
}

// Test 21: 正常系 — 数値比較 (3, 3) → 0
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._compareValues(3, 3);

  // Assert
  ok(result === 0, '_compareValues(3, 3) → 0');
}

// Test 22: 境界値 — null, null → 0
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._compareValues(null, null);

  // Assert
  ok(result === 0, '_compareValues(null, null) → 0');
}

// Test 23: 境界値 — null, 'a' → -1
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._compareValues(null, 'a');

  // Assert
  ok(result === -1, '_compareValues(null, "a") → -1');
}

// Test 24: 境界値 — 'a', null → 1
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._compareValues('a', null);

  // Assert
  ok(result === 1, '_compareValues("a", null) → 1');
}

// Test 25: 正常系 — Date 比較
{
  // Arrange
  const mock = createMock();
  const d1 = new Date('2026-01-01');
  const d2 = new Date('2026-12-31');

  // Act
  const result = mock._compareValues(d1, d2);

  // Assert
  ok(result < 0, '_compareValues(2026-01-01, 2026-12-31) → 負数');
}

// Test 26: 正常系 — 文字列の自然順ソート (Intl.Collator)
{
  // Arrange
  const mock = createMock();

  // Act
  const r1 = mock._compareValues('apple', 'banana');
  const r2 = mock._compareValues('banana', 'apple');

  // Assert
  ok(r1 < 0, '_compareValues("apple", "banana") → 負数');
  ok(r2 > 0, '_compareValues("banana", "apple") → 正数');
}

// Test 27: 境界値 — undefined, undefined → 0 (== null)
{
  // Arrange
  const mock = createMock();

  // Act
  const result = mock._compareValues(undefined, undefined);

  // Assert
  ok(result === 0, '_compareValues(undefined, undefined) → 0');
}

// Test 28: _applySort() with compiled condition filters & multi-column sort stability
{
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const yesterday = new Date(today.getTime() - 86400000);
  const mock = createMock();
  mock._columns = [
    { field: 'name' },
    { field: 'score', type: 'number' },
    { field: 'dt', type: 'date' },
  ];
  mock._data = [
    { name: 'B', score: 20, dt: today },
    { name: 'A', score: 20, dt: today },
    { name: 'C', score: 10, dt: yesterday },
    { name: 'D', score: 30, dt: today },
  ];
  mock._rowOrder = [0, 1, 2, 3];
  mock._filteringMode = 'api';
  mock._filters = new Map([
    [1, { condition: { type: 'num-gte', value: 20 } }],
    [2, { condition: { type: 'date-today' } }],
  ]);
  mock._sort = [
    { col: 1, dir: 'asc' },
    { col: 0, dir: 'asc' },
  ];
  mock._rebuildRowOrderMap = () => {};

  mock._applySort();
  ok(
    mock._rowOrder.length === 3 &&
    mock._rowOrder[0] === 1 &&
    mock._rowOrder[1] === 0 &&
    mock._rowOrder[2] === 3,
    '_applySort() with compiled num/date filters & multi-column sort produces [1, 0, 3]'
  );
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
