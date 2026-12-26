import assert from 'node:assert';
import { layoutMixin } from '../src/core/layout.js';
import { editingMixin } from '../src/interaction/editing.js';

let passed = 0;
let failed = 0;
const ok = (cond, msg) => {
  if (cond) { passed++; console.log(`ok  : ${msg}`); }
  else { failed++; console.error(`FAIL: ${msg}`); }
};

// 1. _updateSizes() does not rewrite canvas.width/height or style when unchanged
{
  let widthWrites = 0;
  let heightWrites = 0;
  let _w = 0;
  let _h = 0;
  let setTransformCalls = 0;

  const canvas = { style: {} };
  Object.defineProperty(canvas, 'width', {
    get: () => _w,
    set: (v) => { widthWrites++; _w = v; },
  });
  Object.defineProperty(canvas, 'height', {
    get: () => _h,
    set: (v) => { heightWrites++; _h = v; },
  });

  globalThis.window = globalThis.window || { devicePixelRatio: 1 };
  const sheet = {
    _columns: [{ field: 'a', width: 100 }],
    _data: [{ a: 1 }, { a: 2 }],
    _rowOrder: [0, 1],
    _rowHeaderWidth: 50,
    _headerHeight: 28,
    _filterRowHeight: 24,
    _filteringMode: 'off',
    _rowHeight: 24,
    _baseRowHeight: 24,
    _appendEmptyRow: false,
    _cellTextLines: new Map(),
    scroller: { getBoundingClientRect: () => ({ width: 500, height: 300 }) },
    canvasHost: { style: {} },
    canvas,
    ctx: { setTransform: () => { setTransformCalls++; } },
    ...layoutMixin,
  };

  sheet._updateSizes(true);
  ok(widthWrites === 1 && heightWrites === 1, `_updateSizes initial call writes canvas.width/height once (w=${widthWrites}, h=${heightWrites})`);

  // Unchanged call (e.g., column resize where viewport stays 500x300)
  sheet._columns[0].width = 160;
  sheet._updateSizes(true);
  ok(widthWrites === 1 && heightWrites === 1, `_updateSizes unchanged viewport skips canvas.width/height rewrite (w=${widthWrites}, h=${heightWrites})`);
  ok(setTransformCalls === 2, `_updateSizes still calls ctx.setTransform unconditionally (${setTransformCalls})`);
  ok(sheet.canvasHost.style.width === '500px', `canvasHost.style.width remains '500px'`);
}

// 2. setRangeValue() sync vs chunked parity + Date instance independence
{
  function makeEditSheet(chunkThreshold) {
    const data = Array.from({ length: 6 }, (_, i) => ({ n: i, d: null }));
    return {
      _isDestroyed: false,
      _chunkedOp: null,
      _chunkThreshold: chunkThreshold,
      _columns: [
        { field: 'n', type: 'number' },
        { field: 'd', type: 'date' },
      ],
      _data: data,
      _rowOrder: [0, 1, 2, 3, 4, 5],
      _rowState: new Map(),
      _lockedCells: new Set(),
      _pkFields: [],
      _filteringMode: 'off',
      _filters: new Map(),
      _undoStack: [],
      _redoStack: [],
      _isCellLocked: () => false,
      _precomputeRowHeight: () => {},
      _rebuildRowYs: () => {},
      _invalidateStyleCacheForChanges: () => {},
      _emitChange: () => {},
      _maybeReapplySortFilter: () => {},
      _updateSizes: () => {},
      _scheduleRender: () => {},
      _execEdit(changes) {
        for (const ch of changes) {
          this._data[ch.dataIdx][ch.field] = ch.newVal;
        }
      },
      _runChunked({ total, processOne, onComplete }) {
        for (let i = 0; i < total; i++) processOne();
        onComplete();
      },
      ...editingMixin,
    };
  }

  const syncSheet = makeEditSheet(1000);
  syncSheet.setRangeValue(0, 0, 4, 1, '1,234');
  syncSheet.setRangeValue(0, 1, 4, 1, '2026-08-01');

  const chunkedSheet = makeEditSheet(2);
  chunkedSheet.setRangeValue(0, 0, 4, 1, '1,234');
  chunkedSheet.setRangeValue(0, 1, 4, 1, '2026-08-01');

  for (let r = 0; r < 4; r++) {
    assert.strictEqual(syncSheet._data[r].n, 1234);
    assert.strictEqual(chunkedSheet._data[r].n, 1234);
    assert.ok(syncSheet._data[r].d instanceof Date);
    assert.ok(chunkedSheet._data[r].d instanceof Date);
    assert.strictEqual(syncSheet._data[r].d.getTime(), chunkedSheet._data[r].d.getTime());
  }
  ok(syncSheet._data[0].d !== syncSheet._data[1].d, 'sync setRangeValue creates distinct Date instances per cell');
  ok(chunkedSheet._data[0].d !== chunkedSheet._data[1].d, 'chunked setRangeValue creates distinct Date instances per cell');

  // Locked column with non-string value must not trigger _parseInputValue or throw
  const lockedSheet = makeEditSheet(1000);
  lockedSheet._lockedCells.add('0__n');
  lockedSheet._lockedCells.add('1__n');
  lockedSheet.setRangeValue(0, 0, 2, 1, 999);
  ok(lockedSheet._data[0].n === 0 && lockedSheet._data[1].n === 1, 'setRangeValue skips lazy parse when all target cells are locked');

  // Non-zero start column (c - col indexing)
  lockedSheet.setRangeValue(0, 1, 2, 1, '2026-09-15');
  ok(lockedSheet._data[0].d instanceof Date && lockedSheet._data[1].d instanceof Date, 'setRangeValue with col > 0 parses correctly');
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
