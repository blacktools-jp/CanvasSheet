// destroy() が document.body 直下のオーバーレイと実行中のチャンク処理を
// 確実に片付けることの検証。
//
// - コンテキストメニュー / 行編集モーダルは container ではなく document.body に
//   append されるため、container.innerHTML = '' では除去されない。
// - _chunkedOp は cancel メソッドを持たないと destroy() から中断できず、
//   破棄済みインスタンスを掴んだまま非同期ループが走り続ける。
import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('lifecycle-destroy-cleanup');
const { browser, page, pageErrors } = await newPage(puppeteer, { settleMs: 200 });

const results = await page.evaluate(async () => {
  const { CanvasSheet } = await import('/src/CanvasSheet.js');
  const host = document.querySelector('#grid');

  const makeSheet = (rowCount, extra = {}) => {
    host.innerHTML = '';
    const columns = [
      { field: 'id', header: 'ID', width: 100 },
      { field: 'name', header: 'Name', width: 160 },
      { field: 'memo', header: 'Memo', width: 160 },
    ];
    const data = Array.from({ length: rowCount }, (_, i) => ({
      id: i + 1,
      name: 'row' + i,
      memo: 'm' + i,
    }));
    return new CanvasSheet(host, { columns, data, ...extra });
  };

  const out = {};

  // 各ケースの前提条件を独立させるため、body に残ったオーバーレイを掃除する。
  // （修正前は destroy() が残骸を残すため、掃除しないと後続ケースの計測がずれる）
  const sweepOverlays = () => {
    document
      .querySelectorAll('.cs-context-menu, .cs-modal-overlay, .cs-warn-modal-overlay')
      .forEach(el => el.remove());
  };

  // --- 1. コンテキストメニューを開いたまま destroy ---
  {
    const sheet = makeSheet(5);
    sheet._showContextMenu(100, 100, { area: 'cell', row: 0, col: 0 });
    out.ctxOpenBefore = document.querySelectorAll('.cs-context-menu').length;
    sheet.destroy();
    out.ctxOpenAfter = document.querySelectorAll('.cs-context-menu').length;
  }

  // --- 2. 行編集モーダルを開いたまま destroy ---
  {
    sweepOverlays();
    const sheet = makeSheet(5);
    sheet.openRowEditModal(0);
    out.modalOpenBefore = document.querySelectorAll('.cs-modal-overlay').length;
    sheet.destroy();
    out.modalOpenAfter = document.querySelectorAll('.cs-modal-overlay').length;
  }

  // --- 3. 三角測量: メニューとモーダルを両方開いた状態から destroy ---
  {
    sweepOverlays();
    const sheet = makeSheet(5);
    sheet.openRowEditModal(1);
    sheet._showContextMenu(120, 120, { area: 'cell', row: 1, col: 1 });
    out.bothOpenBefore =
      document.querySelectorAll('.cs-context-menu').length +
      document.querySelectorAll('.cs-modal-overlay').length;
    sheet.destroy();
    out.bothOpenAfter =
      document.querySelectorAll('.cs-context-menu').length +
      document.querySelectorAll('.cs-modal-overlay').length;
  }

  // --- 4. 実行中のチャンク処理を destroy で中断できること ---
  {
    sweepOverlays();
    // 3000 行 × 3 列 = 9000 セル > 既定 chunkThreshold 5000
    const sheet = makeSheet(3000);
    sheet.setRangeValue(0, 0, 3000, 3, 'X');
    out.chunkStarted = !!sheet._chunkedOp;
    const op = sheet._chunkedOp;
    out.chunkHasCancel = !!(op && typeof op.cancel === 'function');
    const doneAtDestroy = op ? op.done : -1;

    sheet.destroy();
    out.abortedImmediately = !!(op && op.abortController && op.abortController.signal.aborted);

    // 破棄から数チャンク分待って、処理が本当に止まっているか確認する
    await new Promise(r => setTimeout(r, 150));
    out.doneStopped = op ? op.done <= doneAtDestroy + 1 : false;
    out.progressedAfterDestroy = op ? op.done - doneAtDestroy : -1;
  }

  // --- 5. 三角測量: より小さな範囲でも同じ不変条件が成り立つこと ---
  {
    sweepOverlays();
    const sheet = makeSheet(2600);
    sheet.setRangeValue(0, 0, 2600, 3, 'Y');
    const op = sheet._chunkedOp;
    out.chunkHasCancel2 = !!(op && typeof op.cancel === 'function');
    const doneAtDestroy = op ? op.done : -1;
    sheet.destroy();
    out.abortedImmediately2 = !!(op && op.abortController && op.abortController.signal.aborted);
    await new Promise(r => setTimeout(r, 150));
    out.doneStopped2 = op ? op.done <= doneAtDestroy + 1 : false;
  }

  // 破棄後に body に残骸がないこと
  out.leftoverOverlays =
    document.querySelectorAll('.cs-context-menu').length +
    document.querySelectorAll('.cs-modal-overlay').length +
    document.querySelectorAll('.cs-warn-modal-overlay').length;

  return out;
});

assert(results.ctxOpenBefore === 1, 'コンテキストメニューが開いている（前提条件）');
assert(results.ctxOpenAfter === 0, `destroy() でコンテキストメニューが除去される (残: ${results.ctxOpenAfter})`);

assert(results.modalOpenBefore === 1, '行編集モーダルが開いている（前提条件）');
assert(results.modalOpenAfter === 0, `destroy() で行編集モーダルが除去される (残: ${results.modalOpenAfter})`);

assert(results.bothOpenBefore === 2, 'メニューとモーダルが両方開いている（前提条件）');
assert(results.bothOpenAfter === 0, `destroy() で両方とも除去される (残: ${results.bothOpenAfter})`);

assert(results.chunkStarted === true, 'チャンク処理が開始されている（前提条件）');
assert(results.chunkHasCancel === true, '_chunkedOp が cancel メソッドを持つ');
assert(results.abortedImmediately === true, 'destroy() で abortController が abort される');
assert(results.doneStopped === true, `destroy() 後にチャンク処理が進行しない (進行: ${results.progressedAfterDestroy})`);

assert(results.chunkHasCancel2 === true, '[三角測量] 別サイズでも _chunkedOp が cancel を持つ');
assert(results.abortedImmediately2 === true, '[三角測量] 別サイズでも destroy() で abort される');
assert(results.doneStopped2 === true, '[三角測量] 別サイズでも destroy() 後に進行しない');

assert(results.leftoverOverlays === 0, `全破棄後に body へ残骸が無い (残: ${results.leftoverOverlays})`);

assert(pageErrors.length === 0, `ページエラーが発生していない (${pageErrors.join(' | ') || 'none'})`);

await browser.close();
finish();
