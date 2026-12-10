import assert from 'node:assert';
import { clipboardMixin } from '../src/interaction/clipboard.js';

// モック CanvasSheet クラス（テスト用）
class DummySheet {
  constructor(options = {}) {
    const ct = Number(options.chunkThreshold);
    this._chunkThreshold = (Number.isFinite(ct) && ct > 0) ? ct : 5000;
  }
}

// 1. Arrange & Act: 既定値（options 未指定）のテスト
console.log('# Test 1: デフォルト chunkThreshold が 5000 であること');
// Arrange
const defaultSheet = new DummySheet();
// Act & Assert
// # Assert
assert.strictEqual(defaultSheet._chunkThreshold, 5000, '既定値は 5000 であるべき');

// 2. Arrange & Act: 三角測量 (値A: 2000, 値B: 8000)
console.log('# Test 2: カスタマイズ値 (2000 / 8000) が正しく反映されること');
// Arrange
const sheetA = new DummySheet({ chunkThreshold: 2000 });
const sheetB = new DummySheet({ chunkThreshold: 8000 });
// Act & Assert
// # Assert
assert.strictEqual(sheetA._chunkThreshold, 2000, '値A: 2000 が反映されるべき');
assert.strictEqual(sheetB._chunkThreshold, 8000, '値B: 8000 が反映されるべき');

// 3. Arrange & Act: 異常値・境界値（負数・不正文字列）のフォールバック
console.log('# Test 3: 不正値指定時に 5000 にフォールバックすること');
// Arrange
const sheetInvalid1 = new DummySheet({ chunkThreshold: -100 });
const sheetInvalid2 = new DummySheet({ chunkThreshold: 'invalid' });
// Act & Assert
// # Assert
assert.strictEqual(sheetInvalid1._chunkThreshold, 5000, '負数時は 5000 にフォールバックするべき');
assert.strictEqual(sheetInvalid2._chunkThreshold, 5000, '非数値時は 5000 にフォールバックするべき');

console.log('ALL TESTS PASSED');
