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

  // ==================== VECTOR PATH WALL RASTERIZATION & 4-CONNECTED FLOOD (STAGE 5B, ED4) ====================
  function collectFillReferenceLayers(doc, referenceMode) {
    const mode = referenceMode || 'all';
    const vecLayers = [];
    const pixLayers = [];
    const active = doc.getActiveLayer();
    if (mode === 'layer') {
      if (active && active.kind === 'layer' && !active.isVector) pixLayers.push(active);
      return { vecLayers, pixLayers };
    }
    const all = doc.getAllNodesFlat();
    for (let i = 0; i < all.length; i++) {
      const e = all[i];
      const n = e.node;
      if (!e.effectiveVisible || n.kind !== 'layer') continue;
      if (mode === 'reference') {
        if (n.reference) {
          if (n.isVector) vecLayers.push(n);
          else pixLayers.push(n);
        }
      } else {
        // 'all'
        if (n.isVector) vecLayers.push(n);
        else pixLayers.push(n);
      }
    }
    // Always include active pixel layer as pixel boundary when filling on it so existing flats aren't overwritten unintentionally
    if (active && active.kind === 'layer' && !active.isVector && !pixLayers.includes(active)) {
      pixLayers.push(active);
    }
    return { vecLayers, pixLayers };
  }

  function rasterizeVectorWalls(vecLayers, w, h) {
    const VB = ns.vectorBezier;
    const wall = new Uint8Array(w * h);
    if (!VB || !vecLayers || vecLayers.length === 0) return { wall, count: 0 };
    let count = 0;
    for (let li = 0; li < vecLayers.length; li++) {
      const strokes = vecLayers[li].strokes || [];
      for (let si = 0; si < strokes.length; si++) {
        const st = strokes[si];
        const segCount = VB.getSegmentCount(st);
        for (let i = 0; i < segCount; i++) {
          const sc = VB.getSegmentCoords(st, i);
          const len = VB.cubicArcLength(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y);
          // Step every 0.25 px so every pixel along any curve touches the next at least diagonally! (Page 19)
          const steps = Math.max(4, Math.ceil(len * 4));
          for (let k = 0; k <= steps; k++) {
            const p = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, k / steps);
            const ix = Math.floor(p.x);
            const iy = Math.floor(p.y);
            if (ix >= 0 && ix < w && iy >= 0 && iy < h) {
              const idx = iy * w + ix;
              if (!wall[idx]) { wall[idx] = 1; count++; }
            }
          }
        }
      }
    }
    return { wall, count };
  }

  // Non-recursive 4-connected flood over fillable (0/1) mask (with optional 8-connected fault-proof flag for ED4!)
  function floodFromSeedMask(fillable, w, h, sx, sy, outMask, allowDiagonalFault) {
    const startIdx = sy * w + sx;
    if (!fillable[startIdx]) return { count: 0, minX: w, minY: h, maxX: 0, maxY: 0 };
    const stack = new Int32Array(w * h);
    let sp = 0;
    outMask[startIdx] = 255;
    stack[sp++] = startIdx;
    let count = 0, minX = sx, minY = sy, maxX = sx, maxY = sy;
    while (sp > 0) {
      const idx = stack[--sp];
      const y = (idx / w) | 0;
      const x = idx - y * w;
      count++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      // 4 side neighbours ONLY (Page 19: prevents leaking through diagonal steps of a 1-px curved wall!)
      if (x > 0 && fillable[idx - 1] && !outMask[idx - 1]) { outMask[idx - 1] = 255; stack[sp++] = idx - 1; }
      if (x + 1 < w && fillable[idx + 1] && !outMask[idx + 1]) { outMask[idx + 1] = 255; stack[sp++] = idx + 1; }
      if (y > 0 && fillable[idx - w] && !outMask[idx - w]) { outMask[idx - w] = 255; stack[sp++] = idx - w; }
      if (y + 1 < h && fillable[idx + w] && !outMask[idx + w]) { outMask[idx + w] = 255; stack[sp++] = idx + w; }
      if (allowDiagonalFault) {
        if (x > 0 && y > 0 && fillable[idx - w - 1] && !outMask[idx - w - 1]) { outMask[idx - w - 1] = 255; stack[sp++] = idx - w - 1; }
        if (x + 1 < w && y > 0 && fillable[idx - w + 1] && !outMask[idx - w + 1]) { outMask[idx - w + 1] = 255; stack[sp++] = idx - w + 1; }
        if (x > 0 && y + 1 < h && fillable[idx + w - 1] && !outMask[idx + w - 1]) { outMask[idx + w - 1] = 255; stack[sp++] = idx + w - 1; }
        if (x + 1 < w && y + 1 < h && fillable[idx + w + 1] && !outMask[idx + w + 1]) { outMask[idx + w + 1] = 255; stack[sp++] = idx + w + 1; }
      }
    }
    return { count, minX, minY, maxX: maxX + 1, maxY: maxY + 1 };
  }

  // ==================== FLOOD FILL BUCKET (FL1-FL4, M48, Stage 5B ED4) ====================
  // opts: { color: {r,g,b} (0..1), opacity (0..1), tolerance (0..255), sampleAll (bool),
  //         referenceMode ('all'|'reference'|'layer'), fillToVectorPath (bool), includeVectorPath (bool),
  //         closeGapsPx (default 4, 0=off), expandPx (default 1, 0..4), antiAlias (bool) }
  function bucketFill(doc, history, seedX, seedY, opts) {
    const o = opts || {};
    const node = doc.getActiveLayer();
    if (!node || node.kind !== 'layer') return { ok: false, reason: 'Select a paint layer to fill' };
    if (node.isVector) return { ok: false, reason: 'Fill cannot paint directly on a vector layer (add a pixel layer below, or Rasterize first)' };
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
    const referenceMode = o.referenceMode || (o.sampleAll === false ? 'layer' : 'all');
    const sampleAll = referenceMode !== 'layer';
    const closeGapsPx = Math.max(0, Math.min(16, Math.round(o.closeGapsPx !== undefined ? o.closeGapsPx : 4)));
    const expandPx = Math.max(0, Math.min(4, Math.round(o.expandPx !== undefined ? o.expandPx : 1)));
    const antiAlias = o.antiAlias !== false;
    const fillToVectorPath = Boolean(o.fillToVectorPath);
    const includeVectorPath = o.includeVectorPath !== false;

    const total = w * h;
    const fillMask = new Uint8Array(total);
    let res;

    const refInfo = fillToVectorPath ? collectFillReferenceLayers(doc, referenceMode) : null;
    const hasRefVectors = Boolean(refInfo && refInfo.vecLayers.length > 0 && ns.vectorBezier);

    if (fillToVectorPath && hasRefVectors) {
      // Stage 5B Fill up to vector path (Page 19, ED4):
      // 1. Rasterize centre lines of reference vector layers into 1-px walls (NEVER use vector ink pixels!).
      const { wall } = rasterizeVectorWalls(refInfo.vecLayers, w, h);
      // 2. Combine with non-vector pixel layers in reference (e.g. existing flat colours on current layer)
      const fillable = new Uint8Array(total);
      const barrier = new Uint8Array(total);
      // Seed colour on active pixel layer (and any non-vector reference pixel layers)
      const pixLayers = refInfo.pixLayers;
      const seedCols = pixLayers.map(l => {
        const p = (sy * w + sx) * 4;
        return [l.pixels[p], l.pixels[p + 1], l.pixels[p + 2], l.pixels[p + 3]];
      });
      for (let i = 0; i < total; i++) {
        if (wall[i]) { barrier[i] = 1; continue; }
        let ok = true;
        const p4 = i * 4;
        for (let k = 0; k < pixLayers.length; k++) {
          const px = pixLayers[k].pixels;
          const sc = seedCols[k];
          if (Math.abs(px[p4] - sc[0]) > tol || Math.abs(px[p4 + 1] - sc[1]) > tol ||
              Math.abs(px[p4 + 2] - sc[2]) > tol || Math.abs(px[p4 + 3] - sc[3]) > tol) {
            ok = false; break;
          }
        }
        if (ok) fillable[i] = 1;
        else barrier[i] = 1;
      }

      if (wall[sy * w + sx]) return { ok: true, filledPixels: 0 };

      if (closeGapsPx > 0) {
        let gapR = Math.max(1, Math.ceil(closeGapsPx / 2));
        const thickBarrier = new Uint8Array(total);
        dilateBinaryRect(barrier, thickBarrier, w, h, 0, 0, w, h, gapR);
        while (thickBarrier[sy * w + sx] && gapR > 1) {
          gapR--;
          thickBarrier.fill(0);
          dilateBinaryRect(barrier, thickBarrier, w, h, 0, 0, w, h, gapR);
        }
        if (!thickBarrier[sy * w + sx]) {
          const floodable = new Uint8Array(total);
          for (let i = 0; i < total; i++) if (fillable[i] && !thickBarrier[i]) floodable[i] = 1;
          res = floodFromSeedMask(floodable, w, h, sx, sy, fillMask, Boolean(o._fault8Connected));
          if (res.count > 0) {
            const grown = growFillMaskInBox(fillMask, w, h, res, gapR, fillable);
            res.minX = grown.minX; res.minY = grown.minY; res.maxX = grown.maxX; res.maxY = grown.maxY;
          }
        } else {
          res = floodFromSeedMask(fillable, w, h, sx, sy, fillMask, Boolean(o._fault8Connected));
        }
      } else {
        res = floodFromSeedMask(fillable, w, h, sx, sy, fillMask, Boolean(o._fault8Connected));
      }

      if (res.count === 0) return { ok: true, filledPixels: 0 };

      // 3. Include vector path: add every wall pixel adjacent to the filled region so fill reaches exact centre line (zero halo!)
      if (includeVectorPath) {
        const bx0 = Math.max(0, res.minX - 1), by0 = Math.max(0, res.minY - 1);
        const bx1 = Math.min(w, res.maxX + 1), by1 = Math.min(h, res.maxY + 1);
        const toAdd = [];
        for (let py = by0; py < by1; py++) {
          const row = py * w;
          for (let px = bx0; px < bx1; px++) {
            const idx = row + px;
            if (!wall[idx] || fillMask[idx]) continue;
            const adj = (px > 0 && fillMask[idx - 1]) || (px + 1 < w && fillMask[idx + 1])
              || (py > 0 && fillMask[idx - w]) || (py + 1 < h && fillMask[idx + w]);
            if (adj) toAdd.push(idx);
          }
        }
        for (let i = 0; i < toAdd.length; i++) {
          const idx = toAdd[i];
          fillMask[idx] = 255;
          const py = (idx / w) | 0, px = idx - py * w;
          if (px < res.minX) res.minX = px;
          if (px + 1 > res.maxX) res.maxX = px + 1;
          if (py < res.minY) res.minY = py;
          if (py + 1 > res.maxY) res.maxY = py + 1;
        }
      }
    } else {
      const src = (referenceMode === 'reference')
        ? (function () {
            // Composite only reference layers (+ active layer) into a reference buffer
            const tmp = new Uint8ClampedArray(total * 4);
            const all = doc.getAllNodesFlat();
            for (let i = all.length - 1; i >= 0; i--) {
              const e = all[i];
              if (!e.effectiveVisible || e.node.kind !== 'layer') continue;
              if (!e.node.reference && e.node.id !== node.id) continue;
              const lp = e.node.pixels;
              for (let p = 0; p < lp.length; p += 4) {
                const a = lp[p + 3];
                if (a === 0) continue;
                const inv = 1 - a / 255;
                tmp[p] = clampByte(lp[p] + tmp[p] * inv);
                tmp[p + 1] = clampByte(lp[p + 1] + tmp[p + 1] * inv);
                tmp[p + 2] = clampByte(lp[p + 2] + tmp[p + 2] * inv);
                tmp[p + 3] = clampByte(a + tmp[p + 3] * inv);
              }
            }
            return tmp;
          })()
        : Sel.getReferencePremulRgba(doc, sampleAll);

      if (closeGapsPx > 0) {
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
          res = Sel.scanlineFloodMask(src, w, h, sx, sy, tol, fillMask, null);
        } else {
          let gapR = Math.max(1, Math.ceil(closeGapsPx / 2));
          const thickBarrier = new Uint8Array(total);
          dilateBinaryRect(barrier, thickBarrier, w, h, 0, 0, w, h, gapR);
          while (thickBarrier[sy * w + sx] && gapR > 1) {
            gapR--;
            thickBarrier.fill(0);
            dilateBinaryRect(barrier, thickBarrier, w, h, 0, 0, w, h, gapR);
          }
          const useBarrier = thickBarrier[sy * w + sx] ? null : thickBarrier;
          res = Sel.scanlineFloodMask(src, w, h, sx, sy, tol, fillMask, useBarrier);
          if (useBarrier && res.count > 0) {
            const grown = growFillMaskInBox(fillMask, w, h, res, gapR, fillable);
            res.minX = grown.minX; res.minY = grown.minY; res.maxX = grown.maxX; res.maxY = grown.maxY;
          }
        }
      } else {
        res = Sel.scanlineFloodMask(src, w, h, sx, sy, tol, fillMask, null);
      }

      if (res.count === 0) return { ok: true, filledPixels: 0 };
    }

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
