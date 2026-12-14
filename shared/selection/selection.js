(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const M = ns.mask;

  function clampByte(v) {
    return v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0;
  }

  // ==================== NON-RECURSIVE SCANLINE FLOOD FILL (Shared by Magic Wand & Fill Bucket — M48) ====================
  // Matches stored 8-bit premultiplied RGBA pixels within tolerance per channel (alpha included — 11-selections.md).
  // outMask: Uint8Array (0 or 255) of length w * h; returns { count, minX, minY, maxX, maxY }.
  function scanlineFloodMask(srcPremulRgba, w, h, seedX, seedY, tolerance, outMask, barrierMask) {
    const sx = Math.floor(seedX);
    const sy = Math.floor(seedY);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return { count: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 };
    const sIdx = sy * w + sx;
    if (barrierMask && barrierMask[sIdx]) return { count: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 };

    const sOff = sIdx * 4;
    const tr = srcPremulRgba[sOff];
    const tg = srcPremulRgba[sOff + 1];
    const tb = srcPremulRgba[sOff + 2];
    const ta = srcPremulRgba[sOff + 3];
    const tol = Math.max(0, Math.min(255, Math.round(tolerance || 0)));

    function matches(idx) {
      if (outMask[idx]) return false;
      if (barrierMask && barrierMask[idx]) return false;
      const o = idx * 4;
      const dr = srcPremulRgba[o] - tr; if (dr > tol || dr < -tol) return false;
      const dg = srcPremulRgba[o + 1] - tg; if (dg > tol || dg < -tol) return false;
      const db = srcPremulRgba[o + 2] - tb; if (db > tol || db < -tol) return false;
      const da = srcPremulRgba[o + 3] - ta; if (da > tol || da < -tol) return false;
      return true;
    }

    // Explicit Int32 stack storing (y * w + x) seed starts — ZERO recursion!
    let stackCap = Math.max(4096, Math.min(w * h, 65536));
    let stack = new Int32Array(stackCap);
    let sp = 0;
    function push(v) {
      if (sp >= stackCap) {
        stackCap *= 2;
        const next = new Int32Array(stackCap);
        next.set(stack);
        stack = next;
      }
      stack[sp++] = v;
    }

    push(sIdx);
    let count = 0;
    let minX = w, minY = h, maxX = -1, maxY = -1;

    while (sp > 0) {
      const idx = stack[--sp];
      if (!matches(idx)) continue;
      const y = (idx / w) | 0;
      const rowBase = y * w;
      let lx = idx - rowBase;
      let rx = lx;
      while (lx > 0 && matches(rowBase + lx - 1)) lx--;
      while (rx < w - 1 && matches(rowBase + rx + 1)) rx++;

      // Mark full horizontal run
      for (let x = lx; x <= rx; x++) {
        outMask[rowBase + x] = 255;
      }
      count += (rx - lx + 1);
      if (lx < minX) minX = lx;
      if (rx > maxX) maxX = rx;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      // Scan row above and row below, pushing only 1 seed per fillable run!
      if (y > 0) {
        const upBase = rowBase - w;
        let inRun = false;
        for (let x = lx; x <= rx; x++) {
          if (matches(upBase + x)) {
            if (!inRun) { push(upBase + x); inRun = true; }
          } else {
            inRun = false;
          }
        }
      }
      if (y < h - 1) {
        const dnBase = rowBase + w;
        let inRun = false;
        for (let x = lx; x <= rx; x++) {
          if (matches(dnBase + x)) {
            if (!inRun) { push(dnBase + x); inRun = true; }
          } else {
            inRun = false;
          }
        }
      }
    }

    return count > 0
      ? { count, minX, minY, maxX: maxX + 1, maxY: maxY + 1 }
      : { count: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  // Helper: obtain a premultiplied 8-bit RGBA view of either the active layer or full document composite!
  function getReferencePremulRgba(doc, sampleAll) {
    const w = doc.width, h = doc.height;
    if (!sampleAll) {
      const node = doc.getActiveLayer();
      if (node && node.kind === 'layer') return node.pixels;
      return new Uint8ClampedArray(w * h * 4);
    }
    const buf = new Uint8ClampedArray(w * h * 4);
    const img = { width: w, height: h, data: buf };
    doc.composeToImageData(img, 0, 0, w, h, doc.paperVisible);
    // composeToImageData outputs straight RGBA -> convert to premultiplied RGBA so transparent pixels never carry phantom colour!
    const inv255 = 1 / 255;
    for (let i = 0; i < buf.length; i += 4) {
      const a = buf[i + 3];
      if (a === 255) continue;
      if (a === 0) { buf[i] = 0; buf[i + 1] = 0; buf[i + 2] = 0; continue; }
      const af = a * inv255;
      buf[i] = Math.round(buf[i] * af);
      buf[i + 1] = Math.round(buf[i + 1] * af);
      buf[i + 2] = Math.round(buf[i + 2] * af);
    }
    return buf;
  }

  // ==================== SELECTION MASK (Backed by shared/mask/mask.js GrayMask — SE1-SE5, M46) ====================

  function SelectionMask(width, height) {
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.mask = new M.GrayMask(this.width, this.height, 0);
    this.mask.enabled = false; // enabled === hasSelection!
    this.hasSelection = false;
    this.bounds = null; // { x, y, w, h } | null
    this.visible = true; // marching ants visibility (Ctrl+H hides without deselecting)
    this._segments = null; // cached merged marching-ants line segments [x0, y0, x1, y1, ...]
    this._lastSnapshot = null; // saved before Deselect so Reselect (Ctrl+Shift+D) restores it!
    this.version = 0;
  }

  // Attach directly to CompositingDocument.selectionMask
  SelectionMask.prototype.getDocMaskRef = function () {
    return this.mask;
  };

  SelectionMask.prototype._refreshMeta = function () {
    const d = this.mask.data;
    const w = this.width, h = this.height;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (d[row + x] > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX >= minX && maxY >= minY) {
      this.hasSelection = true;
      this.mask.enabled = true;
      this.bounds = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
    } else {
      this.hasSelection = false;
      this.mask.enabled = false;
      this.bounds = null;
    }
    this._segments = null;
    this.version++;
  };

  SelectionMask.prototype.snapshot = function () {
    return {
      data: new Uint8ClampedArray(this.mask.data),
      hasSelection: this.hasSelection,
      bounds: this.bounds ? Object.assign({}, this.bounds) : null
    };
  };

  SelectionMask.prototype.restore = function (snap) {
    if (!snap) return;
    this.mask.data.set(snap.data);
    this.hasSelection = Boolean(snap.hasSelection);
    this.mask.enabled = this.hasSelection;
    this.bounds = snap.bounds ? Object.assign({}, snap.bounds) : null;
    this._segments = null;
    this.version++;
  };

  SelectionMask.prototype.getArea = function () {
    if (!this.hasSelection) return 0;
    const d = this.mask.data;
    let sum = 0;
    for (let i = 0; i < d.length; i++) sum += d[i];
    return sum / 255;
  };

  SelectionMask.prototype.selectAll = function () {
    this.mask.data.fill(255);
    this.hasSelection = true;
    this.mask.enabled = true;
    this.bounds = { x: 0, y: 0, w: this.width, h: this.height };
    this._segments = null;
    this.version++;
  };

  SelectionMask.prototype.selectNone = function () {
    if (this.hasSelection) {
      this._lastSnapshot = this.snapshot();
      this.mask.data.fill(0);
    }
    this.hasSelection = false;
    this.mask.enabled = false;
    this.bounds = null;
    this._segments = null;
    this.version++;
  };

  SelectionMask.prototype.canReselect = function () {
    return Boolean(this._lastSnapshot && this._lastSnapshot.hasSelection);
  };

  SelectionMask.prototype.reselect = function () {
    if (!this.canReselect()) return false;
    this.restore(this._lastSnapshot);
    return true;
  };

  SelectionMask.prototype.invert = function () {
    const d = this.mask.data;
    for (let i = 0; i < d.length; i++) d[i] = 255 - d[i];
    this._refreshMeta();
  };

  // Combine incoming mask buffer `src` (Uint8ClampedArray of length w*h) using replace/add/subtract/intersect
  SelectionMask.prototype._combineBuffer = function (src, mode, featherRadius) {
    if (featherRadius > 0) {
      boxBlur3Pass(src, this.width, this.height, featherRadius);
    }
    const dst = this.mask.data;
    const m = mode || 'replace';
    const len = dst.length;
    if (m === 'replace' || (!this.hasSelection && m === 'add')) {
      dst.set(src);
    } else if (m === 'add') {
      for (let i = 0; i < len; i++) {
        if (src[i] > dst[i]) dst[i] = src[i];
      }
    } else if (m === 'subtract') {
      for (let i = 0; i < len; i++) {
        const inv = 255 - src[i];
        if (inv < dst[i]) dst[i] = inv;
      }
    } else if (m === 'intersect') {
      for (let i = 0; i < len; i++) {
        if (src[i] < dst[i]) dst[i] = src[i];
      }
    }
    this._refreshMeta();
  };

  // ==================== SHAPE RASTERIZERS (SE1, SE2) ====================

  // Exact pixel-area coverage rectangle (SE1: half-covered edge pixel === 0.5)
  SelectionMask.prototype.selectRect = function (x, y, rw, rh, opts) {
    const o = opts || {};
    const aa = o.antiAlias !== false;
    const x0 = Math.min(x, x + rw), x1 = Math.max(x, x + rw);
    const y0 = Math.min(y, y + rh), y1 = Math.max(y, y + rh);
    const w = this.width, h = this.height;
    const buf = new Uint8ClampedArray(w * h);

    const minX = Math.max(0, Math.floor(x0));
    const maxX = Math.min(w, Math.ceil(x1));
    const minY = Math.max(0, Math.floor(y0));
    const maxY = Math.min(h, Math.ceil(y1));

    for (let py = minY; py < maxY; py++) {
      let oy;
      if (aa) {
        oy = Math.min(py + 1, y1) - Math.max(py, y0);
        if (oy <= 0) continue;
      } else {
        const cy = py + 0.5;
        if (cy < y0 || cy >= y1) continue;
        oy = 1;
      }
      const row = py * w;
      for (let px = minX; px < maxX; px++) {
        let ox;
        if (aa) {
          ox = Math.min(px + 1, x1) - Math.max(px, x0);
          if (ox <= 0) continue;
        } else {
          const cx = px + 0.5;
          if (cx < x0 || cx >= x1) continue;
          ox = 1;
        }
        buf[row + px] = clampByte(ox * oy * 255);
      }
    }
    this._combineBuffer(buf, o.mode, o.feather || 0);
  };

  // 4x4 supersampled ellipse (SE1)
  SelectionMask.prototype.selectEllipse = function (cx, cy, rx, ry, opts) {
    const o = opts || {};
    const aa = o.antiAlias !== false;
    const ax = Math.abs(rx), ay = Math.abs(ry);
    const w = this.width, h = this.height;
    const buf = new Uint8ClampedArray(w * h);
    if (ax <= 0 || ay <= 0) {
      this._combineBuffer(buf, o.mode, o.feather || 0);
      return;
    }

    const minX = Math.max(0, Math.floor(cx - ax - 1));
    const maxX = Math.min(w, Math.ceil(cx + ax + 1));
    const minY = Math.max(0, Math.floor(cy - ay - 1));
    const maxY = Math.min(h, Math.ceil(cy + ay + 1));
    const invRx = 1 / ax, invRy = 1 / ay;
    const inRx = Math.max(0, ax - 1.5), inRy = Math.max(0, ay - 1.5);
    const hasInner = inRx > 0 && inRy > 0;
    const invInRx = hasInner ? 1 / inRx : 0;
    const invInRy = hasInner ? 1 / inRy : 0;
    const subOffsets = [0.125, 0.375, 0.625, 0.875];

    for (let py = minY; py < maxY; py++) {
      const row = py * w;
      const cdy = (py + 0.5) - cy;
      for (let px = minX; px < maxX; px++) {
        const cdx = (px + 0.5) - cx;
        if (!aa) {
          const u = cdx * invRx, v = cdy * invRy;
          if (u * u + v * v <= 1) buf[row + px] = 255;
          continue;
        }
        if (hasInner) {
          const iu = cdx * invInRx, iv = cdy * invInRy;
          if (iu * iu + iv * iv <= 1) { buf[row + px] = 255; continue; }
        }
        let hits = 0;
        for (let sy = 0; sy < 4; sy++) {
          const dy = (py + subOffsets[sy] - cy) * invRy;
          const dy2 = dy * dy;
          if (dy2 > 1) continue;
          for (let sx = 0; sx < 4; sx++) {
            const dx = (px + subOffsets[sx] - cx) * invRx;
            if (dx * dx + dy2 <= 1) hits++;
          }
        }
        if (hits > 0) buf[row + px] = clampByte((hits / 16) * 255);
      }
    }
    this._combineBuffer(buf, o.mode, o.feather || 0);
  };

  // Scanline 4x4 supersampled polygon / freehand lasso with non-zero (DEFAULT!) or even-odd fill rule (SE2, M46)
  SelectionMask.prototype.selectPolygon = function (points, opts) {
    const o = opts || {};
    const aa = o.antiAlias !== false;
    const rule = o.fillRule === 'evenodd' ? 'evenodd' : 'nonzero';
    const w = this.width, h = this.height;
    const buf = new Uint8ClampedArray(w * h);
    if (!points || points.length < 3) {
      this._combineBuffer(buf, o.mode, o.feather || 0);
      return;
    }

    // Build closed edge list and compute Y bounds
    const n = points.length;
    let minY = h, maxY = 0;
    const edges = [];
    for (let i = 0; i < n; i++) {
      const a = points[i];
      const b = points[(i + 1) % n];
      if (Math.abs(a.y - b.y) < 1e-9) continue; // horizontal edge
      const yMin = Math.min(a.y, b.y);
      const yMax = Math.max(a.y, b.y);
      if (yMin < minY) minY = yMin;
      if (yMax > maxY) maxY = yMax;
      edges.push({
        x0: a.x, y0: a.y,
        x1: b.x, y1: b.y,
        yMin, yMax,
        dir: b.y > a.y ? 1 : -1,
        invDy: (b.x - a.x) / (b.y - a.y)
      });
    }
    if (edges.length === 0) {
      this._combineBuffer(buf, o.mode, o.feather || 0);
      return;
    }

    const rowStart = Math.max(0, Math.floor(minY));
    const rowEnd = Math.min(h, Math.ceil(maxY));
    const subY = aa ? [0.125, 0.375, 0.625, 0.875] : [0.5];
    const subX = aa ? [0.125, 0.375, 0.625, 0.875] : [0.5];
    const rowCounts = new Uint8Array(w);
    const hits = [];

    for (let py = rowStart; py < rowEnd; py++) {
      rowCounts.fill(0);
      for (let syi = 0; syi < subY.length; syi++) {
        const sy = py + subY[syi];
        hits.length = 0;
        for (let ei = 0; ei < edges.length; ei++) {
          const e = edges[ei];
          if (sy >= e.yMin && sy < e.yMax) {
            hits.push({ x: e.x0 + (sy - e.y0) * e.invDy, dir: e.dir });
          }
        }
        if (hits.length < 2) continue;
        hits.sort((a, b) => a.x - b.x);

        let winding = 0;
        let parity = 0;
        let insideStart = null;
        for (let hi = 0; hi < hits.length; hi++) {
          const hItem = hits[hi];
          const wasInside = rule === 'nonzero' ? (winding !== 0) : (parity === 1);
          winding += hItem.dir;
          parity ^= 1;
          const nowInside = rule === 'nonzero' ? (winding !== 0) : (parity === 1);

          if (!wasInside && nowInside) {
            insideStart = hItem.x;
          } else if (wasInside && !nowInside && insideStart !== null) {
            const xa = insideStart, xb = hItem.x;
            insideStart = null;
            if (xb <= 0 || xa >= w) continue;
            const px0 = Math.max(0, Math.floor(xa));
            const px1 = Math.min(w - 1, Math.floor(xb));
            if (!aa) {
              for (let px = px0; px <= px1; px++) {
                const cx = px + 0.5;
                if (cx >= xa && cx < xb) rowCounts[px] = 1;
              }
            } else {
              // Fast interior full-pixel run + exact 4-subpixel ends
              const full0 = Math.max(0, Math.ceil(xa));
              const full1 = Math.min(w, Math.floor(xb));
              if (px0 < full0 && px0 < w) {
                let c = 0;
                for (let k = 0; k < 4; k++) { const sx = px0 + subX[k]; if (sx >= xa && sx < xb) c++; }
                rowCounts[px0] += c;
              }
              for (let px = full0; px < full1; px++) rowCounts[px] += 4;
              if (px1 >= full1 && px1 !== px0 && px1 < w) {
                let c = 0;
                for (let k = 0; k < 4; k++) { const sx = px1 + subX[k]; if (sx >= xa && sx < xb) c++; }
                rowCounts[px1] += c;
              } else if (px1 === px0 && px1 >= full1 && px1 < w && !(px0 < full0)) {
                let c = 0;
                for (let k = 0; k < 4; k++) { const sx = px0 + subX[k]; if (sx >= xa && sx < xb) c++; }
                rowCounts[px0] += c;
              }
            }
          }
        }
      }
      const rowBase = py * w;
      if (!aa) {
        for (let px = 0; px < w; px++) if (rowCounts[px]) buf[rowBase + px] = 255;
      } else {
        for (let px = 0; px < w; px++) {
          const c = rowCounts[px];
          if (c > 0) buf[rowBase + px] = c >= 16 ? 255 : clampByte((c / 16) * 255);
        }
      }
    }
    this._combineBuffer(buf, o.mode, o.feather || 0);
  };

  SelectionMask.prototype.selectLasso = function (points, opts) {
    // Lasso ALWAYS defaults to non-zero so circling twice or crossing itself stays selected (SE2, M46)!
    return this.selectPolygon(points, Object.assign({ fillRule: 'nonzero' }, opts || {}));
  };

  // ==================== FEATHER (3-Pass Box Blur), GROW & SHRINK (SE3) ====================

  // O(W*H) running-sum separable 3-pass box blur approximating Gaussian (keeps total area & interior 255!)
  function boxBlur1D(src, dst, len, stride, offset, radius) {
    const win = radius * 2 + 1;
    const inv = 1 / win;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      const idx = k < 0 ? 0 : k >= len ? len - 1 : k;
      sum += src[offset + idx * stride];
    }
    dst[offset] = sum * inv;
    for (let i = 1; i < len; i++) {
      const addIdx = i + radius >= len ? len - 1 : i + radius;
      const remIdx = i - radius - 1 < 0 ? 0 : i - radius - 1;
      sum += src[offset + addIdx * stride] - src[offset + remIdx * stride];
      dst[offset + i * stride] = sum * inv;
    }
  }

  function boxBlur3Pass(data, w, h, radiusPx) {
    const r = Math.max(1, Math.round(radiusPx));
    // Divide radius across 3 passes so combined sigma ~= radiusPx / 2
    const passR = Math.max(1, Math.round(r * 0.6));
    let a = new Float32Array(w * h);
    let b = new Float32Array(w * h);
    for (let i = 0; i < data.length; i++) a[i] = data[i];

    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < h; y++) boxBlur1D(a, b, w, 1, y * w, passR);
      for (let x = 0; x < w; x++) boxBlur1D(b, a, h, w, x, passR);
    }
    for (let i = 0; i < data.length; i++) data[i] = clampByte(a[i]);
  }

  SelectionMask.prototype.feather = function (radiusPx) {
    if (!this.hasSelection || !(radiusPx > 0)) return;
    boxBlur3Pass(this.mask.data, this.width, this.height, radiusPx);
    this._refreshMeta();
  };

  // Morphological grow / shrink by n pixels (alternating 4-conn & 8-conn 1px passes -> near-circular, O(n * W * H))
  function morphSteps(data, w, h, steps, isGrow) {
    const n = Math.max(0, Math.round(steps));
    if (n === 0) return;
    let src = new Uint8ClampedArray(data);
    let dst = new Uint8ClampedArray(data.length);
    for (let s = 0; s < n; s++) {
      const diag = (s & 1) === 1;
      for (let y = 0; y < h; y++) {
        const y0 = y > 0 ? y - 1 : 0;
        const y1 = y < h - 1 ? y + 1 : h - 1;
        const rMid = y * w, rUp = y0 * w, rDn = y1 * w;
        for (let x = 0; x < w; x++) {
          const x0 = x > 0 ? x - 1 : 0;
          const x1 = x < w - 1 ? x + 1 : w - 1;
          let best = src[rMid + x];
          if (isGrow) {
            let v;
            v = src[rMid + x0]; if (v > best) best = v;
            v = src[rMid + x1]; if (v > best) best = v;
            v = src[rUp + x]; if (v > best) best = v;
            v = src[rDn + x]; if (v > best) best = v;
            if (diag) {
              v = src[rUp + x0]; if (v > best) best = v;
              v = src[rUp + x1]; if (v > best) best = v;
              v = src[rDn + x0]; if (v > best) best = v;
              v = src[rDn + x1]; if (v > best) best = v;
            }
          } else {
            let v;
            v = src[rMid + x0]; if (v < best) best = v;
            v = src[rMid + x1]; if (v < best) best = v;
            v = src[rUp + x]; if (v < best) best = v;
            v = src[rDn + x]; if (v < best) best = v;
            if (diag) {
              v = src[rUp + x0]; if (v < best) best = v;
              v = src[rUp + x1]; if (v < best) best = v;
              v = src[rDn + x0]; if (v < best) best = v;
              v = src[rDn + x1]; if (v < best) best = v;
            }
          }
          dst[rMid + x] = best;
        }
      }
      const tmp = src; src = dst; dst = tmp;
    }
    data.set(src);
  }

  SelectionMask.prototype.grow = function (radiusPx) {
    if (!this.hasSelection || !(radiusPx > 0)) return;
    morphSteps(this.mask.data, this.width, this.height, radiusPx, true);
    this._refreshMeta();
  };

  SelectionMask.prototype.shrink = function (radiusPx) {
    if (!this.hasSelection || !(radiusPx > 0)) return;
    morphSteps(this.mask.data, this.width, this.height, radiusPx, false);
    this._refreshMeta();
  };

  // ==================== MAGIC WAND (SE5) ====================
  // Compares premultiplied RGBA (alpha included); contiguous uses iterative scanline flood fill!
  SelectionMask.prototype.selectMagicWand = function (doc, seedX, seedY, opts) {
    const o = opts || {};
    const sx = Math.floor(seedX), sy = Math.floor(seedY);
    const w = this.width, h = this.height;
    const buf = new Uint8ClampedArray(w * h);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) {
      this._combineBuffer(buf, o.mode, o.feather || 0);
      return 0;
    }
    const tol = Math.max(0, Math.min(255, Math.round(o.tolerance !== undefined ? o.tolerance : 32)));
    const contiguous = o.contiguous !== false;
    const sampleAll = Boolean(o.sampleAll);
    const src = getReferencePremulRgba(doc, sampleAll);
    let count = 0;

    if (contiguous) {
      const res = scanlineFloodMask(src, w, h, sx, sy, tol, buf, null);
      count = res.count;
    } else {
      const sOff = (sy * w + sx) * 4;
      const tr = src[sOff], tg = src[sOff + 1], tb = src[sOff + 2], ta = src[sOff + 3];
      for (let i = 0, p = 0; i < buf.length; i++, p += 4) {
        const dr = src[p] - tr; if (dr > tol || dr < -tol) continue;
        const dg = src[p + 1] - tg; if (dg > tol || dg < -tol) continue;
        const db = src[p + 2] - tb; if (db > tol || db < -tol) continue;
        const da = src[p + 3] - ta; if (da > tol || da < -tol) continue;
        buf[i] = 255;
        count++;
      }
    }
    this._combineBuffer(buf, o.mode, o.feather || 0);
    return count;
  };

  // ==================== CACHED MARCHING-ANTS OUTLINE (Computed ONCE on change!) ====================
  // Merges collinear horizontal and vertical edge segments so drawing ants every frame costs <0.05 ms!
  SelectionMask.prototype.getOutlineSegments = function () {
    if (!this.hasSelection || !this.bounds) return [];
    if (this._segments) return this._segments;

    const d = this.mask.data;
    const w = this.width, h = this.height;
    const b = this.bounds;
    const x0 = Math.max(0, b.x);
    const y0 = Math.max(0, b.y);
    const x1 = Math.min(w, b.x + b.w);
    const y1 = Math.min(h, b.y + b.h);
    const segs = [];

    function inside(x, y) {
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      return d[y * w + x] >= 128;
    }

    // Horizontal boundary runs (top/bottom edges of pixel rows)
    for (let y = y0; y <= y1; y++) {
      let runStart = -1;
      for (let x = x0; x < x1; x++) {
        const edge = inside(x, y - 1) !== inside(x, y);
        if (edge) {
          if (runStart < 0) runStart = x;
        } else if (runStart >= 0) {
          segs.push(runStart, y, x, y);
          runStart = -1;
        }
      }
      if (runStart >= 0) segs.push(runStart, y, x1, y);
    }

    // Vertical boundary runs (left/right edges of pixel columns)
    for (let x = x0; x <= x1; x++) {
      let runStart = -1;
      for (let y = y0; y < y1; y++) {
        const edge = inside(x - 1, y) !== inside(x, y);
        if (edge) {
          if (runStart < 0) runStart = y;
        } else if (runStart >= 0) {
          segs.push(x, runStart, x, y);
          runStart = -1;
        }
      }
      if (runStart >= 0) segs.push(x, runStart, x, y1);
    }

    this._segments = segs;
    return segs;
  };

  const api = {
    SelectionMask,
    scanlineFloodMask,
    getReferencePremulRgba,
    boxBlur3Pass,
    morphSteps
  };
  ns.selection = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
