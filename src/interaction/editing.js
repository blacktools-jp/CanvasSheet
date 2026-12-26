/** @mixin editingMixin */
export const editingMixin = {
  /**
   * 現在選択されているセル範囲を返す。
   * @returns {Object[]} 選択されているセル範囲。
   */
  getSelections() {
    if (!this._sel) return [];
    const n = this._normalizedSel();
    return [{
      row: n.r0,
      col: n.c0,
      rowCount: n.r1 - n.r0 + 1,
      colCount: n.c1 - n.c0 + 1,
    }];
  },

  /**
   * 指定された範囲のセルに対して値を一括で書き込む。
   */
  setRangeValue(row, col, rowCount, colCount, value) {
    if (this._isDestroyed) return;
    if (this._chunkedOp) {
      throw new Error('CanvasSheet: cannot setRangeValue while a chunked operation is running');
    }

    row = Math.max(0, row);
    col = Math.max(0, col);
    if (rowCount <= 0 || colCount <= 0) return;

    const endRow = Math.min(this._rowOrder.length, row + rowCount);
    const endCol = Math.min(this._columns.length, col + colCount);

    if (typeof value === 'string' && value.length > 100000) {
      value = value.slice(0, 100000);
    }

    const UNPARSED = Symbol('unparsed');
    const parsedByCol = new Array(endCol - col).fill(UNPARSED);
    const getParsedForCol = (c, colDef) => {
      const idx = c - col;
      let parsed = parsedByCol[idx];
      if (parsed === UNPARSED) {
        parsed = this._parseInputValue(value, colDef);
        parsedByCol[idx] = parsed;
      }
      return parsed instanceof Date ? new Date(parsed.getTime()) : parsed;
    };

    const totalCells = (endRow - row) * (endCol - col);
    if (this._chunkThreshold > 0 && totalCells > this._chunkThreshold) {
      const prevState = new Map();
      const actualChanges = [];
      let currentR = row;
      this._runChunked({
        total: endRow - row,
        label: `値設定中... (${totalCells.toLocaleString()}セル)`,
        processOne: () => {
          const dataIdx = this._rowOrder[currentR];
          for (let c = col; c < endCol; c++) {
            if (this._isCellLocked(currentR, c)) continue;
            const colDef = this._columns[c];
            if (colDef.visible === false) continue;
            const newVal = getParsedForCol(c, colDef);
            const oldVal = this._data[dataIdx][colDef.field];
            if (!this._valuesEqual(oldVal, newVal)) {
              if (!prevState.has(dataIdx)) prevState.set(dataIdx, this._rowState.get(dataIdx));
              actualChanges.push({ dataIdx, field: colDef.field, oldVal, newVal });
              this._data[dataIdx][colDef.field] = newVal;
              if (this._rowState.get(dataIdx) !== 'inserted') {
                this._rowState.set(dataIdx, 'modified');
              }
            }
          }
          currentR++;
        },
        onComplete: () => {
          if (actualChanges.length > 0) {
            this._undoStack.push({ type: 'edit', changes: actualChanges, prevState, prevOriginalKeys: new Map() });
            this._redoStack = [];
            if (this._undoStack.length > 200) this._undoStack.shift();
            const uniqueDataIdxs = new Set(actualChanges.map(ch => ch.dataIdx));
            for (const dataIdx of uniqueDataIdxs) {
              this._precomputeRowHeight(dataIdx);
            }
            this._rebuildRowYs();
            this._invalidateStyleCacheForChanges(actualChanges);
            this._emitChange();
          }
          this._maybeReapplySortFilter(actualChanges);
          this._updateSizes();
          this._scheduleRender();
        },
        onCancel: () => {
          for (const ch of actualChanges) {
            this._data[ch.dataIdx][ch.field] = ch.oldVal;
          }
          for (const [dataIdx, ps] of prevState) {
            if (ps === undefined) this._rowState.delete(dataIdx);
            else this._rowState.set(dataIdx, ps);
          }
          const uniqueDataIdxs = new Set(actualChanges.map(ch => ch.dataIdx));
          for (const dataIdx of uniqueDataIdxs) {
            this._precomputeRowHeight(dataIdx);
          }
          this._rebuildRowYs();
          this._invalidateStyleCacheForChanges(actualChanges);
          this._updateSizes();
          this._scheduleRender();
        }
      });
      return;
    }

    const changes = [];
    for (let r = row; r < endRow; r++) {
      const dataIdx = this._rowOrder[r];
      for (let c = col; c < endCol; c++) {
        if (this._isCellLocked(r, c)) continue;
        const colDef = this._columns[c];
        if (colDef.visible === false) continue;
        const newVal = getParsedForCol(c, colDef);
        const oldVal = this._data[dataIdx][colDef.field];
        if (!this._valuesEqual(oldVal, newVal)) {
          changes.push({ dataIdx, field: colDef.field, oldVal, newVal });
        }
      }
    }

    if (changes.length > 0) {
      this._execEdit(changes);
      this._updateSizes();
      this._scheduleRender();
    }
  },

  _isCellLocked(viewRow, colIndex) {
    if (viewRow < 0 || viewRow >= this._rowOrder.length) return false;
    const col = this._columns[colIndex];
    if (!col) return false;
    if (typeof this._isCellEditable === 'function' && !this._isCellEditable(viewRow, colIndex)) return true;
    if (col.locked === true) return true;
    const dataIdx = this._rowOrder[viewRow];
    return this._lockedCells.has(`${dataIdx}__${col.field}`);
  },

  /**
   * 指定した列の表示・非表示を動的に切り替える。
   */
  setColumnVisible(colIndex, isVisible) {
    if (this._isDestroyed) return;
    if (this._chunkedOp) return;
    if (colIndex < 0 || colIndex >= this._columns.length) return;
    this._columns[colIndex].visible = isVisible;
    this._rebuildColCache();
    // If selections contain the hidden column, reset selections
    if (this._sel) {
      const n = this._normalizedSel();
      if (colIndex >= n.c0 && colIndex <= n.c1) {
        this._sel = null;
      }
    }
    // If editing is active on the hidden column, cancel
    if (this._edit && this._edit.c === colIndex) {
      this._cancelEdit();
    }
    this._updateSizes();
    this._scheduleRender();
  },

  /**
   * 指定した列を編集不可にする。
   */
  setColumnLocked(colIndex, isLocked) {
    if (this._isDestroyed) return;
    if (this._chunkedOp) return;
    if (colIndex < 0 || colIndex >= this._columns.length) return;
    this._columns[colIndex].locked = isLocked;
  },

  /**
   * 特定のセル単体を編集不可にする。
   */
  setCellLocked(rowIndex, colIndex, isLocked) {
    if (this._isDestroyed) return;
    if (this._chunkedOp) return;
    if (rowIndex < 0 || rowIndex >= this._rowOrder.length) return;
    if (colIndex < 0 || colIndex >= this._columns.length) return;
    const dataIdx = this._rowOrder[rowIndex];
    const field = this._columns[colIndex].field;
    if (isLocked) {
      this._lockedCells.add(`${dataIdx}__${field}`);
    } else {
      this._lockedCells.delete(`${dataIdx}__${field}`);
    }
  },

  /**
   * 特定のセルに対して個別のスタイルを設定します（列・行定義のスタイルより優先されます）。
   * @param {number} viewRow - セルの表示行インデックス。
   * @param {string|number} col - 対象列のフィールド名または列インデックス。
   * @param {Object|null} style - スタイルオブジェクト（背景、フォント色など）。null の場合スタイルを解除します。
   */
  setCellStyle(viewRow, col, style) {
    const colIdx = this._resolveColIdx(col);
    if (colIdx < 0) return;
    const key = `${viewRow},${colIdx}`;
    if (style == null) this._cellOverrides.delete(key);
    else this._cellOverrides.set(key, style);
    this._scheduleRender();
  },

  /**
   * すべてのセル上書きスタイルをクリアします。
   */
  clearCellStyles() { this._cellOverrides.clear(); this._scheduleRender(); },

  // Refresh display (e.g., after data mutation that changes conditional formatting)
  /**
   * グリッド全体の再描画をスケジュール（要求）します。
   * 条件付き書式や外部データの変更などを反映させる際に使用します。
   */
  refresh() { this._scheduleRender(); },

  _normalizedSel() {
    const a = this._sel.anchor;
    const f = this._sel.focus;
    return {
      r0: Math.min(a.r, f.r),
      r1: Math.max(a.r, f.r),
      c0: Math.min(a.c, f.c),
      c1: Math.max(a.c, f.c),
    };
  },

  _selectCell(r, c, opts = {}) {
    r = Math.max(0, Math.min(this._displayRowCount() - 1, r));
    c = Math.max(0, Math.min(this._columns.length - 1, c));

    if (this._columns[c] && this._columns[c].visible === false) {
      let left = c - 1;
      let right = c + 1;
      let found = -1;
      while (left >= 0 || right < this._columns.length) {
        if (left >= 0 && this._columns[left].visible !== false) {
          found = left;
          break;
        }
        if (right < this._columns.length && this._columns[right].visible !== false) {
          found = right;
          break;
        }
        left--;
        right++;
      }
      if (found !== -1) {
        c = found;
      }
    }
    if (opts.extend && this._sel) {
      this._sel = { anchor: this._sel.anchor, focus: { r, c }, type: 'cell' };
    } else {
      this._sel = { anchor: { r, c }, focus: { r, c }, type: 'cell' };
    }
    this._ensureVisible(r, c);
    this._scheduleRender();
  },

  _selectRow(r, opts = {}) {
    const c0 = 0, c1 = this._columns.length - 1;
    if (opts.extend && this._sel) {
      this._sel = {
        anchor: { r: this._sel.anchor.r, c: c0 },
        focus: { r, c: c1 },
        type: 'row'
      };
    } else {
      this._sel = { anchor: { r, c: c0 }, focus: { r, c: c1 }, type: 'row' };
    }
    this._ensureVisible(r, 0);
    this._scheduleRender();
  },

  _selectCol(c, opts = {}) {
    const r0 = 0, r1 = Math.max(0, this._rowOrder.length - 1);
    if (opts.extend && this._sel) {
      this._sel = {
        anchor: { r: r0, c: this._sel.anchor.c },
        focus: { r: r1, c },
        type: 'col'
      };
    } else {
      this._sel = { anchor: { r: r0, c }, focus: { r: r1, c }, type: 'col' };
    }
    this._ensureVisible(0, c);
    this._scheduleRender();
  },

  _selectAll() {
    if (this._rowOrder.length === 0 || this._columns.length === 0) return;
    this._sel = {
      anchor: { r: 0, c: 0 },
      focus: { r: this._rowOrder.length - 1, c: this._columns.length - 1 },
      type: 'all'
    };
    this._scheduleRender();
  },

  _moveSelection(dr, dc, extend) {
    if (!this._sel) {
      this._selectCell(0, 0);
      return;
    }
    const hasVisibleCols = this._columns.some(col => col.visible !== false);
    if (!hasVisibleCols) return;

    const base = extend ? this._sel.focus : this._sel.anchor;
    let r = base.r + dr;
    let c = base.c + dc;

    if (dc !== 0) {
      const step = dc > 0 ? 1 : -1;
      while (c >= 0 && c < this._columns.length && this._columns[c].visible === false) {
        c += step;
      }
      if (c < 0 || c >= this._columns.length) {
        return;
      }
    }

    this._selectCell(r, c, { extend });
  },

  _ensureVisible(r, c) {
    if (r < 0 || c < 0) return;
    const cellY = this._rowY(r);
    const cellH = this._rowY(r + 1) - cellY;
    const cellX = this._colX(c);
    const cellW = this._colWidth(c);
    const top = this._topFixedHeight();
    const viewTop = this._scrollTop + top;
    const viewBottom = this._scrollTop + this._viewportH;
    const viewLeft = this._scrollLeft + this._rowHeaderWidth;
    const viewRight = this._scrollLeft + this._viewportW;

    let newScrollTop = this._scrollTop;
    let newScrollLeft = this._scrollLeft;

    if (cellY < viewTop) newScrollTop = cellY - top;
    else if (cellY + cellH > viewBottom) newScrollTop = cellY + cellH - this._viewportH;

    if (cellX < viewLeft) newScrollLeft = cellX - this._rowHeaderWidth;
    else if (cellX + cellW > viewRight) newScrollLeft = cellX + cellW - this._viewportW;

    if (newScrollTop !== this._scrollTop || newScrollLeft !== this._scrollLeft) {
      this.scroller.scrollTop = Math.max(0, newScrollTop);
      this.scroller.scrollLeft = Math.max(0, newScrollLeft);
    }
  },

  _startEdit(r, c, initialText) {
    const col = this._columns[c];
    if (!col) return;
    const targetType = this._columns[c]?.type;
    if (targetType === 'button' || targetType === 'link') return;
    const editInfo = typeof this._getEditInfo === 'function'
      ? this._getEditInfo(r, c)
      : { editable: !this._isCellLocked(r, c) };
    if (!this._confirmBeforeEdit?.(editInfo)) return;
    if (!editInfo.editable || this._isCellLocked(r, c)) return;
    if (!this._sel) this._selectCell(r, c);
    this._cancelEdit();

    // Materialize the phantom row(s) up to r if editing past the data
    if (r >= this._rowOrder.length) {
      const needed = r + 1 - this._rowOrder.length;
      this._insertRowAt(this._rowOrder.length, needed);
      // _insertRowAt may have changed selection; restore to the target cell
      this._sel = { anchor: { r, c }, focus: { r, c }, type: 'cell' };
    }

    const dataIdx = this._rowOrder[r];
    const current = this._data[dataIdx]?.[col.field] ?? '';

    const input = document.createElement('input');
    input.className = 'cs-editor';
    input.type = 'text';
    input.value = initialText !== undefined ? initialText : this._formatValue(current, col);

    this.canvasHost.appendChild(input);
    this._edit = { r, c, input };
    this._positionEditor();

    // Autosize on input events
    input.addEventListener('input', () => this._positionEditor());

    input.focus();
    if (initialText !== undefined) {
      input.setSelectionRange(input.value.length, input.value.length);
    } else {
      input.select();
    }

    input.addEventListener('keydown', (e) => this._onEditorKeyDown(e));
    input.addEventListener('blur', () => this._commitEdit());
  },

  _positionEditor() {
    if (!this._edit) return;
    const { r, c, input } = this._edit;
    const x = this._colX(c);
    const y = this._rowY(r);
    const cellW = this._colWidth(c);
    const h = this._rowY(r + 1) - y;

    // Calculate autosize width based on input text length
    const text = input.value;
    const font = this._edit.font || (this._edit.font = getComputedStyle(input).font || this._cellFont);
    const textW = this._measureTextCached(text, font);
    const newW = Math.max(cellW, textW + 24);
    const xInViewport = x - this._scrollLeft;
    const maxW = Math.max(cellW, this._viewportW - xInViewport - 16);
    const finalW = Math.min(newW, maxW);

    input.style.left = x + 'px';
    input.style.top = y + 'px';
    input.style.width = finalW + 'px';
    input.style.height = h + 'px';
  },

  _commitEdit(moveDir) {
    if (!this._edit) return;
    const { r, c, input } = this._edit;
    const newRaw = input.value;
    const dataIdx = this._rowOrder[r];
    const col = this._columns[c];
    const oldVal = this._data[dataIdx][col.field];
    const newVal = this._parseInputValue(newRaw, col);

    if (!this._valuesEqual(oldVal, newVal)) {
      this._execEdit([{ dataIdx, field: col.field, oldVal, newVal }]);
    }

    // Clear _edit *before* removing input so blur-fired _commitEdit re-entry exits early
    this._edit = null;
    input.remove();
    this.canvas.focus();

    if (moveDir === 'enter') this._moveSelection(1, 0);
    else if (moveDir === 'shiftEnter') this._moveSelection(-1, 0);
    else if (moveDir === 'tab') this._moveSelection(0, 1);
    else if (moveDir === 'shiftTab') this._moveSelection(0, -1);

    this._scheduleRender();
  },

  _cancelEdit() {
    if (!this._edit) return;
    const input = this._edit.input;
    this._edit = null;
    input.remove();
  },

  _parseInputValue(text, col) {
    if (text === '') return '';
    if (col.type === 'number' || col.type === 'currency') {
      const n = Number(text.replace(/,/g, ''));
      return Number.isFinite(n) ? n : text;
    }
    if (col.type === 'date') {
      const d = new Date(text);
      return Number.isFinite(d.getTime()) ? d : text;
    }
    return text;
  },

  _valuesEqual(a, b) {
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    return a === b;
  },

  _onEditorKeyDown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      this._commitEdit(e.shiftKey ? 'shiftEnter' : 'enter');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      this._commitEdit(e.shiftKey ? 'shiftTab' : 'tab');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this._cancelEdit();
      this.canvas.focus();
      this._scheduleRender();
    }
    e.stopPropagation();
  },

  _clearHistory() {
    this._undoStack = [];
    this._redoStack = [];
  },

  _execEdit(changes) {
    if (typeof this._isDataCellEditable === 'function') {
      changes = changes.filter(ch => this._isDataCellEditable(ch.dataIdx, ch.field));
    }
    if (changes.length === 0) return;
    const prevState = new Map();
    const prevOriginalKeys = new Map();
    for (const ch of changes) {
      if (!prevState.has(ch.dataIdx)) {
        prevState.set(ch.dataIdx, this._rowState.get(ch.dataIdx));
      }
      // Snapshot original PK before any mutation, but only for non-inserted rows
      // when a PK field is being edited and we haven't already captured it.
      if (this._pkFields.length > 0 && this._isPkField(ch.field)
          && this._rowState.get(ch.dataIdx) !== 'inserted'
          && !this._originalKeys.has(ch.dataIdx)) {
        const row = this._data[ch.dataIdx];
        if (row) {
          this._originalKeys.set(ch.dataIdx, this._buildKeyObject(row));
          prevOriginalKeys.set(ch.dataIdx, undefined);
        }
      }
      this._data[ch.dataIdx][ch.field] = ch.newVal;
      // Don't downgrade 'inserted' to 'modified'
      if (this._rowState.get(ch.dataIdx) !== 'inserted') {
        this._rowState.set(ch.dataIdx, 'modified');
      }
    }
    this._undoStack.push({ type: 'edit', changes, prevState, prevOriginalKeys });
    this._redoStack = [];
    if (this._undoStack.length > 200) this._undoStack.shift();
    
    // Update wrap and row heights for modified rows (only when wrapText
    // layout tables exist — uniform-height sheets need no recompute)
    if (this._rowHeights) {
      const uniqueDataIdxs = new Set(changes.map(ch => ch.dataIdx));
      for (const dataIdx of uniqueDataIdxs) {
        this._precomputeRowHeight(dataIdx);
      }
      this._rebuildRowYs();
    }

    this._invalidateStyleCacheForChanges(changes);
    this._maybeReapplySortFilter(changes);
    this._emitChange();
  },

  _maybeReapplySortFilter(changes) {
    if (!changes || changes.length === 0) return;
    const touched = new Set(changes.map(c => c.field));
    const sortFieldTouched = this._sort
      && this._sort.some(s => touched.has(this._columns[s.col]?.field));
    let filterFieldTouched = false;
    if (this._filteringMode !== 'off' && this._filters.size > 0) {
      for (const [colIdx] of this._filters) {
        if (touched.has(this._columns[colIdx]?.field)) { filterFieldTouched = true; break; }
      }
    }
    const needSort = this._autoApplySort && sortFieldTouched;
    const needFilter = this._autoApplyFilter && filterFieldTouched;
    if (!needSort && !needFilter) return;
    // Capture anchor/focus dataIdx so the visible selection follows the row
    // to its new position after reorder.
    let anchorDataIdx = null, focusDataIdx = null;
    const selType = this._sel ? this._sel.type : null;
    const isFullRowSelection = selType === 'col' || selType === 'all';
    if (this._sel && !isFullRowSelection) {
      anchorDataIdx = this._rowOrder[this._sel.anchor.r];
      focusDataIdx = this._rowOrder[this._sel.focus.r];
    }
    this._applySort();
    if (this._sel) {
      if (this._rowOrder.length === 0) {
        this._sel = null;
      } else if (isFullRowSelection) {
        this._sel = {
          anchor: { r: 0, c: this._sel.anchor.c },
          focus: { r: this._rowOrder.length - 1, c: this._sel.focus.c },
          type: selType,
        };
      } else {
        const anchorR = anchorDataIdx != null ? this._rowOrder.indexOf(anchorDataIdx) : -1;
        const focusR = focusDataIdx != null ? this._rowOrder.indexOf(focusDataIdx) : -1;
        if (anchorR >= 0 && focusR >= 0) {
          this._sel = {
            anchor: { r: anchorR, c: this._sel.anchor.c },
            focus: { r: focusR, c: this._sel.focus.c },
            type: selType,
          };
          this._ensureVisible(focusR, this._sel.focus.c);
        } else {
          // Row was filtered out — drop selection
          this._sel = null;
        }
      }
    }
  },

  _execStructural(cmd) {
    this._applyStructural(cmd, false);
    this._undoStack.push(cmd);
    this._redoStack = [];
    if (this._undoStack.length > 200) this._undoStack.shift();
    // Structural changes may add/remove values — clear whole cache, cheap enough
    this._invalidateStyleCache();
    this._emitChange();
  },

  _invalidateStyleCacheForChanges(changes) {
    // Only clear caches for affected columns (others remain warm)
    const fields = new Set();
    for (const ch of changes) fields.add(ch.field);
    for (let i = 0; i < this._columns.length; i++) {
      const col = this._columns[i];
      if (fields.has(col.field)) {
        if (col._styleCache) col._styleCache.clear();
        if (col._fmtCache) col._fmtCache.clear();
        col._inferredType = undefined;
        this._uniqueCache?.delete(i);
      }
    }
  },

  _emitChange() {
    if (this._onChange) {
      try { this._onChange(this.getData()); } catch (e) { console.error(e); }
    }
  },

  _applyStructural(cmd, isUndo) {
    if (cmd.type === 'insertRows') {
      if (!isUndo) {
        // Reuse the same dataIdxs on redo so _rowState bookkeeping stays consistent
        const reuse = cmd._newDataIdxs;
        const ids = [];
        for (let i = 0; i < cmd.rows.length; i++) {
          let newDataIdx;
          if (reuse && reuse[i] != null) {
            newDataIdx = reuse[i];
            this._data[newDataIdx] = { ...cmd.rows[i] };
          } else {
            newDataIdx = this._data.length;
            this._data.push({ ...cmd.rows[i] });
          }
          ids.push(newDataIdx);
          this._rowOrder.splice(cmd.viewIdx + i, 0, newDataIdx);
          this._rowState.set(newDataIdx, 'inserted');
        }
        cmd._newDataIdxs = ids;
      } else {
        const removed = this._rowOrder.splice(cmd.viewIdx, cmd.rows.length);
        for (const idx of removed) this._rowState.delete(idx);
      }
    } else if (cmd.type === 'deleteRows') {
      if (!isUndo) {
        const removed = [];
        // Capture state+snapshot before mutating order
        for (const i of cmd.viewIdxList) {
          const dataIdx = this._rowOrder[i];
          const state = this._rowState.get(dataIdx);
          const snapshot = { ...this._data[dataIdx] };
          const origKey = this._originalKeys.get(dataIdx);
          if (origKey) snapshot._originalKeyRef = { ...origKey };
          removed.push({ dataIdx, view: i, state, snapshot, origKey });
          // Only "real" rows (not session-inserted) go into deleted history
          if (state !== 'inserted') this._deletedRows.push(snapshot);
          this._rowState.delete(dataIdx);
          this._originalKeys.delete(dataIdx);
          for (const key of Array.from(this._lockedCells)) {
            if (key.startsWith(`${dataIdx}__`)) {
              this._lockedCells.delete(key);
            }
          }
        }
        cmd.removed = removed;
        const set = new Set(cmd.viewIdxList);
        this._rowOrder = this._rowOrder.filter((_, i) => !set.has(i));
      } else {
        const sorted = [...cmd.removed].sort((a, b) => a.view - b.view);
        for (const { dataIdx, view, state, snapshot, origKey } of sorted) {
          this._rowOrder.splice(view, 0, dataIdx);
          if (state !== 'inserted') {
            // Pull this snapshot back out of _deletedRows (last matching ref)
            const di = this._deletedRows.lastIndexOf(snapshot);
            if (di >= 0) this._deletedRows.splice(di, 1);
          }
          if (state) this._rowState.set(dataIdx, state);
          if (origKey) this._originalKeys.set(dataIdx, origKey);
        }
      }
    }
    this._rebuildRowOrderMap();
  },

  _undo() {
    const cmd = this._undoStack.pop();
    if (!cmd) return;
    if (cmd.type === 'edit') {
      for (const ch of cmd.changes) this._data[ch.dataIdx][ch.field] = ch.oldVal;
      this._restorePrevState(cmd.prevState, cmd.prevOriginalKeys);
    } else if (cmd.type === 'compound') {
      for (const ch of cmd.changes) this._data[ch.dataIdx][ch.field] = ch.oldVal;
      this._restorePrevState(cmd.prevState, cmd.prevOriginalKeys);
      if (cmd.struct) this._applyStructural(cmd.struct, true);
    } else if (cmd.type === 'filter') {
      this._filters = this._cloneFilters(cmd.prev);
      this._applySort();
    } else {
      this._applyStructural(cmd, true);
    }
    this._redoStack.push(cmd);
    this._updateSizes();
    this._scheduleRender();
    this._emitChange();
  },

  _redo() {
    const cmd = this._redoStack.pop();
    if (!cmd) return;
    if (cmd.type === 'edit') {
      this._reapplyOriginalKeys(cmd);
      for (const ch of cmd.changes) this._data[ch.dataIdx][ch.field] = ch.newVal;
      this._reapplyModifiedState(cmd.changes);
    } else if (cmd.type === 'compound') {
      if (cmd.struct) this._applyStructural(cmd.struct, false);
      this._reapplyOriginalKeys(cmd);
      for (const ch of cmd.changes) this._data[ch.dataIdx][ch.field] = ch.newVal;
      this._reapplyModifiedState(cmd.changes);
    } else if (cmd.type === 'filter') {
      this._filters = this._cloneFilters(cmd.next);
      this._applySort();
    } else {
      this._applyStructural(cmd, false);
    }
    this._undoStack.push(cmd);
    this._updateSizes();
    this._scheduleRender();
    this._emitChange();
  },

  _restorePrevState(prevState, prevOriginalKeys) {
    if (prevState) {
      for (const [dataIdx, prev] of prevState) {
        if (prev === undefined) this._rowState.delete(dataIdx);
        else this._rowState.set(dataIdx, prev);
      }
    }
    if (prevOriginalKeys) {
      for (const [dataIdx, prev] of prevOriginalKeys) {
        if (prev === undefined) this._originalKeys.delete(dataIdx);
        else this._originalKeys.set(dataIdx, prev);
      }
    }
  },

  _reapplyModifiedState(changes) {
    for (const ch of changes) {
      if (this._rowState.get(ch.dataIdx) !== 'inserted') {
        this._rowState.set(ch.dataIdx, 'modified');
      }
    }
  },

  _reapplyOriginalKeys(cmd) {
    if (!cmd.prevOriginalKeys || this._pkFields.length === 0) return;
    // Re-snapshot original PK from CURRENT row state (which is the pre-redo "original")
    for (const dataIdx of cmd.prevOriginalKeys.keys()) {
      if (!this._originalKeys.has(dataIdx) && this._rowState.get(dataIdx) !== 'inserted') {
        const row = this._data[dataIdx];
        if (row) this._originalKeys.set(dataIdx, this._buildKeyObject(row));
      }
    }
  },

  _clearSelection() {
    if (!this._sel) return;
    const n = this._normalizedSel();
    const changes = [];
    for (let r = n.r0; r <= n.r1; r++) {
      if (this._isPhantomRow(r)) continue;
      for (let c = n.c0; c <= n.c1; c++) {
        if (this._isCellLocked(r, c)) return;
      }
    }
    for (let r = n.r0; r <= n.r1; r++) {
      // 末尾のファントム行は実データを持たないためスキップする
      if (this._isPhantomRow(r)) continue;
      const dataIdx = this._rowOrder[r];
      for (let c = n.c0; c <= n.c1; c++) {
        if (this._isCellLocked(r, c)) continue;
        const col = this._columns[c];
        const oldVal = this._data[dataIdx][col.field];
        if (oldVal !== '' && oldVal !== undefined && oldVal !== null) {
          changes.push({ dataIdx, field: col.field, oldVal, newVal: '' });
        }
      }
    }
    if (changes.length > 0) this._execEdit(changes);
    this._scheduleRender();
  },

  _insertRowAt(viewIdx, count = 1) {
    if (typeof this._isOperationAllowed === 'function' && !this._isOperationAllowed('AddRow')) return;
    const empty = {};
    for (const col of this._columns) empty[col.field] = '';
    const rows = Array.from({ length: count }, () => ({ ...empty }));
    this._execStructural({ type: 'insertRows', viewIdx, rows });
    this._updateSizes();
    this._scheduleRender();
  },

  _deleteSelectedRows() {
    if (typeof this._isOperationAllowed === 'function' && !this._isOperationAllowed('DeleteRow')) return;
    if (!this._sel) return;
    const n = this._normalizedSel();
    const list = [];
    for (let r = n.r0; r <= n.r1; r++) {
      if (typeof this._isRowEditable === 'function' && !this._isRowEditable(r)) return;
      list.push(r);
    }
    this._execStructural({ type: 'deleteRows', viewIdxList: list });
    if (this._rowOrder.length === 0) this._sel = null;
    else {
      const newR = Math.min(n.r0, this._rowOrder.length - 1);
      this._sel = { anchor: { r: newR, c: n.c0 }, focus: { r: newR, c: n.c1 }, type: 'cell' };
    }
    this._updateSizes();
    this._scheduleRender();
  },

  _isInSelection(r, c) {
    if (!this._sel) return false;
    const n = this._normalizedSel();
    return r >= n.r0 && r <= n.r1 && c >= n.c0 && c <= n.c1;
  },};
