import puppeteer from 'puppeteer';
import { createAsserter, newPage } from './_harness.js';

const { assert, finish } = createAsserter('csv-api');
const { browser, page, pageErrors } = await newPage(puppeteer);

const r = await page.evaluate(() => {
  const sheet = window.sheet;
  const out = {};

  // 1. テストデータの定義と差し替え
  const columns = [
    { field: 'id', header: 100, width: 50, format: v => v * 10 }, // ヘッダー名が数値
    { field: 2024, header: '名"前', width: 100 },                 // フィールド名が数値
    { field: 'desc', header: '説,明\n改行', width: 200 }
  ];
  const data = [
    { id: 1, 2024: '太郎', desc: 'あ、い、う' },
    { id: 2, 2024: '次"郎', desc: 'え\nお' },
    { id: 3, 2024: '三郎', desc: 'かきく' }
  ];

  sheet.setColumns(columns);
  sheet.setData(data);

  // 2. 通常の CSV 出力テスト (デフォルトオプション)
  out.defaultCSV = sheet.getCSV();

  // 3. TSV 出力テスト (デリミタ: タブ)
  out.tsv = sheet.getCSV({ delimiter: '\t' });

  // 4. ヘッダ除外テスト
  out.noHeaderCSV = sheet.getCSV({ skipHeader: true });

  // 5. ソート連動テスト
  // id 列で降順ソートを適用
  sheet._toggleSort(0); // 昇順
  sheet._toggleSort(0); // 降順
  out.sortedCSV = sheet.getCSV();

  // 6. フィルタ連動テスト
  // ソートを解除
  sheet.clearAllFilters();
  sheet._sort = null;
  sheet._updateSizes();
  
  // id=2 を除外するフィルタを設定
  sheet.setFilteringMode('api');
  sheet.setFilter('id', v => v !== 2);
  out.filteredCSV = sheet.getCSV();

  return out;
});

// 検証 1: 通常CSVの出力形式とエスケープ (BOM無し、RFC 4180準拠)
const expectedDefaultCSV = 
  `"100","名""前","説,明\n改行"\r\n` +
  `"10","太郎","あ、い、う"\r\n` +
  `"20","次""郎","え\nお"\r\n` +
  `"30","三郎","かきく"`;
assert(r.defaultCSV === expectedDefaultCSV, `default CSV formatted correctly\nExpected:\n${expectedDefaultCSV}\nGot:\n${r.defaultCSV}`);

// 検証 2: TSV のデリミタ出力
const expectedTSV = 
  `"100"\t"名""前"\t"説,明\n改行"\r\n` +
  `"10"\t"太郎"\t"あ、い、う"\r\n` +
  `"20"\t"次""郎"\t"え\nお"\r\n` +
  `"30"\t"三郎"\t"かきく"`;
assert(r.tsv === expectedTSV, `TSV formatted correctly with tabs`);

// 検証 3: ヘッダスキップ
const expectedNoHeaderCSV = 
  `"10","太郎","あ、い、う"\r\n` +
  `"20","次""郎","え\nお"\r\n` +
  `"30","三郎","かきく"`;
assert(r.noHeaderCSV === expectedNoHeaderCSV, `skipHeader works correctly`);

// 検証 4: ソート追従 (ID: 3 -> 2 -> 1 の順)
const expectedSortedCSV = 
  `"100","名""前","説,明\n改行"\r\n` +
  `"30","三郎","かきく"\r\n` +
  `"20","次""郎","え\nお"\r\n` +
  `"10","太郎","あ、い、う"`;
assert(r.sortedCSV === expectedSortedCSV, `CSV follows grid sorting`);

// 検証 5: フィルタ追従 (ID: 2 が除外されて 1 -> 3 の順)
const expectedFilteredCSV = 
  `"100","名""前","説,明\n改行"\r\n` +
  `"10","太郎","あ、い、う"\r\n` +
  `"30","三郎","かきく"`;
assert(r.filteredCSV === expectedFilteredCSV, `CSV follows grid filtering (excludes row 2)`);

// ページエラーが無いことを確認
assert(pageErrors.length === 0, `no page errors (got ${pageErrors.length})`);

await browser.close();
finish();
