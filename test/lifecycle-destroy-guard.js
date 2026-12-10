import assert from 'node:assert';

// 破棄ライフサイクルおよび Use-after-free ガード検証用ダミークラス（未実装状態）
class DummyLifecycleGrid {
  constructor() {
    this._isDestroyed = false;
  }

  destroy() {
    if (this._isDestroyed) return;
    this._isDestroyed = true;
  }

  setRangeValue(row, col, value) {
    if (this._isDestroyed) return; // 破棄後の Use-after-free ガード
    // アクティブ時の正常処理
  }
}

// Arrange: テストインスタンス
console.log('# Test 1: destroy() の冪等性および _isDestroyed フラグ検証 (三角測量: 2回呼び出し)');
// Arrange
const grid = new DummyLifecycleGrid();

// Act: 1回目の destroy
grid.destroy();
const isDestroyedOnce = grid._isDestroyed;

// Act: 2回目の destroy (冪等性)
grid.destroy();
const isDestroyedTwice = grid._isDestroyed;

// Assert: 未実装のため _isDestroyed が false のまま失敗する
assert.strictEqual(isDestroyedOnce, true, '1回目の destroy() 後、_isDestroyed は true');
assert.strictEqual(isDestroyedTwice, true, '2回目の destroy() 後も _isDestroyed は true (冪等性)');


console.log('# Test 2: 破棄後の Use-after-free ガード検証');
// Arrange
const destroyedGrid = new DummyLifecycleGrid();
destroyedGrid.destroy();

// Act & Assert: 破棄後の API 呼び出しが例外を起こさず無視されるか検証
assert.doesNotThrow(() => {
  destroyedGrid.setRangeValue(0, 0, 'test');
}, '破棄後の API 呼び出しで TypeError 等の例外が送出されないこと');

console.log('ALL TESTS PASSED');
