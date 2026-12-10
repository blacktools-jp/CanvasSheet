export const PERMISSION_STATES = Object.freeze(['hidden', 'read', 'write']);
export const PERMISSION_OPERATIONS = Object.freeze([
  'ViewBoard',
  'EditCell',
  'AddRow',
  'DeleteRow',
  'ReorderRows',
  'ExportCsv',
  'ManagePermissions',
]);

const STATE_SET = new Set(PERMISSION_STATES);
const OPERATION_SET = new Set(PERMISSION_OPERATIONS);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function assertState(state, path) {
  if (!STATE_SET.has(state)) {
    throw new TypeError(
      `CanvasSheet: invalid permission state at ${path}; expected "hidden", "read", or "write"`,
    );
  }
  return state;
}

function cloneStateMap(value, path) {
  if (value == null) return Object.create(null);
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`CanvasSheet: ${path} must be an object`);
  }
  const out = Object.create(null);
  for (const [key, state] of Object.entries(value)) {
    out[key] = assertState(state, `${path}.${key}`);
  }
  return out;
}

function cloneCellMap(value) {
  if (value == null) return Object.create(null);
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('CanvasSheet: permissions.cells must be an object');
  }
  const out = Object.create(null);
  for (const [rowKey, cells] of Object.entries(value)) {
    out[rowKey] = cloneStateMap(cells, `permissions.cells.${rowKey}`);
  }
  return out;
}

function assertOperation(operation, path) {
  if (!OPERATION_SET.has(operation)) {
    throw new TypeError(`CanvasSheet: invalid operation at ${path}`);
  }
  return operation;
}

export function isPermissionOperation(operation) {
  return OPERATION_SET.has(String(operation));
}

function cloneOperationMap(value) {
  if (value == null) return null;
  const out = Object.create(null);
  if (Array.isArray(value)) {
    for (const [index, operation] of value.entries()) {
      out[assertOperation(String(operation), `permissions.operations[${index}]`)] = true;
    }
    return out;
  }
  if (typeof value !== 'object') {
    throw new TypeError('CanvasSheet: permissions.operations must be an array or object');
  }
  for (const [operation, allowed] of Object.entries(value)) {
    assertOperation(operation, `permissions.operations.${operation}`);
    if (typeof allowed !== 'boolean') {
      throw new TypeError(`CanvasSheet: permissions.operations.${operation} must be boolean`);
    }
    out[operation] = allowed;
  }
  return out;
}

/**
 * Validate and clone an externally supplied permission description.
 * The clone is intentionally detached from caller-owned objects so a later
 * mutation by the host application cannot silently change the active policy.
 */
export function normalizePermissions(input = {}, fallbackDefault = 'write') {
  if (input == null || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('CanvasSheet: permissions must be an object');
  }
  const defaultState = assertState(input.default ?? fallbackDefault, 'permissions.default');
  return {
    default: defaultState,
    columns: cloneStateMap(input.columns, 'permissions.columns'),
    rows: cloneStateMap(input.rows, 'permissions.rows'),
    cells: cloneCellMap(input.cells),
    operations: cloneOperationMap(input.operations),
  };
}

/**
 * Resolve a cell state using the public precedence contract:
 * cell -> row -> column -> default.
 */
export function resolvePermission(permissions, rowKeys, columnKeys) {
  const rows = permissions?.rows ?? Object.create(null);
  const cells = permissions?.cells ?? Object.create(null);
  const columns = permissions?.columns ?? Object.create(null);
  const rowCandidates = Array.isArray(rowKeys) ? rowKeys : [rowKeys];
  const columnCandidates = Array.isArray(columnKeys) ? columnKeys : [columnKeys];

  for (const rowKey of rowCandidates) {
    if (rowKey == null) continue;
    const cellMap = cells[String(rowKey)];
    if (!cellMap) continue;
    for (const columnKey of columnCandidates) {
      if (columnKey != null && hasOwn(cellMap, String(columnKey))) {
        return cellMap[String(columnKey)];
      }
    }
  }

  for (const rowKey of rowCandidates) {
    if (rowKey != null && hasOwn(rows, String(rowKey))) {
      return rows[String(rowKey)];
    }
  }
  for (const columnKey of columnCandidates) {
    if (columnKey != null && hasOwn(columns, String(columnKey))) {
      return columns[String(columnKey)];
    }
  }
  return permissions?.default ?? 'write';
}

export function isPermissionVisible(state) {
  return state !== 'hidden';
}

export function isPermissionEditable(state) {
  return state === 'write';
}
