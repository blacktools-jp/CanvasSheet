// HR employee directory (人事DB) — 400 rows by default.
// PK is empId. Salary, tenure and grade distributions are tuned so
// filter / sort / conditional formatting demos look natural.

import { makeRng, pick, pickWeighted, pad, range, rangeFloat, addDays, TODAY } from './_rng.js';

const FAMILY = [
  '田中', '佐藤', '鈴木', '高橋', '伊藤', '渡辺', '山本', '中村', '小林', '加藤',
  '吉田', '山田', '松本', '井上', '木村', '林', '清水', '森', '池田', '橋本',
  '阿部', '石川', '前田', '岡田', '長谷川', '近藤', '坂本', '遠藤', '青木', '藤田',
  '西村', '福田', '太田', '三浦', '原田', '中島', '岩崎', '今井', '小野', '武田',
];

const GIVEN = [
  '健司', '美咲', '大輔', '結衣', '拓海', '葵', '蒼空', '莉子', '樹', '杏',
  '春', '颯太', '千尋', '梨花', '悠真', '雅人', '芽衣', '隆志', '彩花', '智也',
  '直樹', '香織', '達也', '真理', '昌平', '由香', '修一', '美穂', '康介', '理沙',
];

export const DEPARTMENTS = [
  '営業1部', '営業2部', '営業3部', 'マーケティング部',
  '開発1部', '開発2部', '基盤技術部', 'QA部',
  'カスタマーサクセス部', 'サポート部',
  '人事部', '総務部', '経理部', '情報システム部',
  '経営企画室', '法務部',
];

export const TITLES = [
  ['一般',     50],
  ['主任',     20],
  ['係長',     12],
  ['課長',      8],
  ['次長',      5],
  ['部長',      3],
  ['役員',      2],
];

// Salary base (万円/月) per title.
const TITLE_BASE = {
  '一般':  28,
  '主任':  36,
  '係長':  44,
  '課長':  56,
  '次長':  68,
  '部長':  85,
  '役員': 130,
};

export const RATINGS = ['S', 'A', 'B', 'B', 'B', 'C', 'C', 'D'];

export const PRESENCE = ['出社', '出社', '出社', 'リモート', 'リモート', '出張中', '休暇', '会議中'];

/**
 * Generate a deterministic HR employees dataset.
 */
export function generateEmployees(count = 400, seed = 23) {
  const rng = makeRng(seed);
  const rows = [];

  // First produce title for each row so we can pick managers later.
  const titles = [];
  for (let i = 0; i < count; i++) titles.push(pickWeighted(rng, TITLES));

  for (let i = 0; i < count; i++) {
    const title = titles[i];
    const family = pick(rng, FAMILY);
    const given  = pick(rng, GIVEN);
    const dept   = pick(rng, DEPARTMENTS);

    // Tenure 0-30 years, skewed by title (more senior = longer tenure).
    const tenureFloor = ({
      '一般': 0, '主任': 2, '係長': 5, '課長': 8, '次長': 12, '部長': 15, '役員': 20,
    })[title];
    const tenureCap = Math.min(30, tenureFloor + range(rng, 1, 12));
    const tenureYears = range(rng, tenureFloor, tenureCap);
    const hireDate = addDays(TODAY, -(tenureYears * 365 + range(rng, 0, 364)));

    const baseSalaryWan = TITLE_BASE[title] + range(rng, -3, 6);
    const baseSalary = baseSalaryWan * 10000; // 円

    const rating = pick(rng, RATINGS);
    const lastReview = addDays(TODAY, -range(rng, 10, 360));

    const pcAssigned = rng() < 0.92;
    const travelOk   = rng() < 0.75;
    const presence   = pick(rng, PRESENCE);

    const extNo = String(2000 + i);
    const empCode = 'EMP-' + pad(i + 1, 4);
    const emailLocal = 'user' + (i + 1);
    const email = `${emailLocal}@example.co.jp`;

    // Manager: pick an earlier-listed employee that has a higher rank.
    let manager = '';
    if (title !== '役員' && i > 0) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const idx = Math.floor(rng() * i);
        const candTitle = titles[idx];
        const order = { '一般':0,'主任':1,'係長':2,'課長':3,'次長':4,'部長':5,'役員':6 };
        if (order[candTitle] > order[title]) {
          manager = rows[idx] ? `${rows[idx].name} (${rows[idx].empId})` : '';
          if (manager) break;
        }
      }
    }

    rows.push({
      empId: empCode,
      name: `${family} ${given}`,
      department: dept,
      title,
      hireDate,
      tenureYears,
      baseSalary,
      rating,
      lastReview,
      pcAssigned,
      travelOk,
      presence,
      ext: extNo,
      email,
      manager,
    });
  }
  return rows;
}

export const columns = [
  { field: 'empId',       header: '社員番号',   width: 100, align: 'left' },
  { field: 'name',        header: '氏名',       width: 120 },
  { field: 'department',  header: '部署',       width: 150 },
  { field: 'title',       header: '役職',       width:  80, align: 'center' },
  { field: 'hireDate',    header: '入社日',     width: 100, type: 'date',     align: 'center' },
  { field: 'tenureYears', header: '勤続年数',   width:  80, align: 'right' },
  { field: 'baseSalary',  header: '基本給',     width: 110, type: 'currency', align: 'right' },
  { field: 'rating',      header: '評価',       width:  60, align: 'center' },
  { field: 'lastReview',  header: '最終評価日', width: 110, type: 'date',     align: 'center' },
  { field: 'pcAssigned',  header: 'PC貸出',     width:  70, align: 'center' },
  { field: 'travelOk',    header: '出張可',     width:  70, align: 'center' },
  { field: 'presence',    header: '在席',       width:  80, align: 'center' },
  { field: 'ext',         header: '内線',       width:  70, align: 'right' },
  { field: 'email',       header: 'Email',      width: 220 },
  { field: 'manager',     header: '上長',       width: 180 },
];
