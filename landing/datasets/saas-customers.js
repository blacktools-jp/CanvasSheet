// SaaS customer management dataset (800 rows by default).
// Deterministic via Mulberry32. Each call with the same (count, seed)
// produces an identical result so screenshots stay stable.

import { makeRng, pick, pickWeighted, pad, range, addDays, TODAY } from './_rng.js';

export const COMPANIES = [
  'オーシャン物産', '東洋電子工業', '北斗テクノロジー', 'グリーンライン商事', 'メリディアン化工',
  '日本産業機械', 'クラフトワークス', '明星精密', '千代田システム', 'フロンティアロジ',
  'ユニバーサル部品', 'ヴェルデ商会', '旭川マシナリー', 'ヤマト電装', 'プラズマテック工業',
  '日新フードサービス', '藤原ホールディングス', 'カイヨウ建設', 'エクセルメディカル', 'スカイブリッジ通信',
  '青山アパレル', '三河自動車部品', '和泉印刷', '南海運輸', 'ゴールドリーフ酒造',
  '京浜工業', '北極星エネルギー', '瑞穂ファインケミカル', 'カゲロウ出版', 'レインボーソフトウェア',
  '富士見ハウジング', '清水銀行向けシステム', '緑風園芸', '寿堂製菓', '常磐金属',
  '陽光不動産', '朝霧スポーツ', '茜ヘルスケア', '銀河物流', '風林火山機械',
  '六甲精器', '海原観光', '白樺信託', '若葉教育', '昇龍商事',
  '蒼穹アビオニクス', '霜月製薬', '紅葉印刷', '彩雲データ', '黎明エンジニアリング',
  '鳳凰自動車', '麒麟食品', '隼ロジスティクス', '寒椿建材', '滝川電設',
  '八重洲証券向けSI', '稲穂農機', '燈火書房', '蓬莱貿易', '玲瓏ガラス工業',
];

export const INDUSTRIES = [
  '製造', '製造', '製造', '商社', '商社',
  'IT', 'IT', 'IT', '物流', '物流',
  '小売', '建設', '金融', '医療', '不動産',
  'メディア', '教育', '飲食', 'エネルギー', '農業',
];

export const SUFFIX = ['株式会社', '合同会社', '株式会社', '株式会社', ''];

export const FAMILY = [
  '田中', '佐藤', '鈴木', '高橋', '伊藤', '渡辺', '山本', '中村', '小林', '加藤',
  '吉田', '山田', '松本', '井上', '木村', '林', '清水', '森', '池田', '橋本',
  '斎藤', '阿部', '岡田', '前田', '長谷川', '石川', '近藤', '坂本', '遠藤', '青木',
];

export const GIVEN = [
  '健司', '美咲', '大輔', '結衣', '拓海', '葵', '蒼空', '莉子', '樹', '杏',
  '春', '颯太', '千尋', '梨花', '悠真', '雅人', '芽衣', '隆志', '彩花', '智也',
];

export const PLANS = ['Free', 'Standard', 'Pro', 'Enterprise'];

export const PLAN_MRR = {
  Free: 0,
  Standard: 19800,
  Pro: 58000,
  Enterprise: 198000,
};

export const STATUSES = ['契約中', '体験中', '解約済', '商談中', '失注'];

export const SLA_LEVELS = ['Standard', 'Standard', 'Standard', 'Gold', 'Gold', 'Platinum'];

export const MEMOS = [
  '', '', '', '', '',
  '次回 MTG: 来週水曜',
  '機能要望: SAML 連携',
  '与信確認待ち',
  '担当者交代の連絡あり',
  '見積書送付済',
  '値引き交渉中 (10%)',
  '導入支援フェーズ',
  'NDA 締結済',
  '更新通知済',
  '請求書払い希望',
  'API 連携検証中',
  'カスタマージャーニー再設計',
  'オンボーディング完了',
  '価格改定の説明予定。契約更新に合わせてStandardからProへのアップグレード打診中。',
  'パートナー経由案件',
  'カスタマージャーニー再設計の提案要。顧客から機能ロードマップ提示を求められている。',
  'オンボーディング完了。今週金曜にフォローアップコールを予定。現在利用率は良好。',
];

/**
 * Generate a deterministic SaaS customer dataset.
 * @param {number} count
 * @param {number} seed
 */
export function generateCustomers(count = 800, seed = 42) {
  const rng = makeRng(seed);
  const rows = [];

  for (let i = 0; i < count; i++) {
    const plan = pickWeighted(rng, [
      ['Free', 30], ['Standard', 35], ['Pro', 25], ['Enterprise', 10],
    ]);
    const baseMrr = PLAN_MRR[plan];
    const mrr = plan === 'Free'
      ? 0
      : Math.round(baseMrr * (0.85 + rng() * 0.35) / 100) * 100;

    // MRR delta: mostly stable, some growth, some churn signals.
    const deltaRoll = rng();
    const mrrDelta =
      deltaRoll < 0.55 ? 0 :
      deltaRoll < 0.80 ? Math.round(mrr * (0.05 + rng() * 0.15) / 100) * 100 :
      deltaRoll < 0.93 ? -Math.round(mrr * (0.05 + rng() * 0.10) / 100) * 100 :
      Math.round(mrr * (0.30 + rng() * 0.40) / 100) * 100;

    const status = pickWeighted(rng, [
      ['契約中', 55], ['体験中', 15], ['商談中', 13], ['解約済', 10], ['失注', 7],
    ]);

    const startDate = addDays(TODAY, -range(rng, 30, 900));
    const periods = Math.max(1, Math.ceil((TODAY - startDate) / (365 * 86400000)));
    const renew = addDays(startDate, periods * 365 + range(rng, -10, 70));

    const family = pick(rng, FAMILY);
    const given = pick(rng, GIVEN);
    const base = COMPANIES[i % COMPANIES.length];
    const suffix = pick(rng, SUFFIX);
    const company = suffix ? `${base} ${suffix}` : base;

    // Users: scale by plan.
    const users =
      plan === 'Free' ? range(rng, 1, 5) :
      plan === 'Standard' ? range(rng, 3, 30) :
      plan === 'Pro' ? range(rng, 10, 120) :
      range(rng, 50, 800);

    // CS score (NPS-ish 0-100): correlates loosely with status.
    let cs = range(rng, 40, 95);
    if (status === '解約済') cs = range(rng, 10, 50);
    else if (status === '失注') cs = range(rng, 0, 40);
    else if (status === '契約中') cs = range(rng, 55, 98);

    rows.push({
      orgId: 'ORG-' + pad(i + 1, 4),
      company,
      industry: INDUSTRIES[i % INDUSTRIES.length],
      contact: `${family} ${given}`,
      plan,
      mrr,
      mrrDelta,
      startDate,
      nextRenew: renew,
      users,
      status,
      sla: pick(rng, SLA_LEVELS),
      csScore: cs,
      memo: pick(rng, MEMOS),
    });
  }
  return rows;
}

/**
 * Recommended column definitions for the SaaS customers dataset.
 * Renderer-agnostic — `cellStyle` should be attached by the demo.
 */
export const columns = [
  { field: 'orgId',     header: '顧客ID',     width: 100, align: 'left' },
  { field: 'company',   header: '会社名',     width: 240 },
  { field: 'industry',  header: '業種',       width:  80, align: 'center' },
  { field: 'contact',   header: '担当者',     width: 110 },
  { field: 'plan',      header: 'プラン',     width: 110, align: 'center' },
  { field: 'mrr',       header: '月額 (円)',  width: 110, type: 'currency', align: 'right' },
  { field: 'mrrDelta',  header: 'MRR 増減',   width: 100, type: 'currency', align: 'right' },
  { field: 'startDate', header: '契約開始日', width: 110, type: 'date',     align: 'center' },
  { field: 'nextRenew', header: '次回更新日', width: 110, type: 'date',     align: 'center' },
  { field: 'users',     header: 'ユーザー数', width:  90, align: 'right' },
  { field: 'status',    header: 'ステータス', width: 100, align: 'center' },
  { field: 'sla',       header: 'SLA',        width:  90, align: 'center' },
  { field: 'csScore',   header: 'CS',         width:  60, align: 'right' },
  { field: 'memo',      header: 'メモ',       width: 240 },
];
