import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('operation-permissions');
const { browser, page, pageErrors } = await newPage(puppeteer, {
  viewport: { width: 1100, height: 700, deviceScaleFactor: 1 },
  settleMs: 200,
});

const result = await page.evaluate(async () => {
  const { CanvasSheet } = await import('/src/CanvasSheet.js');
  const host = document.querySelector('#grid');
  host.innerHTML = '';
  const sheet = new CanvasSheet(host, {
    columns: [
      { field: 'id', primaryKey: true, width: 90 },
      { field: 'value', width: 140 },
    ],
    data: [
      { id: 'R1', value: 'one' },
      { id: 'R2', value: 'two' },
    ],
    primaryKey: 'id',
    appendEmptyRow: false,
    rowReorder: true,
    permissions: {
      default: 'write',
      operations: {
        EditCell: true,
        AddRow: false,
        DeleteRow: false,
        ReorderRows: false,
      },
    },
  });

  const blockedBefore = sheet.getData().map(row => row.id);
  sheet.insertRow(1);
  sheet.deleteRow(0);
  sheet.moveRow(0, 2);
  const blockedAfter = sheet.getData().map(row => row.id);
  const blockedMenu = sheet._buildContextItems({ area: 'cell' });

  sheet.applyPermissions({
    default: 'write',
    operations: {
      EditCell: true,
      AddRow: true,
      DeleteRow: true,
      ReorderRows: true,
    },
  });
  sheet.insertRow(1);
  const afterInsert = sheet.rowCount();
  sheet.deleteRow(0);
  const afterDelete = sheet.rowCount();
  sheet.moveRow(0, 2);
  const enabledMenu = sheet._buildContextItems({ area: 'cell' });

  return {
    blockedBefore,
    blockedAfter,
    blockedMenu: blockedMenu.map(item => item.sep ? 'sep' : item.disabled === true),
    afterInsert,
    afterDelete,
    enabledMenu: enabledMenu.map(item => item.sep ? 'sep' : item.disabled === true),
  };
});

assert(JSON.stringify(result.blockedAfter) === JSON.stringify(result.blockedBefore), 'operation permissions block insert, delete, and reorder');
assert(result.blockedMenu[2] === true, 'context insert-paste is disabled without AddRow');
assert(result.blockedMenu[7] === true && result.blockedMenu[8] === true, 'context row insert actions are disabled without AddRow');
assert(result.blockedMenu[9] === true, 'context row delete action is disabled without DeleteRow');
assert(result.afterInsert === 3, 'AddRow permission enables row insertion');
assert(result.afterDelete === 2, 'DeleteRow permission enables row deletion');
assert(result.enabledMenu[2] === false, 'context insert-paste is enabled with AddRow');
assert(result.enabledMenu[7] === false && result.enabledMenu[8] === false, 'context row insert actions are enabled with AddRow');
assert(result.enabledMenu[9] === false, 'context row delete action is enabled with DeleteRow');
assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);

await browser.close();
finish();
