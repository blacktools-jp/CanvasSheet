// Capture all documentation screenshots into docs/images/*.png
// Run: node test/capture-docs.js   (server must be on http://localhost:8765)

import puppeteer from 'puppeteer';
import fs from 'fs';
import path from 'path';

const OUT = 'docs/images';
fs.mkdirSync(OUT, { recursive: true });

const BASE = 'http://localhost:8765';

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--enable-features=ClipboardAPI'],
});

const captured = [];

async function shot(page, name, clip = null) {
  const file = path.join(OUT, name);
  try {
    const opts = { path: file };
    if (clip) opts.clip = clip;
    await page.screenshot(opts);
    const st = fs.statSync(file);
    captured.push({ name, size: st.size });
    console.log('  OK ', name, '(' + st.size + ' bytes)');
  } catch (e) {
    console.log('  FAIL', name, ':', e.message);
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function newPage(width = 1500, height = 950) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 2 });
  page.on('pageerror', err => console.log('  PAGE ERR:', err.message));
  return page;
}

async function gotoBasic(page) {
  await page.goto(BASE + '/examples/basic.html', { waitUntil: 'networkidle0' });
  await sleep(500);
}

async function gotoShowcase(page) {
  await page.goto(BASE + '/examples/showcase.html', { waitUntil: 'networkidle0' });
  await sleep(700);
}

// ============================================================
// 1-3) basic-spreadjs / basic-excel / basic-google
// ============================================================
async function capBasicThemes() {
  console.log('== basic theme triplet ==');
  for (const [theme, fname] of [
    ['spreadjs', 'basic-spreadjs.png'],
    ['excel',    'basic-excel.png'],
    ['google',   'basic-google.png'],
  ]) {
    try {
      const page = await newPage(1500, 920);
      await gotoBasic(page);
      await page.select('#theme', theme);
      await sleep(350);
      // Make a multi-cell selection that looks "alive"
      await page.evaluate(() => {
        const s = window.sheet;
        s._sel = { anchor: { r: 3, c: 2 }, focus: { r: 7, c: 5 }, type: 'cell' };
        s._scheduleRender();
      });
      await sleep(150);
      await shot(page, fname);
      await page.close();
    } catch (e) { console.log('  err:', e.message); }
  }
}

// ============================================================
// 4) showcase-overview
// ============================================================
async function capShowcaseOverview() {
  console.log('== showcase-overview ==');
  try {
    const page = await newPage(1600, 950);
    await gotoShowcase(page);
    // Scroll a bit so we see conditional-formatted rows already
    await page.evaluate(() => { window.sheet._scrollTop = 0; window.sheet._scheduleRender(); });
    await sleep(200);
    await shot(page, 'showcase-overview.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 5) showcase-conditional — zoom on top of grid
// ============================================================
async function capShowcaseConditional() {
  console.log('== showcase-conditional ==');
  try {
    const page = await newPage(1500, 900);
    await gotoShowcase(page);
    await sleep(300);
    // Clip to the grid area only
    const clip = await page.evaluate(() => {
      const el = document.querySelector('.grid-card');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: Math.min(r.width, 1300), height: Math.min(r.height, 520) };
    });
    if (clip) await shot(page, 'showcase-conditional.png', clip);
    else await shot(page, 'showcase-conditional.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 6) edit-mode — show input overlay
// ============================================================
async function capEditMode() {
  console.log('== edit-mode ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    // Place selection and open editor on a memo cell
    await page.evaluate(() => {
      const s = window.sheet;
      const memoIdx = s._columns.findIndex(c => c.field === 'memo');
      s._sel = { anchor: { r: 4, c: memoIdx }, focus: { r: 4, c: memoIdx }, type: 'cell' };
      s.focus();
      s._startEdit(4, memoIdx, '編集中のテキストです');
    });
    await sleep(250);
    await shot(page, 'edit-mode.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 7) range-selection — drag rectangle with fill handle
// ============================================================
async function capRangeSelection() {
  console.log('== range-selection ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    await page.evaluate(() => {
      const s = window.sheet;
      s._sel = { anchor: { r: 2, c: 1 }, focus: { r: 9, c: 4 }, type: 'cell' };
      s._scheduleRender();
    });
    await sleep(200);
    await shot(page, 'range-selection.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 8) row-selection — multi-row via row headers
// ============================================================
async function capRowSelection() {
  console.log('== row-selection ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    await page.evaluate(() => {
      const s = window.sheet;
      const lastCol = s._columns.length - 1;
      s._sel = { anchor: { r: 3, c: 0 }, focus: { r: 7, c: lastCol }, type: 'row' };
      s._scheduleRender();
    });
    await sleep(200);
    await shot(page, 'row-selection.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 9) col-selection-sort — column header + sort arrow
// ============================================================
async function capColSelectionSort() {
  console.log('== col-selection-sort ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    // Sort by unitPrice desc and select that column
    await page.evaluate(() => {
      const s = window.sheet;
      const c = s._columns.findIndex(col => col.field === 'unitPrice');
      // Apply sort by clicking simulated: use API
      s.sortBy ? s.sortBy(c, 'desc') : (s._sort = { col: c, dir: 'desc' }, s._applySort());
      const lastR = s.rowCount() - 1;
      s._sel = { anchor: { r: 0, c }, focus: { r: lastR, c }, type: 'col' };
      s._scheduleRender();
    });
    await sleep(250);
    await shot(page, 'col-selection-sort.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 10) context-menu — open with right click on a cell
// ============================================================
async function capContextMenu() {
  console.log('== context-menu ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    // Right-click in the middle of the grid
    const pos = await page.evaluate(() => {
      const s = window.sheet;
      const r = s.canvas.getBoundingClientRect();
      // target row 4, col 2
      const c = 2, row = 4;
      const x = r.left + s._colX(c) - s._scrollLeft + s._colWidth(c) / 2;
      const y = r.top + s._topFixedHeight() + row * s._rowHeight + s._rowHeight / 2 - s._scrollTop;
      // Establish a selection first
      s._sel = { anchor: { r: row, c }, focus: { r: row, c }, type: 'cell' };
      s._scheduleRender();
      return { x, y };
    });
    await sleep(120);
    await page.mouse.click(pos.x, pos.y, { button: 'right' });
    await sleep(300);
    await shot(page, 'context-menu.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 11) filter-row — show filter row enabled
// ============================================================
async function capFilterRow() {
  console.log('== filter-row ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    await page.evaluate(() => { window.sheet.setFilteringMode('on'); });
    await sleep(200);
    await shot(page, 'filter-row.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 12) filter-dropdown — open dropdown with search + checkboxes
// ============================================================
async function capFilterDropdown() {
  console.log('== filter-dropdown ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    const pos = await page.evaluate(() => {
      const s = window.sheet;
      s.setFilteringMode('on');
      const cityIdx = s._columns.findIndex(c => c.field === 'city');
      const r = s.canvas.getBoundingClientRect();
      const cx = r.left + s._colX(cityIdx) - s._scrollLeft + s._colWidth(cityIdx) / 2;
      const cy = r.top + s._headerHeight + s._filterRowHeight / 2;
      return { cx, cy };
    });
    await sleep(220);
    await page.mouse.click(pos.cx, pos.cy);
    await sleep(350);
    await shot(page, 'filter-dropdown.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 13) filter-applied — show grid after applying filter
// ============================================================
async function capFilterApplied() {
  console.log('== filter-applied ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    await page.evaluate(() => {
      const s = window.sheet;
      s.setFilteringMode('on');
      const cityIdx = s._columns.findIndex(c => c.field === 'city');
      // Apply filter to 3 cities so result is interesting
      s.setFilterValues(cityIdx, ['東京', '大阪', '名古屋']);
      // Also sort by qty desc to look richer
      const qtyIdx = s._columns.findIndex(c => c.field === 'qty');
      if (s.sortBy) s.sortBy(qtyIdx, 'desc');
      else { s._sort = { col: qtyIdx, dir: 'desc' }; s._applySort(); }
      s._scheduleRender();
    });
    await sleep(300);
    await shot(page, 'filter-applied.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 14) phantom-row — scroll to bottom showing phantom row
// ============================================================
async function capPhantomRow() {
  console.log('== phantom-row ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    await page.evaluate(() => {
      const s = window.sheet;
      // Scroll close to bottom so phantom row is visible
      const total = s._displayRowCount() * s._rowHeight + s._topFixedHeight();
      const vh = s.canvas.clientHeight;
      s._scrollTop = Math.max(0, total - vh + 4);
      s._scheduleRender();
    });
    await sleep(220);
    await shot(page, 'phantom-row.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 15) paste-insert — show selection after paste-insert
// ============================================================
async function capPasteInsert() {
  console.log('== paste-insert ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    // Simulate a paste-insert: insert 4 rows at position 5 and highlight that range
    await page.evaluate(() => {
      const s = window.sheet;
      // Use insertRow API to mark the inserted block by adding rows then selecting
      for (let i = 0; i < 4; i++) s.insertRow(5 + i);
      // Fill them with sample data so it looks meaningful (copy from row 1)
      const src = s._data[s._rowOrder[0]];
      for (let i = 0; i < 4; i++) {
        const di = s._rowOrder[5 + i];
        const row = s._data[di];
        for (const col of s._columns) {
          if (col.field === 'id') continue;
          row[col.field] = src[col.field];
        }
      }
      const lastCol = s._columns.length - 1;
      s._sel = { anchor: { r: 5, c: 0 }, focus: { r: 8, c: lastCol }, type: 'cell' };
      s._scheduleRender();
    });
    await sleep(250);
    await shot(page, 'paste-insert.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 16) chunked-progress — simulate long chunked op to show overlay
// ============================================================
async function capChunkedProgress() {
  console.log('== chunked-progress ==');
  try {
    const page = await newPage(1500, 900);
    await gotoBasic(page);
    await page.evaluate(() => {
      const s = window.sheet;
      s._sel = { anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 }, type: 'cell' };
      window.__chunkedTestPromise = s._runChunked({
        total: 2000,
        label: '大量データ反映中... (2,000 行)',
        processOne: () => {
          let x = 0;
          for (let k = 0; k < 100000; k++) x += Math.sqrt(k);
          window.__sum = x;
        },
        onComplete: () => {},
        onCancel: () => {},
      });
    });
    await sleep(180);
    await shot(page, 'chunked-progress.png');
    await page.evaluate(() => window.__chunkedTestPromise);
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 17) save-flow — showcase, edit a cell, click save -> dialog
// ============================================================
async function capSaveFlow() {
  console.log('== save-flow ==');
  try {
    const page = await newPage(1500, 900);
    await gotoShowcase(page);
    // Intercept the alert -> instead replace alert with a visible div so screenshot shows it
    await page.evaluate(() => {
      window.alert = (msg) => {
        const div = document.createElement('div');
        div.id = '__fakeAlert';
        div.style.cssText = `
          position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
          background: #fff; border: 1px solid #c8d0dc; border-radius: 10px;
          padding: 24px 30px; box-shadow: 0 12px 40px rgba(20,30,50,0.25);
          font-family: 'Yu Gothic UI','Meiryo','Segoe UI',sans-serif; font-size: 13px;
          z-index: 99999; white-space: pre-line; min-width: 280px;
        `;
        const title = document.createElement('div');
        title.style.cssText = 'font-weight:700; font-size:14px; margin-bottom:10px; color:#185a9c;';
        title.textContent = '保存完了';
        const body = document.createElement('div');
        body.style.cssText = 'color:#1a1f2c; line-height:1.7;';
        body.textContent = msg;
        const ok = document.createElement('button');
        ok.textContent = 'OK';
        ok.style.cssText = `
          margin-top: 16px; padding: 6px 18px; border-radius: 6px;
          border: 1px solid #2173c7; background: #2173c7; color: #fff;
          cursor: pointer; font: inherit;
        `;
        div.appendChild(title); div.appendChild(body); div.appendChild(ok);
        document.body.appendChild(div);
      };
      const s = window.sheet;
      // Make 3 edits so the dirty count is non-zero
      s._execEdit([{ dataIdx: s._rowOrder[0], field: 'memo', oldVal: '', newVal: '至急対応' }]);
      s._execEdit([{ dataIdx: s._rowOrder[1], field: 'memo', oldVal: '', newVal: '在庫確認待ち' }]);
      s._execEdit([{ dataIdx: s._rowOrder[2], field: 'qty',  oldVal: s._data[s._rowOrder[2]].qty, newVal: 99 }]);
    });
    await sleep(250);
    // Click save button
    await page.click('#save');
    // Wait for "alert" dialog to render (save handler has 250ms delay)
    await sleep(700);
    await shot(page, 'save-flow.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 18) primary-key-header — PK column header style
// ============================================================
async function capPrimaryKeyHeader() {
  console.log('== primary-key-header ==');
  try {
    const page = await newPage(1100, 600);
    await gotoBasic(page);
    await page.evaluate(async () => {
      const { CanvasSheet } = await import('/src/CanvasSheet.js');
      const host = document.querySelector('#grid');
      host.innerHTML = '';
      const sheet = new CanvasSheet(host, {
        columns: [
          { field: 'order_no', header: '注文番号', primaryKey: true, width: 130 },
          { field: 'line_no',  header: '行番号',   primaryKey: true, type: 'number', width: 90,  align: 'right' },
          { field: 'product',  header: '商品',     width: 180 },
          { field: 'qty',      header: '数量',     width: 80,  type: 'number', align: 'right' },
          { field: 'unitPrice',header: '単価',     width: 110, type: 'currency', align: 'right' },
          { field: 'memo',     header: 'メモ',     width: 240 },
        ],
        data: [
          { order_no: 'ORD-00001', line_no: 1, product: 'SE-100 標準ユニット', qty: 10, unitPrice: 12800, memo: '至急' },
          { order_no: 'ORD-00001', line_no: 2, product: 'WC-ALL 配線セット',   qty: 10, unitPrice:  3400, memo: '' },
          { order_no: 'ORD-00002', line_no: 1, product: 'SE-180 高負荷型',     qty:  3, unitPrice: 48000, memo: '海外発送' },
          { order_no: 'ORD-00003', line_no: 1, product: 'MC-7 モーターアセンブリ', qty: 24, unitPrice: 8200, memo: '' },
          { order_no: 'ORD-00003', line_no: 2, product: 'CT-3 制御カード',     qty: 24, unitPrice: 5600, memo: '' },
          { order_no: 'ORD-00003', line_no: 3, product: 'HB-15 ハウジング',    qty: 24, unitPrice: 1900, memo: '色違い指定' },
        ],
        appendEmptyRow: false,
      });
      window.sheet = sheet;
    });
    await sleep(250);
    // Clip just the upper part: header + a few rows so the PK left-stripe is prominent
    const clip = await page.evaluate(() => {
      const c = document.querySelector('#grid canvas');
      const r = c.getBoundingClientRect();
      return { x: r.x, y: r.y, width: Math.min(r.width, 870), height: 220 };
    });
    await shot(page, 'primary-key-header.png', clip);
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 19) theme-comparison — 3 themes side by side (composite)
// ============================================================
async function capThemeComparison() {
  console.log('== theme-comparison ==');
  try {
    // Strategy: render a single HTML page with 3 sheets stacked horizontally.
    // We must navigate to the dev-server origin first so that the dynamic
    // import('http://localhost:8765/src/CanvasSheet.js') is treated as a
    // same-origin module (about:blank has an opaque origin).
    const page = await newPage(1800, 600);
    await page.goto(BASE + '/examples/basic.html', { waitUntil: 'networkidle0' });
    await page.setContent(`
      <!doctype html><html><head><meta charset="utf-8">
      <link rel="stylesheet" href="${BASE}/src/styles.css" />
      <style>
        body { margin:0; padding:16px; background:#eef1f6; font-family:"Yu Gothic UI","Meiryo","Segoe UI",sans-serif; }
        .wrap { display:grid; grid-template-columns: 1fr 1fr 1fr; gap:16px; }
        .col { background:#fff; border-radius:8px; box-shadow:0 1px 4px rgba(0,0,0,.08); overflow:hidden; }
        .col h3 { margin:0; padding:10px 14px; font-size:13px; background:#f8fafc; border-bottom:1px solid #dde2ea; color:#1f1f1f; }
        .grid { width:100%; height:420px; }
      </style>
      </head><body>
        <div class="wrap">
          <div class="col"><h3>SpreadJS theme</h3><div id="g1" class="grid"></div></div>
          <div class="col"><h3>Excel theme</h3><div id="g2" class="grid"></div></div>
          <div class="col"><h3>Google Sheets theme</h3><div id="g3" class="grid"></div></div>
        </div>
        <script type="module">
          const { CanvasSheet } = await import('${BASE}/src/CanvasSheet.js');
          const cols = [
            { field:'id', header:'ID', width:50, type:'number', align:'right' },
            { field:'name', header:'担当', width:90 },
            { field:'qty', header:'数量', width:60, type:'number', align:'right' },
            { field:'unitPrice', header:'単価', width:90, type:'currency', align:'right' },
          ];
          const NAMES = ['田中','佐藤','鈴木','高橋','伊藤','渡辺','山本','中村','小林','加藤','吉田','山田','松本','井上'];
          function gen() {
            const out = [];
            for (let i=0;i<60;i++) {
              out.push({
                id:i+1,
                name: NAMES[i%NAMES.length],
                qty: 1 + Math.floor((i*7) % 50),
                unitPrice: 1000 + ((i*1373) % 48000),
              });
            }
            return out;
          }
          window.s1 = new CanvasSheet('#g1', { columns:cols, data:gen(), theme:'spreadjs' });
          window.s2 = new CanvasSheet('#g2', { columns:cols, data:gen(), theme:'excel' });
          window.s3 = new CanvasSheet('#g3', { columns:cols, data:gen(), theme:'google' });
          for (const s of [window.s1, window.s2, window.s3]) {
            s._sel = { anchor:{r:2,c:1}, focus:{r:5,c:3}, type:'cell' };
            s._scheduleRender();
          }
        </script>
      </body></html>
    `, { waitUntil: 'domcontentloaded', timeout: 15000 });
    // Wait until all three sheets have a canvas mounted
    try {
      await page.waitForFunction(
        () => !!(document.querySelector('#g1 canvas') &&
                 document.querySelector('#g2 canvas') &&
                 document.querySelector('#g3 canvas')),
        { timeout: 10000 }
      );
    } catch (_) { /* fall through and just snap */ }
    await sleep(800);
    await shot(page, 'theme-comparison.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 20) landing-hero — top of the landing page
// ============================================================
async function capLandingHero() {
  console.log('== landing-hero ==');
  try {
    const page = await newPage(1500, 900);
    await page.goto(BASE + '/landing/', { waitUntil: 'networkidle0' });
    await sleep(700);
    await shot(page, 'landing-hero.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// 21) landing-features — features section
// ============================================================
async function capLandingFeatures() {
  console.log('== landing-features ==');
  try {
    const page = await newPage(1500, 1050);
    await page.goto(BASE + '/landing/', { waitUntil: 'networkidle0' });
    await sleep(500);
    await page.evaluate(() => {
      const el = document.getElementById('features');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await sleep(400);
    await shot(page, 'landing-features.png');
    await page.close();
  } catch (e) { console.log('  err:', e.message); }
}

// ============================================================
// Main
// ============================================================
const tasks = [
  capBasicThemes,
  capShowcaseOverview,
  capShowcaseConditional,
  capEditMode,
  capRangeSelection,
  capRowSelection,
  capColSelectionSort,
  capContextMenu,
  capFilterRow,
  capFilterDropdown,
  capFilterApplied,
  capPhantomRow,
  capPasteInsert,
  capChunkedProgress,
  capSaveFlow,
  capPrimaryKeyHeader,
  capThemeComparison,
  capLandingHero,
  capLandingFeatures,
];

for (const t of tasks) {
  try { await t(); }
  catch (e) { console.log('TASK ERR:', t.name, e.message); }
}

await browser.close();

console.log('\n=== Summary ===');
console.log('Captured', captured.length, 'images:');
for (const c of captured) console.log('  ', c.name, c.size);
