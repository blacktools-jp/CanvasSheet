# CanvasSheet ローカルファイルDB化（FileAdapter / `connectFile`）仕様書

## 1. 基本仕様

### 概要
CanvasSheet において、ユーザーがローカルの CSV や Excel (.xlsx) ファイルを選択し、直接 CanvasSheet グリッド上で編集・閲覧した上で、ボタン押下または `Ctrl + S` 等で「元ファイルへ直接上書き保存」できるようにする機能（`FileAdapter` モジュールおよび `CanvasSheet.connectFile` ヘルパー）を提供する。
DB サーバーや Web API を構築することなく、ローカルファイルをデータストア（簡易ローカル DB）として安全かつ直感的に運用可能にすることを目的とする。

### 機能一覧
1. **ローカルファイル接続・自動バインド (`CanvasSheet.connectFile`)**:
   - `showOpenFilePicker()` を経由してローカルの CSV / Excel ファイルを選択・読み込み。
   - CSV / SheetJS による自動パースと `columns` / `data` の動的生成・グリッド展開。
   - `fileHandle`（ファイル参照・アクセス権）の内部保持。
2. **元ファイルへの直接上書き保存 (`adapter.save()`)**:
   - CanvasSheet から最新データ（表示データまたは変更差分）を取り出し、CSV / XLSX フォーマットへ逆変換。
   - `fileHandle.createWritable()` を用いて元のローカルファイルに直接上書き更新。
   - **`autoSave`（自動上書き保存）オプション**:
     - `options.autoSave: true` の場合、セル編集確定（`onChange`）時に対象ファイルへデバウンス（300ms）を挟んで元ファイルへ自動上書き保存を実行。
3. **Excel (.xlsx) ライブラリ未ロード時の自己解決型ダイアログ**:
   - `window.XLSX` が未ロードの状態で `.xlsx` が選択された場合、即時クラッシュせず理由と対応策をポップアップ提示。
   - メッセージ: `[ERR-XLSX-01] Excel (.xlsx) の読み込みには SheetJS ライブラリが必要です。`
   - 選択肢: 「CDNから自動ロードして開く」または「キャンセル」。承認時は CDN (`https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js`) からスクリプトを動的注入して処理を再開。
4. **フォールバック処理**:
   - File System Access API 非対応ブラウザ（Firefox / Safari 等）における「ダウンロード保存」への透過的フォールバック。
5. **変更状態の管理**:
   - 未保存の変更がある状態でのファイルクローズ・再読み込み時の破棄確認ガード。

---

## 2. 技術仕様

### データ構造と設計

```typescript
interface FileAdapterOptions {
  accept?: string[];                     // デフォルト: ['.csv', '.xlsx']
  sheetOptions?: CanvasSheetOptions;     // CanvasSheet コンストラクタに渡す設定
  autoSave?: boolean;                    // セル編集確定時の自動保存 (初期値: false)
  autoSaveDebounceMs?: number;           // 自動保存のデバウンス時間 (デフォルト: 300ms)
  allowCdnFallback?: boolean;            // XLSX未ロード時にCDN自動ロードの確認を許可するか (デフォルト: true)
  onSaveSuccess?: (fileInfo: FileInfo) => void;
  onSaveError?: (error: Error) => void;
}

interface FileInfo {
  name: string;
  size: number;
  lastModified: number;
  type: 'csv' | 'xlsx';
}
```

### API定義 / インターフェース設計

- **`CanvasSheet.connectFile(container: string | HTMLElement, options?: FileAdapterOptions): Promise<{ sheet: CanvasSheet, adapter: FileAdapter }>`**
  - スタティックヘルパー。ダイアログを開き、読み込みからインスタンス生成までを2行で完了させる。
- **`class FileAdapter`**
  - `load(): Promise<boolean>`: ファイル選択ダイアログを開き、データを読み込んで `sheet.setData()` を実行。
  - `save(): Promise<boolean>`: 現在のデータを元のローカルファイルへ直接上書き保存。
  - `enableAutoSave(debounceMs?: number)`: 自動保存を有効化。
  - `disableAutoSave()`: 自動保存を無効化。
  - `hasFile(): boolean`: 現在ファイルがバインドされているか判定。
  - `getFileInfo(): FileInfo | null`: 現在開いているファイル情報を取得。

### 依存ライブラリ
- **CSV パース / 生成**: 依存ゼロ（CanvasSheet 内蔵の `getCSV()` および内蔵軽量 CSV パーサーを使用）。
- **Excel (.xlsx)**: 外部オプション依存（`window.XLSX` を利用。未ロード時は自己解決型確認ダイアログを表示し、ユーザー選択により CDN から動的スクリプト注入可能）。

---

## 3. テスト・境界値

### TDD 用のテストケース観点
- **正常系の三角測量**:
  - 値A (単一ヘッダー・数値データ `[{id:1, price:100}]`) および 値B (複数ヘッダー・日本語・空文字混在 `[{code:"A-01", name:"部品B", qty:0}]`) の2パターンで CSV 生成・パースが可逆的（互いに復元可能）であることを検証。
- **データ型ごとの境界値・極端な値**:
  - **文字列**: カンマ・改行・ダブルクォートを含むセル値（`"A,B\nC\"D"`）が破綻せず CSV / XLSX で保存・復帰できること。
  - **数値/日付**: `0`、負数、未入力（`null` / `undefined`）が空文字または `0` として安全にハンドリングされること。
- **インフラ障害・ブラウザ権限拒否**:
  - `fileHandle.createWritable()` が `NotAllowedError` または `AbortError` をスローした際に、例外が飲み込まれず適切に捕獲され、フォールバックハンドラが呼び出されること。
- **テストのハング・タイムアウト防止**:
  - `showOpenFilePicker` をモック化し、非同期プロミスが未解決のまま完了しない状態を物理的にブロックすること。

---

## 4. セキュリティ・非機能

### DoS / OOM およびパフォーマンス対策
- **ストリーミング / メモリ配慮**:
  - 数万行クラスの巨大 CSV ファイル読み込み時、文字列結合による OOM（メモリ枯渇）を防止するため、行単位のチャンクパースまたはストリーミング処理を適用。
- **冗長な一時ディスク I/O の回避**:
  - ブラウザメモリ上でデータの構造化を行い、余計な一時ファイルを作成せず `FileHandle` の WritableStream へダイレクトに流し込む。

### セキュリティ要件
- **CWE-1236 (CSV 数式インジェクション) 対策**:
  - 先頭が `=`, `+`, `-`, `@`, `TAB`, `CR` で始まる文字列に対し、`getCSV()` 側で安全にシングルクォート前置エスケープが適用されていること。
- **XSS 対策**:
  - ファイル名やセル内容を DOM（モーダルや通知メッセージ）に表示する際、`innerHTML` を一切使用せず `textContent` を強制適用すること。

### エラーハンドリング仕様
- **自己解決型エラーメッセージ**:
  - 権限拒否時: `[ERR-FILE-01] 元ファイルへの書き込み権限がありません。ブラウザの許可ポップアップで「許可」を選択するか、「名前を付けて保存」でダウンロードしてください。`
  - パース失敗時: `[ERR-FILE-02] ファイルのフォーマットが正しくありません (L{line}行目)。CSVまたはExcelの形式を確認してください。`

---

## 5. オープンクエスチョン（未決事項・危険ポイント）

> [!WARNING]
> 以下の事項について、仕様確定および合意形成のため `/grill-me` によるユーザー確認を実施する必要があります。

1. **`options.autoSave`（自動保存）の仕様範囲**:
   - セル編集完了（`Enter` 押下）ごとに元ファイルへ自動上書き保存させる機能をオプションとして含めるか、それとも手動呼び出し（`adapter.save()` / `Ctrl+S`）限定にするか？
2. **.xlsx (Excel) サポート時のライブラリ未読込エラー挙動**:
   - `.xlsx` ファイルが選択された際、`window.XLSX` (SheetJS) がロードされていない場合、動的に CDN 等からスクリプトを読み込むか、それともエラーメッセージを出して停止させるか？
3. **ブラウザ未対応時のフォールバック**:
   - Safari / Firefox 等で `showOpenFilePicker` が存在しない場合、通常の `<input type="file">` で読み込み、保存時は自動的に `download` 保存（CSVエクスポート）へ切り替える動的フォールバック仕様で問題ないか？

---

## 実装指示プロンプトテンプレート

> 【最優先制約】
> 1. 実装エージェントは、コードの実装（ツールの実行含む）に着手する前に、仕様書内の「5. オープンクエスチョン」を解決するため、上記 3 点の質問を用いて **grill-meを強制（対話を必須）** すること。
> 2. ユーザーとの合意が得られるまでは、1行たりともソースコードの実装・変更を行ってはならない。
> 3. 実装はすべてテスト駆動開発（TDD）で行い、実装前にテストコードを書くこと。
> 4. 実装の際は、仕様書「2. 技術仕様」「4. セキュリティ・非機能」に定義された CWE-1236 (CSVインジェクション対策)、XSS対策、自己解決型エラーメッセージの定義に従うこと。
