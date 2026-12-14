(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const VB = ns.vectorBezier;
  const VR = ns.vectorRenderer;

  // Exact cubic quarter-ellipse handle ratio: 4 * (sqrt(2) - 1) / 3 = 0.5522847498307936 (< 0.028% max radial error!)
  const ELLIPSE_KAPPA = 4 * (Math.SQRT2 - 1) / 3;

  function constrainLineEnd(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return { x: x1, y: y1 };
    const ang = Math.atan2(dy, dx);
    const snap = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    return { x: x0 + len * Math.cos(snap), y: y0 + len * Math.sin(snap) };
  }

  function computeShapeBounds(x0, y0, x1, y1, constrainSquare, fromCenter) {
    let dx = x1 - x0, dy = y1 - y0;
    if (constrainSquare) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * side;
      dy = (dy < 0 ? -1 : 1) * side;
    }
    if (fromCenter) {
      return {
        x: x0 - Math.abs(dx),
        y: y0 - Math.abs(dy),
        w: Math.abs(dx) * 2,
        h: Math.abs(dy) * 2
      };
    }
    const ex = x0 + dx, ey = y0 + dy;
    return {
      x: Math.min(x0, ex),
      y: Math.min(y0, ey),
      w: Math.abs(ex - x0),
      h: Math.abs(ey - y0)
    };
  }

  function buildStraightAnchors(pts, closed, pressure) {
    const p = pressure !== undefined ? pressure : 1.0;
    const n = pts.length;
    const anchors = [];
    for (let i = 0; i < n; i++) {
      const cur = pts[i];
      const prev = i > 0 ? pts[i - 1] : (closed ? pts[n - 1] : cur);
      const next = i + 1 < n ? pts[i + 1] : (closed ? pts[0] : cur);
      const inX = (i > 0 || closed) ? (cur.x + (prev.x - cur.x) / 3) : cur.x;
      const inY = (i > 0 || closed) ? (cur.y + (prev.y - cur.y) / 3) : cur.y;
      const outX = (i + 1 < n || closed) ? (cur.x + (next.x - cur.x) / 3) : cur.x;
      const outY = (i + 1 < n || closed) ? (cur.y + (next.y - cur.y) / 3) : cur.y;
      anchors.push({
        x: cur.x, y: cur.y,
        inX, inY, outX, outY,
        corner: true,
        pressure: cur.pressure !== undefined ? cur.pressure : p,
        widthScale: 1.0,
        opacityScale: 1.0,
        d: 0
      });
    }
    return anchors;
  }

  function createLineStroke(x0, y0, x1, y1, opts) {
    const o = opts || {};
    const anchors = buildStraightAnchors([{ x: x0, y: y0 }, { x: x1, y: y1 }], false, o.pressure);
    return VB.createVectorStroke({
      brush: o.brush,
      color: o.color,
      seed: o.seed,
      closed: false,
      assignDabDistances: true,
      anchors
    });
  }

  function createPolylineStroke(points, opts) {
    const o = opts || {};
    if (!points || points.length < 2) return null;
    const closed = Boolean(o.closed && points.length >= 3);
    const anchors = buildStraightAnchors(points, closed, o.pressure);
    return VB.createVectorStroke({
      brush: o.brush,
      color: o.color,
      seed: o.seed,
      closed,
      assignDabDistances: true,
      anchors
    });
  }

  function createRectangleStroke(x, y, w, h, opts) {
    const o = opts || {};
    if (!(w > 0) || !(h > 0)) return null;
    const pts = [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h }
    ];
    const anchors = buildStraightAnchors(pts, true, o.pressure);
    return VB.createVectorStroke({
      brush: o.brush,
      color: o.color,
      seed: o.seed,
      closed: true,
      assignDabDistances: true,
      anchors
    });
  }

  function createEllipseStroke(cx, cy, rx, ry, opts) {
    const o = opts || {};
    if (!(rx > 0) || !(ry > 0)) return null;
    const p = o.pressure !== undefined ? o.pressure : 1.0;
    const kx = rx * ELLIPSE_KAPPA;
    const ky = ry * ELLIPSE_KAPPA;
    const anchors = [
      { x: cx + rx, y: cy,      inX: cx + rx, inY: cy - ky, outX: cx + rx, outY: cy + ky, corner: false, pressure: p, widthScale: 1, opacityScale: 1, d: 0 },
      { x: cx,      y: cy + ry, inX: cx + kx, inY: cy + ry, outX: cx - kx, outY: cy + ry, corner: false, pressure: p, widthScale: 1, opacityScale: 1, d: 0 },
      { x: cx - rx, y: cy,      inX: cx - rx, inY: cy + ky, outX: cx - rx, outY: cy - ky, corner: false, pressure: p, widthScale: 1, opacityScale: 1, d: 0 },
      { x: cx,      y: cy - ry, inX: cx - kx, inY: cy - ry, outX: cx + kx, outY: cy - ry, corner: false, pressure: p, widthScale: 1, opacityScale: 1, d: 0 }
    ];
    return VB.createVectorStroke({
      brush: o.brush,
      color: o.color,
      seed: o.seed,
      closed: true,
      assignDabDistances: true,
      anchors
    });
  }

  // Paint an ordinary shape stroke onto a pixel layer with proper tile-captured undo!
  function commitShapeToLayer(stroke, doc, history) {
    if (!stroke || !doc || !history) return { ok: false, reason: 'Invalid target' };
    const perm = history.checkEditPermission('paint');
    if (!perm.ok) return perm;
    const lay = doc.getActiveLayer();
    if (!lay || lay.kind !== 'layer') return { ok: false, reason: 'Select a paint or vector layer' };
    if (lay.isVector && doc.paintTarget === 'layer') {
      return history.addVectorStroke(lay.id, stroke);
    }
    // Pixel layer (or mask): render stroke into touched tiles with 1 undo step!
    if (!stroke._bbox) VB.computeStrokeBboxes(stroke);
    const rect = VR.bboxToRect(stroke._bbox);
    if (!rect) return { ok: false, reason: 'Empty shape' };
    const rx0 = Math.max(0, rect.x), ry0 = Math.max(0, rect.y);
    const rx1 = Math.min(doc.width, rect.x + rect.w), ry1 = Math.min(doc.height, rect.y + rect.h);
    if (rx1 <= rx0 || ry1 <= ry0) return { ok: false, reason: 'Shape outside canvas' };

    const TILE = 64;
    const tx0 = Math.floor(rx0 / TILE), ty0 = Math.floor(ry0 / TILE);
    const tx1 = Math.floor((rx1 - 1) / TILE), ty1 = Math.floor((ry1 - 1) / TILE);
    const touched = [];
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) touched.push(ty * doc.tilesX + tx);
    }

    // Capture tiles before painting into pixel layer
    const tileEntries = [];
    let bytes = 0;
    for (let i = 0; i < touched.length; i++) {
      const idx = touched[i];
      const tx = idx % doc.tilesX, ty = Math.floor(idx / doc.tilesX);
      const x = tx * TILE, y = ty * TILE;
      const w = Math.min(TILE, doc.width - x), h = Math.min(TILE, doc.height - y);
      const saved = new Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row++) {
        const sOff = ((y + row) * doc.width + x) * 4;
        saved.set(lay.pixels.subarray(sOff, sOff + w * 4), row * w * 4);
      }
      tileEntries.push({ x, y, w, h, data: saved });
      bytes += saved.byteLength;
    }

    // Render stroke directly into lay.pixels (respecting selection mask if active!)
    if (doc.selectionMask && doc.selectionMask.enabled) {
      const tmp = new Uint8ClampedArray(lay.pixels);
      VR.renderStrokeIntoRegion(stroke, tmp, doc.width, doc.height, { x: rx0, y: ry0, w: rx1 - rx0, h: ry1 - ry0 });
      const sel = doc.selectionMask.data;
      const inv255 = 1 / 255;
      for (let py = ry0; py < ry1; py++) {
        for (let px = rx0; px < rx1; px++) {
          const s = sel[py * doc.width + px];
          if (s === 0) continue;
          const o = (py * doc.width + px) * 4;
          if (s === 255) {
            lay.pixels[o] = tmp[o]; lay.pixels[o + 1] = tmp[o + 1]; lay.pixels[o + 2] = tmp[o + 2]; lay.pixels[o + 3] = tmp[o + 3];
          } else {
            const f = s * inv255, inv = 1 - f;
            lay.pixels[o]     = Math.round(lay.pixels[o] * inv + tmp[o] * f);
            lay.pixels[o + 1] = Math.round(lay.pixels[o + 1] * inv + tmp[o + 1] * f);
            lay.pixels[o + 2] = Math.round(lay.pixels[o + 2] * inv + tmp[o + 2] * f);
            lay.pixels[o + 3] = Math.round(lay.pixels[o + 3] * inv + tmp[o + 3] * f);
          }
        }
      }
    } else {
      VR.renderStrokeIntoRegion(stroke, lay.pixels, doc.width, doc.height, { x: rx0, y: ry0, w: rx1 - rx0, h: ry1 - ry0 });
    }

    doc.invalidateCache();
    doc.markDirty({ x: rx0, y: ry0, w: rx1 - rx0, h: ry1 - ry0 });
    history.push({
      kind: 'layerTiles',
      nodeId: lay.id,
      tiles: tileEntries,
      bytes,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: 'layer',
      nextTarget: 'layer'
    });
    return { ok: true, layerId: lay.id, dirtyRect: { x: rx0, y: ry0, w: rx1 - rx0, h: ry1 - ry0 } };
  }

  ns.vectorShapes = {
    ELLIPSE_KAPPA,
    constrainLineEnd,
    computeShapeBounds,
    createLineStroke,
    createPolylineStroke,
    createRectangleStroke,
    createEllipseStroke,
    commitShapeToLayer
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.vectorShapes;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
