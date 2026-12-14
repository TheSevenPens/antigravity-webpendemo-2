(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  const CURRENT_ENGINE_VERSION = 1;

  // Deterministic splitmix32 hash from (seed, k) — NEVER sequential RNG, NEVER Math.random()! (VS3, VS5)
  function hashU32(seed, k) {
    let h = ((seed >>> 0) ^ Math.imul((k | 0) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }

  function dabRandom(seed, k) {
    const h1 = hashU32(seed, k);
    const h2 = hashU32(seed ^ 0x5bf03635, k);
    return {
      randVal: h1 / 4294967296,                  // [0, 1)
      scatterSign: (h2 / 4294967296) * 2 - 1     // [-1, 1)
    };
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  // ==================== CUBIC BEZIER EVALUATION & DE CASTELJAU CUTTING ====================
  function evalCubicPoint(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t) {
    const u = 1 - t;
    const u2 = u * u, t2 = t * t;
    const b0 = u2 * u, b1 = 3 * u2 * t, b2 = 3 * u * t2, b3 = t2 * t;
    return {
      x: b0 * p0x + b1 * p1x + b2 * p2x + b3 * p3x,
      y: b0 * p0y + b1 * p1y + b2 * p2y + b3 * p3y
    };
  }

  function evalCubicDeriv(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t) {
    const u = 1 - t;
    const c0 = 3 * u * u, c1 = 6 * u * t, c2 = 3 * t * t;
    return {
      x: c0 * (p1x - p0x) + c1 * (p2x - p1x) + c2 * (p3x - p2x),
      y: c0 * (p1y - p0y) + c1 * (p2y - p1y) + c2 * (p3y - p2y)
    };
  }

  function evalCubicDeriv2(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t) {
    const u = 1 - t;
    return {
      x: 6 * u * (p2x - 2 * p1x + p0x) + 6 * t * (p3x - 2 * p2x + p1x),
      y: 6 * u * (p2y - 2 * p1y + p0y) + 6 * t * (p3y - 2 * p2y + p1y)
    };
  }

  // Exact de Casteljau subdivision at t in [0, 1] (VS2)
  function cutCubic(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t) {
    const ax = lerp(p0x, p1x, t), ay = lerp(p0y, p1y, t);
    const bx = lerp(p1x, p2x, t), by = lerp(p1y, p2y, t);
    const cx = lerp(p2x, p3x, t), cy = lerp(p2y, p3y, t);
    const dx = lerp(ax, bx, t),   dy = lerp(ay, by, t);
    const ex = lerp(bx, cx, t),   ey = lerp(by, cy, t);
    const mx = lerp(dx, ex, t),   my = lerp(dy, ey, t);
    return {
      left:  [p0x, p0y, ax, ay, dx, dy, mx, my],
      right: [mx, my, ex, ey, cx, cy, p3x, p3y],
      mid: { x: mx, y: my }
    };
  }

  // 5-point Gauss-Legendre quadrature over [t0, t1] for sub-1e-10 arc-length invariance under de Casteljau cuts!
  const GL5_X = [-0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831, 0.906179845938664];
  const GL5_W = [0.23692688505618908, 0.47862867049936647, 0.5688888888888889, 0.47862867049936647, 0.23692688505618908];

  function cubicSpeed(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t) {
    const u = 1 - t;
    const dx = 3 * u * u * (p1x - p0x) + 6 * u * t * (p2x - p1x) + 3 * t * t * (p3x - p2x);
    const dy = 3 * u * u * (p1y - p0y) + 6 * u * t * (p2y - p1y) + 3 * t * t * (p3y - p2y);
    return Math.hypot(dx, dy);
  }

  function cubicArcLenInterval(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t0, t1) {
    const half = 0.5 * (t1 - t0);
    if (half <= 1e-15) return 0;
    const mid = 0.5 * (t0 + t1);
    let sum = 0;
    for (let k = 0; k < 5; k++) {
      sum += GL5_W[k] * cubicSpeed(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, mid + half * GL5_X[k]);
    }
    return half * sum;
  }

  const ARC_STEPS = 32;
  function buildSegmentArcLut(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y) {
    const cum = new Float64Array(ARC_STEPS + 1);
    let total = 0;
    for (let i = 1; i <= ARC_STEPS; i++) {
      const t0 = (i - 1) / ARC_STEPS;
      const t1 = i / ARC_STEPS;
      total += cubicArcLenInterval(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t0, t1);
      cum[i] = total;
    }
    return { cum, length: total, p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y };
  }

  function arcLengthToT(lut, targetLen) {
    const total = lut.length;
    if (total <= 1e-12 || targetLen <= 0) return 0;
    if (targetLen >= total) return 1;
    const cum = lut.cum;
    let lo = 0, hi = ARC_STEPS;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= targetLen) lo = mid; else hi = mid;
    }
    const tLo = lo / ARC_STEPS;
    const tHi = hi / ARC_STEPS;
    const segLen = cum[hi] - cum[lo];
    const frac = segLen > 1e-12 ? (targetLen - cum[lo]) / segLen : 0;
    let t = tLo + frac * (tHi - tLo);
    const localTarget = targetLen - cum[lo];
    // 3 Newton steps using 5-point Gauss-Legendre over [tLo, t] -> < 1e-11 px accuracy!
    for (let iter = 0; iter < 3; iter++) {
      const curLen = cubicArcLenInterval(lut.p0x, lut.p0y, lut.p1x, lut.p1y, lut.p2x, lut.p2y, lut.p3x, lut.p3y, tLo, t);
      const err = curLen - localTarget;
      if (Math.abs(err) < 1e-11) break;
      const spd = cubicSpeed(lut.p0x, lut.p0y, lut.p1x, lut.p1y, lut.p2x, lut.p2y, lut.p3x, lut.p3y, t);
      if (spd < 1e-9) break;
      t = Math.max(tLo, Math.min(tHi, t - err / spd));
    }
    return t;
  }

  function cubicArcLength(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y) {
    return buildSegmentArcLut(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y).length;
  }

  // Exact bounding box of a cubic Bézier curve (using analytical derivative roots)
  function cubicTightBbox(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y) {
    let minX = Math.min(p0x, p3x), maxX = Math.max(p0x, p3x);
    let minY = Math.min(p0y, p3y), maxY = Math.max(p0y, p3y);

    function checkExtrema(v0, v1, v2, v3, isX) {
      const a = 3 * (-v0 + 3 * v1 - 3 * v2 + v3);
      const b = 6 * (v0 - 2 * v1 + v2);
      const c = 3 * (v1 - v0);
      const ts = [];
      if (Math.abs(a) < 1e-12) {
        if (Math.abs(b) > 1e-12) ts.push(-c / b);
      } else {
        const disc = b * b - 4 * a * c;
        if (disc >= 0) {
          const sq = Math.sqrt(disc);
          ts.push((-b + sq) / (2 * a), (-b - sq) / (2 * a));
        }
      }
      for (let i = 0; i < ts.length; i++) {
        const t = ts[i];
        if (t > 0 && t < 1) {
          const u = 1 - t;
          const val = u * u * u * v0 + 3 * u * u * t * v1 + 3 * u * t * t * v2 + t * t * t * v3;
          if (isX) { if (val < minX) minX = val; if (val > maxX) maxX = val; }
          else { if (val < minY) minY = val; if (val > maxY) maxY = val; }
        }
      }
    }
    checkExtrema(p0x, p1x, p2x, p3x, true);
    checkExtrema(p0y, p1y, p2y, p3y, false);
    return { minX, minY, maxX, maxY };
  }

  // ==================== STROKE MODEL HELPERS ====================
  let nextStrokeId = 1;

  function cloneBrushForStroke(cfg, colorUnit) {
    const col = colorUnit || (cfg && cfg.color) || { r: 0, g: 0, b: 0 };
    return {
      id: cfg.id || 'round',
      label: cfg.label || 'Round',
      size: cfg.size !== undefined ? cfg.size : 16,
      opacity: cfg.opacity !== undefined ? cfg.opacity : 1.0,
      flow: cfg.flow !== undefined ? cfg.flow : 1.0,
      hardness: cfg.hardness !== undefined ? cfg.hardness : 1.0,
      spacing: cfg.spacing !== undefined ? cfg.spacing : 0.15,
      minWidth: cfg.minWidth !== undefined ? cfg.minWidth : 1.5,
      taper: cfg.taper || 0,
      tip: cfg.tip || 'round',
      angleMode: cfg.angleMode || 'fixed',
      angleDeg: cfg.angleDeg || 0,
      scatter: cfg.scatter || 0,
      texture: cfg.texture || 'none',
      textureStrength: cfg.textureStrength || 0,
      textureScale: cfg.textureScale > 0 ? cfg.textureScale : 1.0,
      dynamics: (cfg.dynamics || []).map(p => ({
        input: p.input,
        setting: p.setting,
        enabled: p.enabled !== false,
        curve: { low: p.curve.low, high: p.curve.high, bend: p.curve.bend }
      })),
      color: { r: col.r, g: col.g, b: col.b }
    };
  }

  function cloneAnchor(a) {
    const out = {
      x: a.x, y: a.y,
      inX: a.inX, inY: a.inY,
      outX: a.outX, outY: a.outY,
      corner: Boolean(a.corner),
      pressure: a.pressure !== undefined ? a.pressure : 1.0,
      widthScale: a.widthScale !== undefined ? a.widthScale : 1.0,
      opacityScale: a.opacityScale !== undefined ? a.opacityScale : 1.0,
      d: a.d !== undefined ? a.d : 0
    };
    if (a.inD !== undefined && a.inD !== null) out.inD = a.inD;
    return out;
  }

  function getStrokeSpacingPx(stroke) {
    const b = stroke.brush || {};
    return Math.max(0.75, (b.size || 16) * (b.spacing || 0.15));
  }

  function getSegmentCount(stroke) {
    if (!stroke || !stroke.anchors || stroke.anchors.length < 2) return 0;
    return stroke.closed ? stroke.anchors.length : (stroke.anchors.length - 1);
  }

  // Returns exact dab-distance interval [d0, d1] for segment i (handles closed loop endD & opened-seam inD!)
  function getSegmentDabRange(stroke, segIdx) {
    const n = stroke.anchors.length;
    const a0 = stroke.anchors[segIdx];
    const nextIdx = (segIdx + 1) % n;
    const a1 = stroke.anchors[nextIdx];
    const d0 = a0.d;
    let d1;
    if (stroke.closed && segIdx === n - 1) {
      d1 = stroke.endD !== undefined ? stroke.endD : a0.d;
    } else if (a1.inD !== undefined && a1.inD !== null) {
      d1 = a1.inD;
    } else {
      d1 = a1.d;
    }
    return { d0, d1 };
  }

  function getSegmentCoords(stroke, segIdx) {
    const n = stroke.anchors.length;
    const a0 = stroke.anchors[segIdx];
    const a1 = stroke.anchors[(segIdx + 1) % n];
    return {
      a0, a1,
      p0x: a0.x, p0y: a0.y,
      p1x: a0.outX, p1y: a0.outY,
      p2x: a1.inX, p2y: a1.inY,
      p3x: a1.x, p3y: a1.y
    };
  }

  function evalStrokeAtS(stroke, s) {
    const segCount = getSegmentCount(stroke);
    if (segCount <= 0) return null;
    let clamped = s;
    if (stroke.closed) {
      clamped = ((s % segCount) + segCount) % segCount;
    } else {
      clamped = Math.max(0, Math.min(segCount, s));
    }
    let idx = Math.floor(clamped);
    let t = clamped - idx;
    if (!stroke.closed && idx >= segCount) { idx = segCount - 1; t = 1; }
    const sc = getSegmentCoords(stroke, idx);
    const pt = evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
    const dv = evalCubicDeriv(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
    const dr = getSegmentDabRange(stroke, idx);
    return {
      x: pt.x, y: pt.y,
      dx: dv.x, dy: dv.y,
      pressure: lerp(sc.a0.pressure, sc.a1.pressure, t),
      widthScale: lerp(sc.a0.widthScale, sc.a1.widthScale, t),
      opacityScale: lerp(sc.a0.opacityScale, sc.a1.opacityScale, t),
      d: lerp(dr.d0, dr.d1, t),
      segIdx: idx,
      t
    };
  }

  function strokeArcLength(stroke) {
    const segCount = getSegmentCount(stroke);
    let sum = 0;
    for (let i = 0; i < segCount; i++) {
      const sc = getSegmentCoords(stroke, i);
      sum += cubicArcLength(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y);
    }
    return sum;
  }

  // Assigns initial dab distances `d` (and `endD` rounded up to a whole number of dabs for closed shapes — Page 17!)
  function assignInitialDabDistances(stroke) {
    const segCount = getSegmentCount(stroke);
    if (segCount <= 0) return stroke;
    let acc = 0;
    stroke.anchors[0].d = 0;
    delete stroke.anchors[0].inD;
    for (let i = 0; i < segCount; i++) {
      const sc = getSegmentCoords(stroke, i);
      const len = cubicArcLength(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y);
      acc += len;
      if (i < stroke.anchors.length - 1) {
        stroke.anchors[i + 1].d = acc;
        delete stroke.anchors[i + 1].inD;
      }
    }
    if (stroke.closed) {
      const sp = getStrokeSpacingPx(stroke);
      const count = Math.max(1, Math.ceil(acc / sp));
      stroke.endD = count * sp;
    } else {
      stroke.endD = acc;
    }
    return stroke;
  }

  // Compute & cache tight curve bboxes per segment + stroke ink bbox (inflated by max radius + scatter!)
  function computeStrokeBboxes(stroke) {
    const segCount = getSegmentCount(stroke);
    const segBboxes = new Array(segCount);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let maxWScale = 1;
    for (let i = 0; i < stroke.anchors.length; i++) {
      if (stroke.anchors[i].widthScale > maxWScale) maxWScale = stroke.anchors[i].widthScale;
    }
    for (let i = 0; i < segCount; i++) {
      const sc = getSegmentCoords(stroke, i);
      const sb = cubicTightBbox(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y);
      segBboxes[i] = sb;
      if (sb.minX < minX) minX = sb.minX;
      if (sb.minY < minY) minY = sb.minY;
      if (sb.maxX > maxX) maxX = sb.maxX;
      if (sb.maxY > maxY) maxY = sb.maxY;
    }
    const b = stroke.brush || {};
    const pad = ((b.size || 16) * maxWScale) * 0.65 + (b.scatter || 0) + 3;
    stroke._curveBbox = segCount > 0 ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    stroke._bbox = segCount > 0
      ? { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }
      : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    stroke._segBboxes = segBboxes;
    stroke._path2d = null;
    return stroke._bbox;
  }

  function invalidateStrokeGeometry(stroke) {
    stroke._bbox = null;
    stroke._curveBbox = null;
    stroke._segBboxes = null;
    stroke._path2d = null;
  }

  function cloneEndClip(c) {
    if (!c) return null;
    return {
      x: c.x, y: c.y,
      tx: c.tx, ty: c.ty,
      nx: c.nx, ny: c.ny,
      kappa: c.kappa || 0,
      range: c.range || 0,
      maxAlong: c.maxAlong || 0
    };
  }

  function createVectorStroke(opts) {
    const o = opts || {};
    const stroke = {
      id: o.id !== undefined ? o.id : (nextStrokeId++),
      engineVersion: o.engineVersion !== undefined ? o.engineVersion : CURRENT_ENGINE_VERSION,
      seed: (o.seed !== undefined ? o.seed : (nextStrokeId * 2654435761)) >>> 0,
      closed: Boolean(o.closed),
      anchors: (o.anchors || []).map(cloneAnchor),
      endD: o.endD,
      taperTotalD: o.taperTotalD,
      brush: cloneBrushForStroke(o.brush || {}, o.color),
      _bbox: null,
      _curveBbox: null,
      _segBboxes: null,
      _path2d: null
    };
    if (!stroke.closed && o.startClip) stroke.startClip = cloneEndClip(o.startClip);
    if (!stroke.closed && o.endClip) stroke.endClip = cloneEndClip(o.endClip);
    if (o.assignDabDistances) {
      assignInitialDabDistances(stroke);
    } else if (stroke.endD === undefined && !stroke.closed && stroke.anchors.length > 0) {
      stroke.endD = stroke.anchors[stroke.anchors.length - 1].d || 0;
    }
    computeStrokeBboxes(stroke);
    return stroke;
  }

  function cloneVectorStroke(stroke, keepId) {
    return createVectorStroke({
      id: keepId ? stroke.id : undefined,
      engineVersion: stroke.engineVersion,
      seed: stroke.seed,
      closed: stroke.closed,
      anchors: stroke.anchors,
      endD: stroke.endD,
      taperTotalD: stroke.taperTotalD,
      startClip: stroke.startClip,
      endClip: stroke.endClip,
      brush: stroke.brush,
      assignDabDistances: false
    });
  }

  function cutArcFraction(cut) {
    const lL = cubicArcLength(cut.left[0], cut.left[1], cut.left[2], cut.left[3], cut.left[4], cut.left[5], cut.left[6], cut.left[7]);
    const lR = cubicArcLength(cut.right[0], cut.right[1], cut.right[2], cut.right[3], cut.right[4], cut.right[5], cut.right[6], cut.right[7]);
    const tot = lL + lR;
    return tot > 1e-9 ? (lL / tot) : 0.5;
  }

  // ==================== EXACT SUB-STROKE EXTRACTION (HANDLES OPEN & CLOSED WRAPPING!) ====================
  // Inserts an exact anchor at parameter s (returns cloned stroke with anchor inserted; no shift!)
  function insertAnchorAtS(stroke, s) {
    const segCount = getSegmentCount(stroke);
    if (segCount <= 0) return cloneVectorStroke(stroke);
    let cs = stroke.closed ? (((s % segCount) + segCount) % segCount) : Math.max(0, Math.min(segCount, s));
    let idx = Math.floor(cs);
    let t = cs - idx;
    if (!stroke.closed && idx >= segCount) { idx = segCount - 1; t = 1; }
    if (t <= 1e-7 || t >= 1 - 1e-7) return cloneVectorStroke(stroke);

    const out = cloneVectorStroke(stroke);
    const n = out.anchors.length;
    const a0 = out.anchors[idx];
    const nextIdx = (idx + 1) % n;
    const a1 = out.anchors[nextIdx];
    const cut = cutCubic(a0.x, a0.y, a0.outX, a0.outY, a1.inX, a1.inY, a1.x, a1.y, t);
    const dr = getSegmentDabRange(out, idx);
    const arcFrac = cutArcFraction(cut);

    a0.outX = cut.left[2]; a0.outY = cut.left[3];
    a1.inX = cut.right[4]; a1.inY = cut.right[5];
    const midAnchor = {
      x: cut.mid.x, y: cut.mid.y,
      inX: cut.left[4], inY: cut.left[5],
      outX: cut.right[2], outY: cut.right[3],
      corner: false,
      pressure: lerp(a0.pressure, a1.pressure, t),
      widthScale: lerp(a0.widthScale, a1.widthScale, t),
      opacityScale: lerp(a0.opacityScale, a1.opacityScale, t),
      d: lerp(dr.d0, dr.d1, arcFrac)
    };
    out.anchors.splice(idx + 1, 0, midAnchor);
    computeStrokeBboxes(out);
    return out;
  }

  // Extract exact open sub-stroke from sStart to sEnd on an open stroke (0 <= sStart < sEnd <= segCount)
  // OR on a closed stroke (supports wrapping across seam s=segCount -> 0 when sEnd < sStart or sEnd > segCount!)
  function sliceStroke(stroke, sStart, sEnd) {
    const segCount = getSegmentCount(stroke);
    if (segCount <= 0) return null;

    if (!stroke.closed) {
      const a = Math.max(0, Math.min(segCount, sStart));
      const b = Math.max(0, Math.min(segCount, sEnd));
      if (b - a <= 1e-7) return null;
      return _extractLinearRange(stroke, a, b);
    }

    // Closed stroke: normalize sStart into [0, segCount) and span in (0, segCount]
    let a = ((sStart % segCount) + segCount) % segCount;
    let span = sEnd - sStart;
    while (span <= 0) span += segCount;
    if (span >= segCount - 1e-7) {
      // Full loop opened at a -> extract from a to a + segCount
      span = segCount;
    }
    const b = a + span;
    if (b <= segCount + 1e-9) {
      return _extractLinearRange(stroke, a, Math.min(segCount, b));
    }
    // Wraps across seam s = segCount -> 0!
    // Extract [a, segCount] and [0, b - segCount], then join seamlessly at anchors[0] preserving inD = endD, d = 0!
    const part1 = _extractLinearRange(stroke, a, segCount);
    const part2 = _extractLinearRange(stroke, 0, b - segCount);
    if (!part1) return part2;
    if (!part2) return part1;
    const seam = cloneAnchor(part1.anchors[part1.anchors.length - 1]);
    const p2Start = part2.anchors[0];
    seam.inD = seam.d; // end of closing segment (= stroke.endD)
    seam.d = p2Start.d; // start of segment 0 (= 0)
    seam.outX = p2Start.outX;
    seam.outY = p2Start.outY;
    seam.corner = Boolean(stroke.anchors[0].corner);
    const combined = part1.anchors.slice(0, -1).concat([seam], part2.anchors.slice(1));
    return createVectorStroke({
      engineVersion: stroke.engineVersion,
      seed: stroke.seed,
      closed: false,
      taperTotalD: stroke.taperTotalD !== undefined ? stroke.taperTotalD : stroke.endD,
      anchors: combined,
      brush: stroke.brush
    });
  }

  // Helper: extract open sub-stroke for monotonic [a, b] within [0, segCount]
  function _extractLinearRange(stroke, a, b) {
    const segCount = getSegmentCount(stroke);
    if (b - a <= 1e-7) return null;
    const parentTaperTotalD = stroke.taperTotalD !== undefined ? stroke.taperTotalD : stroke.endD;

    const i0 = Math.min(segCount - 1, Math.floor(a));
    const t0 = a - i0;
    let i1 = Math.floor(b);
    let t1 = b - i1;
    if (t1 <= 1e-7 && i1 > i0) { i1--; t1 = 1; }
    if (i1 >= segCount) { i1 = segCount - 1; t1 = 1; }

    // Same segment [i0 === i1]: cut at t0, then cut right half at (t1 - t0)/(1 - t0)!
    if (i0 === i1) {
      const sc = getSegmentCoords(stroke, i0);
      const dr = getSegmentDabRange(stroke, i0);
      let c = [sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y];
      let dStart = dr.d0;
      let dEnd = dr.d1;
      if (t0 > 1e-7) {
        const cut0 = cutCubic(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], t0);
        dStart = lerp(dr.d0, dr.d1, cutArcFraction(cut0));
        c = cut0.right;
      }
      const relT1 = (1 - t0) > 1e-9 ? Math.max(0, Math.min(1, (t1 - t0) / (1 - t0))) : 1;
      if (relT1 < 1 - 1e-7) {
        const cut1 = cutCubic(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], relT1);
        dEnd = lerp(dStart, dr.d1, cutArcFraction(cut1));
        c = cut1.left;
      }

      const startAnchor = {
        x: c[0], y: c[1], inX: c[0], inY: c[1], outX: c[2], outY: c[3], corner: true,
        pressure: lerp(sc.a0.pressure, sc.a1.pressure, t0),
        widthScale: lerp(sc.a0.widthScale, sc.a1.widthScale, t0),
        opacityScale: lerp(sc.a0.opacityScale, sc.a1.opacityScale, t0),
        d: dStart
      };
      const endAnchor = {
        x: c[6], y: c[7], inX: c[4], inY: c[5], outX: c[6], outY: c[7], corner: true,
        pressure: lerp(sc.a0.pressure, sc.a1.pressure, t1),
        widthScale: lerp(sc.a0.widthScale, sc.a1.widthScale, t1),
        opacityScale: lerp(sc.a0.opacityScale, sc.a1.opacityScale, t1),
        d: dEnd
      };
      return createVectorStroke({
        engineVersion: stroke.engineVersion,
        seed: stroke.seed,
        closed: false,
        taperTotalD: parentTaperTotalD,
        startClip: (!stroke.closed && a <= 1e-7) ? stroke.startClip : null,
        endClip: (!stroke.closed && b >= segCount - 1e-7) ? stroke.endClip : null,
        anchors: [startAnchor, endAnchor],
        brush: stroke.brush
      });
    }

    // Multiple segments [i0 .. i1]
    const outAnchors = [];
    // First segment i0 from t0 to 1
    {
      const sc = getSegmentCoords(stroke, i0);
      const dr = getSegmentDabRange(stroke, i0);
      if (t0 <= 1e-7) {
        const aStart = cloneAnchor(sc.a0);
        delete aStart.inD;
        aStart.inX = aStart.x; aStart.inY = aStart.y;
        outAnchors.push(aStart);
      } else {
        const cut0 = cutCubic(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t0);
        const right = cut0.right;
        outAnchors.push({
          x: right[0], y: right[1], inX: right[0], inY: right[1], outX: right[2], outY: right[3], corner: true,
          pressure: lerp(sc.a0.pressure, sc.a1.pressure, t0),
          widthScale: lerp(sc.a0.widthScale, sc.a1.widthScale, t0),
          opacityScale: lerp(sc.a0.opacityScale, sc.a1.opacityScale, t0),
          d: lerp(dr.d0, dr.d1, cutArcFraction(cut0))
        });
        // Update the incoming handle of anchor i0+1 via next push
        outAnchors._firstNextIn = { x: right[4], y: right[5] };
      }
    }

    // Interior anchors i0+1 .. i1
    for (let k = i0 + 1; k <= i1; k++) {
      const aOrig = cloneAnchor(stroke.anchors[k % stroke.anchors.length]);
      if (k === i0 + 1 && outAnchors._firstNextIn) {
        aOrig.inX = outAnchors._firstNextIn.x;
        aOrig.inY = outAnchors._firstNextIn.y;
      }
      outAnchors.push(aOrig);
    }

    // Last segment i1 from 0 to t1
    {
      const sc = getSegmentCoords(stroke, i1);
      const dr = getSegmentDabRange(stroke, i1);
      const prevA = outAnchors[outAnchors.length - 1];
      if (t1 >= 1 - 1e-7) {
        const aEnd = cloneAnchor(sc.a1);
        aEnd.d = dr.d1;
        delete aEnd.inD;
        aEnd.outX = aEnd.x; aEnd.outY = aEnd.y;
        outAnchors.push(aEnd);
      } else {
        const cut1 = cutCubic(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t1);
        const left = cut1.left;
        prevA.outX = left[2]; prevA.outY = left[3];
        outAnchors.push({
          x: left[6], y: left[7], inX: left[4], inY: left[5], outX: left[6], outY: left[7], corner: true,
          pressure: lerp(sc.a0.pressure, sc.a1.pressure, t1),
          widthScale: lerp(sc.a0.widthScale, sc.a1.widthScale, t1),
          opacityScale: lerp(sc.a0.opacityScale, sc.a1.opacityScale, t1),
          d: lerp(dr.d0, dr.d1, cutArcFraction(cut1))
        });
      }
    }

    return createVectorStroke({
      engineVersion: stroke.engineVersion,
      seed: stroke.seed,
      closed: false,
      taperTotalD: parentTaperTotalD,
      startClip: (!stroke.closed && a <= 1e-7) ? stroke.startClip : null,
      endClip: (!stroke.closed && b >= segCount - 1e-7) ? stroke.endClip : null,
      anchors: outAnchors,
      brush: stroke.brush
    });
  }

  // ==================== PHILIP SCHNEIDER CUBIC BEZIER FITTING WITH CORNERS & PRESSURE (VS1) ====================
  function vNorm(x, y) {
    const l = Math.hypot(x, y);
    return l > 1e-9 ? { x: x / l, y: y / l } : { x: 1, y: 0 };
  }

  function detectCorners(pts, cornerAngleDeg, lookDistOpt) {
    const n = pts.length;
    if (n < 5) return [];
    const cosThresh = Math.cos(((180 - cornerAngleDeg) * Math.PI) / 180); // turn >= 70 deg => interior angle <= 110 deg
    const lookDist = lookDistOpt !== undefined ? lookDistOpt : 4.0;
    const angles = new Float64Array(n);

    for (let i = 1; i < n - 1; i++) {
      let bIdx = i - 1;
      while (bIdx > 0 && Math.hypot(pts[i].x - pts[bIdx].x, pts[i].y - pts[bIdx].y) < lookDist) bIdx--;
      let fIdx = i + 1;
      while (fIdx < n - 1 && Math.hypot(pts[fIdx].x - pts[i].x, pts[fIdx].y - pts[i].y) < lookDist) fIdx++;
      const v1 = vNorm(pts[bIdx].x - pts[i].x, pts[bIdx].y - pts[i].y);
      const v2 = vNorm(pts[fIdx].x - pts[i].x, pts[fIdx].y - pts[i].y);
      const dot = Math.max(-1, Math.min(1, v1.x * v2.x + v1.y * v2.y));
      // Turn angle = pi - interiorAngle; larger turn = larger dot (closer to +1 means hairpin, 0 means 90 deg)
      if (dot >= cosThresh) {
        angles[i] = 180 - (Math.acos(dot) * 180) / Math.PI;
      }
    }

    // Non-maximum suppression within a small neighborhood
    const corners = [];
    for (let i = 2; i < n - 2; i++) {
      if (angles[i] <= 0) continue;
      let isPeak = true;
      for (let j = Math.max(1, i - 3); j <= Math.min(n - 2, i + 3); j++) {
        if (j !== i && angles[j] > angles[i]) { isPeak = false; break; }
      }
      if (isPeak && (corners.length === 0 || i - corners[corners.length - 1] >= 3)) {
        corners.push(i);
      }
    }
    return corners;
  }

  function chordLengthParams(pts, first, last) {
    const len = last - first + 1;
    const u = new Float64Array(len);
    for (let i = 1; i < len; i++) {
      u[i] = u[i - 1] + Math.hypot(pts[first + i].x - pts[first + i - 1].x, pts[first + i].y - pts[first + i - 1].y);
    }
    const total = u[len - 1];
    if (total > 1e-9) {
      for (let i = 1; i < len; i++) u[i] /= total;
    } else {
      for (let i = 1; i < len; i++) u[i] = i / (len - 1);
    }
    return u;
  }

  function generateBezier(pts, first, last, uPrime, tHat1, tHat2) {
    const nPts = last - first + 1;
    const p0 = pts[first], p3 = pts[last];
    const segLen = Math.hypot(p3.x - p0.x, p3.y - p0.y);
    let arcLen = 0;
    for (let i = first + 1; i <= last; i++) {
      arcLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    const refLen = Math.max(arcLen, segLen);
    const fallbackAlpha = segLen / 3;

    // With <= 3 points (at most 1 interior sample), the 2x2 least-squares system
    // is underdetermined whenever tHat1 and tHat2 are nearly collinear (slow shallow
    // curves): alphaL and alphaR cancel at the lone interior point while blowing up
    // to thousands of pixels between samples. Use the chord/3 heuristic directly.
    let aL = fallbackAlpha, aR = fallbackAlpha;
    if (nPts >= 4 && refLen > 1e-9) {
      let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;

      for (let i = 0; i < nPts; i++) {
        const t = uPrime[i];
        const u = 1 - t;
        const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
        const a1x = tHat1.x * b1, a1y = tHat1.y * b1;
        const a2x = tHat2.x * b2, a2y = tHat2.y * b2;

        c00 += a1x * a1x + a1y * a1y;
        c01 += a1x * a2x + a1y * a2y;
        c11 += a2x * a2x + a2y * a2y;

        const tmpX = pts[first + i].x - (p0.x * (b0 + b1) + p3.x * (b2 + b3));
        const tmpY = pts[first + i].y - (p0.y * (b0 + b1) + p3.y * (b2 + b3));
        x0 += a1x * tmpX + a1y * tmpY;
        x1 += a2x * tmpX + a2y * tmpY;
      }

      const detC0C1 = c00 * c11 - c01 * c01;
      // Scale-invariant conditioning check: det / (c00 * c11) = sin^2(angle between
      // column vectors). Even a straight line with >=4 well-spaced points has ~0.44;
      // values <= 0.01 indicate near-collinear / clustered-u degeneracy.
      if (c00 > 1e-12 && c11 > 1e-12 && detC0C1 > 1e-2 * c00 * c11) {
        const detC0X = c00 * x1 - c01 * x0;
        const detXC1 = x0 * c11 - x1 * c01;
        const alphaL = detXC1 / detC0C1;
        const alphaR = detC0X / detC0C1;

        const eps = 1e-6 * segLen;
        const maxAlpha = refLen * 0.85;
        const maxAlphaSum = refLen * 1.3;
        if (
          Number.isFinite(alphaL) && Number.isFinite(alphaR) &&
          alphaL >= eps && alphaR >= eps &&
          alphaL <= maxAlpha && alphaR <= maxAlpha &&
          (alphaL + alphaR) <= maxAlphaSum
        ) {
          aL = alphaL;
          aR = alphaR;
        }
      }
    }

    return [
      p0.x, p0.y,
      p0.x + tHat1.x * aL, p0.y + tHat1.y * aL,
      p3.x + tHat2.x * aR, p3.y + tHat2.y * aR,
      p3.x, p3.y
    ];
  }

  function reparameterize(pts, first, last, u, bez) {
    const nPts = last - first + 1;
    const out = new Float64Array(nPts);
    for (let i = 0; i < nPts; i++) {
      const t = u[i];
      const q = evalCubicPoint(bez[0], bez[1], bez[2], bez[3], bez[4], bez[5], bez[6], bez[7], t);
      const q1 = evalCubicDeriv(bez[0], bez[1], bez[2], bez[3], bez[4], bez[5], bez[6], bez[7], t);
      const q2 = evalCubicDeriv2(bez[0], bez[1], bez[2], bez[3], bez[4], bez[5], bez[6], bez[7], t);
      const dx = q.x - pts[first + i].x, dy = q.y - pts[first + i].y;
      const num = dx * q1.x + dy * q1.y;
      const den = q1.x * q1.x + q1.y * q1.y + dx * q2.x + dy * q2.y;
      out[i] = Math.abs(den) > 1e-12 ? Math.max(0, Math.min(1, t - num / den)) : t;
    }
    out[0] = 0; out[nPts - 1] = 1;
    return out;
  }

  function computeMaxErrors(pts, first, last, bez, u, posTol, presTol) {
    let maxPosErr = 0, maxPresErr = 0, maxNorm = 0;
    let splitIdx = Math.floor((first + last) * 0.5);
    const pStart = pts[first].pressure !== undefined ? pts[first].pressure : 1;
    const pEnd = pts[last].pressure !== undefined ? pts[last].pressure : 1;

    for (let i = first + 1; i < last; i++) {
      const t = u[i - first];
      const q = evalCubicPoint(bez[0], bez[1], bez[2], bez[3], bez[4], bez[5], bez[6], bez[7], t);
      const pe = Math.hypot(q.x - pts[i].x, q.y - pts[i].y);
      const pr = pts[i].pressure !== undefined ? pts[i].pressure : 1;
      const pre = Math.abs(pr - lerp(pStart, pEnd, t));
      if (pe > maxPosErr) maxPosErr = pe;
      if (pre > maxPresErr) maxPresErr = pre;
      const norm = Math.max(pe / posTol, pre / presTol);
      if (norm > maxNorm) { maxNorm = norm; splitIdx = i; }
    }
    return { maxPosErr, maxPresErr, splitIdx };
  }

  function estimateLeftTangent(pts, first, last, span) {
    const targetDist = span !== undefined ? span : 3.5;
    let sx = 0, sy = 0, count = 0;
    const p0 = pts[first];
    for (let idx = first + 1; idx <= last; idx++) {
      const dx = pts[idx].x - p0.x, dy = pts[idx].y - p0.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        sx += dx; sy += dy; count++;
        if (d >= targetDist) break;
      }
    }
    if (count > 0 && Math.hypot(sx, sy) > 1e-6) return vNorm(sx, sy);
    return vNorm(pts[Math.min(last, first + 1)].x - p0.x, pts[Math.min(last, first + 1)].y - p0.y);
  }

  function estimateRightTangent(pts, first, last, span) {
    const targetDist = span !== undefined ? span : 3.5;
    let sx = 0, sy = 0, count = 0;
    const pLast = pts[last];
    for (let idx = last - 1; idx >= first; idx--) {
      const dx = pts[idx].x - pLast.x, dy = pts[idx].y - pLast.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        sx += dx; sy += dy; count++;
        if (d >= targetDist) break;
      }
    }
    if (count > 0 && Math.hypot(sx, sy) > 1e-6) return vNorm(sx, sy);
    return vNorm(pts[Math.max(first, last - 1)].x - pLast.x, pts[Math.max(first, last - 1)].y - pLast.y);
  }

  function estimateCenterTangent(pts, center, first, last, span) {
    const targetDist = span !== undefined ? span : 3.5;
    const pc = pts[center];
    let bx = 0, by = 0;
    for (let idx = center - 1; idx >= first; idx--) {
      const dx = pts[idx].x - pc.x, dy = pts[idx].y - pc.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        bx += dx; by += dy;
        if (d >= targetDist) break;
      }
    }
    let fx = 0, fy = 0;
    for (let idx = center + 1; idx <= last; idx++) {
      const dx = pc.x - pts[idx].x, dy = pc.y - pts[idx].y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        fx += dx; fy += dy;
        if (d >= targetDist) break;
      }
    }
    const nb = Math.hypot(bx, by) > 1e-6 ? vNorm(bx, by) : { x: 0, y: 0 };
    const nf = Math.hypot(fx, fy) > 1e-6 ? vNorm(fx, fy) : { x: 0, y: 0 };
    let dx = nb.x + nf.x, dy = nb.y + nf.y;
    if (Math.hypot(dx, dy) < 1e-6) {
      dx = pts[Math.max(first, center - 1)].x - pc.x;
      dy = pts[Math.max(first, center - 1)].y - pc.y;
    }
    return vNorm(dx, dy); // points backward (right-tangent of left half)
  }

  function fitCubicRecursive(pts, first, last, tHat1, tHat2, posTol, presTol, outSegs, depth, tangentSpan) {
    if (last - first === 1) {
      const p0 = pts[first], p3 = pts[last];
      const dist = Math.hypot(p3.x - p0.x, p3.y - p0.y) / 3;
      outSegs.push({
        bez: [p0.x, p0.y, p0.x + tHat1.x * dist, p0.y + tHat1.y * dist, p3.x + tHat2.x * dist, p3.y + tHat2.y * dist, p3.x, p3.y],
        p0: p0.pressure !== undefined ? p0.pressure : 1,
        p3: p3.pressure !== undefined ? p3.pressure : 1
      });
      return;
    }

    let u = chordLengthParams(pts, first, last);
    let bez = generateBezier(pts, first, last, u, tHat1, tHat2);
    let err = computeMaxErrors(pts, first, last, bez, u, posTol, presTol);

    if (err.maxPosErr <= posTol && err.maxPresErr <= presTol) {
      outSegs.push({
        bez,
        p0: pts[first].pressure !== undefined ? pts[first].pressure : 1,
        p3: pts[last].pressure !== undefined ? pts[last].pressure : 1
      });
      return;
    }

    if (err.maxPosErr < Math.max(posTol * 20, 24) && err.maxPresErr <= presTol) {
      let bestBez = bez, bestErr = err;
      for (let iter = 0; iter < 4; iter++) {
        u = reparameterize(pts, first, last, u, bez);
        bez = generateBezier(pts, first, last, u, tHat1, tHat2);
        err = computeMaxErrors(pts, first, last, bez, u, posTol, presTol);
        if (err.maxPosErr < bestErr.maxPosErr) { bestBez = bez; bestErr = err; }
        if (err.maxPosErr <= posTol && err.maxPresErr <= presTol) {
          outSegs.push({
            bez,
            p0: pts[first].pressure !== undefined ? pts[first].pressure : 1,
            p3: pts[last].pressure !== undefined ? pts[last].pressure : 1
          });
          return;
        }
      }
      bez = bestBez;
      err = bestErr;
    }

    if (depth > 24 || err.splitIdx <= first || err.splitIdx >= last) {
      outSegs.push({
        bez,
        p0: pts[first].pressure !== undefined ? pts[first].pressure : 1,
        p3: pts[last].pressure !== undefined ? pts[last].pressure : 1
      });
      return;
    }

    const tHatCenter = estimateCenterTangent(pts, err.splitIdx, first, last, tangentSpan);
    fitCubicRecursive(pts, first, err.splitIdx, tHat1, tHatCenter, posTol, presTol, outSegs, depth + 1, tangentSpan);
    fitCubicRecursive(pts, err.splitIdx, last, { x: -tHatCenter.x, y: -tHatCenter.y }, tHat2, posTol, presTol, outSegs, depth + 1, tangentSpan);
  }

  // Fit raw pen samples [{ x, y, pressure }] -> VectorStroke (corners kept sharp, pos <= 0.5px, pressure <= 0.05)
  function fitPointsToStroke(rawPoints, options) {
    const o = options || {};
    const posTol = o.posTol !== undefined ? o.posTol : 0.5;
    const presTol = o.pressureTol !== undefined ? o.pressureTol : 0.05;
    const cornerAngleDeg = o.cornerAngleDeg !== undefined ? o.cornerAngleDeg : 70;

    if (!rawPoints || rawPoints.length === 0) return null;

    // Deduplicate near-coincident points (< 0.2 px) while keeping pressure spikes & endpoints
    const pts = [rawPoints[0]];
    for (let i = 1; i < rawPoints.length; i++) {
      const prev = pts[pts.length - 1];
      const cur = rawPoints[i];
      const d = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      const dp = Math.abs((cur.pressure || 0) - (prev.pressure || 0));
      if (d >= 0.2 || dp >= presTol * 0.5 || i === rawPoints.length - 1) {
        pts.push(cur);
      }
    }

    // Single dot / tap stroke: make a tiny 0.01px segment so it renders as 1 dab and stays editable!
    if (pts.length === 1 || (pts.length === 2 && Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) < 1e-4)) {
      const p0 = pts[0];
      const pr = p0.pressure !== undefined ? p0.pressure : 0.5;
      return createVectorStroke({
        brush: o.brush,
        color: o.color,
        seed: o.seed,
        closed: false,
        assignDabDistances: true,
        anchors: [
          { x: p0.x, y: p0.y, inX: p0.x, inY: p0.y, outX: p0.x, outY: p0.y, corner: true, pressure: pr, widthScale: 1, opacityScale: 1, d: 0 },
          { x: p0.x + 0.01, y: p0.y, inX: p0.x + 0.01, inY: p0.y, outX: p0.x + 0.01, outY: p0.y, corner: true, pressure: pr, widthScale: 1, opacityScale: 1, d: 0.01 }
        ]
      });
    }

    const cornerLookDist = Math.max(4.0, posTol * 6.0);
    const tangentSpan = Math.max(3.5, posTol * 10.0);
    const corners = detectCorners(pts, cornerAngleDeg, cornerLookDist);
    const breaks = [0].concat(corners, [pts.length - 1]);
    const cornerSet = new Set(corners);

    // Optional corner- & endpoint-preserving binomial de-staircasing for quantized screen-space input.
    // Never shifts any point by more than 0.6 * posTol from its raw sample and never alters pressure.
    const smoothPasses = o.smoothPasses !== undefined ? o.smoothPasses : (posTol > 0.75 ? 2 : 0);
    let fitPts = pts;
    if (smoothPasses > 0 && pts.length >= 5) {
      const maxShift = posTol * 0.6;
      fitPts = pts.map(p => ({ x: p.x, y: p.y, pressure: p.pressure }));
      for (let pass = 0; pass < smoothPasses; pass++) {
        const nextPts = new Array(fitPts.length);
        nextPts[0] = fitPts[0];
        nextPts[fitPts.length - 1] = fitPts[fitPts.length - 1];
        for (let i = 1; i < fitPts.length - 1; i++) {
          if (cornerSet.has(i)) {
            nextPts[i] = fitPts[i];
          } else {
            let nx = 0.25 * fitPts[i - 1].x + 0.5 * fitPts[i].x + 0.25 * fitPts[i + 1].x;
            let ny = 0.25 * fitPts[i - 1].y + 0.5 * fitPts[i].y + 0.25 * fitPts[i + 1].y;
            const sx = nx - pts[i].x, sy = ny - pts[i].y;
            const sd = Math.hypot(sx, sy);
            if (sd > maxShift && sd > 1e-9) {
              nx = pts[i].x + (sx / sd) * maxShift;
              ny = pts[i].y + (sy / sd) * maxShift;
            }
            nextPts[i] = { x: nx, y: ny, pressure: fitPts[i].pressure };
          }
        }
        fitPts = nextPts;
      }
    }

    const allSegs = [];
    const cornerAtSegBoundary = new Set();
    for (let b = 0; b < breaks.length - 1; b++) {
      const sIdx = breaks[b], eIdx = breaks[b + 1];
      if (eIdx <= sIdx) continue;
      const tHat1 = estimateLeftTangent(fitPts, sIdx, eIdx, tangentSpan);
      const tHat2 = estimateRightTangent(fitPts, sIdx, eIdx, tangentSpan);
      const segs = [];
      fitCubicRecursive(fitPts, sIdx, eIdx, tHat1, tHat2, posTol, presTol, segs, 0, tangentSpan);
      if (b > 0 && cornerSet.has(sIdx)) cornerAtSegBoundary.add(allSegs.length);
      for (let k = 0; k < segs.length; k++) allSegs.push(segs[k]);
    }

    if (allSegs.length === 0) return null;

    // Convert fitted cubic segments into linked anchors
    const anchors = [];
    for (let i = 0; i <= allSegs.length; i++) {
      const prev = i > 0 ? allSegs[i - 1] : null;
      const next = i < allSegs.length ? allSegs[i] : null;
      const x = next ? next.bez[0] : prev.bez[6];
      const y = next ? next.bez[1] : prev.bez[7];
      const inX = prev ? prev.bez[4] : x;
      const inY = prev ? prev.bez[5] : y;
      const outX = next ? next.bez[2] : x;
      const outY = next ? next.bez[3] : y;
      const pressure = next ? next.p0 : prev.p3;
      const isCorner = (i === 0 || i === allSegs.length || cornerAtSegBoundary.has(i));
      anchors.push({ x, y, inX, inY, outX, outY, corner: isCorner, pressure, widthScale: 1.0, opacityScale: 1.0, d: 0 });
    }

    return createVectorStroke({
      brush: o.brush,
      color: o.color,
      seed: o.seed,
      closed: false,
      assignDabDistances: true,
      anchors
    });
  }

  // Deterministic canonical JSON serialization of a vector layer's strokes (OR7 / Page 17: fixed field order!)
  function serializeVectorData(strokes) {
    const canonical = {
      format: 1,
      strokes: (strokes || []).map(st => {
        const rec = {
          engineVersion: st.engineVersion,
          seed: st.seed >>> 0,
          closed: Boolean(st.closed),
          endD: st.endD !== undefined ? st.endD : 0
        };
        if (st.taperTotalD !== undefined) rec.taperTotalD = st.taperTotalD;
        rec.brush = {
          id: st.brush.id,
          label: st.brush.label,
          size: st.brush.size,
          opacity: st.brush.opacity,
          flow: st.brush.flow,
          hardness: st.brush.hardness,
          spacing: st.brush.spacing,
          minWidth: st.brush.minWidth,
          taper: st.brush.taper,
          tip: st.brush.tip,
          angleMode: st.brush.angleMode,
          angleDeg: st.brush.angleDeg,
          scatter: st.brush.scatter,
          texture: st.brush.texture,
          textureStrength: st.brush.textureStrength,
          textureScale: st.brush.textureScale,
          dynamics: (st.brush.dynamics || []).map(p => ({
            input: p.input,
            setting: p.setting,
            enabled: Boolean(p.enabled),
            curve: { low: p.curve.low, high: p.curve.high, bend: p.curve.bend }
          })),
          color: { r: st.brush.color.r, g: st.brush.color.g, b: st.brush.color.b }
        };
        rec.anchors = st.anchors.map(a => {
          const obj = {
            x: a.x, y: a.y,
            inX: a.inX, inY: a.inY,
            outX: a.outX, outY: a.outY,
            corner: Boolean(a.corner),
            pressure: a.pressure,
            widthScale: a.widthScale,
            opacityScale: a.opacityScale,
            d: a.d
          };
          if (a.inD !== undefined && a.inD !== null) obj.inD = a.inD;
          return obj;
        });
        return rec;
      })
    };
    return JSON.stringify(canonical);
  }

  function deserializeVectorData(jsonStr) {
    let parsed;
    try {
      parsed = JSON.parse(jsonStr);
    } catch (_) {
      throw new Error('Damaged vector layer data: invalid JSON.');
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.strokes)) {
      throw new Error('Damaged vector layer data: missing strokes array.');
    }
    let hasNewerEngine = false;
    const strokes = parsed.strokes.map(raw => {
      if ((raw.engineVersion || 1) > CURRENT_ENGINE_VERSION) hasNewerEngine = true;
      return createVectorStroke({
        engineVersion: raw.engineVersion !== undefined ? raw.engineVersion : 1,
        seed: raw.seed,
        closed: raw.closed,
        endD: raw.endD,
        taperTotalD: raw.taperTotalD,
        anchors: raw.anchors,
        brush: raw.brush,
        assignDabDistances: false
      });
    });
    return { format: parsed.format || 1, strokes, hasNewerEngine };
  }

  ns.vectorBezier = {
    CURRENT_ENGINE_VERSION,
    hashU32,
    dabRandom,
    lerp,
    evalCubicPoint,
    evalCubicDeriv,
    evalCubicDeriv2,
    cutCubic,
    buildSegmentArcLut,
    arcLengthToT,
    cubicArcLength,
    cubicTightBbox,
    cloneBrushForStroke,
    cloneAnchor,
    getStrokeSpacingPx,
    getSegmentCount,
    getSegmentDabRange,
    getSegmentCoords,
    evalStrokeAtS,
    strokeArcLength,
    assignInitialDabDistances,
    computeStrokeBboxes,
    invalidateStrokeGeometry,
    createVectorStroke,
    cloneVectorStroke,
    insertAnchorAtS,
    sliceStroke,
    fitPointsToStroke,
    serializeVectorData,
    deserializeVectorData
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.vectorBezier;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
