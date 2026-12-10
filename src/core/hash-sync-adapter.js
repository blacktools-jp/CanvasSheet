/**
 * CanvasSheet HashSyncAdapter
 * ハッシュ値比較による差分データ同期、スマート保護、競合検知モジュール
 */

/** 有効な動作モード */
const VALID_MODES = new Set(['smart', 'override', 'manual']);

/**
 * 入力文字列またはオブジェクトの簡易ハッシュ (shift-add 32-bit hash) を算出
 * @param {string|object} input
 * @returns {string} 8文字の16進数ハッシュ文字列
 */
export function computeHash(input) {
  let str;
  if (typeof input === 'string') {
    str = input;
  } else {
    // プロパティをソートして順序に依存しない文字列を生成
    const keys = Object.keys(input).sort();
    str = keys.map(k => `${k}:${input[k] ?? ''}`).join('\0');
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * 新規CSV行、ローカルハッシュ、手元編集(Pending)の差分比較とマージを実施
 *
 * @param {object} options
 * @param {Array<object>} options.incomingRows 基幹CSVからパースした最新行データ
 * @param {Map<string, string>} options.localRowHashMap ローカルに保存してある前回の行ハッシュ
 * @param {Map<string, object>} options.pendingEdits ユーザーが手元で編集中の未反映データ
 * @param {string} [options.keyField='id'] 行識別キー項目
 * @param {'smart'|'override'|'manual'} [options.mode='smart'] 動作モード
 * @returns {{ mergedRows: Array<object>, updatedRowHashes: Map<string, string>, conflicts: Array<object>, deletedRowIds: Array<string> }}
 */
export function diffRows(options) {
  const opts = options || {};
  const {
    incomingRows = [],
    localRowHashMap = new Map(),
    pendingEdits = new Map(),
    keyField = 'id',
    mode = 'smart'
  } = opts;

  const mergedRows = [];
  const updatedRowHashes = new Map();
  const conflicts = [];
  const incomingKeys = new Set();

  for (const row of incomingRows) {
    const rawKey = row[keyField];

    // キーが欠落している行はそのまま mergedRows に追加し、ハッシュ管理対象外とする
    if (rawKey == null || rawKey === '') {
      mergedRows.push({ ...row });
      continue;
    }

    const key = String(rawKey);
    incomingKeys.add(key);

    const newHash = computeHash(row);
    const prevHash = localRowHashMap.get(key);
    const isServerChanged = prevHash !== undefined && prevHash !== newHash;
    const hasPendingEdit = pendingEdits.has(key);

    let finalRow = { ...row };

    if (mode === 'override') {
      // 強制基幹優先モード: 手元の編集があっても基幹データで上書き
      updatedRowHashes.set(key, newHash);
    } else if (mode === 'smart') {
      if (hasPendingEdit) {
        // スマート保護: 手元編集がある場合はユーザー入力を保護
        const pendingRow = pendingEdits.get(key);
        finalRow = { ...pendingRow };

        // 自分も編集中かつサーバーデータも書き換わった場合は競合(Conflict)としてマーク
        if (isServerChanged) {
          finalRow._conflict = true;
          conflicts.push({
            rowId: key,
            incomingRow: row,
            localRow: pendingRow
          });
        }
        // ハッシュは新サーバーハッシュに更新（次回バッチ評価のため）
        updatedRowHashes.set(key, newHash);
      } else {
        // 編集なしの場合: 基幹最新データを採用
        updatedRowHashes.set(key, newHash);
      }
    } else {
      // その他のモード (manual等)
      updatedRowHashes.set(key, newHash);
    }

    mergedRows.push(finalRow);
  }

  // 削除行の検知: 前回ハッシュにあって今回のCSVに含まれないキー
  const deletedRowIds = [];
  for (const [prevKey] of localRowHashMap) {
    if (!incomingKeys.has(prevKey)) {
      deletedRowIds.push(prevKey);
    }
  }

  return {
    mergedRows,
    updatedRowHashes,
    conflicts,
    deletedRowIds
  };
}

/**
 * CanvasSheetとの接続・同期管理用アダプタークラス
 * @experimental 今後のリリースで sync() メソッド等を追加予定
 */
export class HashSyncAdapter {
  constructor(sheet, options = {}) {
    this.sheet = sheet;
    this.keyField = options.keyField || 'id';
    this.mode = options.mode || 'smart';
    this.localRowHashMap = new Map();
    this.pendingEdits = new Map();
  }

  getMode() {
    return this.mode;
  }

  /**
   * 動作モードを設定する
   * @param {'smart'|'override'|'manual'} mode
   * @throws {Error} 無効なモード文字列が指定された場合
   */
  setMode(mode) {
    if (!VALID_MODES.has(mode)) {
      throw new Error(
        `[ERR-SYNC-01] 無効なモードです: "${mode}"。有効な値: ${[...VALID_MODES].join(', ')}`
      );
    }
    this.mode = mode;
  }

  /**
   * 基幹CSVの最新行データとローカルハッシュを比較し、差分マージを実施する
   * @param {Array<object>} incomingRows 基幹CSVからパースした最新行データ
   * @returns {{ mergedRows: Array<object>, updatedRowHashes: Map<string, string>, conflicts: Array<object>, deletedRowIds: Array<string> }}
   */
  sync(incomingRows) {
    const result = diffRows({
      incomingRows,
      localRowHashMap: this.localRowHashMap,
      pendingEdits: this.pendingEdits,
      keyField: this.keyField,
      mode: this.mode
    });

    // ローカルハッシュマップを最新に更新
    this.localRowHashMap = result.updatedRowHashes;

    // 削除された行の pendingEdits をクリーンアップ
    for (const deletedId of result.deletedRowIds) {
      this.pendingEdits.delete(deletedId);
    }

    return result;
  }

  /**
   * ユーザーが手元で編集した行を pendingEdits に登録する
   * @param {string} rowId 行ID
   * @param {object} rowData 編集後の行データ
   */
  markPendingEdit(rowId, rowData) {
    this.pendingEdits.set(String(rowId), rowData);
  }

  resetPendingEdit(rowId) {
    this.pendingEdits.delete(String(rowId));
  }

  resetAllPendingEdits() {
    this.pendingEdits.clear();
  }
}
