import {
  isPermissionEditable,
  isPermissionVisible,
  isPermissionOperation,
  normalizePermissions,
  resolvePermission,
} from '../core/permissions.js';

const DEFAULT_READONLY_STYLE = Object.freeze({
  backgroundColor: '#f3f4f6',
  color: '#6b7280',
  cursor: 'not-allowed',
});

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/** @mixin permissionsMixin */
export const permissionsMixin = {
  applyPermissions(input = {}) {
    if (this._isDestroyed) return this;
    const next = normalizePermissions(input, 'write');
    this._permissions = next;
    this._permissionsActive = true;
    this._syncOperationFlags();
    this._refreshPermissionEffects();
    return this;
  },

  refreshPermissions() {
    if (this._isDestroyed) return this;
    if (!this._permissions) {
      this._permissions = normalizePermissions({}, 'write');
    }
    this._permissionsActive = true;
    this._syncOperationFlags();
    this._refreshPermissionEffects();
    return this;
  },

  setRowEditable(rowRef, editable) {
    if (this._isDestroyed) return this;
    const rowKey = this._resolvePermissionRowReference(rowRef);
    if (rowKey == null) return this;
    this._ensurePermissionState();
    this._permissions.rows[String(rowKey)] = editable === true ? 'write' : 'read';
    this._refreshPermissionEffects();
    return this;
  },

  setCellEditable(rowRef, columnKey, editable) {
    if (this._isDestroyed) return this;
    const rowKey = this._resolvePermissionRowReference(rowRef);
    const column = this._resolvePermissionColumn(columnKey);
    if (rowKey == null || !column) return this;
    this._ensurePermissionState();
    const rowCells = this._permissions.cells[String(rowKey)]
      ??= Object.create(null);
    rowCells[column.key] = editable === true ? 'write' : 'read';
    this._refreshPermissionEffects();
    return this;
  },

  setReadonlyStyle(style = {}) {
    if (this._isDestroyed) return this;
    if (style == null || typeof style !== 'object' || Array.isArray(style)) {
      throw new TypeError('CanvasSheet: readonly style must be an object');
    }
    this._readonlyStyle = { ...this._readonlyStyle, ...style };
    this._invalidateStyleCache?.();
    this._scheduleRender?.();
    return this;
  },

  isOperationAllowed(operation) {
    return this._isOperationAllowed(operation);
  },

  setOperationAllowed(operation, allowed) {
    if (this._isDestroyed) return this;
    if (!isPermissionOperation(operation)) {
      throw new TypeError(`CanvasSheet: invalid operation "${operation}"`);
    }
    if (typeof allowed !== 'boolean') {
      throw new TypeError('CanvasSheet: operation permission must be boolean');
    }
    this._ensurePermissionState();
    if (!this._permissions.operations) this._permissions.operations = Object.create(null);
    this._permissions.operations[String(operation)] = allowed;
    this._syncOperationFlags();
    this._scheduleRender?.();
    return this;
  },

  _ensurePermissionState() {
    if (!this._permissions) {
      this._permissions = normalizePermissions({}, 'write');
    }
    this._permissionsActive = true;
  },

  _isOperationAllowed(operation) {
    const operations = this._permissions?.operations;
    if (operations == null) return true;
    return operations[String(operation)] === true;
  },

  _syncOperationFlags() {
    if (!this._permissions || this._permissions.operations == null) {
      this._rowReorder = this._rowReorderConfigured === true;
      return;
    }
    this._rowReorder = this._rowReorderConfigured === true
      && this._isOperationAllowed('ReorderRows');
  },

  _refreshPermissionEffects() {
    // A long-running paste/range operation may yield to the browser. Stop it
    // before replacing the policy so later chunks cannot use stale access.
    this._chunkedOp?.cancel?.();
    this._ensurePermissionState();
    for (const col of this._columns) {
      const state = resolvePermission(
        this._permissions,
        [],
        this._getColumnPermissionKeys(col),
      );
      // A hidden column has no layout slot in which an individual cell could
      // be displayed. Row/cell overrides still control editability for
      // visible columns, while column hidden remains an absolute display
      // decision.
      col.visible = isPermissionVisible(state);
    }

    if (this._edit && (
      this._isCellHidden(this._edit.r, this._edit.c)
      || !this._isCellEditable(this._edit.r, this._edit.c)
    )) {
      this._cancelEdit();
    }

    if (this._sel) {
      const n = this._normalizedSel();
      let hasHiddenColumn = false;
      for (let c = n.c0; c <= n.c1; c++) {
        if (this._columns[c]?.visible === false) {
          hasHiddenColumn = true;
          break;
        }
      }
      if (hasHiddenColumn) this._sel = null;
    }

    this._rebuildColCache?.();
    this._invalidateStyleCache?.();
    this._updateSizes?.();
    this._scheduleRender?.();
  },

  _getColumnPermissionKeys(col) {
    const keys = [];
    if (col?.key != null) keys.push(String(col.key));
    if (col?.field != null && !keys.includes(String(col.field))) {
      keys.push(String(col.field));
    }
    return keys;
  },

  _resolvePermissionColumn(columnKey) {
    if (typeof columnKey === 'number') {
      const col = this._columns[columnKey];
      return col ? { col, index: columnKey, key: this._getColumnPermissionKeys(col)[0] } : null;
    }
    const key = String(columnKey);
    const index = this._columns.findIndex(col => (
      this._getColumnPermissionKeys(col).includes(key)
    ));
    if (index < 0) return null;
    const col = this._columns[index];
    return { col, index, key: this._getColumnPermissionKeys(col)[0] };
  },

  _getRowPermissionId(dataIdx, viewRow = -1) {
    const row = dataIdx == null ? null : this._data[dataIdx];
    if (!row) return null;
    if (typeof this._rowIdOption === 'function') {
      try {
        const value = this._rowIdOption(row, viewRow, dataIdx);
        return value == null ? null : String(value);
      } catch (err) {
        console.error('CanvasSheet rowId resolver error:', err);
        return null;
      }
    }
    if (typeof this._rowIdOption === 'string' && row[this._rowIdOption] != null) {
      return String(row[this._rowIdOption]);
    }
    if (this._pkFields?.length === 1) {
      const value = row[this._pkFields[0]];
      return value == null ? null : String(value);
    }
    if (this._pkFields?.length > 1 && typeof this.getKey === 'function') {
      const value = this.getKey(row);
      return value == null ? null : String(value);
    }
    return null;
  },

  _getRowPermissionKeys(viewRow, dataIdx = this._rowOrder?.[viewRow]) {
    const keys = [];
    const rowId = this._getRowPermissionId(dataIdx, viewRow);
    if (rowId != null) keys.push(rowId);
    if (dataIdx != null && dataIdx >= 0) keys.push(String(dataIdx));
    if (viewRow != null && viewRow >= 0) keys.push(String(viewRow));
    return [...new Set(keys)];
  },

  _resolvePermissionRowReference(rowRef) {
    if (typeof rowRef === 'number' && Number.isInteger(rowRef)) {
      if (rowRef < 0 || rowRef >= (this._rowOrder?.length ?? 0)) return null;
      const keys = this._getRowPermissionKeys(rowRef);
      return keys[0] ?? null;
    }
    if (rowRef == null) return null;
    return String(rowRef);
  },

  _getPermissionState(viewRow, colIndex, dataIdx = this._rowOrder?.[viewRow]) {
    if (!this._permissionsActive) {
      const col = this._columns?.[colIndex];
      if (!col) return 'write';
      if (col.visible === false) return 'hidden';
      if (col.locked === true) return 'read';
      return 'write';
    }
    const col = this._columns?.[colIndex];
    if (!col) return 'read';
    const isPhantom = viewRow >= (this._rowOrder?.length ?? 0);
    return resolvePermission(
      this._permissions,
      isPhantom ? [] : this._getRowPermissionKeys(viewRow, dataIdx),
      this._getColumnPermissionKeys(col),
    );
  },

  _isCellHidden(viewRow, colIndex) {
    if (this._columns?.[colIndex]?.visible === false) return true;
    return this._getPermissionState(viewRow, colIndex) === 'hidden';
  },

  _isCellEditable(viewRow, colIndex) {
    if (this._isCellHidden(viewRow, colIndex)) return false;
    if (this._columns?.[colIndex]?.locked === true) return false;
    if (this._permissionsActive
        && viewRow >= (this._rowOrder?.length ?? 0)
        && !this._isNewRowEditable()) return false;
    return isPermissionEditable(this._getPermissionState(viewRow, colIndex));
  },

  _isRowEditable(viewRow) {
    if (viewRow < 0 || viewRow >= (this._rowOrder?.length ?? 0)) return false;
    if (!this._permissionsActive) return true;
    const dataIdx = this._rowOrder[viewRow];
    const rowKeys = this._getRowPermissionKeys(viewRow, dataIdx);
    for (const key of rowKeys) {
      if (hasOwn(this._permissions.rows, key)) {
        return this._permissions.rows[key] === 'write';
      }
    }
    return this._permissions.default === 'write';
  },

  _isNewRowEditable() {
    if (!this._permissionsActive) return true;
    return this._isOperationAllowed('AddRow') && this._permissions.default === 'write';
  },

  _isDataCellEditable(dataIdx, field) {
    const viewRow = this._rowOrderMap?.get(dataIdx);
    if (viewRow == null) return false;
    const colIndex = this._columns.findIndex(col => col.field === field);
    return colIndex >= 0 && this._isCellEditable(viewRow, colIndex);
  },

  _getCellDisplayValue(viewRow, colIndex) {
    if (this._isCellHidden(viewRow, colIndex)) return undefined;
    const dataIdx = this._rowOrder?.[viewRow];
    return this._data?.[dataIdx]?.[this._columns?.[colIndex]?.field];
  },

  _getReadonlyCellStyle(viewRow, colIndex) {
    const state = this._getPermissionState(viewRow, colIndex);
    if (state === 'hidden') return null;
    const dataIdx = this._rowOrder?.[viewRow];
    const field = this._columns?.[colIndex]?.field;
    const manuallyLocked = dataIdx != null && field != null
      && this._lockedCells?.has(`${dataIdx}__${field}`);
    if (state !== 'read' && !manuallyLocked && this._isCellEditable(viewRow, colIndex)) return null;
    const style = this._readonlyStyle ?? DEFAULT_READONLY_STYLE;
    return {
      bg: style.backgroundColor ?? style.background ?? style.bg,
      color: style.color ?? style.foregroundColor,
      border: style.border,
      lockIcon: style.lockIcon,
    };
  },

  _getEditInfo(viewRow, colIndex) {
    const dataIdx = this._rowOrder?.[viewRow];
    const row = dataIdx == null ? null : this._data?.[dataIdx];
    const col = this._columns?.[colIndex];
    return {
      rowIndex: viewRow,
      rowId: this._getRowPermissionId(dataIdx, viewRow),
      columnIndex: colIndex,
      columnKey: this._getColumnPermissionKeys(col)[0],
      // Hidden cells must not expose their value through the edit hook.
      value: this._getCellDisplayValue(viewRow, colIndex),
      editable: this._isCellEditable(viewRow, colIndex),
    };
  },

  _confirmBeforeEdit(info) {
    if (typeof this._onBeforeEdit !== 'function') return true;
    try {
      return this._onBeforeEdit(info) !== false;
    } catch (err) {
      console.error('CanvasSheet onBeforeEdit error:', err);
      return false;
    }
  },
};

export { DEFAULT_READONLY_STYLE };
