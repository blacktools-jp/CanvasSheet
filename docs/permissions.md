# CanvasSheet 権限制御

CanvasSheet の権限制御は、認証・ユーザー管理・サーバー側の認可を担当しません。Web アプリケーションまたはサーバーが判定した結果を、CanvasSheet に `hidden` / `read` / `write` として渡します。

サーバー側でも必ず同じ認可を検証してください。CanvasSheet の制御は、画面操作・クライアント側イベント・コピー出力を制限するための UI コンポーネント内の防御です。

画面操作は `permissions.operations` で独立して制御できます。指定した場合、未指定の操作は拒否されます。従来互換のため `operations` 自体を省略した場合は、操作制御を適用しません。

```js
sheet.applyPermissions({
  default: 'read',
  columns: { memo: 'write' },
  operations: {
    ViewBoard: true,
    EditCell: true,
    AddRow: false,
    DeleteRow: false,
    ReorderRows: true,
    ExportCsv: true,
    ManagePermissions: false,
  },
});
```

`AddRow` は行追加・追記貼り付け、`DeleteRow` は行削除、`ReorderRows` は行並べ替え、`EditCell` は切り取り・貼り付け・セル内容のクリアを制御します。アプリケーション側で権限を更新した場合は `applyPermissions()` または `setOperationAllowed()` を呼び出してください。

## 初期設定

`primaryKey` を指定すると、行権限のキーにその値を使えます。単一キーの場合、`{ id: 'R1' }` の rowId は `'R1'` になります。`rowId` にフィールド名または resolver 関数を指定すると、任意の行 ID を返せます。

```js
const sheet = new CanvasSheet('#grid', {
  primaryKey: 'id',
  rowId: row => row.businessId,
  columns: [
    { field: 'id', header: 'ID', primaryKey: true },
    { field: 'customerName', header: 'Customer' },
    { field: 'machine', header: 'Machine' },
    { field: 'cost', header: 'Cost' },
  ],
  data,
  permissions: {
    default: 'read',
    columns: {
      customerName: 'read',
      machine: 'write',
      cost: 'hidden',
    },
  },
  onBeforeEdit: cellInfo => cellInfo.editable === true,
});
```

`permissions` はコンストラクターで渡すことも、後から `applyPermissions()` で設定することもできます。`default` を省略した場合は `write` です。既存の CanvasSheet 利用者が、権限制御を有効化していない状態で編集できる互換性を保ちます。

## 権限状態と優先順位

有効な状態は次の 3 つだけです。

- `hidden`: 列またはセルを表示せず、コピー・CSV/TSV 出力にも値を含めません。
- `read`: 表示・選択・コピーはできますが、編集できません。
- `write`: 表示・編集できます。

同じセルに複数の設定がある場合は、次の順序で解決します。

```text
cell -> row -> column -> default
```

```js
sheet.applyPermissions({
  default: 'read',
  columns: {
    machine: 'write',
    quantity: 'read',
    cost: 'hidden',
  },
  rows: {
    R1: 'read',
    R2: 'write',
  },
  cells: {
    R1: {
      machine: 'write', // R1 は read でも、このセルだけ編集可能
    },
    R2: {
      quantity: 'write', // quantity 列が read でも、このセルだけ編集可能
    },
  },
});
```

列キーには `column.key` があればそれを使い、なければ `column.field` を使います。したがって CanvasSheet 本体に業務固有の列名や権限名は埋め込まれていません。

`hidden` の列はレイアウト上の列自体を除外するため、行・セル側に `read` / `write` を指定しても列は再表示されません。列が表示されている範囲では、セル → 行 → 列 → デフォルトの順に、`read` / `write` / `hidden` を解決します。セル単位の `hidden` は、その列が表示中でも該当セルの値だけを隠します。

## 権限の変更と個別 API

```js
// 行番号は現在の表示行インデックス。rowId の文字列も指定可能。
sheet.setRowEditable(3, false);
sheet.setRowEditable('A20260821-001', true);

// 列番号ではなく column.key または column.field を指定。
sheet.setCellEditable('A20260821-001', 'machine', false);
sheet.setCellEditable(3, 'machine', true);

// 新しい設定へ置き換える。
sheet.applyPermissions(newPermissions);

// setData、ソート、フィルター、列移動などの後に現在の設定を再適用する。
sheet.refreshPermissions();
```

`applyPermissions()` は以前の行・セル個別設定を含めて、渡された設定へ置き換えます。`refreshPermissions()` は保存済みの設定を再計算し、列の表示状態、選択、編集中の入力、描画キャッシュを更新します。`setData()` / `setColumns()` の実行時も、有効な権限設定は自動的に再適用されます。権限更新中にチャンク貼り付けが進行している場合は、操作をロールバックして中断します。

## 編集前イベント

セル編集が開始される前に `onBeforeEdit` が呼ばれます。CanvasSheet の権限判定を通過していても、外部アプリケーションで最終確認できます。

```js
const sheet = new CanvasSheet('#grid', {
  primaryKey: 'id',
  onBeforeEdit(cellInfo) {
    console.log(cellInfo);
    return cellInfo.editable === true;
  },
});
```

渡される情報は次の形です。

```js
{
  rowIndex: 3,
  rowId: 'A20260821-001',
  columnIndex: 5,
  columnKey: 'machine',
  value: 'SE30EV-S',
  editable: false,
}
```

`false` を返した場合、またはコールバックが例外を投げた場合は編集を開始しません。既存の入力値は変更されません。

## 保護される操作

`read` / `hidden` のセル・行・列では、次の操作を内部判定でも拒否します。

- 直接入力、F2、Enter、印字可能文字の入力
- Delete / Backspace
- 保護セルを含む貼り付け
- 複数セル貼り付け、チャンク貼り付け
- フィルハンドルによるフィル
- 行ドラッグによる並べ替え
- 行削除
- 行編集モーダル内の入力

複数セルの貼り付けとフィルは原子的です。対象範囲の一部でも編集不可なら、範囲全体を変更しません。`setRangeValue()` は既存の API 互換性を保つため、編集不可セルをスキップし、編集可能セルだけを更新します。

## 表示と出力

```js
sheet.setReadonlyStyle({
  backgroundColor: '#f3f4f6',
  color: '#6b7280',
  border: '1px solid #9ca3af',
  cursor: 'not-allowed',
  lockIcon: 'lock',
  tooltip: 'Read only',
  message: 'This cell cannot be edited',
});
```

`backgroundColor`、`color`、`border` は Canvas 描画へ反映されます。`cursor` は保護セル上のカーソルへ、`tooltip` / `message` は Canvas の tooltip へ、`lockIcon` はセル右上の表示へ反映されます。

hidden 列・セルは Canvas、aria-live の読み上げ値、コピーの TSV/HTML、`getCSV()` の表示列・値から除外されます。一方、`getRawData()` は内部データを返す既存のデータ API なので、機密データをブラウザへ送らない必要がある場合は外部アプリケーション側でデータ自体を絞り込んでください。
