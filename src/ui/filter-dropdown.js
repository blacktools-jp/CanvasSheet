/** @mixin filterDropdownMixin */
export const filterDropdownMixin = {
  _filterChipLabel(colIdx) {
    const spec = this._filters.get(colIdx);
    if (!spec) return '(すべて)';
    if (spec.predicate) return '(条件)';
    if (spec.condition) return this._conditionChipLabel(spec.condition);
    const n = spec.values?.size ?? 0;
    // n=0 means "no values allowed" → all rows hidden. Make that explicit so
    // users don't mistake it for "filter not configured".
    return n === 0 ? '(全行非表示)' : `${n} 件選択`;
  },

  _conditionChipLabel(cond) {
    const { type, value, value2 } = cond;
    const opLabels = {
      'text-contains': '含む', 'text-starts': '始まる', 'text-ends': '終わる', 'text-equals': '=',
      'num-eq': '=', 'num-neq': '≠', 'num-lt': '<', 'num-lte': '≤', 'num-gt': '>', 'num-gte': '≥',
      'num-between': '範囲', 'date-today': '今日', 'date-this-week': '今週',
      'date-past-n': '過去N日', 'date-range': '範囲',
    };
    const op = opLabels[type] ?? type;
    if (type === 'date-today' || type === 'date-this-week') return `(${op})`;
    if (type === 'date-past-n') return `(過去${value ?? '?'}日)`;
    if (type === 'date-range') {
      if (value && value2) return op + ': ' + value + '〜' + value2;
      if (value) return op + ': ' + value + '〜';
      if (value2) return op + ': 〜' + value2;
      return '(' + op + ')';
    }
    if (value != null && value !== '') {
      if (value2 != null && value2 !== '') return op + ': ' + value + '〜' + value2;
      return op + ': ' + value;
    }
    return '(' + op + ')';
  },

  // ===== Filter dropdown UI =====

  _openFilterDropdown(colIdx) {
    if (this._filterDropdown) this._closeFilterDropdown();
    const col = this._columns[colIdx];
    if (!col) return;

    // Position: under the filter cell of this column, anchored to canvas client rect.
    const rect = this.canvas.getBoundingClientRect();
    const x = rect.left + this._colX(colIdx) - this._scrollLeft;
    const y = rect.top + this._topFixedHeight();
    const colW = this._colWidth(colIdx);
    // Follow the column width but keep the dropdown a usable popup size
    const width = Math.max(240, Math.min(colW, 400));
    const colType = this._colType(colIdx);

    const unique = this.getUniqueValues(colIdx);
    const spec = this._filters.get(colIdx);

    // Start on condition tab if the current filter is a condition spec.
    let activeTab = (spec && spec.condition) ? 'cond' : 'values';

    // --- Values tab state ---
    const selected = new Set();
    if (spec && spec.values) {
      for (const k of spec.values) selected.add(k);
    } else {
      for (const u of unique) selected.add(u.key);
    }

    // --- Condition tab state ---
    const defaultCondType = colType === 'number' ? 'num-eq' : colType === 'date' ? 'date-today' : 'text-contains';
    const condState = spec?.condition
      ? { type: spec.condition.type, value: String(spec.condition.value ?? ''), value2: String(spec.condition.value2 ?? '') }
      : { type: defaultCondType, value: '', value2: '' };

    // ===== Build root =====
    const root = document.createElement('div');
    root.className = 'cs-filter-dropdown cs-theme-' + this._theme;
    root.style.left = Math.round(x) + 'px';
    root.style.top = Math.round(y) + 'px';
    root.style.width = width + 'px';

    // ===== Tab bar =====
    const tabBar = document.createElement('div');
    tabBar.className = 'cs-fd-tabs';
    const tabValues = document.createElement('button');
    tabValues.type = 'button';
    tabValues.className = 'cs-fd-tab';
    tabValues.textContent = '値で絞込';
    const tabCond = document.createElement('button');
    tabCond.type = 'button';
    tabCond.className = 'cs-fd-tab';
    tabCond.textContent = '条件で絞込';
    tabBar.appendChild(tabValues);
    tabBar.appendChild(tabCond);
    root.appendChild(tabBar);

    // ===== Panel: Values =====
    const panelValues = document.createElement('div');
    panelValues.className = 'cs-fd-panel';

    const searchWrap = document.createElement('div');
    searchWrap.className = 'cs-fd-search';
    const search = document.createElement('input');
    search.type = 'text';
    search.placeholder = '値で検索...';
    search.className = 'cs-fd-search-input';
    searchWrap.appendChild(search);
    panelValues.appendChild(searchWrap);

    const allRow = document.createElement('label');
    allRow.className = 'cs-fd-item cs-fd-all';
    const allChk = document.createElement('input');
    allChk.type = 'checkbox';
    const allLabel = document.createElement('span');
    allLabel.textContent = '(すべて選択)';
    allLabel.className = 'cs-fd-item-text';
    allRow.appendChild(allChk);
    allRow.appendChild(allLabel);
    panelValues.appendChild(allRow);

    const list = document.createElement('div');
    list.className = 'cs-fd-list';
    panelValues.appendChild(list);

    const footerV = document.createElement('div');
    footerV.className = 'cs-fd-footer';
    const btnVClear = document.createElement('button');
    btnVClear.textContent = 'クリア';
    btnVClear.className = 'cs-fd-btn';
    const btnVCancel = document.createElement('button');
    btnVCancel.textContent = 'キャンセル';
    btnVCancel.className = 'cs-fd-btn';
    const btnVApply = document.createElement('button');
    btnVApply.textContent = '適用';
    btnVApply.className = 'cs-fd-btn cs-fd-apply';
    footerV.appendChild(btnVClear);
    footerV.appendChild(btnVCancel);
    footerV.appendChild(btnVApply);
    panelValues.appendChild(footerV);
    root.appendChild(panelValues);

    // ===== Panel: Condition =====
    const panelCond = document.createElement('div');
    panelCond.className = 'cs-fd-panel';

    const condForm = document.createElement('div');
    condForm.className = 'cs-fd-cond-form';

    const opSelect = document.createElement('select');
    opSelect.className = 'cs-fd-cond-op';
    const condOptions = colType === 'number'
      ? [
          { value: 'num-eq',      label: '等しい (=)' },
          { value: 'num-neq',     label: '等しくない (≠)' },
          { value: 'num-lt',      label: 'より小さい (<)' },
          { value: 'num-lte',     label: '以下 (≤)' },
          { value: 'num-gt',      label: 'より大きい (>)' },
          { value: 'num-gte',     label: '以上 (≥)' },
          { value: 'num-between', label: '範囲 (between)' },
        ]
      : colType === 'date'
      ? [
          { value: 'date-today',     label: '今日' },
          { value: 'date-this-week', label: '今週' },
          { value: 'date-past-n',    label: '過去N日' },
          { value: 'date-range',     label: '範囲指定' },
        ]
      : [
          { value: 'text-contains', label: '含む' },
          { value: 'text-starts',   label: 'で始まる' },
          { value: 'text-ends',     label: 'で終わる' },
          { value: 'text-equals',   label: '等しい' },
        ];
    for (const opt of condOptions) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      opSelect.appendChild(o);
    }
    opSelect.value = condState.type;
    condForm.appendChild(opSelect);

    const val1Wrap = document.createElement('div');
    val1Wrap.className = 'cs-fd-cond-val-wrap';
    const val1 = document.createElement('input');
    val1.className = 'cs-fd-cond-val';
    val1.value = condState.value;
    val1Wrap.appendChild(val1);
    condForm.appendChild(val1Wrap);

    const val2Wrap = document.createElement('div');
    val2Wrap.className = 'cs-fd-cond-val-wrap';
    const val2Sep = document.createElement('span');
    val2Sep.className = 'cs-fd-cond-sep';
    val2Sep.textContent = '〜';
    const val2 = document.createElement('input');
    val2.className = 'cs-fd-cond-val';
    val2.value = condState.value2;
    val2Wrap.appendChild(val2Sep);
    val2Wrap.appendChild(val2);
    condForm.appendChild(val2Wrap);
    panelCond.appendChild(condForm);

    const footerC = document.createElement('div');
    footerC.className = 'cs-fd-footer';
    const btnCClear = document.createElement('button');
    btnCClear.textContent = 'クリア';
    btnCClear.className = 'cs-fd-btn';
    const btnCCancel = document.createElement('button');
    btnCCancel.textContent = 'キャンセル';
    btnCCancel.className = 'cs-fd-btn';
    const btnCApply = document.createElement('button');
    btnCApply.textContent = '適用';
    btnCApply.className = 'cs-fd-btn cs-fd-apply';
    footerC.appendChild(btnCClear);
    footerC.appendChild(btnCCancel);
    footerC.appendChild(btnCApply);
    panelCond.appendChild(footerC);
    root.appendChild(panelCond);

    // ===== Tab switching =====
    const updateCondInputs = () => {
      const ct = opSelect.value;
      const needsVal1 = ct !== 'date-today' && ct !== 'date-this-week';
      const needsVal2 = ct === 'num-between' || ct === 'date-range';
      val1Wrap.style.display = needsVal1 ? '' : 'none';
      val2Wrap.style.display = needsVal2 ? '' : 'none';
      if (ct === 'date-past-n') {
        val1.type = 'number'; val1.min = '1'; val1.placeholder = '日数 (例: 7)';
      } else {
        val1.removeAttribute('min');
        if (ct === 'date-range') {
          val1.type = 'date'; val1.placeholder = '開始日';
          val2.type = 'date'; val2.placeholder = '終了日';
        } else if (colType === 'number') {
          val1.type = 'number'; val1.placeholder = '数値を入力...';
          val2.type = 'number'; val2.placeholder = '数値を入力...';
        } else {
          val1.type = 'text'; val1.placeholder = '値を入力...';
        }
      }
    };

    const switchTab = (tab) => {
      activeTab = tab;
      tabValues.classList.toggle('cs-fd-tab-active', tab === 'values');
      tabCond.classList.toggle('cs-fd-tab-active', tab === 'cond');
      panelValues.style.display = tab === 'values' ? '' : 'none';
      panelCond.style.display = tab === 'cond' ? '' : 'none';
      if (tab === 'cond') updateCondInputs();
    };

    tabValues.addEventListener('click', () => { switchTab('values'); setTimeout(() => search.focus(), 0); });
    tabCond.addEventListener('click', () => { switchTab('cond'); setTimeout(() => val1.focus(), 0); });
    opSelect.addEventListener('change', updateCondInputs);

    // ===== Values panel logic =====
    const MAX_DISPLAY_ITEMS = 250;
    const itemEls = []; // { key, chk }
    const renderItems = (filter) => {
      list.innerHTML = '';
      itemEls.length = 0;
      const q = filter ? filter.toLowerCase() : '';
      let renderedCount = 0;
      let totalMatchCount = 0;
      for (const u of unique) {
        const display = (u.value == null || u.value === '')
          ? '(空白)'
          : this._formatValue(u.value, col);
        if (q && !display.toLowerCase().includes(q)) continue;
        totalMatchCount++;

        if (renderedCount < MAX_DISPLAY_ITEMS) {
          const row = document.createElement('label');
          row.className = 'cs-fd-item';
          const chk = document.createElement('input');
          chk.type = 'checkbox';
          chk.checked = selected.has(u.key);
          const txt = document.createElement('span');
          txt.textContent = display;
          txt.className = 'cs-fd-item-text';
          row.appendChild(chk);
          row.appendChild(txt);
          list.appendChild(row);
          chk.addEventListener('change', () => {
            if (chk.checked) selected.add(u.key);
            else selected.delete(u.key);
            syncAllChk();
          });
          itemEls.push({ key: u.key, chk });
          renderedCount++;
        }
      }

      if (totalMatchCount > MAX_DISPLAY_ITEMS) {
        const info = document.createElement('div');
        info.style.cssText = 'padding: 6px 12px; font-size: 11px; color: #6b7280; font-style: italic; text-align: center; border-top: 1px solid #f3f4f6;';
        info.textContent = `他 ${totalMatchCount - MAX_DISPLAY_ITEMS} 件を省略中（検索で絞り込めます）`;
        list.appendChild(info);
      }

      syncAllChk();
    };

    const syncAllChk = () => {
      // Derive from currently visible items so search-scoped toggle is intuitive.
      if (itemEls.length === 0) {
        allChk.checked = false;
        allChk.indeterminate = false;
        return;
      }
      let on = 0;
      for (const it of itemEls) if (selected.has(it.key)) on++;
      allChk.checked = on === itemEls.length;
      allChk.indeterminate = on > 0 && on < itemEls.length;
    };

    allChk.addEventListener('change', () => {
      const turnOn = allChk.checked;
      if (!search.value) {
        // 検索ワードがない場合は、省略された値も含めて全ユニーク値を選択/解除する
        if (turnOn) {
          for (const u of unique) selected.add(u.key);
        } else {
          selected.clear();
        }
        for (const it of itemEls) it.chk.checked = turnOn;
      } else {
        // 検索ワードがある場合は、表示されている(マッチした)もののみをトグル
        for (const it of itemEls) {
          it.chk.checked = turnOn;
          if (turnOn) selected.add(it.key);
          else selected.delete(it.key);
        }
      }
      allChk.indeterminate = false;
    });

    search.addEventListener('input', () => renderItems(search.value));

    btnVCancel.addEventListener('click', () => this._closeFilterDropdown());
    btnVClear.addEventListener('click', () => { this.clearFilter(colIdx); this._closeFilterDropdown(); });
    btnVApply.addEventListener('click', () => { this.setFilterValues(colIdx, [...selected]); this._closeFilterDropdown(); });

    // ===== Condition panel logic =====
    btnCCancel.addEventListener('click', () => this._closeFilterDropdown());
    btnCClear.addEventListener('click', () => { this.clearFilter(colIdx); this._closeFilterDropdown(); });
    btnCApply.addEventListener('click', () => {
      const ct = opSelect.value;
      const v1 = val1.value.trim() || null;
      const v2 = val2.value.trim() || null;
      this.setFilterCondition(colIdx, ct, v1, v2);
      this._closeFilterDropdown();
    });

    // ===== Global event listeners =====
    const onDocMouseDown = (e) => {
      if (!root.contains(e.target)) this._closeFilterDropdown();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this._closeFilterDropdown();
      }
    };
    // Defer attach until the opening mousedown finishes propagating.
    const attachTimer = setTimeout(() => document.addEventListener('mousedown', onDocMouseDown, true), 0);
    document.addEventListener('keydown', onKey, true);

    // position: fixed coords are captured at open-time. Anything that shifts
    // the anchor (page scroll, container scroll, viewport resize, column
    // resize) would misalign the dropdown — closing on those events is the
    // simplest correct behavior.
    const onReflow = (e) => {
      if (e && e.type === 'scroll' && e.target instanceof Node && root.contains(e.target)) return;
      this._closeFilterDropdown();
    };
    window.addEventListener('resize', onReflow, true);
    window.addEventListener('scroll', onReflow, true);
    this.scroller.addEventListener('scroll', onReflow);

    this._filterDropdown = {
      el: root,
      cleanup: () => {
        clearTimeout(attachTimer);
        document.removeEventListener('mousedown', onDocMouseDown, true);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', onReflow, true);
        window.removeEventListener('scroll', onReflow, true);
        this.scroller.removeEventListener('scroll', onReflow);
        if (root.parentNode) root.parentNode.removeChild(root);
      },
    };

    document.body.appendChild(root);
    renderItems('');
    switchTab(activeTab);

    // Clamp into the viewport (position:fixed) so the dropdown never opens
    // offscreen at right/bottom edges. Shrink first, then shift.
    const margin = 8;
    root.style.maxHeight = Math.min(400, window.innerHeight - margin * 2) + 'px';
    const rr = root.getBoundingClientRect();
    if (rr.right > window.innerWidth - margin) {
      root.style.left = Math.max(margin, window.innerWidth - margin - rr.width) + 'px';
    }
    if (rr.bottom > window.innerHeight - margin) {
      root.style.top = Math.max(margin, window.innerHeight - margin - rr.height) + 'px';
    }

    if (activeTab === 'values') {
      setTimeout(() => search.focus(), 0);
    } else {
      setTimeout(() => val1.focus(), 0);
    }
  },

  _closeFilterDropdown() {
    if (!this._filterDropdown) return;
    try { this._filterDropdown.cleanup(); } catch (_) { /* no-op */ }
    this._filterDropdown = null;
  }
};
