# CanvasSheet 配布パッケージとアップデート時の注意

CanvasSheet の配布物構成、利用形態ごとの読み込み方法、およびバージョンアップデート時の注意点をまとめています。

---

## 1. 配布パッケージの構成

`package.json` の設定に基づき、配布パッケージには以下のファイル／ディレクトリが含まれます。

| パス | 用途 | 備考 |
|---|---|---|
| `src/` | 開発・バンドル用ソース（ES Modules） | `src/CanvasSheet.js`、`src/styles.css` など |
| `dist/` | 本番配信用ビルド成果物 | `npm run build` で生成 |
| `README.md` | プロジェクト概要・クイックスタート | |

### `dist/` 配下のビルド成果物

`npm run build`（esbuild によるバンドル・ミニファイ）を実行すると、以下のファイルが生成されます。

- `dist/CanvasSheet.min.js` — ESM 形式のミニファイ済み JS バンドル
- `dist/CanvasSheet.min.js.map` — JS 用ソースマップ
- `dist/styles.min.css` — ミニファイ済み CSS

> [!NOTE]
> この公開リポジトリでは、ライセンスは未設定です（`LICENSE` ファイルは含めていません）。ソースの利用・組み込みを検討する場合は、事前にリポジトリ管理者へ確認してください。

> [!NOTE]
> `.gitignore` により `/dist/` は Git リポジトリの追跡対象外です。リポジトリをクローンした直後は `dist/` が存在しないため、静的配信やローカルでの本番ビルド確認を行う前に必ず `npm run build` を実行してください。

### エクスポート定義（`package.json`）

npm パッケージ（`canvas-sheet`）として利用する場合、以下のエントリポイントが公開されています。

| サブパス | 実体パス | 用途 |
|---|---|---|
| `canvas-sheet`（`.`） | `./src/CanvasSheet.js` | 非圧縮 ES Module |
| `canvas-sheet/min` | `./dist/CanvasSheet.min.js` | ミニファイ済み ES Module |
| `canvas-sheet/styles.css` | `./src/styles.css` | 非圧縮スタイルシート |
| `canvas-sheet/styles.min.css` | `./dist/styles.min.css` | ミニファイ済みスタイルシート |

### 動作要件

- **外部依存**: なし（ランタイム依存ゼロ）
- **モジュール形式**: ES Modules 必須（`package.json` は `"type": "module"`。ブラウザでは `<script type="module">` で読み込み、`file://` プロトコルではなく HTTP(S) サーバ経由で配信してください）
- **Node.js（ビルド・テスト時）**: `>= 18`（`package.json` の `engines.node`）

---

## 2. 利用形態別の導入方法

### npm パッケージとして利用する場合

```js
import { CanvasSheet } from 'canvas-sheet';
import 'canvas-sheet/styles.css';

// 本番用のミニファイ済みファイルを参照する場合
// import { CanvasSheet } from 'canvas-sheet/min';
// import 'canvas-sheet/styles.min.css';
```

### 静的ファイルとして直接配信する場合

Web アプリの静的アセットディレクトリへ `dist/` の成果物（または `src/` 一式）を配置し、HTML から `<script type="module">` で読み込みます。

```html
<link rel="stylesheet" href="./dist/styles.min.css" />
<div id="grid" style="width: 800px; height: 500px;"></div>
<script type="module">
  import { CanvasSheet } from './dist/CanvasSheet.min.js';
  // ...
</script>
```

---

## 3. アップデート時の注意点

### バージョンポリシーと互換性

- 現在は開発中（`v0.0.x`）であり、マイナー・パッチ更新であっても公開 API やオプション仕様が変更される場合があります。
- アップデート前に [Changelog.md](Changelog.md) および [developer.md](developer.md) で変更内容を確認してください。

### JS と CSS のバージョン一致

- `CanvasSheet.js`（または `CanvasSheet.min.js`）と `styles.css`（または `styles.min.css`）は**必ず同じバージョンのペア**で差し替えてください。
- テーマ用 CSS 変数（`--cs-*`）や内部クラス構造が更新された場合、JS と CSS のバージョンがずれると描画崩れやテーマ適用の不具合につながります。

### ブラウザキャッシュの無効化（静的配信時）

- `dist/CanvasSheet.min.js` および `dist/styles.min.css` のファイル名にはコンテンツハッシュが付与されません。
- 静的ファイルとして上書きデプロイする場合は、クエリ文字列（例: `?v=0.0.41.7`）を付与するか、配信サーバ側の `Cache-Control` / ETag 設定により旧バージョンのキャッシュが残らないようにしてください。

### ソースマップ（`.map`）の公開制御

- `dist/CanvasSheet.min.js.map` はビルド時に自動生成されます。
- 本番環境でソースコードを公開したくない場合は、Web サーバへのデプロイ対象から `*.map` ファイルを除外してください。

### 導入・更新後の動作確認

アップデートを取り込んだ後（または配布パッケージを作成する前）は、以下のコマンドでビルドとテストが通ることを確認してください。

```bash
npm run build
npm run test:unit
```

E2E テストを含めて検証する場合は `npm test` を実行します（Chromium / Chrome の実行環境が必要です）。

### リリース時のバージョン整合性（メンテナ向け）

- `package.json` の `version` に加え、`package-lock.json` や `app/version.json` などのバージョン管理ファイル間で不整合が起きないよう更新してください。
