/** @mixin overlaysMixin */
export const overlaysMixin = {
  /**
   * body 直下のオーバーレイを destroy() 用に登録する。
   * 閉じられた（DOM から切り離された）要素は登録時に取り除くため、
   * モーダルの開閉を繰り返しても集合は開いているものだけに保たれる。
   */
  _trackBodyOverlay(el) {
    for (const prev of this._bodyOverlays) {
      if (!prev.isConnected) this._bodyOverlays.delete(prev);
    }
    this._bodyOverlays.add(el);
  },

  _showContextMenu(x, y, hit) {
    this._hideContextMenu();
    const menu = document.createElement('div');
    menu.className = 'cs-context-menu';
    const items = this._buildContextItems(hit);
    for (const it of items) {
      if (it.sep) {
        const sep = document.createElement('div');
        sep.className = 'cs-context-menu-sep';
        menu.appendChild(sep);
        continue;
      }
      const el = document.createElement('div');
      el.className = 'cs-context-menu-item' + (it.disabled ? ' cs-disabled' : '');
      const label = document.createElement('span');
      label.textContent = it.label;
      el.appendChild(label);
      if (it.shortcut) {
        const sc = document.createElement('span');
        sc.className = 'cs-context-menu-shortcut';
        sc.textContent = it.shortcut;
        el.appendChild(sc);
      }
      el.addEventListener('click', async () => {
        try {
          await it.action?.();
        } catch (err) {
          console.warn('menu action failed:', err);
        }
        this._hideContextMenu();
        this.canvas.focus();
      });
      menu.appendChild(el);
    }
    document.body.appendChild(menu);
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    // Adjust if overflow
    const r = menu.getBoundingClientRect();
    if (r.right > window.innerWidth) menu.style.left = (x - r.width) + 'px';
    if (r.bottom > window.innerHeight) menu.style.top = (y - r.height) + 'px';
    this._ctxMenu = menu;
  },

  _hideContextMenu() {
    if (this._ctxMenu) {
      this._ctxMenu.remove();
      this._ctxMenu = null;
    }
  },

  _buildContextItems(hit) {
    const items = [];
    const hasSel = !!this._sel;
    const canEdit = this._isOperationAllowed('EditCell');
    const canAddRow = this._isOperationAllowed('AddRow');
    const canDeleteRow = this._isOperationAllowed('DeleteRow');
    items.push({ label: 'コピー', shortcut: 'Ctrl+C', disabled: !hasSel, action: () => this._copyViaCommand() });
    items.push({ label: '切り取り', shortcut: 'Ctrl+X', disabled: !hasSel || !canEdit, action: () => this._cutViaCommand() });
    items.push({ label: '挿入して貼り付け', disabled: !hasSel || !canAddRow, action: () => this._pasteInsertViaCommand() });
    items.push({ label: '貼り付け', shortcut: 'Ctrl+V', disabled: !hasSel || !canEdit, action: () => this._pasteViaCommand() });
    items.push({ sep: true });
    items.push({ label: '内容をクリア', shortcut: 'Delete', disabled: !hasSel || !canEdit, action: () => this._clearSelection() });
    items.push({ sep: true });
    if (hit.area === 'rowHeader' || hit.area === 'cell') {
      const n = hasSel ? this._normalizedSel() : null;
      items.push({
        label: '行を上に挿入',
        disabled: !canAddRow,
        action: () => this._insertRowAt(n ? n.r0 : 0, n ? (n.r1 - n.r0 + 1) : 1),
      });
      items.push({
        label: '行を下に挿入',
        disabled: !canAddRow,
        action: () => this._insertRowAt(n ? n.r1 + 1 : this._rowOrder.length, n ? (n.r1 - n.r0 + 1) : 1),
      });
      items.push({
        label: '選択行を削除',
        disabled: !hasSel || !canDeleteRow,
        action: () => this._deleteSelectedRows(),
      });
    }
    if (hit.area === 'colHeader') {
      items.push({
        label: 'この列で昇順ソート',
        action: () => { this._sort = [{ col: hit.col, dir: 'asc' }]; this._applySort(); this._scheduleRender(); },
      });
      items.push({
        label: 'この列で降順ソート',
        action: () => { this._sort = [{ col: hit.col, dir: 'desc' }]; this._applySort(); this._scheduleRender(); },
      });
      items.push({
        label: 'すべての並べ替えを解除',
        disabled: !this._sort || this._sort.length === 0,
        action: () => { this._sort = null; this._applySort(); this._scheduleRender(); },
      });
      items.push({ sep: true });
      items.push({
        label: '列幅を自動調整',
        action: () => this._autoFitColumn(hit.col),
      });
    }
    return items;
  },
  openRowEditModal(viewRow, isNavigating = false) {
    if (viewRow < 0 || viewRow >= this._displayRowCount()) return;
    if (this._permissionsActive && viewRow < this._rowOrder.length
        && !this._isRowEditable(viewRow)) return;

    // Unsaved warning dialog trigger
    if (!isNavigating && this.hasChanges() && this._cleanSnapshot) {
      if (document.querySelector('.cs-warn-modal-overlay')) return;

      const overlay = document.createElement('div');
      overlay.className = 'cs-warn-modal-overlay';
      overlay.tabIndex = -1;
      // destroy() から確実に除去できるよう参照を保持する（body 直下に append されるため）
      this._trackBodyOverlay(overlay);

      const modal = document.createElement('div');
      modal.className = 'cs-warn-modal';
      
      const title = document.createElement('div');
      title.className = 'cs-warn-title';
      title.textContent = '未保存の変更があります';
      modal.appendChild(title);

      const text = document.createElement('div');
      text.className = 'cs-warn-text';
      text.innerHTML = '他の行を編集する前に、現在の未保存の変更をどうしますか？<br>「変更を破棄して進む」を選ぶと、保存していない変更はすべて失われます。';
      modal.appendChild(text);

      const footer = document.createElement('div');
      footer.className = 'cs-warn-footer';

      const btnCancel = document.createElement('button');
      btnCancel.className = 'cs-modal-btn cs-warn-btn-cancel';
      btnCancel.textContent = 'キャンセル';
      btnCancel.addEventListener('click', () => {
        overlay.remove();
        this.canvas.focus();
      });
      footer.appendChild(btnCancel);

      const btnDiscard = document.createElement('button');
      btnDiscard.className = 'cs-modal-btn cs-warn-btn-discard';
      btnDiscard.textContent = '変更を破棄して進む';
      btnDiscard.addEventListener('click', () => {
        overlay.remove();
        this.discardChanges();
        this.openRowEditModal(viewRow);
      });
      footer.appendChild(btnDiscard);

      const btnSave = document.createElement('button');
      btnSave.className = 'cs-modal-btn cs-modal-btn-save cs-warn-btn-save';
      btnSave.textContent = '保存して進む';
      btnSave.addEventListener('click', async () => {
        btnSave.disabled = true;
        btnDiscard.disabled = true;
        btnCancel.disabled = true;
        btnSave.textContent = '保存中...';
        try {
          await this.save();
          overlay.remove();
          this.openRowEditModal(viewRow);
        } catch (err) {
          btnSave.disabled = false;
          btnDiscard.disabled = false;
          btnCancel.disabled = false;
          btnSave.textContent = '保存して進む';
          alert(`保存に失敗しました。\n[ERR-CODE] ${err.message}`);
        }
      });
      footer.appendChild(btnSave);

      modal.appendChild(footer);
      overlay.appendChild(modal);

      // Escape = cancel (unless a save is in flight)
      overlay.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !e.isComposing && !btnCancel.disabled) {
          e.preventDefault();
          e.stopPropagation();
          overlay.remove();
          this.canvas.focus();
        }
      });

      document.body.appendChild(overlay);
      btnCancel.focus();
      return;
    }

    this._commitEdit();

    // Materialize the phantom row if editing past the data
    if (viewRow >= this._rowOrder.length) {
      const needed = viewRow + 1 - this._rowOrder.length;
      this._insertRowAt(this._rowOrder.length, needed);
      this._sel = { anchor: { r: viewRow, c: 0 }, focus: { r: viewRow, c: this._columns.length - 1 }, type: 'row' };
    }

    if (document.querySelector('.cs-modal-overlay')) {
      document.querySelector('.cs-modal-overlay').remove();
    }

    const overlay = document.createElement('div');
    overlay.className = 'cs-modal-overlay';
    overlay.tabIndex = -1;
    // destroy() から確実に除去できるよう参照を保持する（body 直下に append されるため）
    this._trackBodyOverlay(overlay);
    // Escape = close without applying the form (existing grid edits are kept)
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        overlay.remove();
        this.canvas.focus();
      }
    });

    const modal = document.createElement('div');
    modal.className = 'cs-modal';

    const header = document.createElement('div');
    header.className = 'cs-modal-header';

    const title = document.createElement('span');
    title.className = 'cs-modal-title';
    title.textContent = `行の編集 (${viewRow + 1}行目 / 全${this._rowOrder.length}行)`;
    header.appendChild(title);

    modal.appendChild(header);

    const body = document.createElement('div');
    body.className = 'cs-modal-body';

    const form = document.createElement('form');
    form.className = 'cs-modal-form';
    form.addEventListener('submit', (e) => e.preventDefault());

    const dataIdx = this._rowOrder[viewRow];
    const rowData = this._data[dataIdx];
    const inputsMap = new Map();

    for (let c = 0; c < this._columns.length; c++) {
      const col = this._columns[c];
      const cellState = this._permissionsActive ? this._getPermissionState(viewRow, c) : 'write';
      if (cellState === 'hidden') continue;
      const row = document.createElement('div');
      row.className = 'cs-modal-row';

      const label = document.createElement('label');
      label.textContent = col.header ?? col.field ?? '';
      row.appendChild(label);

      const input = document.createElement('input');
      input.name = col.field;
      
      if (col.type === 'date') {
        input.type = 'date';
        const dateVal = rowData[col.field];
        if (dateVal instanceof Date) {
          input.value = dateVal.toISOString().split('T')[0];
        } else if (dateVal) {
          const d = new Date(dateVal);
          input.value = isNaN(d.getTime()) ? dateVal : d.toISOString().split('T')[0];
        } else {
          input.value = '';
        }
      } else {
        input.type = 'text';
        const val = rowData[col.field];
        input.value = (val === undefined || val === null) ? '' : this._formatValue(val, col);
      }

      if (this._isPkField(col.field)) {
        input.disabled = true;
      }
      if (this._permissionsActive && !this._isCellEditable(viewRow, c)) {
        input.disabled = true;
        input.title = this._readonlyStyle?.tooltip || this._readonlyStyle?.message || '';
      }

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
        }
      });

      row.appendChild(input);
      form.appendChild(row);
      inputsMap.set(col.field, input);
    }

    body.appendChild(form);
    modal.appendChild(body);

    const footer = document.createElement('div');
    footer.className = 'cs-modal-footer';

    const nav = document.createElement('div');
    nav.className = 'cs-modal-nav';

    const btnPrev = document.createElement('button');
    btnPrev.className = 'cs-modal-btn cs-modal-btn-prev';
    btnPrev.textContent = '前へ';
    btnPrev.disabled = viewRow === 0;
    btnPrev.addEventListener('click', () => {
      this._saveModalChanges(viewRow, inputsMap);
      overlay.remove();
      this.openRowEditModal(viewRow - 1, true);
    });
    nav.appendChild(btnPrev);

    const btnNext = document.createElement('button');
    btnNext.className = 'cs-modal-btn cs-modal-btn-next';
    btnNext.textContent = '次へ';
    btnNext.disabled = viewRow === this._rowOrder.length - 1;
    btnNext.addEventListener('click', () => {
      this._saveModalChanges(viewRow, inputsMap);
      overlay.remove();
      this.openRowEditModal(viewRow + 1, true);
    });
    nav.appendChild(btnNext);

    footer.appendChild(nav);

    const actions = document.createElement('div');
    actions.className = 'cs-modal-actions';

    const btnCancel = document.createElement('button');
    btnCancel.className = 'cs-modal-btn cs-modal-btn-cancel';
    btnCancel.textContent = 'キャンセル';
    btnCancel.addEventListener('click', () => {
      overlay.remove();
      this.canvas.focus();
    });
    actions.appendChild(btnCancel);

    const btnSave = document.createElement('button');
    btnSave.className = 'cs-modal-btn cs-modal-btn-save';
    btnSave.textContent = '保存';
    btnSave.addEventListener('click', async () => {
      btnSave.disabled = true;
      btnCancel.disabled = true;
      btnPrev.disabled = true;
      btnNext.disabled = true;
      btnSave.textContent = '保存中...';

      try {
        this._saveModalChanges(viewRow, inputsMap);
        overlay.remove();
        this.canvas.focus();
        this._scheduleRender();
      } catch (err) {
        btnSave.disabled = false;
        btnCancel.disabled = false;
        btnPrev.disabled = viewRow === 0;
        btnNext.disabled = viewRow === this._rowOrder.length - 1;
        btnSave.textContent = '保存';
        alert(`保存に失敗しました。\n[ERR-CODE] ${err.message}`);
      }
    });
    actions.appendChild(btnSave);

    footer.appendChild(actions);
    modal.appendChild(footer);

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const firstInput = [...form.querySelectorAll('input')].find(i => !i.disabled);
    if (firstInput) firstInput.focus();
    else overlay.focus();
  },

  _saveModalChanges(viewRow, inputsMap) {
    const dataIdx = this._rowOrder[viewRow];
    const changes = [];
    for (const col of this._columns) {
      const input = inputsMap.get(col.field);
      if (!input || input.disabled) continue;

      const raw = input.value;
      const oldVal = this._data[dataIdx][col.field];
      const newVal = this._parseInputValue(raw, col);

      if (!this._valuesEqual(oldVal, newVal)) {
        if (this._permissionsActive && !this._isCellEditable(viewRow, this._columns.indexOf(col))) continue;
        if (typeof this._confirmBeforeEdit === 'function'
            && !this._confirmBeforeEdit(this._getEditInfo(viewRow, this._columns.indexOf(col)))) continue;
        changes.push({ dataIdx, field: col.field, oldVal, newVal });
      }
    }
    if (changes.length > 0) {
      this._execEdit(changes);
    }
  }
};
