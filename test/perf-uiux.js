// perf-uiux.js — performance & UI/UX improvements test suite.
//
// 仕様（フェーズ1で定義したテストケース）:
//
// [A] 均一行高の高速レイアウトパス（性能最適化の回帰ガード）
//   - wrapText 列が無いシートでは _rowHeights / _rowYs を構築しない（null のまま
//     算術フォールバックで動作する）。
//   - 正常系(三角測量): スクロール高さ・行ジオメトリは従来どおり
//     (topFixed + n*rowHeight)。
//
// [B] 二分探索ルックアップヘルパー _colAtX / _rowAtY
//   - _colAtX(docX): ドキュメント X 座標(行ヘッダ幅込み)から列 idx。範囲外は -1。
//   - _rowAtY(docY): ドキュメント Y 座標(固定ヘッダ込み)から表示行 idx。範囲外は -1。
//   - 正常系(三角測量): 列0 と 列2、行3 と 行0 で検証。
//
// [C] 可変行高（wrapText）でのヒットテスト
//   - 行0 が複数行に折り返して高くなっている場合でも、行1/行2 のクリックで
//     正しい行が選択される（従来は固定行高で割るため下の行を誤選択）。
//   - 正常系(三角測量): 行1 のクリックと行2 のクリック。
//
// [D] Ctrl+矢印: データ端へジャンプ（Excel 互換）
//   - 連続データ内: その方向のデータ連続領域の端へ移動。
//   - 隣が空: 次の非空セルへ、無ければグリッド端へ。
//   - Shift+Ctrl+矢印: anchor を保持したまま focus のみ移動（範囲拡張）。
//   - 正常系(三角測量): Ctrl+Down(→最終行), Ctrl+Up(→先頭行), Ctrl+Right(→データ右端)。
//
// [E] 列ヘッダのホバーハイライト
//   - ヘッダ上にポインタがあるとき _hover.col がその列になり、
//     ヘッダ背景が --cs-header-bg-hover (#e8e8e8) で描画される。
//   - ヘッダ外へ移動すると解除される。
//
// [F] モーダルの Escape クローズ
//   - 行編集モーダル表示中に Escape → モーダルが閉じ、canvas にフォーカスが戻る。
//   - 未保存警告ダイアログ表示中に Escape → キャンセル扱いで閉じる。
//
// [G] フィルタドロップダウンのビューポート内クランプ
//   - 幅は列幅に追従するが 400px を上限とする。
//   - 右端で開いても right <= innerWidth に収まる（左へ寄せる）。
//   - 縦に収まらない場合は maxHeight を縮めて bottom <= innerHeight に収まる。
//
// Run: node serve.js 8765 &  →  node test/perf-uiux.js

import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('perf-uiux');
const { browser, page, pageErrors } = await newPage(puppeteer);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ===== [A] uniform-row-height fast path =====
{
  const a = await page.evaluate(() => {
    const s = window.sheet;
    return {
      rowYsNull: s._rowYs === null,
      rowHeightsNull: s._rowHeights === null,
      // geometry must still be correct via arithmetic fallback
      y0: s._rowY(0),
      y3: s._rowY(3),
      topFixed: s._topFixedHeight(),
      rowH: s._rowHeight,
      totalH: s._totalHeight(),
      displayLen: s._displayRowCount(),
    };
  });
  assert(a.rowYsNull, '[A] no-wrapText sheet keeps _rowYs === null (no O(n) layout array)');
  assert(a.rowHeightsNull, '[A] no-wrapText sheet keeps _rowHeights === null');
  assert(a.y0 === a.topFixed, `[A] _rowY(0) === topFixedHeight (${a.y0})`);
  assert(a.y3 === a.topFixed + 3 * a.rowH, `[A] _rowY(3) arithmetic fallback (${a.y3})`);
  assert(a.totalH === a.topFixed + a.displayLen * a.rowH, '[A] _totalHeight matches uniform layout');
}

// ===== [B] binary-search lookup helpers =====
{
  const b = await page.evaluate(() => {
    const s = window.sheet;
    const hasFns = typeof s._colAtX === 'function' && typeof s._rowAtY === 'function';
    if (!hasFns) return { hasFns };
    return {
      hasFns,
      c0: s._colAtX(s._rowHeaderWidth + 5),
      c2: s._colAtX(s._colX(2) + 5),
      cOut: s._colAtX(s._colX(s.columnCount() - 1) + s._columns[s.columnCount() - 1].width + 50),
      r0: s._rowAtY(s._topFixedHeight() + 2),
      r3: s._rowAtY(s._topFixedHeight() + s._rowHeight * 3 + 2),
      rOut: s._rowAtY(s._topFixedHeight() - 5),
    };
  });
  assert(b.hasFns, '[B] _colAtX / _rowAtY helpers exist');
  if (b.hasFns) {
    assert(b.c0 === 0, `[B] _colAtX resolves column 0 (got ${b.c0})`);
    assert(b.c2 === 2, `[B] _colAtX resolves column 2 (got ${b.c2})`);
    assert(b.cOut === -1, `[B] _colAtX returns -1 past last column (got ${b.cOut})`);
    assert(b.r0 === 0, `[B] _rowAtY resolves row 0 (got ${b.r0})`);
    assert(b.r3 === 3, `[B] _rowAtY resolves row 3 (got ${b.r3})`);
    assert(b.rOut === -1, `[B] _rowAtY returns -1 above body (got ${b.rOut})`);
  }
}

// ===== [D] Ctrl+Arrow jump-to-data-edge =====
{
  await page.evaluate(() => {
    const s = window.sheet;
    s.scroller.scrollTop = 0;
    s.scroller.scrollLeft = 0;
    s._selectCell(5, 0);
    s.focus();
  });
  await page.keyboard.down('Control');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Control');
  let sel = await page.evaluate(() => window.sheet._sel);
  assert(sel && sel.anchor.r === 499 && sel.focus.r === 499,
    `[D] Ctrl+Down jumps to last data row 499 (got ${sel && sel.anchor.r})`);

  await page.keyboard.down('Control');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.up('Control');
  sel = await page.evaluate(() => window.sheet._sel);
  assert(sel && sel.anchor.r === 0, `[D] Ctrl+Up jumps back to row 0 (got ${sel && sel.anchor.r})`);

  // memo column (idx 7) is empty for all rows → contiguous data run is cols 0..6
  await page.evaluate(() => window.sheet._selectCell(0, 0));
  await page.keyboard.down('Control');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Control');
  sel = await page.evaluate(() => window.sheet._sel);
  assert(sel && sel.anchor.c === 6,
    `[D] Ctrl+Right stops at last non-empty column 6 (got ${sel && sel.anchor.c})`);

  // Shift+Ctrl+Down extends: anchor stays, focus jumps
  await page.evaluate(() => window.sheet._selectCell(5, 1));
  await page.keyboard.down('Control');
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await page.keyboard.up('Control');
  sel = await page.evaluate(() => window.sheet._sel);
  assert(sel && sel.anchor.r === 5 && sel.focus.r === 499,
    `[D] Shift+Ctrl+Down extends selection anchor=5 focus=499 (got a=${sel && sel.anchor.r} f=${sel && sel.focus.r})`);
}

// ===== [C] variable row-height hit testing (wrapText) =====
{
  await page.evaluate(async () => {
    const { CanvasSheet } = await import('/src/CanvasSheet.js');
    const div = document.createElement('div');
    div.id = 'wrapgrid';
    div.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:400px;z-index:5000;background:#fff;';
    document.body.appendChild(div);
    window.wrapSheet = new CanvasSheet(div, {
      columns: [
        { field: 'a', header: 'A', width: 100, wrapText: true },
        { field: 'b', header: 'B', width: 100 },
      ],
      data: [
        { a: 'long wrapping text 1234567890 abcdefghijklmnopqrstuvwxyz 1234567890', b: 'r0' },
        { a: 'x', b: 'r1' },
        { a: 'y', b: 'r2' },
      ],
      appendEmptyRow: false,
    });
  });
  await sleep(250);

  const geom = await page.evaluate(() => {
    const s = window.wrapSheet;
    return {
      h0: s._rowHeights ? s._rowHeights[0] : null,
      h1: s._rowHeights ? s._rowHeights[1] : null,
    };
  });
  assert(geom.h0 != null && geom.h1 != null && geom.h0 > geom.h1,
    `[C] wrapped row 0 is taller than row 1 (h0=${geom.h0}, h1=${geom.h1})`);

  // click into row 1 (just below the tall wrapped row 0)
  let pt = await page.evaluate(() => {
    const s = window.wrapSheet;
    const rect = s.canvas.getBoundingClientRect();
    return {
      x: rect.left + s._rowHeaderWidth + 150, // column B
      y: rect.top + s._rowY(1) - s._scrollTop + 4,
    };
  });
  await page.mouse.click(pt.x, pt.y);
  await sleep(50);
  let sel = await page.evaluate(() => window.wrapSheet._sel);
  assert(sel && sel.anchor.r === 1,
    `[C] click just below wrapped row selects row 1 (got ${sel && sel.anchor.r})`);

  // triangulation: click into row 2
  pt = await page.evaluate(() => {
    const s = window.wrapSheet;
    const rect = s.canvas.getBoundingClientRect();
    return {
      x: rect.left + s._rowHeaderWidth + 150,
      y: rect.top + s._rowY(2) - s._scrollTop + 4,
    };
  });
  await page.mouse.click(pt.x, pt.y);
  await sleep(50);
  sel = await page.evaluate(() => window.wrapSheet._sel);
  assert(sel && sel.anchor.r === 2,
    `[C] click into third row selects row 2 (got ${sel && sel.anchor.r})`);

  await page.evaluate(() => {
    window.wrapSheet.destroy();
    document.getElementById('wrapgrid').remove();
    delete window.wrapSheet;
  });
}

// ===== [E] column-header hover highlight =====
{
  // move pointer over column 2's header (away from text / boundaries)
  const pt = await page.evaluate(() => {
    const s = window.sheet;
    const rect = s.canvas.getBoundingClientRect();
    return { x: rect.left + s._colX(2) - s._scrollLeft + 65, y: rect.top + 3 };
  });
  await page.mouse.move(pt.x, pt.y);
  await sleep(150);
  const hov = await page.evaluate(() => {
    const s = window.sheet;
    const rect = s.canvas.getBoundingClientRect();
    const px = Math.round((s._colX(2) - s._scrollLeft + 65) * s._dpr);
    const py = Math.round(3 * s._dpr);
    const d = s.ctx.getImageData(px, py, 1, 1).data;
    return { col: s._hover ? s._hover.col : undefined, rgb: [d[0], d[1], d[2]] };
  });
  assert(hov.col === 2, `[E] hover over header sets _hover.col=2 (got ${hov.col})`);
  assert(hov.rgb[0] === 232 && hov.rgb[1] === 232 && hov.rgb[2] === 232,
    `[E] hovered header painted with --cs-header-bg-hover #e8e8e8 (got rgb(${hov.rgb}))`);

  // move into the body → hover cleared
  const body = await page.evaluate(() => {
    const s = window.sheet;
    const rect = s.canvas.getBoundingClientRect();
    return { x: rect.left + 200, y: rect.top + s._topFixedHeight() + 100 };
  });
  await page.mouse.move(body.x, body.y);
  await sleep(150);
  const hov2 = await page.evaluate(() => window.sheet._hover.col);
  assert(hov2 === -1, `[E] hover cleared when leaving header (got ${hov2})`);
}

// ===== [F] modal Escape-to-close =====
{
  // clean sheet → dblclick opens the row edit modal directly
  const pt = await page.evaluate(() => {
    const s = window.sheet;
    const rect = s.canvas.getBoundingClientRect();
    return { x: rect.left + s._colX(1) - s._scrollLeft + 20, y: rect.top + s._topFixedHeight() + s._rowHeight * 2 + 5 };
  });
  await page.mouse.click(pt.x, pt.y, { clickCount: 2 });
  await sleep(150);
  let open = await page.evaluate(() => !!document.querySelector('.cs-modal-overlay'));
  assert(open, '[F] double-click opens row edit modal');

  await page.keyboard.press('Escape');
  await sleep(100);
  const afterEsc = await page.evaluate(() => ({
    open: !!document.querySelector('.cs-modal-overlay'),
    canvasFocused: document.activeElement === window.sheet.canvas,
  }));
  assert(!afterEsc.open, '[F] Escape closes row edit modal');
  assert(afterEsc.canvasFocused, '[F] focus returns to grid canvas after Escape');

  // make a change → dblclick now shows the unsaved-changes warning dialog
  await page.evaluate(() => { window.sheet._selectCell(2, 1); window.sheet.focus(); });
  await page.keyboard.type('abc');
  await page.keyboard.press('Enter');
  await sleep(100);
  const hasChanges = await page.evaluate(() => window.sheet.hasChanges());
  assert(hasChanges, '[F] typed edit marks sheet dirty');

  await page.mouse.click(pt.x, pt.y, { clickCount: 2 });
  await sleep(150);
  open = await page.evaluate(() => !!document.querySelector('.cs-warn-modal-overlay'));
  assert(open, '[F] double-click with unsaved changes opens warning dialog');

  await page.keyboard.press('Escape');
  await sleep(100);
  const warnAfter = await page.evaluate(() => !!document.querySelector('.cs-warn-modal-overlay'));
  assert(!warnAfter, '[F] Escape cancels the warning dialog');

  await page.evaluate(() => window.sheet.discardChanges());
}

// ===== [G] filter dropdown viewport clamping =====
{
  await page.evaluate(() => {
    // give the grid the full window width so we can push a column to the right edge
    const panel = document.querySelector('.panel');
    if (panel) panel.style.display = 'none';
    document.querySelector('.layout').style.gridTemplateColumns = '1fr';
  });
  await page.setViewport({ width: 900, height: 360, deviceScaleFactor: 1 });
  await page.evaluate(() => {
    const s = window.sheet;
    s.setFilteringMode('on');
    s._columns[7].width = 2000;
    s._updateSizes();
    s._scheduleRender();
  });
  await sleep(300);

  // open the (very wide) memo column's dropdown near the right edge
  let pt = await page.evaluate(() => {
    const s = window.sheet;
    const rect = s.canvas.getBoundingClientRect();
    return {
      x: rect.left + s._colX(7) - s._scrollLeft + 30,
      y: rect.top + s._headerHeight + s._filterRowHeight / 2,
    };
  });
  await page.mouse.click(pt.x, pt.y);
  await sleep(200);
  let dd = await page.evaluate(() => {
    const el = document.querySelector('.cs-filter-dropdown');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, width: r.width, innerW: window.innerWidth };
  });
  assert(dd, '[G] filter dropdown opens');
  assert(dd && dd.width <= 400, `[G] dropdown width capped at 400px (got ${dd && dd.width})`);
  assert(dd && dd.right <= dd.innerW && dd.left >= 0,
    `[G] dropdown clamped inside right edge (right=${dd && dd.right}, innerW=${dd && dd.innerW})`);
  await page.keyboard.press('Escape');
  await sleep(100);

  // triangulation: a column with many unique values on a short viewport → bottom clamp
  pt = await page.evaluate(() => {
    const s = window.sheet;
    const rect = s.canvas.getBoundingClientRect();
    return {
      x: rect.left + s._colX(4) - s._scrollLeft + 30,
      y: rect.top + s._headerHeight + s._filterRowHeight / 2,
    };
  });
  await page.mouse.click(pt.x, pt.y);
  await sleep(200);
  dd = await page.evaluate(() => {
    const el = document.querySelector('.cs-filter-dropdown');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, innerH: window.innerHeight };
  });
  assert(dd, '[G] second dropdown opens');
  assert(dd && dd.bottom <= dd.innerH && dd.top >= 0,
    `[G] dropdown clamped inside bottom edge (bottom=${dd && dd.bottom}, innerH=${dd && dd.innerH})`);
  await page.keyboard.press('Escape');
}

assert(pageErrors.length === 0, `no page errors (${pageErrors.join('; ') || 'none'})`);

await browser.close();
finish();
