(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const Doc = ns.document;
  const TILE_SIZE = Doc.TILE_SIZE;

  function captureTiles(layer, tileIndices, tilesX) {
    const w = layer.width;
    const h = layer.height;
    const src = layer.pixels;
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
      const buf = new Uint8ClampedArray(rw * rh * 4);
      const rowBytes = rw * 4;
      for (let row = 0; row < rh; row++) {
        const sOff = ((ry + row) * w + rx) * 4;
        buf.set(src.subarray(sOff, sOff + rowBytes), row * rowBytes);
      }
      entries.push({ idx, x: rx, y: ry, w: rw, h: rh, data: buf });
      bytes += buf.byteLength;
    }
    return { entries, bytes };
  }

  // Swap saved tile buffers with layer's live pixels in place (half the memory of before+after copies, exact undo & redo)
  function swapTilesInPlace(layer, tileEntries) {
    const w = layer.width;
    const px = layer.pixels;
    let dirty = null;

    for (let i = 0; i < tileEntries.length; i++) {
      const t = tileEntries[i];
      const saved = t.data;
      const rowBytes = t.w * 4;
      const tmp = new Uint8ClampedArray(rowBytes);
      for (let row = 0; row < t.h; row++) {
        const pOff = ((t.y + row) * w + t.x) * 4;
        const sOff = row * rowBytes;
        tmp.set(px.subarray(pOff, pOff + rowBytes));
        px.set(saved.subarray(sOff, sOff + rowBytes), pOff);
        saved.set(tmp, sOff);
      }
      dirty = Doc.unionRect(dirty, { x: t.x, y: t.y, w: t.w, h: t.h });
    }
    return dirty;
  }

  function findNonEmptyTiles(layer, tilesX, tilesY) {
    const w = layer.width;
    const h = layer.height;
    const px = layer.pixels;
    const indices = [];
    for (let ty = 0; ty < tilesY; ty++) {
      const ry = ty * TILE_SIZE;
      const rh = Math.min(TILE_SIZE, h - ry);
      for (let tx = 0; tx < tilesX; tx++) {
        const rx = tx * TILE_SIZE;
        const rw = Math.min(TILE_SIZE, w - rx);
        let nonZero = false;
        for (let y = ry; y < ry + rh && !nonZero; y++) {
          let off = (y * w + rx) * 4 + 3;
          const end = off + rw * 4;
          for (; off < end; off += 4) {
            if (px[off] !== 0) { nonZero = true; break; }
          }
        }
        if (nonZero) indices.push(ty * tilesX + tx);
      }
    }
    return indices;
  }

  function HistoryManager(doc, options) {
    const o = options || {};
    this.doc = doc;
    this.budgetBytes = o.budgetBytes !== undefined ? o.budgetBytes : (512 * 1024 * 1024);
    this.undoStack = [];
    this.redoStack = [];
    this.totalBytes = 0;
    this.peakBytes = 0;
    this.droppedCount = 0;
    this.changeCounter = 0;
    this.hasUnsavedChanges = false;
  }

  HistoryManager.prototype._recomputeBytes = function () {
    let sum = 0;
    for (let i = 0; i < this.undoStack.length; i++) sum += this.undoStack[i].bytes;
    for (let i = 0; i < this.redoStack.length; i++) sum += this.redoStack[i].bytes;
    this.totalBytes = sum;
    if (sum > this.peakBytes) this.peakBytes = sum;
  };

  HistoryManager.prototype._enforceBudget = function () {
    this._recomputeBytes();
    while (this.totalBytes > this.budgetBytes && this.undoStack.length > 0) {
      const dropped = this.undoStack.shift();
      this.totalBytes -= dropped.bytes;
      this.droppedCount += 1;
    }
    // If redo stack alone exceeds budget (e.g. budget lowered mid-session), trim oldest redo too
    while (this.totalBytes > this.budgetBytes && this.redoStack.length > 0) {
      const dropped = this.redoStack.shift();
      this.totalBytes -= dropped.bytes;
      this.droppedCount += 1;
    }
  };

  HistoryManager.prototype.push = function (entry) {
    this.redoStack.length = 0;
    this.undoStack.push(entry);
    this.changeCounter += 1;
    this.hasUnsavedChanges = true;
    this._enforceBudget();
  };

  HistoryManager.prototype.canUndo = function () {
    return !this.doc.strokeActive && this.undoStack.length > 0;
  };

  HistoryManager.prototype.canRedo = function () {
    return !this.doc.strokeActive && this.redoStack.length > 0;
  };

  HistoryManager.prototype._applyStep = function (step, isUndo) {
    const doc = this.doc;
    let dirtyRect = null;
    const dirtyLayerIds = [];

    if (step.kind === 'tiles') {
      const layer = doc.getLayerById(step.layerId);
      if (layer) {
        dirtyRect = swapTilesInPlace(layer, step.tiles);
        dirtyLayerIds.push(layer.id);
      }
      doc.activeLayerId = isUndo ? step.prevActiveId : step.nextActiveId;
    } else if (step.kind === 'addLayer') {
      if (isUndo) {
        const idx = doc.layers.findIndex(l => l.id === step.layer.id);
        if (idx >= 0) doc.layers.splice(idx, 1);
        // Layer buffer is now held ONLY by history (charge its buffer to budget)
        step.bytes = step.layer.pixels.byteLength;
        doc.activeLayerId = step.prevActiveId;
      } else {
        const ins = Math.max(0, Math.min(doc.layers.length, step.index));
        doc.layers.splice(ins, 0, step.layer);
        step.bytes = 128; // live layer owned by doc again
        doc.activeLayerId = step.nextActiveId;
        dirtyLayerIds.push(step.layer.id);
      }
      dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
    } else if (step.kind === 'deleteLayer') {
      if (isUndo) {
        const ins = Math.max(0, Math.min(doc.layers.length, step.index));
        doc.layers.splice(ins, 0, step.layer);
        step.bytes = 128; // restored to live doc
        doc.activeLayerId = step.prevActiveId;
        dirtyLayerIds.push(step.layer.id);
      } else {
        const idx = doc.layers.findIndex(l => l.id === step.layer.id);
        if (idx >= 0) doc.layers.splice(idx, 1);
        // Deleted layer's whole buffer is kept alive solely by history (L7!)
        step.bytes = step.layer.pixels.byteLength;
        doc.activeLayerId = step.nextActiveId;
      }
      dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
    } else if (step.kind === 'reorderLayer') {
      const idx = doc.layers.findIndex(l => l.id === step.layerId);
      if (idx >= 0) {
        const [lay] = doc.layers.splice(idx, 1);
        const target = isUndo ? step.fromIndex : step.toIndex;
        doc.layers.splice(Math.max(0, Math.min(doc.layers.length, target)), 0, lay);
      }
      doc.activeLayerId = isUndo ? step.prevActiveId : step.nextActiveId;
      dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
    } else if (step.kind === 'layerProp') {
      const layer = doc.getLayerById(step.layerId);
      if (layer) {
        layer[step.prop] = isUndo ? step.oldValue : step.newValue;
        if (step.prop === 'opacity' || step.prop === 'visible') {
          dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
        }
      }
      doc.activeLayerId = isUndo ? step.prevActiveId : step.nextActiveId;
    }

    if (dirtyRect) doc.markDirty(dirtyRect);
    return { dirtyRect, dirtyLayerIds, step };
  };

  HistoryManager.prototype.undo = function () {
    if (!this.canUndo()) return null;
    const step = this.undoStack.pop();
    const res = this._applyStep(step, true);
    this.redoStack.push(step);
    this._enforceBudget();
    return res;
  };

  HistoryManager.prototype.redo = function () {
    if (!this.canRedo()) return null;
    const step = this.redoStack.pop();
    const res = this._applyStep(step, false);
    this.undoStack.push(step);
    this._enforceBudget();
    return res;
  };

  // High-level document mutations that record history cleanly
  HistoryManager.prototype.commitActiveStroke = function () {
    const doc = this.doc;
    const layer = doc.getActiveLayer();
    if (!layer || doc.touchedTiles.length === 0) {
      doc.strokeActive = false;
      return { tilesCommitted: 0, layerId: layer ? layer.id : null };
    }
    const touched = doc.touchedTiles.slice();
    const before = captureTiles(layer, touched, doc.tilesX);
    const info = doc.commitStroke();
    this.push({
      kind: 'tiles',
      label: 'Stroke',
      layerId: layer.id,
      tiles: before.entries,
      bytes: before.bytes,
      prevActiveId: layer.id,
      nextActiveId: layer.id
    });
    return { tilesCommitted: info.tilesCommitted, layerId: layer.id, undoBytes: before.bytes };
  };

  HistoryManager.prototype.checkEditPermission = function (op) {
    const layer = this.doc.getActiveLayer();
    if (!layer) return { ok: false, reason: 'No active layer selected', layerId: null };
    if (!layer.visible) return { ok: false, reason: `Layer "${layer.name}" is hidden`, layerId: layer.id };
    if (layer.locked) return { ok: false, reason: `Layer "${layer.name}" is locked`, layerId: layer.id };
    if (layer.alphaLock && (op === 'erase' || op === 'clear')) {
      return { ok: false, reason: `Layer "${layer.name}" has alpha lock enabled`, layerId: layer.id };
    }
    return { ok: true, reason: '', layerId: layer.id };
  };

  HistoryManager.prototype.clearActiveLayer = function () {
    const perm = this.checkEditPermission('clear');
    if (!perm.ok) return perm;
    const doc = this.doc;
    const layer = doc.getActiveLayer();
    const nonEmpty = findNonEmptyTiles(layer, doc.tilesX, doc.tilesY);
    if (nonEmpty.length === 0) return { ok: true, changed: false, layerId: layer.id };

    const before = captureTiles(layer, nonEmpty, doc.tilesX);
    layer.pixels.fill(0);
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'tiles',
      label: 'Clear layer',
      layerId: layer.id,
      tiles: before.entries,
      bytes: before.bytes,
      prevActiveId: layer.id,
      nextActiveId: layer.id
    });
    return { ok: true, changed: true, layerId: layer.id };
  };

  HistoryManager.prototype.addLayerAboveActive = function (name, prefilledLayer) {
    const doc = this.doc;
    const prevActiveId = doc.activeLayerId;
    const curIdx = doc.layers.findIndex(l => l.id === prevActiveId);
    const insertIdx = curIdx >= 0 ? curIdx + 1 : doc.layers.length;
    const lay = prefilledLayer || new Doc.PaintLayer(doc.width, doc.height, name || ('Layer ' + (doc.layers.length + 1)));
    doc.layers.splice(insertIdx, 0, lay);
    doc.activeLayerId = lay.id;
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'addLayer',
      label: prefilledLayer ? 'Import/Duplicate layer' : 'Add layer',
      layer: lay,
      index: insertIdx,
      bytes: 128,
      prevActiveId,
      nextActiveId: lay.id
    });
    return lay;
  };

  HistoryManager.prototype.duplicateActiveLayer = function () {
    const doc = this.doc;
    const src = doc.getActiveLayer();
    if (!src) return null;
    const copy = new Doc.PaintLayer(doc.width, doc.height, src.name + ' copy');
    copy.pixels.set(src.pixels);
    copy.opacity = src.opacity;
    copy.visible = src.visible;
    copy.locked = false;
    copy.alphaLock = src.alphaLock;
    return this.addLayerAboveActive(copy.name, copy);
  };

  HistoryManager.prototype.deleteActiveLayer = function () {
    const doc = this.doc;
    const curIdx = doc.layers.findIndex(l => l.id === doc.activeLayerId);
    if (curIdx < 0) return { ok: false, reason: 'No active layer' };
    const [removed] = doc.layers.splice(curIdx, 1);
    const nextLayer = doc.layers[Math.min(curIdx, doc.layers.length - 1)] || null;
    const nextActiveId = nextLayer ? nextLayer.id : null;
    doc.activeLayerId = nextActiveId;
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'deleteLayer',
      label: 'Delete layer',
      layer: removed,
      index: curIdx,
      // Whole layer buffer is kept alive by history -> charge full byteLength (L7!)
      bytes: removed.pixels.byteLength,
      prevActiveId: removed.id,
      nextActiveId
    });
    return { ok: true, removedId: removed.id };
  };

  HistoryManager.prototype.reorderLayer = function (layerId, toIndex) {
    const doc = this.doc;
    const fromIndex = doc.layers.findIndex(l => l.id === layerId);
    if (fromIndex < 0) return false;
    const clampedTo = Math.max(0, Math.min(doc.layers.length - 1, toIndex));
    if (fromIndex === clampedTo) return false;
    const [lay] = doc.layers.splice(fromIndex, 1);
    doc.layers.splice(clampedTo, 0, lay);
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'reorderLayer',
      label: 'Reorder layer',
      layerId,
      fromIndex,
      toIndex: clampedTo,
      bytes: 64,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId
    });
    return true;
  };

  HistoryManager.prototype.setLayerProp = function (layerId, prop, newValue, explicitOldValue) {
    const doc = this.doc;
    const layer = doc.getLayerById(layerId);
    if (!layer) return false;
    const oldValue = explicitOldValue !== undefined ? explicitOldValue : layer[prop];
    if (oldValue === newValue) return false;
    layer[prop] = newValue;
    if (prop === 'opacity' || prop === 'visible') {
      doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    }
    this.push({
      kind: 'layerProp',
      label: 'Change ' + prop,
      layerId,
      prop,
      oldValue,
      newValue,
      bytes: 64,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId
    });
    return true;
  };

  // Import an image (HTMLImageElement, ImageBitmap, or HTMLCanvasElement) into a new centered layer
  // Preserves PNG transparency; scales down proportionally if larger than document; 1 undo step.
  HistoryManager.prototype.importImageAsLayer = function (imgSource, name) {
    const doc = this.doc;
    const srcW = imgSource.naturalWidth || imgSource.width || 0;
    const srcH = imgSource.naturalHeight || imgSource.height || 0;
    if (srcW <= 0 || srcH <= 0) throw new Error('Invalid image dimensions');

    let drawW = srcW;
    let drawH = srcH;
    if (srcW > doc.width || srcH > doc.height) {
      const s = Math.min(doc.width / srcW, doc.height / srcH);
      drawW = Math.max(1, Math.round(srcW * s));
      drawH = Math.max(1, Math.round(srcH * s));
    }
    const offX = Math.floor((doc.width - drawW) * 0.5);
    const offY = Math.floor((doc.height - drawH) * 0.5);

    const tmpCanvas = document.createElement('canvas');
    tmpCanvas.width = drawW;
    tmpCanvas.height = drawH;
    const tCtx = tmpCanvas.getContext('2d');
    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = 'high';
    tCtx.drawImage(imgSource, 0, 0, drawW, drawH);
    const imgData = tCtx.getImageData(0, 0, drawW, drawH).data;

    const lay = new Doc.PaintLayer(doc.width, doc.height, name || 'Imported image');
    const dst = lay.pixels;
    const dw = doc.width;
    // Convert straight-alpha ImageData into 8-bit premultiplied RGBA
    for (let y = 0; y < drawH; y++) {
      let sOff = y * drawW * 4;
      let dOff = ((offY + y) * dw + offX) * 4;
      for (let x = 0; x < drawW; x++, sOff += 4, dOff += 4) {
        const a = imgData[sOff + 3];
        if (a === 0) continue;
        if (a === 255) {
          dst[dOff] = imgData[sOff];
          dst[dOff + 1] = imgData[sOff + 1];
          dst[dOff + 2] = imgData[sOff + 2];
          dst[dOff + 3] = 255;
        } else {
          const af = a / 255;
          dst[dOff] = Math.round(imgData[sOff] * af);
          dst[dOff + 1] = Math.round(imgData[sOff + 1] * af);
          dst[dOff + 2] = Math.round(imgData[sOff + 2] * af);
          dst[dOff + 3] = a;
        }
      }
    }
    return this.addLayerAboveActive(lay.name, lay);
  };

  // Render a layer thumbnail (40x30 or custom) without allocating full-doc buffers
  function renderLayerThumbnail(layer, thumbCanvas) {
    const tw = thumbCanvas.width;
    const th = thumbCanvas.height;
    const ctx = thumbCanvas.getContext('2d');
    const img = ctx.createImageData(tw, th);
    const out = img.data;
    const src = layer.pixels;
    const sw = layer.width;
    const sh = layer.height;
    const stepX = sw / tw;
    const stepY = sh / th;

    for (let ty = 0; ty < th; ty++) {
      const sy = Math.min(sh - 1, Math.floor((ty + 0.5) * stepY));
      for (let tx = 0; tx < tw; tx++) {
        const sx = Math.min(sw - 1, Math.floor((tx + 0.5) * stepX));
        const sOff = (sy * sw + sx) * 4;
        const dOff = (ty * tw + tx) * 4;
        const a = src[sOff + 3];
        // Checkerboard background behind thumbnail transparency
        const bg = (((tx >> 2) + (ty >> 2)) & 1) === 0 ? 210 : 242;
        if (a === 0) {
          out[dOff] = bg; out[dOff + 1] = bg; out[dOff + 2] = bg; out[dOff + 3] = 255;
        } else {
          const inv = 1 - a / 255;
          out[dOff] = Math.min(255, Math.round(src[sOff] + bg * inv));
          out[dOff + 1] = Math.min(255, Math.round(src[sOff + 1] + bg * inv));
          out[dOff + 2] = Math.min(255, Math.round(src[sOff + 2] + bg * inv));
          out[dOff + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const api = { HistoryManager, captureTiles, swapTilesInPlace, renderLayerThumbnail };
  ns.history = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
