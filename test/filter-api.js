import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('filter-api');
const { browser, page, pageErrors } = await newPage(puppeteer);

const r = await page.evaluate(() => {
  const sheet = window.sheet;
  const out = {};
  out.before = sheet.rowCount();

  // Off mode: setFilter should be a no-op
  out.modeBefore = sheet._filteringMode;
  sheet.setFilter('city', v => v === '東京');
  out.afterFilterInOff = sheet.rowCount();

  // Switch to API mode
  sheet.setFilteringMode('api');
  out.modeAPI = sheet._filteringMode;

  // Set filter: only city='東京'
  sheet.setFilter('city', v => v === '東京');
  out.afterFilterAPI = sheet.rowCount();
  out.stats = sheet.getFilterStats();

  // Add second filter on product
  sheet.setFilter('product', v => v && v.startsWith('SE'));
  out.afterTwoFilters = sheet.rowCount();

  out.uniqueCityCount = sheet.getUniqueValues('city').length;
  out.uniqueProductCount = sheet.getUniqueValues('product').length;

  // Clear product filter
  sheet.clearFilter('product');
  out.afterClearProduct = sheet.rowCount();

  // Filter via value set
  sheet.setFilterValues('city', ['東京', '大阪']);
  out.afterValueFilter = sheet.rowCount();

  sheet.clearAllFilters();
  out.afterClearAll = sheet.rowCount();

  sheet.setFilteringMode('on');
  out.modeOn = sheet._filteringMode;
  out.topFixed = sheet._topFixedHeight();
  return out;
});

assert(r.before === 500, `initial rowCount === 500 (got ${r.before})`);
assert(r.modeBefore === 'off', `initial mode === "off" (got "${r.modeBefore}")`);
assert(r.afterFilterInOff === 500, `setFilter is a no-op in off mode (got ${r.afterFilterInOff})`);
assert(r.modeAPI === 'api', `setFilteringMode("api") switches mode (got "${r.modeAPI}")`);
assert(r.afterFilterAPI < 500 && r.afterFilterAPI > 0, `city="東京" filter shrinks rows (got ${r.afterFilterAPI})`);
assert(
  r.stats && typeof r.stats === 'object' && Object.keys(r.stats).length >= 1,
  `getFilterStats returns non-empty object (got ${JSON.stringify(r.stats)})`,
);
assert(r.afterTwoFilters <= r.afterFilterAPI, `adding product filter does not increase rows (${r.afterTwoFilters} <= ${r.afterFilterAPI})`);
assert(r.uniqueCityCount > 0, `getUniqueValues("city") > 0 (got ${r.uniqueCityCount})`);
assert(r.uniqueProductCount > 0, `getUniqueValues("product") > 0 (got ${r.uniqueProductCount})`);
assert(r.afterClearProduct >= r.afterTwoFilters, `clearFilter("product") does not decrease rows (${r.afterClearProduct} >= ${r.afterTwoFilters})`);
assert(r.afterValueFilter > 0 && r.afterValueFilter <= 500, `setFilterValues(city in [東京,大阪]) returns 1..500 (got ${r.afterValueFilter})`);
assert(r.afterClearAll === 500, `clearAllFilters restores 500 (got ${r.afterClearAll})`);
assert(r.modeOn === 'on', `setFilteringMode("on") switches mode (got "${r.modeOn}")`);
assert(r.topFixed === 52, `_topFixedHeight === 52 when filter row visible (got ${r.topFixed})`);
assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);

await browser.close();
finish();
