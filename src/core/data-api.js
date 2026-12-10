/** @mixin dataApiMixin */
export const dataApiMixin = {
  /**
   * 行データを完全に差し替え、ソート・選択・編集履歴などを初期化します。
   * @param {Object[]} data - 新しい行データの配列。
   */
  setData(data) {
    if (this._isDestroyed) return;
    this._data = data.map(r => ({ ...r }));
    this._rowOrder = this._data.map((_, i) => i);
    this._rebuildRowOrderMap();
    this._sort = null;
    this._sel = null;
    this._cancelEdit();
    this._closeFilterDropdown?.();
    this._clearHistory();
    this._rowState.clear();
    this._deletedRows.length = 0;
    this._originalKeys.clear();
    this._textWidthCache.clear();
    this._cellTextLines.clear();
    this._lastA11yCell = null;
    this._invalidateStyleCache();
    this._captureCleanSnapshot();
    if (this._permissionsActive) this._refreshPermissionEffects();
    else {
      this._updateSizes();
      this._scheduleRender();
    }
  },

  /**
   * 列定義を差し替えます。選択状態やアクティブエディタはリセットされます。
   * @param {Object[]} columns - 新しい列定義の配列。
   */
  setColumns(columns) {
    this._columns = columns.map(c => ({ ...c }));
    this._sel = null;
    this._cancelEdit();
    this._closeFilterDropdown?.();
    this._rebuildPrimaryKey();
    this._invalidateStyleCache();
    if (this._permissionsActive) this._refreshPermissionEffects();
    else {
      this._updateSizes();
      this._scheduleRender();
    }
  },

  /**
   * 指定した列（フィールド名または列インデックス）の書式設定を取得します。
   * @param {string|number} fieldOrIndex - フィールド名または 0-indexed インデックス。
   * @returns {Object|null} 書式設定オブジェクト ({ numberFormat, dateFormat, format })。列が存在しない場合は null。
   */
  getColumnFormat(fieldOrIndex) {
    if (!this._columns) return null;
    const col = typeof fieldOrIndex === 'number'
      ? this._columns[fieldOrIndex]
      : this._columns.find(c => c.field === fieldOrIndex);
    if (!col) return null;
    return {
      numberFormat: col.numberFormat,
      dateFormat: col.dateFormat,
      format: col.format,
    };
  },

  /**
   * 指定した列（フィールド名または列インデックス）の書式設定を更新します。
   * @param {string|number} fieldOrIndex - フィールド名または 0-indexed インデックス。
   * @param {Object|string|Function} formatOptions - 書式設定オブジェクト ({ numberFormat, dateFormat, format })、または直接 format 関数/パターン。
   */
  setColumnFormat(fieldOrIndex, formatOptions) {
    if (!this._columns) return;
    const col = typeof fieldOrIndex === 'number'
      ? this._columns[fieldOrIndex]
      : this._columns.find(c => c.field === fieldOrIndex);
    if (!col) return;
    if (typeof formatOptions === 'string') {
      col.numberFormat = formatOptions;
    } else if (typeof formatOptions === 'function') {
      col.format = formatOptions;
    } else if (formatOptions && typeof formatOptions === 'object') {
      if ('numberFormat' in formatOptions) col.numberFormat = formatOptions.numberFormat;
      if ('dateFormat' in formatOptions) col.dateFormat = formatOptions.dateFormat;
      if ('format' in formatOptions) col.format = formatOptions.format;
    }
    this._invalidateStyleCache();
    this._scheduleRender();
  },

  /**
   * 指定した列（フィールド名または列インデックス）のデフォルトスタイルを更新します。
   * @param {string|number} fieldOrIndex - フィールド名または 0-indexed インデックス。
   * @param {Object|null} styleOptions - スタイルオブジェクト ({ bg, color, bold, italic, align })。
   */
  setColumnStyle(fieldOrIndex, styleOptions) {
    if (!this._columns) return;
    const col = typeof fieldOrIndex === 'number'
      ? this._columns[fieldOrIndex]
      : this._columns.find(c => c.field === fieldOrIndex);
    if (!col) return;
    col.style = styleOptions ? { ...col.style, ...styleOptions } : null;
    this._invalidateStyleCache();
    this._scheduleRender();
  },

  /**
   * アクティブなテーマを切り替えます。CSS 変数が再読み込みされ再描画されます。
   * @param {string} name - テーマ名 ('spreadjs' | 'excel' | 'google')。
   */
  setTheme(name) {
    if (name === this._theme) return;
    this._theme = name;
    this._applyThemeClass();
    this._readThemeSizes();
    this._invalidateStyleCache();
    this._updateSizes();
    this._scheduleRender();
  },

  _invalidateStyleCache() {
    if (!this._columns) return;
    for (const col of this._columns) {
      if (col._styleCache) col._styleCache.clear();
      if (col._fmtCache) col._fmtCache.clear();
      col._inferredType = undefined;
    }
    this._uniqueCache?.clear();
  },

  /**
   * 現在の表示順（フィルタ・ソート適用後）でデータを取得します。
   * 各行オブジェクトはシャローコピーされたものです。
   * @returns {Object[]} 表示順の行データ配列。
   */
  getData() {
    return this._rowOrder.map(i => ({ ...this._data[i] }));
  },

  /**
   * 現在の表示データ（ソート・フィルタ適用後）を RFC 4180 準拠の CSV 文字列として取得します。
   * @param {Object} [options] - オプション。
   * @param {string} [options.delimiter=','] - 区切り文字（デフォルトは ','。'\t' で TSV に対応）。
   * @param {boolean} [options.skipHeader=false] - true の場合、ヘッダー行を出力しません。
   * @returns {string} CSV/TSV テキスト文字列。
   */
  getCSV(options = {}) {
    const delim = options.delimiter || ',';
    const skipHeader = options.skipHeader === true;
    const columns = this._columns
      .map((col, index) => ({ col, index }))
      .filter(({ col }) => col.visible !== false);
    const lines = [];
    const sanitize = this._csvSanitize !== false;

    // CSV 数式インジェクション対策 (CWE-1236): 表計算ソフトが数式として
    // 解釈する先頭文字 (=, +, -, @, TAB, CR) が含まれる場合、シングルクォート
    // を前置してテキストとして扱わせる。
    const sanitizeCell = (text) => {
      if (!sanitize) return text;
      if (!/^[=+\-@\t\r]/.test(text)) return text;
      // 値全体が数値として解釈できる場合 (-123, +1.5e3 など) は数式になり得ないため
      // 変換しない。除外しないと負数の書き出しが '-123 になってしまう。
      if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) return text;
      return `'${text}`;
    };

    // 1. ヘッダー行
    if (!skipHeader && columns.length > 0) {
      const headers = columns.map(({ col }) => {
        const text = sanitizeCell(String(col.header ?? col.field ?? ''));
        return `"${text.replace(/"/g, '""')}"`;
      });
      lines.push(headers.join(delim));
    }

    // 2. データ行
    for (let viewRow = 0; viewRow < this._rowOrder.length; viewRow++) {
      const dataIdx = this._rowOrder[viewRow];
      const row = this._data[dataIdx];
      const line = columns.map(({ col, index }) => {
        const hidden = typeof this._isCellHidden === 'function'
          && this._isCellHidden(viewRow, index);
        const val = hidden ? undefined : row[col.field];
        if (val === undefined || val === null) return '""';
        const formatted = sanitizeCell(String(this._formatValue(val, col)));
        return `"${formatted.replace(/"/g, '""')}"`;
      });
      lines.push(line.join(delim));
    }

    return lines.join('\r\n');
  },

  /**
   * 内部データ配列のコピーを、フィルタやソートが適用されていない元の挿入順で取得します。
   * @returns {Object[]} 元の挿入順の行データ配列。
   */
  getRawData() {
    return this._data.map(r => ({ ...r }));
  },

  /**
   * 現在表示されている有効な行数を取得します（フィルタ適用後）。
   * @returns {number} 行数。
   */
  rowCount() { return this._rowOrder.length; },

  /**
   * 列数を取得します。
   * @returns {number} 列数。
   */
  columnCount() { return this._columns.length; },

  /**
   * 指定した表示インデックスの位置に空行を挿入します。
   * @param {number} [viewIdx] - 挿入する表示インデックス。省略時は末尾に追加されます。
   */
  insertRow(viewIdx) {
    if (typeof this._isOperationAllowed === 'function' && !this._isOperationAllowed('AddRow')) return;
    const at = viewIdx == null ? this._rowOrder.length : viewIdx;
    if (typeof this._isRowEditable === 'function'
        && at < this._rowOrder.length
        && !this._isRowEditable(at)) return;
    if (typeof this._isNewRowEditable === 'function'
        && at >= this._rowOrder.length
        && !this._isNewRowEditable()) return;
    this._insertRowAt(at, 1);
  },

  /**
   * 指定した表示インデックスの位置の行を削除します。
   * @param {number} viewIdx - 削除する行の表示インデックス。
   */
  deleteRow(viewIdx) {
    if (typeof this._isOperationAllowed === 'function' && !this._isOperationAllowed('DeleteRow')) return;
    if (typeof this._isRowEditable === 'function' && !this._isRowEditable(viewIdx)) return;
    this._execStructural({ type: 'deleteRows', viewIdxList: [viewIdx] });
    this._updateSizes();
    this._scheduleRender();
  },

  /**
   * 行を fromViewIdx から toViewIdx の直前に移動します。
   * @param {number} fromViewIdx - 移動元の表示インデックス。
   * @param {number} toViewIdx - 挿入先インデックス (0〜rowCount())。
   */
  moveRow(fromViewIdx, toViewIdx) {
    if (typeof this._isOperationAllowed === 'function' && !this._isOperationAllowed('ReorderRows')) return;
    const n = this._rowOrder.length;
    if (fromViewIdx < 0 || fromViewIdx >= n) return;
    if (toViewIdx < 0 || toViewIdx > n) return;
    if (toViewIdx === fromViewIdx || toViewIdx === fromViewIdx + 1) return;
    if (typeof this._isRowEditable === 'function' && !this._isRowEditable(fromViewIdx)) return;
    this._execRowReorder(fromViewIdx, toViewIdx);
  },

  /**
   * 未保存のデータ変更（編集、追加、削除）があるかどうかを取得します。
   * @returns {boolean} 未保存の変更がある場合は true、それ以外は false。
   */
  hasChanges() {
    return this._rowState.size > 0 || this._deletedRows.length > 0;
  },

  /**
   * 未保存の変更内容（編集・新規追加・削除された行）を差分オブジェクトとして取得します。
   * 主キー（PK）が指定されている場合、各行に `_key` と `_originalKey` が自動的に付与されます。
   * @returns {Object} 変更データのオブジェクト。
   * @returns {Object[]} return.modified - 編集された行の配列。
   * @returns {Object[]} return.inserted - 新規追加された行の配列。
   * @returns {Object[]} return.deleted - 削除された行の配列。
   */
  getChanges() {
    const modified = [];
    const inserted = [];
    const hasPk = this._pkFields.length > 0;
    // Walk in display order so callers get a deterministic ordering
    for (const dataIdx of this._rowOrder) {
      const state = this._rowState.get(dataIdx);
      if (!state) continue;
      const row = this._data[dataIdx];
      if (!row) continue;
      const copy = { ...row };
      if (hasPk) copy._key = this._buildKeyObject(row);
      if (state === 'modified' && hasPk) {
        const orig = this._originalKeys.get(dataIdx);
        if (orig) copy._originalKey = { ...orig };
      }
      if (state === 'inserted') inserted.push(copy);
      else if (state === 'modified') modified.push(copy);
    }
    const deleted = this._deletedRows.map(r => {
      const copy = { ...r };
      if (hasPk) {
        const origRef = r._originalKeyRef;
        copy._key = this._buildKeyObject(r);
        copy._originalKey = origRef ? { ...origRef } : { ...copy._key };
        delete copy._originalKeyRef;
      }
      return copy;
    });
    return { modified, inserted, deleted };
  },

  /**
   * 変更追跡の状態をクリア（クリーン化）します。保存処理の完了時に呼び出されます。
   */
  markClean() {
    this._rowState.clear();
    this._deletedRows.length = 0;
    this._originalKeys.clear();
    this._captureCleanSnapshot();
  },

  _captureCleanSnapshot() {
    this._cleanSnapshot = {
      data: this._data.map(r => ({ ...r })),
      rowOrder: [...this._rowOrder]
    };
  },

  discardChanges() {
    if (!this._cleanSnapshot) return;
    this._data = this._cleanSnapshot.data.map(r => ({ ...r }));
    this._rowOrder = [...this._cleanSnapshot.rowOrder];
    this._rowState.clear();
    this._deletedRows.length = 0;
    this._originalKeys.clear();
    this._clearHistory();
    this._rebuildRowLayoutCache();
    if (this._permissionsActive) this._refreshPermissionEffects();
    else {
      this._updateSizes();
      this._scheduleRender();
    }
  },

  /**
   * 保存処理時のコールバック（保存ハンドラ）を設定します。
   * @param {Function} fn - 保存処理を行う非同期コールバック関数。
   */
  setOnSave(fn) { this._onSave = fn; },

  /**
   * 保存モードを設定します。
   * @param {string} mode - 保存モード ('full' または 'delta')。
   */
  setSaveMode(mode) {
    if (mode !== 'full' && mode !== 'delta') {
      throw new Error(`CanvasSheet: invalid saveMode "${mode}", expected 'full' or 'delta'`);
    }
    this._saveMode = mode;
  },

  /**
   * 主キー（PK）フィールドを設定します。
   * @param {string|string[]} fields - フィールド名またはその配列。
   */
  setPrimaryKey(fields) {
    this._pkOptionFields = Array.isArray(fields) ? fields.slice() : (typeof fields === 'string' ? [fields] : []);
    this._rebuildPrimaryKey();
    this._scheduleRender();
  },

  /**
   * 現在設定されている主キー（PK）フィールドのリストを取得します。
   * @returns {string[]} 主キーフィールド名の配列。
   */
  getPrimaryKeyFields() {
    return this._pkFields.slice();
  },

  /**
   * 指定した行の主キー値を連結した文字列キー（パイプ '|' 区切り）を取得します。
   * @param {Object} row - 行データオブジェクト。
   * @returns {string|null} 連結キー文字列。主キー未設定の場合は null。
   */
  getKey(row) {
    if (!row || this._pkFields.length === 0) return null;
    return this._buildKeyString(this._extractKeyValues(row));
  },

  /**
   * 指定した行から主キーのフィールド名と値のペアの配列を取得します。
   * @param {Object} row - 行データオブジェクト。
   * @returns {Object[]} 主キーのペアオブジェクトの配列（[{ field, value }, ...]）。
   */
  getKeyValues(row) {
    if (!row || this._pkFields.length === 0) return [];
    return this._extractKeyValues(row);
  },

  /**
   * グリッド全体の主キーに対する検証（空チェックおよび重複チェック）を実行します。
   * @returns {Object[]} 検証エラーオブジェクトの配列。エラーがない場合は空配列。
   * @returns {number} return[].row - エラーが発生した行の内部データインデックス。
   * @returns {number} return[].viewRow - エラーが発生した行の表示インデックス。
   * @returns {string} return[].field - エラーが発生したフィールド名。
   * @returns {string} return[].type - エラータイプ ('pk-empty' | 'duplicate')。
   * @returns {string} return[].message - エラーメッセージ。
   */
  validate() {
    const errors = [];
    if (this._pkFields.length === 0) return errors;
    const seen = new Map(); // key → first occurrence { dataIdx, viewRow }
    for (let viewRow = 0; viewRow < this._rowOrder.length; viewRow++) {
      const dataIdx = this._rowOrder[viewRow];
      const row = this._data[dataIdx];
      if (!row) continue;
      const kv = this._extractKeyValues(row);
      let hasEmpty = false;
      for (const { field, value } of kv) {
        if (value == null || value === '') {
          hasEmpty = true;
          errors.push({ row: dataIdx, viewRow, field, type: 'pk-empty', message: `主キー "${field}" が空です` });
        }
      }
      if (hasEmpty) continue;
      const key = this._buildKeyString(kv);
      if (seen.has(key)) {
        const first = seen.get(key);
        if (!first.reported) {
          for (const { field } of kv) {
            errors.push({ row: first.dataIdx, viewRow: first.viewRow, field, type: 'duplicate', message: `主キー重複: ${key}` });
          }
          first.reported = true;
        }
        for (const { field } of kv) {
          errors.push({ row: dataIdx, viewRow, field, type: 'duplicate', message: `主キー重複: ${key}` });
        }
      } else {
        seen.set(key, { dataIdx, viewRow, reported: false });
      }
    }
    return errors;
  },

  /**
   * グリッド内に主キーが重複しているデータが存在するかどうかを簡易チェックします。
   * @returns {boolean} 重複が存在する場合は true、それ意味は false。
   */
  hasDuplicates() {
    if (this._pkFields.length === 0) return false;
    const seen = new Set();
    for (const dataIdx of this._rowOrder) {
      const row = this._data[dataIdx];
      if (!row) continue;
      const kv = this._extractKeyValues(row);
      let hasEmpty = false;
      for (const { value } of kv) {
        if (value == null || value === '') { hasEmpty = true; break; }
      }
      if (hasEmpty) continue;
      const key = this._buildKeyString(kv);
      if (seen.has(key)) return true;
      seen.add(key);
    }
    return false;
  },

  _rebuildPrimaryKey() {
    const set = new Set();
    const order = [];
    // column.primaryKey:true (in column order)
    if (Array.isArray(this._columns)) {
      for (const col of this._columns) {
        if (col && col.primaryKey === true && col.field && !set.has(col.field)) {
          set.add(col.field);
          order.push(col.field);
        }
      }
    }
    // options.primaryKey (preserve declared order, dedupe)
    for (const f of this._pkOptionFields) {
      if (typeof f === 'string' && f && !set.has(f)) {
        set.add(f);
        order.push(f);
      }
    }
    this._pkFields = order;
    this._pkFieldSet = set;
  },

  _isPkField(field) {
    return this._pkFieldSet ? this._pkFieldSet.has(field) : false;
  },

  _extractKeyValues(row) {
    const out = [];
    for (const f of this._pkFields) out.push({ field: f, value: row[f] });
    return out;
  },

  _buildKeyString(kv) {
    // Escape '|' and '=' so values containing them can't collide with the
    // delimiters. Backslash is itself escaped first to keep the inverse mapping
    // unambiguous.
    const esc = this._escapeKeyComponent ??= (s) => s.replace(/[\\|=]/g, '\\$&');
    const parts = [];
    for (const { field, value } of kv) {
      let s;
      if (value == null) s = '';
      else if (value instanceof Date) s = value.toISOString();
      else s = String(value);
      parts.push(`${esc(field)}=${esc(s)}`);
    }
    return parts.join('|');
  },

  _buildKeyObject(row) {
    if (this._pkFields.length === 0) return null;
    const obj = {};
    for (const f of this._pkFields) obj[f] = row[f];
    return obj;
  }
};
