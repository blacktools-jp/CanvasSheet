import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('permissions');
const { browser, page, pageErrors } = await newPage(puppeteer, {
  viewport: { width: 1100, height: 700, deviceScaleFactor: 1 },
  settleMs: 200,
});

const result = await page.evaluate(async () => {
  const { CanvasSheet } = await import('/src/CanvasSheet.js');

  const originalRows = [
    { id: 'R1', machine: 'M1', quantity: 10, cost: 100, notes: 'N1' },
    { id: 'R2', machine: 'M2', quantity: 20, cost: 200, notes: 'N2' },
    { id: 'R3', machine: 'M3', quantity: 30, cost: 300, notes: 'N3' },
  ];
  const columns = [
    { field: 'id',       header: 'ID',       width: 90,  primaryKey: true },
    { field: 'cost',     header: 'Cost',     width: 120 },
    { field: 'machine',  header: 'Machine',  width: 140 },
    { field: 'quantity', header: 'Quantity', width: 110, type: 'number' },
    { field: 'notes',    header: 'Notes',    width: 160 },
  ];
  const permissions = {
    default: 'read',
    columns: {
      machine: 'write',
      quantity: 'read',
      cost: 'hidden',
      notes: 'read',
    },
    rows: {
      R1: 'read',
      R2: 'write',
    },
    cells: {
      R1: { machine: 'write' },
      R2: { quantity: 'write' },
      R3: { machine: 'read', notes: 'hidden' },
    },
  };

  const host = document.querySelector('#grid');
  host.innerHTML = '';
  const drawStyles = [];
  const beforeEditCalls = [];
  let beforeEditAllow = true;
  const sheet = new CanvasSheet(host, {
    columns,
    data: originalRows,
    primaryKey: 'id',
    appendEmptyRow: false,
    frozenColumns: 2,
    onBeforeEdit: (cellInfo) => {
      beforeEditCalls.push({
        rowIndex: cellInfo.rowIndex,
        rowId: cellInfo.rowId,
        columnIndex: cellInfo.columnIndex,
        columnKey: cellInfo.columnKey,
        value: cellInfo.value,
        editable: cellInfo.editable,
      });
      return beforeEditAllow;
    },
    onDrawCell: (_ctx, rowIndex, columnIndex, value, style) => {
      drawStyles.push({ rowIndex, columnIndex, value, style: { ...style } });
    },
  });

  const hasApi = {
    applyPermissions: typeof sheet.applyPermissions === 'function',
    refreshPermissions: typeof sheet.refreshPermissions === 'function',
    setRowEditable: typeof sheet.setRowEditable === 'function',
    setCellEditable: typeof sheet.setCellEditable === 'function',
    setReadonlyStyle: typeof sheet.setReadonlyStyle === 'function',
  };

  if (!Object.values(hasApi).every(Boolean)) {
    return { hasApi, functional: false };
  }

  const colIndex = (key) => sheet._columns.findIndex(col => col.field === key);
  const rawById = () => Object.fromEntries(
    sheet.getRawData().map(row => [row.id, { ...row }]),
  );
  const tryEdit = (rowIndex, columnKey, value) => {
    const columnIndex = colIndex(columnKey);
    sheet._selectCell(rowIndex, columnIndex);
    const before = rawById();
    sheet._startEdit(rowIndex, columnIndex);
    const started = !!sheet._edit;
    if (started) {
      sheet._edit.input.value = value;
      sheet._commitEdit();
    }
    return { started, before, after: rawById() };
  };
  const paste = (text) => {
    let prevented = false;
    const event = {
      preventDefault: () => { prevented = true; },
      clipboardData: {
        getData: type => type === 'text/plain' ? text : '',
      },
    };
    sheet._handlePaste(event);
    return { prevented, data: rawById() };
  };

  sheet.applyPermissions(permissions);

  const widths = {
    costBefore: 120,
    costAfter: sheet._colWidth(colIndex('cost')),
    machine: sheet._colWidth(colIndex('machine')),
    total: sheet._totalWidth(),
    frozenCount: sheet._getEffectiveFrozenCount(),
  };

  sheet.setReadonlyStyle({
    backgroundColor: '#f3f4f6',
    color: '#6b7280',
    border: '1px solid #9ca3af',
    cursor: 'not-allowed',
    lockIcon: 'lock',
    tooltip: 'Read only',
    message: 'This cell cannot be edited',
  });
  sheet._render(true);

  const editR1Machine = tryEdit(0, 'machine', 'M1-edited');
  const editR1Quantity = tryEdit(0, 'quantity', '11');
  const editR2Quantity = tryEdit(1, 'quantity', '22');
  const editR3Machine = tryEdit(2, 'machine', 'M3-edited');
  const editR3Notes = tryEdit(2, 'notes', 'N3-edited');
  const editR1Cost = tryEdit(0, 'cost', 'should-not-start');
  const editId = tryEdit(0, 'id', 'R1-edited');

  const readonlyMachineInfo = beforeEditCalls.find(call => (
    call.rowIndex === 2 && call.columnKey === 'machine'
  ));
  const hiddenCostInfo = beforeEditCalls.find(call => (
    call.rowIndex === 0 && call.columnKey === 'cost'
  ));

  beforeEditAllow = false;
  const callbackDenied = tryEdit(1, 'machine', 'denied');
  beforeEditAllow = true;

  // Boolean convenience APIs accept both a view row index and a primary-key rowId.
  sheet.setRowEditable('R2', false);
  const rowApiBlocked = tryEdit(1, 'machine', 'blocked-by-row');
  sheet.setCellEditable('R2', 'machine', true);
  const cellApiAllowed = tryEdit(1, 'machine', 'allowed-by-cell');
  sheet.setCellEditable(2, 'quantity', true);
  const rowIndexCellApiAllowed = tryEdit(2, 'quantity', '33');

  // Replacing a permission set removes prior row/cell overrides.
  sheet.applyPermissions(permissions);

  const rangeBefore = rawById();
  sheet.setRangeValue(0, colIndex('machine'), 1, 2, 'range-value');
  const rangeAfter = rawById();

  // Mixed writable/read-only paste must be rejected atomically.
  sheet._selectCell(0, colIndex('machine'));
  sheet._selectCell(0, colIndex('quantity'), { extend: true });
  const mixedPasteBefore = rawById();
  const mixedPaste = paste('paste-machine\t999');
  const mixedPasteAfter = mixedPaste.data;

  // A fully writable paste is allowed.
  sheet._selectCell(1, colIndex('machine'));
  sheet._selectCell(1, colIndex('quantity'), { extend: true });
  const writablePaste = paste('paste-machine\t44');

  // A hidden column must not accept paste or leak through copied TSV.
  sheet._selectCell(0, colIndex('cost'));
  const hiddenPasteBefore = rawById();
  const hiddenPaste = paste('hidden-value');
  const hiddenColumnTsv = sheet._buildTSV({
    r0: 0, r1: 0, c0: colIndex('cost'), c1: colIndex('cost'),
  });

  // Fill is atomic when any destination cell is read-only.
  sheet.setData(originalRows);
  sheet.refreshPermissions();
  const fillBefore = rawById();
  sheet._applyFill(
    { r0: 1, r1: 1, c0: colIndex('machine'), c1: colIndex('machine') },
    { r0: 0, r1: 2, c0: colIndex('machine'), c1: colIndex('machine') },
  );
  const fillAfter = rawById();

  // Delete/Backspace use the same internal edit guard as direct editing.
  sheet._selectCell(2, colIndex('machine'));
  const deleteReadBefore = rawById();
  sheet._clearSelection();
  const deleteReadAfter = rawById();
  sheet._selectCell(1, colIndex('machine'));
  sheet._clearSelection();
  const deleteWriteAfter = rawById();

  const readableTsv = sheet._buildTSV({
    r0: 0, r1: 0, c0: colIndex('quantity'), c1: colIndex('quantity'),
  });
  const hiddenCellTsv = sheet._buildTSV({
    r0: 2, r1: 2, c0: colIndex('notes'), c1: colIndex('notes'),
  });
  const hiddenCsv = sheet.getCSV();
  const readonlyDrawStyle = drawStyles.find(item => (
    item.rowIndex === 2 && item.columnIndex === colIndex('machine')
  ));

  const newPermissions = {
    default: 'read',
    columns: {
      machine: 'read',
      quantity: 'write',
      cost: 'write',
      notes: 'read',
    },
    rows: { R2: 'write' },
    cells: {},
  };
  sheet.applyPermissions(newPermissions);
  const afterReplacement = {
    costWidth: sheet._colWidth(colIndex('cost')),
    r1Machine: tryEdit(0, 'machine', 'must-stay-readonly').started,
    r2Quantity: tryEdit(1, 'quantity', '45').started,
    r3NotesTsv: sheet._buildTSV({
      r0: 2, r1: 2, c0: colIndex('notes'), c1: colIndex('notes'),
    }),
  };
  sheet.refreshPermissions();
  afterReplacement.refreshedCostWidth = sheet._colWidth(colIndex('cost'));

  // Constructor permissions, custom row IDs, and column keys remain stable
  // when sorting changes the view-row index.
  const keyedHost = document.createElement('div');
  keyedHost.style.cssText = 'width:700px;height:300px;';
  document.body.appendChild(keyedHost);
  const keyedSheet = new CanvasSheet(keyedHost, {
    columns: [
      { field: 'id', key: 'recordKey', primaryKey: true, width: 100 },
      { field: 'machine', key: 'machineKey', width: 140 },
    ],
    data: [
      { id: 'K1', machine: 'B' },
      { id: 'K2', machine: 'A' },
    ],
    rowId: row => `business:${row.id}`,
    appendEmptyRow: false,
    permissions: {
      default: 'read',
      columns: { machineKey: 'read' },
      rows: { 'business:K2': 'write' },
    },
  });
  const keyedMachineIndex = keyedSheet._columns.findIndex(col => col.key === 'machineKey');
  const keyedInitial = {
    active: keyedSheet._permissionsActive,
    rowId: keyedSheet._getEditInfo(0, keyedMachineIndex).rowId,
    columnKey: keyedSheet._getEditInfo(0, keyedMachineIndex).columnKey,
    k1Editable: keyedSheet._isCellEditable(0, keyedMachineIndex),
    k2Editable: keyedSheet._isCellEditable(1, keyedMachineIndex),
  };
  keyedSheet._toggleSort(keyedMachineIndex, false);
  const keyedAfterSort = {
    firstRowId: keyedSheet._getEditInfo(0, keyedMachineIndex).rowId,
    firstRowEditable: keyedSheet._isCellEditable(0, keyedMachineIndex),
  };
  keyedSheet.setCellEditable('business:K1', 'machineKey', true);
  keyedSheet._startEdit(1, keyedMachineIndex);
  const keyedCellApiStarted = !!keyedSheet._edit;
  keyedSheet._cancelEdit();

  // Hidden columns remain hidden across lifecycle changes; the saved policy
  // must be re-applied after replacing columns or data.
  const lifecycleHost = document.createElement('div');
  lifecycleHost.style.cssText = 'width:700px;height:300px;';
  document.body.appendChild(lifecycleHost);
  const lifecycleColumns = [
    { field: 'id', key: 'recordKey', primaryKey: true, width: 100 },
    { field: 'secret', key: 'secretKey', width: 140 },
  ];
  const lifecycleSheet = new CanvasSheet(lifecycleHost, {
    columns: lifecycleColumns,
    data: [{ id: 'L1', secret: 'visible-only-here' }],
    primaryKey: 'id',
    appendEmptyRow: false,
    permissions: {
      default: 'read',
      columns: { secretKey: 'hidden' },
      cells: { L1: { secretKey: 'write' } },
    },
  });
  const lifecycleSecretIndex = lifecycleSheet._columns.findIndex(col => col.key === 'secretKey');
  const lifecycleInitial = {
    visible: lifecycleSheet._columns[lifecycleSecretIndex].visible,
    cellHidden: lifecycleSheet._isCellHidden(0, lifecycleSecretIndex),
  };
  lifecycleSheet.setColumns(lifecycleColumns);
  const lifecycleAfterColumns = lifecycleSheet._columns[lifecycleSecretIndex].visible;
  lifecycleSheet.setData([{ id: 'L2', secret: 'must-remain-hidden' }]);
  const lifecycleAfterData = {
    visible: lifecycleSheet._columns[lifecycleSecretIndex].visible,
    cellHidden: lifecycleSheet._isCellHidden(0, lifecycleSecretIndex),
  };

  // A permission-denied append row must not be materialized by paste.
  const appendHost = document.createElement('div');
  appendHost.style.cssText = 'width:700px;height:300px;';
  document.body.appendChild(appendHost);
  const appendSheet = new CanvasSheet(appendHost, {
    columns: [
      { field: 'id', primaryKey: true, width: 100 },
      { field: 'machine', width: 140 },
    ],
    data: [{ id: 'A1', machine: 'original' }],
    primaryKey: 'id',
    permissions: {
      default: 'read',
      columns: { machine: 'write' },
    },
  });
  appendSheet._selectCell(1, 1);
  appendSheet._pasteMatrix([['must-not-append']]);
  appendSheet._startEdit(1, 1);
  const appendEditStarted = !!appendSheet._edit;
  appendSheet._cancelEdit();
  const appendPasteResult = {
    rowCount: appendSheet.rowCount(),
    editStarted: appendEditStarted,
    data: appendSheet.getRawData(),
  };

  // Hidden wrapped values must not make their row taller than the visible
  // content requires.
  const wrappedHost = document.createElement('div');
  wrappedHost.style.cssText = 'width:700px;height:300px;';
  document.body.appendChild(wrappedHost);
  const wrappedSheet = new CanvasSheet(wrappedHost, {
    columns: [
      { field: 'id', width: 100, primaryKey: true },
      { field: 'visible', width: 140, wrapText: true },
      { field: 'secret', width: 60, wrapText: true },
    ],
    data: [{ id: 'W1', visible: 'short', secret: 'hidden '.repeat(40) }],
    primaryKey: 'id',
    appendEmptyRow: false,
    permissions: { columns: { secret: 'hidden' } },
  });
  const wrappedHiddenRowHeight = wrappedSheet._rowHeights?.[0] ?? 0;

  let invalidStateThrows = false;
  try {
    sheet.applyPermissions({ columns: { machine: 'admin' } });
  } catch {
    invalidStateThrows = true;
  }

  // Hidden columns remain compatible with width, fixed-column, filter, sort,
  // and column-move bookkeeping.
  const layoutHost = document.createElement('div');
  layoutHost.style.cssText = 'width:1100px;height:700px;';
  document.body.appendChild(layoutHost);
  const layoutSheet = new CanvasSheet(layoutHost, {
    columns,
    data: originalRows,
    primaryKey: 'id',
    appendEmptyRow: false,
    frozenColumns: 2,
    allowColumnMove: true,
    filtering: 'api',
  });
  layoutSheet.applyPermissions(permissions);
  const layoutTotalHidden = layoutSheet._totalWidth();
  layoutSheet.setFilterValues('cost', ['100']);
  const hiddenFilterStats = layoutSheet.getFilterStats();
  layoutSheet.clearFilter('cost');
  layoutSheet._toggleSort(layoutSheet._columns.findIndex(c => c.field === 'cost'), false);
  const hiddenSortOrder = layoutSheet.getData().map(row => row.id);
  layoutSheet.moveColumn(1, layoutSheet._columns.length);
  const movedHiddenCost = layoutSheet._columns.find(c => c.field === 'cost');
  const layoutTotalAfterMove = layoutSheet._totalWidth();

  // Row-level structural operations are controlled independently of cell edits.
  const structuralHost = document.createElement('div');
  structuralHost.style.cssText = 'width:1100px;height:700px;';
  document.body.appendChild(structuralHost);
  let reorderCallbackCount = 0;
  const structuralSheet = new CanvasSheet(structuralHost, {
    columns,
    data: originalRows,
    primaryKey: 'id',
    appendEmptyRow: false,
    rowReorder: true,
    onRowReorder: () => { reorderCallbackCount++; },
  });
  structuralSheet.applyPermissions({
    default: 'write',
    columns: { machine: 'write' },
    rows: { R1: 'read', R2: 'write' },
  });
  const ids = () => structuralSheet.getData().map(row => row.id);
  const blockedDeleteIds = ids();
  structuralSheet.deleteRow(0);
  const afterBlockedDeleteIds = ids();
  structuralSheet.moveRow(0, 3);
  const afterBlockedMoveIds = ids();
  structuralSheet.moveRow(1, 0);
  const afterAllowedMoveIds = ids();
  structuralSheet.deleteRow(1); // R1 is still read-only after the reorder.
  const afterSecondBlockedDeleteIds = ids();
  structuralSheet.deleteRow(0); // R2 is writable.
  const afterAllowedDeleteIds = ids();

  const styleConfig = sheet._readonlyStyle;
  sheet.destroy();
  layoutSheet.destroy();
  structuralSheet.destroy();
  keyedSheet.destroy();
  lifecycleSheet.destroy();
  appendSheet.destroy();
  wrappedSheet.destroy();

  return {
    hasApi,
    functional: true,
    widths,
    editR1Machine,
    editR1Quantity,
    editR2Quantity,
    editR3Machine,
    editR3Notes,
    editR1Cost,
    editId,
    readonlyMachineInfo,
    hiddenCostInfo,
    callbackDenied,
    rowApiBlocked,
    cellApiAllowed,
    rowIndexCellApiAllowed,
    rangeBefore,
    rangeAfter,
    mixedPasteBefore,
    mixedPasteAfter,
    mixedPastePrevented: mixedPaste.prevented,
    writablePaste,
    hiddenPasteBefore,
    hiddenPasteAfter: hiddenPaste.data,
    hiddenPastePrevented: hiddenPaste.prevented,
    hiddenColumnTsv,
    fillBefore,
    fillAfter,
    deleteReadBefore,
    deleteReadAfter,
    deleteWriteAfter,
    readableTsv,
    hiddenCellTsv,
    hiddenCsv,
    readonlyDrawStyle,
    styleConfig,
    afterReplacement,
    keyedInitial,
    keyedAfterSort,
    keyedCellApiStarted,
    lifecycleInitial,
    lifecycleAfterColumns,
    lifecycleAfterData,
    appendPasteResult,
    wrappedHiddenRowHeight,
    invalidStateThrows,
    layoutTotalHidden,
    hiddenFilterStats,
    hiddenSortOrder,
    movedHiddenCost: movedHiddenCost ? {
      field: movedHiddenCost.field,
      visible: movedHiddenCost.visible,
      width: layoutSheet._colWidth(layoutSheet._columns.indexOf(movedHiddenCost)),
    } : null,
    layoutTotalAfterMove,
    blockedDeleteIds,
    afterBlockedDeleteIds,
    afterBlockedMoveIds,
    afterAllowedMoveIds,
    afterSecondBlockedDeleteIds,
    afterAllowedDeleteIds,
    reorderCallbackCount,
  };
});

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

assert(Object.values(result.hasApi).every(Boolean), 'all permission APIs should exist');
if (result.functional) {
  assert(result.widths.costAfter === 0, 'hidden column has zero rendered width');
  assert(result.widths.machine === 140, 'visible column keeps its configured width');
  assert(result.widths.frozenCount === 3, 'fixed-column count skips hidden columns');

  // Triangulation: two different writable/read-only column decisions.
  assert(result.editR1Machine.started === true, 'cell write overrides a read-only row');
  assert(result.editR1Quantity.started === false, 'read-only column blocks editing on a read-only row');
  assert(result.editR2Quantity.started === true, 'cell write overrides a read-only column');
  assert(result.editR3Machine.started === false, 'cell read overrides a writable column');
  assert(result.editR3Notes.started === false, 'hidden cell cannot be edited');
  assert(result.editR1Cost.started === false, 'hidden column cannot be edited');
  assert(result.editId.started === false, 'default read state blocks unspecified primary-key column');

  const info = result.readonlyMachineInfo;
  assert(info?.rowIndex === 2, 'onBeforeEdit receives rowIndex');
  assert(info?.rowId === 'R3', 'onBeforeEdit receives rowId from primaryKey');
  assert(typeof info?.columnIndex === 'number', 'onBeforeEdit receives columnIndex');
  assert(info?.columnKey === 'machine', 'onBeforeEdit receives columnKey');
  assert(info?.value === 'M3', 'onBeforeEdit receives the current value');
  assert(info?.editable === false, 'onBeforeEdit receives the effective editable state');
  assert(result.hiddenCostInfo?.value === undefined, 'onBeforeEdit does not expose hidden values');
  assert(result.callbackDenied.started === false, 'onBeforeEdit returning false blocks editing');

  assert(result.rowApiBlocked.started === false, 'setRowEditable(rowId, false) blocks the row');
  assert(result.cellApiAllowed.started === true, 'setCellEditable(rowId, true) overrides row read');
  assert(result.rowIndexCellApiAllowed.started === true, 'setCellEditable(rowIndex, key, true) is supported');

  assert(result.rangeAfter.R1.machine === 'range-value', 'range write changes an editable cell');
  assert(result.rangeAfter.R1.quantity === result.rangeBefore.R1.quantity, 'range write skips a read-only cell');

  assert(result.mixedPastePrevented === true, 'mixed paste is intercepted');
  assert(same(result.mixedPasteAfter, result.mixedPasteBefore), 'mixed paste is rejected atomically');
  assert(result.writablePaste.data.R2.machine === 'paste-machine', 'writable paste updates the first cell');
  assert(result.writablePaste.data.R2.quantity === 44, 'writable paste updates the second cell');
  assert(result.hiddenPastePrevented === true, 'paste into a hidden column is intercepted');
  assert(same(result.hiddenPasteAfter, result.hiddenPasteBefore), 'paste cannot write hidden data');
  assert(result.hiddenColumnTsv === '', 'hidden column value is excluded from copied TSV');

  assert(same(result.fillAfter, result.fillBefore), 'fill is rejected when its destination includes a read-only cell');
  assert(same(result.deleteReadAfter, result.deleteReadBefore), 'Delete/Backspace cannot clear a read-only cell');
  assert(result.deleteWriteAfter.R2.machine === '', 'Delete/Backspace clears a writable cell');
  assert(result.readableTsv === '10', 'read-only cells remain copyable');
  assert(result.hiddenCellTsv === '', 'hidden cell value is excluded from copied TSV');
  assert(!result.hiddenCsv.includes('"Cost"') && !result.hiddenCsv.includes('"100"'), 'hidden column is excluded from CSV export');
  assert(!result.hiddenCsv.includes('"N3"'), 'hidden cell is excluded from CSV export');

  assert(result.styleConfig?.backgroundColor === '#f3f4f6', 'readonly style keeps backgroundColor');
  assert(result.styleConfig?.color === '#6b7280', 'readonly style keeps color');
  assert(result.styleConfig?.border === '1px solid #9ca3af', 'readonly style keeps border');
  assert(result.styleConfig?.cursor === 'not-allowed', 'readonly style keeps cursor');
  assert(result.styleConfig?.lockIcon === 'lock', 'readonly style keeps lock icon setting');
  assert(result.styleConfig?.tooltip === 'Read only', 'readonly style keeps tooltip setting');
  assert(result.styleConfig?.message === 'This cell cannot be edited', 'readonly style keeps message setting');
  assert(result.readonlyDrawStyle?.style?.backColor === '#f3f4f6', 'readonly background is passed to cell rendering');
  assert(result.readonlyDrawStyle?.style?.foreColor === '#6b7280', 'readonly text color is passed to cell rendering');

  assert(result.afterReplacement.costWidth > 0, 'new permissions can reveal a previously hidden column');
  assert(result.afterReplacement.refreshedCostWidth > 0, 'refreshPermissions reapplies the stored permission set');
  assert(result.afterReplacement.r1Machine === false, 'new permissions replace old cell overrides');
  assert(result.afterReplacement.r2Quantity === true, 'new column permission applies after replacement');
  assert(result.afterReplacement.r3NotesTsv === 'N3', 'new permissions reveal a previously hidden cell');
  assert(result.keyedInitial.active === true, 'constructor permissions are applied during initialization');
  assert(result.keyedInitial.rowId === 'business:K1', 'custom rowId resolver is used by edit metadata');
  assert(result.keyedInitial.columnKey === 'machineKey', 'permission state uses the explicit column key');
  assert(result.keyedInitial.k1Editable === false, 'column key permission blocks the first row');
  assert(result.keyedInitial.k2Editable === true, 'row permission overrides the column permission');
  assert(result.keyedAfterSort.firstRowId === 'business:K2', 'row ID follows the row after sorting');
  assert(result.keyedAfterSort.firstRowEditable === true, 'row permission remains attached after sorting');
  assert(result.keyedCellApiStarted === true, 'setCellEditable accepts custom rowId and column key');
  assert(result.lifecycleInitial.visible === false, 'hidden column stays physically hidden');
  assert(result.lifecycleInitial.cellHidden === true, 'hidden column hides cells despite cell overrides');
  assert(result.lifecycleAfterColumns === false, 'setColumns reapplies active permissions');
  assert(result.lifecycleAfterData.visible === false, 'setData recalculates column visibility');
  assert(result.lifecycleAfterData.cellHidden === true, 'setData applies hidden column state to new rows');
  assert(result.appendPasteResult.rowCount === 1, 'paste cannot append a row under a read-only default');
  assert(result.appendPasteResult.editStarted === false, 'direct edit cannot materialize a denied append row');
  assert(result.appendPasteResult.data[0]?.machine === 'original', 'denied append paste leaves existing data unchanged');
  assert(result.wrappedHiddenRowHeight === 24, 'hidden wrapped values do not inflate row height');
  assert(result.invalidStateThrows === true, 'invalid permission state is rejected');

  assert(result.layoutTotalHidden === result.layoutTotalAfterMove, 'hidden-column width survives column movement');
  assert(result.hiddenFilterStats.visible === 1, 'hidden column remains usable by the filter API');
  assert(same(result.hiddenSortOrder, ['R1', 'R2', 'R3']), 'hidden column remains usable by sorting');
  assert(result.movedHiddenCost?.visible === false, 'hidden state follows the column key after movement');
  assert(result.movedHiddenCost?.width === 0, 'moved hidden column still has zero width');

  assert(same(result.blockedDeleteIds, result.afterBlockedDeleteIds), 'read-only row cannot be deleted');
  assert(same(result.blockedDeleteIds, result.afterBlockedMoveIds), 'read-only row cannot be reordered');
  assert(same(result.afterAllowedMoveIds, ['R2', 'R1', 'R3']), 'writable row can be reordered');
  assert(same(result.afterAllowedMoveIds, result.afterSecondBlockedDeleteIds), 'read-only row remains protected after reorder');
  assert(same(result.afterAllowedDeleteIds, ['R1', 'R3']), 'writable row can be deleted');
  assert(result.reorderCallbackCount === 1, 'row reorder callback is not fired for blocked operations');
}

assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);

await browser.close();
finish();
