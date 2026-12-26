import { NATURAL_COLLATOR } from './constants.js';

// 行ごとに評価される処理から警告を出す際、同じ内容を繰り返さないためのガード。
const _warnedKeys = new Set();
function warnOnce(key, message) {
  if (_warnedKeys.has(key)) return;
  _warnedKeys.add(key);
  console.warn(message);
}

/** @mixin filterSortMixin */
export const filterSortMixin = {
  /**
   * フィルタ機能の動作モードを設定します。
   * @param {string} mode - モード名 ('off' | 'api' | 'on')。
   */
  setFilteringMode(mode) {
    if (mode !== 'off' && mode !== 'api' && mode !== 'on') {
      throw new Error(`CanvasSheet: invalid filtering mode "${mode}", expected 'off', 'api', or 'on'`);
    }
    if (mode === 'off') this._filters.clear();
    this._filteringMode = mode;
    this._applySort();
    this._updateSizes();
    this._scheduleRender();
  },

  /**
   * フィルタ機能が有効かどうか（'off' 以外か）を取得します。
   * @returns {boolean} 有効な場合は true、それ以外は false。
   */
  isFilteringEnabled() { return this._filteringMode !== 'off'; },

  /**
   * フィルタ入力行が画面上に表示されているかどうかを取得します。
   * @returns {boolean} 表示されている場合は true、それ以外は false。
   */
  isFilterRowVisible() { return this._filteringMode === 'on'; },

  /**
   * フィルタ入力行を表示します。フィルタ機能が 'off' だった場合は 'on' に昇格します。
   */
  showFilterRow() {
    this._filteringMode = 'on';
    this._updateSizes();
    this._scheduleRender();
  },

  /**
   * フィルタ入力行を非表示にします（API によるフィルタ効果は維持されます）。
   */
  hideFilterRow() {
    if (this._filteringMode === 'on') this._filteringMode = 'api';
    this._updateSizes();
    this._scheduleRender();
  },

  /**
   * 指定した列を特定の値のセットでフィルタリングします。
   * 空文字や null は一律で空値としてマッチします。
   * @param {string|number} fieldOrIdx - 対象列のフィールド名または列インデックス。
   * @param {string[]|Set<string>} values - 許可する値（文字列キー形式）のコレクション。
   */
  setFilterValues(fieldOrIdx, values) {
    const colIdx = this._resolveColIdx(fieldOrIdx);
    if (colIdx < 0 || this._filteringMode === 'off') return;
    const prev = this._cloneFilters(this._filters);
    this._filters.set(colIdx, { values: new Set(values) });
    this._applySort();
    this._scheduleRender();
    this._pushFilterUndo(prev);
  },

  /**
   * 指定した列に対してカスタム述語関数（フィルターロジック）を設定します。
   * @param {string|number} fieldOrIdx - 対象列のフィールド名または列インデックス。
   * @param {Function} predicate - (value, row) => boolean の形式の判定用関数。
   */
  setFilter(fieldOrIdx, predicate) {
    const colIdx = this._resolveColIdx(fieldOrIdx);
    if (colIdx < 0 || this._filteringMode === 'off') return;
    if (typeof predicate !== 'function') {
      throw new Error('CanvasSheet.setFilter: predicate must be a function');
    }
    const prev = this._cloneFilters(this._filters);
    this._filters.set(colIdx, { predicate });
    this._applySort();
    this._scheduleRender();
    this._pushFilterUndo(prev);
  },

  /**
   * 指定した列に対して組み込みの構造化フィルタ条件（テキスト・数値・日付比較）を設定します。
   * @param {string|number} fieldOrIdx - 対象列のフィールド名または列インデックス。
   * @param {string} condType - 条件タイプ (例: 'text-contains', 'num-between', 'date-range' 等)。
   * @param {*} value - 比較値。
   * @param {*} [value2] - 範囲指定用の第二比較値 (between 等で使用)。
   */
  setFilterCondition(fieldOrIdx, condType, value, value2) {
    const colIdx = this._resolveColIdx(fieldOrIdx);
    if (colIdx < 0 || this._filteringMode === 'off') return;
    const prev = this._cloneFilters(this._filters);
    this._filters.set(colIdx, { condition: { type: condType, value: value ?? null, value2: value2 ?? null } });
    this._applySort();
    this._scheduleRender();
    this._pushFilterUndo(prev);
  },

  /**
   * 指定した列のフィルタを解除します。
   * @param {string|number} fieldOrIdx - 対象列のフィールド名または列インデックス。
   */
  clearFilter(fieldOrIdx) {
    const colIdx = this._resolveColIdx(fieldOrIdx);
    if (colIdx < 0) return;
    const prev = this._cloneFilters(this._filters);
    this._filters.delete(colIdx);
    this._applySort();
    this._scheduleRender();
    this._pushFilterUndo(prev);
  },

  /**
   * 設定されているすべての列のフィルタを解除します。
   */
  clearAllFilters() {
    if (this._filters.size === 0) return;
    const prev = this._cloneFilters(this._filters);
    this._filters.clear();
    this._applySort();
    this._scheduleRender();
    this._pushFilterUndo(prev);
  },

  /**
   * 現在のフィルタ統計情報（総行数、表示行数、除外された行数）を取得します。
   * @returns {Object} フィルタ統計オブジェクト。
   * @returns {number} return.total - 削除されていない全データ行数。
   * @returns {number} return.visible - 現在表示中の行数（フィルタ通過分）。
   * @returns {number} return.filtered - フィルタによって非表示になっている行数。
   */
  getFilterStats() {
    const total = this._data.length - this._deletedRows.length;
    const visible = this._rowOrder.length;
    return { total, visible, filtered: total - visible };
  },

  /**
   * 指定した列に含まれるユニーク（一意）な値の配列を取得します（フィルタドロップダウンUI等で利用）。
   * 結果はキャッシュされます。
   * @param {string|number} fieldOrIdx - 対象列のフィールド名または列インデックス。
   * @returns {Object[]} ユニーク値のオブジェクト配列（[{ key: string, value: * }, ...]）。
   */
  getUniqueValues(fieldOrIdx) {
    const colIdx = this._resolveColIdx(fieldOrIdx);
    if (colIdx < 0) return [];
    if (this._uniqueCache.has(colIdx)) return this._uniqueCache.get(colIdx);
    const field = this._columns[colIdx].field;
    const seen = new Map(); // key → display value (preserves typed value for first occurrence)
    for (const row of this._data) {
      if (!row) continue;
      const v = row[field];
      const key = this._filterKey(v);
      if (!seen.has(key)) seen.set(key, v);
    }
    const arr = [...seen.entries()].map(([key, value]) => ({ key, value }));
    arr.sort((a, b) => this._compareValues(a.value, b.value));
    this._uniqueCache.set(colIdx, arr);
    return arr;
  },

  _resolveColIdx(fieldOrIdx) {
    if (typeof fieldOrIdx === 'number') return fieldOrIdx;
    return this._columns.findIndex(c => c.field === fieldOrIdx);
  },

  _cloneFilters(filters) {
    const clone = new Map();
    if (!filters) return clone;
    for (const [colIdx, spec] of filters) {
      const copy = { ...spec };
      if (spec.values) copy.values = new Set(spec.values);
      if (spec.condition) copy.condition = { ...spec.condition };
      clone.set(colIdx, copy);
    }
    return clone;
  },

  _pushFilterUndo(prevFilters) {
    const nextFilters = this._cloneFilters(this._filters);
    let changed = prevFilters.size !== nextFilters.size;
    if (!changed) {
      for (const [k, v] of prevFilters) {
        const nv = nextFilters.get(k);
        if (!nv) { changed = true; break; }
        if (v.values && nv.values) {
          if (v.values.size !== nv.values.size) { changed = true; break; }
          for (const val of v.values) {
            if (!nv.values.has(val)) { changed = true; break; }
          }
        } else if (v.condition || nv.condition) {
          const vc = v.condition; const nc = nv.condition;
          if (!vc || !nc || vc.type !== nc.type ||
              String(vc.value ?? '') !== String(nc.value ?? '') ||
              String(vc.value2 ?? '') !== String(nc.value2 ?? '')) {
            changed = true; break;
          }
        } else if (v.predicate !== nv.predicate) {
          changed = true; break;
        }
      }
    }
    if (!changed) return;
    this._undoStack.push({
      type: 'filter',
      prev: prevFilters,
      next: nextFilters,
    });
    this._redoStack = [];
    if (this._undoStack.length > 200) this._undoStack.shift();
  },

  _toggleSort(c, multi) {
    if (multi) {
      if (!this._sort) {
        this._sort = [];
      }
      const idx = this._sort.findIndex(s => s.col === c);
      if (idx < 0) {
        this._sort.push({ col: c, dir: 'asc' });
      } else if (this._sort[idx].dir === 'asc') {
        this._sort[idx].dir = 'desc';
      } else {
        this._sort.splice(idx, 1);
        if (this._sort.length === 0) {
          this._sort = null;
        }
      }
    } else {
      if (this._sort && this._sort.length === 1 && this._sort[0].col === c) {
        if (this._sort[0].dir === 'asc') {
          this._sort[0].dir = 'desc';
        } else {
          this._sort = null;
        }
      } else {
        this._sort = [{ col: c, dir: 'asc' }];
      }
    }
    this._applySort();
    this._scheduleRender();
  },

  _applySort() {
    const n = this._data.length;
    const hasFilter = this._filteringMode !== 'off' && this._filters.size > 0;
    const hasSort = this._sort && this._sort.length > 0;
    // Fast path: no filter and no sort → identity order. Reuse the existing
    // array when length matches so we don't allocate on every edit.
    if (!hasFilter && !hasSort) {
      const order = this._rowOrder && this._rowOrder.length === n
        ? this._rowOrder
        : new Array(n);
      for (let i = 0; i < n; i++) order[i] = i;
      this._rowOrder = order;
      this._rebuildRowOrderMap();
      return;
    }
    const order = new Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    let view = order;
    if (hasFilter) {
      const compiledFilters = this._compileFilters();
      view = order.filter(i => this._rowPassesCompiledFilters(this._data[i], compiledFilters));
    }
    if (hasSort) {
      const keyCount = this._sort.length;
      const keyVals = new Array(keyCount);
      const keyMuls = new Array(keyCount);
      const vLen = view.length;
      for (let k = 0; k < keyCount; k++) {
        const s = this._sort[k];
        const field = this._columns[s.col].field;
        const vals = new Array(n);
        for (let idx = 0; idx < vLen; idx++) {
          const di = view[idx];
          vals[di] = this._data[di][field];
        }
        keyVals[k] = vals;
        keyMuls[k] = s.dir === 'asc' ? 1 : -1;
      }
      if (keyCount === 1) {
        const kv = keyVals[0];
        const mul = keyMuls[0];
        view.sort((a, b) => this._compareValues(kv[a], kv[b]) * mul);
      } else {
        view.sort((a, b) => {
          for (let k = 0; k < keyCount; k++) {
            const cmp = this._compareValues(keyVals[k][a], keyVals[k][b]);
            if (cmp !== 0) return cmp * keyMuls[k];
          }
          return 0;
        });
      }
    }
    this._rowOrder = view;
    this._rebuildRowOrderMap();
  },

  _colType(colIdx) {
    const col = this._columns[colIdx];
    if (!col) return 'text';
    if (col.type === 'number' || col.type === 'currency') return 'number';
    if (col.type === 'date') return 'date';
    if (col._inferredType !== undefined) return col._inferredType;
    let inferred = 'text';
    for (const row of this._data) {
      const v = row[col.field];
      if (v == null || v === '') continue;
      if (typeof v === 'number') { inferred = 'number'; break; }
      if (v instanceof Date) { inferred = 'date'; break; }
      break;
    }
    col._inferredType = inferred;
    return inferred;
  },

  _compileCondition(cond) {
    const { type, value, value2 } = cond;

    // 未入力（不完全）なフィルタ条件の場合は、フィルタリングを行わずすべて通過させる
    if (type === 'date-range') {
      if ((value == null || value === '') && (value2 == null || value2 === '')) return { inactive: true };
    } else if (type === 'num-between') {
      if (value == null || value === '' || value2 == null || value2 === '') return { inactive: true };
    } else if (type !== 'date-today' && type !== 'date-this-week') {
      if (value == null || value === '') return { inactive: true };
    }

    if (type.startsWith('text-')) {
      return { kind: 'text', type, pattern: String(value ?? '').toLowerCase() };
    }
    if (type.startsWith('num-')) {
      // 閾値の検証は行値の判定より先に行う。後回しにすると、不正な閾値のときに
      // 非数値の行だけが消えて数値の行は残る、という不整合な結果になる。
      const val = Number(value);
      const val2 = type === 'num-between' ? Number(value2) : 0;
      if (!Number.isFinite(val) || !Number.isFinite(val2)) {
        // _compileCondition は条件ごとに1回だけ呼ばれるため、警告も条件ごとに1回だけ出す
        warnOnce(
          `num-threshold:${type}:${String(value)}:${String(value2)}`,
          `CanvasSheet: 数値フィルタ条件 "${type}" の閾値が数値として解釈できません (${JSON.stringify(value)}). この条件を無視します。`
        );
        return { inactive: true };
      }
      return {
        kind: 'num',
        type,
        val,
        lo: Math.min(val, val2),
        hi: Math.max(val, val2),
      };
    }
    if (type.startsWith('date-')) {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const todayMs = today.getTime();
      const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowMs = tomorrow.getTime();
      if (type === 'date-today') {
        return { kind: 'date', type, startMs: todayMs, endMs: tomorrowMs };
      }
      if (type === 'date-this-week') {
        const weekStart = new Date(today);
        weekStart.setDate(today.getDate() - today.getDay());
        const weekEnd = new Date(weekStart); weekEnd.setDate(weekStart.getDate() + 7);
        return { kind: 'date', type, startMs: weekStart.getTime(), endMs: weekEnd.getTime() };
      }
      if (type === 'date-past-n') {
        const n = parseInt(value, 10);
        if (!Number.isFinite(n) || n < 1) return { kind: 'date', type, alwaysFalse: true };
        const start = new Date(today); start.setDate(today.getDate() - n);
        return { kind: 'date', type, startMs: start.getTime(), endMs: tomorrowMs };
      }
      if (type === 'date-range') {
        const from = value ? new Date(value) : null;
        const to = value2 ? new Date(value2) : null;
        let fromMs = null;
        let toMs = null;
        if (from && !isNaN(from.getTime())) { from.setHours(0, 0, 0, 0); fromMs = from.getTime(); }
        if (to && !isNaN(to.getTime())) { to.setHours(23, 59, 59, 999); toMs = to.getTime(); }
        return { kind: 'date', type, fromMs, toMs };
      }
    }
    return { inactive: true };
  },

  _evalCondition(cond, v, compiled = null) {
    const c = compiled || this._compileCondition(cond);
    if (c.inactive) return true;

    if (c.kind === 'text') {
      const sv = v == null ? '' : String(v);
      const target = sv.toLowerCase();
      if (c.type === 'text-contains') return target.includes(c.pattern);
      if (c.type === 'text-starts')   return target.startsWith(c.pattern);
      if (c.type === 'text-ends')     return target.endsWith(c.pattern);
      if (c.type === 'text-equals')   return target === c.pattern;
      return true;
    }
    if (c.kind === 'num') {
      const n = typeof v === 'number' ? v : parseFloat(v);
      if (!Number.isFinite(n)) return false;
      if (c.type === 'num-eq')      return n === c.val;
      if (c.type === 'num-neq')     return n !== c.val;
      if (c.type === 'num-lt')      return n < c.val;
      if (c.type === 'num-lte')     return n <= c.val;
      if (c.type === 'num-gt')      return n > c.val;
      if (c.type === 'num-gte')     return n >= c.val;
      if (c.type === 'num-between') return n >= c.lo && n <= c.hi;
      return true;
    }
    if (c.kind === 'date') {
      const d = v instanceof Date ? v : (v ? new Date(v) : null);
      if (!d || isNaN(d.getTime())) return false;
      if (c.alwaysFalse) return false;
      const ms = d.getTime();
      if (c.type === 'date-today' || c.type === 'date-this-week' || c.type === 'date-past-n') {
        return ms >= c.startMs && ms < c.endMs;
      }
      if (c.type === 'date-range') {
        if (c.fromMs !== null && ms < c.fromMs) return false;
        if (c.toMs !== null && ms > c.toMs) return false;
        return true;
      }
    }
    return true;
  },

  _compileFilters() {
    const compiled = [];
    for (const [colIdx, spec] of this._filters) {
      const field = this._columns[colIdx]?.field;
      if (!field) continue;
      compiled.push({
        field,
        predicate: spec.predicate || null,
        condition: spec.condition || null,
        compiledCond: spec.condition ? this._compileCondition(spec.condition) : null,
        values: spec.values || null,
      });
    }
    return compiled;
  },

  _rowPassesCompiledFilters(row, compiledFilters) {
    for (let i = 0; i < compiledFilters.length; i++) {
      const f = compiledFilters[i];
      const v = row[f.field];
      if (f.predicate) {
        if (!f.predicate(v, row)) return false;
      } else if (f.condition) {
        if (!this._evalCondition(f.condition, v, f.compiledCond)) return false;
      } else if (f.values) {
        const key = this._filterKey(v);
        if (!f.values.has(key)) return false;
      }
    }
    return true;
  },

  _filterKey(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date) return v.toISOString();
    return String(v);
  },

  _compareValues(a, b) {
    if (a == null && b == null) return 0;
    if (a == null) return -1;
    if (b == null) return 1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
    return NATURAL_COLLATOR.compare(String(a), String(b));
  }
};
