import { MIN_COL_WIDTH, DEFAULT_COL_WIDTH } from '../core/constants.js';

/** @mixin eventsMixin */
export const eventsMixin = {
  _onMouseDown(e) {
    if (e.button === 2) return; // context menu handles right click
    if (this._chunkedOp) return; // ignore input during long-running op
    const hit = this._hitTest(e.clientX, e.clientY);
    if (!hit) return;
    this.canvas.focus();
    this._hideContextMenu();

    if (hit.area === 'corner') {
      this._selectAll();
      return;
    }
    if (hit.area === 'colResize') {
      this._mouse = {
        mode: 'resize',
        col: hit.col,
        startX: e.clientX,
        startWidth: this._colWidth(hit.col),
      };
      return;
    }
    if (hit.area === 'colHeader') {
      if (this._allowColumnMove) {
        this._mouse = { mode: 'colMaybeDrag', startCol: hit.col, startX: e.clientX, startY: e.clientY, shiftKey: e.shiftKey };
      } else {
        if (e.shiftKey) {
          this._selectCol(hit.col, { extend: true });
        }
        this._mouse = {
          mode: 'colMaybeSort',
          col: hit.col,
          startX: e.clientX,
          startY: e.clientY,
          shiftKey: e.shiftKey,
        };
      }
      return;
    }
    if (hit.area === 'rowHeader') {
      if (this._rowReorder) {
        this._mouse = { mode: 'rowMaybeDrag', startRow: hit.row, startY: e.clientY };
      } else {
        this._mouse = { mode: 'rowSelect', startRow: hit.row };
        this._selectRow(hit.row, { extend: e.shiftKey });
      }
      return;
    }
    if (hit.area === 'fillHandle') {
      const n = this._normalizedSel();
      this._mouse = { mode: 'fill', baseSel: n };
      return;
    }
    if (hit.area === 'cell') {
      if (this._isActionColumn(hit.col)) return;
      this._commitEdit();
      this._mouse = { mode: 'select' };
      this._selectCell(hit.row, hit.col, { extend: e.shiftKey });
      return;
    }
    if (hit.area === 'filterCell') {
      this._commitEdit();
      this._openFilterDropdown(hit.col);
      return;
    }
  },

  _isActionColumn(colIndex) {
    const type = this._columns[colIndex]?.type;
    return type === 'button' || type === 'link';
  },

  _onClick(e) {
    if (this._chunkedOp) return;
    const hit = this._hitTest(e.clientX, e.clientY);
    if (!hit || hit.area !== 'cell' || !this._isActionColumn(hit.col)) return;
    const col = this._columns[hit.col];
    const row = this._data[this._rowOrder[hit.row]];
    if (row && typeof col.onClick === 'function') col.onClick(row, col.field, hit.row);
  },

  _onMouseMove(e) {
    if (this._mouse) {
      if (this._mouse.mode === 'colMaybeSort') {
        const dx = e.clientX - this._mouse.startX;
        const dy = e.clientY - this._mouse.startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          const col = this._mouse.col;
          const shift = this._mouse.shiftKey;
          const startCol = shift && this._sel ? this._sel.anchor.c : col;
          this._mouse = { mode: 'colSelect', startCol };
          if (!shift) this._selectCol(col);
        }
        return;
      }
      if (this._mouse.mode === 'resize') {
        const dx = e.clientX - this._mouse.startX;
        const w = Math.max(MIN_COL_WIDTH, this._mouse.startWidth + dx);
        this._columns[this._mouse.col].width = w;
        this._updateSizes(true);
        this._scheduleRender();
        return;
      }
      if (this._mouse.mode === 'select' || this._mouse.mode === 'fill') {
        const pos = this._clientToCell(e.clientX, e.clientY);
        this._sel = { ...this._sel, focus: { r: pos.row, c: pos.col } };
        this._scheduleRender();
        return;
      }
      if (this._mouse.mode === 'colSelect') {
        const hit = this._hitTest(e.clientX, e.clientY);
        if (hit && hit.area === 'colHeader') {
          this._sel = {
            anchor: { r: 0, c: this._mouse.startCol },
            focus: { r: this._rowOrder.length - 1, c: hit.col },
            type: 'col'
          };
          this._scheduleRender();
        }
        return;
      }
      if (this._mouse.mode === 'rowSelect') {
        const hit = this._hitTest(e.clientX, e.clientY);
        if (hit && hit.area === 'rowHeader') {
          this._sel = {
            anchor: { r: this._mouse.startRow, c: 0 },
            focus: { r: hit.row, c: this._columns.length - 1 },
            type: 'row'
          };
          this._scheduleRender();
        }
        return;
      }
      if (this._mouse.mode === 'rowMaybeDrag') {
        if (Math.abs(e.clientY - this._mouse.startY) > 4) {
          const dragRow = this._mouse.startRow;
          this._rowDragState = { dragViewIdx: dragRow, insertIdx: dragRow };
          this._mouse = { mode: 'rowDrag', dragRow };
          this.canvas.style.cursor = 'grabbing';
          this._scheduleRender();
        }
        return;
      }
      if (this._mouse.mode === 'rowDrag') {
        this._rowDragState.insertIdx = this._insertIdxAtClientY(e.clientY);
        this._scheduleRender();
        return;
      }
      if (this._mouse.mode === 'colMaybeDrag') {
        const dx = e.clientX - this._mouse.startX;
        const dy = e.clientY - this._mouse.startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          const dragCol = this._mouse.startCol;
          this._colDragState = { dragCol, insertCol: dragCol };
          this._mouse = { mode: 'colDrag', dragCol };
          this.canvas.style.cursor = 'grabbing';
          this._scheduleRender();
        }
        return;
      }
      if (this._mouse.mode === 'colDrag') {
        this._colDragState.insertCol = this._insertColIdxAtClientX(e.clientX);
        this._scheduleRender();
        return;
      }
    }

    // Hover cursor
    const hit = this._hitTest(e.clientX, e.clientY);
    this.canvas.title = '';

    // Column-header hover highlight (repaint only when the hovered col changes)
    const hovCol = hit?.area === 'colHeader' ? hit.col : -1;
    if (hovCol !== this._hover.col) {
      this._hover.col = hovCol;
      this._scheduleRender();
    }

    if (hit?.area === 'colResize') this.canvas.style.cursor = 'col-resize';
    else if (hit?.area === 'fillHandle') this.canvas.style.cursor = 'crosshair';
    else if (hit?.area === 'colHeader' || hit?.area === 'corner') this.canvas.style.cursor = this._allowColumnMove ? 'grab' : 'default';
    else if (hit?.area === 'rowHeader') this.canvas.style.cursor = this._rowReorder ? 'grab' : 'default';
    else if (hit?.area === 'cell' && this._isActionColumn(hit.col)) {
      this.canvas.style.cursor = 'pointer';
      this.canvas.title = '';
    }
    else if (hit?.area === 'cell' && typeof this._isCellEditable === 'function'
        && !this._isCellEditable(hit.row, hit.col)) {
      const style = this._readonlyStyle || {};
      this.canvas.style.cursor = style.cursor || 'not-allowed';
      this.canvas.title = style.tooltip || style.message || '';
    }
    else {
      this.canvas.style.cursor = 'cell';
      this.canvas.title = '';
    }
  },

  _onMouseUp(e) {
    if (!this._mouse) return;
    const mode = this._mouse.mode;
    const mouse = this._mouse;
    if (mode === 'fill') {
      this._applyFill(mouse.baseSel, this._normalizedSel());
    } else if (mode === 'colMaybeSort') {
      this._toggleSort(mouse.col, mouse.shiftKey);
    } else if (mode === 'colMaybeDrag') {
      if (this._mouse.shiftKey) {
        this._selectCol(this._mouse.startCol, { extend: true });
      } else {
        this._toggleSort(this._mouse.startCol, this._mouse.shiftKey);
      }
    } else if (mode === 'colDrag') {
      if (this._colDragState) {
        const { dragCol, insertCol } = this._colDragState;
        if (insertCol !== dragCol && insertCol !== dragCol + 1) {
          this.moveColumn(dragCol, insertCol);
        }
        this._colDragState = null;
      }
      this.canvas.style.cursor = 'grab';
      this._scheduleRender();
    } else if (mode === 'rowMaybeDrag') {
      this._selectRow(mouse.startRow, { extend: e.shiftKey });
    } else if (mode === 'rowDrag') {
      if (this._rowDragState) {
        const { dragViewIdx, insertIdx } = this._rowDragState;
        if (insertIdx !== dragViewIdx && insertIdx !== dragViewIdx + 1) {
          this._execRowReorder(dragViewIdx, insertIdx);
        }
        this._rowDragState = null;
      }
      this.canvas.style.cursor = 'grab';
      this._scheduleRender();
    }
    this._mouse = null;
    if (mode === 'resize') {
      this._rebuildRowLayoutCache();
      this._updateSizes();
      this._scheduleRender();
    }
  },

  _applyFill(srcSel, fullSel) {
    // Fill: extend source values into the area outside src but inside full
    const sR0 = srcSel.r0, sR1 = srcSel.r1, sC0 = srcSel.c0, sC1 = srcSel.c1;
    const srcH = sR1 - sR0 + 1;
    const srcW = sC1 - sC0 + 1;
    const changes = [];

    // A fill is atomic: reject the whole drag when any destination is locked.
    for (let r = fullSel.r0; r <= fullSel.r1; r++) {
      if (this._isPhantomRow(r)) continue;
      for (let c = fullSel.c0; c <= fullSel.c1; c++) {
        if (r >= sR0 && r <= sR1 && c >= sC0 && c <= sC1) continue;
        if (this._isCellLocked(r, c)) return;
      }
    }

    for (let r = fullSel.r0; r <= fullSel.r1; r++) {
      // 末尾のファントム行は実データを持たないため転送先から除外する
      if (this._isPhantomRow(r)) continue;
      for (let c = fullSel.c0; c <= fullSel.c1; c++) {
        if (r >= sR0 && r <= sR1 && c >= sC0 && c <= sC1) continue;
        const srcR = sR0 + ((r - sR0) % srcH + srcH) % srcH;
        const srcC = sC0 + ((c - sC0) % srcW + srcW) % srcW;
        // 転送元がファントム行に当たる場合は複製する値が存在しない
        if (this._isPhantomRow(srcR)) continue;
        const srcDataIdx = this._rowOrder[srcR];
        const srcVal = this._data[srcDataIdx][this._columns[srcC].field];
        const dstDataIdx = this._rowOrder[r];
        const col = this._columns[c];
        const oldVal = this._data[dstDataIdx][col.field];
        if (!this._valuesEqual(oldVal, srcVal)) {
          changes.push({ dataIdx: dstDataIdx, field: col.field, oldVal, newVal: srcVal });
        }
      }
    }
    if (changes.length > 0) this._execEdit(changes);
    this._scheduleRender();
  },

  _insertIdxAtClientY(clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const yScreen = clientY - rect.top;
    const n = this._rowOrder.length;
    if (yScreen <= this._topFixedHeight()) return 0;
    if (yScreen >= this._viewportH) return n;
    const docY = yScreen + this._scrollTop;
    if (this._rowYs && this._rowYs.length >= n + 1) {
      for (let r = 0; r < n; r++) {
        const mid = (this._rowYs[r] + this._rowYs[r + 1]) / 2;
        if (docY < mid) return r;
      }
      return n;
    }
    const rh = this._rowHeight || 24;
    const absY = yScreen - this._topFixedHeight() + this._scrollTop;
    return Math.max(0, Math.min(n, Math.round(absY / rh)));
  },

  _execRowReorder(dragViewIdx, insertIdx) {
    if (typeof this._isRowEditable === 'function' && !this._isRowEditable(dragViewIdx)) return;
    const newOrder = [...this._rowOrder];
    const [dragged] = newOrder.splice(dragViewIdx, 1);
    const finalInsert = insertIdx > dragViewIdx ? insertIdx - 1 : insertIdx;
    newOrder.splice(finalInsert, 0, dragged);
    this._rowOrder = newOrder;
    this._rebuildRowOrderMap();
    this._sort = null;
    this._sel = {
      anchor: { r: finalInsert, c: 0 },
      focus: { r: finalInsert, c: Math.max(0, this._columns.length - 1) },
      type: 'row',
    };
    this._rebuildRowYs();
    this._scheduleRender();
    this._emitChange();
    this._onRowReorder?.(this.getData());
  },

  _colXOriginal(c) {
    let x = this._rowHeaderWidth;
    for (let i = 0; i < c; i++) {
      x += this._columns[i].width || DEFAULT_COL_WIDTH;
    }
    return x;
  },

  _insertColIdxAtClientX(clientX) {
    const rect = this.canvas.getBoundingClientRect();
    const xScreen = clientX - rect.left;
    const n = this._columns.length;
    if (xScreen <= this._rowHeaderWidth) return 0;
    if (xScreen >= this._viewportW) return n;
    const docX = xScreen + this._scrollLeft;

    let targetColIdx = n;
    for (let c = 0; c < n; c++) {
      const mid = (this._colXOriginal(c) + this._colXOriginal(c + 1)) / 2;
      if (docX < mid) {
        targetColIdx = c;
        break;
      }
    }

    if (this._columnMoveSkipHidden) {
      if (targetColIdx < n && this._columns[targetColIdx].visible === false) {
        let leftVisible = -1;
        for (let i = targetColIdx - 1; i >= 0; i--) {
          if (this._columns[i].visible !== false) {
            leftVisible = i + 1;
            break;
          }
        }
        let rightVisible = -1;
        for (let i = targetColIdx; i < n; i++) {
          if (this._columns[i].visible !== false) {
            rightVisible = i;
            break;
          }
        }
        if (leftVisible !== -1 && rightVisible !== -1) {
          const distLeft = docX - this._colX(leftVisible);
          const distRight = this._colX(rightVisible) - docX;
          targetColIdx = distLeft < distRight ? leftVisible : rightVisible;
        } else if (leftVisible !== -1) {
          targetColIdx = leftVisible;
        } else if (rightVisible !== -1) {
          targetColIdx = rightVisible;
        }
      }
    }

    return targetColIdx;
  },

  /**
   * 現在の列の表示順のオリジナルインデックス配列を返す。
   * @returns {number[]} 列の表示順インデックスの配列。
   */
  getColumnOrder() {
    return this._columns.map(c => c._originalIndex);
  },

  /**
   * 列の表示順を手動で設定する。
   * @param {number[]} newOrder - 列のオリジナルインデックス配列。
   */
  setColumnOrder(newOrder) {
    if (this._isDestroyed) return;
    if (this._chunkedOp) return;
    if (!Array.isArray(newOrder) || newOrder.length !== this._columns.length) return;
    const oldColumns = [...this._columns];
    const reordered = [];
    for (const origIdx of newOrder) {
      const col = oldColumns.find(c => c._originalIndex === origIdx);
      if (!col) return;
      reordered.push(col);
    }

    this._columns = reordered;

    if (this._sort) {
      this._sort = this._sort.map(s => {
        const colDef = oldColumns[s.col];
        const newIdx = this._columns.findIndex(c => c === colDef);
        return { col: newIdx === -1 ? s.col : newIdx, dir: s.dir };
      });
    }

    if (this._filters && this._filters.size > 0) {
      const newFilters = new Map();
      for (const [colIdx, spec] of this._filters) {
        const colDef = oldColumns[colIdx];
        const newIdx = this._columns.findIndex(c => c === colDef);
        if (newIdx !== -1) {
          newFilters.set(newIdx, spec);
        }
      }
      this._filters = newFilters;
    }

    if (this._sel) {
      if (this._sel.type === 'col' || this._sel.type === 'cell') {
        const oldAnchorCol = oldColumns[this._sel.anchor.c];
        const oldFocusCol = oldColumns[this._sel.focus.c];
        const newAnchorC = this._columns.findIndex(c => c === oldAnchorCol);
        const newFocusC = this._columns.findIndex(c => c === oldFocusCol);
        if (newAnchorC !== -1 && newFocusC !== -1) {
          this._sel.anchor.c = newAnchorC;
          this._sel.focus.c = newFocusC;
        } else {
          this._sel = null;
        }
      }
    }

    this._rebuildColCache();
    this._invalidateStyleCache();
    this._updateSizes();
    this._scheduleRender();
  },

  /**
   * 指定した列を新しい位置に移動する。
   */
  moveColumn(fromIndex, toIndex) {
    if (this._chunkedOp) return;
    const n = this._columns.length;
    if (fromIndex < 0 || fromIndex >= n) return;
    if (toIndex < 0 || toIndex > n) return;
    if (toIndex === fromIndex || toIndex === fromIndex + 1) return;

    const oldColumns = [...this._columns];
    const newColumns = [...this._columns];
    const [dragged] = newColumns.splice(fromIndex, 1);
    const finalInsert = toIndex > fromIndex ? toIndex - 1 : toIndex;
    newColumns.splice(finalInsert, 0, dragged);

    this._columns = newColumns;

    if (this._sort) {
      this._sort = this._sort.map(s => {
        const colDef = oldColumns[s.col];
        const newIdx = this._columns.findIndex(c => c === colDef);
        return { col: newIdx === -1 ? s.col : newIdx, dir: s.dir };
      });
    }

    if (this._filters && this._filters.size > 0) {
      const newFilters = new Map();
      for (const [colIdx, spec] of this._filters) {
        const colDef = oldColumns[colIdx];
        const newIdx = this._columns.findIndex(c => c === colDef);
        if (newIdx !== -1) {
          newFilters.set(newIdx, spec);
        }
      }
      this._filters = newFilters;
    }

    if (this._sel) {
      if (this._sel.type === 'col' || this._sel.type === 'cell') {
        const oldAnchorCol = oldColumns[this._sel.anchor.c];
        const oldFocusCol = oldColumns[this._sel.focus.c];
        const newAnchorC = this._columns.findIndex(c => c === oldAnchorCol);
        const newFocusC = this._columns.findIndex(c => c === oldFocusCol);
        if (newAnchorC !== -1 && newFocusC !== -1) {
          this._sel.anchor.c = newAnchorC;
          this._sel.focus.c = newFocusC;
        } else {
          this._sel = null;
        }
      }
    }

    this._rebuildColCache();
    this._invalidateStyleCache();
    this._updateSizes();
    this._scheduleRender();

    this._onColumnMoved?.(fromIndex, toIndex);
  },

  _onDblClick(e) {
    const hit = this._hitTest(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.area === 'cell') {
      if (!this._isActionColumn(hit.col)
          && (!this._permissionsActive || this._isRowEditable(hit.row))) {
        this.openRowEditModal(hit.row);
      }
    }
    else if (hit.area === 'colResize') {
      // Auto-fit (rough): measure widest text
      this._autoFitColumn(hit.col);
    }
  },

  _autoFitColumn(c) {
    let max = 50;
    const col = this._columns[c];
    const isPK = this._pkFields?.includes(col.field);
    for (let r = 0; r < this._rowOrder.length; r++) {
      const dataIdx = this._rowOrder[r];
      const row = this._data[dataIdx];
      const v = row[col.field];
      if (v == null) continue;
      const t = this._formatValue(v, col);

      let font = this._cellFont;
      if (this._onDrawCellAffectsLayout && this._onDrawCell) {
        const rowSty = this._rowStyle ? this._safeStyle(this._rowStyle, row, r) : null;
        let colSty = null;
        if (col.cellStyle) {
          if (col.cellStyleCacheable) {
            const cache = col._styleCache ??= new Map();
            if (cache.has(v)) {
              colSty = cache.get(v);
            } else {
              colSty = this._safeStyle(col.cellStyle, v, row, r);
              if (cache.size > 2000) cache.clear();
              cache.set(v, colSty);
            }
          } else {
            colSty = this._safeStyle(col.cellStyle, v, row, r);
          }
        }
        const ov = this._cellOverrides.size > 0
          ? this._cellOverrides.get(dataIdx + ',' + c)
          : null;
        const merged = this._mergeStyles(rowSty, colSty, ov);

        const styleObj = {
          font: merged?.font,
          bold: merged?.bold,
          italic: merged?.italic,
          backColor: merged?.bg,
          foreColor: merged?.color,
          align: merged?.align
        };
        try {
          this._onDrawCell(this.ctx, r, c, v, styleObj);
        } catch (err) {
          console.error(err);
        }
        font = this._fontFor({
          font: styleObj.font,
          bold: styleObj.bold,
          italic: styleObj.italic
        });
      }

      const w = this._measureTextCached(t, font);
      if (w > max) max = w;
    }
    // PK headers render bold and have a 4px left stripe + ~2px gap.
    const headerFont = isPK
      ? (/^\s*bold\b/i.test(this._headerFont) ? this._headerFont : 'bold ' + this._headerFont)
      : this._headerFont;
    const hw = this._measureTextCached(col.header ?? col.field, headerFont);
    const extra = isPK ? 26 : 20; // stripe + a bit more breathing room
    max = Math.max(max, hw) + extra;
    this._columns[c].width = Math.ceil(max);
    this._updateSizes();
    this._scheduleRender();
  },

  _onContextMenu(e) {
    e.preventDefault();
    const hit = this._hitTest(e.clientX, e.clientY);
    if (!hit) return;
    this.canvas.focus();

    // Move selection to clicked target if it's outside current selection
    if (hit.area === 'cell') {
      if (!this._sel || !this._isInSelection(hit.row, hit.col)) {
        this._selectCell(hit.row, hit.col);
      }
    } else if (hit.area === 'rowHeader') {
      if (!this._sel || hit.row < this._normalizedSel().r0 || hit.row > this._normalizedSel().r1) {
        this._selectRow(hit.row);
      }
    } else if (hit.area === 'colHeader') {
      if (!this._sel || hit.col < this._normalizedSel().c0 || hit.col > this._normalizedSel().c1) {
        this._selectCol(hit.col);
      }
    }

    this._showContextMenu(e.clientX, e.clientY, hit);
  },

  _onKeyDown(e) {
    if (this._edit) return;
    if (this._chunkedOp) return; // Esc is handled by the chunked runner

    const ctrl = e.ctrlKey || e.metaKey;

    // Undo/Redo
    if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); this._undo(); return; }
    if (ctrl && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault(); this._redo(); return;
    }
    if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); this._selectAll(); return; }

    // Ctrl+Arrow: jump to the edge of the data block (Excel-like)
    if (ctrl && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      this._jumpToDataEdge(dr, dc, e.shiftKey);
      return;
    }

    // Navigation
    if (e.key === 'ArrowUp') { e.preventDefault(); this._moveSelection(-1, 0, e.shiftKey); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); this._moveSelection(1, 0, e.shiftKey); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); this._moveSelection(0, -1, e.shiftKey); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); this._moveSelection(0, 1, e.shiftKey); return; }
    if (e.key === 'Tab') { e.preventDefault(); this._moveSelection(0, e.shiftKey ? -1 : 1); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (this._sel) this._startEdit(this._sel.anchor.r, this._sel.anchor.c);
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      if (this._sel) this._startEdit(this._sel.anchor.r, this._sel.anchor.c);
      return;
    }
    if (e.key === 'Home') {
      e.preventDefault();
      if (ctrl) this._selectCell(0, 0);
      else if (this._sel) this._selectCell(this._sel.focus.r, 0, { extend: e.shiftKey });
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      if (ctrl) this._selectCell(this._rowOrder.length - 1, this._columns.length - 1);
      else if (this._sel) this._selectCell(this._sel.focus.r, this._columns.length - 1, { extend: e.shiftKey });
      return;
    }
    if (e.key === 'PageDown') {
      e.preventDefault();
      const rows = Math.floor((this._viewportH - this._topFixedHeight()) / this._rowHeight);
      this._moveSelection(rows, 0, e.shiftKey);
      return;
    }
    if (e.key === 'PageUp') {
      e.preventDefault();
      const rows = Math.floor((this._viewportH - this._topFixedHeight()) / this._rowHeight);
      this._moveSelection(-rows, 0, e.shiftKey);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this._clearSelection();
      return;
    }

    // Printable key starts edit
    if (!ctrl && !e.altKey && e.key.length === 1 && this._sel) {
      e.preventDefault();
      this._startEdit(this._sel.anchor.r, this._sel.anchor.c, e.key);
    }
  },

  // Excel-like Ctrl+Arrow: from inside a data run move to its far edge;
  // from an empty cell (or a run edge) skip to the next data cell, falling
  // back to the grid edge. Phantom rows are excluded.
  _jumpToDataEdge(dr, dc, extend) {
    const maxR = this._rowOrder.length - 1;
    const maxC = this._columns.length - 1;
    if (maxR < 0 || maxC < 0) return;
    if (!this._sel) { this._selectCell(0, 0); return; }
    const base = extend ? this._sel.focus : this._sel.anchor;
    let r = Math.max(0, Math.min(base.r, maxR));
    let c = Math.max(0, Math.min(base.c, maxC));
    const inBounds = (rr, cc) => rr >= 0 && rr <= maxR && cc >= 0 && cc <= maxC;
    const isEmpty = (rr, cc) => {
      if (!inBounds(rr, cc)) return true;
      const row = this._data[this._rowOrder[rr]];
      const v = row?.[this._columns[cc].field];
      return v === undefined || v === null || v === '';
    };
    if (inBounds(r + dr, c + dc) && !isEmpty(r, c) && !isEmpty(r + dr, c + dc)) {
      // Inside a data run — advance to its far edge
      while (inBounds(r + dr, c + dc) && !isEmpty(r + dr, c + dc)) { r += dr; c += dc; }
    } else {
      // On an empty cell or at a run edge — skip to the next data cell
      r += dr; c += dc;
      while (inBounds(r, c) && isEmpty(r, c)) { r += dr; c += dc; }
      if (!inBounds(r, c)) {
        r = Math.max(0, Math.min(r, maxR));
        c = Math.max(0, Math.min(c, maxC));
      }
    }
    this._selectCell(r, c, { extend });
  },};
