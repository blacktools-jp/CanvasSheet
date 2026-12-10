// Unit test for HashSyncAdapter
// Run with: node test/hash-sync.js

import { computeHash, diffRows, HashSyncAdapter } from '../src/core/hash-sync-adapter.js';

let passes = 0;
let failures = 0;

function assert(cond, msg) {
  if (cond) {
    passes++;
    console.log(`  ok   : ${msg}`);
  } else {
    failures++;
    console.error(`  FAIL : ${msg}`);
  }
}

function assertThrows(fn, msg) {
  try {
    fn();
    failures++;
    console.error(`  FAIL : ${msg} (expected exception but none thrown)`);
  } catch (err) {
    passes++;
    console.log(`  ok   : ${msg}`);
  }
}

console.log('=== Testing HashSyncAdapter ===\n');

// -------------------------------------------------------------
// 1. Triangulation (三角測量): 正常系ハッシュ計算とプロパティ順序非依存性
// -------------------------------------------------------------
console.log('# 1. Triangulation: Hash calculation & property order independence');
const hashA1 = computeHash({ id: '101', name: 'PartA', qty: '10' });
const hashA2 = computeHash({ id: '101', name: 'PartA', qty: '20' });
assert(typeof hashA1 === 'string' && hashA1.length >= 8, 'Hash A1 should return string >= 8 chars');
assert(hashA1 !== hashA2, 'Triangulation Value A: Different quantities must yield different hashes');

// プロパティ順序が変わっても同一ハッシュが得られることを検証 (指摘1対応)
const hashOrder1 = computeHash({ a: '1', b: '2', c: '3' });
const hashOrder2 = computeHash({ c: '3', a: '1', b: '2' });
assert(hashOrder1 === hashOrder2, 'Property order must not affect hash calculation');

const hashB1 = computeHash({ id: '202', code: 'X-99', status: 'Active' });
const hashB2 = computeHash({ id: '202', code: 'X-99', status: 'Inactive' });
assert(hashB1 !== hashB2, 'Triangulation Value B: Different status must yield different hashes');

// -------------------------------------------------------------
// 2. diffRows 正常系 (三角測量)
// -------------------------------------------------------------
console.log('\n# 2. Triangulation: diffRows detection');
const localHashes = new Map([
  ['101', hashA1],
  ['202', hashB1]
]);

const incomingRows = [
  { id: '101', name: 'PartA', qty: '20' }, // 変更あり (Value A)
  { id: '202', code: 'X-99', status: 'Active' }, // 変更なし
  { id: '303', name: 'NewItem', qty: '5' } // 新規追加 (Value B)
];

const resultDiff = diffRows({
  incomingRows,
  localRowHashMap: localHashes,
  pendingEdits: new Map(),
  keyField: 'id',
  mode: 'smart'
});

assert(resultDiff.mergedRows.length === 3, 'Merged row count should be 3');
assert(resultDiff.updatedRowHashes.get('101') === hashA2, 'Row 101 hash should update to A2');
assert(resultDiff.updatedRowHashes.get('303') !== undefined, 'New Row 303 hash should be recorded');

// -------------------------------------------------------------
// 3. スマート保護 (未反映ガード)
// -------------------------------------------------------------
console.log('\n# 3. Smart Protection (Pending Guard)');
const pendingEdits = new Map([
  ['101', { id: '101', name: 'PartA_UserEditing', qty: '99' }]
]);

const resultSmart = diffRows({
  incomingRows: [{ id: '101', name: 'PartA', qty: '10' }], // 古いサーバーCSV
  localRowHashMap: new Map([['101', hashA1]]),
  pendingEdits,
  keyField: 'id',
  mode: 'smart'
});

assert(resultSmart.mergedRows[0].qty === '99', 'Smart Mode must protect user edited value (qty 99)');

// -------------------------------------------------------------
// 4. 競合検知 (Conflict Detection)
// -------------------------------------------------------------
console.log('\n# 4. Conflict Detection');
const resultConflict = diffRows({
  incomingRows: [{ id: '101', name: 'PartA_ServerChange', qty: '50' }], // サーバー側でも他人が変更
  localRowHashMap: new Map([['101', hashA1]]), // 元のハッシュと異なる
  pendingEdits,
  keyField: 'id',
  mode: 'smart'
});

assert(resultConflict.conflicts.length === 1, 'Conflict list should contain 1 conflict');
assert(resultConflict.mergedRows[0]._conflict === true, 'Conflicting row must set _conflict = true flag');

// -------------------------------------------------------------
// 5. 削除行検知 (Deletion Detection)
// -------------------------------------------------------------
console.log('\n# 5. Deletion Detection');
const resultDelete = diffRows({
  incomingRows: [{ id: '101', name: 'PartA', qty: '10' }], // Row 202 消失
  localRowHashMap: new Map([['101', hashA1], ['202', hashB1]]),
  pendingEdits: new Map(),
  keyField: 'id',
  mode: 'smart'
});

assert(resultDelete.deletedRowIds.includes('202'), 'Deleted row ID 202 should be captured');

// -------------------------------------------------------------
// 6. 強制基幹優先モード (Override Mode)
// -------------------------------------------------------------
console.log('\n# 6. Override Mode');
const resultOverride = diffRows({
  incomingRows: [{ id: '101', name: 'PartA', qty: '10' }],
  localRowHashMap: new Map([['101', hashA1]]),
  pendingEdits, // 編集データがあっても基幹優先
  keyField: 'id',
  mode: 'override'
});

assert(resultOverride.mergedRows[0].qty === '10', 'Override mode must overwrite user edit with server value');

// -------------------------------------------------------------
// 7. 境界値・異常系 (Edge Cases & Review Issue Fixes)
// -------------------------------------------------------------
console.log('\n# 7. Edge Cases & Review Fixes');

// 7-1. 空アレイ
const resultEdge = diffRows({
  incomingRows: [],
  localRowHashMap: new Map(),
  pendingEdits: new Map(),
  keyField: 'id',
  mode: 'smart'
});
assert(resultEdge.mergedRows.length === 0, 'Empty incoming rows should produce empty mergedRows');

// 7-2. diffRows(null) / diffRows(undefined) 指摘3対応
const resultNull = diffRows(null);
assert(resultNull.mergedRows.length === 0, 'diffRows(null) should return empty mergedRows without throwing');
const resultUndefined = diffRows(undefined);
assert(resultUndefined.mergedRows.length === 0, 'diffRows(undefined) should return empty mergedRows without throwing');

// 7-3. keyField が undefined / null / 空文字 の行の消失防止 (指摘2対応)
const rowsWithMissingKeys = [
  { name: 'RowWithoutID_1' },
  { name: 'RowWithoutID_2' },
  { id: '101', name: 'ValidRow' }
];
const resultMissingKeys = diffRows({ incomingRows: rowsWithMissingKeys, keyField: 'id' });
assert(resultMissingKeys.mergedRows.length === 3, 'Rows with missing keyField must not be lost or collapsed into "undefined"');

// 7-4. HashSyncAdapter クラス統合 & バリデーション (指摘4, 5対応)
const adapter = new HashSyncAdapter(null, { keyField: 'id', mode: 'smart' });
assert(adapter.getMode() === 'smart', 'Adapter default mode should be smart');

// 無効なモード設定時にエラーを出すこと (指摘5対応)
assertThrows(() => adapter.setMode('invalid_mode'), 'setMode with invalid mode must throw Error');

// markPendingEdit と sync() の連動インテグレーション (指摘4対応)
adapter.markPendingEdit('101', { id: '101', name: 'UserEdit' });
const syncResult = adapter.sync([{ id: '101', name: 'ServerData' }]);
assert(syncResult.mergedRows[0].name === 'UserEdit', 'Adapter sync() must respect markPendingEdit()');
assert(adapter.localRowHashMap.size === 1, 'Adapter sync() must update internal localRowHashMap');

console.log(`\nSummary: ${passes} passed, ${failures} failed.`);
if (failures > 0) process.exit(1);
