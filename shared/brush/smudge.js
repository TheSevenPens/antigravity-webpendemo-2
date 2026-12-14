(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const TILE_SIZE = 64;

  function clamp01(v) {
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  function clampByte(v) {
    return v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0;
  }

  // Reusable per-arm smudge/blender carrier state (supports multi-arm symmetry independently — 10-stabilisers-and-symmetry.md)
  function SmudgeCarrier() {
    this.hasCarry = false;
    this.side = 0;
    this.rgba = new Float32Array(0); // premultiplied 0..255 (side * side * 4)
    this.gray = new Float32Array(0); // 1-channel 0..255 for painting on masks
  }

  SmudgeCarrier.prototype.reset = function () {
    this.hasCarry = false;
    this.side = 0;
  };

  SmudgeCarrier.prototype.ensureSize = function (side, isMask) {
    if (isMask) {
      const need = side * side;
      if (this.gray.length < need) this.gray = new Float32Array(need);
    } else {
      const need = side * side * 4;
      if (this.rgba.length < need) this.rgba = new Float32Array(need);
    }
    this.side = side;
  };

  // Resample previous carried patch if radius changed mid-stroke (e.g. pressure-driven size)
  function resizeCarryPatch(carrier, newSide, isMask) {
    const oldSide = carrier.side;
    if (oldSide === newSide || oldSide <= 0) {
      carrier.ensureSize(newSide, isMask);
      return;
    }
    if (isMask) {
      const tmp = new Float32Array(newSide * newSide);
      const src = carrier.gray;
      const scale = oldSide / newSide;
      for (let y = 0; y < newSide; y++) {
        const sy = Math.min(oldSide - 1, Math.floor((y + 0.5) * scale));
        for (let x = 0; x < newSide; x++) {
          const sx = Math.min(oldSide - 1, Math.floor((x + 0.5) * scale));
          tmp[y * newSide + x] = src[sy * oldSide + sx];
        }
      }
      carrier.ensureSize(newSide, true);
      carrier.gray.set(tmp);
    } else {
      const tmp = new Float32Array(newSide * newSide * 4);
      const src = carrier.rgba;
      const scale = oldSide / newSide;
      for (let y = 0; y < newSide; y++) {
        const sy = Math.min(oldSide - 1, Math.floor((y + 0.5) * scale));
        for (let x = 0; x < newSide; x++) {
          const sx = Math.min(oldSide - 1, Math.floor((x + 0.5) * scale));
          const so = (sy * oldSide + sx) * 4;
          const doff = (y * newSide + x) * 4;
          tmp[doff] = src[so]; tmp[doff + 1] = src[so + 1]; tmp[doff + 2] = src[so + 2]; tmp[doff + 3] = src[so + 3];
        }
      }
      carrier.ensureSize(newSide, false);
      carrier.rgba.set(tmp);
    }
  }

  // SmudgeSession manages direct-layer / direct-mask pixel edits with before-first-touch 64x64 tile undo snapshots (M43, SM1-SM5).
  function SmudgeSession(doc, history) {
    this.doc = doc;
    this.history = history || null;
    this.active = false;
    this.nodeId = null;
    this.target = 'layer';
    this.savedTiles = new Map(); // tileIdx -> { idx, x, y, w, h, data: Uint8ClampedArray }
    this.savedBytes = 0;
    this.carriers = []; // one SmudgeCarrier per symmetry arm
    // Reusable composite sample scratch for sampleAll === true
    this._compData = new Uint8ClampedArray(0);
    this._compImg = { width: 0, height: 0, data: this._compData };
  }

  SmudgeSession.prototype.setDocument = function (doc, history) {
    this.doc = doc;
    this.history = history || null;
  };

  SmudgeSession.prototype.begin = function (opts) {
    const o = opts || {};
    const doc = this.doc;
    const node = doc.getActiveLayer();
    if (!node) return false;
    this.active = true;
    this.nodeId = node.id;
    this.target = o.target || doc.paintTarget || 'layer';
    this.savedTiles.clear();
    this.savedBytes = 0;
    this.carriers.length = 0;
    return true;
  };

  SmudgeSession.prototype._getCarrier = function (armIndex) {
    const idx = armIndex || 0;
    while (this.carriers.length <= idx) this.carriers.push(new SmudgeCarrier());
    return this.carriers[idx];
  };

  // Capture pristine 64x64 tiles BEFORE the first dab writes to them (8-smudge-and-mixing.md)
  SmudgeSession.prototype._saveTouchedTilesBeforeWrite = function (minX, minY, maxX, maxY) {
    const doc = this.doc;
    const node = doc.getLayerById(this.nodeId);
    if (!node) return;
    const tx0 = Math.floor(minX / TILE_SIZE);
    const ty0 = Math.floor(minY / TILE_SIZE);
    const tx1 = Math.floor((maxX - 1) / TILE_SIZE);
    const ty1 = Math.floor((maxY - 1) / TILE_SIZE);
    const txCount = doc.tilesX;
    const isMask = this.target === 'mask';
    const w = doc.width, h = doc.height;

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const idx = ty * txCount + tx;
        if (this.savedTiles.has(idx)) continue;
        const rx = tx * TILE_SIZE, ry = ty * TILE_SIZE;
        const rw = Math.min(TILE_SIZE, w - rx), rh = Math.min(TILE_SIZE, h - ry);
        if (isMask && node.mask) {
          const src = node.mask.data;
          const buf = new Uint8ClampedArray(rw * rh);
          for (let row = 0; row < rh; row++) {
            const sOff = (ry + row) * w + rx;
            buf.set(src.subarray(sOff, sOff + rw), row * rw);
          }
          this.savedTiles.set(idx, { idx, x: rx, y: ry, w: rw, h: rh, data: buf });
          this.savedBytes += buf.byteLength;
        } else if (node.kind === 'layer') {
          const src = node.pixels;
          const buf = new Uint8ClampedArray(rw * rh * 4);
          const rowBytes = rw * 4;
          for (let row = 0; row < rh; row++) {
            const sOff = ((ry + row) * w + rx) * 4;
            buf.set(src.subarray(sOff, sOff + rowBytes), row * rowBytes);
          }
          this.savedTiles.set(idx, { idx, x: rx, y: ry, w: rw, h: rh, data: buf });
          this.savedBytes += buf.byteLength;
        }
      }
    }
  };

  // Sample dab rect from full document composite when sampleAll === true (reads document data, NEVER screen canvas!)
  SmudgeSession.prototype._sampleCompositeRect = function (minX, minY, rw, rh) {
    const need = rw * rh * 4;
    if (this._compData.length < need) {
      this._compData = new Uint8ClampedArray(need);
    }
    this._compImg.width = rw;
    this._compImg.height = rh;
    this._compImg.data = this._compData;
    this.doc.composeToImageData(this._compImg, minX, minY, rw, rh, this.doc.paperVisible);
    return this._compData;
  };

  // Stamp one smudge/blender dab directly into the active layer (or mask) at (cx, cy).
  // opts: { radius, strength, length, hardness, sampleAll, colorRate, color: {r,g,b}, armIndex, tipEvalFn, texEvalFn }
  SmudgeSession.prototype.stampDab = function (cx, cy, opts) {
    if (!this.active) return null;
    const o = opts || {};
    const doc = this.doc;
    const node = doc.getLayerById(this.nodeId);
    if (!node) return null;

    const radius = o.radius || 0;
    if (radius <= 0) return null;
    const strength = clamp01(o.strength !== undefined ? o.strength : 0.7);
    const length = clamp01(o.length !== undefined ? o.length : 0.75);
    const colorRate = clamp01(o.colorRate || 0);
    const hardness = o.hardness !== undefined ? clamp01(o.hardness) : 0.4;
    const sampleAll = Boolean(o.sampleAll);
    const brushR = (o.color ? o.color.r : 0) * 255;
    const brushG = (o.color ? o.color.g : 0) * 255;
    const brushB = (o.color ? o.color.b : 0) * 255;
    const tipEval = o.tipEvalFn || null;
    const texEval = o.texEvalFn || null;

    const outer = radius + 0.5;
    const minX = Math.max(0, Math.floor(cx - outer));
    const minY = Math.max(0, Math.floor(cy - outer));
    const maxX = Math.min(doc.width, Math.ceil(cx + outer));
    const maxY = Math.min(doc.height, Math.ceil(cy + outer));
    if (maxX <= minX || maxY <= minY) return null;

    const rw = maxX - minX;
    const rh = maxY - minY;
    const side = Math.max(2, Math.ceil(outer * 2) + 1);
    const halfSide = side * 0.5;
    const isMask = this.target === 'mask';
    const carrier = this._getCarrier(o.armIndex || 0);
    const isFirstDab = !carrier.hasCarry;

    // If pure smudge at strength 0, nothing changes (SM1!)
    if (strength <= 0 && !isFirstDab) return null;

    // Save pristine tiles BEFORE mutating pixels (for exact undo!)
    if (strength > 0) {
      this._saveTouchedTilesBeforeWrite(minX, minY, maxX, maxY);
    }

    if (isFirstDab) {
      carrier.ensureSize(side, isMask);
      if (isMask) carrier.gray.fill(0);
      else carrier.rgba.fill(0);
    } else if (carrier.side !== side) {
      resizeCarryPatch(carrier, side, isMask);
    }

    const sel = doc.selectionMask && doc.selectionMask.enabled ? doc.selectionMask.data : null;
    const w = doc.width;
    const outerSq = outer * outer;
    const coreR = Math.max(0, (radius - 0.5) * hardness);
    const coreSq = coreR * coreR;
    const invSpan = 1 / Math.max(1e-6, outer - coreR);

    // Mask smudging (1-channel 0..255)
    if (isMask) {
      if (!node.mask) return null;
      const md = node.mask.data;
      const cBuf = carrier.gray;
      const brushGray = 0.3 * brushR + 0.59 * brushG + 0.11 * brushB;
      for (let py = minY; py < maxY; py++) {
        const dy = (py + 0.5) - cy;
        const dySq = dy * dy;
        const rem = outerSq - dySq;
        if (rem <= 0) continue;
        const dxSpan = Math.sqrt(rem);
        const rMinX = Math.max(minX, Math.floor(cx - dxSpan));
        const rMaxX = Math.min(maxX, Math.ceil(cx + dxSpan));
        const pyPatch = Math.max(0, Math.min(side - 1, Math.floor(dy + halfSide)));
        const pRow = pyPatch * side;
        const docRow = py * w;
        for (let px = rMinX; px < rMaxX; px++) {
          const dx = (px + 0.5) - cx;
          const distSq = dx * dx + dySq;
          if (distSq >= outerSq) continue;
          const docIdx = docRow + px;
          const sMul = sel ? sel[docIdx] / 255 : 1;
          if (sMul === 0) continue;
          let cov;
          if (tipEval) cov = tipEval(dx, dy);
          else if (distSq <= coreSq) cov = 1;
          else {
            const tc = clamp01((outer - Math.sqrt(distSq)) * invSpan);
            cov = tc * tc * (3 - 2 * tc);
          }
          if (texEval) cov *= texEval(px, py);
          cov *= sMul;
          if (cov <= 0) continue;

          const pxPatch = Math.max(0, Math.min(side - 1, Math.floor(dx + halfSide)));
          const cIdx = pRow + pxPatch;
          const fresh = md[docIdx];
          if (isFirstDab) {
            let cv = fresh;
            if (colorRate > 0) cv = cv + (brushGray - cv) * colorRate;
            cBuf[cIdx] = cv;
            if (colorRate > 0 && strength > 0) {
              md[docIdx] = clampByte(fresh + (cv - fresh) * strength * cov);
            }
          } else {
            const putW = strength * cov;
            if (putW > 0) {
              const nv = fresh + (cBuf[cIdx] - fresh) * putW;
              md[docIdx] = clampByte(nv);
              let picked = fresh + (cBuf[cIdx] - fresh) * length;
              if (colorRate > 0) picked = picked + (brushGray - picked) * colorRate;
              cBuf[cIdx] = picked;
            }
          }
        }
      }
      carrier.hasCarry = true;
      if (strength > 0) {
        const rect = { x: minX, y: minY, w: rw, h: rh };
        doc.markDirty(rect);
        return rect;
      }
      return null;
    }

    // Layer RGBA smudging (premultiplied 4-channel mixing — SM1..SM5, M43!)
    if (node.kind !== 'layer') return null;
    const lp = node.pixels;
    const alphaLock = node.alphaLock;
    const cBuf = carrier.rgba;
    const compSrc = sampleAll ? this._sampleCompositeRect(minX, minY, rw, rh) : null;

    for (let py = minY; py < maxY; py++) {
      const dy = (py + 0.5) - cy;
      const dySq = dy * dy;
      const rem = outerSq - dySq;
      if (rem <= 0) continue;
      const dxSpan = Math.sqrt(rem);
      const rMinX = Math.max(minX, Math.floor(cx - dxSpan));
      const rMaxX = Math.min(maxX, Math.ceil(cx + dxSpan));
      const pyPatch = Math.max(0, Math.min(side - 1, Math.floor(dy + halfSide)));
      const pRow = pyPatch * side;
      const docRow = py * w;
      const compRow = (py - minY) * rw;

      for (let px = rMinX; px < rMaxX; px++) {
        const dx = (px + 0.5) - cx;
        const distSq = dx * dx + dySq;
        if (distSq >= outerSq) continue;
        const docIdx = docRow + px;
        const sMul = sel ? sel[docIdx] / 255 : 1;
        if (sMul === 0) continue;

        let cov;
        if (tipEval) cov = tipEval(dx, dy);
        else if (distSq <= coreSq) cov = 1;
        else {
          const tc = clamp01((outer - Math.sqrt(distSq)) * invSpan);
          cov = tc * tc * (3 - 2 * tc);
        }
        if (texEval) cov *= texEval(px, py);
        cov *= sMul;
        if (cov <= 0) continue;

        const pxPatch = Math.max(0, Math.min(side - 1, Math.floor(dx + halfSide)));
        const cOff = (pRow + pxPatch) * 4;
        const lOff = docIdx * 4;
        const lR = lp[lOff], lG = lp[lOff + 1], lB = lp[lOff + 2], lA = lp[lOff + 3];

        // Fresh sample: from composite (straight -> premul) if sampleAll, else directly from current layer (already premul!)
        let fR, fG, fB, fA;
        if (compSrc) {
          const co = (compRow + (px - minX)) * 4;
          fA = compSrc[co + 3];
          const af = fA / 255;
          fR = compSrc[co] * af;
          fG = compSrc[co + 1] * af;
          fB = compSrc[co + 2] * af;
        } else {
          fR = lR; fG = lG; fB = lB; fA = lA;
        }

        if (isFirstDab) {
          let cr = fR, cg = fG, cb = fB, ca = fA;
          if (colorRate > 0) {
            cr = cr + (brushR - cr) * colorRate;
            cg = cg + (brushG - cg) * colorRate;
            cb = cb + (brushB - cb) * colorRate;
            ca = ca + (255 - ca) * colorRate;
          }
          cBuf[cOff] = cr; cBuf[cOff + 1] = cg; cBuf[cOff + 2] = cb; cBuf[cOff + 3] = ca;
          if (colorRate > 0 && strength > 0) {
            const putW = strength * cov;
            if (!alphaLock) {
              lp[lOff] = clampByte(lR + (cr - lR) * putW);
              lp[lOff + 1] = clampByte(lG + (cg - lG) * putW);
              lp[lOff + 2] = clampByte(lB + (cb - lB) * putW);
              lp[lOff + 3] = clampByte(lA + (ca - lA) * putW);
            } else if (lA > 0) {
              const scale = lA / Math.max(1e-6, ca);
              lp[lOff] = clampByte(lR + (cr * scale - lR) * putW);
              lp[lOff + 1] = clampByte(lG + (cg * scale - lG) * putW);
              lp[lOff + 2] = clampByte(lB + (cb * scale - lB) * putW);
            }
          }
        } else {
          const cr = cBuf[cOff], cg = cBuf[cOff + 1], cb = cBuf[cOff + 2], ca = cBuf[cOff + 3];
          const putW = strength * cov;
          let nR = lR, nG = lG, nB = lB, nA = lA;
          if (putW > 0) {
            if (!alphaLock) {
              nR = lR + (cr - lR) * putW;
              nG = lG + (cg - lG) * putW;
              nB = lB + (cb - lB) * putW;
              nA = lA + (ca - lA) * putW;
              lp[lOff] = clampByte(nR);
              lp[lOff + 1] = clampByte(nG);
              lp[lOff + 2] = clampByte(nB);
              lp[lOff + 3] = clampByte(nA);
            } else if (lA > 0) {
              const scale = ca > 0 ? (lA / ca) : 0;
              nR = lR + (cr * scale - lR) * putW;
              nG = lG + (cg * scale - lG) * putW;
              nB = lB + (cb * scale - lB) * putW;
              lp[lOff] = clampByte(nR);
              lp[lOff + 1] = clampByte(nG);
              lp[lOff + 2] = clampByte(nB);
            }
          }
          // Step 2: Pick up fresh (what was under the dab before this dab wrote, or composite if sampleAll) mixed with carried by length
          let nextR = fR + (cr - fR) * length;
          let nextG = fG + (cg - fG) * length;
          let nextB = fB + (cb - fB) * length;
          let nextA = fA + (ca - fA) * length;
          if (colorRate > 0) {
            nextR = nextR + (brushR - nextR) * colorRate;
            nextG = nextG + (brushG - nextG) * colorRate;
            nextB = nextB + (brushB - nextB) * colorRate;
            nextA = nextA + (255 - nextA) * colorRate;
          }
          cBuf[cOff] = nextR; cBuf[cOff + 1] = nextG; cBuf[cOff + 2] = nextB; cBuf[cOff + 3] = nextA;
        }
      }
    }

    carrier.hasCarry = true;
    if (strength > 0) {
      const rect = { x: minX, y: minY, w: rw, h: rh };
      doc.markDirty(rect);
      return rect;
    }
    return null;
  };

  SmudgeSession.prototype.commit = function () {
    if (!this.active) return { tilesCommitted: 0, undoBytes: 0, layerId: null };
    this.active = false;
    const count = this.savedTiles.size;
    if (count === 0) return { tilesCommitted: 0, undoBytes: 0, layerId: null };
    const entries = Array.from(this.savedTiles.values());
    const bytes = this.savedBytes;
    this.savedTiles.clear();
    this.savedBytes = 0;
    if (this.history) {
      this.history.push({
        kind: this.target === 'mask' ? 'maskTiles' : 'layerTiles',
        nodeId: this.nodeId,
        tiles: entries,
        bytes,
        prevActiveId: this.doc.activeLayerId,
        nextActiveId: this.doc.activeLayerId,
        prevTarget: this.target,
        nextTarget: this.target
      });
    }
    return { tilesCommitted: count, undoBytes: bytes, layerId: this.nodeId };
  };

  SmudgeSession.prototype.cancel = function () {
    if (!this.active) return;
    this.active = false;
    const node = this.doc.getLayerById(this.nodeId);
    if (!node || this.savedTiles.size === 0) { this.savedTiles.clear(); return; }
    const w = this.doc.width;
    let minX = w, minY = this.doc.height, maxX = 0, maxY = 0;
    for (const t of this.savedTiles.values()) {
      if (this.target === 'mask' && node.mask) {
        for (let row = 0; row < t.h; row++) {
          node.mask.data.set(t.data.subarray(row * t.w, (row + 1) * t.w), (t.y + row) * w + t.x);
        }
      } else if (node.kind === 'layer') {
        const rb = t.w * 4;
        for (let row = 0; row < t.h; row++) {
          node.pixels.set(t.data.subarray(row * rb, (row + 1) * rb), ((t.y + row) * w + t.x) * 4);
        }
      }
      if (t.x < minX) minX = t.x; if (t.y < minY) minY = t.y;
      if (t.x + t.w > maxX) maxX = t.x + t.w; if (t.y + t.h > maxY) maxY = t.y + t.h;
    }
    this.savedTiles.clear();
    this.savedBytes = 0;
    if (maxX > minX && maxY > minY) this.doc.markDirty({ x: minX, y: minY, w: maxX - minX, h: maxY - minY });
  };

  const api = { SmudgeCarrier, SmudgeSession };
  ns.smudge = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
