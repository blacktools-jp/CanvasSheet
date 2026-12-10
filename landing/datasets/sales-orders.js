// Sales orders (受発注) dataset — 1,200 line rows by default.
// Each row represents an order line. The composite PK is (orderNo, lineNo),
// so the same orderNo repeats across multiple consecutive rows.

import { makeRng, pick, pickWeighted, pad, range, rangeFloat, addDays, TODAY } from './_rng.js';

export const PARTNERS = [
  '株式会社サンライズ商事', '東和エレクトロニクス株式会社', '中部マシナリー株式会社',
  '北陸精密工業株式会社', '九州産業株式会社', '関西電装株式会社',
  '東京テクノパーツ株式会社', '横浜物産株式会社', '大阪商工株式会社',
  '名古屋工業株式会社', '札幌物流株式会社', '仙台システム株式会社',
  '広島重工株式会社', '岡山金属株式会社', '神戸海運株式会社',
  '京都工芸株式会社', '長野化学工業株式会社', '新潟食品株式会社',
  '富山樹脂株式会社', '静岡精機株式会社', '埼玉部品株式会社',
  '千葉ロジスティクス株式会社', '群馬電子株式会社', '栃木機工株式会社',
  '福岡商事株式会社', '熊本電工株式会社', '鹿児島産業株式会社',
  '沖縄リゾート資材株式会社',
];

export const REPS = [
  '山田 太郎', '佐藤 花子', '鈴木 一郎', '田中 美和', '高橋 健', '伊藤 葵',
  '渡辺 大樹', '中村 さくら', '小林 達也', '加藤 真理', '吉田 直樹', '清水 香織',
];

export const PRODUCTS = [
  ['PRD-1001', 'ステンレスボルト M8 (50本入)',         180,   'fasteners'],
  ['PRD-1002', '六角ナット M8 (100本入)',              220,   'fasteners'],
  ['PRD-1003', '高張力鋼板 1.6mm 1x2m',                4800,  'steel'],
  ['PRD-1004', 'アルミ角パイプ 30x30x1000',            980,   'aluminum'],
  ['PRD-1005', '銅線 IV 2.0sq 100m',                   6200,  'wire'],
  ['PRD-1006', 'PVC 絶縁テープ 19mm x 20m',            120,   'consumables'],
  ['PRD-1007', '産業用ベアリング 6203ZZ',              480,   'bearing'],
  ['PRD-1008', 'プログラマブルリレー PLR-24V',         8800,  'controller'],
  ['PRD-1009', '産業用タッチパネル 7インチ',           42000, 'hmi'],
  ['PRD-1010', 'ACサーボモーター 400W',                58000, 'motor'],
  ['PRD-1011', 'リニアガイド 600mm',                   12800, 'mechanical'],
  ['PRD-1012', 'タイミングベルト GT2 200T',            1600,  'mechanical'],
  ['PRD-1013', '産業用 PoE スイッチ 8ポート',          18800, 'network'],
  ['PRD-1014', 'CAT6A LANケーブル 5m',                 980,   'network'],
  ['PRD-1015', '工業用 SSD 256GB',                     14800, 'storage'],
  ['PRD-1016', 'バーコードリーダ 2D 有線',             24800, 'reader'],
  ['PRD-1017', '熱電対 K型 1m',                        2400,  'sensor'],
  ['PRD-1018', '圧力センサ 0-1MPa',                    9800,  'sensor'],
  ['PRD-1019', 'エアシリンダ φ32 ストローク100',       6800,  'pneumatic'],
  ['PRD-1020', '電磁弁 5ポート 24V',                   4800,  'pneumatic'],
  ['PRD-1021', '安全柵 800x1800 メッシュ',             18500, 'safety'],
  ['PRD-1022', '安全ライトカーテン 600mm',             68000, 'safety'],
  ['PRD-1023', '産業用カメラ 5MP USB3',                39800, 'vision'],
  ['PRD-1024', 'マシンビジョン照明 リング型',          12400, 'vision'],
  ['PRD-1025', '冷却ファン 120mm 24V',                 1800,  'thermal'],
];

export const STATUSES = ['見積', '受注', '出荷準備', '出荷済', '完了', 'キャンセル'];

export const LINE_MEMOS = [
  '', '', '', '',
  '在庫引当済',
  'バックオーダー',
  '代替品提案中',
  '出荷分割',
  '梱包指示あり',
  '検査要',
  '値引適用',
  '配送指定: 午前便',
];

/**
 * Generate a deterministic sales-orders dataset.
 * count is the *line* count; orders contain 1-5 lines each.
 */
export function generateOrders(count = 1200, seed = 7) {
  const rng = makeRng(seed);
  const rows = [];
  let orderSeq = 0;

  while (rows.length < count) {
    orderSeq += 1;
    const orderNo = 'SO-2026-' + pad(orderSeq, 5);
    const orderDate = addDays(TODAY, -range(rng, 0, 540));
    const dueDate   = addDays(orderDate, range(rng, 5, 45));
    const partner   = pick(rng, PARTNERS);
    const rep       = pick(rng, REPS);

    // Order-level status: lines inherit but later lines can deviate slightly.
    const headerStatus = pickWeighted(rng, [
      ['見積', 10], ['受注', 20], ['出荷準備', 15],
      ['出荷済', 25], ['完了', 25], ['キャンセル', 5],
    ]);

    const lines = range(rng, 1, 5);
    for (let li = 1; li <= lines && rows.length < count; li++) {
      const [code, name, unitBase] = pick(rng, PRODUCTS);
      const qty = range(rng, 1, 50);
      // Slight per-customer price variation.
      const unitPrice = Math.round(unitBase * rangeFloat(rng, 0.95, 1.05) / 10) * 10;
      const gross = qty * unitPrice;
      const discountRate = rng() < 0.25 ? rangeFloat(rng, 0.02, 0.12) : 0;
      const discount = Math.round(gross * discountRate / 10) * 10;
      const subtotal = gross - discount;

      // Line status: 85% follows header, 15% deviates (partial ship etc).
      let status = headerStatus;
      if (rng() < 0.15 && headerStatus !== 'キャンセル') {
        status = pick(rng, ['出荷準備', '出荷済', '完了', '受注']);
      }

      const shipPlanned = addDays(dueDate, -range(rng, 0, 5));
      const shipped =
        (status === '出荷済' || status === '完了')
          ? addDays(shipPlanned, range(rng, -2, 3))
          : null;

      rows.push({
        orderNo,
        lineNo: li,
        orderDate,
        dueDate,
        partner,
        rep,
        productCode: code,
        productName: name,
        qty,
        unitPrice,
        gross,
        discount,
        subtotal,
        status,
        shipPlanned,
        shipped,
        memo: pick(rng, LINE_MEMOS),
      });
    }
  }
  return rows.slice(0, count);
}

export const columns = [
  { field: 'orderNo',     header: '注文番号',   width: 130, align: 'left' },
  { field: 'lineNo',      header: '行',         width:  50, align: 'right' },
  { field: 'orderDate',   header: '受注日',     width: 100, type: 'date',     align: 'center' },
  { field: 'dueDate',     header: '納期',       width: 100, type: 'date',     align: 'center' },
  { field: 'partner',     header: '取引先',     width: 220 },
  { field: 'rep',         header: '担当',       width: 100 },
  { field: 'productCode', header: '商品コード', width: 100, align: 'left' },
  { field: 'productName', header: '商品名',     width: 260 },
  { field: 'qty',         header: '数量',       width:  70, align: 'right' },
  { field: 'unitPrice',   header: '単価',       width:  90, type: 'currency', align: 'right' },
  { field: 'gross',       header: '金額',       width: 100, type: 'currency', align: 'right' },
  { field: 'discount',    header: '値引',       width:  90, type: 'currency', align: 'right' },
  { field: 'subtotal',    header: '税抜合計',   width: 110, type: 'currency', align: 'right' },
  { field: 'status',      header: 'ステータス', width: 100, align: 'center' },
  { field: 'shipPlanned', header: '出荷予定',   width: 100, type: 'date',     align: 'center' },
  { field: 'shipped',     header: '出荷済日',   width: 100, type: 'date',     align: 'center' },
  { field: 'memo',        header: 'メモ',       width: 180 },
];
