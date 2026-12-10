// Inventory management (在庫管理) dataset — 600 rows by default.
// PK is itemCode. Each item has a stock level vs reorder point so
// conditional formatting on `status` and `currentStock` is meaningful.

import { makeRng, pick, pickWeighted, pad, range, rangeFloat, addDays, TODAY } from './_rng.js';

export const CATEGORIES = [
  '電子部品', '金属材料', '樹脂材料', '工具',
  '消耗品', '梱包材', '化学薬品', '完成品',
];

export const WAREHOUSES = [
  '本社倉庫', '東日本DC', '西日本DC', '九州倉庫', '北海道倉庫', '海外HK倉庫',
];

export const KEEPERS = [
  '青木 拓也', '池田 真理', '岩崎 智樹', '小野 萌', '柏木 健介',
  '神田 さくら', '北原 雄一', '工藤 千鶴', '杉浦 涼', '高木 玲奈',
];

// Item name templates per category.
const NAME_BY_CAT = {
  '電子部品':   ['チップ抵抗', 'セラミックコンデンサ', 'タンタルコンデンサ', 'インダクタ', 'ダイオード', 'MOSFET', 'マイコン', 'EEPROM'],
  '金属材料':   ['ステンレス丸棒', '炭素鋼板', '銅バー', 'アルミプレート', '真鍮パイプ', '亜鉛メッキ鋼板'],
  '樹脂材料':   ['ABS樹脂ペレット', 'POM丸棒', 'PEEKシート', 'ナイロン66', 'PCシート', 'PTFE丸棒'],
  '工具':       ['六角レンチセット', 'トルクドライバ', 'ノギス 150mm', 'マイクロメータ', 'デジタルテスタ', 'はんだごて'],
  '消耗品':     ['手袋 ニトリル M', 'ウエス', 'IPA 1L', '潤滑油 5L', 'マスキングテープ', '吸着パッド'],
  '梱包材':     ['段ボール A4', '段ボール A3', 'プチプチ ロール', 'クラフトテープ', 'ストレッチフィルム'],
  '化学薬品':   ['脱脂剤', '硫酸銅', 'エッチング液', '導電性ペースト', '紫外線硬化樹脂'],
  '完成品':     ['制御盤 ASM-A', '制御盤 ASM-B', 'コントローラユニット', 'センサユニット', 'ハーネス完成品'],
};

const SIZES = ['S', 'M', 'L', '小', '中', '大', 'φ4', 'φ6', 'φ8', '0.1uF', '1uF', '10uF', '100R', '1kR', '10kR'];

export const MEMOS = [
  '', '', '', '',
  '次回入荷予定: 来月初',
  '海外メーカ要確認',
  '代替品検討中',
  '長期保管 - 動作確認要',
  'ロットNG発生履歴あり',
  '価格改定 (+5%)',
  '少数取扱い品',
  '指定顧客優先引当',
];

/**
 * Generate a deterministic inventory dataset.
 */
export function generateInventory(count = 600, seed = 11) {
  const rng = makeRng(seed);
  const rows = [];

  for (let i = 0; i < count; i++) {
    const category = pick(rng, CATEGORIES);
    const baseName = pick(rng, NAME_BY_CAT[category]);
    const size = pick(rng, SIZES);
    const name = `${baseName} ${size}`;

    const warehouse = pick(rng, WAREHOUSES);
    const lot = 'LOT-' + pad(range(rng, 1, 9999), 4) + '-' + pad(range(rng, 1, 99), 2);

    // Reorder point and safety stock.
    const safety = range(rng, 10, 200);
    const reorder = safety + range(rng, 20, 200);

    // Stock distribution: 60% normal, 20% low, 12% excess, 8% discontinued.
    const stockState = pickWeighted(rng, [
      ['normal', 60], ['low', 20], ['excess', 12], ['discontinued', 8],
    ]);
    let currentStock;
    let status;
    if (stockState === 'normal') {
      currentStock = range(rng, reorder + 1, reorder * 3);
      status = '正常';
    } else if (stockState === 'low') {
      currentStock = range(rng, 0, safety);
      status = '在庫不足';
    } else if (stockState === 'excess') {
      currentStock = range(rng, reorder * 4, reorder * 8);
      status = '過剰';
    } else {
      currentStock = range(rng, 0, 30);
      status = '廃番';
    }

    const unitPrice = Math.round(rangeFloat(rng, 5, 8000) / 5) * 5;
    const valuation = unitPrice * currentStock;

    const lastIn  = status === '廃番'
      ? addDays(TODAY, -range(rng, 200, 900))
      : addDays(TODAY, -range(rng, 1, 120));
    const lastOut = status === '廃番'
      ? addDays(TODAY, -range(rng, 60, 600))
      : addDays(TODAY, -range(rng, 0, 60));

    rows.push({
      itemCode: 'ITM-' + pad(i + 1, 5),
      itemName: name,
      category,
      warehouse,
      lot,
      currentStock,
      safetyStock: safety,
      reorderPoint: reorder,
      lastInbound: lastIn,
      lastOutbound: lastOut,
      unitPrice,
      valuation,
      status,
      keeper: pick(rng, KEEPERS),
      memo: pick(rng, MEMOS),
    });
  }
  return rows;
}

export const columns = [
  { field: 'itemCode',     header: '品目コード', width: 110, align: 'left' },
  { field: 'itemName',     header: '品名',       width: 220 },
  { field: 'category',     header: 'カテゴリ',   width: 100, align: 'center' },
  { field: 'warehouse',    header: '倉庫',       width: 110, align: 'center' },
  { field: 'lot',          header: 'ロット番号', width: 130, align: 'left' },
  { field: 'currentStock', header: '現在庫',     width:  80, align: 'right' },
  { field: 'safetyStock',  header: '安全在庫',   width:  80, align: 'right' },
  { field: 'reorderPoint', header: '発注点',     width:  80, align: 'right' },
  { field: 'lastInbound',  header: '最終入荷',   width: 100, type: 'date',     align: 'center' },
  { field: 'lastOutbound', header: '最終出荷',   width: 100, type: 'date',     align: 'center' },
  { field: 'unitPrice',    header: '単価',       width:  90, type: 'currency', align: 'right' },
  { field: 'valuation',    header: '評価額',     width: 110, type: 'currency', align: 'right' },
  { field: 'status',       header: '状態',       width:  90, align: 'center' },
  { field: 'keeper',       header: '担当',       width: 110 },
  { field: 'memo',         header: '備考',       width: 200 },
];
