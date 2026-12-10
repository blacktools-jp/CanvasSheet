import assert from 'node:assert';

// ボタン/リンクセルの動作検証用ダミークラス（未実装状態のシミュレーション）
class DummyActionCellSheet {
  constructor(columns, data) {
    this.columns = columns;
    this.data = data;
    this._edit = null;
  }

  clickCell(rowIndex, colIndex) {
    const col = this.columns[colIndex];
    if (col.type === 'button' || col.type === 'link') {
      if (typeof col.onClick === 'function') {
        const row = this.data[rowIndex];
        col.onClick(row, col.field, rowIndex);
      }
      return;
    }
    this._edit = { rowIndex, colIndex };
  }

  getLabel(rowIndex, colIndex) {
    const col = this.columns[colIndex];
    const row = this.data[rowIndex];
    if (typeof col.buttonLabel === 'function') {
      return col.buttonLabel(row, rowIndex);
    }
    return col.buttonLabel || row[col.field];
  }
}

// Arrange: テストデータ
const testData = [
  { id: 1, name: 'Item A', status: 'OK' },
  { id: 2, name: 'Item B', status: 'NG' },
];

let clickCountA = 0;
let clickCountB = 0;
let lastClickedRow = null;

const columns = [
  { field: 'id', header: 'ID' },
  {
    field: 'btn',
    header: '操作ボタン',
    type: 'button',
    buttonLabel: '詳細',
    onClick: (row, field, viewIdx) => {
      clickCountA++;
      lastClickedRow = row;
    },
  },
  {
    field: 'link',
    header: '操作リンク',
    type: 'link',
    buttonLabel: (row) => (row.status === 'OK' ? '完了' : '保留'),
    onClick: (row, field, viewIdx) => {
      clickCountB++;
    },
  },
];

// 1. Arrange & Act: 正常系（三角測量: button型 と link型 のクリック検証）
console.log('# Test 1: button型と link型の onClick 発火検証 (三角測量)');
const sheet = new DummyActionCellSheet(columns, testData);

// Act: button セル (col 1) クリック
sheet.clickCell(0, 1);
// Act: link セル (col 2) クリック
sheet.clickCell(1, 2);

// Assert: 未実装のため clickCountA と clickCountB は 0 のまま失敗する
assert.strictEqual(clickCountA, 1, 'button セルの onClick が 1 回呼ばれるべき');
assert.strictEqual(clickCountB, 1, 'link セルの onClick が 1 回呼ばれるべき');

// 2. Arrange & Act: 動的ラベル判定検証
console.log('# Test 2: 固定ラベルと動的関数ラベルの描画ラベル検証');
assert.strictEqual(sheet.getLabel(0, 1), '詳細', '固定ラベル "詳細"');
assert.strictEqual(sheet.getLabel(0, 2), '完了', '動的関数ラベル "完了" (status: OK)');
assert.strictEqual(sheet.getLabel(1, 2), '保留', '動的関数ラベル "保留" (status: NG)');

// 3. Arrange & Act: 編集ガード検証
console.log('# Test 3: ボタン/リンクセルクリック時に編集モードが起動しないこと');
sheet.clickCell(0, 1);
assert.strictEqual(sheet._edit, null, '編集モード (_edit) は null のままであるべき');

console.log('ALL TESTS PASSED');
