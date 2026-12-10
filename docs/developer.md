# CanvasSheet 開発者ドキュメント

Canvas ベースの仮想スクロール対応スプレッドシートグリッドライブラリです。
本ドキュメントは CanvasSheet をアプリケーションに組み込む開発者向けです。

---

## 目次

1. [アーキテクチャ](#アーキテクチャ)
2. [データフロー](#データフロー)
3. [描画パイプライン](#描画パイプライン)
4. [インストール / セットアップ](#インストール--セットアップ)
5. [クイックスタート](#クイックスタート)
6. [API リファレンス](#api-リファレンス)
   - [コンストラクタオプション](#コンストラクタオプション)
   - [列定義](#列定義)
   - [公開メソッド](#公開メソッド)
   - [権限制御 API](#権限制御-api)
   - [イベント / コールバック](#イベント--コールバック)
7. [機能ガイド](#機能ガイド)
   - [条件付き書式](#条件付き書式)
   - [データソース分離とマッピング](#データソース分離とマッピング)
   - [選択モデル](#選択モデル)
   - [Undo / Redo](#undo--redo)
   - [大量操作の負荷分散](#大量操作の負荷分散)
   - [フィルタ API](#フィルタ-api)
   - [主キーと検証](#主キーと検証)
   - [テーマカスタマイズ](#テーマカスタマイズ)
8. [パフォーマンス Tips](#パフォーマンス-tips)
9. [ブラウザ互換性](#ブラウザ互換性)
10. [ライセンス](#ライセンス)

---

## アーキテクチャ

CanvasSheet は Container (`.cs-root`) の中に Scroller・CanvasHost・sticky な `<canvas>` を重ね、入力イベントを hitTest 経由でセル座標に変換し、`requestAnimationFrame` で 1 フレームに 1 回だけ描画する構造です。

![architecture](diagrams/architecture.svg)

## データフロー

入力された `data` は内部で `_data` (挿入順・不変参照) として保持され、filter → sort を経た結果が `_rowOrder` (表示順) になります。編集は `_rowState` / `deletedRows` に蓄積され、`getChanges()` → `onSave` → `markClean` のライフサイクルで永続化されます。

![data-flow](diagrams/data-flow.svg)

## 描画パイプライン

`scheduleRender()` を複数回呼んでも、実際の `render()` は次の RAF で 1 度だけ走ります。スクロールのみの変更時は `bitBlt` で既存ピクセルを再利用し、差分の帯だけ再描画することで滑らかなスクロールを実現しています。

![render-pipeline](diagrams/render-pipeline.svg)

---

## インストール / セットアップ

CanvasSheet はローカルまたは npm パッケージとして組み込んで利用します。
開発用のオリジナルコードの他に、本番配信用に軽量化されたミニファイ（圧縮）版も提供しています。

#### 開発用（オリジナルコードを直接読み込む場合）
```html
<link rel="stylesheet" href="/path/to/CanvasSheet/src/styles.css" />
<div id="grid" style="width: 800px; height: 400px;"></div>
<script type="module">
  import { CanvasSheet } from '/path/to/CanvasSheet/src/CanvasSheet.js';
  // ...
</script>
```

#### 本番用（ミニファイ版を読み込む場合）
※利用前に `npm run build` を実行して `dist/` 配下の成果物を生成してください。
```html
<link rel="stylesheet" href="/path/to/CanvasSheet/dist/styles.min.css" />
<div id="grid" style="width: 800px; height: 400px;"></div>
<script type="module">
  import { CanvasSheet } from '/path/to/CanvasSheet/dist/CanvasSheet.min.js';
  // ...
</script>
```

**必須:**
- `<div>` 等のコンテナ要素に明示的な幅・高さ（`px` / `100%` 等）を与えてください。CanvasSheet はコンテナサイズに基づいて Canvas をセットアップします。
- `<script type="module">` で読み込んでください（ES Modules 必須）。

---

## クイックスタート

```html
<!doctype html>
<html>
<head>
  <link rel="stylesheet" href="../src/styles.css" />
</head>
<body>
  <div id="grid" style="width: 600px; height: 300px;"></div>
  <script type="module">
    import { CanvasSheet } from '../src/CanvasSheet.js';
    const sheet = new CanvasSheet('#grid', {
      columns: [
        { field: 'id',   header: 'ID',   width: 60,  type: 'number', align: 'right' },
        { field: 'name', header: '名前', width: 160 },
        { field: 'qty',  header: '数量', width: 80,  type: 'number', align: 'right' },
      ],
      data: [
        { id: 1, name: '田中', qty: 10 },
        { id: 2, name: '佐藤', qty: 5  },
      ],
    });
  </script>
</body>
</html>
```

---

## API リファレンス

### コンストラクタ

```javascript
new CanvasSheet(container, options)
```

| 引数 | 型 | 説明 |
| --- | --- | --- |
| `container` | `string \| HTMLElement` | CSS セレクタ または DOM 要素。要素が見つからない場合は例外。 |
| `options`   | `object` | 下記オプション。省略可。 |

### コンストラクタオプション

| キー | 型 | デフォルト | 説明 |
| --- | --- | --- | --- |
| `columns` | `ColumnDef[]` | `[]` | 列定義の配列。後述。 |
| `data` | `object[]` | `[]` | 行データ。各要素は `{field: value}` 形式のオブジェクト。 |
| `theme` | `'spreadjs' \| 'excel' \| 'google'` | `'spreadjs'` | テーマ名。CSS クラス `cs-theme-<name>` が付与されます。 |
| `rowStyle` | `(row, viewRowIndex) => Style \| null` | `null` | 行単位の動的スタイル関数。 |
| `onChange` | `(data) => void` | `null` | データ変更時に発火。`data` は表示順の配列。 |
| `onSave` | `async (payload, ctx) => any` | `null` | `save()` 実行時に呼ばれる保存ハンドラ。 |
| `saveMode` | `'delta' \| 'full'` | `'delta'` | 既定の保存モード。`delta` は変更分のみ、`full` は全件。 |
| `autoMarkClean` | `boolean` | `true` | 保存成功時に自動で `markClean()` を呼ぶか。`false` を返した場合のみスキップ。 |
| `primaryKey` | `string \| string[]` | `[]` | 主キーフィールド。列定義の `primaryKey: true` と統合されます。 |
| `rowId` | `string \| ((row, viewRowIndex, dataIndex) => string)` | `null` | 行権限で使用する ID。フィールド名または resolver 関数を指定します。未指定時は単一の `primaryKey` 値を使用します。 |
| `permissions` | `PermissionConfig` | `null` | 初期権限。`hidden` / `read` / `write` を列・行・セルへ適用します。指定時に権限制御が有効になります。 |
| `onBeforeEdit` | `(cellInfo) => boolean` | `null` | 編集開始直前の最終判定。`false` または例外で編集を拒否します。 |
| `appendEmptyRow` | `boolean` | `true` | 末尾に常に空の追記用行を表示する（Google Sheets ライク）。 |
| `chunkThreshold` | `number` | `5000` | この件数（セル数）を超える貼り付け/更新を分割実行する閾値。`0` で無効化。 |
| `showProgressOverlay` | `boolean` | `true` | チャンク実行中にプログレスオーバーレイを表示するか。 |
| `onProgress` | `(state) => void` | `null` | チャンク進捗のコールバック。`state = { done, total, label }`。 |
| `filtering` | `'off' \| 'api' \| 'on'` | `'off'` | フィルタ機能のモード。`'on'` でヘッダ下にフィルタ行を表示。 |
| `rowReorder` | `boolean` | `false` | 行ヘッダのドラッグによる行の並び替えを許可する。`true` の場合、行ヘッダ上で `grab` カーソル表示、ドラッグで挿入位置インジケータを表示。 |
| `onRowReorder` | `(data) => void` | `null` | 行並び替え完了時に発火。`data` は並び替え後の表示順データ。 |
| `allowColumnMove` | `boolean` | `false` | 列ヘッダのドラッグによる列の再配置を許可するかどうか。 |
| `onColumnMoved` | `(fromIndex, toIndex) => void` | `null` | 列並び替え完了時に呼ばれるコールバック。 |
| `columnMoveSkipHidden` | `boolean` | `true` | ドラッグ並び替え中に非表示列をスキップするかどうか。 |

### 列定義 (`ColumnDef`)

| プロパティ | 型 | 説明 |
| --- | --- | --- |
| `field` | `string` | データ行のプロパティ名（必須）。 |
| `key` | `string` | 権限制御・外部連携で使用する列キー。未指定時は `field` を使用。 |
| `header` | `string` | ヘッダ表示テキスト。 |
| `width` | `number` | 列幅（px）。既定 `100`、最小 `24`。 |
| `type` | `'number' \| 'currency' \| 'date' \| string` | 値のパース・既定書式に使用。 |
| `align` | `'left' \| 'center' \| 'right'` | 水平揃え。未指定時は値の型から自動判定（数値は右寄せ）。 |
| `format` | `(value) => string` | 表示用フォーマット関数。 |
| `numberFormat` | `string` | 数値・通貨・パーセント用パターン書式（例: `'#,##0'`, `'#,##0.00'`, `'¥#,##0'`, `'$#,##0.00'`, `'0.0%'`）。 |
| `dateFormat` | `string` | 日付用パターン書式（例: `'YYYY-MM-DD'`, `'YYYY/MM/DD HH:mm:ss'`, `'YYYY年M月D日'`）。 |
| `style` | `Style` | 列全体のデフォルトスタイルオブジェクト (`{ bg, color, bold, italic, align }`)。 |
| `cellStyle` | `(value, row, viewRowIndex) => Style \| null` | セル単位の動的スタイル関数。 |
| `cellStyleCacheable` | `boolean` | `true` の場合、`value` をキーにスタイルをキャッシュ。`value` のみで決まるスタイル限定。 |
| `wrapText` | `boolean` | `false` の場合、セルの幅を超える文字列はクリップされる。`true` の場合、セルの幅および行高に応じて自動改行（折り返し）して描画される。 |
| `primaryKey` | `boolean` | この列を主キーに含める。 |

`Style` オブジェクトは下記キーをサポートします（全て省略可）。

| キー | 型 | 説明 |
| --- | --- | --- |
| `bg` | `string` | 背景色（CSS color）。 |
| `color` | `string` | 文字色。 |
| `bold` | `boolean` | 太字。 |
| `italic` | `boolean` | 斜体。 |
| `align` | `'left' \| 'center' \| 'right'` | 揃えを上書き。 |

### 公開メソッド

#### データアクセス

| メソッド | 戻り値 | 説明 |
| --- | --- | --- |
| `setData(data)` | `void` | データを差し替え。ソート・選択・編集・履歴をクリア。 |
| `getData()` | `object[]` | **表示順**でデータを返す（フィルタ・ソート反映済み）。 |
| `getRawData()` | `object[]` | 内部のデータ順（挿入順）で返す。 |
| `getCSV(options?)` | `string` | **表示順**でデータを RFC 4180 準拠の CSV/TSV 文字列として取得。 |
| `setColumns(columns)` | `void` | 列定義を差し替え。 |
| `rowCount()` | `number` | 表示中の行数（フィルタ適用後）。 |
| `columnCount()` | `number` | 列数。 |
| `refresh()` | `void` | 再描画を要求（条件付き書式の再評価など）。 |

#### 行操作

| メソッド | 説明 |
| --- | --- |
| `insertRow(viewIdx?)` | `viewIdx` の位置に空行を挿入。省略時は末尾。 |
| `deleteRow(viewIdx)` | 指定行を削除。 |
| `moveRow(fromViewIdx, toViewIdx)` | 行を `fromViewIdx` から `toViewIdx` の直前に移動。`toViewIdx` は `0`〜`rowCount()` の範囲で指定。並び替え時は既存ソートが解除されます。 |

#### スタイル

| メソッド | 説明 |
| --- | --- |
| `setCellStyle(viewRow, col, style)` | 特定セルに上書きスタイルを設定。`style = null` で解除。`cellStyle` / `rowStyle` より優先。 |
| `clearCellStyles()` | 全ての上書きスタイルをクリア。 |

### 権限制御 API

CanvasSheet は認証、ログインユーザー管理、所属グループ判定、サーバー側認可を行いません。外部アプリケーションまたはサーバーが判定した操作状態を `hidden` / `read` / `write` で渡し、画面表示とクライアント側の編集経路を制御します。サーバー側でも保存時に必ず同じ認可を再検証してください。

#### `PermissionConfig`

```javascript
{
  default: 'read', // 省略時は 'write'
  columns: {
    customerName: 'read',
    machine: 'write',
    cost: 'hidden',
  },
  rows: {
    'A20260821-001': 'write',
    'A20260821-002': 'read',
  },
  cells: {
    'A20260821-003': {
      machine: 'read',
      quantity: 'write',
    },
  },
}
```

| プロパティ | 型 | 説明 |
| --- | --- | --- |
| `default` | `PermissionState` | 設定がないセルの既定状態。省略時は `write`。 |
| `columns` | `Record<string, PermissionState>` | `column.key` または `column.field` をキーにした列単位の状態。`hidden` は列全体をレイアウトから除外。 |
| `rows` | `Record<string, PermissionState>` | `rowId` または行参照をキーにした行単位の編集状態。`read` / `hidden` は行を編集不可にするが、行自体は表示する。 |
| `cells` | `Record<string, Record<string, PermissionState>>` | 行 ID と列キーによるセル単位の状態。列が表示中の場合、セルの値表示・編集可否にも適用。 |

`PermissionState` は `'hidden' | 'read' | 'write'` のいずれかです。設定が重複する場合の編集状態は **セル → 行 → 列 → default** の順で解決します。`hidden` 列はレイアウト上の列自体が存在しなくなるため、行・セル側の `read` / `write` で再表示されません。表示中の列では、`cells` の `hidden` により該当セルの表示値・コピー値・CSV 値を空にできます。

#### 初期権限と行 ID

```javascript
const sheet = new CanvasSheet('#grid', {
  primaryKey: 'id',
  rowId: row => row.businessId,
  columns: [
    { field: 'id', header: 'ID', primaryKey: true },
    { field: 'machine', key: 'machineKey', header: '設備' },
    { field: 'cost', key: 'costKey', header: '原価' },
  ],
  data,
  permissions: {
    default: 'read',
    columns: { machineKey: 'write', costKey: 'hidden' },
  },
  onBeforeEdit: cellInfo => cellInfo.editable === true,
});
```

`rowId` はフィールド名または `(row, viewRowIndex, dataIndex) => string` の resolver です。`setRowEditable()` / `setCellEditable()` の数値参照は現在の表示行インデックス、文字列参照は rowId として扱われます。ソート・フィルター・行移動後も、rowId を指定した権限はデータ行に追従します。

#### 権限の適用・再適用

| メソッド | 戻り値 | 説明 |
| --- | --- | --- |
| `applyPermissions(config)` | `CanvasSheet` | 権限設定を検証して現在の設定と置き換え、列表示・選択・編集中の入力・描画を更新します。状態が不正なら `TypeError`。 |
| `refreshPermissions()` | `CanvasSheet` | 保存済みの権限設定を再計算します。`setData()` / `setColumns()` 後の明示的な再適用にも使用できます。 |
| `setRowEditable(rowRef, editable)` | `CanvasSheet` | 行 ID または現在の表示行インデックスに `write` / `read` を設定します。 |
| `setCellEditable(rowRef, columnKey, editable)` | `CanvasSheet` | 行 ID / 表示行インデックスと列キーに `write` / `read` を設定します。セル設定は行・列設定より優先されます。 |
| `setReadonlyStyle(style)` | `CanvasSheet` | 編集不可セルのスタイルを既存設定へマージします。 |

```javascript
sheet.applyPermissions(newPermissions);
sheet.setRowEditable('A20260821-001', false);
sheet.setCellEditable('A20260821-001', 'machineKey', true);
sheet.setReadonlyStyle({
  backgroundColor: '#f3f4f6',
  color: '#6b7280',
  border: '1px solid #9ca3af',
  cursor: 'not-allowed',
  lockIcon: '🔒',
  tooltip: 'Read only',
  message: 'This cell cannot be edited',
});
sheet.refreshPermissions();
```

編集不可の列・行・セルでは、直接入力、Delete / Backspace、範囲設定、貼り付け、複数セル貼り付け、フィル操作、フィルハンドル、行削除、行ドラッグ、行編集モーダルの保存を内部イベントでも拒否します。複数セル貼り付けとフィルは対象範囲を検査し、一部でも編集不可なら全体を変更しません。新しい行を作る末尾のファントム行は `default: 'write'` の場合だけ編集・貼り付けで追加されます。権限再適用中のチャンク操作はロールバックして中断されます。

`setReadonlyStyle()` が受け取る主なキーは `backgroundColor`、`color`、`border`、`cursor`、`lockIcon`、`tooltip`、`message` です。Canvas 描画には背景色・文字色・枠線・ロックアイコンを、マウス操作にはカーソル・ツールチップ・メッセージを反映します。

#### テーマ

| メソッド | 説明 |
| --- | --- |
| `setTheme(name)` | テーマを切り替え (`'spreadjs'` / `'excel'` / `'google'`)。 |

#### 変更追跡 / 保存

| メソッド | 戻り値 | 説明 |
| --- | --- | --- |
| `hasChanges()` | `boolean` | 未保存の変更があるか。 |
| `getChanges()` | `{ modified, inserted, deleted }` | 変更差分を取得。各要素はデータ行のコピー。主キー設定時は `_key`・`_originalKey` も付与。 |
| `markClean()` | `void` | 変更追跡をクリア（保存完了時に呼ぶ）。 |
| `save(opts?)` | `Promise<any>` | `onSave` を呼ぶ。`opts = { mode?, force? }`。delta モードかつ未変更の場合 `null` を返す。`force: true` で変更がなくても `onSave` を呼ぶ。 |
| `setOnSave(fn)` | `void` | 保存ハンドラを後から設定。 |
| `setSaveMode(mode)` | `void` | `'delta'` または `'full'`。 |

### 外部システムや iframe との連携サンプル

CanvasSheet を iframe で埋め込んでホスト側の親ウィンドウと双方向連携したり、他プロダクト（Streamlit 等）のカスタムコンポーネントとしてラップしたりする場合、既存の `onChange` イベントと `getChanges()` / `markClean()` API を組み合わせて簡単に連携できます。

#### iframe 連携の双方向通信シーケンス

```mermaid
sequenceDiagram
    autonumber
    actor User as 開発者/エンドユーザ
    participant Host as 親ウィンドウ (ホストアプリ)
    participant CS as iframe (CanvasSheet)

    User->>CS: セルデータを編集
    Note over CS: onChange イベント発生<br/>hasChanges() で変更検知
    CS-->>Host: postMessage({ type: "cs-dirty", ... }, origin)
    Note over Host: 保存ボタンを有効化<br/>未保存マークを表示

    User->>Host: 「保存」ボタンをクリック
    Host-->>CS: postMessage({ type: "cs-request-save" }, origin)
    Note over CS: message イベント受信
    CS-->>Host: postMessage({ type: "cs-save-payload", changes }, origin)
    Note over CS: sheet.markClean() で状態リセット
    Note over Host: データをサーバーへ保存<br/>保存完了状態へUIリセット
```

#### 1. 変更（差分）のリアルタイム検知と親への通知

グリッド内で編集が発生した際、変更された差分データをホスト側へ通知する汎用的な実装例です。

```javascript
const sheet = new CanvasSheet('#grid', {
  columns,
  data,
  onChange: () => {
    if (sheet.hasChanges()) {
      const changes = sheet.getChanges();
      
      // 親ウィンドウ（ホスト側）へ変更情報を通知 (postMessage)
      // セキュリティのため、本番環境では targetOrigin に具体的な親ドメインを指定してください
      window.parent.postMessage({
        type: 'cs-dirty',
        changeCount: changes.modified.length + changes.inserted.length + changes.deleted.length,
        changes: changes
      }, window.location.origin);
    }
  }
});
```

#### 2. 外部ボタン等をトリガーにした一括保存の実行

CanvasSheet の外側にある「保存」ボタンをクリックされた際、あるいは親ウィンドウから保存指示（メッセージ）を受信した際に、差分データを取得して状態をクリーンにする実装例です。

```javascript
// 親ウィンドウからの保存指示イベントを受信
window.addEventListener('message', async (event) => {
  // セキュリティのため、想定外のオリジンからのメッセージは無視します
  if (event.origin !== window.location.origin) return;

  if (event.data.type === 'cs-request-save') {
    if (sheet.hasChanges()) {
      const changes = sheet.getChanges();
      
      // ホスト側のサーバー保存関数を実行するようデータを送信
      // セキュリティのため、本番環境では targetOrigin に具体的な親ドメインを指定してください
      window.parent.postMessage({
        type: 'cs-save-payload',
        changes: changes
      }, window.location.origin);
      
      // 保存完了通知を受け取ったものとして、グリッドの変更追跡状態をリセット
      sheet.markClean();
    }
  }
});
```

※ 実際に動作する双方向 postMessage 連携デモ（シミュレータ）は [examples/iframe-integration.html](../examples/iframe-integration.html) に配備されています。実機での連携動作の動作確認マニュアル・モックとしてご活用ください。

### データソース分離とマッピング

CanvasSheet は表示用データソース（Read API/レプリカ）と保存用データソース（Write API/Primary DB）の分離構築をサポートしています。また、モデルのフィールド数が膨大な場合でも容易に変換・マッピングを行うためのパターンを提供しています。

#### 1. 読み書きデータソースの分離設計

- **読み込み (Read)**: `options.data` または `sheet.setData(readData)` を使用し、Read 用 API の取得データをセットします。
- **書き込み (Write)**: `options.saveMode = 'delta'` に設定し、`onSave: async ({ modified, inserted, deleted }) => { ... }` または `sheet.getChanges()` で変更差分を取り出して Write 用 API へ送信します。

```javascript
// Read用エンドポイントから取得
const readData = await fetch('/api/read-replica').then(r => r.json());

const sheet = new CanvasSheet('#grid', {
  columns: [
    { field: 'id', header: 'ID', primaryKey: true },
    { field: 'name', header: '名称' }
  ],
  data: readData,
  saveMode: 'delta',

  // Write用エンドポイントへ差分のみを書き込み
  onSave: async ({ modified, inserted, deleted }) => {
    await fetch('/api/write-primary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modified, inserted, deleted })
    });
  }
});
```

#### 2. 大量フィールドにおけるマッピング手法

フィールド（項目数）が数十〜数百と非常に多い場合、以下の手法で効率的にマッピング可能です。

1. **同名フィールドの自動マッピング**:
   データオブジェクトのプロパティ名と `columns` の `field` 名が同一であれば、マッピングコードは不要です。データをそのまま渡すだけでバインドされます。
2. **スプレッド構文による一括コピー**:
   共通フィールドが多い場合、`readData.map(row => ({ ...row, customField: row.SRC_FIELD }))` で全フィールドを保持しつつ必要な項目のみ上書き変換します。
3. **マッピング辞書（対応表）パターン**:
   API フィールド名と CanvasSheet プロパティ名が大きく異なる場合は、マッピングオブジェクト（辞書）を1つ作成しループ処理で相互変換します。

```javascript
// フィールド名対応表
const FIELD_MAP = {
  PART_ID: 'id',
  PART_NAME: 'name',
  STOCK_QTY: 'qty'
};

// 一括変換ヘルパー
function mapKeys(obj, mapping) {
  const res = {};
  for (const [src, tgt] of Object.entries(mapping)) {
    if (src in obj) res[tgt] = obj[src];
  }
  return res;
}

// 読み込み時マッピング
const mappedData = readData.map(row => ({
  ...row,                     // 基本フィールド
  ...mapKeys(row, FIELD_MAP)  // 対応表マッピング
}));
```

### 複数シート（ワークシート）の表現

CanvasSheet 本体にはタブ描画などの複数シート管理機能は内蔵されていません。しかし、外部の HTML/CSS タブ UI と `setColumns(columns)` / `setData(data)` API を組み合わせることで、メモリ効率が良く柔軟性の高い複数シートを表現できます。

#### 実装パターン

1. **単一インスタンスのデータ差し替え方式（推奨）**:
   ひとつの CanvasSheet インスタンスを使いまわし、タブクリック時に列定義とデータを動的に差し替えます。DOM 数が一定で最も軽量です。
2. **複数インスタンスの表示切り替え方式**:
   シートごとに `<div>` と CanvasSheet インスタンスを作成し、`display: none` 等で切り替えます。各シートのスクロール位置やソート状態が保持されますが、シート数に比例してメモリ消費が増加します。

#### 単一インスタンスでの切り替えサンプル

```javascript
const sheetsConfig = {
  customers: {
    columns: [
      { field: 'id', header: 'ID', width: 60, primaryKey: true },
      { field: 'name', header: '名前', width: 150 }
    ],
    data: [{ id: 1, name: '田中' }]
  },
  contracts: {
    columns: [
      { field: 'contractId', header: '契約ID', width: 100, primaryKey: true },
      { field: 'amount', header: '金額', width: 120, type: 'currency' }
    ],
    data: [{ contractId: 'CON-001', amount: 150000 }]
  }
};

// タブクリック時に呼び出す関数
function switchSheet(nextSheetId) {
  // 未保存の変更チェック
  if (sheet.hasChanges()) {
    if (!confirm('未保存の変更は破棄されます。よろしいですか？')) return;
  }

  const config = sheetsConfig[nextSheetId];
  
  // 列定義とデータを順に差し替える
  sheet.setColumns(config.columns);
  sheet.setData(config.data);
}
```

※ 動作する実例は [examples/multi-sheet.html](../examples/multi-sheet.html) に配備されています。

#### 主キー

| メソッド | 説明 |
| --- | --- |
| `setPrimaryKey(fields)` | 主キーフィールドを設定（文字列または配列）。 |
| `getPrimaryKeyFields()` | 現在の主キーフィールド一覧（配列）。 |
| `getKey(row)` | 行のキー文字列を取得（フィールドが `|` 区切り）。 |
| `getKeyValues(row)` | `[{field, value}, ...]` を返す。 |
| `validate()` | エラー配列を返す（`{row, viewRow, field, type, message}`、`type` は `'pk-empty'` または `'duplicate'`）。 |
| `hasDuplicates()` | 主キー重複があるか。 |

#### フィルタ

| メソッド | 説明 |
| --- | --- |
| `setFilteringMode(mode)` | `'off'` / `'api'` / `'on'`。 |
| `isFilteringEnabled()` | `'off'` 以外なら `true`。 |
| `isFilterRowVisible()` | `'on'` なら `true`。 |
| `showFilterRow()` | フィルタ行を表示。 |
| `hideFilterRow()` | フィルタ行を非表示（API は維持）。 |
| `setFilterValues(fieldOrIdx, values)` | 許可値の Set でフィルタ。 |
| `setFilter(fieldOrIdx, predicate)` | `(value, row) => boolean` でフィルタ。 |
| `clearFilter(fieldOrIdx)` | 指定列のフィルタを解除。 |
| `clearAllFilters()` | 全フィルタを解除。 |
| `getFilterStats()` | `{ total, visible, filtered }` を返す。 |
| `getUniqueValues(fieldOrIdx)` | 列のユニーク値一覧 `[{key, value}, ...]`（キャッシュあり）。 |

#### その他

| メソッド | 説明 |
| --- | --- |
| `focus()` | グリッドにフォーカス。 |
| `openRowEditModal(viewRow)` | 指定した表示行インデックス（`viewRow`）の行編集モーダルを開く。 |
| `destroy()` | イベントハンドラ（document, window, canvas などのリスナー）、タイマー（RAFID）、ResizeObserver などの登録を解除し、DOMのクリーンアップ、内部データ参照の解放を行います。SPAなどでインスタンスを破棄する際に呼び出します。 |

### イベント / コールバック

CanvasSheet は EventEmitter ではなくオプションのコールバックを使用します。

#### `onChange(data)`

セル編集・行追加・削除・貼り付け・オートフィル等で発火。`data` は **表示順の** 配列のコピー。

```javascript
const sheet = new CanvasSheet('#grid', {
  columns, data,
  onChange: (data) => {
    console.log('rows:', data.length);
  },
});
```

#### `onSave(payload, ctx)`

`save()` 呼び出し時に発火。`payload` は下記いずれか:

```javascript
// mode: 'delta'
{ mode: 'delta', changes: { modified: [...], inserted: [...], deleted: [...] } }

// mode: 'full'
{ mode: 'full', data: [ ...allRowsInDisplayOrder ] }
```

`ctx.sheet` には CanvasSheet インスタンスが入ります。`return false` を返すと自動 `markClean()` がスキップされます（再試行を促す等）。

#### `onProgress({ done, total, label })`

チャンク実行中に短い間隔で呼ばれます。プログレスバー等の独自 UI に利用してください。

#### `onRowReorder(data)`

`options.rowReorder: true` 設定時、ユーザが行ヘッダをドラッグして並び替えを完了したとき、または `moveRow()` API を呼んだときに発火します。`data` は **並び替え後の表示順** 配列のコピー。`onChange` も同時に発火します。

```javascript
const sheet = new CanvasSheet('#grid', {
  columns, data,
  rowReorder: true,
  onRowReorder: (data) => {
    console.log('new order:', data.map(r => r.id));
  },
});
```

#### `onColumnMoved(fromIndex, toIndex)`

`options.allowColumnMove: true` 設定時、ユーザが列ヘッダをドラッグして列の再配置を完了したときに発火します。移動前の列インデックス（`fromIndex`）と移動後の列インデックス（`toIndex`）が渡されます。

```javascript
const sheet = new CanvasSheet('#grid', {
  columns, data,
  allowColumnMove: true,
  onColumnMoved: (fromIndex, toIndex) => {
    console.log(`Column moved from ${fromIndex} to ${toIndex}`);
  },
});
```

#### `onBeforeEdit(cellInfo)`

編集を開始する直前に呼び出される最終判定コールバックです。CanvasSheet の権限状態が `write` でも、外部アプリケーションの最新状態で `false` を返せば編集は開始されません。コールバックが例外を投げた場合も安全側に倒して拒否します。

```javascript
const sheet = new CanvasSheet('#grid', {
  primaryKey: 'id',
  onBeforeEdit: (cellInfo) => {
    return cellInfo.editable === true
      && canEditFromLatestServerState(cellInfo);
  },
});
```

`cellInfo` は次のプロパティを持ちます。

| プロパティ | 型 | 説明 |
| --- | --- | --- |
| `rowIndex` | `number` | 現在の表示行インデックス。 |
| `rowId` | `string \| null` | `rowId` resolver または主キーから解決した行 ID。 |
| `columnIndex` | `number` | 列インデックス。 |
| `columnKey` | `string \| undefined` | `column.key`、未指定時は `column.field`。 |
| `value` | `any` | 編集開始前の現在値。hidden セルでは `undefined`。 |
| `editable` | `boolean` | `hidden` / `read` / `write`、行・列・セル状態、既存 lock を反映した最終編集可否。 |

---

## 機能ガイド

### 条件付き書式

`column.cellStyle` に `(value, row, viewRowIndex) => Style | null` を渡します。

```javascript
const STATUS_STYLE = {
  '受注':     { bg: '#dbeafe', color: '#1e40af' },
  '出荷準備': { bg: '#fef3c7', color: '#92400e' },
  '完了':     { bg: '#dcfce7', color: '#166534' },
  'キャンセル': { bg: '#fee2e2', color: '#991b1b', italic: true },
};

const columns = [
  // ...
  {
    field: 'status', header: 'ステータス', width: 100, align: 'center',
    cellStyle: (v) => STATUS_STYLE[v] || null,
    cellStyleCacheable: true,  // 値だけでスタイルが決まるのでキャッシュ可
  },
  {
    field: 'qty', header: '数量', width: 70, type: 'number', align: 'right',
    cellStyle: (v) => {
      if (typeof v !== 'number') return null;
      if (v <= 5)  return { bg: '#fdecec', color: '#b3261e' };
      if (v >= 21) return { bg: '#e8f5ec', color: '#1b6f3a' };
      return null;
    },
  },
];
```

行全体のスタイルは `options.rowStyle` を使用:

```javascript
new CanvasSheet('#grid', {
  columns, data,
  rowStyle: (row, idx) => idx % 2 === 0 ? { bg: '#fafafa' } : null,
});
```

特定セルだけのアドホックなスタイルは `setCellStyle()`:

```javascript
sheet.setCellStyle(0, 2, { bg: '#fff7d6', bold: true });
sheet.setCellStyle(0, 2, null); // 解除
```

優先順位は **`setCellStyle` > `column.cellStyle` > `rowStyle`** で、後勝ちでマージされます。

### 変更追跡と保存

CanvasSheet はセル編集・行追加・行削除を内部で追跡します。下図は編集から保存・クリーン化までの全体フローです。

![save-flow](diagrams/save-flow.svg)


```javascript
const sheet = new CanvasSheet('#grid', {
  columns, data,
  saveMode: 'delta',
  onSave: async (payload, ctx) => {
    if (payload.mode === 'delta') {
      const { modified, inserted, deleted } = payload.changes;
      await fetch('/api/save', {
        method: 'POST',
        body: JSON.stringify({ modified, inserted, deleted }),
      });
    } else {
      await fetch('/api/replace', {
        method: 'POST',
        body: JSON.stringify(payload.data),
      });
    }
  },
});

// 任意のタイミングで保存
document.querySelector('#saveBtn').addEventListener('click', async () => {
  const result = await sheet.save();
  if (result === null) console.log('変更なし');
});

// 変更状況の監視
sheet.options = ... ; // onChange でカウント更新
const ch = sheet.getChanges();
const count = ch.modified.length + ch.inserted.length + ch.deleted.length;
```

主キーが設定されている場合、`getChanges()` の各要素には以下が追加されます:

- `_key`: 現在の主キー値オブジェクト `{field: value, ...}`
- `_originalKey`: 編集前の主キー値（modified / deleted のみ）

### 選択モデル

選択範囲は `anchor` (アクティブセル) と `focus` の 2 点で表現し、`normalize` した矩形が実際の選択範囲になります。行ヘッダ・列ヘッダ・コーナーのクリックは、矩形を行全体・列全体・全範囲に拡張する特別ケースです。

![selection-model](diagrams/selection-model.svg)

### Undo / Redo

`undoStack` / `redoStack` には 3 種類のエントリ (`edit` / `compound` / `structural`) が積まれます。`compound` は「行挿入 + 貼り付け」のように複数操作を 1 単位として扱うためのもので、undo は逆順・redo は正順で適用されます。新しい編集が発生すると redoStack はクリアされます (分岐の枝切り)。

![undo-redo](diagrams/undo-redo.svg)

### 大量操作の負荷分散

数万行規模の貼り付け・一括更新は内部で 8ms 単位のチャンクに分割され、UI のフリーズを防ぎます。下図は同期/非同期の分岐と進捗・キャンセル時のロールバック経路です。

![chunked-paste](diagrams/chunked-paste.svg)


```javascript
new CanvasSheet('#grid', {
  columns, data,
  chunkThreshold: 5000,    // この件数を超えるセル数の操作をチャンク化
  showProgressOverlay: true,  // 標準のプログレス UI を表示
  onProgress: ({ done, total, label }) => {
    console.log(`${label}: ${done}/${total}`);
  },
});
```

ユーザは `Esc` キーまたはオーバーレイの「キャンセル」ボタンで中断できます。中断時は全変更が自動ロールバックされます。

外部から中断したい場合は `AbortSignal` を内部 API に渡せますが、現在の公開 API では `Esc` キー / オーバーレイ経由が推奨です。

### フィルタ API

3 つのモード (`off` / `api` / `on`) と「filter → sort」の評価順、そしてドロップダウン UI 構成の関係は下図のとおりです。

![filter-pipeline](diagrams/filter-pipeline.svg)

```javascript
const sheet = new CanvasSheet('#grid', {
  columns, data,
  filtering: 'on',  // 'off' | 'api' | 'on'
});

// 値リストでフィルタ
sheet.setFilterValues('status', ['受注', '出荷準備']);

// 述語でフィルタ
sheet.setFilter('qty', (v) => typeof v === 'number' && v >= 10);

// 解除
sheet.clearFilter('status');
sheet.clearAllFilters();

// 統計
const { total, visible, filtered } = sheet.getFilterStats();

// 列のユニーク値
const uniques = sheet.getUniqueValues('status');
// [{ key: '受注', value: '受注' }, ...]
```

モードの違い:

| モード | フィルタ行 UI | API フィルタ |
| --- | --- | --- |
| `'off'` | 非表示 | 無効（呼び出しても無視） |
| `'api'` | 非表示 | 有効 |
| `'on'` | 表示（クリックでドロップダウン） | 有効 |

### 主キーと検証

```javascript
const sheet = new CanvasSheet('#grid', {
  columns: [
    { field: 'orderNo', header: '注文番号', width: 100, primaryKey: true },
    { field: 'lineNo',  header: '行番号',   width: 60,  primaryKey: true },
    { field: 'item',    header: '品目',     width: 200 },
  ],
  data,
  // または options.primaryKey: ['orderNo', 'lineNo']
});

// 保存前の検証
const errors = sheet.validate();
if (errors.length > 0) {
  alert(errors.map(e => e.message).join('\n'));
  return;
}
await sheet.save();
```

`validate()` は次の型のエラーを返します:

- `type: 'pk-empty'` — 主キーフィールドが空
- `type: 'duplicate'` — 主キーが重複

### テーマカスタマイズ

組み込みテーマは `spreadjs` / `excel` / `google`。`setTheme(name)` で切り替えます。各 CSS 変数が Canvas のどの描画箇所に反映されるかは下図を参照してください。

![theme-tokens](diagrams/theme-tokens.svg)

#### CSS 変数一覧

| 変数 | 用途 |
| --- | --- |
| `--cs-font-family` | グリッド全体のフォントファミリ |
| `--cs-bg` | コンテナ背景色 |
| `--cs-cell-bg` | セル背景色 |
| `--cs-cell-bg-alt` | セル背景色（交互行用予約。組み込みテーマでは無効値） |
| `--cs-cell-text` | セル文字色 |
| `--cs-grid-line` | グリッド線 |
| `--cs-grid-line-strong` | 強調グリッド線 |
| `--cs-header-bg` | ヘッダ背景 |
| `--cs-header-bg-hover` | ヘッダホバー時背景 |
| `--cs-header-bg-active` | 選択列のヘッダ背景 |
| `--cs-header-text` | ヘッダ文字色 |
| `--cs-header-active-text` | 選択列のヘッダ文字色 |
| `--cs-selection-bg` | 選択範囲の塗り |
| `--cs-selection-border` | 選択枠 |
| `--cs-selection-fill-handle` | フィルハンドル色 |
| `--cs-row-height` | 行の高さ（数値、px） |
| `--cs-header-height` | ヘッダの高さ |
| `--cs-row-header-width` | 行ヘッダの幅 |
| `--cs-cell-font` | セルフォント（CSS `font` 書式） |
| `--cs-header-font` | ヘッダフォント |

#### 独自テーマの作成

CSS で `.cs-theme-mytheme` クラスを定義し、`setTheme('mytheme')` で適用します。

```css
.cs-theme-dark {
  --cs-font-family: "Inter", sans-serif;
  --cs-bg: #1e1e1e;
  --cs-cell-bg: #252526;
  --cs-cell-text: #e6e6e6;
  --cs-grid-line: #3a3a3a;
  --cs-header-bg: #2d2d2d;
  --cs-header-bg-hover: #3a3a3a;
  --cs-header-bg-active: #094771;
  --cs-header-text: #cccccc;
  --cs-header-active-text: #ffffff;
  --cs-selection-bg: rgba(14, 99, 156, 0.25);
  --cs-selection-border: #0e639c;
  --cs-selection-fill-handle: #0e639c;
  --cs-row-height: 24;
  --cs-header-height: 28;
  --cs-row-header-width: 50;
  --cs-cell-font: 12px "Inter", sans-serif;
  --cs-header-font: 600 12px "Inter", sans-serif;
}
```

```javascript
sheet.setTheme('dark');
```

---

## パフォーマンス Tips

- **列定義は安定参照で**: `setColumns` を呼ぶたびに描画キャッシュ・スタイルキャッシュが破棄されます。
- **`cellStyleCacheable: true` を活用**: `cellStyle` が引数 `value` のみに依存する場合に指定すると、ユニーク値ごとに 1 度しか評価されません。
- **`format` 関数は軽量に**: 描画ごとに呼ばれます。重い処理はやめましょう。
- **`onChange` で重い処理をしない**: 編集確定ごとに同期実行されます。`requestIdleCallback` や `setTimeout` でデバウンスを推奨。
- **大量データは初期描画に注意**: 仮想スクロールにより 10 万行も表示できますが、`setData` 時のオブジェクトコピーは件数に比例。
- **`appendEmptyRow: false`** にすると末尾の追記用空行が消え、わずかにレイアウト計算が軽くなります。

## 自動テキスト折り返しと可変行高の詳細設計

### 機能概要とレイアウト処理

- **自動テキスト折り返し (`wrapText`):**
  列定義 `ColumnDef` で `wrapText: true` が設定されている列では、セルの表示幅を超えたテキストが改行境界で自動的に折り返されます。
- **可変行高 (Dynamic Row Height):**
  各行の最終的な高さは、その行に含まれる折り返しが有効なセルのうち、**最も改行数の多い（行数の多い）セルのテキスト量** に応じて動的に決定されます。

### 仮想スクロールにおける描画性能最適化

行の高さが可変になると、従来の固定行高グリッドで行われていた単純な乗算・除算（例：`scrollTop / rowHeight`）による表示行判定が使用できなくなります。CanvasSheet では、大量のデータ行（数万行クラス）でも描画遅延 (60fps維持) を起こさないために、以下のレイアウトエンジン設計を導入しています。

```mermaid
graph TD
    A[データの変更 / リサイズ完了] --> B[全行の折り返し行数を事前計算 _precomputeRowHeight]
    B --> C[行高キャッシュ配列 _rowHeights の生成]
    C --> D[累積Y座標配列 _rowYs の生成 _rebuildRowYs]
    D --> E[仮想スクロール範囲判定 _visibleRowRange]
    E --> F[scrollTop / viewportH から表示行を二分探索 O log N で特定]
```

1. **累積座標キャッシュ (`_rowYs`):**
   データ読み込み時（`setData`）、行挿入・削除、またはセル値編集時に、各行の開始Y座標を累積して保持する `Float64Array` 型の配列 `_rowYs` を構築します。
2. **二分探索による表示範囲の高速特定:**
   スクロール発生時の描画要求に対して、`_scrollTop` から現在描画すべき最初の行（`first`）と最後の行（`last`）を特定する際、`_rowYs` 配列に対して二分探索（Binary Search, $O(\log N)$）を実行します。これにより、数万行のデータが存在する場合でも、描画領域の特定は常に $1\mu\text{s}$ 未満で完了します。
3. **文字列幅計測のキャッシュ (`_measureTextCached`):**
   HTML5 Canvas の `ctx.measureText()` はブラウザの描画エンジンにアクセスするため負荷が高いAPIです。CanvasSheet では、測定結果をフォント情報とテキストのキーで最大 5,000 件までオンメモリキャッシュし、不要な測定コストを完全に排除しています。
4. **列リサイズ中の遅延レイアウト計算:**
   列幅ドラッグ中は、折り返し位置のリアルタイム計算をスキップ（`skipPrecompute = true`）することでドラッグ追従性能を最大化し、リサイズ確定時（`mouseup`）に一括して `_rebuildRowLayoutCache()` を呼び出し再計算する遅延評価機構を採用しています。

### 設定例

```javascript
const sheet = new CanvasSheet('#grid', {
  columns: [
    { field: 'id',   header: 'ID',   width: 60 },
    { field: 'note', header: '備考', width: 200, wrapText: true }, // 自動折り返しを有効化
  ],
  data: [
    { id: 1, note: "このセルは自動で折り返され、行の高さが動的に高くなります。\n手動の改行も認識されます。" }
  ]
});
```

---

## アクセシビリティ (A11y) 音声読み上げ対応の詳細設計

### 視覚障害者向け音声案内

Canvas グラフィックは標準の DOM ツリーとして出力されないため、そのままではスクリーンリーダー（音声読み上げソフト）による情報読み上げの対象外となります。CanvasSheet は、ブラウザ標準のアクセシビリティ仕様に準拠するため、非視覚的表現のための**音声同期エンジン**を搭載しています。

### アーキテクチャと制御フロー

1. **ライブリージョン (`aria-live="assertive"`):**
   コンストラクタ実行時に、視覚的には完全に隠蔽された（スクリーン外に配置された）ライブリージョン DOM 要素（`aria-live="assertive"` および `aria-atomic="true"`）を親コンテナ内に動的生成します。
2. **非フォーカス型案内:**
   Canvas 要素自体にブラウザのフォーカス（キーボード操作用）を固定したまま、セルの選択移動などのインタラクションが発生した瞬間に、該当するセルのデータを `[列ヘッダー名]列 [行番号]行目: [セル値]` の案内テキストとしてライブリージョンへ出力します。これにより、読み上げソフトウェアはフォーカスの移動を検知して案内音声を自動再生します。
3. **キャッシュガードによる連呼の抑制 (`_lastA11yCell`):**
   高頻度の描画フレーム更新（スクロールやドラッグなどによる再描画）ごとに、同一セルの読み上げテキストが DOM へ繰り返し代入されると、読み上げ案内が重複して壊れる（連呼される）原因になります。CanvasSheet では、最後に同期したセルの「行番号・列番号・テキスト内容」を `_lastA11yCell` オブジェクトとしてキャッシュ保持し、この状態に変更があったときのみ DOM の更新を行うガード処理を実装しています。

```javascript
// キャッシュガードの実装例
_syncA11y() {
  if (!this._sel || !this._a11yEl) return;
  const { anchor } = this._sel;
  const row = this._data[this._rowOrder[anchor.r]];
  const col = this._columns[anchor.c];
  const text = this._formatValue(row?.[col.field], col);

  // 同一セル情報の場合は、DOMのtextContent書き換えを行わずリターン
  if (this._lastA11yCell &&
      this._lastA11yCell.r === anchor.r &&
      this._lastA11yCell.c === anchor.c &&
      this._lastA11yCell.text === text) {
    return;
  }
  this._lastA11yCell = { r: anchor.r, c: anchor.c, text };

  // aria-live 領域へ音声案内を同期
  this._a11yEl.textContent = `${col.header || ''}列 ${anchor.r + 1}行目: ${text}`;
}
```

---

## ローカル開発時の注意（CORS 制限について）

CanvasSheet はモダンな **ES Modules (ESM)** 形式で実装されています。

ブラウザのセキュリティ仕様（CORS 制限）により、`file:///C:/...` のように HTML ファイルをブラウザで直接開く（ダブルクリックする）と、`import` 文による外部モジュールの読み込みが遮断され、**画面が真っ白（描画されない）状態** になります。

ローカル環境で動作を確認・開発する際は、必ず簡易的なローカルウェブサーバーを介してアクセスしてください。

#### ローカルサーバーの起動例

開発者の環境に合わせて、以下のいずれかの方法で簡単にローカルサーバーを起動できます。

1. **本プロジェクトの開発サーバーを利用する場合 (Node.js)**:
   ```bash
   npm run serve
   # 起動後、http://localhost:8765/examples/basic.html 等にアクセス
   ```
2. **VS Code の拡張機能を利用する場合**:
   - 拡張機能「**Live Server**」をインストールし、ステータスバーの「Go Live」をクリックします。
3. **npx を利用する場合 (Node.js)**:
   ```bash
   npx serve .
   ```
4. **Python を利用する場合**:
   ```bash
   # Python 3
   python -m http.server 8000
   ```

---

## CSV/TSV のエクスポート

CanvasSheet は、ソート順やフィルタ状態が反映された表示データから、RFC 4180 準拠の CSV / TSV 文字列をワンコードで生成する `getCSV(options)` API を提供しています。

この API を利用して、ブラウザ側で Excel 互換（BOM付き UTF-8）の CSV ファイルとしてダウンロードさせる実装例です。

### 記述例

```javascript
// 「CSVダウンロード」ボタンのクリックイベント等で実行
function handleDownload() {
  // CSV文字列の生成
  const csvContent = sheet.getCSV({
    delimiter: ',',     // カンマ区切り (TSVの場合は '\t')
    skipHeader: false   // ヘッダー行を含める
  });

  // Excelでの文字化けを防ぐための BOM (\uFEFF) を付与して Blob を作成
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  
  // ダウンロードリンクを動的に生成して実行
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', 'exported-data.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
```

---

## ブラウザ互換性

- ES2020+ / ES Modules / Canvas 2D / `ResizeObserver` / `OffscreenCanvas`（任意）に依存します。
- 動作確認: Chrome / Edge / Firefox の最新版。
- IE 11 はサポート外です。
- クリップボード操作は `navigator.clipboard` API（HTTPS または `localhost` が必要）。

---

## ライセンス

リポジトリのルートを参照してください。
