// Project management dataset — 300 rows by default.
// PK is projId. Budget vs actual variance is computed so conditional
// formatting on `variance` (positive/negative) demonstrates well.

import { makeRng, pick, pickWeighted, pad, range, rangeFloat, addDays, TODAY } from './_rng.js';

const PROJECT_PREFIXES = [
  '次世代', '基幹', '社内', 'グループ', '受託', '新規事業', '海外', 'モバイル',
  'AI', 'クラウド', 'IoT', 'データ基盤', '販売管理', '生産管理', '在庫管理',
  '会計', '人事', '勤怠', 'BI', 'セキュリティ',
];

const PROJECT_SUFFIXES = [
  'システム刷新', 'プラットフォーム構築', 'リプレース', '統合', '新規開発',
  '機能拡張', 'POC', 'マイグレーション', 'リアーキテクト', '保守延伸',
  'モバイル対応', 'API化', 'ダッシュボード強化', 'レポート再設計', 'グローバル展開',
];

const PMS = [
  '佐々木 美紀', '山下 健介', '河野 拓也', '宮本 千夏', '坂口 涼介',
  '内田 結菜', '森田 隆司', '小川 香苗', '西田 翔', '黒田 真奈',
  '東 雅彦', '関 由香里', '冨田 良輔', '神谷 沙織', '津田 大輝',
];

export const PHASES = ['企画', '設計', '開発', '検証', 'リリース', '保守'];

export const PRIORITIES = ['高', '中', '中', '中', '低'];

export const STATUSES = ['順調', '順調', '順調', '要注意', '遅延', '保留', '完了'];

/**
 * Generate a deterministic project dataset.
 */
export function generateProjects(count = 300, seed = 37) {
  const rng = makeRng(seed);
  const rows = [];

  for (let i = 0; i < count; i++) {
    const projName = `${pick(rng, PROJECT_PREFIXES)}${pick(rng, PROJECT_SUFFIXES)}`;
    const pm = pick(rng, PMS);

    // Start date: spread across 2024-2026.
    const startDate = addDays(TODAY, -range(rng, -180, 540));
    const durationDays = range(rng, 60, 540);
    const endPlanned = addDays(startDate, durationDays);

    const phase = pickWeighted(rng, [
      ['企画', 8], ['設計', 12], ['開発', 30], ['検証', 18],
      ['リリース', 12], ['保守', 20],
    ]);

    // Progress correlates with phase.
    const phaseProgress = {
      '企画':    [5, 25],
      '設計':    [15, 45],
      '開発':    [30, 75],
      '検証':    [60, 90],
      'リリース':[85, 100],
      '保守':    [95, 100],
    }[phase];
    const progress = range(rng, phaseProgress[0], phaseProgress[1]);

    // Budget (千円).
    const budget = range(rng, 500, 30000) * 1000;
    // Actual vs budget: mostly close, sometimes over or under.
    const actualRatio = rangeFloat(rng, 0.55, 1.25);
    const actual = Math.round(budget * actualRatio * progress / 100 / 10000) * 10000;
    const variance = budget - actual;

    const members = range(rng, 2, 30);

    const priority = pick(rng, PRIORITIES);
    const hasRisk = rng() < 0.30;

    let status;
    if (progress >= 100 || phase === '保守') {
      status = '完了';
    } else if (variance < -budget * 0.10 || (hasRisk && rng() < 0.6)) {
      status = '遅延';
    } else if (variance < 0 || hasRisk) {
      status = '要注意';
    } else if (rng() < 0.05) {
      status = '保留';
    } else {
      status = '順調';
    }

    const lastUpdate = addDays(TODAY, -range(rng, 0, 21));

    rows.push({
      projId: 'PRJ-' + pad(i + 1, 4),
      projName,
      pm,
      startDate,
      endPlanned,
      progress,
      budget,
      actual,
      variance,
      phase,
      members,
      priority,
      risk: hasRisk ? 'あり' : 'なし',
      status,
      lastUpdate,
    });
  }
  return rows;
}

export const columns = [
  { field: 'projId',     header: 'プロジェクトID', width: 110, align: 'left' },
  { field: 'projName',   header: 'プロジェクト名', width: 260 },
  { field: 'pm',         header: 'PM',             width: 130 },
  { field: 'startDate',  header: '開始日',         width: 100, type: 'date',     align: 'center' },
  { field: 'endPlanned', header: '終了予定',       width: 100, type: 'date',     align: 'center' },
  { field: 'progress',   header: '進捗 (%)',       width:  80, align: 'right' },
  { field: 'budget',     header: '予算',           width: 120, type: 'currency', align: 'right' },
  { field: 'actual',     header: '実績',           width: 120, type: 'currency', align: 'right' },
  { field: 'variance',   header: '差異',           width: 110, type: 'currency', align: 'right' },
  { field: 'phase',      header: 'フェーズ',       width:  90, align: 'center' },
  { field: 'members',    header: 'メンバー',       width:  80, align: 'right' },
  { field: 'priority',   header: '優先度',         width:  70, align: 'center' },
  { field: 'risk',       header: 'リスク',         width:  70, align: 'center' },
  { field: 'status',     header: 'ステータス',     width:  90, align: 'center' },
  { field: 'lastUpdate', header: '最終更新',       width: 100, type: 'date',     align: 'center' },
];
