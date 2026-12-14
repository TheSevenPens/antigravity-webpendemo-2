(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const Sel = ns.selection;
  const TILE_SIZE = 64;

  function clampByte(v) {
    return v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0;
  }

  // Fast separable 1D box dilation on a 0/1 Uint8Array (O(W*H) independent of radius!)
  function dilateBinaryRect(src, dst, w, h, rx0, ry0, rx1, ry1, radius) {
    if (radius <= 0) { dst.set(src); return; }
    const tmp = new Uint8Array(w * h);
    // Horizontal pass with running count
    for (let y = ry0; y < ry1; y++) {
      const row = y * w;
      let cnt = 0;
      const initEnd = Math.min(rx1 - 1, rx0 + radius);
      for (let x = rx0; x <= initEnd; x++) cnt += src[row + x];
      for (let x = rx0; x < rx1; x++) {
        if (cnt > 0) tmp[row + x] = 1;
        const addX = x + radius + 1;
        if (addX < rx1) cnt += src[row + addX];
        const remX = x - radius;
        if (remX >= rx0) cnt -= src[row + remX];
      }
    }
    // Vertical pass with running count
    for (let x = rx0; x < rx1; x++) {
      let cnt = 0;
      const initEnd = Math.min(ry1 - 1, ry0 + radius);
      for (let y = ry0; y <= initEnd; y++) cnt += tmp[y * w + x];
      for (let y = ry0; y < ry1; y++) {
        dst[y * w + x] = cnt > 0 ? 1 : 0;
        const addY = y + radius + 1;
        if (addY < ry1) cnt += tmp[addY * w + x];
        const remY = y - radius;
        if (remY >= ry0) cnt -= tmp[remY * w + x];
      }
    }
  }

  // Constrained growth of binary fillMask (0/255) by `steps` pixels, staying inside `allowMask` (0/1) if provided.
  // Operates ONLY inside padded bounding box for speed!
  function growFillMaskInBox(fillMask, w, h, box, steps, allowMask) {
    const n = Math.max(0, Math.round(steps));
    if (n <= 0) return box;
    let x0 = Math.max(0, box.minX - n - 1);
    let y0 = Math.max(0, box.minY - n - 1);
    let x1 = Math.min(w, box.maxX + n + 1);
    let y1 = Math.min(h, box.maxY + n + 1);
    const bw = x1 - x0, bh = y1 - y0;
    let cur = new Uint8Array(bw * bh);
    let nxt = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      const sOff = (y0 + y) * w + x0;
      cur.set(fillMask.subarray(sOff, sOff + bw), y * bw);
    }

    for (let s = 0; s < n; s++) {
      // First step is 8-connected so expand=1 reaches diagonal AA pixels on curved lineart (FL3)
      const diag = (s & 1) === 0;
      for (let y = 0; y < bh; y++) {
        const py = y0 + y;
        const rMid = y * bw;
        const rUp = (y > 0 ? y - 1 : 0) * bw;
        const rDn = (y < bh - 1 ? y + 1 : bh - 1) * bw;
        const docRow = py * w + x0;
        for (let x = 0; x < bw; x++) {
          if (cur[rMid + x]) { nxt[rMid + x] = 255; continue; }
          if (allowMask && !allowMask[docRow + x]) { nxt[rMid + x] = 0; continue; }
          const xm = x > 0 ? x - 1 : 0;
          const xp = x < bw - 1 ? x + 1 : bw - 1;
          let hit = cur[rMid + xm] || cur[rMid + xp] || cur[rUp + x] || cur[rDn + x];
          if (!hit && diag) {
            hit = cur[rUp + xm] || cur[rUp + xp] || cur[rDn + xm] || cur[rDn + xp];
          }
          nxt[rMid + x] = hit ? 255 : 0;
        }
      }
      const tmp = cur; cur = nxt; nxt = tmp;
    }

    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < bh; y++) {
      const py = y0 + y;
      const dOff = py * w + x0;
      const sOff = y * bw;
      for (let x = 0; x < bw; x++) {
        const v = cur[sOff + x];
        fillMask[dOff + x] = v;
        if (v) {
          const px = x0 + x;
          if (px < minX) minX = px; if (px > maxX) maxX = px;
          if (py < minY) minY = py; if (py > maxY) maxY = py;
        }
      }
    }
    return maxX >= minX ? { minX, minY, maxX: maxX + 1, maxY: maxY + 1 } : box;
  }

  // ==================== FLOOD FILL BUCKET (FL1-FL4, M48) ====================
  // opts: { color: {r,g,b} (0..1), opacity (0..1), tolerance (0..255), sampleAll (bool),
  //         closeGapsPx (default 4, 0=off), expandPx (default 1, 0..4), antiAlias (bool) }
  function bucketFill(doc, history, seedX, seedY, opts) {
    const o = opts || {};
    const node = doc.getActiveLayer();
    if (!node || node.kind !== 'layer') return { ok: false, reason: 'Select a paint layer to fill' };
    if (history) {
      const perm = history.checkEditPermission('paint');
      if (!perm.ok) return perm;
    }

    const w = doc.width, h = doc.height;
    const sx = Math.floor(seedX), sy = Math.floor(seedY);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return { ok: false, reason: 'Outside canvas' };

    const sel = doc.selectionMask && doc.selectionMask.enabled ? doc.selectionMask.data : null;
    if (sel && sel[sy * w + sx] === 0) return { ok: true, filledPixels: 0, reason: 'Outside selection' };

    const tol = Math.max(0, Math.min(255, Math.round(o.tolerance !== undefined ? o.tolerance : 16)));
    const sampleAll = o.sampleAll !== undefined ? Boolean(o.sampleAll) : true;
    const closeGapsPx = Math.max(0, Math.min(16, Math.round(o.closeGapsPx !== undefined ? o.closeGapsPx : 4)));
    const expandPx = Math.max(0, Math.min(4, Math.round(o.expandPx !== undefined ? o.expandPx : 1)));
    const antiAlias = o.antiAlias !== false;

    const src = Sel.getReferencePremulRgba(doc, sampleAll);
    const total = w * h;
    const fillMask = new Uint8Array(total);
    let res;

    if (closeGapsPx > 0) {
      // Build fillable (0/1) and barrier (1 = non-fillable) masks
      const sOff = (sy * w + sx) * 4;
      const tr = src[sOff], tg = src[sOff + 1], tb = src[sOff + 2], ta = src[sOff + 3];
      const fillable = new Uint8Array(total);
      const barrier = new Uint8Array(total);
      let barrierCount = 0;
      for (let i = 0, p = 0; i < total; i++, p += 4) {
        const dr = src[p] - tr, dg = src[p + 1] - tg, db = src[p + 2] - tb, da = src[p + 3] - ta;
        if (dr <= tol && dr >= -tol && dg <= tol && dg >= -tol && db <= tol && db >= -tol && da <= tol && da >= -tol) {
          fillable[i] = 1;
        } else {
          barrier[i] = 1;
          barrierCount++;
        }
      }

      if (barrierCount === 0) {
        // Fast path: empty/uniform document (e.g. 4000x3000 blank canvas) -> zero barrier dilation needed!
        res = Sel.scanlineFloodMask(src, w, h, sx, sy, tol, fillMask, null);
      } else {
        // Step 1: Thicken non-fillable barrier by half the gap size
        let gapR = Math.max(1, Math.ceil(closeGapsPx / 2));
        const thickBarrier = new Uint8Array(total);
        dilateBinaryRect(barrier, thickBarrier, w, h, 0, 0, w, h, gapR);
        // If seed was right next to a line and got swallowed by thickening, reduce gapR until seed is free
        while (thickBarrier[sy * w + sx] && gapR > 1) {
          gapR--;
          thickBarrier.fill(0);
          dilateBinaryRect(barrier, thickBarrier, w, h, 0, 0, w, h, gapR);
        }
        const useBarrier = thickBarrier[sy * w + sx] ? null : thickBarrier;
        // Step 2: Flood fill inside thickened barriers (gaps <= closeGapsPx are now closed!)
        res = Sel.scanlineFloodMask(src, w, h, sx, sy, tol, fillMask, useBarrier);
        // Step 3: Grow filled area back by gapR onto fillable pixels ONLY so fill reaches real lines!
        if (useBarrier && res.count > 0) {
          const grown = growFillMaskInBox(fillMask, w, h, res, gapR, fillable);
          res.minX = grown.minX; res.minY = grown.minY; res.maxX = grown.maxX; res.maxY = grown.maxY;
        }
      }
    } else {
      res = Sel.scanlineFloodMask(src, w, h, sx, sy, tol, fillMask, null);
    }

    if (res.count === 0) return { ok: true, filledPixels: 0 };

    // Expand under anti-aliased line edges (FL3!)
    if (expandPx > 0) {
      const grown = growFillMaskInBox(fillMask, w, h, res, expandPx, null);
      res.minX = grown.minX; res.minY = grown.minY; res.maxX = grown.maxX; res.maxY = grown.maxY;
    }

    // Clamp to selection bounds if active
    const x0 = Math.max(0, res.minX);
    const y0 = Math.max(0, res.minY);
    const x1 = Math.min(w, res.maxX);
    const y1 = Math.min(h, res.maxY);
    if (x1 <= x0 || y1 <= y0) return { ok: true, filledPixels: 0 };

    // Capture pristine 64x64 tiles inside [x0..x1, y0..y1) for ONE undo step
    const tx0 = Math.floor(x0 / TILE_SIZE), ty0 = Math.floor(y0 / TILE_SIZE);
    const tx1 = Math.floor((x1 - 1) / TILE_SIZE), ty1 = Math.floor((y1 - 1) / TILE_SIZE);
    const txCount = doc.tilesX;
    const savedTiles = [];
    let savedBytes = 0;
    const lp = node.pixels;
    if (history) {
      for (let ty = ty0; ty <= ty1; ty++) {
        const ry = ty * TILE_SIZE, rh = Math.min(TILE_SIZE, h - ry);
        for (let tx = tx0; tx <= tx1; tx++) {
          const rx = tx * TILE_SIZE, rw = Math.min(TILE_SIZE, w - rx);
          const buf = new Uint8ClampedArray(rw * rh * 4);
          const rb = rw * 4;
          for (let row = 0; row < rh; row++) {
            const sOff = ((ry + row) * w + rx) * 4;
            buf.set(lp.subarray(sOff, sOff + rb), row * rb);
          }
          savedTiles.push({ idx: ty * txCount + tx, x: rx, y: ry, w: rw, h: rh, data: buf });
          savedBytes += buf.byteLength;
        }
      }
    }

    const col = o.color || { r: 0, g: 0, b: 0 };
    const op = o.opacity !== undefined ? Math.max(0, Math.min(1, o.opacity)) : 1;
    const srcR = col.r * 255, srcG = col.g * 255, srcB = col.b * 255;
    const alphaLock = node.alphaLock;
    const inv255 = 1 / 255;
    let filledPixels = 0;

    for (let py = y0; py < y1; py++) {
      const row = py * w;
      for (let px = x0; px < x1; px++) {
        const idx = row + px;
        let cov = fillMask[idx];
        if (cov === 0) continue;
        if (sel) {
          const s = sel[idx];
          if (s === 0) continue;
          cov = (cov * s + 127) / 255;
        }
        // Optional gentle anti-aliasing on boundary pixel (only when expandPx === 0)
        if (antiAlias && expandPx === 0 && cov === 255 && px > 0 && px < w - 1 && py > 0 && py < h - 1) {
          const n4 = (fillMask[idx - 1] ? 1 : 0) + (fillMask[idx + 1] ? 1 : 0) + (fillMask[idx - w] ? 1 : 0) + (fillMask[idx + w] ? 1 : 0);
          if (n4 === 1) cov = 200;
        }
        const a = (cov * inv255) * op;
        if (a <= 0) continue;
        filledPixels++;
        const o4 = idx * 4;
        if (alphaLock) {
          const da = lp[o4 + 3];
          if (da === 0) continue;
          const daf = da * inv255;
          const inv = 1 - a;
          lp[o4] = clampByte(srcR * daf * a + lp[o4] * inv);
          lp[o4 + 1] = clampByte(srcG * daf * a + lp[o4 + 1] * inv);
          lp[o4 + 2] = clampByte(srcB * daf * a + lp[o4 + 2] * inv);
        } else if (a >= 0.9999) {
          lp[o4] = clampByte(srcR);
          lp[o4 + 1] = clampByte(srcG);
          lp[o4 + 2] = clampByte(srcB);
          lp[o4 + 3] = 255;
        } else {
          const inv = 1 - a;
          lp[o4] = clampByte(srcR * a + lp[o4] * inv);
          lp[o4 + 1] = clampByte(srcG * a + lp[o4 + 1] * inv);
          lp[o4 + 2] = clampByte(srcB * a + lp[o4 + 2] * inv);
          lp[o4 + 3] = clampByte(255 * a + lp[o4 + 3] * inv);
        }
      }
    }

    if (history && filledPixels > 0) {
      history.push({
        kind: 'layerTiles',
        nodeId: node.id,
        tiles: savedTiles,
        bytes: savedBytes,
        prevActiveId: doc.activeLayerId,
        nextActiveId: doc.activeLayerId,
        prevTarget: 'layer',
        nextTarget: 'layer'
      });
    }

    doc.invalidateCache();
    doc.markDirty({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    return { ok: true, filledPixels, layerId: node.id, bounds: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
  }

  const api = { bucketFill };
  ns.fill = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
