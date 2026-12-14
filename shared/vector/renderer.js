(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const P = ns.pressure;
  const D = ns.dynamics;
  const VB = ns.vectorBezier;

  const TILE_SIZE = 64;

  function clamp01(v) { return v <= 0 ? 0 : v >= 1 ? 1 : v; }

  // Reusable scratch mask buffer for tile-clipped vector stroke rendering (avoids per-stroke allocations!)
  let scratchMaskBuf = null;
  let scratchMaskCap = 0;

  function getScratchMask(size) {
    if (!scratchMaskBuf || scratchMaskCap < size) {
      scratchMaskBuf = new Float32Array(size);
      scratchMaskCap = size;
    } else {
      scratchMaskBuf.fill(0, 0, size);
    }
    return scratchMaskBuf;
  }

  function evalEndClipAlpha(clip, x, y) {
    const dx = x - clip.x;
    const dy = y - clip.y;
    let along = dx * clip.tx + dy * clip.ty;
    const lim = clip.maxAlong || 200;
    if (along > lim) along = lim;
    else if (along < -lim) along = -lim;
    const sdist = dx * clip.nx + dy * clip.ny - 0.5 * (clip.kappa || 0) * along * along;
    if (sdist <= -0.5) return 0;
    if (sdist >= 0.5) return 1;
    return sdist + 0.5;
  }

  // Stamp one round dab into a local Float32Array mask covering [rx0..rx1, ry0..ry1) — exact same math as CompositingDocument.stampMaskRound!
  function stampRoundLocal(mask, rx0, ry0, rw, rh, cx, cy, radius, hardness, dabAlpha, isFlow, texObj, texStr, texScale, clip1, clip2) {
    if (radius <= 0 || dabAlpha <= 0) return;
    const minX = Math.max(rx0, Math.floor(cx - radius - 1));
    const minY = Math.max(ry0, Math.floor(cy - radius - 1));
    const maxX = Math.min(rx0 + rw, Math.ceil(cx + radius + 1));
    const maxY = Math.min(ry0 + rh, Math.ceil(cy + radius + 1));
    if (maxX <= minX || maxY <= minY) return;

    const invR = 1 / radius;
    const h = clamp01(hardness);
    const hasTex = Boolean(texObj && texObj.lut && texStr > 0);
    const texLut = hasTex ? texObj.lut : null;
    const texBase = 1 - texStr;
    const texInvScale = hasTex && texScale > 0 ? (1 / texScale) : 1;
    const texMask = hasTex ? texObj.mask : 255;

    for (let py = minY; py < maxY; py++) {
      const pyc = py + 0.5;
      const dy = pyc - cy;
      const dy2 = dy * dy;
      const rowOff = (py - ry0) * rw;
      const texRow = hasTex ? ((Math.floor(py * texInvScale) & texMask) << 8) : 0;
      for (let px = minX; px < maxX; px++) {
        const pxc = px + 0.5;
        const dx = pxc - cx;
        const dist = Math.sqrt(dx * dx + dy2) * invR;
        if (dist >= 1) continue;
        let cov;
        if (h >= 0.999) {
          const edge = (1 - dist) * radius;
          cov = edge >= 1 ? 1 : (edge <= 0 ? 0 : edge);
        } else if (dist <= h) {
          cov = 1;
        } else {
          const u = (dist - h) / Math.max(1e-6, 1 - h);
          cov = 1 - u * u * (3 - 2 * u);
        }
        if (clip1) {
          const ca = evalEndClipAlpha(clip1, pxc, pyc);
          if (ca <= 0) continue;
          cov *= ca;
        }
        if (clip2) {
          const ca = evalEndClipAlpha(clip2, pxc, pyc);
          if (ca <= 0) continue;
          cov *= ca;
        }
        if (hasTex) {
          const tv = texLut[texRow | (Math.floor(px * texInvScale) & texMask)];
          cov *= (texBase + texStr * tv);
        }
        const c = cov * dabAlpha;
        if (c <= 0) continue;
        const idx = rowOff + (px - rx0);
        if (isFlow) mask[idx] = mask[idx] + c * (1 - mask[idx]);
        else if (c > mask[idx]) mask[idx] = c;
      }
    }
  }

  // Stamp one backward-sampled image tip dab into local Float32Array mask — exact same math as CompositingDocument.stampMaskTip!
  function stampTipLocal(mask, rx0, ry0, rw, rh, cx, cy, radius, angleRad, dabAlpha, tipObj, isFlow, texObj, texStr, texScale, clip1, clip2) {
    if (radius <= 0 || dabAlpha <= 0 || !tipObj || !tipObj.data) return;
    const cosA = Math.cos(angleRad || 0);
    const sinA = Math.sin(angleRad || 0);
    const invR = 1 / radius;
    const halfExt = radius * (Math.abs(cosA) + Math.abs(sinA)) + 1;
    const minX = Math.max(rx0, Math.floor(cx - halfExt));
    const minY = Math.max(ry0, Math.floor(cy - halfExt));
    const maxX = Math.min(rx0 + rw, Math.ceil(cx + halfExt));
    const maxY = Math.min(ry0 + rh, Math.ceil(cy + halfExt));
    if (maxX <= minX || maxY <= minY) return;

    const duDx = cosA * invR, dvDx = -sinA * invR;
    const duDy = sinA * invR, dvDy = cosA * invR;
    const tipSize = tipObj.size, sm1 = tipSize - 1, halfSm1 = sm1 * 0.5;
    const tipData = tipObj.data;
    const hasTex = Boolean(texObj && texObj.lut && texStr > 0);
    const texLut = hasTex ? texObj.lut : null;
    const texBase = 1 - texStr;
    const texInvScale = hasTex && texScale > 0 ? (1 / texScale) : 1;
    const texMask = hasTex ? texObj.mask : 255;

    for (let py = minY; py < maxY; py++) {
      const pyc = py + 0.5;
      const dy = pyc - cy;
      const dx0 = (minX + 0.5) - cx;
      let u = dx0 * duDx + dy * duDy;
      let v = dx0 * dvDx + dy * dvDy;
      const rowOff = (py - ry0) * rw;
      const texRow = hasTex ? ((Math.floor(py * texInvScale) & texMask) << 8) : 0;

      for (let px = minX; px < maxX; px++, u += duDx, v += dvDx) {
        if (u < -1 || u > 1 || v < -1 || v > 1) continue;
        const fx = (u + 1) * halfSm1;
        const fy = (v + 1) * halfSm1;
        const x0 = fx | 0, y0 = fy | 0;
        const x1 = x0 < sm1 ? x0 + 1 : sm1;
        const y1 = y0 < sm1 ? y0 + 1 : sm1;
        const tx = fx - x0, ty = fy - y0;
        const r0 = y0 * tipSize, r1 = y1 * tipSize;
        const top = tipData[r0 + x0] + (tipData[r0 + x1] - tipData[r0 + x0]) * tx;
        const bot = tipData[r1 + x0] + (tipData[r1 + x1] - tipData[r1 + x0]) * tx;
        let cov = top + (bot - top) * ty;
        if (cov <= 0) continue;
        if (clip1) {
          const ca = evalEndClipAlpha(clip1, px + 0.5, pyc);
          if (ca <= 0) continue;
          cov *= ca;
        }
        if (clip2) {
          const ca = evalEndClipAlpha(clip2, px + 0.5, pyc);
          if (ca <= 0) continue;
          cov *= ca;
        }
        if (hasTex) {
          const tv = texLut[texRow | (Math.floor(px * texInvScale) & texMask)];
          cov *= (texBase + texStr * tv);
        }
        const c = cov * dabAlpha;
        if (c <= 0) continue;
        const idx = rowOff + (px - rx0);
        if (isFlow) mask[idx] = mask[idx] + c * (1 - mask[idx]);
        else if (c > mask[idx]) mask[idx] = c;
      }
    }
  }

  // Deterministic diameter estimate at (pressure, widthScale, d) used to compute local dab spacing
  // matching the raster brush engine (spacing * currentDiam, clamped to >= minStep).
  function evalDeterministicDiam(cfg, pressure, widthScale, d, totalD) {
    const tf = P.computeTaperFactor(d, totalD, cfg.taper || 0, true);
    const inputState = D.buildInputState({ pressure, altitude: Math.PI * 0.5, azimuth: 0, twist: 0 }, 0, 0.5);
    const ev = D.evaluateDynamics({
      size: cfg.size,
      opacity: 1.0,
      flow: 1.0,
      strength: 0.7,
      angleRad: 0,
      scatter: 0
    }, cfg.dynamics, inputState, 0);
    let diam = ev.size * tf;
    if (ev.size > 0 && cfg.minWidth > 0) {
      const frac = Math.min(1, ev.size / Math.max(1e-6, cfg.size));
      diam = (cfg.minWidth + (cfg.size - cfg.minWidth) * frac) * tf;
    }
    diam *= (widthScale !== undefined ? widthScale : 1.0);
    return diam;
  }

  // Generate exact deterministic dabs for a vector stroke with local-diameter dyadic spacing:
  // - Base dabs sit at k * spBase (where spBase = max(0.75, size * spacing)).
  // - Where local diameter shrinks (low pressure, taper, or narrowed widthScale), dyadic midpoint
  //   levels L = 1..maxLevel activate strictly as a pure local function of d (localStep(d) < spBase / 2^(L-1)).
  //   This guarantees BOTH smooth raster-matched spacing (zero beading/scalloping) AND exact
  //   bit-for-bit cut-invariance (VS3) under arbitrary de Casteljau splits!
  function forEachStrokeDab(stroke, clipRect, callback) {
    const segCount = VB.getSegmentCount(stroke);
    if (segCount <= 0) return;
    const spBase = VB.getStrokeSpacingPx(stroke);
    const b = stroke.brush || {};
    const spacingFrac = b.spacing || 0.15;
    const minStep = b.id === 'airbrush' ? 1.0 : 0.5;
    const globalMaxLevel = spBase > minStep ? Math.min(7, Math.ceil(Math.log2(spBase / minStep))) : 0;
    const totalD = stroke.taperTotalD !== undefined ? stroke.taperTotalD : (stroke.endD || 0);
    const pad = ((b.size || 16) * 2 + (b.scatter || 0) + 4);
    if (!stroke._segBboxes) VB.computeStrokeBboxes(stroke);
    const segBboxes = stroke._segBboxes;

    for (let i = 0; i < segCount; i++) {
      if (clipRect) {
        const sb = segBboxes[i];
        if (sb.maxX + pad < clipRect.x || sb.minX - pad > clipRect.x + clipRect.w ||
            sb.maxY + pad < clipRect.y || sb.minY - pad > clipRect.y + clipRect.h) {
          continue;
        }
      }
      const sc = VB.getSegmentCoords(stroke, i);
      const dr = VB.getSegmentDabRange(stroke, i);
      const d0 = dr.d0, d1 = dr.d1;
      const dSpan = d1 - d0;

      // Lower bound on local spacing across segment [d0, d1] to determine finest dyadic grid needed here
      let segMaxLevel = 0;
      if (globalMaxLevel > 0) {
        const diam0 = evalDeterministicDiam(b, sc.a0.pressure, sc.a0.widthScale, d0, totalD);
        const diam1 = evalDeterministicDiam(b, sc.a1.pressure, sc.a1.widthScale, d1, totalD);
        const minDiam = Math.min(diam0, diam1);
        const minLocalStep = Math.max(minStep, spacingFrac * Math.max(0.5, minDiam));
        let testSp = spBase;
        while (segMaxLevel < globalMaxLevel && minLocalStep < testSp) {
          segMaxLevel++;
          testSp *= 0.5;
        }
      }

      const mult = 1 << segMaxLevel;
      const fineSp = spBase / mult;

      // Include j = ceil(d0 / fineSp) .. floor(d1 / fineSp), avoiding double-stamping exact anchor or cut boundaries!
      let jStart = Math.ceil((d0 - 1e-9) / fineSp);
      if ((i > 0 || d0 > 1e-7) && Math.abs(jStart * fineSp - d0) <= 1e-7) jStart++;
      let jEnd = Math.floor((d1 + 1e-9) / fineSp);
      if (stroke.closed && i === segCount - 1 && Math.abs(jEnd * fineSp - d1) <= 1e-7) jEnd--;

      // Degenerate single-tap stroke (segCount === 1 && dSpan < 0.05) -> ensure k=0 dab stamps once!
      if (segCount === 1 && dSpan < 0.05 && jEnd < jStart) {
        jStart = 0; jEnd = 0;
      }
      if (jEnd < jStart) continue;

      const lut = VB.buildSegmentArcLut(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y);

      for (let j = jStart; j <= jEnd; j++) {
        // Canonical dyadic level L and odd index oddJ (independent of segMaxLevel -> 100% cut-invariant!)
        let oddJ = j, tz = 0;
        if (oddJ === 0) {
          tz = segMaxLevel;
        } else {
          while (tz < segMaxLevel && (oddJ % 2) === 0) {
            oddJ /= 2;
            tz++;
          }
        }
        const L = segMaxLevel - tz;

        const dk = j * fineSp;
        const frac = dSpan > 1e-9 ? clamp01((dk - d0) / dSpan) : 0;
        const t = VB.arcLengthToT(lut, frac * lut.length);
        const pressure = VB.lerp(sc.a0.pressure, sc.a1.pressure, t);
        const widthScale = VB.lerp(sc.a0.widthScale, sc.a1.widthScale, t);

        let flowRatio = 1.0;
        if (globalMaxLevel > 0) {
          const detDiam = evalDeterministicDiam(b, pressure, widthScale, dk, totalD);
          const localStep = Math.max(minStep, spacingFrac * Math.max(0.5, detDiam));
          let activeLevel = 0;
          let curSp = spBase;
          while (activeLevel < globalMaxLevel && localStep < curSp) {
            activeLevel++;
            curSp *= 0.5;
          }
          if (L > activeLevel) continue;
          if (activeLevel > 0) {
            flowRatio = Math.min(1.0, curSp / Math.max(1e-6, localStep));
          }
        }

        const pt = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
        const dv = VB.evalCubicDeriv(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
        const dirRad = (Math.hypot(dv.x, dv.y) > 1e-9) ? Math.atan2(dv.y, dv.x) : 0;
        const opacityScale = VB.lerp(sc.a0.opacityScale, sc.a1.opacityScale, t);
        const dabKey = L === 0 ? oddJ : ((L * 268435456) + oddJ);
        const rnd = VB.dabRandom(stroke.seed, dabKey);
        callback({
          k: dabKey, d: dk, totalD,
          x: pt.x, y: pt.y,
          pressure, widthScale, opacityScale,
          flowRatio,
          strokeDirRad: dirRad,
          randVal: rnd.randVal,
          scatterSign: rnd.scatterSign
        });
      }
    }
  }

  // Render ONE vector stroke into a target premultiplied RGBA buffer clipped to rect { x, y, w, h }
  function renderStrokeIntoRegion(stroke, pixels, docW, docH, rect) {
    if (!stroke || (stroke.engineVersion || 1) > VB.CURRENT_ENGINE_VERSION) return;
    if (!stroke._bbox) VB.computeStrokeBboxes(stroke);
    const sb = stroke._bbox;
    const rx0 = Math.max(0, Math.max(rect.x, Math.floor(sb.minX)));
    const ry0 = Math.max(0, Math.max(rect.y, Math.floor(sb.minY)));
    const rx1 = Math.min(docW, Math.min(rect.x + rect.w, Math.ceil(sb.maxX)));
    const ry1 = Math.min(docH, Math.min(rect.y + rect.h, Math.ceil(sb.maxY)));
    if (rx1 <= rx0 || ry1 <= ry0) return;

    const rw = rx1 - rx0, rh = ry1 - ry0;
    const mask = getScratchMask(rw * rh);
    const cfg = stroke.brush;
    const isFlow = cfg.id === 'airbrush' || (cfg.flow !== undefined && cfg.flow < 0.999);
    const tipObj = D.getTip(cfg.tip || 'round');
    const texObj = D.getTexture(cfg.texture || 'none');
    const texStr = cfg.textureStrength || 0;
    const texScale = cfg.textureScale > 0 ? cfg.textureScale : 1.0;
    const baseAngleRad = ((cfg.angleDeg || 0) * Math.PI) / 180;
    const baseFlow = cfg.id === 'airbrush' ? (cfg.flow !== undefined ? cfg.flow : 0.04) : (cfg.flow !== undefined ? cfg.flow : 1.0);
    const clip = { x: rx0, y: ry0, w: rw, h: rh };
    const startClip = (!stroke.closed && stroke.startClip) ? stroke.startClip : null;
    const endClip = (!stroke.closed && stroke.endClip) ? stroke.endClip : null;
    const dStart = (stroke.anchors && stroke.anchors.length > 0) ? (stroke.anchors[0].d || 0) : 0;
    const dEnd = (stroke.anchors && stroke.anchors.length > 0) ? (stroke.anchors[stroke.anchors.length - 1].d || 0) : 0;

    forEachStrokeDab(stroke, clip, dab => {
      const tf = P.computeTaperFactor(dab.d, dab.totalD, cfg.taper || 0, true);
      const inputState = D.buildInputState({ pressure: dab.pressure, altitude: Math.PI * 0.5, azimuth: 0, twist: 0 }, 0, dab.randVal);
      const ev = D.evaluateDynamics({
        size: cfg.size,
        opacity: 1.0,
        flow: baseFlow,
        strength: 0.7,
        angleRad: baseAngleRad,
        scatter: cfg.scatter || 0
      }, cfg.dynamics, inputState, dab.scatterSign);

      let diam = ev.size * tf;
      if (ev.size > 0 && cfg.minWidth > 0) {
        const frac = Math.min(1, ev.size / Math.max(1e-6, cfg.size));
        diam = (cfg.minWidth + (cfg.size - cfg.minWidth) * frac) * tf;
      }
      diam *= (dab.widthScale !== undefined ? dab.widthScale : 1.0);
      if (!(diam > 0)) return;

      let effFlow = ev.flow;
      if (isFlow && dab.flowRatio !== undefined && dab.flowRatio < 0.999 && effFlow > 0 && effFlow < 1) {
        effFlow = 1 - Math.pow(1 - effFlow, dab.flowRatio);
      }
      const dabAlpha = clamp01(ev.opacity * effFlow * (dab.opacityScale !== undefined ? dab.opacityScale : 1.0));
      if (!(dabAlpha > 0)) return;

      const perpX = -Math.sin(dab.strokeDirRad);
      const perpY = Math.cos(dab.strokeDirRad);
      const bx = dab.x + perpX * ev.scatterPx;
      const by = dab.y + perpY * ev.scatterPx;
      const r = diam * 0.5;
      const halfSpan = Math.max(0, (dEnd - dStart) * 0.48);
      const c1 = (startClip && (dab.d - dStart) <= Math.min(halfSpan, Math.max(startClip.range, r * 1.6 + 6))) ? startClip : null;
      const c2 = (endClip && (dEnd - dab.d) <= Math.min(halfSpan, Math.max(endClip.range, r * 1.6 + 6))) ? endClip : null;

      if (tipObj.id === 'round') {
        stampRoundLocal(mask, rx0, ry0, rw, rh, bx, by, r, cfg.hardness !== undefined ? cfg.hardness : 1.0, dabAlpha, isFlow, texObj, texStr, texScale, c1, c2);
      } else {
        const ang = D.resolveTipAngle(cfg.angleMode || 'fixed', ev.angleRad, dab.strokeDirRad, 0);
        stampTipLocal(mask, rx0, ry0, rw, rh, bx, by, r, ang, dabAlpha, tipObj, isFlow, texObj, texStr, texScale, c1, c2);
      }
    });

    // Composite stroke mask onto layer pixels in premultiplied RGBA (identical to CompositingDocument.commitStroke!)
    const strokeOp = clamp01(cfg.opacity !== undefined ? cfg.opacity : 1.0);
    const sr255 = (cfg.color ? cfg.color.r : 0) * 255;
    const sg255 = (cfg.color ? cfg.color.g : 0) * 255;
    const sb255 = (cfg.color ? cfg.color.b : 0) * 255;

    for (let y = 0; y < rh; y++) {
      let mOff = y * rw;
      let pOff = ((ry0 + y) * docW + rx0) * 4;
      for (let x = 0; x < rw; x++, mOff++, pOff += 4) {
        const cov = mask[mOff];
        if (cov === 0) continue;
        const sa = cov * strokeOp;
        if (sa <= 0) continue;
        const inv = 1 - sa;
        pixels[pOff]     = Math.round(sr255 * sa + pixels[pOff] * inv);
        pixels[pOff + 1] = Math.round(sg255 * sa + pixels[pOff + 1] * inv);
        pixels[pOff + 2] = Math.round(sb255 * sa + pixels[pOff + 2] * inv);
        pixels[pOff + 3] = Math.round(255 * sa + pixels[pOff + 3] * inv);
      }
    }
  }

  // Clear and re-render ONLY the dirty rect (aligned to 64x64 tiles) of a vector layer, drawing intersecting strokes in order!
  function rerenderVectorLayerRegion(layer, dirtyRect, doc) {
    if (!layer || !layer.isVector || layer.newerEngineLocked) return null;
    const w = layer.width, h = layer.height;
    if (!dirtyRect) return null;

    const tx0 = Math.max(0, Math.floor(dirtyRect.x / TILE_SIZE));
    const ty0 = Math.max(0, Math.floor(dirtyRect.y / TILE_SIZE));
    const tx1 = Math.min(Math.ceil(w / TILE_SIZE) - 1, Math.floor((dirtyRect.x + dirtyRect.w - 1) / TILE_SIZE));
    const ty1 = Math.min(Math.ceil(h / TILE_SIZE) - 1, Math.floor((dirtyRect.y + dirtyRect.h - 1) / TILE_SIZE));
    if (tx1 < tx0 || ty1 < ty0) return null;

    const rx = tx0 * TILE_SIZE;
    const ry = ty0 * TILE_SIZE;
    const rw = Math.min(w - rx, (tx1 - tx0 + 1) * TILE_SIZE);
    const rh = Math.min(h - ry, (ty1 - ty0 + 1) * TILE_SIZE);
    const region = { x: rx, y: ry, w: rw, h: rh };

    // 1. Clear pixels in region
    const px = layer.pixels;
    const rowBytes = rw * 4;
    for (let y = ry; y < ry + rh; y++) {
      const off = (y * w + rx) * 4;
      px.fill(0, off, off + rowBytes);
    }

    // 2. Re-draw every stroke whose bbox intersects region, strictly in order!
    const strokes = layer.strokes || [];
    for (let i = 0; i < strokes.length; i++) {
      const st = strokes[i];
      if (!st._bbox) VB.computeStrokeBboxes(st);
      const b = st._bbox;
      if (b.maxX < rx || b.minX > rx + rw || b.maxY < ry || b.minY > ry + rh) continue;
      renderStrokeIntoRegion(st, px, w, h, region);
    }

    layer.pixelRev = (layer.pixelRev || 0) + 1;
    if (doc) {
      doc.invalidateCache();
      doc.markDirty(region);
    }
    return region;
  }

  function rerenderVectorLayerFull(layer, doc) {
    return rerenderVectorLayerRegion(layer, { x: 0, y: 0, w: layer.width, h: layer.height }, doc);
  }

  function bboxToRect(b) {
    if (!b || !Number.isFinite(b.minX)) return null;
    const x = Math.floor(b.minX), y = Math.floor(b.minY);
    const w = Math.ceil(b.maxX) - x + 1, h = Math.ceil(b.maxY) - y + 1;
    return (w > 0 && h > 0) ? { x, y, w, h } : null;
  }

  function unionBboxes(a, b) {
    if (!a) return b ? Object.assign({}, b) : null;
    if (!b) return Object.assign({}, a);
    return {
      minX: Math.min(a.minX, b.minX),
      minY: Math.min(a.minY, b.minY),
      maxX: Math.max(a.maxX, b.maxX),
      maxY: Math.max(a.maxY, b.maxY)
    };
  }

  // ==================== PATH DISPLAY OVERLAY (SCREEN-RES, VIEWPORT-CULLED, PATH2D CACHED) ====================
  function getStrokePath2D(stroke) {
    if (stroke._path2d) return stroke._path2d;
    if (typeof Path2D !== 'function') return null;
    const p = new Path2D();
    const anchors = stroke.anchors;
    if (!anchors || anchors.length < 2) return p;
    p.moveTo(anchors[0].x, anchors[0].y);
    const segCount = VB.getSegmentCount(stroke);
    for (let i = 0; i < segCount; i++) {
      const sc = VB.getSegmentCoords(stroke, i);
      p.bezierCurveTo(sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y);
    }
    stroke._path2d = p;
    return p;
  }

  function getViewDocBounds(view, viewW, viewH) {
    const c0 = view.viewToDoc(0, 0);
    const c1 = view.viewToDoc(viewW, 0);
    const c2 = view.viewToDoc(viewW, viewH);
    const c3 = view.viewToDoc(0, viewH);
    return {
      minX: Math.min(c0.x, c1.x, c2.x, c3.x),
      minY: Math.min(c0.y, c1.y, c2.y, c3.y),
      maxX: Math.max(c0.x, c1.x, c2.x, c3.x),
      maxY: Math.max(c0.y, c1.y, c2.y, c3.y)
    };
  }

  // Draw crisp 1-CSS-px vector centre lines (+ anchor squares once >= 12 CSS px apart or forceAnchors) on overlayCanvas!
  function drawVectorPathsOverlay(ctx, view, vectorLayers, opts) {
    if (!ctx || !view || !vectorLayers || vectorLayers.length === 0) return { strokesDrawn: 0, anchorsShown: false };
    const o = opts || {};
    const dpr = o.dpr || (typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1);
    const color = o.color || '#ff5a1f';
    const forceAnchors = Boolean(o.forceAnchors);
    const selectedIds = o.selectedStrokeIds || null;
    const canvasW = ctx.canvas.width, canvasH = ctx.canvas.height;
    const vBounds = getViewDocBounds(view, canvasW, canvasH);
    const m = view.getMatrix();

    // Collect visible in-view strokes + compute average screen distance between adjacent anchors
    const visibleStrokes = [];
    let gapSumScreen = 0, gapCount = 0;

    for (let li = 0; li < vectorLayers.length; li++) {
      const lay = vectorLayers[li];
      const strokes = (o.overrideStrokesMap && o.overrideStrokesMap.get(lay.id)) || lay.strokes || [];
      for (let i = 0; i < strokes.length; i++) {
        const st = strokes[i];
        if (!st._curveBbox) VB.computeStrokeBboxes(st);
        const cb = st._curveBbox;
        if (cb.maxX < vBounds.minX || cb.minX > vBounds.maxX || cb.maxY < vBounds.minY || cb.minY > vBounds.maxY) {
          continue;
        }
        visibleStrokes.push(st);
        if (!forceAnchors && gapCount < 200) {
          const anch = st.anchors;
          for (let a = 0; a < anch.length - 1; a++) {
            const p0 = view.docToView(anch[a].x, anch[a].y);
            const p1 = view.docToView(anch[a + 1].x, anch[a + 1].y);
            gapSumScreen += Math.hypot(p1.x - p0.x, p1.y - p0.y) / dpr; // CSS px!
            gapCount++;
          }
        }
      }
    }

    if (visibleStrokes.length === 0) return { strokesDrawn: 0, anchorsShown: false };

    // 1. Draw smooth centre-line paths using view transform & 1 CSS px width!
    ctx.save();
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    ctx.strokeStyle = color;
    ctx.lineWidth = dpr / Math.max(1e-4, view.zoom);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < visibleStrokes.length; i++) {
      const st = visibleStrokes[i];
      const p2d = getStrokePath2D(st);
      if (p2d) {
        if (selectedIds && selectedIds.has(st.id)) {
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = (2 * dpr) / Math.max(1e-4, view.zoom);
          ctx.stroke(p2d);
          ctx.restore();
        } else {
          ctx.stroke(p2d);
        }
      }
    }
    ctx.restore();

    // 2. Draw anchor squares (5 CSS px; hollow for corners, filled for smooth) when zoomed in enough (>= 12 CSS px avg gap) or forced!
    const avgCssGap = gapCount > 0 ? (gapSumScreen / gapCount) : 999;
    const showAnchors = forceAnchors || (avgCssGap >= 12);
    if (showAnchors) {
      const half = 2.5 * dpr;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.lineWidth = Math.max(1, dpr);
      for (let i = 0; i < visibleStrokes.length; i++) {
        const st = visibleStrokes[i];
        const isSel = Boolean(selectedIds && selectedIds.has(st.id));
        const anch = st.anchors;
        for (let a = 0; a < anch.length; a++) {
          const pt = view.docToView(anch[a].x, anch[a].y);
          if (pt.x < -10 || pt.y < -10 || pt.x > canvasW + 10 || pt.y > canvasH + 10) continue;
          ctx.strokeStyle = isSel ? '#38bdf8' : color;
          ctx.fillStyle = anch[a].corner ? '#14171d' : (isSel ? '#38bdf8' : color);
          ctx.fillRect(pt.x - half, pt.y - half, half * 2, half * 2);
          ctx.strokeRect(pt.x - half, pt.y - half, half * 2, half * 2);
        }
      }
      ctx.restore();
    }

    return { strokesDrawn: visibleStrokes.length, anchorsShown: showAnchors, avgCssGap };
  }

  ns.vectorRenderer = {
    TILE_SIZE,
    forEachStrokeDab,
    renderStrokeIntoRegion,
    rerenderVectorLayerRegion,
    rerenderVectorLayerFull,
    bboxToRect,
    unionBboxes,
    getStrokePath2D,
    drawVectorPathsOverlay
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.vectorRenderer;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
