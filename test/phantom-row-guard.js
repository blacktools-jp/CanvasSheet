// 末尾ファントム行（appendEmptyRow: true で表示される仮想の空行）に対する
// 破壊的操作のガード検証。
//
// 選択カーソルは _displayRowCount() - 1 までクランプされるため（editing.js /
// layout.js）、ファントム行はキーボード・マウス操作で通常到達できる。
// そこで Delete（_clearSelection）やフィルハンドル（_applyFill）を実行すると、
// _rowOrder[r] が undefined になり this._data[undefined] で TypeError となる。
import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('phantom-row-guard');
const { browser, page, pageErrors } = await newPage(puppeteer, { settleMs: 200 });

const results = await page.evaluate(async () => {
  const { CanvasSheet } = await import('/src/CanvasSheet.js');
  const host = document.querySelector('#grid');

  // 三角測量: 異なる 2 組の列定義・データで同じ不変条件を検証する
  const fixtures = [
    {
      name: 'A',
      columns: [
        { field: 'id', header: 'ID', width: 100 },
        { field: 'name', header: 'Name', width: 200 },
      ],
      data: [
        { id: 1, name: 'alpha' },
        { id: 2, name: 'beta' },
      ],
      lastField: 'name',
      lastValue: 'beta',
    },
    {
      name: 'B',
      columns: [
        { field: 'code', header: 'Code', width: 120 },
        { field: 'qty', header: 'Qty', width: 80 },
        { field: 'memo', header: 'Memo', width: 160 },
      ],
      data: [
        { code: 'X-1', qty: 10, memo: 'first' },
        { code: 'X-2', qty: 20, memo: 'second' },
        { code: 'X-3', qty: 30, memo: 'third' },
      ],
      lastField: 'memo',
      lastValue: 'third',
    },
  ];

  const out = [];

  for (const fx of fixtures) {
    host.innerHTML = '';
    const sheet = new CanvasSheet(host, {
      columns: fx.columns,
      data: fx.data.map(r => ({ ...r })),
      appendEmptyRow: true,
    });

    const realRows = sheet._rowOrder.length;
    const phantomIdx = realRows; // ファントム行の表示インデックス
    const lastCol = fx.columns.length - 1;
    const r = { fixture: fx.name, realRows, phantomIdx };

    // --- 1. ファントム行に到達できることの確認（前提条件）---
    r.displayRowCount = sheet._displayRowCount();
    r.isPhantom = sheet._isPhantomRow(phantomIdx);

    // --- 2. ファントム行のみを選択して Delete ---
    sheet._sel = {
      anchor: { r: phantomIdx, c: 0 },
      focus: { r: phantomIdx, c: lastCol },
      type: 'cell',
    };
    try {
      sheet._clearSelection();
      r.clearPhantomOnly = 'ok';
    } catch (e) {
      r.clearPhantomOnly = 'THREW: ' + e.message;
    }

    // --- 3. 最終実データ行 + ファントム行にまたがる選択で Delete ---
    sheet._sel = {
      anchor: { r: realRows - 1, c: 0 },
      focus: { r: phantomIdx, c: lastCol },
      type: 'cell',
    };
    try {
      sheet._clearSelection();
      r.clearSpanning = 'ok';
    } catch (e) {
      r.clearSpanning = 'THREW: ' + e.message;
    }
    // またがり選択では実データ行は実際にクリアされること
    r.lastRowCleared = sheet._data[sheet._rowOrder[realRows - 1]][fx.lastField] === '';

    // --- 4. フィル: 実データ行を転送元、ファントム行を転送先に含める ---
    host.innerHTML = '';
    const sheet2 = new CanvasSheet(host, {
      columns: fx.columns,
      data: fx.data.map(row => ({ ...row })),
      appendEmptyRow: true,
    });
    try {
      sheet2._applyFill(
        { r0: 0, c0: 0, r1: 0, c1: lastCol },
        { r0: 0, c0: 0, r1: phantomIdx, c1: lastCol },
      );
      r.fillIntoPhantom = 'ok';
    } catch (e) {
      r.fillIntoPhantom = 'THREW: ' + e.message;
    }
    // 実データ行へのフィルは従来どおり機能すること（ガードで壊さない）
    r.fillStillWorks =
      sheet2._data[sheet2._rowOrder[realRows - 1]][fx.columns[0].field] ===
      fx.data[0][fx.columns[0].field];

    // --- 5. フィル: 転送元自体がファントム行を含む ---
    host.innerHTML = '';
    const sheet3 = new CanvasSheet(host, {
      columns: fx.columns,
      data: fx.data.map(row => ({ ...row })),
      appendEmptyRow: true,
    });
    try {
      sheet3._applyFill(
        { r0: phantomIdx, c0: 0, r1: phantomIdx, c1: lastCol },
        { r0: 0, c0: 0, r1: phantomIdx, c1: lastCol },
      );
      r.fillFromPhantom = 'ok';
    } catch (e) {
      r.fillFromPhantom = 'THREW: ' + e.message;
    }

    // --- 6. 破壊的操作後もデータ行数が増減しないこと ---
    r.dataLenStable = sheet3._data.length === fx.data.length;

    sheet.destroy();
    sheet2.destroy();
    sheet3.destroy();
    out.push(r);
  }

  return out;
});

for (const r of results) {
  const p = `[${r.fixture}]`;
  assert(r.displayRowCount === r.realRows + 1, `${p} ファントム行を含む表示行数は実行数+1`);
  assert(r.isPhantom === true, `${p} 末尾インデックスは _isPhantomRow で true`);
  assert(r.clearPhantomOnly === 'ok', `${p} ファントム行のみの Delete が例外を投げない (${r.clearPhantomOnly})`);
  assert(r.clearSpanning === 'ok', `${p} 実行+ファントム行にまたがる Delete が例外を投げない (${r.clearSpanning})`);
  assert(r.lastRowCleared === true, `${p} またがり Delete で実データ行はクリアされる`);
  assert(r.fillIntoPhantom === 'ok', `${p} ファントム行へのフィルが例外を投げない (${r.fillIntoPhantom})`);
  assert(r.fillStillWorks === true, `${p} 実データ行へのフィルは従来どおり機能する`);
  assert(r.fillFromPhantom === 'ok', `${p} ファントム行を転送元とするフィルが例外を投げない (${r.fillFromPhantom})`);
  assert(r.dataLenStable === true, `${p} 破壊的操作後もデータ行数が変わらない`);
}

assert(pageErrors.length === 0, `ページエラーが発生していない (${pageErrors.join(' | ') || 'none'})`);

await browser.close();
finish();
