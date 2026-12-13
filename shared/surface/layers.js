(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const S = ns.surface;
  const TILE_SIZE = 16;

  function LayerStack(width, height, options) {
    const opts = options || {};
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.background = opts.background || { r: 1, g: 1, b: 1, a: 1 };
    this.paint = new S.Surface(this.width, this.height);
    this.stroke = new S.Surface(this.width, this.height);
    this.overlay = opts.useSoftwareOverlay ? new S.Surface(this.width, this.height) : null;
    this.strokeOpacity = 1;
    this.strokeMode = 'over';
    this.dirtyRect = { x: 0, y: 0, w: this.width, h: this.height };
    this.overlayRect = null;

    this._initTiles();
  }

  LayerStack.prototype._initTiles = function () {
    this.tilesX = Math.ceil(this.width / TILE_SIZE);
    this.tilesY = Math.ceil(this.height / TILE_SIZE);
    this.tileFlags = new Uint8Array(this.tilesX * this.tilesY);
    this.touchedTiles = [];
  };

  LayerStack.prototype.markDirty = function (rect) {
    const r = S.clampRect(rect, this.width, this.height);
    if (!r) return;
    this.dirtyRect = S.unionRect(this.dirtyRect, r);
  };

  LayerStack.prototype.consumeDirty = function () {
    const r = this.dirtyRect;
    this.dirtyRect = null;
    return r;
  };

  LayerStack.prototype.markStrokeTouched = function (rect) {
    const r = S.clampRect(rect, this.width, this.height);
    if (!r) return;
    const tx0 = Math.floor(r.x / TILE_SIZE);
    const ty0 = Math.floor(r.y / TILE_SIZE);
    const tx1 = Math.floor((r.x + r.w - 1) / TILE_SIZE);
    const ty1 = Math.floor((r.y + r.h - 1) / TILE_SIZE);
    const tilesX = this.tilesX;
    const flags = this.tileFlags;
    const list = this.touchedTiles;
    for (let ty = ty0; ty <= ty1; ty++) {
      const row = ty * tilesX;
      for (let tx = tx0; tx <= tx1; tx++) {
        const idx = row + tx;
        if (!flags[idx]) {
          flags[idx] = 1;
          list.push(idx);
        }
      }
    }
    this.markDirty(r);
  };

  LayerStack.prototype.clearOverlay = function () {
    if (!this.overlay) return;
    if (this.overlayRect) {
      this.overlay.clear(this.overlayRect);
      this.markDirty(this.overlayRect);
      this.overlayRect = null;
    }
  };

  LayerStack.prototype.drawOverlayRect = function (rect) {
    if (!this.overlay || !rect) return;
    const r = S.clampRect(rect, this.width, this.height);
    if (!r) return;
    this.overlayRect = S.unionRect(this.overlayRect, r);
    this.markDirty(r);
  };

  // Commit only touched 32x32 tiles from stroke into paint in a single fused pass.
  // Does NOT mark dirtyRect because the visible composite does not change (Layer 2, PF2, M27).
  LayerStack.prototype.commitStroke = function () {
    const list = this.touchedTiles;
    const count = list.length;
    if (count === 0) return { tilesCommitted: 0 };

    const tilesX = this.tilesX;
    const flags = this.tileFlags;
    const w = this.width;
    const h = this.height;
    const op = this.strokeOpacity;
    const isErase = this.strokeMode === 'erase';
    const pData = this.paint.data;
    const sData = this.stroke.data;

    for (let i = 0; i < count; i++) {
      const idx = list[i];
      flags[idx] = 0;
      const tx = idx % tilesX;
      const ty = (idx / tilesX) | 0;
      const rx = tx * TILE_SIZE;
      const ry = ty * TILE_SIZE;
      const rw = Math.min(TILE_SIZE, w - rx);
      const rh = Math.min(TILE_SIZE, h - ry);

      for (let y = ry; y < ry + rh; y++) {
        let off = (y * w + rx) * 4;
        const end = off + rw * 4;
        if (isErase) {
          for (; off < end; off += 4) {
            const rawA = sData[off + 3];
            if (rawA === 0) continue;
            const inv = 1 - rawA * op;
            pData[off] *= inv;
            pData[off + 1] *= inv;
            pData[off + 2] *= inv;
            pData[off + 3] *= inv;
            sData[off] = 0; sData[off + 1] = 0; sData[off + 2] = 0; sData[off + 3] = 0;
          }
        } else {
          for (; off < end; off += 4) {
            const rawA = sData[off + 3];
            if (rawA === 0) continue;
            const sa = rawA * op;
            const inv = 1 - sa;
            pData[off] = sData[off] * op + pData[off] * inv;
            pData[off + 1] = sData[off + 1] * op + pData[off + 1] * inv;
            pData[off + 2] = sData[off + 2] * op + pData[off + 2] * inv;
            pData[off + 3] = sa + pData[off + 3] * inv;
            sData[off] = 0; sData[off + 1] = 0; sData[off + 2] = 0; sData[off + 3] = 0;
          }
        }
      }
    }
    list.length = 0;
    return { tilesCommitted: count };
  };

  // Cancel active stroke: clear only touched tiles and mark them dirty so ink disappears
  LayerStack.prototype.cancelStroke = function () {
    const list = this.touchedTiles;
    const count = list.length;
    if (count === 0) return;
    const tilesX = this.tilesX;
    const flags = this.tileFlags;
    const w = this.width;
    const h = this.height;
    for (let i = 0; i < count; i++) {
      const idx = list[i];
      flags[idx] = 0;
      const tx = idx % tilesX;
      const ty = (idx / tilesX) | 0;
      const rx = tx * TILE_SIZE;
      const ry = ty * TILE_SIZE;
      const rw = Math.min(TILE_SIZE, w - rx);
      const rh = Math.min(TILE_SIZE, h - ry);
      const tileRect = { x: rx, y: ry, w: rw, h: rh };
      this.stroke.clear(tileRect);
      this.markDirty(tileRect);
    }
    list.length = 0;
  };

  LayerStack.prototype.clearAll = function () {
    this.paint.clear();
    this.stroke.clear();
    if (this.overlay) this.overlay.clear();
    this.overlayRect = null;
    this.tileFlags.fill(0);
    this.touchedTiles.length = 0;
    this.dirtyRect = { x: 0, y: 0, w: this.width, h: this.height };
  };

  // Grow only, never shrink; keep existing pixels anchored at top-left (Layer 3, D5)
  LayerStack.prototype.growTo = function (minW, minH) {
    const nextW = Math.max(this.width, minW | 0);
    const nextH = Math.max(this.height, minH | 0);
    if (nextW === this.width && nextH === this.height) return false;

    const oldTilesX = this.tilesX;
    const oldTouched = this.touchedTiles.slice();

    this.paint.resizePreserveTopLeft(nextW, nextH);
    this.stroke.resizePreserveTopLeft(nextW, nextH);
    if (this.overlay) this.overlay.resizePreserveTopLeft(nextW, nextH);

    this.width = nextW;
    this.height = nextH;
    this._initTiles();

    // Preserve active touched tile coordinates across resize
    for (let i = 0; i < oldTouched.length; i++) {
      const oldIdx = oldTouched[i];
      const tx = oldIdx % oldTilesX;
      const ty = (oldIdx / oldTilesX) | 0;
      const newIdx = ty * this.tilesX + tx;
      this.tileFlags[newIdx] = 1;
      this.touchedTiles.push(newIdx);
    }

    this.dirtyRect = { x: 0, y: 0, w: this.width, h: this.height };
    return true;
  };

  // Compose into a float Surface (useful for exact float checks C1–C4)
  LayerStack.prototype.composeToSurface = function (targetSurface, rect) {
    const r = rect ? S.clampRect(rect, this.width, this.height) : { x: 0, y: 0, w: this.width, h: this.height };
    if (!r) return null;

    const bg = this.background;
    const pData = this.paint.data;
    const sData = this.stroke.data;
    const oData = this.overlay && this.overlayRect ? this.overlay.data : null;
    const tData = targetSurface.data;
    const sw = this.width;
    const tw = targetSurface.width;
    const sOp = this.strokeOpacity;
    const hasStroke = this.touchedTiles.length > 0 && sOp > 0;
    const isErase = this.strokeMode === 'erase';

    for (let y = r.y; y < r.y + r.h; y++) {
      let sOff = (y * sw + r.x) * 4;
      let tOff = (y * tw + r.x) * 4;
      for (let x = 0; x < r.w; x++, sOff += 4, tOff += 4) {
        let pr = pData[sOff];
        let pg = pData[sOff + 1];
        let pb = pData[sOff + 2];
        let pa = pData[sOff + 3];

        if (hasStroke) {
          const sa = sData[sOff + 3] * sOp;
          if (sa > 0) {
            if (isErase) {
              const inv = 1 - sa;
              pr *= inv; pg *= inv; pb *= inv; pa *= inv;
            } else {
              const inv = 1 - sa;
              pr = sData[sOff] * sOp + pr * inv;
              pg = sData[sOff + 1] * sOp + pg * inv;
              pb = sData[sOff + 2] * sOp + pb * inv;
              pa = sa + pa * inv;
            }
          }
        }

        // Composite paint+stroke over background
        const invP = 1 - pa;
        let rr = pr + bg.r * invP;
        let rg = pg + bg.g * invP;
        let rb = pb + bg.b * invP;
        let ra = pa + bg.a * invP;

        if (oData) {
          const oa = oData[sOff + 3];
          if (oa > 0) {
            const invO = 1 - oa;
            rr = oData[sOff] + rr * invO;
            rg = oData[sOff + 1] + rg * invO;
            rb = oData[sOff + 2] + rb * invO;
            ra = oa + ra * invO;
          }
        }

        tData[tOff] = rr;
        tData[tOff + 1] = rg;
        tData[tOff + 2] = rb;
        tData[tOff + 3] = ra;
      }
    }
    return r;
  };

  // Direct float-layers -> 8-bit ImageData composite (saves an extra float composite buffer, Layer 2)
  LayerStack.prototype.composeToImageData = function (imageData, sx, sy, rw, rh) {
    const r = S.clampRect({ x: sx, y: sy, w: rw, h: rh }, this.width, this.height);
    if (!r) return null;

    const bg = this.background;
    const pData = this.paint.data;
    const sData = this.stroke.data;
    const oData = this.overlay && this.overlayRect ? this.overlay.data : null;
    const dst = imageData.data;
    const sw = this.width;
    const dw = imageData.width;
    const sOp = this.strokeOpacity;
    const hasStroke = this.touchedTiles.length > 0 && sOp > 0;
    const isErase = this.strokeMode === 'erase';

    for (let row = 0; row < r.h; row++) {
      let sOff = ((r.y + row) * sw + r.x) * 4;
      let dOff = (row * dw) * 4;
      for (let col = 0; col < r.w; col++, sOff += 4, dOff += 4) {
        let pr = pData[sOff];
        let pg = pData[sOff + 1];
        let pb = pData[sOff + 2];
        let pa = pData[sOff + 3];

        if (hasStroke) {
          const sa = sData[sOff + 3] * sOp;
          if (sa > 0) {
            if (isErase) {
              const inv = 1 - sa;
              pr *= inv; pg *= inv; pb *= inv; pa *= inv;
            } else {
              const inv = 1 - sa;
              pr = sData[sOff] * sOp + pr * inv;
              pg = sData[sOff + 1] * sOp + pg * inv;
              pb = sData[sOff + 2] * sOp + pb * inv;
              pa = sa + pa * inv;
            }
          }
        }

        const invP = 1 - pa;
        let rr = pr + bg.r * invP;
        let rg = pg + bg.g * invP;
        let rb = pb + bg.b * invP;
        let ra = pa + bg.a * invP;

        if (oData) {
          const oa = oData[sOff + 3];
          if (oa > 0) {
            const invO = 1 - oa;
            rr = oData[sOff] + rr * invO;
            rg = oData[sOff + 1] + rg * invO;
            rb = oData[sOff + 2] + rb * invO;
            ra = oa + ra * invO;
          }
        }

        if (ra >= 0.9999) {
          dst[dOff] = (rr <= 0 ? 0 : rr >= 1 ? 255 : (rr * 255 + 0.5) | 0);
          dst[dOff + 1] = (rg <= 0 ? 0 : rg >= 1 ? 255 : (rg * 255 + 0.5) | 0);
          dst[dOff + 2] = (rb <= 0 ? 0 : rb >= 1 ? 255 : (rb * 255 + 0.5) | 0);
          dst[dOff + 3] = 255;
        } else if (ra <= 0) {
          dst[dOff] = 0; dst[dOff + 1] = 0; dst[dOff + 2] = 0; dst[dOff + 3] = 0;
        } else {
          const invA = 1 / ra;
          const r8 = rr * invA;
          const g8 = rg * invA;
          const b8 = rb * invA;
          dst[dOff] = (r8 <= 0 ? 0 : r8 >= 1 ? 255 : (r8 * 255 + 0.5) | 0);
          dst[dOff + 1] = (g8 <= 0 ? 0 : g8 >= 1 ? 255 : (g8 * 255 + 0.5) | 0);
          dst[dOff + 2] = (b8 <= 0 ? 0 : b8 >= 1 ? 255 : (b8 * 255 + 0.5) | 0);
          dst[dOff + 3] = (ra * 255 + 0.5) | 0;
        }
      }
    }
    return r;
  };

  const api = { LayerStack, TILE_SIZE };
  ns.layers = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
