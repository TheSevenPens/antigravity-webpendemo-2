(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const TILE_SIZE = 64;

  function clampByte(v) {
    return v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0;
  }

  // Exact trig for multiples of 90 degrees so quarter turns never drift by 6e-17 (12-transforms.md, TR1)
  function exactCosSin(angleDeg) {
    const mod = ((angleDeg % 360) + 360) % 360;
    if (Math.abs(mod) < 1e-9 || Math.abs(mod - 360) < 1e-9) return { cos: 1, sin: 0, isQuarter: true };
    if (Math.abs(mod - 90) < 1e-9) return { cos: 0, sin: 1, isQuarter: true };
    if (Math.abs(mod - 180) < 1e-9) return { cos: -1, sin: 0, isQuarter: true };
    if (Math.abs(mod - 270) < 1e-9) return { cos: 0, sin: -1, isQuarter: true };
    const rad = (angleDeg * Math.PI) / 180;
    return { cos: Math.cos(rad), sin: Math.sin(rad), isQuarter: false };
  }

  // Catmull-Rom cubic weight (a = -0.5)
  function cubicWeight(x) {
    const ax = Math.abs(x);
    if (ax < 1) return (1.5 * ax - 2.5) * ax * ax + 1;
    if (ax < 2) return ((-0.5 * ax + 2.5) * ax - 4) * ax + 2;
    return 0;
  }

  // Compute forward 2D affine matrix M mapping doc point (x, y) -> transformed doc point (x', y'):
  // Translate(-pivot) -> Scale(sx*flipH, sy*flipV) -> Rotate(angleDeg) -> Translate(pivot + tx, pivot + ty)
  function computeMatrix(state) {
    const trig = exactCosSin(state.angleDeg || 0);
    const sx = (state.scaleX !== undefined ? state.scaleX : 1) * (state.flipH ? -1 : 1);
    const sy = (state.scaleY !== undefined ? state.scaleY : 1) * (state.flipV ? -1 : 1);
    const a = trig.cos * sx;
    const b = trig.sin * sx;
    const c = -trig.sin * sy;
    const d = trig.cos * sy;
    const px = state.pivotX || 0;
    const py = state.pivotY || 0;
    const tx = state.tx || 0;
    const ty = state.ty || 0;
    const e = px + tx - (a * px + c * py);
    const f = py + ty - (b * px + d * py);
    const det = a * d - b * c;
    const invDet = Math.abs(det) > 1e-12 ? (1 / det) : 0;
    return {
      a, b, c, d, e, f,
      ia: d * invDet,
      ib: -b * invDet,
      ic: -c * invDet,
      id: a * invDet,
      ie: (c * f - d * e) * invDet,
      if_: (b * e - a * f) * invDet,
      isQuarter: trig.isQuarter,
      det
    };
  }

  function applyForward(m, x, y) {
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
  }

  function isWholeNumber(v) {
    return Math.abs(v - Math.round(v)) < 1e-6;
  }

  // Backward premultiplied RGBA sample from floating buffer (bx, by, bw, bh) at doc point (sx, sy)
  function sampleFloatingPremul(buf, bx, by, bw, bh, sx, sy, method, out) {
    // Local pixel-grid coordinates where pixel (0,0) has center (0.5, 0.5)
    const lx = sx - bx - 0.5;
    const ly = sy - by - 0.5;

    if (method === 'nearest') {
      const ix = Math.round(lx);
      const iy = Math.round(ly);
      if (ix < 0 || iy < 0 || ix >= bw || iy >= bh) {
        out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
        return;
      }
      const o = (iy * bw + ix) * 4;
      out[0] = buf[o]; out[1] = buf[o + 1]; out[2] = buf[o + 2]; out[3] = buf[o + 3];
      return;
    }

    if (method === 'bilinear') {
      const x0 = Math.floor(lx);
      const y0 = Math.floor(ly);
      const tx = lx - x0;
      const ty = ly - y0;
      const x1 = x0 + 1;
      const y1 = y0 + 1;
      if (x1 < 0 || y1 < 0 || x0 >= bw || y0 >= bh) {
        out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
        return;
      }
      // Fast exact hit (e.g. whole-pixel translation or 90/180/270 deg turn -> bit-identical!)
      if (Math.abs(tx) < 1e-7 && Math.abs(ty) < 1e-7) {
        if (x0 < 0 || y0 < 0 || x0 >= bw || y0 >= bh) {
          out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
        } else {
          const o = (y0 * bw + x0) * 4;
          out[0] = buf[o]; out[1] = buf[o + 1]; out[2] = buf[o + 2]; out[3] = buf[o + 3];
        }
        return;
      }
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      let r = 0, g = 0, b = 0, a = 0;
      if (y0 >= 0 && y0 < bh) {
        const r0 = y0 * bw;
        if (x0 >= 0 && x0 < bw) { const o = (r0 + x0) * 4; r += buf[o] * w00; g += buf[o + 1] * w00; b += buf[o + 2] * w00; a += buf[o + 3] * w00; }
        if (x1 >= 0 && x1 < bw) { const o = (r0 + x1) * 4; r += buf[o] * w10; g += buf[o + 1] * w10; b += buf[o + 2] * w10; a += buf[o + 3] * w10; }
      }
      if (y1 >= 0 && y1 < bh) {
        const r1 = y1 * bw;
        if (x0 >= 0 && x0 < bw) { const o = (r1 + x0) * 4; r += buf[o] * w01; g += buf[o + 1] * w01; b += buf[o + 2] * w01; a += buf[o + 3] * w01; }
        if (x1 >= 0 && x1 < bw) { const o = (r1 + x1) * 4; r += buf[o] * w11; g += buf[o + 1] * w11; b += buf[o + 2] * w11; a += buf[o + 3] * w11; }
      }
      const ca = clampByte(a);
      out[0] = Math.min(ca, clampByte(r));
      out[1] = Math.min(ca, clampByte(g));
      out[2] = Math.min(ca, clampByte(b));
      out[3] = ca;
      return;
    }

    // Bicubic (Catmull-Rom 4x4 premultiplied, clamped to alpha in [0, 255] and rgb in [0, alpha] — TR4)
    const x0 = Math.floor(lx);
    const y0 = Math.floor(ly);
    const fx = lx - x0;
    const fy = ly - y0;
    if (x0 + 2 < 0 || y0 + 2 < 0 || x0 - 1 >= bw || y0 - 1 >= bh) {
      out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
      return;
    }
    const wx0 = cubicWeight(-1 - fx), wx1 = cubicWeight(-fx), wx2 = cubicWeight(1 - fx), wx3 = cubicWeight(2 - fx);
    const wy0 = cubicWeight(-1 - fy), wy1 = cubicWeight(-fy), wy2 = cubicWeight(1 - fy), wy3 = cubicWeight(2 - fy);
    const wx = [wx0, wx1, wx2, wx3];
    const wy = [wy0, wy1, wy2, wy3];
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < 4; j++) {
      const py = y0 - 1 + j;
      if (py < 0 || py >= bh) continue;
      const wj = wy[j];
      const rowBase = py * bw;
      for (let i = 0; i < 4; i++) {
        const px = x0 - 1 + i;
        if (px < 0 || px >= bw) continue;
        const w = wj * wx[i];
        const o = (rowBase + px) * 4;
        r += buf[o] * w; g += buf[o + 1] * w; b += buf[o + 2] * w; a += buf[o + 3] * w;
      }
    }
    const ca = clampByte(a);
    out[0] = Math.min(ca, clampByte(r));
    out[1] = Math.min(ca, clampByte(g));
    out[2] = Math.min(ca, clampByte(b));
    out[3] = ca;
  }

  // ==================== FLOATING TRANSFORM SESSION (TR1-TR4, M47) ====================
  function TransformSession() {
    this.active = false;
    this.doc = null;
    this.history = null;
    this.selection = null;
    this.nodeId = null;

    // Immutable lifted original floating buffer + untouched background layer with hole
    this.bx = 0; this.by = 0; this.bw = 0; this.bh = 0;
    this.origRgba = null;   // Uint8ClampedArray (bw * bh * 4, premultiplied)
    this.origSel = null;    // Uint8ClampedArray (bw * bh) if selection active
    this.origSelSnap = null;
    this.pristineLayer = null; // full pristine copy of active layer before lift (for exact cancel & minimal undo diff)
    this.holeLayer = null;     // active layer with lifted pixels removed (layer * (1 - sel))
    this.lastPreviewRect = null;

    // Numeric transform state (ALWAYS evaluated from origRgba, NEVER compounded!)
    this.state = {
      pivotX: 0, pivotY: 0,
      tx: 0, ty: 0,
      scaleX: 1, scaleY: 1,
      angleDeg: 0,
      flipH: false, flipV: false,
      resampling: 'auto' // 'auto' | 'nearest' | 'bilinear' | 'bicubic'
    };
  }

  TransformSession.prototype.begin = function (doc, history, selectionMask) {
    if (this.active) this.cancel();
    const node = doc.getActiveLayer();
    if (!node || node.kind !== 'layer') return { ok: false, reason: 'Select a paint layer to transform' };
    const eff = doc.getEffectiveState(node.id);
    if (!eff.visible || eff.locked) return { ok: false, reason: `Layer "${node.name}" is hidden or locked` };

    const w = doc.width, h = doc.height;
    const px = node.pixels;
    const hasSel = Boolean(selectionMask && selectionMask.hasSelection);
    const selData = hasSel ? selectionMask.mask.data : null;

    // Find tight bounding box of pixels to lift
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        const s = selData ? selData[idx] : 255;
        if (s > 0 && px[idx * 4 + 3] > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) {
      return { ok: false, reason: hasSel ? 'Nothing painted inside the selection' : 'Active layer is empty' };
    }

    const bx = minX, by = minY, bw = maxX - minX + 1, bh = maxY - minY + 1;
    this.doc = doc;
    this.history = history || null;
    this.selection = selectionMask || null;
    this.nodeId = node.id;
    this.bx = bx; this.by = by; this.bw = bw; this.bh = bh;

    this.pristineLayer = new Uint8ClampedArray(px);
    this.holeLayer = new Uint8ClampedArray(px);
    this.origRgba = new Uint8ClampedArray(bw * bh * 4);
    this.origSel = hasSel ? new Uint8ClampedArray(bw * bh) : null;
    this.origSelSnap = hasSel ? selectionMask.snapshot() : null;

    // Lift floating copy = layer * sel, hole = layer * (1 - sel) (12-transforms.md!)
    const inv255 = 1 / 255;
    for (let y = 0; y < bh; y++) {
      const dy = by + y;
      const docRow = dy * w;
      const locRow = y * bw;
      for (let x = 0; x < bw; x++) {
        const dx = bx + x;
        const dIdx = docRow + dx;
        const lIdx = locRow + x;
        const sByte = selData ? selData[dIdx] : 255;
        if (this.origSel) this.origSel[lIdx] = sByte;
        const dOff = dIdx * 4;
        const lOff = lIdx * 4;
        if (sByte === 0) continue;
        if (sByte === 255) {
          this.origRgba[lOff] = px[dOff];
          this.origRgba[lOff + 1] = px[dOff + 1];
          this.origRgba[lOff + 2] = px[dOff + 2];
          this.origRgba[lOff + 3] = px[dOff + 3];
          this.holeLayer[dOff] = 0;
          this.holeLayer[dOff + 1] = 0;
          this.holeLayer[dOff + 2] = 0;
          this.holeLayer[dOff + 3] = 0;
        } else {
          const sf = sByte * inv255;
          const keep = 1 - sf;
          this.origRgba[lOff] = clampByte(px[dOff] * sf);
          this.origRgba[lOff + 1] = clampByte(px[dOff + 1] * sf);
          this.origRgba[lOff + 2] = clampByte(px[dOff + 2] * sf);
          this.origRgba[lOff + 3] = clampByte(px[dOff + 3] * sf);
          this.holeLayer[dOff] = clampByte(px[dOff] * keep);
          this.holeLayer[dOff + 1] = clampByte(px[dOff + 1] * keep);
          this.holeLayer[dOff + 2] = clampByte(px[dOff + 2] * keep);
          this.holeLayer[dOff + 3] = clampByte(px[dOff + 3] * keep);
        }
      }
    }

    // Default pivot snapped to a pixel corner so 90/180/270 deg turns are exact (TR1)!
    this.state = {
      pivotX: Math.round(bx + bw * 0.5),
      pivotY: Math.round(by + bh * 0.5),
      tx: 0, ty: 0,
      scaleX: 1, scaleY: 1,
      angleDeg: 0,
      flipH: false, flipV: false,
      resampling: 'auto'
    };
    this.lastPreviewRect = { x: bx, y: by, w: bw, h: bh };
    this.active = true;
    this.updatePreview();
    return { ok: true, bounds: { x: bx, y: by, w: bw, h: bh } };
  };

  TransformSession.prototype.getEffectiveResampling = function () {
    const mode = this.state.resampling || 'auto';
    if (mode !== 'auto') return mode;
    const m = computeMatrix(this.state);
    const exactScale = Math.abs(Math.abs(this.state.scaleX) - 1) < 1e-6 && Math.abs(Math.abs(this.state.scaleY) - 1) < 1e-6;
    const exactShift = isWholeNumber(this.state.tx) && isWholeNumber(this.state.ty) && isWholeNumber(this.state.pivotX) && isWholeNumber(this.state.pivotY);
    if (m.isQuarter && exactScale && exactShift) return 'nearest';
    return 'bilinear';
  };

  TransformSession.prototype.setTransform = function (patch) {
    if (!this.active) return;
    Object.assign(this.state, patch || {});
    this.updatePreview();
  };

  TransformSession.prototype.getBoxCorners = function () {
    const m = computeMatrix(this.state);
    const x0 = this.bx, y0 = this.by, x1 = this.bx + this.bw, y1 = this.by + this.bh;
    return [
      applyForward(m, x0, y0), // TL
      applyForward(m, x1, y0), // TR
      applyForward(m, x1, y1), // BR
      applyForward(m, x0, y1)  // BL
    ];
  };

  // Compute exact fraction of floating paint that currently lies outside canvas bounds [0..w, 0..h) (TR2, M47)
  TransformSession.prototype.getOutsideCanvasInfo = function () {
    if (!this.active) return { outsideFraction: 0, outsidePercent: 0, outsidePixels: 0, totalPixels: 0, willClip: false, warningText: '' };
    const m = computeMatrix(this.state);
    const w = this.doc.width, h = this.doc.height;
    const bx = this.bx, by = this.by, bw = this.bw, bh = this.bh;
    const buf = this.origRgba;

    // Fast reject: if all 4 transformed corners are inside [0, w] x [0, h], zero pixels are outside!
    const corners = this.getBoxCorners();
    let allInside = true;
    for (let i = 0; i < 4; i++) {
      if (corners[i].x < 0 || corners[i].y < 0 || corners[i].x > w || corners[i].y > h) { allInside = false; break; }
    }
    if (allInside) {
      return { outsideFraction: 0, outsidePercent: 0, outsidePixels: 0, totalPixels: bw * bh, willClip: false, warningText: '' };
    }

    // Step 1 for small buffers, stride 2 for very large buffers (>250k px) to keep live drag instant
    const step = (bw * bh > 250000) ? 2 : 1;
    let totalW = 0, outW = 0, totalPx = 0, outPx = 0;
    for (let y = 0; y < bh; y += step) {
      const sy = by + y + 0.5;
      const row = y * bw;
      for (let x = 0; x < bw; x += step) {
        const a = buf[(row + x) * 4 + 3];
        if (a === 0) continue;
        totalW += a;
        totalPx++;
        const sx = bx + x + 0.5;
        const dx = m.a * sx + m.c * sy + m.e;
        const dy = m.b * sx + m.d * sy + m.f;
        if (dx < 0 || dy < 0 || dx >= w || dy >= h) {
          outW += a;
          outPx++;
        }
      }
    }
    const frac = totalW > 0 ? (outW / totalW) : 0;
    const pct = Math.round(frac * 100);
    const willClip = outPx > 0;
    const warningText = willClip
      ? `${pct < 1 ? '<1' : pct}% of the selection is outside the canvas and will be cut off on Apply`
      : '';
    return { outsideFraction: frac, outsidePercent: pct, outsidePixels: outPx, totalPixels: totalPx, willClip, warningText };
  };

  // Render preview from origRgba onto active layer over holeLayer (ALWAYS from original — never compounding!)
  TransformSession.prototype.updatePreview = function () {
    if (!this.active) return null;
    const doc = this.doc;
    const node = doc.getLayerById(this.nodeId);
    if (!node) return null;

    const w = doc.width, h = doc.height;
    const m = computeMatrix(this.state);
    const corners = this.getBoxCorners();
    let minX = w, minY = h, maxX = 0, maxY = 0;
    for (let i = 0; i < 4; i++) {
      if (corners[i].x < minX) minX = corners[i].x;
      if (corners[i].y < minY) minY = corners[i].y;
      if (corners[i].x > maxX) maxX = corners[i].x;
      if (corners[i].y > maxY) maxY = corners[i].y;
    }
    const pad = this.getEffectiveResampling() === 'bicubic' ? 2 : 1;
    const rx0 = Math.max(0, Math.floor(minX - pad));
    const ry0 = Math.max(0, Math.floor(minY - pad));
    const rx1 = Math.min(w, Math.ceil(maxX + pad));
    const ry1 = Math.min(h, Math.ceil(maxY + pad));
    const newRect = (rx1 > rx0 && ry1 > ry0) ? { x: rx0, y: ry0, w: rx1 - rx0, h: ry1 - ry0 } : null;

    // Restore holeLayer inside previous preview rect (clearing old floating pixels!)
    const px = node.pixels;
    const hole = this.holeLayer;
    if (this.lastPreviewRect) {
      const pr = this.lastPreviewRect;
      const rowBytes = pr.w * 4;
      for (let y = pr.y; y < pr.y + pr.h; y++) {
        const off = (y * w + pr.x) * 4;
        px.set(hole.subarray(off, off + rowBytes), off);
      }
    }

    // Composite transformed origRgba over holeLayer inside newRect via backward resampling!
    const method = this.getEffectiveResampling();
    const tmp = [0, 0, 0, 0];
    if (newRect && Math.abs(m.det) > 1e-12) {
      const ia = m.ia, ib = m.ib, ic = m.ic, id = m.id, ie = m.ie, if_ = m.if_;
      const bx = this.bx, by = this.by, bw = this.bw, bh = this.bh;
      const orig = this.origRgba;
      for (let py = ry0; py < ry1; py++) {
        const dy = py + 0.5;
        let sx = ia * (rx0 + 0.5) + ic * dy + ie;
        let sy = ib * (rx0 + 0.5) + id * dy + if_;
        let dOff = (py * w + rx0) * 4;
        for (let x = rx0; x < rx1; x++, sx += ia, sy += ib, dOff += 4) {
          sampleFloatingPremul(orig, bx, by, bw, bh, sx, sy, method, tmp);
          const sa = tmp[3];
          if (sa === 0) continue;
          const ba = hole[dOff + 3];
          if (sa === 255 || ba === 0) {
            px[dOff] = tmp[0]; px[dOff + 1] = tmp[1]; px[dOff + 2] = tmp[2]; px[dOff + 3] = sa;
          } else {
            // Porter-Duff source-over in premultiplied RGBA
            const inv = 1 - sa / 255;
            px[dOff] = clampByte(tmp[0] + hole[dOff] * inv);
            px[dOff + 1] = clampByte(tmp[1] + hole[dOff + 1] * inv);
            px[dOff + 2] = clampByte(tmp[2] + hole[dOff + 2] * inv);
            px[dOff + 3] = clampByte(sa + ba * inv);
          }
        }
      }
    }

    // Union dirty rect of old & new preview rects
    let dirty = newRect;
    if (this.lastPreviewRect) {
      if (!dirty) dirty = this.lastPreviewRect;
      else {
        const ux0 = Math.min(dirty.x, this.lastPreviewRect.x);
        const uy0 = Math.min(dirty.y, this.lastPreviewRect.y);
        const ux1 = Math.max(dirty.x + dirty.w, this.lastPreviewRect.x + this.lastPreviewRect.w);
        const uy1 = Math.max(dirty.y + dirty.h, this.lastPreviewRect.y + this.lastPreviewRect.h);
        dirty = { x: ux0, y: uy0, w: ux1 - ux0, h: uy1 - uy0 };
      }
    }
    this.lastPreviewRect = newRect;
    if (dirty) doc.markDirty(dirty);
    return dirty;
  };

  // Apply transform permanently in ONE single undo step (clips pixels outside canvas bounds — TR2!)
  TransformSession.prototype.apply = function () {
    if (!this.active) return { ok: false };
    this.updatePreview();
    const doc = this.doc;
    const node = doc.getLayerById(this.nodeId);
    const w = doc.width, h = doc.height;
    const px = node.pixels;
    const pristine = this.pristineLayer;

    // Capture ONLY tiles whose pixels actually changed between pristine and final!
    const tiles = [];
    let bytes = 0;
    const txCount = doc.tilesX, tyCount = doc.tilesY;
    for (let ty = 0; ty < tyCount; ty++) {
      const ry = ty * TILE_SIZE, rh = Math.min(TILE_SIZE, h - ry);
      for (let tx = 0; tx < txCount; tx++) {
        const rx = tx * TILE_SIZE, rw = Math.min(TILE_SIZE, w - rx);
        let changed = false;
        for (let row = 0; row < rh && !changed; row++) {
          const off0 = ((ry + row) * w + rx) * 4;
          const off1 = off0 + rw * 4;
          for (let i = off0; i < off1; i++) {
            if (px[i] !== pristine[i]) { changed = true; break; }
          }
        }
        if (changed) {
          const buf = new Uint8ClampedArray(rw * rh * 4);
          const rb = rw * 4;
          for (let row = 0; row < rh; row++) {
            const sOff = ((ry + row) * w + rx) * 4;
            buf.set(pristine.subarray(sOff, sOff + rb), row * rb);
          }
          tiles.push({ idx: ty * txCount + tx, x: rx, y: ry, w: rw, h: rh, data: buf });
          bytes += buf.byteLength;
        }
      }
    }

    if (this.history && tiles.length > 0) {
      this.history.push({
        kind: 'layerTiles',
        nodeId: node.id,
        tiles,
        bytes,
        prevActiveId: doc.activeLayerId,
        nextActiveId: doc.activeLayerId,
        prevTarget: 'layer',
        nextTarget: 'layer'
      });
    }

    // Transform the selection mask along with the floating pixels if a selection was active
    if (this.selection && this.origSel && this.lastPreviewRect) {
      const m = computeMatrix(this.state);
      const dstSel = this.selection.mask.data;
      dstSel.fill(0);
      const pr = this.lastPreviewRect;
      const bx = this.bx, by = this.by, bw = this.bw, bh = this.bh;
      const origS = this.origSel;
      for (let py = pr.y; py < pr.y + pr.h; py++) {
        const dy = py + 0.5;
        let sx = m.ia * (pr.x + 0.5) + m.ic * dy + m.ie;
        let sy = m.ib * (pr.x + 0.5) + m.id * dy + m.if_;
        for (let x = pr.x; x < pr.x + pr.w; x++, sx += m.ia, sy += m.ib) {
          const ix = Math.round(sx - bx - 0.5);
          const iy = Math.round(sy - by - 0.5);
          if (ix >= 0 && iy >= 0 && ix < bw && iy < bh) {
            dstSel[py * w + x] = origS[iy * bw + ix];
          }
        }
      }
      this.selection._refreshMeta();
    }

    doc.invalidateCache();
    this.active = false;
    this.pristineLayer = null;
    this.holeLayer = null;
    this.origRgba = null;
    this.origSel = null;
    return { ok: true, tilesCommitted: tiles.length, layerId: node.id };
  };

  TransformSession.prototype.cancel = function () {
    if (!this.active) return;
    const doc = this.doc;
    const node = doc.getLayerById(this.nodeId);
    if (node && this.pristineLayer) {
      node.pixels.set(this.pristineLayer);
      doc.invalidateCache();
      doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    }
    if (this.selection && this.origSelSnap) {
      this.selection.restore(this.origSelSnap);
    }
    this.active = false;
    this.pristineLayer = null;
    this.holeLayer = null;
    this.origRgba = null;
    this.origSel = null;
  };

  // ==================== IN-APP CUT / COPY / PASTE ====================
  function copySelection(doc, selectionMask) {
    const node = doc.getActiveLayer();
    if (!node || node.kind !== 'layer') return null;
    const w = doc.width, h = doc.height;
    const px = node.pixels;
    const hasSel = Boolean(selectionMask && selectionMask.hasSelection);
    const selData = hasSel ? selectionMask.mask.data : null;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if ((!selData || selData[idx] > 0) && px[idx * 4 + 3] > 0) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return null;
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    const out = new Uint8ClampedArray(bw * bh * 4);
    const inv255 = 1 / 255;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const dIdx = (minY + y) * w + (minX + x);
        const s = selData ? selData[dIdx] : 255;
        if (s === 0) continue;
        const so = dIdx * 4, doff = (y * bw + x) * 4;
        if (s === 255) {
          out[doff] = px[so]; out[doff + 1] = px[so + 1]; out[doff + 2] = px[so + 2]; out[doff + 3] = px[so + 3];
        } else {
          const sf = s * inv255;
          out[doff] = clampByte(px[so] * sf); out[doff + 1] = clampByte(px[so + 1] * sf);
          out[doff + 2] = clampByte(px[so + 2] * sf); out[doff + 3] = clampByte(px[so + 3] * sf);
        }
      }
    }
    return { x: minX, y: minY, w: bw, h: bh, pixels: out };
  }

  function cutSelection(doc, history, selectionMask) {
    const clip = copySelection(doc, selectionMask);
    if (!clip) return null;
    history.clearActive();
    return clip;
  }

  function pasteClipboard(doc, history, clip) {
    if (!clip) return null;
    const lay = history.addLayerAboveActive('Pasted');
    const w = doc.width, h = doc.height;
    const dst = lay.pixels, src = clip.pixels;
    let ox = clip.x;
    let oy = clip.y;
    // If pasting into a smaller/different document where original coords fall completely outside, center it!
    if (ox >= w || oy >= h || ox + clip.w <= 0 || oy + clip.h <= 0) {
      ox = Math.round((w - clip.w) * 0.5);
      oy = Math.round((h - clip.h) * 0.5);
    }
    for (let y = 0; y < clip.h; y++) {
      const dy = oy + y;
      if (dy < 0 || dy >= h) continue;
      for (let x = 0; x < clip.w; x++) {
        const dx = ox + x;
        if (dx < 0 || dx >= w) continue;
        const so = (y * clip.w + x) * 4, doff = (dy * w + dx) * 4;
        dst[doff] = src[so]; dst[doff + 1] = src[so + 1]; dst[doff + 2] = src[so + 2]; dst[doff + 3] = src[so + 3];
      }
    }
    doc.invalidateCache();
    doc.markDirty({ x: Math.max(0, ox), y: Math.max(0, oy), w: clip.w, h: clip.h });
    return lay;
  }

  const api = {
    exactCosSin,
    computeMatrix,
    sampleFloatingPremul,
    TransformSession,
    copySelection,
    cutSelection,
    pasteClipboard
  };
  ns.transform = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
