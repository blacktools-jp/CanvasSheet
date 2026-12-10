import assert from 'node:assert';

// 選択統計計算および Autocomplete ガードのダミークラス（未実装状態）
class DummyGridStatsAndEditor {
  static calculateSelectionStats(cells) {
    let count = 0;
    let sum = 0;
    let numCount = 0;
    for (const v of cells) {
      if (v !== null && v !== undefined && v !== '') {
        count++;
      }
      if (typeof v === 'number' && Number.isFinite(v)) {
        sum += v;
        numCount++;
      }
    }
    return {
      count,
      sum: numCount > 0 ? sum : null,
      average: numCount > 0 ? sum / numCount : null,
    };
  }

  static validateAutocompleteValue(inputValue, options, allowCustom) {
    const match = options.find((opt) => opt.value === inputValue || opt.label === inputValue);
    if (match) return match.value;
    return allowCustom ? inputValue : null;
  }
}

// ==========================================
// 1. 選択統計ステータスバー (calculateSelectionStats) のテスト
// ==========================================

console.log('# Test 1: 選択統計集計の三角測量検証 (ケース A と ケース B)');
// Arrange (ケース A: 全数値)
const cellsA = [10, 20, 30];
// Act
const statsA = DummyGridStatsAndEditor.calculateSelectionStats(cellsA);
// Assert
assert.strictEqual(statsA.count, 3, 'ケースA count');
assert.strictEqual(statsA.sum, 60, 'ケースA sum');
assert.strictEqual(statsA.average, 20, 'ケースA average');

// Arrange (ケース B: 数値・文字列・null 混合)
const cellsB = [5, 15, 'ABC', null];
// Act
const statsB = DummyGridStatsAndEditor.calculateSelectionStats(cellsB);
// Assert
assert.strictEqual(statsB.count, 3, 'ケースB count (null除く)');
assert.strictEqual(statsB.sum, 20, 'ケースB sum (数値のみ)');
assert.strictEqual(statsB.average, 10, 'ケースB average');

console.log('# Test 2: 数値セルなしの場合のゼロ除算・NaN ガード検証');
// Arrange
const cellsNoNumber = ['Text1', 'Text2', null];
// Act
const statsNoNum = DummyGridStatsAndEditor.calculateSelectionStats(cellsNoNumber);
// Assert
assert.strictEqual(statsNoNum.count, 2, 'count は 2');
assert.strictEqual(statsNoNum.sum, null, '数値セルなしで sum は null');
assert.strictEqual(statsNoNum.average, null, '数値セルなしで average は null');

console.log('# Test 3: 数値 0 および負数の集計検証');
// Arrange
const cellsZeroNeg = [0, -10, 10];
// Act
const statsZeroNeg = DummyGridStatsAndEditor.calculateSelectionStats(cellsZeroNeg);
// Assert
assert.strictEqual(statsZeroNeg.count, 3, 'count は 3');
assert.strictEqual(statsZeroNeg.sum, 0, 'sum は 0');
assert.strictEqual(statsZeroNeg.average, 0, 'average は 0');


// ==========================================
// 2. Autocomplete セルエディター (allowCustom) のテスト
// ==========================================

console.log('# Test 4: Autocomplete allowCustom: false 時の候補外入力物理ガード検証');
// Arrange
const options = [
  { value: 'JP', label: '日本' },
  { value: 'US', label: 'アメリカ' },
];

// Act & Assert (候補と一致する場合)
const validRes = DummyGridStatsAndEditor.validateAutocompleteValue('JP', options, false);
assert.strictEqual(validRes, 'JP', '候補内の入力 "JP" は通過');

// Act & Assert (候補と不一致、allowCustom: false)
const invalidRes = DummyGridStatsAndEditor.validateAutocompleteValue('UK', options, false);
assert.strictEqual(invalidRes, null, 'allowCustom: false 時、候補外の "UK" は拒否 (null)');

// Act & Assert (候補と不一致、allowCustom: true)
const customRes = DummyGridStatsAndEditor.validateAutocompleteValue('UK', options, true);
assert.strictEqual(customRes, 'UK', 'allowCustom: true 時、候補外の "UK" も通過');

console.log('ALL TESTS PASSED');
