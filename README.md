# CanvasSheet

Canvasで描画する、依存パッケージなしのスプレッドシートグリッド（ES Module）です。業務システムの画面に、Excelに近い操作感の一覧・編集グリッドを組み込むために作っています。

![CanvasSheetの画面例](docs/images/showcase-overview.png)

画面例とデモのデータは、すべて生成した架空データです。

## できること

- Canvas描画と差分スクロールによる仮想スクロール表示
- セル編集、範囲選択、行・列選択、列幅変更、行の並び替え
- Excelとやり取りできるコピー／ペースト（TSV・HTML）。大量貼り付けは自動で分割処理し、進捗表示とキャンセルに対応
- フィルタ、ソート、条件付き書式、テキスト折り返しと可変行高
- 変更追跡（追加・変更・削除）と、差分保存／全件保存の2つの保存モード
- 単一・複合主キー、重複検証
- 列・行・セル単位の `hidden` / `read` / `write` 制御（認証やサーバー側の認可は行いません。保存時はサーバー側でも必ず認可を検証してください）
- Undo / Redo、CSV・TSV出力
- レイアウト計算・書式・フィルタ／ソート・一括編集の最適化により、大量データでも描画と操作が重くなりにくい
- CSS変数によるテーマ。Modern Light / Modern Dark / クラシック / オフィス / Web のテーマを同梱

## 使い方

```html
<link rel="stylesheet" href="./src/styles.css" />
<div id="grid" style="width: 800px; height: 500px;"></div>
<script type="module">
  import { CanvasSheet } from './src/CanvasSheet.js';

  const sheet = new CanvasSheet('#grid', {
    columns: [
      { field: 'id',    header: 'ID',   width: 60,  primaryKey: true },
      { field: 'name',  header: '名前', width: 120 },
      { field: 'price', header: '価格', width: 100, type: 'currency', align: 'right' },
    ],
    data: [
      { id: 1, name: '田中', price: 1500 },
      { id: 2, name: '佐藤', price: 2800 },
    ],
  });
</script>
```

ミニファイ版は `dist/CanvasSheet.min.js` と `dist/styles.min.css` にあります。自分でビルドする場合は `npm run build`（esbuild）です。

ローカルでデモを見る場合：

```bash
node serve.js
# http://localhost:8765/examples/basic.html
```

## ドキュメントとデモ

- [docs/developer.md](docs/developer.md) — APIリファレンス（options / メソッド / 列定義）
- [docs/DIST.md](docs/DIST.md) — 配布パッケージの構成とアップデート時の注意
- [docs/permissions.md](docs/permissions.md) — 表示・編集権限の制御
- [docs/user.html](docs/user.html) — 操作ガイドとショートカット
- `examples/` — 基本デモ、受発注管理風ダッシュボード、iframe組み込み例など
- `landing/` — 機能紹介ページとライブデモ
- `test/` — ユニットテストとPuppeteerによるE2Eテスト

## 状態

開発中（v0.0.x）で、APIは変更される可能性があります。動作や性能は組み込む環境で確認してください。

ライセンスは未設定です。ソースの閲覧用に公開していますので、製品への組み込みを検討する場合は事前に確認してください。

## Blacktools

作った道具の配布と紹介は [black-tool.net](https://black-tool.net/) にまとめています。過去に作ったものも、今の環境に合わせて順次更新していく予定です。

問い合わせは [X の DM](https://x.com/switch_mk) へお願いします。
