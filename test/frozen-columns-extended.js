/**
 * frozen-columns-extended.js — _getEffectiveFrozenCount 追加境界値テスト
 *
 * CanvasSheet.js の _getEffectiveFrozenCount() ロジックを、
 * 同一アルゴリズムのダミークラスで再現し、追加の境界値ケースを網羅的に検証する。
 * (DOM 依存なし — CanvasSheet コンストラクタの frozenColumns 初期化ロジック含む)
 */
import assert from 'node:assert';

let passed = 0;
let failed = 0;
const ok = (cond, msg) => {
  if (cond) { passed++; console.log(`ok  : ${msg}`); }
  else { failed++; console.error(`FAIL: ${msg}`); }
};

/**
 * CanvasSheet の frozenColumns 初期化 + _getEffectiveFrozenCount() を再現するダミー。
 * 実コード (CanvasSheet.js L98-100, L534-547) と同一アルゴリズム。
 */
class DummyFrozenGrid {
  constructor(columns, frozenColumns) {
    this._columns = columns;
    const fc = Number(frozenColumns);
    this._frozenColumns = (Number.isInteger(fc) && fc >= 0) ? fc : 0;
  }

  _getEffectiveFrozenCount() {
    if (this._frozenColumns <= 0) return 0;
    let visibleCount = 0;
    for (let colIdx = 0; colIdx < this._columns.length; colIdx++) {
      const col = this._columns[colIdx];
      if (col.visible !== false) {
        visibleCount++;
        if (visibleCount === this._frozenColumns) {
          return colIdx + 1;
        }
      }
    }
    return this._columns.length;
  }
}

console.log('--- frozen-columns-extended: _getEffectiveFrozenCount 追加境界値テスト ---');

// Test 1: 境界値 — frozenColumns = 0 → 0
{
  // Arrange
  const grid = new DummyFrozenGrid(
    [{ field: 'a', visible: true }, { field: 'b', visible: true }],
    0
  );

  // Act
  const result = grid._getEffectiveFrozenCount();

  // Assert
  ok(result === 0, 'frozenColumns=0 → 0');
}

// Test 2: 境界値 — frozenColumns が列数を超過 → columns.length が返る
{
  // Arrange
  const cols = [
    { field: 'a', visible: true },
    { field: 'b', visible: true },
  ];
  const grid = new DummyFrozenGrid(cols, 10);

  // Act
  const result = grid._getEffectiveFrozenCount();

  // Assert
  ok(result === cols.length, 'frozenColumns=10 (列数2) → columns.length=2 (フロア)');
}

// Test 3: 境界値 — 全列が visible: false → columns.length が返る
{
  // Arrange
  const cols = [
    { field: 'a', visible: false },
    { field: 'b', visible: false },
    { field: 'c', visible: false },
  ];
  const grid = new DummyFrozenGrid(cols, 2);

  // Act
  const result = grid._getEffectiveFrozenCount();

  // Assert
  ok(result === cols.length, '全列非表示 → columns.length=3');
}

// Test 4: 正常系 (三角測量) — 非表示列が中間にある場合
{
  // Arrange: [visible, hidden, visible, visible]
  const cols = [
    { field: 'a', visible: true },
    { field: 'b', visible: false },
    { field: 'c', visible: true },
    { field: 'd', visible: true },
  ];
  const grid = new DummyFrozenGrid(cols, 2);

  // Act
  const result = grid._getEffectiveFrozenCount();

  // Assert
  // 表示列: a(idx=0, #1), c(idx=2, #2) → 2番目の表示列はindex=2 → return 2+1=3
  ok(result === 3, '中間非表示列あり frozenColumns=2 → 実インデックス範囲 3');
}

// Test 5: 正常系 (三角測量) — 非表示列が先頭にある場合
{
  // Arrange: [hidden, hidden, visible, visible, visible]
  const cols = [
    { field: 'a', visible: false },
    { field: 'b', visible: false },
    { field: 'c', visible: true },
    { field: 'd', visible: true },
    { field: 'e', visible: true },
  ];
  const grid = new DummyFrozenGrid(cols, 3);

  // Act
  const result = grid._getEffectiveFrozenCount();

  // Assert
  // 表示列: c(idx=2, #1), d(idx=3, #2), e(idx=4, #3) → return 4+1=5
  ok(result === 5, '先頭2列非表示 frozenColumns=3 → 実インデックス範囲 5');
}

// Test 6: 境界値 — NaN → frozenColumns = 0 にフォールバック
{
  // Arrange
  const grid = new DummyFrozenGrid([{ field: 'a', visible: true }], NaN);

  // Act & Assert
  ok(grid._frozenColumns === 0, 'NaN → _frozenColumns = 0');
  ok(grid._getEffectiveFrozenCount() === 0, 'NaN → _getEffectiveFrozenCount() = 0');
}

// Test 7: 境界値 — undefined → frozenColumns = 0 にフォールバック
{
  // Arrange
  const grid = new DummyFrozenGrid([{ field: 'a', visible: true }], undefined);

  // Act & Assert
  ok(grid._frozenColumns === 0, 'undefined → _frozenColumns = 0');
  ok(grid._getEffectiveFrozenCount() === 0, 'undefined → _getEffectiveFrozenCount() = 0');
}

// Test 8: 境界値 — 負数 → frozenColumns = 0 にフォールバック
{
  // Arrange
  const grid = new DummyFrozenGrid([{ field: 'a', visible: true }], -5);

  // Act & Assert
  ok(grid._frozenColumns === 0, '-5 → _frozenColumns = 0');
  ok(grid._getEffectiveFrozenCount() === 0, '-5 → _getEffectiveFrozenCount() = 0');
}

// Test 9: 境界値 — 小数 → frozenColumns = 0 にフォールバック (Number.isInteger)
{
  // Arrange
  const grid = new DummyFrozenGrid([{ field: 'a', visible: true }], 1.5);

  // Act & Assert
  ok(grid._frozenColumns === 0, '1.5 → _frozenColumns = 0 (isInteger)');
}

// Test 10: 境界値 — frozenColumns = 1, 列が1つ → 1
{
  // Arrange
  const grid = new DummyFrozenGrid([{ field: 'a', visible: true }], 1);

  // Act
  const result = grid._getEffectiveFrozenCount();

  // Assert
  ok(result === 1, 'frozenColumns=1 列数1 → 1');
}

// Test 11: 正常系 — visible プロパティ未指定の列は表示扱い
{
  // Arrange: visible プロパティなし → visible !== false → 表示列
  const cols = [
    { field: 'a' },
    { field: 'b' },
  ];
  const grid = new DummyFrozenGrid(cols, 1);

  // Act
  const result = grid._getEffectiveFrozenCount();

  // Assert
  ok(result === 1, 'visible 未指定の列は表示扱い → frozenColumns=1 → 1');
}

// Test 12: 境界値 — 空の列配列
{
  // Arrange
  const grid = new DummyFrozenGrid([], 2);

  // Act
  const result = grid._getEffectiveFrozenCount();

  // Assert
  ok(result === 0, '空の列配列 → 0');
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
