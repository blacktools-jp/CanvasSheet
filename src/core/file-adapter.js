/**
 * CanvasSheet FileAdapter - ローカルファイル (CSV/Excel) DB化モジュール
 */

/**
 * CSV テキストを解析して columns と data を生成します。
 * @param {string} csvText - 入力 CSV 文字列
 * @returns {{ columns: Object[], data: Object[] }}
 */
export function parseCSVText(csvText) {
  if (!csvText || typeof csvText !== 'string') {
    return { columns: [], data: [] };
  }
  // Strip UTF-8 BOM if present
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length === 0) return { columns: [], data: [] };

  // Parse simple CSV line handling quotes
  const parseLine = (line) => {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += char;
      }
    }
    result.push(cur.trim());
    return result;
  };

  const headers = parseLine(lines[0]);
  const columns = headers.map((h, i) => ({
    field: h || `col_${i}`,
    header: h || `列 ${i + 1}`,
    primaryKey: i === 0
  }));

  const data = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseLine(lines[i]);
    const row = {};
    headers.forEach((h, colIdx) => {
      const field = h || `col_${colIdx}`;
      row[field] = values[colIdx] ?? '';
    });
    data.push(row);
  }

  return { columns, data };
}

/**
 * オブジェクト配列から RFC 4180 / CWE-1236 準拠の CSV 文字列を生成します。
 * @param {Object[]} data - 行データ
 * @param {Object[]} columns - 列定義
 * @returns {string}
 */
export function generateCSVText(data, columns) {
  if (!data || !Array.isArray(data)) return '';
  const cols = columns && columns.length > 0 ? columns : Object.keys(data[0] || {}).map(f => ({ field: f }));

  const sanitize = (val) => {
    if (val == null) return '';
    let str = String(val);
    // CWE-1236: CSV Formula Injection Prevention
    if (/^[=+\-@\t\r]/.test(str) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\r\n]/.test(str)) {
      str = `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headerRow = cols.map(c => sanitize(c.header || c.field)).join(',');
  const rows = data.map(row => cols.map(c => sanitize(row[c.field])).join(','));

  return [headerRow, ...rows].join('\r\n');
}

/**
 * ローカルファイルアクセスおよび上書き保存を管理する FileAdapter クラス
 */
export class FileAdapter {
  constructor(sheet, options = {}) {
    this.sheet = sheet;
    this.options = options;
    this.fileHandle = options.fileHandle || null;
    this.fileInfo = options.fileInfo || null;
    this._autoSaveTimer = null;
    this._saveHandler = options.saveHandler || null;
    this.autoSave = options.autoSave === true;
    this.autoSaveDebounceMs = options.autoSaveDebounceMs || 300;

    if (this.sheet && typeof this.sheet._onChange === 'function') {
      const origOnChange = this.sheet._onChange;
      this.sheet._onChange = (data) => {
        origOnChange(data);
        if (this.autoSave) this.triggerAutoSave();
      };
    } else if (this.sheet) {
      this.sheet._onChange = () => {
        if (this.autoSave) this.triggerAutoSave();
      };
    }
  }

  enableAutoSave(debounceMs) {
    this.autoSave = true;
    if (debounceMs) this.autoSaveDebounceMs = debounceMs;
  }

  disableAutoSave() {
    this.autoSave = false;
    if (this._autoSaveTimer) {
      clearTimeout(this._autoSaveTimer);
      this._autoSaveTimer = null;
    }
  }

  triggerAutoSave() {
    if (!this.autoSave) return;
    if (this._autoSaveTimer) clearTimeout(this._autoSaveTimer);
    this._autoSaveTimer = setTimeout(() => {
      this._autoSaveTimer = null;
      this.save().catch(err => {
        if (typeof this.options.onSaveError === 'function') {
          this.options.onSaveError(err);
        }
      });
    }, this.autoSaveDebounceMs);
  }

  async load() {
    if (typeof window === 'undefined' || !window.showOpenFilePicker) {
      throw new Error('[ERR-FILE-01] お使いのブラウザは File System Access API に未対応です。ダウンロード方式を使用してください。');
    }

    try {
      const [handle] = await window.showOpenFilePicker({
        types: [
          {
            description: 'Data Files',
            accept: {
              'text/csv': ['.csv'],
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx']
            }
          }
        ]
      });

      this.fileHandle = handle;
      const file = await handle.getFile();
      this.fileInfo = {
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
        type: file.name.endsWith('.xlsx') ? 'xlsx' : 'csv'
      };

      if (this.fileInfo.type === 'xlsx') {
        if (typeof window === 'undefined' || !window.XLSX) {
          const confirmCdn = confirm(
            '[ERR-XLSX-01] Excel (.xlsx) の読み込みに必要な SheetJS ライブラリが見つかりません。\n\nCDN から自動的にライブラリを読み込みますか？'
          );
          if (confirmCdn) {
            await this._loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
          } else {
            throw new Error('[ERR-XLSX-01] SheetJS ライブラリが読み込まれていないため .xlsx 処理を中断しました。');
          }
        }

        const buffer = await file.arrayBuffer();
        const workbook = window.XLSX.read(buffer, { type: 'array' });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const jsonData = window.XLSX.utils.sheet_to_json(firstSheet);
        if (this.sheet) this.sheet.setData(jsonData);
      } else {
        const text = await file.text();
        const { columns, data } = parseCSVText(text);
        if (this.sheet) {
          this.sheet.setColumns(columns);
          this.sheet.setData(data);
        }
      }

      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      throw err;
    }
  }

  async save() {
    if (this._saveHandler) {
      await this._saveHandler();
      if (this.sheet && typeof this.sheet.markClean === 'function') {
        this.sheet.markClean();
      }
      return true;
    }

    if (!this.fileHandle) {
      throw new Error('[ERR-FILE-02] 開かれているローカルファイルがありません。');
    }

    try {
      const data = this.sheet ? this.sheet.getData() : [];
      const cols = this.sheet ? this.sheet._columns : [];
      const csvText = generateCSVText(data, cols);

      const writable = await this.fileHandle.createWritable();
      await writable.write('\uFEFF' + csvText);
      await writable.close();

      if (this.sheet && typeof this.sheet.markClean === 'function') {
        this.sheet.markClean();
      }
      if (typeof this.options.onSaveSuccess === 'function') {
        this.options.onSaveSuccess(this.fileInfo);
      }
      return true;
    } catch (err) {
      if (typeof this.options.onSaveError === 'function') {
        this.options.onSaveError(err);
      }
      throw err;
    }
  }

  hasFile() { return !!this.fileHandle; }
  getFileInfo() { return this.fileInfo ? { ...this.fileInfo } : null; }

  _loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed to load script: ${src}`));
      document.head.appendChild(script);
    });
  }
}
