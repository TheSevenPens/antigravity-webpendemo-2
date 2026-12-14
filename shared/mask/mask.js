(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const TILE_SIZE = 64;

  // Document-sized 8-bit greyscale mask (0 = hidden/outside, 255 = shown/inside).
  // Used by Stage 3A layer/group/adjustment masks (default fill 255) and Stage 3C selections (default fill 0).
  function GrayMask(width, height, initialValue) {
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.data = new Uint8ClampedArray(this.width * this.height);
    const fill = initialValue === undefined ? 255 : (initialValue & 255);
    if (fill !== 0) this.data.fill(fill);
    this.enabled = true;
    this.rev = 0;
  }

  GrayMask.prototype.clone = function () {
    const copy = new GrayMask(this.width, this.height, 0);
    copy.data.set(this.data);
    copy.enabled = this.enabled;
    return copy;
  };

  GrayMask.prototype.fill = function (val) {
    this.data.fill(val & 255);
    this.rev++;
  };

  GrayMask.prototype.invert = function () {
    const d = this.data;
    for (let i = 0; i < d.length; i++) d[i] = 255 - d[i];
    this.rev++;
  };

  GrayMask.prototype.isEmpty = function () {
    const d = this.data;
    for (let i = 0; i < d.length; i++) if (d[i] !== 0) return false;
    return true;
  };

  GrayMask.prototype.isAllFull = function () {
    const d = this.data;
    for (let i = 0; i < d.length; i++) if (d[i] !== 255) return false;
    return true;
  };

  GrayMask.prototype.getBounds = function () {
    const w = this.width, h = this.height, d = this.data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (d[row + x] !== 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  };

  // Capture 64x64 tiles of a GrayMask for swap-in-place undo
  function captureMaskTiles(mask, tileIndices, tilesX) {
    const w = mask.width, h = mask.height, src = mask.data;
    const entries = [];
    let bytes = 0;
    for (let i = 0; i < tileIndices.length; i++) {
      const idx = tileIndices[i];
      const tx = idx % tilesX;
      const ty = (idx / tilesX) | 0;
      const rx = tx * TILE_SIZE;
      const ry = ty * TILE_SIZE;
      const rw = Math.min(TILE_SIZE, w - rx);
      const rh = Math.min(TILE_SIZE, h - ry);
      const buf = new Uint8ClampedArray(rw * rh);
      for (let row = 0; row < rh; row++) {
        const sOff = (ry + row) * w + rx;
        buf.set(src.subarray(sOff, sOff + rw), row * rw);
      }
      entries.push({ idx, x: rx, y: ry, w: rw, h: rh, data: buf });
      bytes += buf.byteLength;
    }
    return { entries, bytes };
  }

  function swapMaskTilesInPlace(mask, tileEntries) {
    const w = mask.width, dst = mask.data;
    let minX = w, minY = mask.height, maxX = 0, maxY = 0;
    for (let i = 0; i < tileEntries.length; i++) {
      const t = tileEntries[i];
      const saved = t.data;
      const tmp = new Uint8ClampedArray(t.w);
      for (let row = 0; row < t.h; row++) {
        const dOff = (t.y + row) * w + t.x;
        const sOff = row * t.w;
        tmp.set(dst.subarray(dOff, dOff + t.w));
        dst.set(saved.subarray(sOff, sOff + t.w), dOff);
        saved.set(tmp, sOff);
      }
      if (t.x < minX) minX = t.x;
      if (t.y < minY) minY = t.y;
      if (t.x + t.w > maxX) maxX = t.x + t.w;
      if (t.y + t.h > maxY) maxY = t.y + t.h;
    }
    mask.rev++;
    if (maxX <= minX || maxY <= minY) return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  // Paint a floating-point stroke coverage mask onto an 8-bit GrayMask in place (matching live mask preview).
  // targetVal is 0..255 (e.g., lightness of current colour; 0 when erasing to hide).
  function applyStrokeMaskToGrayMask(grayMask, strokeMask, touchedTiles, tilesX, targetVal, strokeOpacity) {
    const w = grayMask.width, h = grayMask.height, dst = grayMask.data;
    const tv = Math.max(0, Math.min(255, targetVal));
    for (let i = 0; i < touchedTiles.length; i++) {
      const idx = touchedTiles[i];
      const tx = idx % tilesX;
      const ty = (idx / tilesX) | 0;
      const rx = tx * TILE_SIZE;
      const ry = ty * TILE_SIZE;
      const rw = Math.min(TILE_SIZE, w - rx);
      const rh = Math.min(TILE_SIZE, h - ry);
      for (let y = ry; y < ry + rh; y++) {
        let off = y * w + rx;
        const end = off + rw;
        for (; off < end; off++) {
          const cov = strokeMask[off];
          if (cov === 0) continue;
          const a = cov * strokeOpacity;
          const cur = dst[off];
          dst[off] = Math.round(cur + (tv - cur) * a);
        }
      }
    }
    grayMask.rev++;
  }

  const api = {
    TILE_SIZE,
    GrayMask,
    captureMaskTiles,
    swapMaskTilesInPlace,
    applyStrokeMaskToGrayMask
  };
  ns.mask = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
