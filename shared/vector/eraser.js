(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const VB = ns.vectorBezier;
  const VR = ns.vectorRenderer;

  const MIN_PIECE_LEN_PX = 0.5;
  const END_REST_TOL_PX = 0.5;
  const FLAT_TOL_PX = 0.2;

  // ==================== GEOMETRY & FLATTENING HELPERS ====================
  function pointToSegDistSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 <= 1e-18) {
      const ex = px - ax, ey = py - ay;
      return ex * ex + ey * ey;
    }
    let t = ((px - ax) * dx + (py - ay) * dy) / len2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
    return ex * ex + ey * ey;
  }

  function segSegIntersectParams(ax, ay, bx, by, cx, cy, dx, dy) {
    const rX = bx - ax, rY = by - ay;
    const sX = dx - cx, sY = dy - cy;
    const denom = rX * sY - rY * sX;
    if (Math.abs(denom) < 1e-12) return null;
    const qpx = cx - ax, qpy = cy - ay;
    const u = (qpx * sY - qpy * sX) / denom;
    const v = (qpx * rY - qpy * rX) / denom;
    if (u >= -1e-6 && u <= 1 + 1e-6 && v >= -1e-6 && v <= 1 + 1e-6) {
      return { u: Math.max(0, Math.min(1, u)), v: Math.max(0, Math.min(1, v)) };
    }
    return null;
  }

  function segSegDistSq(ax, ay, bx, by, cx, cy, dx, dy) {
    if (segSegIntersectParams(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
    return Math.min(
      pointToSegDistSq(ax, ay, cx, cy, dx, dy),
      pointToSegDistSq(bx, by, cx, cy, dx, dy),
      pointToSegDistSq(cx, cy, ax, ay, bx, by),
      pointToSegDistSq(dx, dy, ax, ay, bx, by)
    );
  }

  function pointToPolylineDist(px, py, poly) {
    if (!poly || poly.length === 0) return Infinity;
    if (poly.length === 1) return Math.hypot(px - poly[0].x, py - poly[0].y);
    let bestSq = Infinity;
    for (let i = 0; i < poly.length - 1; i++) {
      const dSq = pointToSegDistSq(px, py, poly[i].x, poly[i].y, poly[i + 1].x, poly[i + 1].y);
      if (dSq < bestSq) bestSq = dSq;
    }
    return Math.sqrt(bestSq);
  }

  function flattenCubic(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t0, t1, segIdx, out, depth) {
    // Wang/de Casteljau flatness test: max distance of p1, p2 from chord p0->p3
    const ux = 3 * p1x - 2 * p0x - p3x;
    const uy = 3 * p1y - 2 * p0y - p3y;
    const vx = 3 * p2x - 2 * p3x - p0x;
    const vy = 3 * p2y - 2 * p3y - p0y;
    const flatMetric = Math.max(ux * ux, vx * vx) + Math.max(uy * uy, vy * vy);
    if (depth >= 8 || flatMetric <= 16 * FLAT_TOL_PX * FLAT_TOL_PX) {
      out.push({
        x0: p0x, y0: p0y, x1: p3x, y1: p3y,
        t0, t1, segIdx,
        minX: Math.min(p0x, p3x), minY: Math.min(p0y, p3y),
        maxX: Math.max(p0x, p3x), maxY: Math.max(p0y, p3y)
      });
      return;
    }
    const cut = VB.cutCubic(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, 0.5);
    const tm = 0.5 * (t0 + t1);
    flattenCubic(cut.left[0], cut.left[1], cut.left[2], cut.left[3], cut.left[4], cut.left[5], cut.left[6], cut.left[7], t0, tm, segIdx, out, depth + 1);
    flattenCubic(cut.right[0], cut.right[1], cut.right[2], cut.right[3], cut.right[4], cut.right[5], cut.right[6], cut.right[7], tm, t1, segIdx, out, depth + 1);
  }

  function getFlattenedSegments(stroke) {
    if (stroke._flatSegs && stroke._flatBboxRef === stroke._curveBbox) return stroke._flatSegs;
    if (!stroke._curveBbox) VB.computeStrokeBboxes(stroke);
    const segCount = VB.getSegmentCount(stroke);
    const segs = [];
    for (let i = 0; i < segCount; i++) {
      const sc = VB.getSegmentCoords(stroke, i);
      const chords = [];
      flattenCubic(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, 0, 1, i, chords, 0);
      segs.push(chords);
    }
    stroke._flatSegs = segs;
    stroke._flatBboxRef = stroke._curveBbox;
    return segs;
  }

  function bboxesOverlap(a, b, pad) {
    const p = pad || 0;
    return !(a.maxX + p < b.minX || a.minX - p > b.maxX || a.maxY + p < b.minY || a.minY - p > b.maxY);
  }

  function polylineBbox(poly) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }

  // ==================== EXACT NEAREST POINT ON CUBIC / STROKE ====================
  function nearestTOnCubic(sc, px, py, tLo, tHi) {
    let lo = tLo, hi = tHi;
    for (let iter = 0; iter < 36; iter++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      const p1 = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, m1);
      const p2 = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, m2);
      const d1 = (p1.x - px) * (p1.x - px) + (p1.y - py) * (p1.y - py);
      const d2 = (p2.x - px) * (p2.x - px) + (p2.y - py) * (p2.y - py);
      if (d1 < d2) hi = m2; else lo = m1;
    }
    let t = 0.5 * (lo + hi);
    // 4 Newton steps on f'(t) = (C(t)-P) . C'(t) = 0 for < 1e-12 precision
    for (let iter = 0; iter < 4; iter++) {
      const pt = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
      const d1 = VB.evalCubicDeriv(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
      const d2 = VB.evalCubicDeriv2(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
      const dx = pt.x - px, dy = pt.y - py;
      const num = dx * d1.x + dy * d1.y;
      const den = d1.x * d1.x + d1.y * d1.y + dx * d2.x + dy * d2.y;
      if (Math.abs(den) < 1e-12) break;
      t = Math.max(tLo, Math.min(tHi, t - num / den));
    }
    const pt = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
    return { t, dist: Math.hypot(pt.x - px, pt.y - py), x: pt.x, y: pt.y };
  }

  // Find exact nearest point on a stroke to (px, py); optional excludeFn(s) skips self-endpoint neighborhood!
  function nearestPointOnStroke(stroke, px, py, maxSearchDist, excludeFn) {
    const tol = maxSearchDist !== undefined ? maxSearchDist : Infinity;
    if (!stroke._curveBbox) VB.computeStrokeBboxes(stroke);
    const cb = stroke._curveBbox;
    if (px < cb.minX - tol - 1 || px > cb.maxX + tol + 1 || py < cb.minY - tol - 1 || py > cb.maxY + tol + 1) {
      return null;
    }
    const flatSegs = getFlattenedSegments(stroke);
    const segBboxes = stroke._segBboxes;
    let best = null;
    let bestDist = tol;

    for (let i = 0; i < flatSegs.length; i++) {
      const sb = segBboxes[i];
      if (px < sb.minX - bestDist - 1 || px > sb.maxX + bestDist + 1 || py < sb.minY - bestDist - 1 || py > sb.maxY + bestDist + 1) {
        continue;
      }
      const chords = flatSegs[i];
      const sc = VB.getSegmentCoords(stroke, i);
      for (let c = 0; c < chords.length; c++) {
        const ch = chords[c];
        const dChord = Math.sqrt(pointToSegDistSq(px, py, ch.x0, ch.y0, ch.x1, ch.y1));
        if (dChord > bestDist + FLAT_TOL_PX + 0.5) continue;
        const hit = nearestTOnCubic(sc, px, py, ch.t0, ch.t1);
        const s = i + hit.t;
        if (excludeFn && excludeFn(s)) continue;
        if (hit.dist <= bestDist) {
          bestDist = hit.dist;
          best = { dist: hit.dist, s, x: hit.x, y: hit.y };
        }
      }
    }
    return best;
  }

  // ==================== EXACT CUBIC-CUBIC INTERSECTION (FLATTEN + 2D NEWTON + SUBDIVISION FALLBACK) ====================
  function newtonRefineIntersection(scA, scB, tA0, tB0) {
    let tA = tA0, tB = tB0;
    for (let iter = 0; iter < 14; iter++) {
      const pA = VB.evalCubicPoint(scA.p0x, scA.p0y, scA.p1x, scA.p1y, scA.p2x, scA.p2y, scA.p3x, scA.p3y, tA);
      const pB = VB.evalCubicPoint(scB.p0x, scB.p0y, scB.p1x, scB.p1y, scB.p2x, scB.p2y, scB.p3x, scB.p3y, tB);
      const fx = pA.x - pB.x;
      const fy = pA.y - pB.y;
      const err = Math.hypot(fx, fy);
      if (err < 1e-9) return { tA, tB, err, x: 0.5 * (pA.x + pB.x), y: 0.5 * (pA.y + pB.y) };

      const dA = VB.evalCubicDeriv(scA.p0x, scA.p0y, scA.p1x, scA.p1y, scA.p2x, scA.p2y, scA.p3x, scA.p3y, tA);
      const dB = VB.evalCubicDeriv(scB.p0x, scB.p0y, scB.p1x, scB.p1y, scB.p2x, scB.p2y, scB.p3x, scB.p3y, tB);
      // Solve [dA.x, -dB.x; dA.y, -dB.y] * [dtA; dtB] = -[fx; fy]
      const det = -dA.x * dB.y + dA.y * dB.x;
      if (Math.abs(det) < 1e-12) break;
      const dtA = (fx * dB.y - fy * dB.x) / det;
      const dtB = (dA.y * fx - dA.x * fy) / det;
      const nextA = Math.max(0, Math.min(1, tA + dtA));
      const nextB = Math.max(0, Math.min(1, tB + dtB));
      if (Math.abs(nextA - tA) < 1e-12 && Math.abs(nextB - tB) < 1e-12) {
        tA = nextA; tB = nextB;
        break;
      }
      tA = nextA; tB = nextB;
    }
    const pA = VB.evalCubicPoint(scA.p0x, scA.p0y, scA.p1x, scA.p1y, scA.p2x, scA.p2y, scA.p3x, scA.p3y, tA);
    const pB = VB.evalCubicPoint(scB.p0x, scB.p0y, scB.p1x, scB.p1y, scB.p2x, scB.p2y, scB.p3x, scB.p3y, tB);
    const err = Math.hypot(pA.x - pB.x, pA.y - pB.y);
    return err < 1e-6 ? { tA, tB, err, x: 0.5 * (pA.x + pB.x), y: 0.5 * (pA.y + pB.y) } : null;
  }

  function findSegmentSegmentIntersections(scA, chordsA, scB, chordsB, isSameSeg) {
    const hits = [];
    for (let i = 0; i < chordsA.length; i++) {
      const a = chordsA[i];
      const startJ = isSameSeg ? (i + 2) : 0;
      for (let j = startJ; j < chordsB.length; j++) {
        const b = chordsB[j];
        if (!bboxesOverlap(a, b, 1e-3)) continue;
        const inter = segSegIntersectParams(a.x0, a.y0, a.x1, a.y1, b.x0, b.y0, b.x1, b.y1);
        if (!inter) continue;
        const tAInit = a.t0 + inter.u * (a.t1 - a.t0);
        const tBInit = b.t0 + inter.v * (b.t1 - b.t0);
        const refined = newtonRefineIntersection(scA, scB, tAInit, tBInit);
        if (!refined) continue;
        if (isSameSeg && Math.abs(refined.tA - refined.tB) < 1e-4) continue;
        // Deduplicate
        let dup = false;
        for (let k = 0; k < hits.length; k++) {
          if (Math.abs(hits[k].tA - refined.tA) < 1e-4 && Math.abs(hits[k].tB - refined.tB) < 1e-4) {
            dup = true; break;
          }
        }
        if (!dup) hits.push(refined);
      }
    }
    return hits;
  }

  // Evaluate crossing stroke's exact position, unit tangent (tx, ty), and signed curvature kappa at parameter crossS
  function evalCrossingCurveInfo(crossStroke, crossS) {
    if (!crossStroke) return null;
    const segCount = VB.getSegmentCount(crossStroke);
    if (segCount <= 0) return null;
    let clamped = crossStroke.closed
      ? (((crossS % segCount) + segCount) % segCount)
      : Math.max(0, Math.min(segCount, crossS));
    let idx = Math.floor(clamped);
    let t = clamped - idx;
    if (!crossStroke.closed && idx >= segCount) { idx = segCount - 1; t = 1; }
    const sc = VB.getSegmentCoords(crossStroke, idx);
    const pt = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
    const d1 = VB.evalCubicDeriv(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
    const d2 = VB.evalCubicDeriv2(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
    const speed = Math.hypot(d1.x, d1.y);
    if (speed <= 1e-6) return null;
    const tx = d1.x / speed, ty = d1.y / speed;
    const cross = d1.x * d2.y - d1.y * d2.x;
    const rawKappa = cross / (speed * speed * speed);
    // Clamp extreme micro-kink curvature so clip boundary stays smooth
    const kappa = Number.isFinite(rawKappa) ? Math.max(-0.02, Math.min(0.02, rawKappa)) : 0;
    return { x: pt.x, y: pt.y, tx, ty, kappa };
  }

  // Build an anti-aliased flush intersection clip for a newly trimmed start or end of `piece`
  function buildEndClipForCrossing(piece, isStart, crossInfo) {
    if (!piece || piece.closed || !crossInfo) return null;
    const segCount = VB.getSegmentCount(piece);
    if (segCount <= 0) return null;
    const ev = VB.evalStrokeAtS(piece, isStart ? 0 : segCount);
    if (!ev) return null;
    const sp = Math.hypot(ev.dx, ev.dy);
    if (sp <= 1e-6) return null;
    // Unit tangent pointing INTO the kept piece (away from the erased side)
    const inX = (isStart ? ev.dx : -ev.dx) / sp;
    const inY = (isStart ? ev.dy : -ev.dy) / sp;
    // Left normal of crossing curve is (-ty, tx); orient normal toward kept interior (nx*inX + ny*inY > 0)
    let nx = -crossInfo.ty, ny = crossInfo.tx;
    let kappa = crossInfo.kappa || 0;
    let dot = nx * inX + ny * inY;
    if (dot < 0) {
      nx = -nx; ny = -ny; kappa = -kappa; dot = -dot;
    }
    // Nearly tangential grazing crossing (< ~5 deg) has no clean half-plane split
    if (dot < 0.08) return null;

    const anchor = isStart ? piece.anchors[0] : piece.anchors[piece.anchors.length - 1];
    const b = piece.brush || {};
    const endRadius = 0.5 * Math.max(1, (b.size || 16) * (anchor.widthScale !== undefined ? anchor.widthScale : 1));
    const pieceLen = VB.strokeArcLength(piece);
    const range = Math.min(pieceLen * 0.48, Math.max(endRadius * 1.5, endRadius / Math.max(0.2, dot)) + 6);
    const maxAlong = endRadius * 2.5 + 8;
    return { x: crossInfo.x, y: crossInfo.y, tx: crossInfo.tx, ty: crossInfo.ty, nx, ny, kappa, range, maxAlong };
  }

  // ==================== FIND ALL CROSSINGS + RESTING ENDS ON TARGET STROKE (VE2, VE3, VE4, VE7, VE8, VE9) ====================
  function computeStrokeCrossingEntries(targetStroke, scopeStrokes) {
    if (!targetStroke._curveBbox) VB.computeStrokeBboxes(targetStroke);
    const segCount = VB.getSegmentCount(targetStroke);
    if (segCount <= 0) return [];
    const flatA = getFlattenedSegments(targetStroke);
    const segBboxesA = targetStroke._segBboxes;
    const rawEntries = [];

    // 1. Self-intersections on targetStroke (VE4: loops crossing themselves!)
    for (let i = 0; i < segCount; i++) {
      const scI = VB.getSegmentCoords(targetStroke, i);
      // Single-segment self-crossing
      const selfSingle = findSegmentSegmentIntersections(scI, flatA[i], scI, flatA[i], true);
      for (let k = 0; k < selfSingle.length; k++) {
        const sA = i + selfSingle[k].tA;
        const sB = i + selfSingle[k].tB;
        rawEntries.push({ s: sA, crossInfo: evalCrossingCurveInfo(targetStroke, sB) });
        rawEntries.push({ s: sB, crossInfo: evalCrossingCurveInfo(targetStroke, sA) });
      }
      // Cross-segment self-crossing (i < j)
      for (let j = i + 1; j < segCount; j++) {
        if (!bboxesOverlap(segBboxesA[i], segBboxesA[j], 1e-3)) continue;
        const scJ = VB.getSegmentCoords(targetStroke, j);
        const hits = findSegmentSegmentIntersections(scI, flatA[i], scJ, flatA[j], false);
        for (let k = 0; k < hits.length; k++) {
          const h = hits[k];
          // Skip shared anchor between adjacent segments!
          if (j === i + 1 && h.tA >= 1 - 1e-4 && h.tB <= 1e-4) continue;
          if (targetStroke.closed && i === 0 && j === segCount - 1 && h.tA <= 1e-4 && h.tB >= 1 - 1e-4) continue;
          const sA = i + h.tA;
          const sB = j + h.tB;
          rawEntries.push({ s: sA, crossInfo: evalCrossingCurveInfo(targetStroke, sB) });
          rawEntries.push({ s: sB, crossInfo: evalCrossingCurveInfo(targetStroke, sA) });
        }
      }
    }

    // Helper: check if an endpoint (x, y) rests within 0.5 px of targetStroke's centre line (VE8!)
    function checkRestingEndpoint(px, py, excludeFn, crossStroke, crossEndS) {
      const hit = nearestPointOnStroke(targetStroke, px, py, END_REST_TOL_PX, excludeFn);
      if (!hit || hit.dist > END_REST_TOL_PX) return;
      if (!targetStroke.closed && (hit.s <= 1e-4 || hit.s >= segCount - 1e-4)) return;
      rawEntries.push({ s: hit.s, crossInfo: evalCrossingCurveInfo(crossStroke, crossEndS) });
    }

    // 2. Self resting ends on targetStroke (Seven's loop test! After trimming tail, remaining end rests on own loop!)
    if (!targetStroke.closed && targetStroke.anchors.length >= 2) {
      const startA = targetStroke.anchors[0];
      const endA = targetStroke.anchors[targetStroke.anchors.length - 1];
      // Exclude points within 1.5 px along the curve near the same endpoint so an end doesn't match itself
      const excludeNearStart = (s) => {
        if (s > 0.5) return false;
        const p = VB.evalStrokeAtS(targetStroke, s);
        return Math.hypot(p.x - startA.x, p.y - startA.y) <= 1.5 && s < 0.25;
      };
      const excludeNearEnd = (s) => {
        if (s < segCount - 0.5) return false;
        const p = VB.evalStrokeAtS(targetStroke, s);
        return Math.hypot(p.x - endA.x, p.y - endA.y) <= 1.5 && s > segCount - 0.25;
      };
      // Check each segment strictly far enough along s from the endpoint itself
      const nearStartExcl = (s) => s <= 0.05 || excludeNearStart(s);
      const nearEndExcl = (s) => s >= segCount - 0.05 || excludeNearEnd(s);
      checkRestingEndpoint(startA.x, startA.y, nearStartExcl, targetStroke, 0);
      checkRestingEndpoint(endA.x, endA.y, nearEndExcl, targetStroke, segCount);
    }

    // 3. Crossings & resting ends from all OTHER strokes in scope (VE2, VE7, VE8, VE9)
    for (let si = 0; si < scopeStrokes.length; si++) {
      const other = scopeStrokes[si];
      if (!other || other === targetStroke || other.id === targetStroke.id) continue;
      if (!other._curveBbox) VB.computeStrokeBboxes(other);
      if (!bboxesOverlap(targetStroke._curveBbox, other._curveBbox, END_REST_TOL_PX + 1)) continue;

      const flatB = getFlattenedSegments(other);
      const segBboxesB = other._segBboxes;
      const segCountB = VB.getSegmentCount(other);

      // Exact curve-curve crossings
      for (let i = 0; i < segCount; i++) {
        let scA = null;
        for (let j = 0; j < segCountB; j++) {
          if (!bboxesOverlap(segBboxesA[i], segBboxesB[j], 1e-3)) continue;
          if (!scA) scA = VB.getSegmentCoords(targetStroke, i);
          const scB = VB.getSegmentCoords(other, j);
          const hits = findSegmentSegmentIntersections(scA, flatA[i], scB, flatB[j], false);
          for (let k = 0; k < hits.length; k++) {
            rawEntries.push({
              s: i + hits[k].tA,
              crossInfo: evalCrossingCurveInfo(other, j + hits[k].tB)
            });
          }
        }
      }

      // Other stroke's open endpoints resting on targetStroke within 0.5 px (VE8 T-junctions!)
      if (!other.closed && other.anchors.length >= 2) {
        const a0 = other.anchors[0];
        const a1 = other.anchors[other.anchors.length - 1];
        checkRestingEndpoint(a0.x, a0.y, null, other, 0);
        checkRestingEndpoint(a1.x, a1.y, null, other, segCountB);
      }
    }

    // Normalize, sort, and deduplicate crossings
    const clean = [];
    for (let i = 0; i < rawEntries.length; i++) {
      let s = rawEntries[i].s;
      if (targetStroke.closed) {
        s = ((s % segCount) + segCount) % segCount;
        clean.push({ s, crossInfo: rawEntries[i].crossInfo });
      } else {
        if (s > 1e-4 && s < segCount - 1e-4) clean.push({ s, crossInfo: rawEntries[i].crossInfo });
      }
    }
    clean.sort((a, b) => a.s - b.s);

    const dedup = [];
    for (let i = 0; i < clean.length; i++) {
      if (dedup.length === 0 || clean[i].s - dedup[dedup.length - 1].s > 1e-4) {
        dedup.push(clean[i]);
      } else if (!dedup[dedup.length - 1].crossInfo && clean[i].crossInfo) {
        dedup[dedup.length - 1].crossInfo = clean[i].crossInfo;
      }
    }
    if (targetStroke.closed && dedup.length >= 2 && (segCount - dedup[dedup.length - 1].s + dedup[0].s) <= 1e-4) {
      dedup.pop();
    }
    return dedup;
  }

  function computeStrokeCrossings(targetStroke, scopeStrokes) {
    return computeStrokeCrossingEntries(targetStroke, scopeStrokes).map(e => e.s);
  }

  // ==================== CENTRE-LINE TOUCH DETECTION (NEVER BY INK!) ====================
  function segmentSpanTouchedBySwipe(stroke, sStart, sEnd, swipePts, swipeBbox, radius) {
    const segCount = VB.getSegmentCount(stroke);
    const flatSegs = getFlattenedSegments(stroke);
    const segBboxes = stroke._segBboxes;
    const r2 = radius * radius;
    const padR2 = (radius + FLAT_TOL_PX + 0.5) * (radius + FLAT_TOL_PX + 0.5);

    function checkLinearRange(a, b) {
      const i0 = Math.max(0, Math.floor(a));
      const i1 = Math.min(segCount - 1, Math.floor(Math.max(a, b - 1e-9)));
      for (let segIdx = i0; segIdx <= i1; segIdx++) {
        if (!bboxesOverlap(segBboxes[segIdx], swipeBbox, radius + 1)) continue;
        const loT = Math.max(0, a - segIdx);
        const hiT = Math.min(1, b - segIdx);
        if (hiT - loT <= 1e-6) continue;
        const chords = flatSegs[segIdx];
        const sc = VB.getSegmentCoords(stroke, segIdx);
        for (let c = 0; c < chords.length; c++) {
          const ch = chords[c];
          if (ch.t1 <= loT + 1e-6 || ch.t0 >= hiT - 1e-6) continue;
          const ct0 = Math.max(loT, ch.t0);
          const ct1 = Math.min(hiT, ch.t1);
          const p0 = (ct0 === ch.t0) ? { x: ch.x0, y: ch.y0 } : VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, ct0);
          const p1 = (ct1 === ch.t1) ? { x: ch.x1, y: ch.y1 } : VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, ct1);
          const cMinX = Math.min(p0.x, p1.x), cMaxX = Math.max(p0.x, p1.x);
          const cMinY = Math.min(p0.y, p1.y), cMaxY = Math.max(p0.y, p1.y);
          if (cMaxX + radius + 1 < swipeBbox.minX || cMinX - radius - 1 > swipeBbox.maxX ||
              cMaxY + radius + 1 < swipeBbox.minY || cMinY - radius - 1 > swipeBbox.maxY) {
            continue;
          }
          // Check against each swipe segment
          if (swipePts.length === 1) {
            const sp = swipePts[0];
            if (pointToSegDistSq(sp.x, sp.y, p0.x, p0.y, p1.x, p1.y) <= padR2) {
              const hit = nearestTOnCubic(sc, sp.x, sp.y, ct0, ct1);
              if (hit.dist <= radius) return true;
            }
          } else {
            for (let k = 0; k < swipePts.length - 1; k++) {
              const q0 = swipePts[k], q1 = swipePts[k + 1];
              const dSq = segSegDistSq(p0.x, p0.y, p1.x, p1.y, q0.x, q0.y, q1.x, q1.y);
              if (dSq <= r2) return true;
              if (dSq <= padR2) {
                // Sample midpoint on exact cubic to verify true distance <= radius
                const mid = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, 0.5 * (ct0 + ct1));
                if (pointToSegDistSq(mid.x, mid.y, q0.x, q0.y, q1.x, q1.y) <= r2) return true;
              }
            }
          }
        }
      }
      return false;
    }

    if (!stroke.closed || sEnd <= segCount + 1e-9) {
      return checkLinearRange(sStart, Math.min(segCount, sEnd));
    }
    return checkLinearRange(sStart, segCount) || checkLinearRange(0, sEnd - segCount);
  }

  function isStrokeTouched(stroke, swipePts, swipeBbox, radius) {
    if (!stroke._curveBbox) VB.computeStrokeBboxes(stroke);
    if (!bboxesOverlap(stroke._curveBbox, swipeBbox, radius + 1)) return false;
    return segmentSpanTouchedBySwipe(stroke, 0, VB.getSegmentCount(stroke), swipePts, swipeBbox, radius);
  }

  // ==================== EXACT BISECTION FOR "TOUCHED PART ONLY" MODE (VE5) ====================
  function bisectEraserBoundary(stroke, sInside, sOutside, swipePts, radius) {
    let a = sInside, b = sOutside;
    for (let iter = 0; iter < 32; iter++) {
      const m = 0.5 * (a + b);
      const pt = VB.evalStrokeAtS(stroke, m);
      const d = pointToPolylineDist(pt.x, pt.y, swipePts);
      if (d <= radius) a = m; else b = m;
    }
    return 0.5 * (a + b);
  }

  function eraseTouchedPart(stroke, swipePts, radius) {
    const segCount = VB.getSegmentCount(stroke);
    if (segCount <= 0) return [];
    const totalLen = VB.strokeArcLength(stroke);
    // Fine sample spacing so even a thin eraser crossing a curve perpendicularly cannot skip over!
    const stepPx = Math.max(0.4, Math.min(2.0, radius * 0.25));
    const samples = [];
    for (let i = 0; i < segCount; i++) {
      const sc = VB.getSegmentCoords(stroke, i);
      const segLen = VB.cubicArcLength(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y);
      const nSub = Math.max(8, Math.min(512, Math.ceil(segLen / stepPx)));
      for (let k = 0; k < nSub; k++) {
        const s = i + k / nSub;
        const pt = VB.evalStrokeAtS(stroke, s);
        const inside = pointToPolylineDist(pt.x, pt.y, swipePts) <= radius;
        samples.push({ s, inside });
      }
    }
    // Include end point at s = segCount
    const endPt = VB.evalStrokeAtS(stroke, stroke.closed ? 0 : segCount);
    samples.push({ s: segCount, inside: pointToPolylineDist(endPt.x, endPt.y, swipePts) <= radius });

    // Extract exact erased intervals [sIn, sOut] via bisection at every transition!
    const erased = [];
    let curIn = samples[0].inside ? 0 : null;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i], b = samples[i + 1];
      if (!a.inside && b.inside) {
        curIn = bisectEraserBoundary(stroke, b.s, a.s, swipePts, radius);
      } else if (a.inside && !b.inside) {
        const outS = bisectEraserBoundary(stroke, a.s, b.s, swipePts, radius);
        if (curIn !== null && outS > curIn + 1e-7) erased.push([curIn, outS]);
        curIn = null;
      }
    }
    if (curIn !== null) erased.push([curIn, segCount]);

    if (erased.length === 0) return [stroke];
    if (erased.length === 1 && erased[0][0] <= 1e-7 && erased[0][1] >= segCount - 1e-7) return [];

    // Compute surviving intervals (complement of erased)
    const surviving = [];
    if (!stroke.closed) {
      let cursor = 0;
      for (let i = 0; i < erased.length; i++) {
        if (erased[i][0] > cursor + 1e-6) surviving.push([cursor, erased[i][0]]);
        cursor = Math.max(cursor, erased[i][1]);
      }
      if (segCount > cursor + 1e-6) surviving.push([cursor, segCount]);
    } else {
      // Closed stroke: merge if both start (0) and end (segCount) are erased -> single cut across seam s=0!
      if (erased.length >= 2 && erased[0][0] <= 1e-7 && erased[erased.length - 1][1] >= segCount - 1e-7) {
        // Erased wraps across seam: surviving pieces lie strictly between erased[0][1] .. erased[last][0]
        for (let i = 0; i < erased.length - 1; i++) {
          if (erased[i + 1][0] > erased[i][1] + 1e-6) {
            surviving.push([erased[i][1], erased[i + 1][0]]);
          }
        }
      } else if (erased.length === 1 && erased[0][0] <= 1e-7) {
        surviving.push([erased[0][1], segCount]);
      } else if (erased.length === 1 && erased[0][1] >= segCount - 1e-7) {
        surviving.push([0, erased[0][0]]);
      } else {
        // Erased intervals do not cover s=0: surviving wraps from erased[last][1] -> erased[0][0] + segCount!
        for (let i = 0; i < erased.length - 1; i++) {
          if (erased[i + 1][0] > erased[i][1] + 1e-6) {
            surviving.push([erased[i][1], erased[i + 1][0]]);
          }
        }
        surviving.push([erased[erased.length - 1][1], erased[0][0] + segCount]);
      }
    }

    const pieces = [];
    for (let i = 0; i < surviving.length; i++) {
      const piece = VB.sliceStroke(stroke, surviving[i][0], surviving[i][1]);
      if (piece && VB.strokeArcLength(piece) >= MIN_PIECE_LEN_PX) {
        pieces.push(piece);
      }
    }
    return pieces;
  }

  // ==================== CORE STATELESS ERASE EVALUATION (AGAINST PEN-DOWN SNAPSHOT!) ====================
  function eraseOneStrokeFromSnapshot(stroke, scopeStrokes, swipePts, swipeBbox, mode, radius, crossingCache) {
    if (!isStrokeTouched(stroke, swipePts, swipeBbox, radius)) {
      return { changed: false, pieces: [stroke] };
    }

    if (mode === 'whole') {
      return { changed: true, pieces: [] };
    }

    if (mode === 'touched') {
      const pieces = eraseTouchedPart(stroke, swipePts, radius);
      if (pieces.length === 1 && pieces[0] === stroke) return { changed: false, pieces: [stroke] };
      return { changed: true, pieces };
    }

    // mode === 'intersection'
    let cutEntries = crossingCache ? crossingCache.get(stroke.id) : null;
    if (!cutEntries) {
      cutEntries = computeStrokeCrossingEntries(stroke, scopeStrokes);
      if (crossingCache) crossingCache.set(stroke.id, cutEntries);
    }

    const segCount = VB.getSegmentCount(stroke);

    function findCutInfo(targetS) {
      const normS = stroke.closed ? (((targetS % segCount) + segCount) % segCount) : targetS;
      for (let i = 0; i < cutEntries.length; i++) {
        const d = Math.abs(cutEntries[i].s - normS);
        if (d <= 1e-3 || (stroke.closed && Math.abs(d - segCount) <= 1e-3)) {
          return cutEntries[i].crossInfo;
        }
      }
      return null;
    }

    if (!stroke.closed) {
      if (cutEntries.length === 0) {
        return { changed: true, pieces: [] }; // Lone stroke with no crossings -> removed whole (VE2)
      }
      const cuts = cutEntries.map(e => e.s);
      const bounds = [0].concat(cuts, [segCount]);
      const spans = [];
      let anyRemoved = false;
      for (let i = 0; i < bounds.length - 1; i++) {
        const a = bounds[i], b = bounds[i + 1];
        if (b - a <= 1e-6) continue;
        // Shrink test slightly inside (a, b) so grazing right at a crossing doesn't spill numerically into untouched span
        const eps = Math.min(1e-4, (b - a) * 0.05);
        const touched = segmentSpanTouchedBySwipe(stroke, a + eps, b - eps, swipePts, swipeBbox, radius);
        if (touched) anyRemoved = true;
        else spans.push([a, b]);
      }
      if (!anyRemoved) return { changed: false, pieces: [stroke] };
      // Merge consecutive surviving spans so untouched segments stay joined!
      const merged = [];
      for (let i = 0; i < spans.length; i++) {
        if (merged.length > 0 && Math.abs(merged[merged.length - 1][1] - spans[i][0]) <= 1e-4) {
          merged[merged.length - 1][1] = spans[i][1];
        } else {
          merged.push([spans[i][0], spans[i][1]]);
        }
      }
      const pieces = [];
      for (let i = 0; i < merged.length; i++) {
        const sA = merged[i][0], sB = merged[i][1];
        const p = VB.sliceStroke(stroke, sA, sB);
        if (p && VB.strokeArcLength(p) >= MIN_PIECE_LEN_PX) {
          if (sA > 1e-4) {
            const ci = findCutInfo(sA);
            const clip = buildEndClipForCrossing(p, true, ci);
            if (clip) p.startClip = clip;
          }
          if (sB < segCount - 1e-4) {
            const ci = findCutInfo(sB);
            const clip = buildEndClipForCrossing(p, false, ci);
            if (clip) p.endClip = clip;
          }
          pieces.push(p);
        }
      }
      return { changed: true, pieces };
    }

    // Closed stroke (VE4): < 2 crossings -> disappears completely!
    if (cutEntries.length < 2) {
      return { changed: true, pieces: [] };
    }

    const cuts = cutEntries.map(e => e.s);
    const cyclicSpans = [];
    let anyRemoved = false;
    for (let i = 0; i < cuts.length; i++) {
      const a = cuts[i];
      const b = (i + 1 < cuts.length) ? cuts[i + 1] : (cuts[0] + segCount);
      if (b - a <= 1e-6) continue;
      const eps = Math.min(1e-4, (b - a) * 0.05);
      const touched = segmentSpanTouchedBySwipe(stroke, a + eps, b - eps, swipePts, swipeBbox, radius);
      if (touched) anyRemoved = true;
      else cyclicSpans.push([a, b]);
    }
    if (!anyRemoved) return { changed: false, pieces: [stroke] };
    if (cyclicSpans.length === 0) return { changed: true, pieces: [] };

    // Merge consecutive cyclic surviving spans (including wrap from last -> first!)
    const merged = [];
    for (let i = 0; i < cyclicSpans.length; i++) {
      if (merged.length > 0 && Math.abs(merged[merged.length - 1][1] - cyclicSpans[i][0]) <= 1e-4) {
        merged[merged.length - 1][1] = cyclicSpans[i][1];
      } else {
        merged.push([cyclicSpans[i][0], cyclicSpans[i][1]]);
      }
    }
    if (merged.length >= 2) {
      const first = merged[0], last = merged[merged.length - 1];
      if (Math.abs((last[1] - segCount) - first[0]) <= 1e-4) {
        last[1] = first[1] + segCount;
        merged.shift();
      }
    }

    const pieces = [];
    for (let i = 0; i < merged.length; i++) {
      const sA = merged[i][0], sB = merged[i][1];
      const p = VB.sliceStroke(stroke, sA, sB);
      if (p && VB.strokeArcLength(p) >= MIN_PIECE_LEN_PX) {
        const clipA = buildEndClipForCrossing(p, true, findCutInfo(sA));
        if (clipA) p.startClip = clipA;
        const clipB = buildEndClipForCrossing(p, false, findCutInfo(sB));
        if (clipB) p.endClip = clipB;
        pieces.push(p);
      }
    }
    return { changed: true, pieces };
  }

  // Collect scope strokes from a CompositingDocument according to scope ('current' | 'reference' | 'all')
  function collectScopeStrokes(doc, targetLayer, scope) {
    if (!targetLayer || !targetLayer.isVector) return [];
    const sc = scope || 'current';
    if (sc === 'current' || !doc) return (targetLayer.strokes || []).slice();
    const out = [];
    const all = doc.getAllNodesFlat();
    for (let i = 0; i < all.length; i++) {
      const entry = all[i];
      const n = entry.node;
      if (n.kind !== 'layer' || !n.isVector || !n.strokes) continue;
      if (n.id === targetLayer.id) {
        for (let k = 0; k < n.strokes.length; k++) out.push(n.strokes[k]);
      } else if (sc === 'all' && entry.effectiveVisible) {
        for (let k = 0; k < n.strokes.length; k++) out.push(n.strokes[k]);
      } else if (sc === 'reference' && entry.effectiveVisible && n.reference) {
        for (let k = 0; k < n.strokes.length; k++) out.push(n.strokes[k]);
      }
    }
    return out;
  }

  // Evaluate a complete swipe path against a snapshot of targetStrokes & scopeStrokes (pure & order-independent: VE6!)
  function evaluateSwipeOnSnapshot(snapshotStrokes, scopeStrokes, swipePts, mode, radius, crossingCache) {
    if (!swipePts || swipePts.length === 0) return { changed: false, strokes: snapshotStrokes.slice(), dirtyBbox: null };
    const swipeBbox = polylineBbox(swipePts);
    const nextStrokes = [];
    let anyChanged = false;
    let dirtyBbox = null;

    for (let i = 0; i < snapshotStrokes.length; i++) {
      const st = snapshotStrokes[i];
      const res = eraseOneStrokeFromSnapshot(st, scopeStrokes, swipePts, swipeBbox, mode, radius, crossingCache);
      if (res.changed) {
        anyChanged = true;
        if (!st._bbox) VB.computeStrokeBboxes(st);
        dirtyBbox = VR ? VR.unionBboxes(dirtyBbox, st._bbox) : dirtyBbox;
        for (let k = 0; k < res.pieces.length; k++) {
          const p = res.pieces[k];
          nextStrokes.push(p);
          if (VR) dirtyBbox = VR.unionBboxes(dirtyBbox, p._bbox);
        }
      } else {
        nextStrokes.push(st);
      }
    }
    return { changed: anyChanged, strokes: nextStrokes, dirtyBbox };
  }

  // ==================== INTERACTIVE PEN-DOWN -> PEN-UP SNAPSHOT SESSION (VE1, VE6) ====================
  function VectorEraserSession(opts) {
    this.doc = opts.doc || null;
    this.layer = opts.layer;
    this.mode = opts.mode || 'intersection'; // 'whole' | 'intersection' | 'touched'
    this.scope = opts.scope || 'current';    // 'current' | 'reference' | 'all'
    this.radius = Math.max(0.5, opts.radius || 10);
    this.snapshotStrokes = (this.layer && this.layer.strokes) ? this.layer.strokes.slice() : [];
    this.scopeStrokes = opts.scopeStrokes
      ? opts.scopeStrokes.slice()
      : collectScopeStrokes(this.doc, this.layer, this.scope);
    this.crossingCache = new Map();
    this.interStateById = new Map();       // incremental per-span erased mask for 'intersection' mode
    this.touchedSigById = new Map();       // signature of surviving intervals for 'touched' mode
    this.swipePts = [];
    this.swipeBbox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    this.prevResultById = new Map(); // snapshotStroke.id -> pieces[]
    for (let i = 0; i < this.snapshotStrokes.length; i++) {
      this.prevResultById.set(this.snapshotStrokes[i].id, [this.snapshotStrokes[i]]);
    }
    this.anyChanged = false;
    this.totalDirtyBbox = null;
    this.currentStrokes = this.snapshotStrokes.slice();
    this.rerenderCount = 0;
  }

  function buildIntersectionState(st, scopeStrokes, crossingCache) {
    let cutEntries = crossingCache ? crossingCache.get(st.id) : null;
    if (!cutEntries) {
      cutEntries = computeStrokeCrossingEntries(st, scopeStrokes);
      if (crossingCache) crossingCache.set(st.id, cutEntries);
    }
    const segCount = VB.getSegmentCount(st);
    const closed = Boolean(st.closed);
    const lone = (!closed && cutEntries.length === 0) || (closed && cutEntries.length < 2);
    const atomicSpans = [];
    if (lone) {
      atomicSpans.push([0, segCount]);
    } else if (!closed) {
      const bounds = [0].concat(cutEntries.map(e => e.s), [segCount]);
      for (let i = 0; i < bounds.length - 1; i++) {
        if (bounds[i + 1] - bounds[i] > 1e-6) atomicSpans.push([bounds[i], bounds[i + 1]]);
      }
    } else {
      const cuts = cutEntries.map(e => e.s);
      for (let i = 0; i < cuts.length; i++) {
        const a = cuts[i];
        const b = (i + 1 < cuts.length) ? cuts[i + 1] : (cuts[0] + segCount);
        if (b - a > 1e-6) atomicSpans.push([a, b]);
      }
    }
    return { cutEntries, segCount, closed, lone, atomicSpans, erased: new Uint8Array(atomicSpans.length) };
  }

  function buildPiecesFromIntersectionState(st, state) {
    if (state.lone) return [];
    const surviving = [];
    for (let i = 0; i < state.atomicSpans.length; i++) {
      if (!state.erased[i]) surviving.push(state.atomicSpans[i]);
    }
    if (surviving.length === 0) return [];

    const segCount = state.segCount;
    const cutEntries = state.cutEntries;
    function findCutInfo(targetS) {
      const normS = state.closed ? (((targetS % segCount) + segCount) % segCount) : targetS;
      for (let i = 0; i < cutEntries.length; i++) {
        const d = Math.abs(cutEntries[i].s - normS);
        if (d <= 1e-3 || (state.closed && Math.abs(d - segCount) <= 1e-3)) {
          return cutEntries[i].crossInfo;
        }
      }
      return null;
    }

    const merged = [];
    for (let i = 0; i < surviving.length; i++) {
      if (merged.length > 0 && Math.abs(merged[merged.length - 1][1] - surviving[i][0]) <= 1e-4) {
        merged[merged.length - 1][1] = surviving[i][1];
      } else {
        merged.push([surviving[i][0], surviving[i][1]]);
      }
    }
    if (state.closed && merged.length >= 2) {
      const first = merged[0], last = merged[merged.length - 1];
      if (Math.abs((last[1] - segCount) - first[0]) <= 1e-4) {
        last[1] = first[1] + segCount;
        merged.shift();
      }
    }

    const pieces = [];
    for (let i = 0; i < merged.length; i++) {
      const sA = merged[i][0], sB = merged[i][1];
      const p = VB.sliceStroke(st, sA, sB);
      if (p && VB.strokeArcLength(p) >= MIN_PIECE_LEN_PX) {
        if (state.closed || sA > 1e-4) {
          const clipA = buildEndClipForCrossing(p, true, findCutInfo(sA));
          if (clipA) p.startClip = clipA;
        }
        if (state.closed || sB < segCount - 1e-4) {
          const clipB = buildEndClipForCrossing(p, false, findCutInfo(sB));
          if (clipB) p.endClip = clipB;
        }
        pieces.push(p);
      }
    }
    return pieces;
  }

  function piecesSignature(pieces) {
    if (!pieces || pieces.length === 0) return '0';
    let sig = String(pieces.length);
    for (let i = 0; i < pieces.length; i++) {
      const a = pieces[i].anchors;
      const first = a[0], last = a[a.length - 1];
      sig += '|' + first.x.toFixed(3) + ',' + first.y.toFixed(3) + ':' + last.x.toFixed(3) + ',' + last.y.toFixed(3) + ':' + a.length;
    }
    return sig;
  }

  VectorEraserSession.prototype.addPoint = function (x, y) {
    const prevPt = this.swipePts.length > 0 ? this.swipePts[this.swipePts.length - 1] : null;
    if (prevPt && Math.hypot(x - prevPt.x, y - prevPt.y) < 0.25) return null;
    const pt = { x, y };
    this.swipePts.push(pt);
    if (x < this.swipeBbox.minX) this.swipeBbox.minX = x;
    if (y < this.swipeBbox.minY) this.swipeBbox.minY = y;
    if (x > this.swipeBbox.maxX) this.swipeBbox.maxX = x;
    if (y > this.swipeBbox.maxY) this.swipeBbox.maxY = y;

    // Incremental segment: only test the NEW swipe segment [prevPt, pt] against surviving spans!
    const segPts = prevPt ? [prevPt, pt] : [pt];
    const segBbox = prevPt
      ? { minX: Math.min(prevPt.x, x), minY: Math.min(prevPt.y, y), maxX: Math.max(prevPt.x, x), maxY: Math.max(prevPt.y, y) }
      : { minX: x, minY: y, maxX: x, maxY: y };

    let stepDirtyBbox = null;
    let stepChanged = false;
    const nextStrokes = [];
    const pad = this.radius + 1;

    for (let i = 0; i < this.snapshotStrokes.length; i++) {
      const st = this.snapshotStrokes[i];
      const prevPieces = this.prevResultById.get(st.id);

      // Fast reject 1: stroke already completely erased during this swipe!
      if (!prevPieces || prevPieces.length === 0) continue;

      if (!st._curveBbox) VB.computeStrokeBboxes(st);
      // Fast reject 2: stroke curve bbox doesn't overlap the NEW swipe segment
      if (!bboxesOverlap(st._curveBbox, segBbox, pad)) {
        for (let k = 0; k < prevPieces.length; k++) nextStrokes.push(prevPieces[k]);
        continue;
      }

      let newPieces = prevPieces;
      let diffFromPrev = false;

      if (this.mode === 'whole') {
        if (isStrokeTouched(st, segPts, segBbox, this.radius)) {
          newPieces = [];
          diffFromPrev = true;
        }
      } else if (this.mode === 'intersection') {
        let state = this.interStateById.get(st.id);
        if (!state) {
          state = buildIntersectionState(st, this.scopeStrokes, this.crossingCache);
          this.interStateById.set(st.id, state);
        }
        let newlyErased = false;
        for (let m = 0; m < state.atomicSpans.length; m++) {
          if (state.erased[m]) continue;
          const a = state.atomicSpans[m][0], b = state.atomicSpans[m][1];
          const eps = state.lone ? 0 : Math.min(1e-4, (b - a) * 0.05);
          if (segmentSpanTouchedBySwipe(st, a + eps, b - eps, segPts, segBbox, this.radius)) {
            state.erased[m] = 1;
            newlyErased = true;
            if (state.lone) break;
          }
        }
        if (newlyErased) {
          newPieces = buildPiecesFromIntersectionState(st, state);
          diffFromPrev = true;
        }
      } else {
        // mode === 'touched': only re-evaluate if the NEW swipe segment touches st!
        if (isStrokeTouched(st, segPts, segBbox, this.radius)) {
          const res = eraseOneStrokeFromSnapshot(st, this.scopeStrokes, this.swipePts, this.swipeBbox, this.mode, this.radius, this.crossingCache);
          if (res.changed) {
            const sig = piecesSignature(res.pieces);
            const prevSig = this.touchedSigById.get(st.id);
            if (sig !== prevSig) {
              this.touchedSigById.set(st.id, sig);
              newPieces = res.pieces;
              diffFromPrev = true;
            }
          }
        }
      }

      if (diffFromPrev) {
        stepChanged = true;
        this.anyChanged = true;
        if (VR) {
          stepDirtyBbox = VR.unionBboxes(stepDirtyBbox, st._bbox);
          for (let k = 0; k < prevPieces.length; k++) stepDirtyBbox = VR.unionBboxes(stepDirtyBbox, prevPieces[k]._bbox);
          for (let k = 0; k < newPieces.length; k++) stepDirtyBbox = VR.unionBboxes(stepDirtyBbox, newPieces[k]._bbox);
        }
        this.prevResultById.set(st.id, newPieces);
      }
      for (let k = 0; k < newPieces.length; k++) nextStrokes.push(newPieces[k]);
    }

    this.currentStrokes = nextStrokes;
    if (stepChanged && this.layer) {
      this.layer.strokes = nextStrokes;
      if (VR && stepDirtyBbox) {
        this.totalDirtyBbox = VR.unionBboxes(this.totalDirtyBbox, stepDirtyBbox);
        const rect = VR.bboxToRect(stepDirtyBbox);
        if (rect) {
          this.rerenderCount++;
          VR.rerenderVectorLayerRegion(this.layer, rect, this.doc);
        }
      }
    }
    return { changed: stepChanged, dirtyBbox: stepDirtyBbox };
  };

  VectorEraserSession.prototype.commit = function (history) {
    if (!this.anyChanged) return { ok: true, changed: false };
    const dirtyRect = (VR && this.totalDirtyBbox) ? VR.bboxToRect(this.totalDirtyBbox) : null;
    if (history && this.layer) {
      // Restore snapshot briefly so replaceVectorStrokes records snapshot -> currentStrokes as ONE undo step.
      // Pass skipRerender=true because addPoint already rendered the exact final pixels into this.layer.pixels!
      const finalStrokes = this.currentStrokes.slice();
      this.layer.strokes = this.snapshotStrokes.slice();
      return history.replaceVectorStrokes(this.layer.id, finalStrokes, dirtyRect, true);
    }
    return { ok: true, changed: true, dirtyRect };
  };

  VectorEraserSession.prototype.cancel = function () {
    if (!this.layer) return;
    this.layer.strokes = this.snapshotStrokes.slice();
    if (VR && this.totalDirtyBbox) {
      const rect = VR.bboxToRect(this.totalDirtyBbox);
      if (rect) VR.rerenderVectorLayerRegion(this.layer, rect, this.doc);
    }
  };

  ns.vectorEraser = {
    MIN_PIECE_LEN_PX,
    END_REST_TOL_PX,
    getFlattenedSegments,
    nearestPointOnStroke,
    computeStrokeCrossings,
    isStrokeTouched,
    collectScopeStrokes,
    evaluateSwipeOnSnapshot,
    VectorEraserSession
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.vectorEraser;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
