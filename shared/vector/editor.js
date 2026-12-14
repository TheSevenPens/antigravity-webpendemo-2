(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const VB = ns.vectorBezier;
  const VR = ns.vectorRenderer;
  const VE = ns.vectorEraser;

  function pointInPolygon(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function strokePadPx(stroke) {
    const b = stroke.brush || {};
    return Math.ceil((b.size || 16) * 2.5 + (b.scatter || 0) + 6);
  }

  function paddedSegmentBbox(stroke, segIdx) {
    if (!stroke._segBboxes) VB.computeStrokeBboxes(stroke);
    const sb = stroke._segBboxes[segIdx];
    if (!sb) return null;
    const pad = strokePadPx(stroke);
    return { minX: sb.minX - pad, minY: sb.minY - pad, maxX: sb.maxX + pad, maxY: sb.maxY + pad };
  }

  function adjacentSegmentIndices(stroke, anchorIdx) {
    const segCount = VB.getSegmentCount(stroke);
    const out = [];
    if (segCount <= 0) return out;
    if (stroke.closed) {
      out.push((anchorIdx - 1 + segCount) % segCount);
      out.push(anchorIdx % segCount);
    } else {
      if (anchorIdx > 0) out.push(anchorIdx - 1);
      if (anchorIdx < segCount) out.push(anchorIdx);
    }
    return out;
  }

  function unionAdjacentBboxes(strokeBefore, strokeAfter, anchorIdx) {
    let u = null;
    for (const s of [strokeBefore, strokeAfter]) {
      const idxs = adjacentSegmentIndices(s, anchorIdx);
      for (let i = 0; i < idxs.length; i++) {
        u = VR.unionBboxes(u, paddedSegmentBbox(s, idxs[i]));
      }
    }
    return u;
  }

  // ==================== OBJECT TOOL: PICKING, TRANSFORMING, RESTYLING ====================
  function pickStrokeAtPoint(strokes, docX, docY, tolDocPx) {
    const tol = tolDocPx !== undefined ? tolDocPx : 8;
    let best = null;
    let bestDist = tol;
    // Search top-to-bottom so newer overlapping strokes win ties!
    for (let i = strokes.length - 1; i >= 0; i--) {
      const st = strokes[i];
      const hit = VE.nearestPointOnStroke(st, docX, docY, bestDist);
      if (hit && hit.dist <= bestDist) {
        bestDist = hit.dist;
        best = { stroke: st, index: i, s: hit.s, x: hit.x, y: hit.y, dist: hit.dist };
      }
    }
    return best;
  }

  function pickStrokesInRect(strokes, rect) {
    const x0 = rect.x, y0 = rect.y, x1 = rect.x + rect.w, y1 = rect.y + rect.h;
    const rBox = { minX: x0, minY: y0, maxX: x1, maxY: y1 };
    const picked = [];
    for (let i = 0; i < strokes.length; i++) {
      const st = strokes[i];
      if (!st._curveBbox) VB.computeStrokeBboxes(st);
      const cb = st._curveBbox;
      if (cb.maxX < x0 || cb.minX > x1 || cb.maxY < y0 || cb.minY > y1) continue;
      const flatSegs = VE.getFlattenedSegments(st);
      let touches = false;
      for (let s = 0; s < flatSegs.length && !touches; s++) {
        const chords = flatSegs[s];
        for (let c = 0; c < chords.length; c++) {
          const ch = chords[c];
          if (ch.maxX < x0 || ch.minX > x1 || ch.maxY < y0 || ch.minY > y1) continue;
          // Endpoint inside rect or chord crosses rect
          if ((ch.x0 >= x0 && ch.x0 <= x1 && ch.y0 >= y0 && ch.y0 <= y1) ||
              (ch.x1 >= x0 && ch.x1 <= x1 && ch.y1 >= y0 && ch.y1 <= y1)) {
            touches = true; break;
          }
          // Cohen-Sutherland / parametric line-AABB clipping
          const dx = ch.x1 - ch.x0, dy = ch.y1 - ch.y0;
          let tMin = 0, tMax = 1;
          const checks = [[-dx, ch.x0 - x0], [dx, x1 - ch.x0], [-dy, ch.y0 - y0], [dy, y1 - ch.y0]];
          let ok = true;
          for (let k = 0; k < 4; k++) {
            const p = checks[k][0], q = checks[k][1];
            if (Math.abs(p) < 1e-12) { if (q < 0) { ok = false; break; } }
            else {
              const r = q / p;
              if (p < 0) { if (r > tMax) { ok = false; break; } if (r > tMin) tMin = r; }
              else { if (r < tMin) { ok = false; break; } if (r < tMax) tMax = r; }
            }
          }
          if (ok && tMin <= tMax) { touches = true; break; }
        }
      }
      if (touches) picked.push(st.id);
    }
    return picked;
  }

  function pickStrokesInLasso(strokes, polyPts) {
    if (!polyPts || polyPts.length < 3) return [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < polyPts.length; i++) {
      if (polyPts[i].x < minX) minX = polyPts[i].x;
      if (polyPts[i].y < minY) minY = polyPts[i].y;
      if (polyPts[i].x > maxX) maxX = polyPts[i].x;
      if (polyPts[i].y > maxY) maxY = polyPts[i].y;
    }
    const picked = [];
    for (let i = 0; i < strokes.length; i++) {
      const st = strokes[i];
      if (!st._curveBbox) VB.computeStrokeBboxes(st);
      const cb = st._curveBbox;
      if (cb.maxX < minX || cb.minX > maxX || cb.maxY < minY || cb.minY > maxY) continue;
      const flatSegs = VE.getFlattenedSegments(st);
      let touches = false;
      for (let s = 0; s < flatSegs.length && !touches; s++) {
        const chords = flatSegs[s];
        for (let c = 0; c < chords.length; c++) {
          const ch = chords[c];
          if (pointInPolygon(ch.x0, ch.y0, polyPts) || pointInPolygon(ch.x1, ch.y1, polyPts) ||
              pointInPolygon(0.5 * (ch.x0 + ch.x1), 0.5 * (ch.y0 + ch.y1), polyPts)) {
            touches = true; break;
          }
        }
      }
      if (touches) picked.push(st.id);
    }
    return picked;
  }

  function computeSelectedBbox(strokes, selectedIdSet) {
    let b = null;
    for (let i = 0; i < strokes.length; i++) {
      const st = strokes[i];
      if (!selectedIdSet.has(st.id)) continue;
      if (!st._curveBbox) VB.computeStrokeBboxes(st);
      b = VR.unionBboxes(b, st._curveBbox);
    }
    return b;
  }

  // Transform stroke anchors, handles, dab distances (and optionally brush line width) cleanly! (Page 19)
  function transformOneStroke(stroke, state, scaleLineWidth) {
    const rad = (state.angleDeg || 0) * Math.PI / 180;
    const cosA = Math.cos(rad), sinA = Math.sin(rad);
    const sx = (state.scaleX !== undefined ? state.scaleX : 1) * (state.flipH ? -1 : 1);
    const sy = (state.scaleY !== undefined ? state.scaleY : 1) * (state.flipV ? -1 : 1);
    const px = state.pivotX || 0, py = state.pivotY || 0;
    const tx = state.tx || 0, ty = state.ty || 0;
    const linScale = Math.sqrt(Math.abs(sx * sy));

    function mapPt(x, y) {
      const lx = (x - px) * sx, ly = (y - py) * sy;
      return { x: px + tx + lx * cosA - ly * sinA, y: py + ty + lx * sinA + ly * cosA };
    }
    function mapVec(vx, vy) {
      const lx = vx * sx, ly = vy * sy;
      return { x: lx * cosA - ly * sinA, y: lx * sinA + ly * cosA };
    }
    function mapEndClip(c) {
      if (!c) return null;
      const cp = mapPt(c.x, c.y);
      const tv = mapVec(c.tx, c.ty);
      const tLen = Math.hypot(tv.x, tv.y) || 1;
      const nv = mapVec(c.nx, c.ny);
      const nLen = Math.hypot(nv.x, nv.y) || 1;
      return {
        x: cp.x, y: cp.y,
        tx: tv.x / tLen, ty: tv.y / tLen,
        nx: nv.x / nLen, ny: nv.y / nLen,
        kappa: linScale > 1e-6 ? ((c.kappa || 0) / linScale) : 0,
        range: (c.range || 0) * linScale,
        maxAlong: (c.maxAlong || 0) * linScale
      };
    }

    const copy = VB.cloneVectorStroke(stroke, true);
    if (copy.startClip) copy.startClip = mapEndClip(copy.startClip);
    if (copy.endClip) copy.endClip = mapEndClip(copy.endClip);
    for (let i = 0; i < copy.anchors.length; i++) {
      const a = copy.anchors[i];
      const p = mapPt(a.x, a.y);
      const pin = mapPt(a.inX, a.inY);
      const pout = mapPt(a.outX, a.outY);
      a.x = p.x; a.y = p.y;
      a.inX = pin.x; a.inY = pin.y;
      a.outX = pout.x; a.outY = pout.y;
      // Page 19: "The dab distances of page 17 scale with the stroke."
      a.d = (a.d || 0) * linScale;
      if (a.inD !== undefined && a.inD !== null) a.inD = a.inD * linScale;
    }
    if (copy.endD !== undefined) copy.endD = copy.endD * linScale;
    if (copy.taperTotalD !== undefined) copy.taperTotalD = copy.taperTotalD * linScale;

    if (scaleLineWidth) {
      copy.brush.size = Math.max(0.5, copy.brush.size * linScale);
      if (copy.brush.minWidth) copy.brush.minWidth = Math.max(0.25, copy.brush.minWidth * linScale);
      if (copy.brush.scatter) copy.brush.scatter = copy.brush.scatter * linScale;
    }
    VB.computeStrokeBboxes(copy);
    return copy;
  }

  // Restyle selected strokes (color, opacity, size, or whole brush preset) preserving seed & dab distances!
  function restyleSelectedStrokes(strokes, selectedIdSet, patch) {
    let dirtyBbox = null;
    const next = [];
    let changed = false;
    for (let i = 0; i < strokes.length; i++) {
      const st = strokes[i];
      if (!selectedIdSet.has(st.id)) {
        next.push(st);
        continue;
      }
      changed = true;
      if (!st._bbox) VB.computeStrokeBboxes(st);
      dirtyBbox = VR.unionBboxes(dirtyBbox, st._bbox);
      const copy = VB.cloneVectorStroke(st, true); // keeps exact seed, anchors, d, id!
      if (patch.brushPreset) {
        const keepColor = patch.color || copy.brush.color;
        const keepSize = patch.size !== undefined ? patch.size : copy.brush.size;
        const keepOpacity = patch.opacity !== undefined ? patch.opacity : copy.brush.opacity;
        copy.brush = VB.cloneBrushForStroke(patch.brushPreset, keepColor);
        copy.brush.size = keepSize;
        copy.brush.opacity = keepOpacity;
      } else {
        if (patch.color) copy.brush.color = { r: patch.color.r, g: patch.color.g, b: patch.color.b };
        if (patch.size !== undefined) copy.brush.size = Math.max(0.5, patch.size);
        if (patch.opacity !== undefined) copy.brush.opacity = Math.max(0.01, Math.min(1, patch.opacity));
      }
      VB.computeStrokeBboxes(copy);
      dirtyBbox = VR.unionBboxes(dirtyBbox, copy._bbox);
      next.push(copy);
    }
    return { changed, strokes: next, dirtyBbox };
  }

  // ==================== CONTROL POINT TOOL OPERATIONS ====================
  function pickAnchorAtPoint(strokes, docX, docY, tolDocPx, filterStrokeId) {
    const tol = tolDocPx !== undefined ? tolDocPx : 10;
    let best = null, bestDist = tol;
    for (let i = strokes.length - 1; i >= 0; i--) {
      const st = strokes[i];
      if (filterStrokeId !== undefined && filterStrokeId !== null && st.id !== filterStrokeId) continue;
      if (!st._curveBbox) VB.computeStrokeBboxes(st);
      const cb = st._curveBbox;
      if (docX < cb.minX - tol - 1 || docX > cb.maxX + tol + 1 || docY < cb.minY - tol - 1 || docY > cb.maxY + tol + 1) continue;
      for (let a = 0; a < st.anchors.length; a++) {
        const anc = st.anchors[a];
        const d = Math.hypot(anc.x - docX, anc.y - docY);
        if (d <= bestDist) {
          bestDist = d;
          best = { stroke: st, strokeIndex: i, strokeId: st.id, anchorIndex: a, dist: d, isEndpoint: !st.closed && (a === 0 || a === st.anchors.length - 1) };
        }
      }
    }
    return best;
  }

  function pickHandleAtPoint(stroke, anchorIdx, docX, docY, tolDocPx) {
    if (!stroke || anchorIdx < 0 || anchorIdx >= stroke.anchors.length) return null;
    const tol = tolDocPx !== undefined ? tolDocPx : 10;
    const a = stroke.anchors[anchorIdx];
    const hasIn = stroke.closed || anchorIdx > 0;
    const hasOut = stroke.closed || anchorIdx < stroke.anchors.length - 1;
    let best = null, bestDist = tol;
    if (hasIn) {
      const dIn = Math.hypot(a.inX - docX, a.inY - docY);
      if (dIn <= bestDist && Math.hypot(a.inX - a.x, a.inY - a.y) > 0.5) { bestDist = dIn; best = 'in'; }
    }
    if (hasOut) {
      const dOut = Math.hypot(a.outX - docX, a.outY - docY);
      if (dOut <= bestDist && Math.hypot(a.outX - a.x, a.outY - a.y) > 0.5) { bestDist = dOut; best = 'out'; }
    }
    return best;
  }

  // Move anchor + its handles locally (never changes d -> ONLY its 2 adjacent segments redraw!)
  function moveAnchor(stroke, anchorIdx, dx, dy) {
    const copy = VB.cloneVectorStroke(stroke, true);
    const a = copy.anchors[anchorIdx];
    if (!a) return { stroke: copy, dirtyBbox: null };
    a.x += dx; a.y += dy;
    a.inX += dx; a.inY += dy;
    a.outX += dx; a.outY += dy;
    if (!copy.closed && anchorIdx === 0 && copy.startClip) delete copy.startClip;
    if (!copy.closed && anchorIdx === copy.anchors.length - 1 && copy.endClip) delete copy.endClip;
    VB.computeStrokeBboxes(copy);
    return { stroke: copy, dirtyBbox: unionAdjacentBboxes(stroke, copy, anchorIdx) };
  }

  // Move one handle; if smooth (!corner), mirror opposite handle direction keeping its length!
  function moveHandle(stroke, anchorIdx, which, newX, newY) {
    const copy = VB.cloneVectorStroke(stroke, true);
    const a = copy.anchors[anchorIdx];
    if (!a) return { stroke: copy, dirtyBbox: null };
    if (which === 'in') {
      a.inX = newX; a.inY = newY;
      if (!a.corner) {
        const vx = a.x - newX, vy = a.y - newY;
        const vLen = Math.hypot(vx, vy);
        const oppLen = Math.hypot(a.outX - a.x, a.outY - a.y);
        if (vLen > 1e-6 && oppLen > 1e-6) {
          a.outX = a.x + (vx / vLen) * oppLen;
          a.outY = a.y + (vy / vLen) * oppLen;
        }
      }
    } else if (which === 'out') {
      a.outX = newX; a.outY = newY;
      if (!a.corner) {
        const vx = a.x - newX, vy = a.y - newY;
        const vLen = Math.hypot(vx, vy);
        const oppLen = Math.hypot(a.inX - a.x, a.inY - a.y);
        if (vLen > 1e-6 && oppLen > 1e-6) {
          a.inX = a.x + (vx / vLen) * oppLen;
          a.inY = a.y + (vy / vLen) * oppLen;
        }
      }
    }
    VB.computeStrokeBboxes(copy);
    return { stroke: copy, dirtyBbox: unionAdjacentBboxes(stroke, copy, anchorIdx) };
  }

  // Add an anchor on the line via exact de Casteljau cut (0 px line shift, 0 px pixel diff!)
  function addAnchorAtS(stroke, s) {
    const inserted = VB.insertAnchorAtS(stroke, s);
    inserted.id = stroke.id;
    return { stroke: inserted, dirtyBbox: null };
  }

  // Delete an anchor: refit its two neighbouring segments as ONE cubic through sampled points, preserving all other anchors' d!
  function deleteAnchor(stroke, anchorIdx) {
    const n = stroke.anchors.length;
    if (!stroke.closed && n <= 2) return null; // Cannot leave < 2 anchors on open stroke
    if (stroke.closed && n <= 3) return null;  // Cannot leave < 3 anchors on closed shape

    const copy = VB.cloneVectorStroke(stroke, true);
    let dirtyBbox = unionAdjacentBboxes(stroke, stroke, anchorIdx);

    // Deleting start or end anchor of an open stroke -> simply drop it
    if (!copy.closed && (anchorIdx === 0 || anchorIdx === n - 1)) {
      copy.anchors.splice(anchorIdx, 1);
      if (anchorIdx === 0) {
        copy.anchors[0].inX = copy.anchors[0].x;
        copy.anchors[0].inY = copy.anchors[0].y;
        delete copy.anchors[0].inD;
      } else {
        const last = copy.anchors[copy.anchors.length - 1];
        last.outX = last.x; last.outY = last.y;
      }
      VB.computeStrokeBboxes(copy);
      return { stroke: copy, dirtyBbox };
    }

    // Interior anchor (or any anchor on closed stroke): refit segments (prev->cur) + (cur->next) as a single cubic!
    const prevIdx = (anchorIdx - 1 + n) % n;
    const nextIdx = (anchorIdx + 1) % n;
    const sc0 = VB.getSegmentCoords(copy, prevIdx);
    const sc1 = VB.getSegmentCoords(copy, anchorIdx);

    // Sample 24 points along the two original segments
    const samples = [];
    for (let i = 0; i <= 12; i++) {
      const p = VB.evalCubicPoint(sc0.p0x, sc0.p0y, sc0.p1x, sc0.p1y, sc0.p2x, sc0.p2y, sc0.p3x, sc0.p3y, i / 12);
      samples.push({ x: p.x, y: p.y, pressure: VB.lerp(sc0.a0.pressure, sc0.a1.pressure, i / 12) });
    }
    for (let i = 1; i <= 12; i++) {
      const p = VB.evalCubicPoint(sc1.p0x, sc1.p0y, sc1.p1x, sc1.p1y, sc1.p2x, sc1.p2y, sc1.p3x, sc1.p3y, i / 12);
      samples.push({ x: p.x, y: p.y, pressure: VB.lerp(sc1.a0.pressure, sc1.a1.pressure, i / 12) });
    }

    // Fit one cubic between prevA and nextA using original end tangents & least-squares alpha!
    const aPrev = copy.anchors[prevIdx];
    const aNext = copy.anchors[nextIdx];
    const d0 = VB.evalCubicDeriv(sc0.p0x, sc0.p0y, sc0.p1x, sc0.p1y, sc0.p2x, sc0.p2y, sc0.p3x, sc0.p3y, 0);
    const d1 = VB.evalCubicDeriv(sc1.p0x, sc1.p0y, sc1.p1x, sc1.p1y, sc1.p2x, sc1.p2y, sc1.p3x, sc1.p3y, 1);
    const l0 = Math.hypot(d0.x, d0.y), l1 = Math.hypot(d1.x, d1.y);
    const tHat1 = l0 > 1e-6 ? { x: d0.x / l0, y: d0.y / l0 } : { x: 1, y: 0 };
    const tHat2 = l1 > 1e-6 ? { x: -d1.x / l1, y: -d1.y / l1 } : { x: -1, y: 0 };

    // Chord-length parameterization
    const u = new Float64Array(samples.length);
    let tot = 0;
    for (let i = 1; i < samples.length; i++) {
      tot += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
      u[i] = tot;
    }
    if (tot > 1e-9) for (let i = 1; i < samples.length; i++) u[i] /= tot;

    // 2x2 least squares for handle lengths aL, aR
    let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = u[i], om = 1 - t;
      const b0 = om * om * om, b1 = 3 * om * om * t, b2 = 3 * om * t * t, b3 = t * t * t;
      const a1x = tHat1.x * b1, a1y = tHat1.y * b1;
      const a2x = tHat2.x * b2, a2y = tHat2.y * b2;
      c00 += a1x * a1x + a1y * a1y;
      c01 += a1x * a2x + a1y * a2y;
      c11 += a2x * a2x + a2y * a2y;
      const rx = samples[i].x - (aPrev.x * (b0 + b1) + aNext.x * (b2 + b3));
      const ry = samples[i].y - (aPrev.y * (b0 + b1) + aNext.y * (b2 + b3));
      x0 += a1x * rx + a1y * ry;
      x1 += a2x * rx + a2y * ry;
    }
    const det = c00 * c11 - c01 * c01;
    const segChord = Math.hypot(aNext.x - aPrev.x, aNext.y - aPrev.y);
    let aL = Math.abs(det) > 1e-12 ? (x0 * c11 - x1 * c01) / det : segChord / 3;
    let aR = Math.abs(det) > 1e-12 ? (c00 * x1 - c01 * x0) / det : segChord / 3;
    if (aL < 1e-3 || aR < 1e-3) { aL = segChord / 3; aR = segChord / 3; }

    aPrev.outX = aPrev.x + tHat1.x * aL;
    aPrev.outY = aPrev.y + tHat1.y * aL;
    aNext.inX = aNext.x + tHat2.x * aR;
    aNext.inY = aNext.y + tHat2.y * aR;

    copy.anchors.splice(anchorIdx, 1);
    VB.computeStrokeBboxes(copy);
    const newSegIdx = anchorIdx === 0 ? copy.anchors.length - 1 : Math.min(copy.anchors.length - 1, prevIdx);
    dirtyBbox = VR.unionBboxes(dirtyBbox, paddedSegmentBbox(copy, newSegIdx));
    return { stroke: copy, dirtyBbox };
  }

  // Toggle corner <-> smooth on an anchor (updating handles smoothly when turning smooth!)
  function toggleAnchorCorner(stroke, anchorIdx) {
    const copy = VB.cloneVectorStroke(stroke, true);
    const a = copy.anchors[anchorIdx];
    if (!a) return { stroke: copy, dirtyBbox: null };
    a.corner = !a.corner;
    if (!a.corner) {
      const n = copy.anchors.length;
      const hasPrev = copy.closed || anchorIdx > 0;
      const hasNext = copy.closed || anchorIdx < n - 1;
      if (hasPrev && hasNext) {
        const pPrev = copy.anchors[(anchorIdx - 1 + n) % n];
        const pNext = copy.anchors[(anchorIdx + 1) % n];
        let tx = pNext.x - pPrev.x, ty = pNext.y - pPrev.y;
        const tl = Math.hypot(tx, ty);
        if (tl > 1e-6) { tx /= tl; ty /= tl; } else { tx = 1; ty = 0; }
        const lenIn = Math.max(Math.hypot(a.inX - a.x, a.inY - a.y), Math.hypot(a.x - pPrev.x, a.y - pPrev.y) * 0.25);
        const lenOut = Math.max(Math.hypot(a.outX - a.x, a.outY - a.y), Math.hypot(pNext.x - a.x, pNext.y - a.y) * 0.25);
        a.inX = a.x - tx * lenIn; a.inY = a.y - ty * lenIn;
        a.outX = a.x + tx * lenOut; a.outY = a.y + ty * lenOut;
      }
    }
    VB.computeStrokeBboxes(copy);
    return { stroke: copy, dirtyBbox: unionAdjacentBboxes(stroke, copy, anchorIdx) };
  }

  // Adjust line width at an anchor independently of pen pressure (Page 19: Adjust line width)
  function adjustAnchorWidth(stroke, anchorIdx, widthScale) {
    const copy = VB.cloneVectorStroke(stroke, true);
    const a = copy.anchors[anchorIdx];
    if (!a) return { stroke: copy, dirtyBbox: null };
    a.widthScale = Math.max(0.05, Math.min(4.0, widthScale));
    VB.computeStrokeBboxes(copy);
    return { stroke: copy, dirtyBbox: unionAdjacentBboxes(stroke, copy, anchorIdx) };
  }

  // ==================== CONNECT (BY CHOOSING TWO ENDS OR BY GESTURE — ED1 & ED2) ====================
  function reverseStrokeDirection(stroke) {
    const copy = VB.cloneVectorStroke(stroke, false);
    const rev = [];
    const n = copy.anchors.length;
    const totalD = copy.anchors[n - 1].d || VB.strokeArcLength(copy);
    for (let i = n - 1; i >= 0; i--) {
      const a = copy.anchors[i];
      rev.push({
        x: a.x, y: a.y,
        inX: a.outX, inY: a.outY,
        outX: a.inX, outY: a.inY,
        corner: Boolean(a.corner),
        pressure: a.pressure,
        widthScale: a.widthScale,
        opacityScale: a.opacityScale,
        d: Math.max(0, totalD - (a.d || 0))
      });
    }
    copy.anchors = rev;
    copy.endD = rev[rev.length - 1].d;
    VB.computeStrokeBboxes(copy);
    return copy;
  }

  // Connect two explicit open stroke ends: endA/endB = { strokeId, isEnd: boolean }
  function connectChosenEnds(strokes, endA, endB) {
    if (!endA || !endB) return null;
    const idxA = strokes.findIndex(s => s.id === endA.strokeId);
    const idxB = strokes.findIndex(s => s.id === endB.strokeId);
    if (idxA < 0 || idxB < 0) return null;
    const sA = strokes[idxA], sB = strokes[idxB];
    if (sA.closed || sB.closed) return null;

    // Case 1: Same stroke, opposite ends -> close it into a closed shape! (ED1!)
    if (idxA === idxB) {
      if (Boolean(endA.isEnd) === Boolean(endB.isEnd)) return null;
      const copy = VB.cloneVectorStroke(sA, true);
      const aLast = copy.anchors[copy.anchors.length - 1];
      const aFirst = copy.anchors[0];
      const dx = aFirst.x - aLast.x, dy = aFirst.y - aLast.y;
      const joinLen = Math.hypot(dx, dy);
      aLast.corner = true;
      aFirst.corner = true;
      aLast.outX = aLast.x + dx / 3;
      aLast.outY = aLast.y + dy / 3;
      aFirst.inX = aFirst.x - dx / 3;
      aFirst.inY = aFirst.y - dy / 3;
      copy.closed = true;
      const sp = VB.getStrokeSpacingPx(copy);
      const rawEnd = (aLast.d || 0) + joinLen;
      copy.endD = Math.max(sp, Math.ceil(rawEnd / sp) * sp);
      VB.computeStrokeBboxes(copy);
      const next = strokes.slice();
      next[idxA] = copy;
      const dirtyBbox = VR.unionBboxes(sA._bbox, copy._bbox);
      return { strokes: next, joinedStroke: copy, dirtyBbox };
    }

    // Case 2: Two distinct open strokes -> orient so A ends at endA and B starts at endB! (ED2!)
    // Neither stroke's geometry moves; joined stroke takes A's brush, colour & seed!
    const normA = endA.isEnd ? VB.cloneVectorStroke(sA, true) : reverseStrokeDirection(sA);
    const normB = endB.isEnd ? reverseStrokeDirection(sB) : VB.cloneVectorStroke(sB, false);
    normA.id = sA.id;
    normA.seed = sA.seed;
    normA.brush = VB.cloneBrushForStroke(sA.brush);

    const aJoin = normA.anchors[normA.anchors.length - 1];
    const bJoin = normB.anchors[0];
    const dx = bJoin.x - aJoin.x, dy = bJoin.y - aJoin.y;
    const joinLen = Math.hypot(dx, dy);

    aJoin.corner = true;
    bJoin.corner = true;

    const dBase = (aJoin.d || 0) + joinLen;
    const bStartD = bJoin.d || 0;
    for (let i = 0; i < normB.anchors.length; i++) {
      normB.anchors[i].d = dBase + ((normB.anchors[i].d || 0) - bStartD);
      delete normB.anchors[i].inD;
    }

    let combinedAnchors;
    if (joinLen < 1e-4) {
      // Coincident endpoints -> merge into 1 corner anchor keeping both handles!
      aJoin.outX = bJoin.outX;
      aJoin.outY = bJoin.outY;
      combinedAnchors = normA.anchors.concat(normB.anchors.slice(1));
    } else {
      aJoin.outX = aJoin.x + dx / 3;
      aJoin.outY = aJoin.y + dy / 3;
      bJoin.inX = bJoin.x - dx / 3;
      bJoin.inY = bJoin.y - dy / 3;
      combinedAnchors = normA.anchors.concat(normB.anchors);
    }

    const joined = VB.createVectorStroke({
      id: sA.id,
      engineVersion: sA.engineVersion,
      seed: sA.seed,
      closed: false,
      anchors: combinedAnchors,
      endD: combinedAnchors[combinedAnchors.length - 1].d,
      brush: sA.brush,
      assignDabDistances: false
    });

    const next = [];
    for (let i = 0; i < strokes.length; i++) {
      if (i === idxA) next.push(joined);
      else if (i === idxB) continue;
      else next.push(strokes[i]);
    }
    const dirtyBbox = VR.unionBboxes(VR.unionBboxes(sA._bbox, sB._bbox), joined._bbox);
    return { strokes: next, joinedStroke: joined, dirtyBbox };
  }

  // Connect by gesture: find nearest open endpoint to startPt and nearest DIFFERENT open endpoint to endPt within maxDistPx!
  function findNearestOpenEndpoint(strokes, x, y, maxDistPx, exclude) {
    let best = null, bestDist = maxDistPx !== undefined ? maxDistPx : 20;
    for (let i = 0; i < strokes.length; i++) {
      const st = strokes[i];
      if (st.closed || st.anchors.length < 2) continue;
      const ends = [
        { strokeId: st.id, isEnd: false, pt: st.anchors[0] },
        { strokeId: st.id, isEnd: true,  pt: st.anchors[st.anchors.length - 1] }
      ];
      for (let k = 0; k < 2; k++) {
        const e = ends[k];
        if (exclude && e.strokeId === exclude.strokeId && e.isEnd === exclude.isEnd) continue;
        const d = Math.hypot(e.pt.x - x, e.pt.y - y);
        if (d <= bestDist) {
          bestDist = d;
          best = { strokeId: e.strokeId, isEnd: e.isEnd, dist: d, x: e.pt.x, y: e.pt.y };
        }
      }
    }
    return best;
  }

  function connectByGesture(strokes, startPt, endPt, maxDistPx) {
    const tol = maxDistPx !== undefined ? maxDistPx : 24;
    const eA = findNearestOpenEndpoint(strokes, startPt.x, startPt.y, tol, null);
    if (!eA) return null;
    const eB = findNearestOpenEndpoint(strokes, endPt.x, endPt.y, tol, eA);
    if (!eB) return null;
    return connectChosenEnds(strokes, eA, eB);
  }

  // ==================== SIMPLIFY (ED3) ====================
  function simplifyStroke(stroke, tolerancePx) {
    const tol = Math.max(0.5, tolerancePx !== undefined ? tolerancePx : 2.0);
    const segCount = VB.getSegmentCount(stroke);
    if (segCount <= 1) return VB.cloneVectorStroke(stroke, true);

    // Sample dense points along centre line (every ~1.5 px) preserving pressures & widthScales
    const pts = [];
    for (let i = 0; i < segCount; i++) {
      const sc = VB.getSegmentCoords(stroke, i);
      const len = VB.cubicArcLength(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y);
      const steps = Math.max(6, Math.min(80, Math.ceil(len / 1.5)));
      const startK = (i === 0) ? 0 : 1;
      for (let k = startK; k <= steps; k++) {
        const t = k / steps;
        const p = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
        pts.push({
          x: p.x, y: p.y,
          pressure: VB.lerp(sc.a0.pressure, sc.a1.pressure, t),
          widthScale: VB.lerp(sc.a0.widthScale, sc.a1.widthScale, t)
        });
      }
    }

    const refit = VB.fitPointsToStroke(pts, {
      posTol: tol,
      pressureTol: Math.max(0.05, Math.min(0.15, tol * 0.03)),
      cornerAngleDeg: 70,
      brush: stroke.brush,
      seed: stroke.seed
    });
    if (!refit) return VB.cloneVectorStroke(stroke, true);
    refit.id = stroke.id;
    refit.engineVersion = stroke.engineVersion;
    if (stroke.closed && refit.anchors.length >= 3) {
      // Re-close if last anchor coincides with first
      const first = refit.anchors[0], last = refit.anchors[refit.anchors.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) < tol + 1) {
        first.inX = last.inX; first.inY = last.inY;
        refit.anchors.pop();
        refit.closed = true;
        VB.assignInitialDabDistances(refit);
      }
    }
    VB.computeStrokeBboxes(refit);
    return refit;
  }

  // ==================== CONTROL POINT OVERLAY DRAWING ====================
  function drawControlPointsOverlay(ctx, view, stroke, opts) {
    if (!ctx || !view || !stroke) return;
    const o = opts || {};
    const dpr = o.dpr || (typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1);
    const activeAnchorIdx = o.activeAnchorIdx !== undefined ? o.activeAnchorIdx : -1;
    const selectedEnds = o.selectedEnds || [];
    const anchors = stroke.anchors;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 1. Draw handles for active anchor (or all anchors if showAllHandles)
    const showAll = Boolean(o.showAllHandles);
    for (let i = 0; i < anchors.length; i++) {
      if (!showAll && i !== activeAnchorIdx) continue;
      const a = anchors[i];
      const pA = view.docToView(a.x, a.y);
      const hasIn = stroke.closed || i > 0;
      const hasOut = stroke.closed || i < anchors.length - 1;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(1, dpr);
      if (hasIn && Math.hypot(a.inX - a.x, a.inY - a.y) > 0.5) {
        const pIn = view.docToView(a.inX, a.inY);
        ctx.beginPath(); ctx.moveTo(pA.x, pA.y); ctx.lineTo(pIn.x, pIn.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(pIn.x, pIn.y, 4 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.stroke();
      }
      if (hasOut && Math.hypot(a.outX - a.x, a.outY - a.y) > 0.5) {
        const pOut = view.docToView(a.outX, a.outY);
        ctx.beginPath(); ctx.moveTo(pA.x, pA.y); ctx.lineTo(pOut.x, pOut.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(pOut.x, pOut.y, 4 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.stroke();
      }
    }

    // 2. Draw anchors (5 CSS px squares, highlighted if active or selected for Connect)
    const half = 3.2 * dpr;
    ctx.lineWidth = Math.max(1.25, 1.25 * dpr);
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const pA = view.docToView(a.x, a.y);
      const isAct = (i === activeAnchorIdx);
      const isChosenEnd = selectedEnds.some(e => e.strokeId === stroke.id && ((e.isEnd && i === anchors.length - 1) || (!e.isEnd && i === 0)));
      ctx.strokeStyle = isChosenEnd ? '#22c55e' : (isAct ? '#facc15' : '#38bdf8');
      ctx.fillStyle = isChosenEnd ? '#22c55e' : (a.corner ? '#14171d' : (isAct ? '#facc15' : '#38bdf8'));
      const r = (isAct || isChosenEnd) ? half * 1.35 : half;
      ctx.fillRect(pA.x - r, pA.y - r, r * 2, r * 2);
      ctx.strokeRect(pA.x - r, pA.y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  ns.vectorEditor = {
    pickStrokeAtPoint,
    pickStrokesInRect,
    pickStrokesInLasso,
    computeSelectedBbox,
    transformOneStroke,
    restyleSelectedStrokes,
    pickAnchorAtPoint,
    pickHandleAtPoint,
    moveAnchor,
    moveHandle,
    addAnchorAtS,
    deleteAnchor,
    toggleAnchorCorner,
    adjustAnchorWidth,
    reverseStrokeDirection,
    connectChosenEnds,
    findNearestOpenEndpoint,
    connectByGesture,
    simplifyStroke,
    drawControlPointsOverlay
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.vectorEditor;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
