import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', err => console.log('PAGE ERR:', err.message));
page.on('console', msg => {
  const t = msg.type();
  if (t === 'error' || t === 'warning') console.log(`PAGE ${t.toUpperCase()}:`, msg.text());
});

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 300));

// Switch sheet into filter-row mode and surface helpers
const setup = await page.evaluate(() => {
  const sheet = window.sheet;
  sheet.setFilteringMode('on');
  // Locate the city column index
  const cityIdx = sheet._columns.findIndex(c => c.field === 'city');
  const rect = sheet.canvas.getBoundingClientRect();
  const cx = rect.left + sheet._colX(cityIdx) - sheet._scrollLeft + sheet._colWidth(cityIdx) / 2;
  const cy = rect.top + sheet._headerHeight + sheet._filterRowHeight / 2;
  return {
    cityIdx,
    cx,
    cy,
    rowsBefore: sheet.rowCount(),
    uniqueCities: sheet.getUniqueValues(cityIdx).length,
  };
});
console.log('Initial rowCount:', setup.rowsBefore);
console.log('Unique cities:', setup.uniqueCities);
console.log('Filter cell center:', setup.cx, setup.cy);

// Click on the city filter cell
await page.mouse.click(setup.cx, setup.cy);
await new Promise(r => setTimeout(r, 200));

const opened = await page.evaluate(() => {
  const el = document.querySelector('.cs-filter-dropdown');
  if (!el) return null;
  const items = [...el.querySelectorAll('.cs-fd-list .cs-fd-item .cs-fd-item-text')].map(n => n.textContent);
  const allChk = el.querySelector('.cs-fd-all input[type="checkbox"]');
  const checked = [...el.querySelectorAll('.cs-fd-list .cs-fd-item input[type="checkbox"]')].filter(c => c.checked).length;
  const rect = el.getBoundingClientRect();
  return {
    found: true,
    width: rect.width,
    items,
    allChecked: allChk.checked,
    allIndeterminate: allChk.indeterminate,
    checkedCount: checked,
  };
});
console.log('Dropdown opened:', opened ? 'YES' : 'NO');
if (!opened) { console.error('Dropdown did not open'); await browser.close(); process.exit(1); }
console.log(' items count:', opened.items.length);
console.log(' all checked initially:', opened.allChecked, '(expected true)');
console.log(' checkedCount:', opened.checkedCount, '/', opened.items.length);

// Screenshot
await page.screenshot({ path: 'test/filter-dropdown.png', fullPage: false });
console.log('Screenshot saved to test/filter-dropdown.png');

// Search: type "東" to narrow
await page.click('.cs-filter-dropdown .cs-fd-search-input', { clickCount: 3 });
await page.keyboard.type('東');
await new Promise(r => setTimeout(r, 120));
const afterSearch = await page.evaluate(() => {
  const el = document.querySelector('.cs-filter-dropdown');
  return [...el.querySelectorAll('.cs-fd-list .cs-fd-item-text')].map(n => n.textContent);
});
console.log('After search "東":', afterSearch);

// Clear search
await page.click('.cs-filter-dropdown .cs-fd-search-input', { clickCount: 3 });
await page.keyboard.press('Backspace');
await new Promise(r => setTimeout(r, 80));

// Uncheck "select all"
await page.click('.cs-filter-dropdown .cs-fd-all input[type="checkbox"]');
await new Promise(r => setTimeout(r, 80));
const afterUncheckAll = await page.evaluate(() => {
  const el = document.querySelector('.cs-filter-dropdown');
  const checked = [...el.querySelectorAll('.cs-fd-list .cs-fd-item input[type="checkbox"]')].filter(c => c.checked).length;
  return checked;
});
console.log('After uncheck-all, checked:', afterUncheckAll, '(expected 0)');

// Check only "東京" by clicking its checkbox
await page.evaluate(() => {
  const items = document.querySelectorAll('.cs-filter-dropdown .cs-fd-list .cs-fd-item');
  for (const it of items) {
    const txt = it.querySelector('.cs-fd-item-text').textContent;
    if (txt === '東京') {
      it.querySelector('input[type="checkbox"]').click();
      break;
    }
  }
});
await new Promise(r => setTimeout(r, 80));

// Apply
await page.click('.cs-filter-dropdown .cs-fd-apply');
await new Promise(r => setTimeout(r, 150));

const afterApply = await page.evaluate(() => {
  return {
    closed: !document.querySelector('.cs-filter-dropdown'),
    rowCount: window.sheet.rowCount(),
    hasFilter: window.sheet._filters.size,
  };
});
console.log('After apply: dropdown closed:', afterApply.closed);
console.log('After apply: rowCount:', afterApply.rowCount, '(should be < initial 500)');
console.log('After apply: filters set:', afterApply.hasFilter);

// Re-open dropdown to verify restoration of prior selection
await page.mouse.click(setup.cx, setup.cy);
await new Promise(r => setTimeout(r, 200));
const reopened = await page.evaluate(() => {
  const el = document.querySelector('.cs-filter-dropdown');
  if (!el) return null;
  const checked = [...el.querySelectorAll('.cs-fd-list .cs-fd-item')].filter(it => it.querySelector('input').checked).map(it => it.querySelector('.cs-fd-item-text').textContent);
  return checked;
});
console.log('Re-opened, checked items:', reopened);

// Click "Clear" button — should remove the filter and close
await page.click('.cs-filter-dropdown .cs-fd-btn'); // first button is クリア
await new Promise(r => setTimeout(r, 150));
const afterClear = await page.evaluate(() => ({
  closed: !document.querySelector('.cs-filter-dropdown'),
  rowCount: window.sheet.rowCount(),
  hasFilter: window.sheet._filters.size,
}));
console.log('After Clear: closed:', afterClear.closed, ' rowCount:', afterClear.rowCount, ' filters:', afterClear.hasFilter);

// Cancel test: open, modify, escape
await page.mouse.click(setup.cx, setup.cy);
await new Promise(r => setTimeout(r, 150));
await page.click('.cs-filter-dropdown .cs-fd-all input[type="checkbox"]');
await page.keyboard.press('Escape');
await new Promise(r => setTimeout(r, 100));
const afterEsc = await page.evaluate(() => ({
  closed: !document.querySelector('.cs-filter-dropdown'),
  filters: window.sheet._filters.size,
  rowCount: window.sheet.rowCount(),
}));
console.log('After Esc cancel: closed:', afterEsc.closed, ' filters:', afterEsc.filters, '(expected 0)');

await browser.close();
console.log('DONE');
