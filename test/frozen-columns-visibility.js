import assert from 'node:assert';

// CanvasSheet の固定列・非表示連動ロジックのモッククラス
class DummyFrozenManager {
  constructor(columns, frozenColumns) {
    this.columns = columns;
    const f = Number(frozenColumns);
    this.frozenColumns = Number.isInteger(f) && f >= 0 ? f : 0;
  }

  getEffectiveFrozenCount() {
    if (this.frozenColumns <= 0) return 0;
    let visibleCount = 0;
    for (let colIdx = 0; colIdx < this.columns.length; colIdx++) {
      const col = this.columns[colIdx];
      if (col.visible !== false) {
        visibleCount++;
        if (visibleCount === this.frozenColumns) {
          return colIdx + 1;
        }
      }
    }
    return this.columns.length;
  }
}

// 1. Arrange & Act: 三角測量 (値A: 1, 値B: 2)
console.log('# Test 1: 全列表示時の固定列数検証 (三角測量: 1 と 2)');
const colsAllVisible = [
  { field: 'c1', visible: true },
  { field: 'c2', visible: true },
  { field: 'c3', visible: true },
];
const mgrA = new DummyFrozenManager(colsAllVisible, 1);
const mgrB = new DummyFrozenManager(colsAllVisible, 2);
assert.strictEqual(mgrA.getEffectiveFrozenCount(), 1, '有効固定数は 1');
assert.strictEqual(mgrB.getEffectiveFrozenCount(), 2, '有効固定数は 2');

// 2. Arrange & Act: 表示列基準の繰り上げ検証
console.log('# Test 2: 非表示列が含まれる場合の繰り上げ検証');
// 1列目 (index 0) が非表示、2,3列目が表示。frozenColumns: 2 の場合、表示列先頭2列(index 1, 2)を固定するため、実インデックス範囲としては 3 列分必要
const colsWithHidden = [
  { field: 'c1', visible: false },
  { field: 'c2', visible: true },
  { field: 'c3', visible: true },
  { field: 'c4', visible: true },
];
const mgrHidden = new DummyFrozenManager(colsWithHidden, 2);
// index 0(非表示), index 1(表示#1), index 2(表示#2) の計 3 列を繰り上げてカバー
assert.strictEqual(mgrHidden.getEffectiveFrozenCount(), 3, '非表示列をスキップして実インデックス範囲 3 が返されるべき');

// 3. Arrange & Act: 異常値・境界値フォールバック
console.log('# Test 3: 不正値指定時の 0 フォールバック');
const mgrInvalid1 = new DummyFrozenManager(colsAllVisible, -1);
const mgrInvalid2 = new DummyFrozenManager(colsAllVisible, 'invalid');
assert.strictEqual(mgrInvalid1.frozenColumns, 0, '負数は 0');
assert.strictEqual(mgrInvalid2.frozenColumns, 0, '非数値は 0');

console.log('ALL TESTS PASSED');
