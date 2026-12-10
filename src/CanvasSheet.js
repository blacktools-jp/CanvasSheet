// CanvasSheet — Canvas-based virtual-scrolling spreadsheet grid.
// Phases 1–7: render, select, edit, copy/paste, undo/redo, resize, add/delete, sort.

import { filterDropdownMixin } from './ui/filter-dropdown.js';
import { overlaysMixin } from './ui/overlays.js';
import { layoutMixin } from './core/layout.js';
import { rendererMixin } from './render/renderer.js';
import { dataApiMixin } from './core/data-api.js';
import { filterSortMixin } from './core/filter-sort.js';
import { clipboardMixin } from './interaction/clipboard.js';
import { editingMixin } from './interaction/editing.js';
import { eventsMixin } from './interaction/events.js';
import { permissionsMixin, DEFAULT_READONLY_STYLE } from './interaction/permissions.js';
import { FileAdapter } from './core/file-adapter.js';

/**
 * CanvasSheet スプレッドシートグリッドコンポーネント。
 * Canvas 2D 描画と仮想スクロールを使用し、大規模データでも高速動作します。
 * メソッド群は prototype ミックスインとして各モジュールから合成されます。
 * @class
 * @mixes filterDropdownMixin
 * @mixes overlaysMixin
 * @mixes layoutMixin
 * @mixes rendererMixin
 * @mixes dataApiMixin
 * @mixes filterSortMixin
 * @mixes clipboardMixin
 * @mixes editingMixin
 * @mixes eventsMixin
 */
export class CanvasSheet {
  /**
   * CanvasSheet インスタンスを構築します。
   * @param {string | HTMLElement} container - グリッドをマウントする DOM 要素または CSS セレクタ。
   * @param {Object} [options={}] - グリッドの設定オプション。
   * @param {Object[]} [options.data=[]] - 初期行データ。
   * @param {Object[]} [options.columns=[]] - 列定義の配列。
   * @param {string} [options.theme='spreadjs'] - テーマ名 ('spreadjs' | 'excel' | 'google')。
   * @param {Function} [options.onChange] - データ変更時のコールバック。
   * @param {Function} [options.rowStyle] - 動的な行スタイル算出関数。
   * @param {string|string[]} [options.primaryKey] - 主キーフィールド名。
   * @param {boolean} [options.appendEmptyRow=true] - 末尾に追記用の空行を表示するかどうか。
   * @param {number} [options.chunkThreshold=5000] - 大量コピペ時の自動非同期チャンク化の閾値セル数。
   * @param {boolean} [options.showProgressOverlay=true] - チャンク実行中に進捗 UI を表示するかどうか。
   * @param {Function} [options.onProgress] - チャンク処理進捗のコールバック。
   * @param {string|Function} [options.rowId] - 権限制御で使用する行 ID のフィールド名または resolver。
   * @param {Object} [options.permissions] - `hidden` / `read` / `write` 権限制御の初期設定。
   * @param {Function} [options.onBeforeEdit] - 編集開始前に呼び出す最終判定コールバック。
   * @param {string} [options.saveMode='delta'] - 保存モード ('delta' | 'full')。
   * @param {Function} [options.onSave] - 保存処理ハンドラ。
   * @param {boolean} [options.autoMarkClean=true] - 保存成功時に自動で markClean を呼ぶかどうか。
   * @param {string} [options.filtering='off'] - フィルタ機能のモード ('off' | 'api' | 'on')。
   * @param {boolean} [options.autoApplySort=true] - 編集後に自動でソートを再適用するかどうか。
   * @param {boolean} [options.autoApplyFilter=false] - 編集後に自動でフィルタを再適用するかどうか。
   * @param {boolean} [options.rowReorder=false] - 行ヘッダのドラッグで行の並び替えを許可するかどうか。
   * @param {Function} [options.onRowReorder] - 行並び替え完了時のコールバック。表示順データが渡されます。
   * @param {boolean} [options.csvSanitize=true] - getCSV() 出力時に CSV 数式インジェクション対策を行うかどうか。先頭が =, +, -, @, TAB, CR の値に シングルクォート を前置します（値全体が数値の場合を除く）。false で従来動作。
   */
  constructor(container, options = {}) {
    this.container = typeof container === 'string'
      ? document.querySelector(container)
      : container;

    if (!this.container) throw new Error('CanvasSheet: container not found');

    this._theme = options.theme || 'spreadjs';
    this._data = options.data ? options.data.map(r => ({ ...r })) : [];
    this._columns = (options.columns || []).map((c, idx) => ({ ...c, _originalIndex: idx }));
    this._onChange = options.onChange || null;
    this._rowStyle = options.rowStyle || null;
    this._rowIdOption = options.rowId ?? null;
    this._onBeforeEdit = options.onBeforeEdit || null;
    this._permissions = null;
    this._permissionsActive = false;
    this._readonlyStyle = { ...DEFAULT_READONLY_STYLE };
    this._cellOverrides = new Map(); // key="dataIdx,col" → style; priority over cellStyle/rowStyle

    // Dirty tracking for saves
    this._rowState = new Map(); // dataIdx → 'modified' | 'inserted'
    this._deletedRows = []; // array of removed row snapshots (excludes rows inserted in this session)
    this._originalKeys = new Map(); // dataIdx → { field: origValue, ... } (only when PK col edited)

    // Primary key (union of column.primaryKey:true + options.primaryKey list)
    this._pkOptionFields = Array.isArray(options.primaryKey)
      ? options.primaryKey.slice()
      : (typeof options.primaryKey === 'string' ? [options.primaryKey] : []);
    this._rebuildPrimaryKey();

    // Append-an-empty-row UX (Google Sheets-like trailing blank row)
    this._appendEmptyRow = options.appendEmptyRow !== false;

    // CSV formula-injection sanitization for getCSV() (CWE-1236); on by default
    this._csvSanitize = options.csvSanitize !== false;

    // Last copy metadata (so paste can decide between overwrite vs insert)
    this._lastCopy = null; // { selType, tsv, rows, cols }

    // Chunked operation config (load distribution for large paste/update)
    const ct = Number(options.chunkThreshold);
    this._chunkThreshold = (Number.isFinite(ct) && ct > 0) ? ct : 5000;
    this._showProgressOverlay = options.showProgressOverlay !== false;
    this._onProgress = options.onProgress || null;
    this._chunkedOp = null; // active chunked operation state
    this._progressEl = null;

    // Save config
    this._saveMode = options.saveMode || 'delta'; // 'full' | 'delta'
    this._onSave = options.onSave || null;
    this._autoMarkClean = options.autoMarkClean !== false;
    this._saving = false;

    // Frozen columns config
    const fc = Number(options.frozenColumns);
    this._frozenColumns = (Number.isInteger(fc) && fc >= 0) ? fc : 0;

    // Filter config: 'off' (no overhead) | 'api' (API only, no row) | 'on' (row + API)
    this._filteringMode = options.filtering || 'off';
    this._filters = new Map(); // colIdx → { values: Set<string> } | { predicate: fn }
    this._filterRowHeight = 24;
    this._uniqueCache = new Map(); // colIdx → Array of unique values (cleared on data change)

    // Auto-re-apply sort/filter after edits that touch sort/filter columns.
    // Sort defaults to ON (jarring is minimal — row reorders, selection follows).
    // Filter defaults to OFF (rows disappearing mid-edit is confusing); opt-in
    // for batch-paste workflows where it makes sense.
    this._autoApplySort = options.autoApplySort !== false;
    this._autoApplyFilter = options.autoApplyFilter === true;

    // Row reorder
    this._rowReorderConfigured = options.rowReorder === true;
    this._rowReorder = this._rowReorderConfigured;
    this._onRowReorder = options.onRowReorder || null;
    this._rowDragState = null; // { dragViewIdx, insertIdx }

    // Lock and drag states
    this._lockedCells = new Set();
    this._colDragState = null;
    this._onPaste = options.onPaste || null;
    this._allowColumnMove = options.allowColumnMove === true;
    this._onColumnMoved = options.onColumnMoved || null;
    this._onDrawCell = options.onDrawCell || null;
    this._onDrawCellAffectsLayout = options.onDrawCellAffectsLayout === true;
    this._columnMoveSkipHidden = options.columnMoveSkipHidden !== false;

    const hasHiddenCols = this._columns.some(c => c.visible === false);
    if (this._allowColumnMove && hasHiddenCols && options.columnMoveSkipHidden === undefined) {
      console.warn("CanvasSheet: options.columnMoveSkipHidden is not explicitly configured, but hidden columns exist. Defaulting to true (skip hidden columns during drag reorder).");
    }

    // View state
    this._rowOrder = this._data.map((_, i) => i);
    this._rebuildRowOrderMap();
    this._sort = null; // null | [{ col: number, dir: 'asc'|'desc' }]

    // Scroll
    this._scrollLeft = 0;
    this._scrollTop = 0;

    // Sizes (read from CSS vars after build)
    this._rowHeight = 24;
    this._headerHeight = 28;
    this._rowHeaderWidth = 50;
    this._viewportW = 0;
    this._viewportH = 0;
    this._dpr = 1;

    // Selection (view indices)
    this._sel = null; // { anchor:{r,c}, focus:{r,c}, type:'cell'|'col'|'row'|'all' }

    // Edit
    this._edit = null; // { r, c, input }

    // Interaction
    this._mouse = null; // { mode: 'select'|'resize'|'fill', ... }
    this._hover = { resizeCol: -1, col: -1 };

    // History
    this._undoStack = [];
    this._redoStack = [];

    // Context menu
    this._ctxMenu = null;
    // body 直下に append されたオーバーレイ（行編集／未保存警告モーダル）の追跡用
    this._bodyOverlays = new Set();

    // RAF render guard
    this._renderQueued = false;

    // Render-skip cache: track last render state
    this._dirty = true;
    this._lastRenderState = null;

    // Hit test cache (one-slot)
    this._hitCache = null;

    // measureText cache: key = `${font} ${text}` → width
    this._textWidthCache = new Map();

    this._cellTextLines = new Map();
    this._rowHeights = null;
    this._rowYs = null;
    this._baseRowHeight = 24;
    this._totalHeightCache = null;
    this._lastA11yCell = null;

    this._build();
    this._readThemeSizes();
    this._updateSizes();
    this._captureCleanSnapshot();
    if (options.permissions !== undefined) this.applyPermissions(options.permissions);
    this._scheduleRender();
  }

  /**
   * インスタンスを破棄し、イベントリスナーの解除、DOMのクリーンアップ、内部参照の解放を行います。
   */
  destroy() {
    if (this._isDestroyed) return;
    this._isDestroyed = true;

    // 1. Cancel pending animations/timers
    if (this._roRafId) {
      cancelAnimationFrame(this._roRafId);
      this._roRafId = null;
    }
    if (this._renderRafId) {
      cancelAnimationFrame(this._renderRafId);
      this._renderRafId = null;
    }
    // Cancel chunked operations if running
    if (this._chunkedOp && typeof this._chunkedOp.cancel === 'function') {
      try {
        this._chunkedOp.cancel();
      } catch (e) {}
    }

    // 2. Remove event listeners
    if (this._onDocumentCopy) {
      document.removeEventListener('copy', this._onDocumentCopy);
    }
    if (this._onDocumentCut) {
      document.removeEventListener('cut', this._onDocumentCut);
    }
    if (this._onDocumentPaste) {
      document.removeEventListener('paste', this._onDocumentPaste);
    }
    if (this._onWindowMouseMove) {
      window.removeEventListener('mousemove', this._onWindowMouseMove, { passive: true });
    }
    if (this._onWindowMouseUp) {
      window.removeEventListener('mouseup', this._onWindowMouseUp, { passive: true });
    }
    if (this._onDocumentMouseDown) {
      document.removeEventListener('mousedown', this._onDocumentMouseDown);
    }

    if (this.canvas) {
      if (this._onCanvasMouseDown) this.canvas.removeEventListener('mousedown', this._onCanvasMouseDown);
      if (this._onCanvasClick) this.canvas.removeEventListener('click', this._onCanvasClick);
      if (this._onCanvasMouseLeave) this.canvas.removeEventListener('mouseleave', this._onCanvasMouseLeave);
      if (this._onCanvasDblClick) this.canvas.removeEventListener('dblclick', this._onCanvasDblClick);
      if (this._onCanvasContextMenu) this.canvas.removeEventListener('contextmenu', this._onCanvasContextMenu);
      if (this._onCanvasKeyDown) this.canvas.removeEventListener('keydown', this._onCanvasKeyDown);
    }
    if (this.scroller && this._onScrollerScroll) {
      this.scroller.removeEventListener('scroll', this._onScrollerScroll, { passive: true });
    }

    // ResizeObserver
    if (this._ro) {
      try {
        this._ro.disconnect();
      } catch (e) {}
      this._ro = null;
    }

    // 3. UI Cleanup
    try {
      this._closeFilterDropdown?.();
    } catch (e) {}
    try {
      this._cancelEdit();
    } catch (e) {}
    // コンテキストメニューと行編集／未保存警告モーダルは document.body 直下に
    // append されるため、container.innerHTML = '' では除去されない。
    try {
      this._hideContextMenu();
    } catch (e) {}
    try {
      for (const el of this._bodyOverlays) el.remove();
      this._bodyOverlays.clear();
    } catch (e) {}

    // Clear DOM inside container
    if (this.container) {
      this.container.innerHTML = '';
      this.container = null;
    }

    // 4. Nullify properties
    this.canvas = null;
    this.ctx = null;
    this.scroller = null;
    this._data = [];
    this._columns = [];
    this._onChange = null;
    this._rowStyle = null;
    this._cellOverrides = null;
    this._rowState = null;
    this._deletedRows = null;
    this._originalKeys = null;
    this._onProgress = null;
    this._onSave = null;
    this._onBeforeEdit = null;
    this._permissions = null;
    this._readonlyStyle = null;
  }

  /**
   * グリッドの Canvas 要素にフォーカスを移動します。
   */
  focus() { this.canvas.focus(); }

  /**
   * クリックされたスクリーン座標から、セルの位置情報とヘッダーかどうかの判定結果を返す。
   * @param {number} clientX - ブラウザ上のX座標。
   * @param {number} clientY - ブラウザ上のY座標。
   * @returns {Object|null} セルの位置情報。
   */
  hitTest(clientX, clientY) {
    if (this._isDestroyed) return null;
    const hit = this._hitTest(clientX, clientY);
    if (!hit) return null;
    switch (hit.area) {
      case 'cell':
        return { row: hit.row, col: hit.col, isHeader: false, isRowHeader: false };
      case 'colHeader':
      case 'colResize':
        return { row: -1, col: hit.col, isHeader: true, isRowHeader: false };
      case 'rowHeader':
        return { row: hit.row, col: -1, isHeader: false, isRowHeader: true };
      case 'corner':
        return { row: -1, col: -1, isHeader: true, isRowHeader: true };
      case 'filterCell':
      case 'filterCorner':
        return {
          row: -1,
          col: hit.col ?? -1,
          isHeader: true,
          isRowHeader: hit.col == null,
        };
      case 'fillHandle':
        return { row: -1, col: -1, isHeader: false, isRowHeader: false };
      default:
        return null;
    }
  }

  // Invoke the configured onSave handler with a structured payload.
  // Returns whatever onSave returns, or null when skipped (delta mode, no changes).
  // Throws if no handler is configured, a save is in progress, or a chunked op is active.
  // On success, markClean() is called automatically unless autoMarkClean=false.
  /**
   * 設定された save コールバックを呼び出して、現在の変更状態（または全件）を保存します。
   * 保存成功時、autoMarkClean=true であれば自動的に markClean() が実行されます。
   * @param {Object} [opts={}] - 保存時オプション。
   * @param {string} [opts.mode] - 保存モードの上書き ('delta' | 'full')。
   * @param {boolean} [opts.force=false] - 変更差分がない場合でも強制的にセーブを実行するかどうか。
   * @returns {Promise<*>} save コールバックの実行結果、または差分なしでスキップされた場合は null。
   */
  async save(opts = {}) {
    if (!this._onSave) {
      throw new Error('CanvasSheet: options.onSave is not configured');
    }
    if (this._chunkedOp) {
      throw new Error('CanvasSheet: cannot save while a chunked operation is running');
    }
    if (this._saving) {
      throw new Error('CanvasSheet: a save is already in progress');
    }
    const mode = opts.mode || this._saveMode;
    if (mode !== 'full' && mode !== 'delta') {
      throw new Error(`CanvasSheet: invalid mode "${mode}"`);
    }
    const force = opts.force === true;
    if (mode === 'delta' && !force && !this.hasChanges()) {
      return null; // nothing to save
    }
    const payload = mode === 'full'
      ? { mode: 'full', data: this.getData() }
      : { mode: 'delta', changes: this.getChanges() };

    this._saving = true;
    try {
      const result = await this._onSave(payload, { sheet: this });
      if (this._autoMarkClean && result !== false) this.markClean();
      return result;
    } finally {
      this._saving = false;
      this._scheduleRender();
    }
  }

  // ===== Build / theming =====

  _build() {
    this.container.innerHTML = '';
    this.container.classList.add('cs-root');
    this._applyThemeClass();

    this.scroller = document.createElement('div');
    this.scroller.className = 'cs-scroller';

    this.canvasHost = document.createElement('div');
    this.canvasHost.className = 'cs-canvas-host';

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'cs-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.style.willChange = 'transform';

    this.canvasHost.appendChild(this.canvas);
    this.scroller.appendChild(this.canvasHost);
    this.container.appendChild(this.scroller);

    // A11y live element for screen readers
    this._a11yEl = document.createElement('div');
    this._a11yEl.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;';
    this._a11yEl.setAttribute('aria-live', 'assertive');
    this.container.appendChild(this._a11yEl);

    // alpha:false enables faster compositing; willReadFrequently stays false for GPU path
    this.ctx = this.canvas.getContext('2d', { alpha: false, willReadFrequently: false });

    this._attachEvents();
  }

  _applyThemeClass() {
    // Remove any existing cs-theme-* class (not just the known few) so adding
    // new built-in themes or user themes never leaves stale variables behind.
    for (const cls of [...this.container.classList]) {
      if (cls.startsWith('cs-theme-')) this.container.classList.remove(cls);
    }
    this.container.classList.add(`cs-theme-${this._theme}`);
  }

  _readThemeSizes() {
    const cs = getComputedStyle(this.container);
    const num = (v, fallback) => {
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : fallback;
    };
    this._rowHeight = num(cs.getPropertyValue('--cs-row-height'), 24);
    this._baseRowHeight = this._rowHeight;
    this._headerHeight = num(cs.getPropertyValue('--cs-header-height'), 28);
    this._rowHeaderWidth = num(cs.getPropertyValue('--cs-row-header-width'), 50);
    this._cellFont = cs.getPropertyValue('--cs-cell-font').trim() || '12px sans-serif';
    this._headerFont = cs.getPropertyValue('--cs-header-font').trim() || 'bold 12px sans-serif';

    this._colors = {
      bg: cs.getPropertyValue('--cs-bg').trim() || '#fff',
      cellBg: cs.getPropertyValue('--cs-cell-bg').trim() || '#fff',
      cellText: cs.getPropertyValue('--cs-cell-text').trim() || '#000',
      gridLine: cs.getPropertyValue('--cs-grid-line').trim() || '#ddd',
      gridLineStrong: cs.getPropertyValue('--cs-grid-line-strong').trim() || '#999',
      headerBg: cs.getPropertyValue('--cs-header-bg').trim() || '#f3f3f3',
      headerBgHover: cs.getPropertyValue('--cs-header-bg-hover').trim() || '#e8e8e8',
      headerBgActive: cs.getPropertyValue('--cs-header-bg-active').trim() || '#d9ebf9',
      headerText: cs.getPropertyValue('--cs-header-text').trim() || '#333',
      headerActiveText: cs.getPropertyValue('--cs-header-active-text').trim() || '#1f5582',
      selectionBg: cs.getPropertyValue('--cs-selection-bg').trim() || 'rgba(33,115,199,0.12)',
      selectionBorder: cs.getPropertyValue('--cs-selection-border').trim() || '#2173c7',
      fillHandle: cs.getPropertyValue('--cs-selection-fill-handle').trim() || '#2173c7',
    };

    // Pre-build font variants to avoid string ops in render
    const base = this._cellFont.replace(/^\s*(normal|bold|italic|oblique|\d+)\s+/i, '');
    this._fontVariants = {
      normal: this._cellFont,
      bold: 'bold ' + base,
      italic: 'italic ' + base,
      boldItalic: 'bold italic ' + base,
    };
  }

  // ===== Events =====

  _attachEvents() {
    this._onScrollerScroll = () => {
      if (this._isDestroyed) return;
      this._scrollLeft = this.scroller.scrollLeft;
      this._scrollTop = this.scroller.scrollTop;
      if (this._edit) this._positionEditor();
      this._scheduleRender(false);
    };
    this.scroller.addEventListener('scroll', this._onScrollerScroll, { passive: true });

    this._onResize = () => {
      if (this._isDestroyed) return;
      if (this._roQueued) return;
      this._roQueued = true;
      this._roRafId = requestAnimationFrame(() => {
        this._roQueued = false;
        if (this._isDestroyed) return;
        this._updateSizes();
        this._scheduleRender();
      });
    };
    this._ro = new ResizeObserver(this._onResize);
    this._ro.observe(this.container);

    this._onCanvasMouseDown = (e) => this._onMouseDown(e);
    this._onCanvasClick = (e) => this._onClick(e);
    this._onCanvasMouseLeave = () => {
      if (this._isDestroyed) return;
      this.canvas.style.cursor = 'default';
      this.canvas.title = '';
      if (this._hover.col !== -1) {
        this._hover.col = -1;
        this._scheduleRender();
      }
    };
    this._onCanvasDblClick = (e) => this._onDblClick(e);
    this._onCanvasContextMenu = (e) => this._onContextMenu(e);
    this._onCanvasKeyDown = (e) => this._onKeyDown(e);

    this.canvas.addEventListener('mousedown', this._onCanvasMouseDown);
    this.canvas.addEventListener('click', this._onCanvasClick);
    this.canvas.addEventListener('mouseleave', this._onCanvasMouseLeave);
    this.canvas.addEventListener('dblclick', this._onCanvasDblClick);
    this.canvas.addEventListener('contextmenu', this._onCanvasContextMenu);
    this.canvas.addEventListener('keydown', this._onCanvasKeyDown);

    this._onDocumentCopy = (e) => {
      if (this._isDestroyed) return;
      if (document.activeElement === this.canvas && this._sel) this._handleCopy(e);
    };
    this._onDocumentCut = (e) => {
      if (this._isDestroyed) return;
      if (document.activeElement === this.canvas && this._sel) this._handleCut(e);
    };
    this._onDocumentPaste = (e) => {
      if (this._isDestroyed) return;
      if (document.activeElement === this.canvas && this._sel) this._handlePaste(e);
    };
    document.addEventListener('copy', this._onDocumentCopy);
    document.addEventListener('cut', this._onDocumentCut);
    document.addEventListener('paste', this._onDocumentPaste);

    // Stable handlers stored on the instance so destroy() can detach them.
    // Canvas/scroller listeners are torn down with container.innerHTML = ''
    // but window/document listeners outlive the DOM and would pin the
    // instance otherwise.
    this._onWindowMouseMove = (e) => this._onMouseMove(e);
    this._onWindowMouseUp = (e) => this._onMouseUp(e);
    this._onDocumentMouseDown = (e) => {
      if (this._isDestroyed) return;
      if (this._ctxMenu && !this._ctxMenu.contains(e.target)) this._hideContextMenu();
    };
    window.addEventListener('mousemove', this._onWindowMouseMove, { passive: true });
    window.addEventListener('mouseup', this._onWindowMouseUp, { passive: true });
    document.addEventListener('mousedown', this._onDocumentMouseDown);
  }

  _getEffectiveFrozenCount() {
    if (this._frozenColumns <= 0) return 0;
    let visibleCount = 0;
    for (let colIdx = 0; colIdx < this._columns.length; colIdx++) {
      const col = this._columns[colIdx];
      if (col.visible !== false) {
        visibleCount++;
        if (visibleCount === this._frozenColumns) {
          return colIdx + 1;
        }
      }
    }
    return this._columns.length;
  }

  static async connectFile(container, options = {}) {
    const sheet = new CanvasSheet(container, options.sheetOptions || {});
    const adapter = new FileAdapter(sheet, options);
    const loaded = await adapter.load();
    if (!loaded) return null;
    return { sheet, adapter };
  }
}

Object.assign(CanvasSheet.prototype, filterDropdownMixin, overlaysMixin, layoutMixin, rendererMixin, dataApiMixin, filterSortMixin, clipboardMixin, editingMixin, eventsMixin, permissionsMixin);
