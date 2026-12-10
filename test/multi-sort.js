import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('multi-sort');
const { browser, page, pageErrors } = await newPage(puppeteer, {
  clipboard: true,
  settleMs: 500,
});

// Click column headers via canvas-relative geometry rather than hard-coded
// pixel offsets — page chrome height varies between local and CI Chrome.
async function clickColHeader(viewCol, { withShift = false } = {}) {
  const { x, y } = await page.evaluate(c => {
    const sheet = window.sheet;
    const canvas = document.querySelector('canvas.cs-canvas');
    const r = canvas.getBoundingClientRect();
    // _colX returns absolute X within the canvas (already includes rowHeaderWidth).
    return {
      x: r.x + sheet._colX(c) + sheet._colWidth(c) / 2,
      y: r.y + sheet._headerHeight / 2,
    };
  }, viewCol);
  if (withShift) await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  if (withShift) await page.keyboard.up('Shift');
}

try {
  // Single click on col 2 → asc
  await clickColHeader(2);
  await new Promise(r => setTimeout(r, 200));
  let sort = await page.evaluate(() => window.sheet._sort);
  assert(
    Array.isArray(sort) && sort.length === 1 && sort[0].col === 2 && sort[0].dir === 'asc',
    `first click: [{col:2,dir:"asc"}] (got ${JSON.stringify(sort)})`,
  );

  // Shift+click col 1 → add as secondary asc
  await clickColHeader(1, { withShift: true });
  await new Promise(r => setTimeout(r, 200));
  sort = await page.evaluate(() => window.sheet._sort);
  assert(
    Array.isArray(sort) && sort.length === 2 &&
      sort[0].col === 2 && sort[0].dir === 'asc' &&
      sort[1].col === 1 && sort[1].dir === 'asc',
    `shift+click adds secondary asc (got ${JSON.stringify(sort)})`,
  );

  // Shift+click col 1 again → toggle secondary to desc
  await clickColHeader(1, { withShift: true });
  await new Promise(r => setTimeout(r, 200));
  sort = await page.evaluate(() => window.sheet._sort);
  assert(
    Array.isArray(sort) && sort.length === 2 &&
      sort[0].col === 2 && sort[0].dir === 'asc' &&
      sort[1].col === 1 && sort[1].dir === 'desc',
    `shift+click toggles secondary to desc (got ${JSON.stringify(sort)})`,
  );

  // Shift+click col 1 a third time → remove from sort
  await clickColHeader(1, { withShift: true });
  await new Promise(r => setTimeout(r, 200));
  sort = await page.evaluate(() => window.sheet._sort);
  assert(
    Array.isArray(sort) && sort.length === 1 &&
      sort[0].col === 2 && sort[0].dir === 'asc',
    `shift+click third time removes secondary (got ${JSON.stringify(sort)})`,
  );

  // Regular click on col 1 → reset to single sort
  await clickColHeader(1);
  await new Promise(r => setTimeout(r, 200));
  sort = await page.evaluate(() => window.sheet._sort);
  assert(
    Array.isArray(sort) && sort.length === 1 &&
      sort[0].col === 1 && sort[0].dir === 'asc',
    `plain click resets sort (got ${JSON.stringify(sort)})`,
  );

  // Click same column again → desc
  await clickColHeader(1);
  await new Promise(r => setTimeout(r, 200));
  sort = await page.evaluate(() => window.sheet._sort);
  assert(
    Array.isArray(sort) && sort.length === 1 &&
      sort[0].col === 1 && sort[0].dir === 'desc',
    `plain click toggles to desc (got ${JSON.stringify(sort)})`,
  );

  // Third plain click → null
  await clickColHeader(1);
  await new Promise(r => setTimeout(r, 200));
  sort = await page.evaluate(() => window.sheet._sort);
  assert(sort === null, `third plain click clears sort (got ${JSON.stringify(sort)})`);

  assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);
} finally {
  await browser.close();
}

finish();
