/** @mixin clipboardMixin */
export const clipboardMixin = {
  async _handleCopy(e) {
    if (!this._sel || this._chunkedOp) return;
    const n = this._normalizedSel();
    const tsv = this._buildTSV(n);
    const html = this._buildHTML(n);
    this._lastCopy = {
      selType: this._sel.type,
      tsv,
      srcH: n.r1 - n.r0 + 1,
      srcW: n.c1 - n.c0 + 1,
    };
    e.preventDefault();
    if (e.clipboardData) {
      e.clipboardData.setData('text/plain', tsv);
      e.clipboardData.setData('text/html', html);
    } else if (navigator.clipboard?.write) {
      try {
        const item = new ClipboardItem({
          'text/plain': new Blob([tsv], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        });
        await navigator.clipboard.write([item]);
      } catch {
        await navigator.clipboard.writeText(tsv);
      }
    }
  },

  async _handleCut(e) {
    if (!this._sel) return;
    await this._handleCopy(e);
    this._clearSelection();
  },

  _handlePaste(e) {
    if (!this._sel || this._chunkedOp) return;

    if (this._onPaste) {
      try {
        const selections = this.getSelections();
        const res = this._onPaste(e, selections);
        if (res === false) {
          e.preventDefault();
          return;
        }
      } catch (err) {
        console.error("CanvasSheet options.onPaste error:", err);
      }
    }

    e.preventDefault();
    let text = '';
    if (e.clipboardData) text = e.clipboardData.getData('text/plain');
    if (!text) return;
    const matrix = this._parseTSV(text);
    if (matrix.length === 0) return;
    // Excel-like: row-selector copy → paste = insert rows
    if (this._lastCopy
        && this._lastCopy.selType === 'row'
        && this._lastCopy.tsv === text) {
      this._pasteInsert(matrix);
    } else {
      this._pasteMatrix(matrix);
    }
  },

  _pasteInsert(matrix) {
    if (!this._sel) return;
    const n = this._normalizedSel();
    const viewIdx = Math.min(n.r0, this._rowOrder.length);
    if (viewIdx >= this._rowOrder.length
        && this._permissionsActive
        && !this._isNewRowEditable()) return;
    if (this._permissionsActive && viewIdx < this._rowOrder.length
        && !this._isRowEditable(viewIdx)) return;
    const pasteWidth = Math.min(this._columns.length, Math.max(...matrix.map(row => row.length)));
    if (viewIdx < this._rowOrder.length) {
      for (let c = 0; c < pasteWidth; c++) {
        if (this._isCellLocked(viewIdx, c)) return;
      }
    }
    const empty = {};
    for (const col of this._columns) empty[col.field] = '';
    const newRows = matrix.map((srcRow) => {
      const row = { ...empty };
      const w = Math.min(this._columns.length, srcRow.length);
      for (let dc = 0; dc < w; dc++) {
        const col = this._columns[dc];
        row[col.field] = this._parseInputValue(srcRow[dc] ?? '', col);
      }
      return row;
    });
    this._execStructural({ type: 'insertRows', viewIdx, rows: newRows });
    this._sel = {
      anchor: { r: viewIdx, c: 0 },
      focus: { r: viewIdx + newRows.length - 1, c: this._columns.length - 1 },
      type: 'row',
    };
    this._updateSizes();
    this._scheduleRender();
  },

  _buildTSV(n) {
    const lines = [];
    for (let r = n.r0; r <= n.r1; r++) {
      const dataIdx = this._rowOrder[r];
      const row = this._data[dataIdx];
      const parts = [];
      for (let c = n.c0; c <= n.c1; c++) {
        const col = this._columns[c];
        const v = typeof this._isCellHidden === 'function' && this._isCellHidden(r, c)
          ? undefined
          : row?.[col.field];
        const s = v == null || v === ''
          ? ''
          : this._formatValue(v, col);
        parts.push(this._tsvEscape(s));
      }
      lines.push(parts.join('\t'));
    }
    return lines.join('\r\n');
  },

  _buildHTML(n) {
    const esc = (s) => String(s).replace(/[&<>"]/g, ch => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]
    ));
    let html = '<table>';
    for (let r = n.r0; r <= n.r1; r++) {
      html += '<tr>';
      const dataIdx = this._rowOrder[r];
      const row = this._data[dataIdx];
      for (let c = n.c0; c <= n.c1; c++) {
        const v = typeof this._isCellHidden === 'function' && this._isCellHidden(r, c)
          ? undefined
          : row?.[this._columns[c].field];
        html += `<td>${v == null ? '' : esc(this._formatValue(v, this._columns[c]))}</td>`;
      }
      html += '</tr>';
    }
    html += '</table>';
    return html;
  },

  _tsvEscape(v) {
    if (v == null) return '';
    const s = typeof v === 'object' && v instanceof Date
      ? v.toISOString()
      : String(v);
    if (/[\t\r\n"]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  },

  _parseTSV(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else { inQuotes = false; }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === '\t') { row.push(field); field = ''; }
        else if (ch === '\r') { /* skip */ }
        else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
        else field += ch;
      }
    }
    if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
    while (rows.length > 0 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
    return rows;
  },

  _computePasteShape(matrix) {
    const n = this._normalizedSel();
    const selH = n.r1 - n.r0 + 1;
    const selW = n.c1 - n.c0 + 1;
    const srcH = matrix.length;
    const srcW = Math.max(...matrix.map(r => r.length));
    let repH = 1, repW = 1;
    if (srcH === 1 && srcW === 1) { repH = selH; repW = selW; }
    else if (selH % srcH === 0 && selW % srcW === 0 && (selH > srcH || selW > srcW)) {
      repH = selH / srcH; repW = selW / srcW;
    }
    return { n, srcH, srcW, totalH: srcH * repH, totalW: srcW * repW };
  },

  _pasteMatrix(matrix) {
    if (!this._sel) return;
    if (this._chunkedOp) return; // ignore while a chunked op runs
    const shape = this._computePasteShape(matrix);
    const totalCells = shape.totalH * shape.totalW;
    if (this._chunkThreshold > 0 && totalCells > this._chunkThreshold) {
      return this._pasteMatrixChunked(matrix, shape);
    }
    const { n, srcH, srcW, totalH, totalW } = shape;
    const startR = n.r0;
    const startC = n.c0;

    // Check if any cell in the target area is locked. If so, abort!
    for (let dr = 0; dr < totalH; dr++) {
      const r = startR + dr;
      if (r >= this._rowOrder.length) {
        if (this._permissionsActive && !this._isNewRowEditable()) return;
        continue;
      }
      for (let dc = 0; dc < totalW; dc++) {
        const c = startC + dc;
        if (c >= this._columns.length) break;
        if (this._isCellLocked(r, c)) {
          return; // Abort entire paste!
        }
      }
    }

    // Auto-extend rows if paste would go past the bottom
    const requiredRows = startR + totalH;
    const currentRows = this._rowOrder.length;
    let insertCmd = null;
    if (requiredRows > currentRows) {
      const addCount = requiredRows - currentRows;
      const empty = {};
      for (const col of this._columns) empty[col.field] = '';
      const newRows = Array.from({ length: addCount }, () => ({ ...empty }));
      insertCmd = { type: 'insertRows', viewIdx: currentRows, rows: newRows };
      this._applyStructural(insertCmd, false);
    }

    const changes = [];
    const prevState = new Map();
    for (let dr = 0; dr < totalH; dr++) {
      const r = startR + dr;
      if (r >= this._rowOrder.length) break;
      const dataIdx = this._rowOrder[r];
      const srcRow = matrix[dr % srcH];
      for (let dc = 0; dc < totalW; dc++) {
        const c = startC + dc;
        if (c >= this._columns.length) break;
        const raw = srcRow[dc % srcW] ?? '';
        const col = this._columns[c];
        const newVal = this._parseInputValue(raw, col);
        const oldVal = this._data[dataIdx][col.field];
        if (!this._valuesEqual(oldVal, newVal)) {
          if (!prevState.has(dataIdx)) prevState.set(dataIdx, this._rowState.get(dataIdx));
          changes.push({ dataIdx, field: col.field, oldVal, newVal });
        }
      }
    }

    for (const ch of changes) {
      this._data[ch.dataIdx][ch.field] = ch.newVal;
      if (this._rowState.get(ch.dataIdx) !== 'inserted') {
        this._rowState.set(ch.dataIdx, 'modified');
      }
    }

    if (insertCmd || changes.length > 0) {
      this._undoStack.push({ type: 'compound', struct: insertCmd, changes, prevState });
      this._redoStack = [];
      if (this._undoStack.length > 200) this._undoStack.shift();
      this._emitChange();
    }

    if (insertCmd || changes.length > 0) {
      this._sel = {
        anchor: { r: startR, c: startC },
        focus: {
          r: Math.min(this._rowOrder.length - 1, startR + totalH - 1),
          c: Math.min(this._columns.length - 1, startC + totalW - 1),
        },
        type: 'cell'
      };
    }
    this._maybeReapplySortFilter(changes);
    this._updateSizes();
    this._scheduleRender();
  },

  async _pasteMatrixChunked(matrix, shape, options = {}) {
    const { n, srcH, srcW, totalH, totalW } = shape;
    const startR = n.r0;
    const startC = n.c0;

    // Check if any cell in the target area is locked. If so, abort!
    for (let dr = 0; dr < totalH; dr++) {
      const r = startR + dr;
      if (r >= this._rowOrder.length) {
        if (this._permissionsActive && !this._isNewRowEditable()) return;
        continue;
      }
      for (let dc = 0; dc < totalW; dc++) {
        const c = startC + dc;
        if (c >= this._columns.length) break;
        if (this._isCellLocked(r, c)) {
          return; // Abort entire paste!
        }
      }
    }

    // Auto-extend rows synchronously (fast, single splice)
    const requiredRows = startR + totalH;
    let insertCmd = null;
    if (requiredRows > this._rowOrder.length) {
      const addCount = requiredRows - this._rowOrder.length;
      const empty = {};
      for (const col of this._columns) empty[col.field] = '';
      const newRows = Array.from({ length: addCount }, () => ({ ...empty }));
      insertCmd = { type: 'insertRows', viewIdx: this._rowOrder.length, rows: newRows };
      this._applyStructural(insertCmd, false);
    }

    const changes = [];
    const prevState = new Map();
    let dr = 0;

    await this._runChunked({
      total: totalH,
      label: `貼り付け処理中... (${totalH.toLocaleString()}行 x ${totalW}列)`,
      signal: options.signal,
      processOne: () => {
        const r = startR + dr;
        if (r >= this._rowOrder.length) { dr++; return; }
        const dataIdx = this._rowOrder[r];
        const srcRow = matrix[dr % srcH];
        for (let dc = 0; dc < totalW; dc++) {
          const c = startC + dc;
          if (c >= this._columns.length) break;
          const raw = srcRow[dc % srcW] ?? '';
          const col = this._columns[c];
          const newVal = this._parseInputValue(raw, col);
          const oldVal = this._data[dataIdx][col.field];
          if (!this._valuesEqual(oldVal, newVal)) {
            if (!prevState.has(dataIdx)) prevState.set(dataIdx, this._rowState.get(dataIdx));
            changes.push({ dataIdx, field: col.field, oldVal, newVal });
            this._data[dataIdx][col.field] = newVal;
            if (this._rowState.get(dataIdx) !== 'inserted') {
              this._rowState.set(dataIdx, 'modified');
            }
          }
        }
        dr++;
      },
      onComplete: () => {
        if (insertCmd || changes.length > 0) {
          this._undoStack.push({ type: 'compound', struct: insertCmd, changes, prevState });
          this._redoStack = [];
          if (this._undoStack.length > 200) this._undoStack.shift();
          this._invalidateStyleCacheForChanges(changes);
          this._emitChange();
          this._sel = {
            anchor: { r: startR, c: startC },
            focus: {
              r: Math.min(this._rowOrder.length - 1, startR + totalH - 1),
              c: Math.min(this._columns.length - 1, startC + totalW - 1),
            },
            type: 'cell'
          };
        }
        this._maybeReapplySortFilter(changes);
        this._updateSizes();
      },
      onCancel: () => {
        // Rollback all changes
        for (const ch of changes) {
          this._data[ch.dataIdx][ch.field] = ch.oldVal;
        }
        for (const [dataIdx, ps] of prevState) {
          if (ps === undefined) this._rowState.delete(dataIdx);
          else this._rowState.set(dataIdx, ps);
        }
        if (insertCmd) this._applyStructural(insertCmd, true);
        this._invalidateStyleCacheForChanges(changes);
        this._updateSizes();
      },
    });
  },

  // Generic chunked runner. Processes `total` units, calling processOne()
  // for each, yielding to the browser every ~8ms. Supports Esc + AbortSignal
  // cancellation with rollback via onCancel.
  async _runChunked({ total, processOne, onComplete, onCancel, label, signal }) {
    const ctrl = new AbortController();
    const onSignalAbort = () => ctrl.abort();
    if (signal) {
      if (signal.aborted) ctrl.abort();
      else signal.addEventListener('abort', onSignalAbort);
    }

    this._chunkedOp = {
      active: true,
      total,
      done: 0,
      abortController: ctrl,
      label,
      // destroy() から中断できるようにする。これが無いと破棄後もループが走り続け、
      // 空になった _data を書きに行って例外を投げる。
      cancel: () => ctrl.abort(),
    };

    if (this._showProgressOverlay) this._showProgressUI();

    const escHandler = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); ctrl.abort(); }
    };
    window.addEventListener('keydown', escHandler, true);

    let cancelled = false;
    try {
      while (this._chunkedOp.done < total) {
        const chunkStart = performance.now();
        while (this._chunkedOp.done < total && performance.now() - chunkStart < 8) {
          if (ctrl.signal.aborted || this._isDestroyed) { cancelled = true; break; }
          processOne();
          this._chunkedOp.done++;
        }
        if (cancelled) break;
        this._fireProgress();
        this._scheduleRender();
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      // 破棄済みインスタンスに対しては完了・取消コールバックを実行しない
      // （いずれも _data / canvas を触るため）
      if (this._isDestroyed) {
        // no-op
      } else if (!cancelled) {
        this._fireProgress();
        if (onComplete) onComplete();
      } else {
        if (onCancel) onCancel();
      }
    } catch (e) {
      console.error('chunked op error:', e);
      // 破棄済みの場合は onCancel も呼ばない（_data / canvas を触るため）
      if (!this._isDestroyed && onCancel) onCancel();
    } finally {
      window.removeEventListener('keydown', escHandler, true);
      if (signal) signal.removeEventListener('abort', onSignalAbort);
      this._hideProgressUI();
      this._chunkedOp = null;
      this._scheduleRender();
    }
    return !cancelled;
  },

  _showProgressUI() {
    this._hideProgressUI();
    const overlay = document.createElement('div');
    overlay.className = 'cs-progress-overlay';
    const panel = document.createElement('div');
    panel.className = 'cs-progress-panel';
    panel.innerHTML =
      '<div class="cs-progress-label"></div>' +
      '<div class="cs-progress-bar"><div class="cs-progress-fill"></div></div>' +
      '<div class="cs-progress-info"><span class="cs-progress-pct">0%</span><span class="cs-progress-count">0 / 0</span></div>' +
      '<button class="cs-progress-cancel" type="button">キャンセル (Esc)</button>';
    overlay.appendChild(panel);
    panel.querySelector('.cs-progress-label').textContent = this._chunkedOp.label || '処理中...';
    panel.querySelector('.cs-progress-count').textContent = `0 / ${this._chunkedOp.total.toLocaleString()}`;
    panel.querySelector('.cs-progress-cancel').addEventListener('click', () => {
      this._chunkedOp?.abortController?.abort();
    });
    this.container.appendChild(overlay);
    this._progressEl = overlay;
  },

  _hideProgressUI() {
    if (this._progressEl) {
      this._progressEl.remove();
      this._progressEl = null;
    }
  },

  _fireProgress() {
    if (!this._chunkedOp) return;
    const { done, total } = this._chunkedOp;
    if (this._progressEl) {
      const pct = total > 0 ? Math.floor(done / total * 100) : 0;
      const fill = this._progressEl.querySelector('.cs-progress-fill');
      const pctEl = this._progressEl.querySelector('.cs-progress-pct');
      const cntEl = this._progressEl.querySelector('.cs-progress-count');
      if (fill) fill.style.width = pct + '%';
      if (pctEl) pctEl.textContent = pct + '%';
      if (cntEl) cntEl.textContent = `${done.toLocaleString()} / ${total.toLocaleString()}`;
    }
    if (this._onProgress) {
      try { this._onProgress(done, total); } catch (e) { console.error(e); }
    }
  },

  async _copyViaCommand() {
    if (!this._sel) return;
    const n = this._normalizedSel();
    const tsv = this._buildTSV(n);
    const html = this._buildHTML(n);
    this._lastCopy = {
      selType: this._sel.type,
      tsv,
      srcH: n.r1 - n.r0 + 1,
      srcW: n.c1 - n.c0 + 1,
    };
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        const item = new ClipboardItem({
          'text/plain': new Blob([tsv], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        });
        await navigator.clipboard.write([item]);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(tsv);
      }
    } catch (e) {
      // Fallback: use a temporary textarea and execCommand('copy') for guaranteed plain text copy
      const textarea = document.createElement('textarea');
      textarea.value = tsv;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch (err) {
        console.warn('execCommand copy fallback failed:', err);
      } finally {
        textarea.remove();
      }
    }
    this.canvas.focus();
  },

  async _cutViaCommand() {
    await this._copyViaCommand();
    this._clearSelection();
  },

  async _pasteViaCommand() {
    this.canvas.focus();
    try {
      const text = await navigator.clipboard?.readText();
      if (!text) return;
      const matrix = this._parseTSV(text);
      if (this._lastCopy
          && this._lastCopy.selType === 'row'
          && this._lastCopy.tsv === text) {
        this._pasteInsert(matrix);
      } else {
        this._pasteMatrix(matrix);
      }
    } catch (e) {
      console.warn('paste failed:', e.message);
    }
  },

  async _pasteInsertViaCommand() {
    this.canvas.focus();
    try {
      const text = await navigator.clipboard?.readText();
      if (!text) return;
      const matrix = this._parseTSV(text);
      if (matrix.length === 0) return;
      this._pasteInsert(matrix);
    } catch (e) {
      console.warn('paste-insert failed:', e.message);
    }
  },};
