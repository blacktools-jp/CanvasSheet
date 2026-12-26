import { DEFAULT_COL_WIDTH, RESIZE_HIT, FILL_HANDLE_SIZE } from './constants.js';

/** @mixin layoutMixin */
export const layoutMixin = {
  _topFixedHeight() {
    return this._headerHeight + (this._filteringMode === 'on' ? this._filterRowHeight : 0);
  },

  _updateSizes(skipPrecompute = false) {
    this._rebuildColCache();
    if (!skipPrecompute) {
      this._rebuildRowLayoutCache();
    } else {
      this._rebuildRowYs();
    }
    const rect = this.scroller.getBoundingClientRect();
    this._dpr = Math.max(1, window.devicePixelRatio || 1);
    this._viewportW = Math.max(0, Math.floor(rect.width));
    this._viewportH = Math.max(0, Math.floor(rect.height));

    const tw = Math.max(this._viewportW, this._totalWidth());
    const th = Math.max(this._viewportH, this._totalHeight());
    const twStr = tw + 'px';
    const thStr = th + 'px';
    if (this.canvasHost.style.width !== twStr) this.canvasHost.style.width = twStr;
    if (this.canvasHost.style.height !== thStr) this.canvasHost.style.height = thStr;

    const vwStr = this._viewportW + 'px';
    const vhStr = this._viewportH + 'px';
    if (this.canvas.style.width !== vwStr) this.canvas.style.width = vwStr;
    if (this.canvas.style.height !== vhStr) this.canvas.style.height = vhStr;

    const cw = Math.round(this._viewportW * this._dpr);
    const ch = Math.round(this._viewportH * this._dpr);
    if (this.canvas.width !== cw) this.canvas.width = cw;
    if (this.canvas.height !== ch) this.canvas.height = ch;
    this.ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
  },

  _colWidth(c) {
    const col = this._columns[c];
    if (!col) return 0;
    if (col.visible === false) return 0;
    return col.width || DEFAULT_COL_WIDTH;
  },

  _rebuildColCache() {
    const n = this._columns.length;
    const xs = new Float64Array(n + 1);
    let x = this._rowHeaderWidth;
    for (let i = 0; i < n; i++) {
      xs[i] = x;
      x += this._colWidth(i);
    }
    xs[n] = x;
    this._colXCache = xs;
    this._totalWidthCache = x;
  },

  _rebuildRowOrderMap() {
    this._rowOrderMap = new Map();
    const order = this._rowOrder;
    for (let i = 0; i < order.length; i++) {
      this._rowOrderMap.set(order[i], i);
    }
  },

  _hasWrapText() {
    for (const col of this._columns) if (col.wrapText) return true;
    return false;
  },

  _rebuildRowLayoutCache() {
    // Fast path: without wrapText columns every row is baseRowHeight, so row
    // geometry is pure arithmetic — skip the O(rows×cols) measurement pass and
    // keep _rowHeights/_rowYs null (all consumers fall back to arithmetic).
    if (!this._hasWrapText()) {
      this._rowHeights = null;
      if (this._cellTextLines.size > 0) this._cellTextLines.clear();
      this._rebuildRowYs();
      return;
    }
    const dataLen = this._data.length;
    this._rowHeights = new Float64Array(dataLen);
    this._cellTextLines.clear();

    for (let dataIdx = 0; dataIdx < dataLen; dataIdx++) {
      this._precomputeRowHeight(dataIdx);
    }
    this._rebuildRowYs();
  },

  _precomputeRowHeight(dataIdx) {
    if (!this._rowHeights) return;
    const row = this._data[dataIdx];
    if (!row) {
      this._rowHeights[dataIdx] = this._baseRowHeight || this._rowHeight;
      return;
    }
    const baseH = this._baseRowHeight || this._rowHeight;
    const viewRow = this._rowOrderMap ? this._rowOrderMap.get(dataIdx) ?? -1 : -1;
    let maxLines = 1;

    for (let c = 0; c < this._columns.length; c++) {
      const col = this._columns[c];
      if (viewRow >= 0 && typeof this._isCellHidden === 'function'
          && this._isCellHidden(viewRow, c)) {
        this._cellTextLines.delete(`${dataIdx},${c}`);
        continue;
      }
      const val = row[col.field];
      if (val === undefined || val === null || val === '') {
        this._cellTextLines.delete(`${dataIdx},${c}`);
        continue;
      }

      if (col.wrapText) {
        const text = this._formatValue(val, col);
        const limitW = col.width - 12;
        let font = this._cellFont;
        if (this._onDrawCellAffectsLayout && this._onDrawCell) {
          const r = viewRow;
          if (r !== -1) {
            const rowSty = this._rowStyle ? this._safeStyle(this._rowStyle, row, r) : null;
            let colSty = null;
            if (col.cellStyle) {
              if (col.cellStyleCacheable) {
                const cache = col._styleCache ??= new Map();
                if (cache.has(val)) {
                  colSty = cache.get(val);
                } else {
                  colSty = this._safeStyle(col.cellStyle, val, row, r);
                  if (cache.size > 2000) cache.clear();
                  cache.set(val, colSty);
                }
              } else {
                colSty = this._safeStyle(col.cellStyle, val, row, r);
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
              this._onDrawCell(this.ctx, r, c, val, styleObj);
            } catch (err) {
              console.error(err);
            }
            font = this._fontFor({
              font: styleObj.font,
              bold: styleObj.bold,
              italic: styleObj.italic
            });
          }
        }
        const lines = this._splitTextIntoLines(text, limitW, font);
        this._cellTextLines.set(`${dataIdx},${c}`, lines);
        if (lines.length > maxLines) {
          maxLines = lines.length;
        }
      } else {
        this._cellTextLines.delete(`${dataIdx},${c}`);
      }
    }
    this._rowHeights[dataIdx] = baseH * maxLines;
  },

  _rebuildRowYs() {
    // Uniform-height mode: no prefix-sum table needed, _rowY()/_totalHeight()
    // compute positions arithmetically.
    if (!this._rowHeights) {
      this._rowYs = null;
      this._totalHeightCache = null;
      return;
    }
    const displayLen = this._displayRowCount();
    const rowYs = new Float64Array(displayLen + 1);
    let currentY = this._topFixedHeight();
    const baseH = this._baseRowHeight || this._rowHeight;

    for (let r = 0; r < displayLen; r++) {
      rowYs[r] = currentY;
      if (this._isPhantomRow(r)) {
        currentY += baseH;
      } else {
        const dataIdx = this._rowOrder[r];
        const h = this._rowHeights[dataIdx] ?? baseH;
        currentY += h;
      }
    }
    rowYs[displayLen] = currentY;
    this._rowYs = rowYs;
    this._totalHeightCache = currentY;
  },

  _splitTextIntoLines(text, limitW, font) {
    if (!text) return [];
    if (limitW <= 0) return [text];
    const parts = text.split(/\r?\n/);
    const lines = [];

    for (const part of parts) {
      if (part === '') {
        lines.push('');
        continue;
      }
      let start = 0;
      const len = part.length;
      while (start < len) {
        const remaining = part.slice(start);
        const wRem = this._measureTextCached(remaining, font);
        if (wRem <= limitW) {
          lines.push(remaining);
          break;
        }
        let low = 1;
        let high = len - start;
        let fitCount = 1;
        while (low <= high) {
          const mid = (low + high) >> 1;
          const testStr = part.slice(start, start + mid);
          const w = this._measureTextCached(testStr, font);
          if (w <= limitW) {
            fitCount = mid;
            low = mid + 1;
          } else {
            high = mid - 1;
          }
        }
        lines.push(part.slice(start, start + fitCount));
        start += fitCount;
      }
    }
    return lines;
  },

  _syncA11y() {
    if (!this._sel || !this._a11yEl) return;
    const { anchor } = this._sel;
    const dataIdx = this._rowOrder[anchor.r];
    const row = this._data[dataIdx];
    if (!row) return;
    const col = this._columns[anchor.c];
    if (!col) return;
    const value = typeof this._getCellDisplayValue === 'function'
      ? this._getCellDisplayValue(anchor.r, anchor.c)
      : row[col.field];
    const text = value == null ? '' : this._formatValue(value, col);

    if (this._lastA11yCell &&
        this._lastA11yCell.r === anchor.r &&
        this._lastA11yCell.c === anchor.c &&
        this._lastA11yCell.text === text) {
      return;
    }
    this._lastA11yCell = { r: anchor.r, c: anchor.c, text };

    // Dynamic assertion to aria-live region (safe, non-focus-disruptive screen reader focus)
    this._a11yEl.textContent = `${col.header || ''}列 ${anchor.r + 1}行目: ${text}`;
  },

  _colX(c) {
    return this._colXCache ? this._colXCache[c] : this._rowHeaderWidth;
  },

  _rowY(r) {
    return this._rowYs ? this._rowYs[r] : this._topFixedHeight() + r * (this._baseRowHeight || this._rowHeight);
  },

  _totalWidth() {
    return this._totalWidthCache != null
      ? this._totalWidthCache
      : this._rowHeaderWidth;
  },

  _totalHeight() {
    if (this._totalHeightCache != null) return this._totalHeightCache;
    return this._topFixedHeight() + this._displayRowCount() * (this._baseRowHeight || this._rowHeight);
  },

  _displayRowCount() {
    return this._rowOrder.length + (this._appendEmptyRow ? 1 : 0);
  },

  _isPhantomRow(viewIdx) {
    return this._appendEmptyRow && viewIdx >= this._rowOrder.length;
  },

  _visibleRowRange() {
    const displayLen = this._displayRowCount();
    if (displayLen === 0) return [0, -1];

    const start = this._scrollTop + this._topFixedHeight();
    const end = start + Math.max(0, this._viewportH - this._topFixedHeight());

    let first = 0;
    if (this._rowYs && this._rowYs.length > 0) {
      let low = 0;
      let high = displayLen - 1;
      while (low <= high) {
        const mid = (low + high) >> 1;
        const nextY = this._rowY(mid + 1);
        if (nextY > start) {
          first = mid;
          high = mid - 1;
        } else {
          low = mid + 1;
        }
      }
    } else {
      first = Math.max(0, Math.floor(this._scrollTop / (this._baseRowHeight || this._rowHeight)));
    }

    let last = first;
    if (this._rowYs && this._rowYs.length > 0) {
      let low = first;
      let high = displayLen - 1;
      while (low <= high) {
        const mid = (low + high) >> 1;
        const y = this._rowY(mid);
        if (y < end) {
          last = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
    } else {
      last = Math.min(displayLen - 1, Math.ceil((this._scrollTop + this._viewportH) / (this._baseRowHeight || this._rowHeight)));
    }

    return [first, last];
  },

  _visibleColRange() {
    const n = this._columns.length;
    if (n === 0) return [0, -1];
    const xs = this._colXCache;
    if (!xs) return [0, n - 1];
    const startDoc = this._scrollLeft + this._rowHeaderWidth;
    const endDoc = this._scrollLeft + Math.max(this._rowHeaderWidth, this._viewportW);
    // first: smallest i whose right edge is past the viewport start
    let first = n - 1;
    let lo = 0, hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid + 1] > startDoc) { first = mid; hi = mid - 1; }
      else lo = mid + 1;
    }
    // last: largest i whose left edge is before the viewport end
    let last = first;
    lo = first; hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= endDoc) { last = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return [first, last];
  },

  // Column index at document X (row-header width included), or -1 outside.
  _colAtX(docX) {
    const xs = this._colXCache;
    const n = this._columns.length;
    if (!xs || n === 0 || docX < xs[0] || docX >= xs[n]) return -1;
    let lo = 0, hi = n - 1, c = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= docX) { c = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return c;
  },

  // Display row index at document Y (top fixed area included), or -1 outside.
  // Handles both variable-height (_rowYs) and uniform arithmetic layouts.
  _rowAtY(docY) {
    const len = this._displayRowCount();
    if (len === 0) return -1;
    const ys = this._rowYs;
    if (ys) {
      if (docY < ys[0] || docY >= ys[len]) return -1;
      let lo = 0, hi = len - 1, r = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (ys[mid] <= docY) { r = mid; lo = mid + 1; }
        else hi = mid - 1;
      }
      return r;
    }
    const baseH = this._baseRowHeight || this._rowHeight;
    const r = Math.floor((docY - this._topFixedHeight()) / baseH);
    return r >= 0 && r < len ? r : -1;
  },

  _hitTest(clientX, clientY) {
    // Simple one-slot cache invalidated by scroll/viewport changes
    const cache = this._hitCache;
    if (cache && cache.cx === clientX && cache.cy === clientY &&
        cache.sl === this._scrollLeft && cache.st === this._scrollTop &&
        cache.vw === this._viewportW && cache.vh === this._viewportH) {
      return cache.r;
    }
    const result = this._hitTestUncached(clientX, clientY);
    this._hitCache = {
      cx: clientX, cy: clientY,
      sl: this._scrollLeft, st: this._scrollTop,
      vw: this._viewportW, vh: this._viewportH,
      r: result,
    };
    return result;
  },

  _hitTestUncached(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || y < 0 || x > this._viewportW || y > this._viewportH) return null;

    const isHeaderY = y < this._headerHeight;
    const isFilterY = this._filteringMode === 'on'
      && y >= this._headerHeight && y < this._topFixedHeight();
    const isHeaderX = x < this._rowHeaderWidth;

    if (isHeaderX && isHeaderY) return { area: 'corner', x, y };
    if (isHeaderX && isFilterY) return { area: 'filterCorner', x, y };

    // Column header
    if (isHeaderY) {
      const n = this._columns.length;
      const xs = this._colXCache;
      const docX = x + this._scrollLeft;
      const i = this._colAtX(docX);
      if (i >= 0) {
        if (i > 0 && docX <= xs[i] + RESIZE_HIT) return { area: 'colResize', col: i - 1, x, y };
        if (docX >= xs[i + 1] - RESIZE_HIT) return { area: 'colResize', col: i, x, y };
        return { area: 'colHeader', col: i, x, y };
      }
      // Past last column boundary
      if (n > 0 && xs && docX >= xs[n] - RESIZE_HIT && docX <= xs[n] + RESIZE_HIT) {
        return { area: 'colResize', col: n - 1, x, y };
      }
      return null;
    }

    // Filter row cell
    if (isFilterY) {
      const i = this._colAtX(x + this._scrollLeft);
      if (i >= 0) return { area: 'filterCell', col: i, x, y };
      return null;
    }

    // Row header
    if (isHeaderX) {
      const r = this._rowAtY(y + this._scrollTop);
      if (r >= 0) return { area: 'rowHeader', row: r, x, y };
      return null;
    }

    // Fill handle hit — check first so it works at boundaries
    if (this._sel) {
      const norm = this._normalizedSel();
      const hx = this._colX(norm.c1) + this._colWidth(norm.c1) - this._scrollLeft;
      const hy = this._rowY(norm.r1 + 1) - this._scrollTop;
      const pad = FILL_HANDLE_SIZE + 1;
      if (x >= hx - pad && x <= hx + pad && y >= hy - pad && y <= hy + pad) {
        return { area: 'fillHandle', x, y };
      }
    }

    // Cell
    const col = this._colAtX(x + this._scrollLeft);
    const row = this._rowAtY(y + this._scrollTop);
    if (col < 0 || row < 0) return null;

    return { area: 'cell', row, col, x, y };
  },

  _clientToCell(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.min(Math.max(0, clientX - rect.left), this._viewportW - 1);
    const y = Math.min(Math.max(0, clientY - rect.top), this._viewportH - 1);
    const docX = Math.max(this._rowHeaderWidth, x + this._scrollLeft);
    const docY = Math.max(this._topFixedHeight(), y + this._scrollTop);
    let col = this._colAtX(docX);
    if (col < 0) col = docX < this._colX(0) ? 0 : this._columns.length - 1;
    let row = this._rowAtY(docY);
    if (row < 0) row = docY < this._rowY(0) ? 0 : this._displayRowCount() - 1;
    row = Math.max(0, Math.min(this._displayRowCount() - 1, row));
    col = Math.max(0, Math.min(this._columns.length - 1, col));
    return { row, col };
  },

  _markDirty() { this._dirty = true; },
};
