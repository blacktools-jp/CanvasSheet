import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('smoke');
const { browser, page, pageErrors } = await newPage(puppeteer);

const info = await page.evaluate(() => {
  const root = document.querySelector('#grid');
  const canvas = document.querySelector('canvas.cs-canvas');
  const host = document.querySelector('.cs-canvas-host');
  const scroller = document.querySelector('.cs-scroller');
  const rect = el => (el ? el.getBoundingClientRect() : null);
  return {
    rootRect: rect(root),
    scrollerRect: rect(scroller),
    hostRect: rect(host),
    canvasRect: rect(canvas),
    canvasInnerW: canvas?.width,
    canvasInnerH: canvas?.height,
    sheetExists: !!window.sheet,
    rowCount: window.sheet?.rowCount(),
    colCount: window.sheet?.columnCount(),
    // ファントム行へのヒットテストと選択の検証
    phantomHit: (() => {
      if (!window.sheet) return null;
      const phantomIdx = window.sheet._rowOrder.length;
      const oldScrollTop = window.sheet._scrollTop;
      
      // ファントム行が見えるように一時的に最下部までスクロール
      window.sheet._ensureVisible(phantomIdx, 0);
      window.sheet._scrollTop = window.sheet.scroller.scrollTop;
      window.sheet._scrollLeft = window.sheet.scroller.scrollLeft;
      
      const cRect = canvas.getBoundingClientRect();
      const topFixed = window.sheet._topFixedHeight();
      const headerW = window.sheet._rowHeaderWidth;
      const rowH = window.sheet._rowHeight;
      const colW = window.sheet._colWidth(0);
      
      const cellY = window.sheet._rowY(phantomIdx) - window.sheet._scrollTop;
      const testX = cRect.left + headerW + colW / 2;
      const testY = cRect.top + cellY + rowH / 2;
      
      const localX = testX - cRect.left;
      const localY = testY - cRect.top;
      
      const hit = window.sheet._hitTest(testX, testY);
      
      // 選択の検証
      window.sheet._selectCell(phantomIdx, 0);
      const sel = window.sheet._sel;
      
      // スクロール状態を元に戻す
      window.sheet.scroller.scrollTop = oldScrollTop;
      window.sheet._scrollTop = oldScrollTop;
      
      return {
        hitArea: hit?.area,
        hitRow: hit?.row,
        hitCol: hit?.col,
        selectedRow: sel?.anchor?.r,
        selectedCol: sel?.anchor?.c,
        debug: {
          testX, testY,
          localX, localY,
          cRectLeft: cRect.left,
          cRectTop: cRect.top,
          topFixed,
          headerW,
          rowH,
          colW,
          cellY,
          viewportW: window.sheet._viewportW,
          viewportH: window.sheet._viewportH
        }
      };
    })()
  };
});

assert(info.rootRect !== null, '#grid root exists');
assert(info.scrollerRect !== null, '.cs-scroller exists');
assert(info.hostRect !== null, '.cs-canvas-host exists');
assert(info.canvasRect !== null, 'canvas.cs-canvas exists');
assert((info.canvasInnerW ?? 0) > 0, `canvas width > 0 (got ${info.canvasInnerW})`);
assert((info.canvasInnerH ?? 0) > 0, `canvas height > 0 (got ${info.canvasInnerH})`);
assert(info.sheetExists === true, 'window.sheet is exposed');
assert(typeof info.rowCount === 'number' && info.rowCount > 0, `rowCount > 0 (got ${info.rowCount})`);
assert(typeof info.colCount === 'number' && info.colCount > 0, `colCount > 0 (got ${info.colCount})`);

// ファントム行へのアサーション
assert(info.phantomHit !== null, 'phantomHit calculation succeeded');
assert(info.phantomHit.hitArea === 'cell', `phantom hit area is cell (got ${info.phantomHit.hitArea}, debug: ${JSON.stringify(info.phantomHit)})`);
assert(info.phantomHit.hitRow === info.rowCount, `phantom hit row index equals rowCount (got ${info.phantomHit.hitRow})`);
assert(info.phantomHit.hitCol === 0, `phantom hit col index is 0 (got ${info.phantomHit.hitCol})`);
assert(info.phantomHit.selectedRow === info.rowCount, `selected row is phantom row (got ${info.phantomHit.selectedRow})`);
assert(info.phantomHit.selectedCol === 0, `selected col is 0 (got ${info.phantomHit.selectedCol})`);

assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);

await browser.close();
finish();
