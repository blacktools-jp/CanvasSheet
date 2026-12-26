import { FILL_HANDLE_SIZE } from '../core/constants.js';

/** @mixin rendererMixin */
export const rendererMixin = {
  // dirty=true (default) forces a repaint; pass false from scroll-only paths.
  _scheduleRender(dirty = true) {
    if (this._isDestroyed) return;
    if (dirty) this._dirty = true;
    if (this._renderQueued) return;
    this._renderQueued = true;
    const raf = typeof requestAnimationFrame !== 'undefined'
      ? requestAnimationFrame
      : (cb => setTimeout(cb, 16));
    this._renderRafId = raf(() => {
      this._renderQueued = false;
      if (this._isDestroyed) return;
      this._render();
    });
  },

  _render(forceFullRedraw = false) {
    if (this._isDestroyed || !this.ctx || !this._colors) return;
    if (this._viewportW === 0 || this._viewportH === 0) return;
    // Skip if nothing changed since last paint
    const ls = this._lastRenderState;
    if (!forceFullRedraw && !this._dirty && ls &&
        ls.sl === this._scrollLeft && ls.st === this._scrollTop &&
        ls.vw === this._viewportW && ls.vh === this._viewportH) {
      return;
    }

    // === BitBlt differential scroll path ===
    // Conditions: not forced, not dirty (no data/style/sel/size changes),
    // viewport / dpr unchanged, last state present, exactly one axis scrolled,
    // and the delta is smaller than the body extent (else nothing reusable).
    const canDiff = !forceFullRedraw && !this._dirty && ls &&
      ls.vw === this._viewportW && ls.vh === this._viewportH &&
      ls.dpr === this._dpr &&
      this._columns.length > 0 && this._rowOrder.length > 0;
    if (canDiff) {
      const dx = this._scrollLeft - ls.sl;
      const dy = this._scrollTop - ls.st;
      const bodyW = this._viewportW - this._rowHeaderWidth;
      const bodyH = this._viewportH - this._topFixedHeight();
      const oneAxis = (dx === 0) !== (dy === 0);
      const inRange = oneAxis && Math.abs(dx) < bodyW && Math.abs(dy) < bodyH;
      if (oneAxis && inRange && bodyW > 0 && bodyH > 0) {
        this._renderScrollDiff(dx, dy);
        this._lastRenderState = {
          sl: this._scrollLeft, st: this._scrollTop,
          vw: this._viewportW, vh: this._viewportH, dpr: this._dpr,
        };
        return;
      }
    }

    this._lastRenderState = {
      sl: this._scrollLeft, st: this._scrollTop,
      vw: this._viewportW, vh: this._viewportH, dpr: this._dpr,
    };
    this._dirty = false;
    const ctx = this.ctx;
    const c = this._colors;

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, this._viewportW, this._viewportH);

    if (this._columns.length === 0 || this._rowOrder.length === 0) {
      this._drawCorner();
      this._drawColHeader();
      this._drawRowHeader();
      return;
    }

    this._drawBody();
    this._drawSelection();
    this._drawRowHeader();
    this._drawFilterRow();
    this._drawColHeader();
    this._drawCorner();
    if (this._rowDragState) this._drawRowDragIndicator();
    if (this._colDragState) this._drawColDragIndicator();
    this._syncA11y();
  },

  // Shift the body region of the previous frame by (dx, dy) using an offscreen
  // backup, then repaint only the newly-exposed strip plus headers/selection.
  _renderScrollDiff(dx, dy) {
    const ctx = this.ctx;
    const c = this._colors;
    const dpr = this._dpr;
    const hx = this._rowHeaderWidth;
    const hy = this._topFixedHeight();
    const bodyW = this._viewportW - hx;
    const bodyH = this._viewportH - hy;

    // Device-pixel-aligned source rect for the body region.
    const sx = Math.round(hx * dpr);
    const sy = Math.round(hy * dpr);
    const sw = Math.round(bodyW * dpr);
    const sh = Math.round(bodyH * dpr);

    // Compute the reusable rect (source) and where it lands (destination)
    // — only the moved portion needs to be blitted, not the whole body.
    let srcX, srcY, srcW, srcH, dstX, dstY;
    if (dy > 0) {
      srcX = sx; srcW = sw;
      srcY = sy + Math.round(dy * dpr); srcH = sh - Math.round(dy * dpr);
      dstX = sx; dstY = sy;
    } else if (dy < 0) {
      srcX = sx; srcW = sw;
      srcY = sy; srcH = sh - Math.round(-dy * dpr);
      dstX = sx; dstY = sy + Math.round(-dy * dpr);
    } else if (dx > 0) {
      srcY = sy; srcH = sh;
      srcX = sx + Math.round(dx * dpr); srcW = sw - Math.round(dx * dpr);
      dstX = sx; dstY = sy;
    } else { // dx < 0
      srcY = sy; srcH = sh;
      srcX = sx; srcW = sw - Math.round(-dx * dpr);
      dstX = sx + Math.round(-dx * dpr); dstY = sy;
    }
    if (srcW > 0 && srcH > 0) {
      // Snapshot only the reusable region into a reused offscreen, then blit
      // back to the shifted destination. Per-frame allocation is avoided by
      // sizing the back-buffer to the full body once.
      let back = this._scrollBackBuf;
      if (!back || back.width !== sw || back.height !== sh) {
        if (typeof OffscreenCanvas !== 'undefined') {
          back = new OffscreenCanvas(sw, sh);
        } else {
          back = document.createElement('canvas');
          back.width = sw; back.height = sh;
        }
        this._scrollBackBuf = back;
        this._scrollBackCtx = back.getContext('2d');
      }
      const bctx = this._scrollBackCtx;
      bctx.drawImage(this.canvas, srcX, srcY, srcW, srcH, 0, 0, srcW, srcH);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(back, 0, 0, srcW, srcH, dstX, dstY, srcW, srcH);
      ctx.restore();
    }
    // Restore CSS-pixel transform.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Exposed strip in CSS-pixel viewport coords.
    let stripVx, stripVy, stripVw, stripVh;
    if (dy !== 0) {
      stripVx = hx;
      stripVw = bodyW;
      if (dy > 0) { stripVy = hy + bodyH - dy; stripVh = dy; }
      else        { stripVy = hy;              stripVh = -dy; }
    } else {
      stripVy = hy;
      stripVh = bodyH;
      if (dx > 0) { stripVx = hx + bodyW - dx; stripVw = dx; }
      else        { stripVx = hx;              stripVw = -dx; }
    }

    // Redraw exposed strip via the body drawer, clipped to the strip.
    ctx.save();
    ctx.beginPath();
    ctx.rect(stripVx, stripVy, stripVw, stripVh);
    // Also clear/redraw the area where the OLD selection rectangle landed
    // after the shift, so we erase any ghost selection pixels that came along
    // with the bitBlt before we redraw the selection at its new position.
    const prevSel = this._lastSelRect;
    if (prevSel) {
      const ox = prevSel.x - dx;
      const oy = prevSel.y - dy;
      // Clip to body and add to clip region.
      const cx0 = Math.max(hx, ox);
      const cy0 = Math.max(hy, oy);
      const cx1 = Math.min(hx + bodyW, ox + prevSel.w);
      const cy1 = Math.min(hy + bodyH, oy + prevSel.h);
      if (cx1 > cx0 && cy1 > cy0) {
        ctx.rect(cx0, cy0, cx1 - cx0, cy1 - cy0);
      }
    }
    ctx.clip();
    ctx.fillStyle = c.bg;
    ctx.fillRect(stripVx, stripVy, stripVw, stripVh);
    if (prevSel) {
      const ox = prevSel.x - dx;
      const oy = prevSel.y - dy;
      ctx.fillRect(ox, oy, prevSel.w, prevSel.h);
    }
    this._drawBody();
    ctx.restore();

    // Headers / selection / corner depend on scroll — redraw fully (cheap).
    this._drawSelection();
    this._drawRowHeader();
    this._drawFilterRow();
    this._drawColHeader();
    this._drawCorner();
    if (this._rowDragState) this._drawRowDragIndicator();
    if (this._colDragState) this._drawColDragIndicator();
    this._syncA11y();
  },

  _drawBody() {
    const ctx = this.ctx;
    const c = this._colors;
    const [r0, r1] = this._visibleRowRange();
    const [c0, c1] = this._visibleColRange();

    const top = this._topFixedHeight();
    ctx.save();
    ctx.beginPath();
    ctx.rect(this._rowHeaderWidth, top,
      this._viewportW - this._rowHeaderWidth, this._viewportH - top);
    ctx.clip();

    // Default cell background as one big fill; per-cell overrides paint over it.
    const startX = this._colX(c0) - this._scrollLeft;
    const endX = this._colX(c1) + this._colWidth(c1) - this._scrollLeft;
    const startY = this._rowY(r0) - this._scrollTop;
    const endY = this._rowY(r1 + 1) - this._scrollTop;
    ctx.fillStyle = c.cellBg;
    ctx.fillRect(startX, startY, endX - startX, endY - startY);

    // Resolve per-cell styles once; reuse for both background and text passes
    const hasStyles = this._hasAnyStyles();
    let resolved = null;
    if (hasStyles) {
      resolved = new Array(r1 - r0 + 1);
      let lastFill = c.cellBg;
      for (let r = r0; r <= r1; r++) {
        const dataIdx = this._rowOrder[r];
        const row = this._data[dataIdx];
        const rowSty = this._rowStyle ? this._safeStyle(this._rowStyle, row, r) : null;
        const rowArr = new Array(c1 - c0 + 1);
        const y = this._rowY(r) - this._scrollTop;
        const h = this._rowY(r + 1) - this._rowY(r);
        for (let cc = c0; cc <= c1; cc++) {
          const col = this._columns[cc];
          const value = typeof this._getCellDisplayValue === 'function'
            ? this._getCellDisplayValue(r, cc)
            : row?.[col.field];
          let colSty = null;
          if (col.cellStyle) {
            if (col.cellStyleCacheable) {
              const cache = col._styleCache ??= new Map();
              if (cache.has(value)) {
                colSty = cache.get(value);
              } else {
                colSty = this._safeStyle(col.cellStyle, value, row, r);
                if (cache.size > 2000) cache.clear();
                cache.set(value, colSty);
              }
            } else {
              colSty = this._safeStyle(col.cellStyle, value, row, r);
            }
          }
          if (!colSty && col.style) {
            colSty = col.style;
          }
          const ov = this._cellOverrides.size > 0
            ? this._cellOverrides.get(dataIdx + ',' + cc)
            : null;
          let merged = this._mergeStyles(rowSty, colSty, ov);
          const permissionSty = typeof this._getReadonlyCellStyle === 'function'
            ? this._getReadonlyCellStyle(r, cc)
            : null;
          if (permissionSty) merged = this._mergeStyles(merged, permissionSty, null);
          if (this._onDrawCell) {
            const styleObj = {
              font: merged?.font,
              bold: merged?.bold,
              italic: merged?.italic,
              backColor: merged?.bg,
              foreColor: merged?.color,
              align: merged?.align,
              border: merged?.border,
              lockIcon: merged?.lockIcon,
            };
            try {
              this._onDrawCell(ctx, r, cc, value, styleObj);
            } catch (err) {
              console.error("CanvasSheet onDrawCell error:", err);
            }
            merged = {
              ...merged,
              bg: styleObj.backColor,
              color: styleObj.foreColor,
              align: styleObj.align,
              font: styleObj.font,
              bold: styleObj.bold,
              italic: styleObj.italic,
              border: styleObj.border,
              lockIcon: styleObj.lockIcon,
            };
          }
          rowArr[cc - c0] = merged;
          if (merged && merged.bg) {
            if (lastFill !== merged.bg) { ctx.fillStyle = merged.bg; lastFill = merged.bg; }
            const x = this._colX(cc) - this._scrollLeft;
            ctx.fillRect(x, y, this._colWidth(cc), h);
          }
        }
        resolved[r - r0] = rowArr;
      }
    }

    // Grid lines
    ctx.strokeStyle = c.gridLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = c0; i <= c1 + 1; i++) {
      const xx = this._colX(i) - this._scrollLeft;
      const px = Math.floor(xx) + 0.5;
      ctx.moveTo(px, startY);
      ctx.lineTo(px, endY);
    }
    for (let i = r0; i <= r1 + 1; i++) {
      const yy = this._rowY(i) - this._scrollTop;
      const py = Math.floor(yy) + 0.5;
      ctx.moveTo(startX, py);
      ctx.lineTo(endX, py);
    }
    ctx.stroke();

    // Cell text — minimize ctx state changes between cells
    let curFont = this._cellFont;
    let curFill = c.cellText;
    let curAlign = 'left';
    ctx.font = curFont;
    ctx.fillStyle = curFill;
    ctx.textBaseline = 'middle';
    ctx.textAlign = curAlign;

    for (let r = r0; r <= r1; r++) {
      const isPhantom = this._isPhantomRow(r);
      if (isPhantom) continue;
      const dataIdx = this._rowOrder[r];
      const row = this._data[dataIdx];
      if (!row) continue;
      const y = this._rowY(r) - this._scrollTop;
      const h = this._rowY(r + 1) - this._rowY(r);
      const rowResolved = resolved ? resolved[r - r0] : null;
      for (let cc = c0; cc <= c1; cc++) {
        const col = this._columns[cc];
        const value = typeof this._getCellDisplayValue === 'function'
          ? this._getCellDisplayValue(r, cc)
          : row[col.field];
        if (typeof this._isCellHidden === 'function' && this._isCellHidden(r, cc)) continue;
        const isAction = col.type === 'button' || col.type === 'link';
        if (isAction) {
          const label = typeof col.buttonLabel === 'function'
            ? col.buttonLabel(row, r)
            : (col.buttonLabel ?? value ?? '');
          const x = this._colX(cc) - this._scrollLeft;
          const w = this._colWidth(cc);
          this._drawActionCell(String(label ?? ''), x, y, w, h, col);
          curFont = this._cellFont;
          curFill = c.cellText;
          curAlign = 'left';
          ctx.font = curFont;
          ctx.fillStyle = curFill;
          ctx.textAlign = curAlign;
          continue;
        }
        const x = this._colX(cc) - this._scrollLeft;
        const w = this._colWidth(cc);
        const sty = rowResolved ? rowResolved[cc - c0] : null;
        if (value === undefined || value === null || value === '') {
          this._drawReadonlyDecoration(sty, x, y, w, h, c);
          continue;
        }
        const align = (sty && sty.align) || col.align || (this._isNumeric(value) ? 'right' : 'left');

        const font = this._fontFor(sty);
        if (font !== curFont) { ctx.font = font; curFont = font; }
        const fill = (sty && sty.color) || c.cellText;
        if (fill !== curFill) { ctx.fillStyle = fill; curFill = fill; }
        if (align !== curAlign) { ctx.textAlign = align; curAlign = align; }

        if (col.wrapText) {
          const lines = this._cellTextLines.get(`${dataIdx},${cc}`) || [this._formatValue(value, col)];
          this._drawCellWrappedText(lines, x, y, w, h, align, font);
        } else {
          const text = this._formatValue(value, col);
          this._drawCellTextNoState(text, x, y, w, h, align, curFont);
        }
        this._drawReadonlyDecoration(sty, x, y, w, h, c);
      }
    }

    ctx.restore();
  },

  _drawReadonlyDecoration(style, x, y, w, h, colors) {
    if (!style?.border && !style?.lockIcon) return;
    const ctx = this.ctx;
    ctx.save();
    if (style.border) {
      ctx.strokeStyle = style.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));
    }
    if (style.lockIcon) {
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = style.color || colors.cellText;
      ctx.fillText(style.lockIcon === true ? '🔒' : String(style.lockIcon), x + w - 3, y + 2);
    }
    ctx.restore();
  },

  _drawActionCell(label, x, y, w, h, col) {
    const ctx = this.ctx;
    const padX = 8;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));
    ctx.clip();
    ctx.font = this._cellFont;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    if (col.type === 'link') {
      const color = col.buttonStyle?.color || '#0563c1';
      ctx.fillStyle = color;
      ctx.fillText(label, x + w / 2, y + h / 2);
      const textWidth = Math.min(ctx.measureText(label).width, Math.max(0, w - padX * 2));
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + (w - textWidth) / 2, y + h / 2 + 7);
      ctx.lineTo(x + (w + textWidth) / 2, y + h / 2 + 7);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const style = col.buttonStyle || {};
    const buttonWidth = Math.min(Math.max(ctx.measureText(label).width + padX * 2, 32), Math.max(0, w - 8));
    const buttonHeight = Math.min(24, Math.max(0, h - 6));
    const bx = x + (w - buttonWidth) / 2;
    const by = y + (h - buttonHeight) / 2;
    const radius = Math.max(0, Math.min(Number(style.borderRadius) || 3, buttonHeight / 2, buttonWidth / 2));
    ctx.fillStyle = style.bg || '#007acc';
    ctx.strokeStyle = style.border || style.bg || '#007acc';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, buttonWidth, buttonHeight, radius);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = style.color || '#ffffff';
    ctx.fillText(label, x + w / 2, y + h / 2);
    ctx.restore();
  },

  _drawCellWrappedText(lines, x, y, w, h, align, font) {
    if (lines.length === 0) return;
    const ctx = this.ctx;
    const baseH = this._baseRowHeight || this._rowHeight;
    const pad = 6;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y, w - 2, h);
    ctx.clip();

    const totalTextH = lines.length * baseH;
    const startOffset = (h - totalTextH) / 2;

    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      let tx;
      if (align === 'right') tx = x + w - pad;
      else if (align === 'center') tx = x + w / 2;
      else tx = x + pad;
      const ty = y + startOffset + i * baseH + baseH / 2 + 0.5;
      ctx.fillText(lineText, tx, ty);
    }
    ctx.restore();
  },

  _hasAnyStyles() {
    if (this._onDrawCell) return true;
    if (this._permissionsActive) return true;
    if (this._rowStyle || this._cellOverrides.size > 0) return true;
    for (const col of this._columns) if (col.cellStyle || col.style) return true;
    return false;
  },

  _safeStyle(fn, ...args) {
    try { return fn(...args) || null; } catch { return null; }
  },

  _mergeStyles(rowSty, colSty, override) {
    if (!rowSty && !colSty && !override) return null;
    // Treat the merged result as read-only and return the single non-null
    // source directly when only one is present — avoids a per-cell allocation
    // and Object.assign call in the common case.
    if (!colSty && !override) return rowSty;
    if (!rowSty && !override) return colSty;
    if (!rowSty && !colSty) return override;
    const out = {};
    if (rowSty) Object.assign(out, rowSty);
    if (colSty) Object.assign(out, colSty);
    if (override) Object.assign(out, override);
    return out;
  },

  _fontFor(sty) {
    if (!sty) return this._cellFont;
    if (sty.font) return sty.font;
    if (sty.bold && sty.italic) return this._fontVariants.boldItalic;
    if (sty.bold) return this._fontVariants.bold;
    if (sty.italic) return this._fontVariants.italic;
    return this._cellFont;
  },

  // Like _drawCellText but assumes caller already set font/fillStyle/textAlign.
  // Passing the current font lets us skip the save/clip/restore pair when the
  // text already fits comfortably inside the cell.
  _drawCellTextNoState(text, x, y, w, h, align, font) {
    const ctx = this.ctx;
    const pad = 6;
    let tx;
    if (align === 'right') tx = x + w - pad;
    else if (align === 'center') tx = x + w / 2;
    else tx = x + pad;
    const ty = y + h / 2 + 0.5;
    if (font !== undefined) {
      const tw = this._measureTextCached(text, font);
      if (tw <= w - pad * 2) {
        ctx.fillText(text, tx, ty);
        return;
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y, w - 2, h);
    ctx.clip();
    ctx.fillText(text, tx, ty);
    ctx.restore();
  },

  _formatValue(value, col) {
    if (col.format && typeof col.format === 'function') return col.format(value);
    if (value == null) return '';
    if (col.dateFormat && (value instanceof Date || typeof value === 'string' || typeof value === 'number')) {
      let cache = col._fmtCache;
      if (cache === undefined) cache = col._fmtCache = new Map();
      const key = value instanceof Date ? value.getTime() : value;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const formatted = formatPatternDate(value, col.dateFormat);
      if (cache.size > 5000) cache.clear();
      cache.set(key, formatted);
      return formatted;
    }
    if (typeof value === 'number') {
      // Per-column memoization keyed by raw numeric value. Intl.NumberFormat
      // is faster than Number.prototype.toLocaleString and avoids repeated
      // formatter construction in the hot draw loop.
      let cache = col._fmtCache;
      if (cache === undefined) cache = col._fmtCache = new Map();
      const hit = cache.get(value);
      if (hit !== undefined) return hit;
      let formatted;
      if (col.numberFormat) {
        formatted = formatPatternNumber(value, col.numberFormat);
      } else {
        let nf = col._numFmt;
        if (nf === undefined) {
          nf = col._numFmt = {
            int: new Intl.NumberFormat(undefined),
            frac: new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }),
          };
        }
        const useInt = col.type === 'currency' || Number.isInteger(value);
        formatted = useInt ? nf.int.format(value) : nf.frac.format(value);
      }
      if (cache.size > 5000) cache.clear();
      cache.set(value, formatted);
      return formatted;
    }
    if (value instanceof Date) return value.toLocaleDateString();
    return String(value);
  },

  _isNumeric(v) {
    return typeof v === 'number' && !Number.isNaN(v);
  },

  _drawCellText(text, x, y, w, h, align) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y, w - 2, h);
    ctx.clip();
    const pad = 6;
    let tx = x + pad;
    if (align === 'right') {
      ctx.textAlign = 'right';
      tx = x + w - pad;
    } else if (align === 'center') {
      ctx.textAlign = 'center';
      tx = x + w / 2;
    }
    ctx.fillText(text, tx, y + h / 2 + 0.5);
    ctx.restore();
  },

  _drawSelection() {
    if (!this._sel) { this._lastSelRect = null; return; }
    const ctx = this.ctx;
    const c = this._colors;
    const n = this._normalizedSel();

    const top = this._topFixedHeight();
    ctx.save();
    ctx.beginPath();
    ctx.rect(this._rowHeaderWidth, top,
      this._viewportW - this._rowHeaderWidth, this._viewportH - top);
    ctx.clip();

    const x1 = this._colX(n.c0) - this._scrollLeft;
    const y1 = this._rowY(n.r0) - this._scrollTop;
    const x2 = this._colX(n.c1) + this._colWidth(n.c1) - this._scrollLeft;
    const y2 = this._rowY(n.r1 + 1) - this._scrollTop;

    // Remember the selection bbox (with a few px slack for the fill handle &
    // 2px border) so the next scroll-diff render can erase ghost pixels.
    const pad = FILL_HANDLE_SIZE + 4;
    this._lastSelRect = {
      x: Math.floor(x1 - 2),
      y: Math.floor(y1 - 2),
      w: Math.ceil(x2 - x1) + 4 + pad,
      h: Math.ceil(y2 - y1) + 4 + pad,
    };

    // Fill (except anchor cell)
    ctx.fillStyle = c.selectionBg;
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);

    // Punch out the anchor cell so it appears unfilled (Excel-style)
    const ax = this._colX(this._sel.anchor.c) - this._scrollLeft;
    const ay = this._rowY(this._sel.anchor.r) - this._scrollTop;
    const aw = this._colWidth(this._sel.anchor.c);
    const ah = this._rowY(this._sel.anchor.r + 1) - this._rowY(this._sel.anchor.r);
    if (
      this._sel.anchor.r >= n.r0 && this._sel.anchor.r <= n.r1 &&
      this._sel.anchor.c >= n.c0 && this._sel.anchor.c <= n.c1
    ) {
      ctx.fillStyle = c.cellBg;
      ctx.fillRect(ax, ay, aw, ah);
      // Redraw the anchor cell text (was covered)
      const dataIdx = this._rowOrder[this._sel.anchor.r];
      const row = this._data[dataIdx];
      const col = this._columns[this._sel.anchor.c];
      const value = row?.[col.field];
      if (value !== undefined && value !== null && value !== '') {
        ctx.font = this._cellFont;
        ctx.fillStyle = c.cellText;
        ctx.textBaseline = 'middle';
        const text = this._formatValue(value, col);
        const align = col.align || (this._isNumeric(value) ? 'right' : 'left');
        this._drawCellText(text, ax, ay, aw, ah, align);
      }
    }

    // Border (2px)
    ctx.strokeStyle = c.selectionBorder;
    ctx.lineWidth = 2;
    ctx.strokeRect(
      Math.floor(x1) + 1, Math.floor(y1) + 1,
      Math.floor(x2 - x1) - 2, Math.floor(y2 - y1) - 2
    );

    // Fill handle
    ctx.fillStyle = c.fillHandle;
    ctx.fillRect(
      Math.floor(x2 - FILL_HANDLE_SIZE / 2) - 1,
      Math.floor(y2 - FILL_HANDLE_SIZE / 2) - 1,
      FILL_HANDLE_SIZE + 1,
      FILL_HANDLE_SIZE + 1
    );
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.floor(x2 - FILL_HANDLE_SIZE / 2) - 1.5,
      Math.floor(y2 - FILL_HANDLE_SIZE / 2) - 1.5,
      FILL_HANDLE_SIZE + 2,
      FILL_HANDLE_SIZE + 2
    );

    ctx.restore();
  },

  _drawColHeader() {
    const ctx = this.ctx;
    const c = this._colors;
    const w = this._viewportW - this._rowHeaderWidth;

    ctx.save();
    ctx.beginPath();
    ctx.rect(this._rowHeaderWidth, 0, w, this._headerHeight);
    ctx.clip();

    ctx.fillStyle = c.headerBg;
    ctx.fillRect(this._rowHeaderWidth, 0, w, this._headerHeight);

    const [c0, c1] = this._visibleColRange();
    const selected = this._sel ? this._normalizedSel() : null;

    ctx.font = this._headerFont;
    ctx.textBaseline = 'middle';

    for (let i = c0; i <= c1; i++) {
      const x = this._colX(i) - this._scrollLeft;
      const cw = this._colWidth(i);
      const col = this._columns[i];
      const isPk = col && this._isPkField(col.field);

      const isActive = selected && i >= selected.c0 && i <= selected.c1;
      if (isActive) {
        ctx.fillStyle = c.headerBgActive;
        ctx.fillRect(x, 0, cw, this._headerHeight);
      } else if (i === this._hover.col) {
        ctx.fillStyle = c.headerBgHover;
        ctx.fillRect(x, 0, cw, this._headerHeight);
      }

      // PK marker: 4px vertical stripe on the left, in selection-border color
      if (isPk) {
        ctx.fillStyle = c.selectionBorder;
        ctx.fillRect(x, 0, 4, this._headerHeight);
      }

      ctx.fillStyle = isActive ? c.headerActiveText : c.headerText;
      const label = col.header ?? col.field;
      const labelX = x + (isPk ? 10 : 8);
      if (isPk) {
        // Bold label for PK columns
        const baseFont = this._headerFont;
        ctx.font = /^\s*bold\b/i.test(baseFont) ? baseFont : 'bold ' + baseFont;
      }
      ctx.textAlign = 'left';
      this._drawHeaderText(label, labelX, this._headerHeight / 2 + 0.5, cw - 22 - (isPk ? 2 : 0));
      if (isPk) ctx.font = this._headerFont;

      // Sort indicator
      if (this._sort) {
        const sortIdx = this._sort.findIndex(s => s.col === i);
        if (sortIdx >= 0) {
          const s = this._sort[sortIdx];
          const isMulti = this._sort.length > 1;
          const priority = isMulti ? sortIdx + 1 : null;
          const arrowX = priority ? x + cw - 22 : x + cw - 14;
          this._drawSortArrow(arrowX, this._headerHeight / 2, s.dir, ctx, c, priority);
        }
      }
    }

    // Vertical lines + bottom border
    ctx.strokeStyle = c.gridLineStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = c0; i <= c1 + 1; i++) {
      const xx = Math.floor(this._colX(i) - this._scrollLeft) + 0.5;
      ctx.moveTo(xx, 0);
      ctx.lineTo(xx, this._headerHeight);
    }
    const by = Math.floor(this._headerHeight) - 0.5;
    ctx.moveTo(this._rowHeaderWidth, by);
    ctx.lineTo(this._viewportW, by);
    ctx.stroke();

    ctx.restore();
  },

  _drawHeaderText(text, x, y, maxWidth) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 2, y - this._headerHeight / 2, maxWidth + 2, this._headerHeight);
    ctx.clip();
    ctx.fillText(text, x, y);
    ctx.restore();
  },

  _drawSortArrow(cx, cy, dir, ctx, colors, priority) {
    ctx.save();
    ctx.fillStyle = colors.headerActiveText;
    ctx.beginPath();
    if (dir === 'asc') {
      ctx.moveTo(cx, cy - 3);
      ctx.lineTo(cx + 4, cy + 2);
      ctx.lineTo(cx - 4, cy + 2);
    } else {
      ctx.moveTo(cx, cy + 3);
      ctx.lineTo(cx + 4, cy - 2);
      ctx.lineTo(cx - 4, cy - 2);
    }
    ctx.closePath();
    ctx.fill();

    if (priority != null) {
      const family = this._cellFont.replace(/^.*?\d+(?:\.\d+)?px\s*/, '') || 'sans-serif';
      ctx.font = '8px ' + family;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(priority), cx + 6, cy + 0.5);
    }
    ctx.restore();
  },

  _drawFilterRow() {
    if (this._filteringMode !== 'on') return;
    const ctx = this.ctx;
    const c = this._colors;
    const fy = this._headerHeight;
    const fh = this._filterRowHeight;
    const w = this._viewportW - this._rowHeaderWidth;

    ctx.save();
    ctx.beginPath();
    ctx.rect(this._rowHeaderWidth, fy, w, fh);
    ctx.clip();

    // Background — slightly lighter than column header so it reads as a control row
    ctx.fillStyle = c.cellBg;
    ctx.fillRect(this._rowHeaderWidth, fy, w, fh);

    const [c0, c1] = this._visibleColRange();
    ctx.font = this._cellFont;
    ctx.textBaseline = 'middle';

    for (let i = c0; i <= c1; i++) {
      const x = this._colX(i) - this._scrollLeft;
      const cw = this._colWidth(i);
      const active = this._filters.has(i);

      if (active) {
        ctx.fillStyle = c.selectionBg;
        ctx.fillRect(x, fy, cw, fh);
      }

      // Filter chip label
      const label = this._filterChipLabel(i);
      ctx.fillStyle = active ? c.selectionBorder : '#7a8390';
      ctx.textAlign = 'left';
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 4, fy, cw - 24, fh);
      ctx.clip();
      ctx.fillText(label, x + 8, fy + fh / 2 + 0.5);
      ctx.restore();

      // Funnel icon on the right
      this._drawFunnelIcon(x + cw - 16, fy + fh / 2, active, ctx, c);
    }

    // Bottom and column dividers
    ctx.strokeStyle = c.gridLineStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = c0; i <= c1 + 1; i++) {
      const xx = Math.floor(this._colX(i) - this._scrollLeft) + 0.5;
      ctx.moveTo(xx, fy);
      ctx.lineTo(xx, fy + fh);
    }
    const by = Math.floor(fy + fh) - 0.5;
    ctx.moveTo(this._rowHeaderWidth, by);
    ctx.lineTo(this._viewportW, by);
    ctx.stroke();

    ctx.restore();
  },

  _drawFunnelIcon(cx, cy, active, ctx, colors) {
    ctx.save();
    ctx.strokeStyle = active ? colors.selectionBorder : '#7a8390';
    ctx.fillStyle = active ? colors.selectionBorder : 'transparent';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 4);
    ctx.lineTo(cx + 5, cy - 4);
    ctx.lineTo(cx + 1.5, cy + 0);
    ctx.lineTo(cx + 1.5, cy + 4.5);
    ctx.lineTo(cx - 1.5, cy + 3);
    ctx.lineTo(cx - 1.5, cy + 0);
    ctx.closePath();
    if (active) ctx.fill();
    ctx.stroke();
    ctx.restore();
  },

  _drawRowHeader() {
    const ctx = this.ctx;
    const c = this._colors;
    const top = this._topFixedHeight();
    const h = this._viewportH - top;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, this._rowHeaderWidth, h);
    ctx.clip();

    ctx.fillStyle = c.headerBg;
    ctx.fillRect(0, top, this._rowHeaderWidth, h);

    const [r0, r1] = this._visibleRowRange();
    const selected = this._sel ? this._normalizedSel() : null;

    ctx.font = this._headerFont;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    for (let r = r0; r <= r1; r++) {
      const y = this._rowY(r) - this._scrollTop;
      const rh = this._rowY(r + 1) - this._rowY(r);
      const isActive = selected && r >= selected.r0 && r <= selected.r1;
      const isPhantom = this._isPhantomRow(r);
      if (isActive) {
        ctx.fillStyle = c.headerBgActive;
        ctx.fillRect(0, y, this._rowHeaderWidth, rh);
      }
      // Dim phantom row number so users know it's a placeholder
      if (isPhantom && !isActive) {
        ctx.fillStyle = c.headerText;
        ctx.globalAlpha = 0.4;
      } else {
        ctx.fillStyle = isActive ? c.headerActiveText : c.headerText;
      }
      ctx.fillText(String(r + 1), this._rowHeaderWidth / 2, y + rh / 2 + 0.5);
      if (isPhantom && !isActive) ctx.globalAlpha = 1;
    }

    // Horizontal lines + right border
    ctx.strokeStyle = c.gridLineStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = r0; r <= r1 + 1; r++) {
      const yy = Math.floor(this._rowY(r) - this._scrollTop) + 0.5;
      ctx.moveTo(0, yy);
      ctx.lineTo(this._rowHeaderWidth, yy);
    }
    const rx = Math.floor(this._rowHeaderWidth) - 0.5;
    ctx.moveTo(rx, this._topFixedHeight());
    ctx.lineTo(rx, this._viewportH);
    ctx.stroke();

    ctx.restore();
  },

  _drawCorner() {
    const ctx = this.ctx;
    const c = this._colors;
    ctx.fillStyle = c.headerBg;
    ctx.fillRect(0, 0, this._rowHeaderWidth, this._headerHeight);
    ctx.strokeStyle = c.gridLineStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const x = Math.floor(this._rowHeaderWidth) - 0.5;
    const y = Math.floor(this._headerHeight) - 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(this._rowHeaderWidth, y);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, this._headerHeight);
    ctx.stroke();

    // Triangle (select-all hint)
    ctx.fillStyle = '#a0a0a0';
    ctx.beginPath();
    ctx.moveTo(this._rowHeaderWidth - 4, this._headerHeight - 4);
    ctx.lineTo(this._rowHeaderWidth - 4, this._headerHeight - 12);
    ctx.lineTo(this._rowHeaderWidth - 12, this._headerHeight - 4);
    ctx.closePath();
    ctx.fill();
  },

  _drawRowDragIndicator() {
    if (!this._rowDragState) return;
    const { dragViewIdx, insertIdx } = this._rowDragState;
    const ctx = this.ctx;
    const n = this._rowOrder.length;
    // ドラッグ中の行を薄青でハイライト
    const dragY = this._rowY(dragViewIdx) - this._scrollTop;
    const dragH = this._rowYs
      ? this._rowYs[Math.min(dragViewIdx + 1, n)] - this._rowYs[dragViewIdx]
      : this._rowHeight;
    ctx.save();
    // ドラッグハイライトが固定ヘッダ領域に染み出さないよう本体領域でクリップ
    const top = this._topFixedHeight();
    ctx.beginPath();
    ctx.rect(0, top, this._viewportW, this._viewportH - top);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,51,141,0.18)';
    ctx.fillRect(0, dragY, this._viewportW, dragH);
    // 挿入位置の水平ライン
    const lineDocY = insertIdx >= n ? this._rowY(n) : this._rowY(insertIdx);
    const lineY = Math.round(lineDocY - this._scrollTop) - 0.5;
    if (lineY >= this._topFixedHeight() - 1 && lineY <= this._viewportH + 1) {
      ctx.strokeStyle = '#00338d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, lineY);
      ctx.lineTo(this._viewportW, lineY);
      ctx.stroke();
      // 左端の三角マーカー
      ctx.fillStyle = '#00338d';
      ctx.beginPath();
      ctx.moveTo(0, lineY - 4);
      ctx.lineTo(8, lineY);
      ctx.lineTo(0, lineY + 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  },

  _drawColDragIndicator() {
    if (!this._colDragState) return;
    const { dragCol, insertCol } = this._colDragState;
    const ctx = this.ctx;
    const n = this._columns.length;
    const dragX = this._colX(dragCol) - this._scrollLeft;
    const dragW = this._colWidth(dragCol);
    ctx.save();
    const top = this._headerHeight;
    ctx.beginPath();
    ctx.rect(this._rowHeaderWidth, 0, this._viewportW - this._rowHeaderWidth, this._viewportH);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,51,141,0.18)';
    ctx.fillRect(dragX, top, dragW, this._viewportH - top);

    const lineDocX = insertCol >= n ? this._colX(n) : this._colX(insertCol);
    const lineX = Math.round(lineDocX - this._scrollLeft) - 0.5;
    if (lineX >= this._rowHeaderWidth - 1 && lineX <= this._viewportW + 1) {
      ctx.strokeStyle = '#00338d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lineX, 0);
      ctx.lineTo(lineX, this._viewportH);
      ctx.stroke();
      ctx.fillStyle = '#00338d';
      ctx.beginPath();
      ctx.moveTo(lineX - 4, 0);
      ctx.lineTo(lineX + 4, 0);
      ctx.lineTo(lineX, 8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  },

  _measureTextCached(text, font) {
    const key = font + '|' + text;
    let w = this._textWidthCache.get(key);
    if (w !== undefined) return w;
    const prev = this.ctx.font;
    if (prev !== font) this.ctx.font = font;
    w = this.ctx.measureText(text).width;
    if (prev !== font) this.ctx.font = prev;
    if (this._textWidthCache.size > 5000) this._textWidthCache.clear();
    this._textWidthCache.set(key, w);
    return w;
  },
};

const _patternFmtCache = new Map();

function formatPatternNumber(value, pattern) {
  if (value == null || Number.isNaN(value)) return '';
  let entry = _patternFmtCache.get(pattern);
  if (entry === undefined) {
    const isPercent = pattern.includes('%');
    let dec = 0;
    const matchDec = pattern.match(/\.([0#]+)/);
    if (matchDec) dec = matchDec[1].length;
    const nf = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
      useGrouping: pattern.includes(','),
    });
    const prefix = isPercent ? '' : pattern.replace(/[#,0\.\%-]/g, '');
    entry = { nf, isPercent, prefix };
    if (_patternFmtCache.size >= 5000) {
      _patternFmtCache.delete(_patternFmtCache.keys().next().value);
    }
    _patternFmtCache.set(pattern, entry);
  }
  const num = entry.isPercent ? value * 100 : value;
  const formattedNum = entry.nf.format(num);
  return entry.isPercent ? formattedNum + '%' : entry.prefix + formattedNum;
}

function formatPatternDate(value, pattern) {
  if (value == null) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);

  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const m = String(d.getMonth() + 1);
  const dd = String(d.getDate()).padStart(2, '0');
  const day = String(d.getDate());
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');

  return pattern
    .replace(/YYYY/g, yyyy)
    .replace(/MM/g, mm)
    .replace(/M/g, m)
    .replace(/DD/g, dd)
    .replace(/D/g, day)
    .replace(/HH/g, hh)
    .replace(/mm/g, min)
    .replace(/ss/g, ss);
}
