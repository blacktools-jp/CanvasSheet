// Asserts row counts, column shapes and primary-key properties
// for every dataset exposed under landing/datasets/.
//
// Run with: node test/datasets-shape.js
//
// Exits non-zero on the first assertion failure.

import { generateCustomers, columns as saasColumns } from '../landing/datasets/saas-customers.js';
import { generateOrders,    columns as orderColumns } from '../landing/datasets/sales-orders.js';
import { generateInventory, columns as invColumns }   from '../landing/datasets/inventory.js';
import { generateEmployees, columns as hrColumns }    from '../landing/datasets/hr-employees.js';
import { generateProjects,  columns as projColumns }  from '../landing/datasets/projects.js';

let failures = 0;
function assert(cond, msg) {
  if (!cond) {
    failures += 1;
    console.error('FAIL: ' + msg);
  } else {
    console.log('ok  : ' + msg);
  }
}

function checkColumns(name, columns) {
  assert(Array.isArray(columns) && columns.length > 0, `${name}: columns is non-empty array`);
  for (const c of columns) {
    assert(typeof c.field === 'string' && c.field.length > 0, `${name}: column has field (${c.field})`);
    assert(typeof c.header === 'string' && c.header.length > 0, `${name}: column ${c.field} has header`);
  }
}

function checkRowsHaveColumns(name, rows, columns) {
  const sample = rows[0];
  for (const c of columns) {
    assert(Object.prototype.hasOwnProperty.call(sample, c.field),
      `${name}: row has field "${c.field}"`);
  }
}

function checkDeterministic(name, gen, args) {
  const a = gen(...args);
  const b = gen(...args);
  assert(a.length === b.length, `${name}: deterministic length`);
  // Quick deep-ish check on a few rows.
  const fields = Object.keys(a[0]);
  let same = true;
  for (let i = 0; i < a.length; i += Math.max(1, Math.floor(a.length / 20))) {
    for (const f of fields) {
      const va = a[i][f];
      const vb = b[i][f];
      if (va instanceof Date) {
        if (!(vb instanceof Date) || va.getTime() !== vb.getTime()) { same = false; break; }
      } else if (va !== vb) {
        same = false; break;
      }
    }
    if (!same) break;
  }
  assert(same, `${name}: deterministic values`);
}

function checkUniquePk(name, rows, fields) {
  const seen = new Set();
  for (const r of rows) {
    const key = fields.map(f => String(r[f])).join('||');
    if (seen.has(key)) {
      assert(false, `${name}: duplicate PK ${fields.join(',')}=${key}`);
      return;
    }
    seen.add(key);
  }
  assert(true, `${name}: PK ${fields.join(',')} unique across ${rows.length} rows`);
}

function checkStatusSpread(name, rows, field, minDistinct) {
  const set = new Set(rows.map(r => r[field]));
  assert(set.size >= minDistinct,
    `${name}: ${field} has at least ${minDistinct} distinct values (got ${set.size})`);
}

// ---- saas-customers ----
{
  const rows = generateCustomers();
  assert(rows.length === 800, `saas-customers: 800 rows (got ${rows.length})`);
  checkColumns('saas-customers', saasColumns);
  checkRowsHaveColumns('saas-customers', rows, saasColumns);
  checkUniquePk('saas-customers', rows, ['orgId']);
  checkStatusSpread('saas-customers', rows, 'status', 4);
  checkStatusSpread('saas-customers', rows, 'plan', 4);
  checkDeterministic('saas-customers', generateCustomers, [800, 42]);
}

// ---- sales-orders ----
{
  const rows = generateOrders();
  assert(rows.length === 1200, `sales-orders: 1200 rows (got ${rows.length})`);
  checkColumns('sales-orders', orderColumns);
  checkRowsHaveColumns('sales-orders', rows, orderColumns);
  // Composite PK
  checkUniquePk('sales-orders', rows, ['orderNo', 'lineNo']);
  // Orders should repeat across lines (so distinct orderNo < total rows).
  const orderNos = new Set(rows.map(r => r.orderNo));
  assert(orderNos.size < rows.length,
    `sales-orders: orderNo repeats (orders=${orderNos.size}, lines=${rows.length})`);
  checkStatusSpread('sales-orders', rows, 'status', 5);
  checkDeterministic('sales-orders', generateOrders, [1200, 7]);
}

// ---- inventory ----
{
  const rows = generateInventory();
  assert(rows.length === 600, `inventory: 600 rows (got ${rows.length})`);
  checkColumns('inventory', invColumns);
  checkRowsHaveColumns('inventory', rows, invColumns);
  checkUniquePk('inventory', rows, ['itemCode']);
  checkStatusSpread('inventory', rows, 'status', 4);
  checkStatusSpread('inventory', rows, 'category', 5);
  checkDeterministic('inventory', generateInventory, [600, 11]);
}

// ---- hr-employees ----
{
  const rows = generateEmployees();
  assert(rows.length === 400, `hr-employees: 400 rows (got ${rows.length})`);
  checkColumns('hr-employees', hrColumns);
  checkRowsHaveColumns('hr-employees', rows, hrColumns);
  checkUniquePk('hr-employees', rows, ['empId']);
  checkStatusSpread('hr-employees', rows, 'department', 8);
  checkStatusSpread('hr-employees', rows, 'title', 5);
  checkDeterministic('hr-employees', generateEmployees, [400, 23]);
}

// ---- projects ----
{
  const rows = generateProjects();
  assert(rows.length === 300, `projects: 300 rows (got ${rows.length})`);
  checkColumns('projects', projColumns);
  checkRowsHaveColumns('projects', rows, projColumns);
  checkUniquePk('projects', rows, ['projId']);
  checkStatusSpread('projects', rows, 'phase', 4);
  checkStatusSpread('projects', rows, 'status', 4);
  // Progress range sanity.
  for (const r of rows) {
    if (r.progress < 0 || r.progress > 100) {
      assert(false, `projects: progress out of range (${r.progress})`);
      break;
    }
  }
  assert(true, 'projects: all progress values in [0,100]');
  checkDeterministic('projects', generateProjects, [300, 37]);
}

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed`);
  process.exit(1);
} else {
  console.log('All dataset shape assertions passed.');
}
