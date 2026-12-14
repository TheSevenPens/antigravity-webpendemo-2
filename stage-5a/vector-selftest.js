(function (global) {
  'use strict';

  function runVectorSelfTest() {
    const VB = global.PenKernel.vectorBezier;
    const VR = global.PenKernel.vectorRenderer;
    const C = global.PenKernel.compositing;

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail: String(detail || '') });
    }

    function maxPixelDiff(a, b) {
      let maxD = 0, diffPx = 0;
      for (let i = 0; i < a.length; i += 4) {
        const dr = Math.abs(a[i] - b[i]);
        const dg = Math.abs(a[i + 1] - b[i + 1]);
        const db = Math.abs(a[i + 2] - b[i + 2]);
        const da = Math.abs(a[i + 3] - b[i + 3]);
        const m = Math.max(dr, dg, db, da);
        if (m > 0) diffPx++;
        if (m > maxD) maxD = m;
      }
      return { maxDiff: maxD, diffPixels: diffPx };
    }

    function countNonZeroAlpha(px) {
      let n = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] > 0) n++;
      return n;
    }

    // Distance & pressure error from a sample point (x, y, pressure) to a fitted vector stroke
    function nearestOnStroke(stroke, x, y) {
      const segCount = VB.getSegmentCount(stroke);
      let bestDist = Infinity, bestS = 0, bestPressure = 0;
      const steps = 40;
      for (let i = 0; i < segCount; i++) {
        const sc = VB.getSegmentCoords(stroke, i);
        let segBestT = 0, segBestD = Infinity;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const p = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
          const d = Math.hypot(p.x - x, p.y - y);
          if (d < segBestD) { segBestD = d; segBestT = t; }
        }
        // Refine t locally by golden-section / Newton narrowing
        let lo = Math.max(0, segBestT - 1 / steps), hi = Math.min(1, segBestT + 1 / steps);
        for (let iter = 0; iter < 16; iter++) {
          const m1 = lo + (hi - lo) / 3;
          const m2 = hi - (hi - lo) / 3;
          const p1 = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, m1);
          const p2 = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, m2);
          if (Math.hypot(p1.x - x, p1.y - y) < Math.hypot(p2.x - x, p2.y - y)) hi = m2;
          else lo = m1;
        }
        const t = 0.5 * (lo + hi);
        const p = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, t);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestDist) {
          bestDist = d;
          bestS = i + t;
          bestPressure = VB.lerp(sc.a0.pressure, sc.a1.pressure, t);
        }
      }
      return { dist: bestDist, s: bestS, pressure: bestPressure };
    }

    function evaluateFitErrors(stroke, rawPts) {
      let maxPosErr = 0, maxPresErr = 0;
      for (let i = 0; i < rawPts.length; i++) {
        const pt = rawPts[i];
        const hit = nearestOnStroke(stroke, pt.x, pt.y);
        if (hit.dist > maxPosErr) maxPosErr = hit.dist;
        const pe = Math.abs(hit.pressure - pt.pressure);
        if (pe > maxPresErr) maxPresErr = pe;
      }
      // Find sharpest corner near (300, 200)
      let hasCornerNear300 = false, cornerAngleDeg = 0;
      for (let i = 1; i < stroke.anchors.length - 1; i++) {
        const a = stroke.anchors[i];
        if (Math.hypot(a.x - 300, a.y - 200) < 2.0) {
          const scPrev = VB.getSegmentCoords(stroke, i - 1);
          const scNext = VB.getSegmentCoords(stroke, i);
          const dIn = VB.evalCubicDeriv(scPrev.p0x, scPrev.p0y, scPrev.p1x, scPrev.p1y, scPrev.p2x, scPrev.p2y, scPrev.p3x, scPrev.p3y, 1);
          const dOut = VB.evalCubicDeriv(scNext.p0x, scNext.p0y, scNext.p1x, scNext.p1y, scNext.p2x, scNext.p2y, scNext.p3x, scNext.p3y, 0);
          const l1 = Math.hypot(dIn.x, dIn.y), l2 = Math.hypot(dOut.x, dOut.y);
          if (l1 > 1e-6 && l2 > 1e-6) {
            const cosA = Math.max(-1, Math.min(1, (dIn.x * dOut.x + dIn.y * dOut.y) / (l1 * l2)));
            cornerAngleDeg = Math.acos(cosA) * 180 / Math.PI;
          }
          if (a.corner && cornerAngleDeg > 70) hasCornerNear300 = true;
        }
      }
      return { maxPosErr, maxPresErr, hasCornerNear300, cornerAngleDeg, anchorCount: stroke.anchors.length };
    }

    const baseBrush = {
      id: 'round', label: 'Round', size: 12, opacity: 1.0, flow: 1.0,
      hardness: 1.0, spacing: 0.25, minWidth: 1, taper: 0, tip: 'round',
      angleMode: 'fixed', angleDeg: 0, scatter: 0,
      texture: 'none', textureStrength: 0, textureScale: 1,
      dynamics: [{ input: 'pressure', setting: 'size', enabled: true, curve: { low: 0.15, high: 1.0, bend: 0 } }],
      color: { r: 0.1, g: 0.1, b: 0.12 }
    };

    const scatteredBrush = {
      id: 'scattered', label: 'Scattered', size: 10, opacity: 1.0, flow: 1.0,
      hardness: 1.0, spacing: 1.4, minWidth: 2, taper: 0, tip: 'round',
      angleMode: 'fixed', angleDeg: 0, scatter: 22,
      texture: 'paper', textureStrength: 0.65, textureScale: 1.0,
      dynamics: [
        { input: 'pressure', setting: 'size', enabled: true, curve: { low: 0.3, high: 1.0, bend: 0 } },
        { input: 'random', setting: 'scatter', enabled: true, curve: { low: 0.0, high: 1.0, bend: 0 } }
      ],
      color: { r: 0.08, g: 0.15, b: 0.35 }
    };

    // ==================== VS1: 181-point fit (half-circle + 90 deg corner + straight run with pressure hump) ====================
    {
      const rawPts = [];
      // 91 points along half-circle radius 100 centered at (200, 200): angle pi -> 0
      for (let i = 0; i <= 90; i++) {
        const ang = Math.PI * (1 - i / 90);
        rawPts.push({
          x: 200 + 100 * Math.cos(ang),
          y: 200 - 100 * Math.sin(ang),
          pressure: 0.4 + 0.3 * (i / 90)
        });
      }
      // 90 points straight right from (300, 200) -> (520, 200) — true 90-degree sharp corner from vertical circle tangent!
      // Includes a sharp pressure hump in the middle of the straight run!
      for (let i = 1; i <= 90; i++) {
        const u = i / 90;
        const hump = 0.3 + 0.65 * Math.sin(Math.PI * u);
        rawPts.push({
          x: 300 + 220 * u,
          y: 200,
          pressure: hump
        });
      }
      const fitted = VB.fitPointsToStroke(rawPts, { posTol: 0.5, pressureTol: 0.05, cornerAngleDeg: 70, brush: baseBrush, seed: 101 });
      const evalGood = evaluateFitErrors(fitted, rawPts);

      // Fault proof 1: Disable corner detection -> corner should NOT be sharp!
      const faultNoCorner = VB.fitPointsToStroke(rawPts, { posTol: 0.5, pressureTol: 0.05, cornerAngleDeg: 179, brush: baseBrush, seed: 101 });
      const evalFaultCorner = evaluateFitErrors(faultNoCorner, rawPts);

      // Fault proof 2: Ignore pressure tolerance -> pressure hump on straight run should be lost!
      const faultNoPres = VB.fitPointsToStroke(rawPts, { posTol: 0.5, pressureTol: 5.0, cornerAngleDeg: 70, brush: baseBrush, seed: 101 });
      const evalFaultPres = evaluateFitErrors(faultNoPres, rawPts);

      const pass = rawPts.length === 181
        && evalGood.anchorCount <= 16
        && evalGood.maxPosErr <= 0.5
        && evalGood.maxPresErr <= 0.05
        && evalGood.hasCornerNear300
        && !evalFaultCorner.hasCornerNear300
        && evalFaultPres.maxPresErr > 0.25;

      check('VS1', '181-point fit within 0.5 px & 0.05 pressure, sharp corner kept (+ fault proofs)', pass,
        `pts=${rawPts.length}, anchors=${evalGood.anchorCount}, maxPos=${evalGood.maxPosErr.toFixed(3)}px, maxPres=${evalGood.maxPresErr.toFixed(4)}, corner=${evalGood.cornerAngleDeg.toFixed(1)}deg | faultNoCorner=${evalFaultCorner.hasCornerNear300}, faultNoPresErr=${evalFaultPres.maxPresErr.toFixed(3)}`);
    }

    // ==================== VS2: Exact de Casteljau cut keeps curve & pressure ====================
    {
      const stroke = VB.createVectorStroke({
        brush: baseBrush, seed: 202, closed: false, assignDabDistances: true,
        anchors: [
          { x: 40, y: 120, inX: 40, inY: 120, outX: 90, outY: 20, corner: true, pressure: 0.2 },
          { x: 200, y: 110, inX: 140, inY: 210, outX: 260, outY: 10, corner: false, pressure: 0.85 },
          { x: 360, y: 140, inX: 310, inY: 200, outX: 360, outY: 140, corner: true, pressure: 0.45 }
        ]
      });
      const cutS = 1.37;
      const left = VB.sliceStroke(stroke, 0, cutS);
      const right = VB.sliceStroke(stroke, cutS, 2);
      const inserted = VB.insertAnchorAtS(stroke, cutS);

      let maxPosDiff = 0, maxPresDiff = 0;
      // Check left piece maps exactly to [0, cutS] of original
      const segsL = VB.getSegmentCount(left);
      for (let i = 0; i <= 50; i++) {
        const sL = (i / 50) * segsL;
        const pL = VB.evalStrokeAtS(left, sL);
        const origS = sL < 1 ? sL : (1 + (sL - 1) * (cutS - 1));
        const pO = VB.evalStrokeAtS(stroke, origS);
        maxPosDiff = Math.max(maxPosDiff, Math.hypot(pL.x - pO.x, pL.y - pO.y));
        maxPresDiff = Math.max(maxPresDiff, Math.abs(pL.pressure - pO.pressure));
      }
      // Check right piece maps exactly to [cutS, 2] of original
      const segsR = VB.getSegmentCount(right);
      for (let i = 0; i <= 50; i++) {
        const u = i / 50;
        const pR = VB.evalStrokeAtS(right, u * segsR);
        const pO = VB.evalStrokeAtS(stroke, cutS + u * (2 - cutS));
        maxPosDiff = Math.max(maxPosDiff, Math.hypot(pR.x - pO.x, pR.y - pO.y));
        maxPresDiff = Math.max(maxPresDiff, Math.abs(pR.pressure - pO.pressure));
      }
      // Check midpoint join matches exactly
      const joinL = left.anchors[left.anchors.length - 1];
      const joinR = right.anchors[0];
      const joinGap = Math.hypot(joinL.x - joinR.x, joinL.y - joinR.y);
      const joinPresGap = Math.abs(joinL.pressure - joinR.pressure);

      // Fault proof: perturb handle on right piece -> must detect shift > 0.1 px
      const broken = VB.cloneVectorStroke(right);
      broken.anchors[0].outY += 2.0;
      const pBad = VB.evalStrokeAtS(broken, 0.5);
      const pRef = VB.evalStrokeAtS(stroke, cutS + 0.5 * (2 - cutS));
      const faultErr = Math.hypot(pBad.x - pRef.x, pBad.y - pRef.y);

      const pass = maxPosDiff < 1e-6 && maxPresDiff < 1e-6 && joinGap < 1e-9 && joinPresGap < 1e-9
        && inserted.anchors.length === stroke.anchors.length + 1
        && faultErr > 0.5;

      check('VS2', 'Exact de Casteljau cut keeps curve & pressure to < 1e-6 (+ fault proof)', pass,
        `maxPosDiff=${maxPosDiff.toExponential(2)}px, maxPresDiff=${maxPresDiff.toExponential(2)}, joinGap=${joinGap.toExponential(1)}, faultErr=${faultErr.toFixed(3)}px`);
    }

    // ==================== VS3: Scattered textured stroke cut into 3 draws identically (no shimmer!) ====================
    {
      const W = 440, H = 220;
      const stroke = VB.createVectorStroke({
        brush: scatteredBrush, seed: 777123, closed: false, assignDabDistances: true,
        anchors: [
          { x: 40, y: 110, inX: 40, inY: 110, outX: 110, outY: 30, corner: true, pressure: 0.6 },
          { x: 220, y: 110, inX: 160, inY: 185, outX: 280, outY: 35, corner: false, pressure: 0.9 },
          { x: 400, y: 110, inX: 340, inY: 190, outX: 400, outY: 110, corner: true, pressure: 0.5 }
        ]
      });

      const p1 = VB.sliceStroke(stroke, 0, 0.63);
      const p2 = VB.sliceStroke(stroke, 0.63, 1.42);
      const p3 = VB.sliceStroke(stroke, 1.42, 2.0);

      // 1. Compare exact dab sequences
      const dabsOrig = [], dabsCut = [];
      VR.forEachStrokeDab(stroke, null, d => dabsOrig.push(d));
      for (const piece of [p1, p2, p3]) VR.forEachStrokeDab(piece, null, d => dabsCut.push(d));
      let maxDabPosDiff = 0, dabCountMatch = (dabsOrig.length === dabsCut.length);
      let hashMatch = true;
      for (let i = 0; i < Math.min(dabsOrig.length, dabsCut.length); i++) {
        const a = dabsOrig[i], b = dabsCut[i];
        if (a.k !== b.k || a.randVal !== b.randVal || a.scatterSign !== b.scatterSign) hashMatch = false;
        maxDabPosDiff = Math.max(maxDabPosDiff, Math.hypot(a.x - b.x, a.y - b.y));
      }

      // 2. Compare rendered pixels!
      const layOrig = C.createVectorLayerNode(W, H, 'Orig');
      layOrig.strokes = [stroke];
      VR.rerenderVectorLayerFull(layOrig);

      const layCut = C.createVectorLayerNode(W, H, 'Cut3');
      layCut.strokes = [p1, p2, p3];
      VR.rerenderVectorLayerFull(layCut);
      const diffGood = maxPixelDiff(layOrig.pixels, layCut.pixels);

      // Fault proof: recompute dab distances from 0 on each piece (what a naive implementation does -> shimmers!)
      const badPieces = [VB.cloneVectorStroke(p1), VB.cloneVectorStroke(p2), VB.cloneVectorStroke(p3)];
      for (const bp of badPieces) VB.assignInitialDabDistances(bp);
      const layBad = C.createVectorLayerNode(W, H, 'BadCut');
      layBad.strokes = badPieces;
      VR.rerenderVectorLayerFull(layBad);
      const diffFault = maxPixelDiff(layOrig.pixels, layBad.pixels);

      const pass = dabCountMatch && hashMatch && maxDabPosDiff < 0.05 && diffGood.maxDiff === 0
        && diffFault.diffPixels > 100 && diffFault.maxDiff > 100;

      check('VS3', 'Scattered textured stroke cut into 3 draws identically, 0/255 diff (+ fault proof)', pass,
        `dabs=${dabsOrig.length}/${dabsCut.length}, hashMatch=${hashMatch}, maxDabShift=${maxDabPosDiff.toFixed(5)}px, cutPixelDiff=${diffGood.maxDiff}/255 (${diffGood.diffPixels}px) | faultReassignDiff=${diffFault.maxDiff}/255 (${diffFault.diffPixels}px)`);
    }

    // ==================== VS4: Moving 1 anchor changes pixels ONLY around its 2 segments ====================
    {
      const W = 680, H = 260;
      const stroke = VB.createVectorStroke({
        brush: scatteredBrush, seed: 4444, closed: false, assignDabDistances: true,
        anchors: [
          { x: 40,  y: 130, inX: 40,  inY: 130, outX: 80,  outY: 130, corner: true,  pressure: 0.7 },
          { x: 160, y: 130, inX: 120, inY: 130, outX: 200, outY: 130, corner: false, pressure: 0.8 },
          { x: 280, y: 130, inX: 240, inY: 130, outX: 320, outY: 130, corner: false, pressure: 0.85 },
          { x: 400, y: 130, inX: 360, inY: 130, outX: 440, outY: 130, corner: false, pressure: 0.8 },
          { x: 520, y: 130, inX: 480, inY: 130, outX: 560, outY: 130, corner: false, pressure: 0.75 },
          { x: 640, y: 130, inX: 600, inY: 130, outX: 640, outY: 130, corner: true,  pressure: 0.65 }
        ]
      });

      const layBefore = C.createVectorLayerNode(W, H, 'Before');
      layBefore.strokes = [stroke];
      VR.rerenderVectorLayerFull(layBefore);

      // Move anchor 2 (segments 1 and 2 are adjacent; segments 0, 3, 4 are untouched!)
      const edited = VB.cloneVectorStroke(stroke);
      const dx = 18, dy = -34;
      edited.anchors[2].x += dx; edited.anchors[2].y += dy;
      edited.anchors[2].inX += dx; edited.anchors[2].inY += dy;
      edited.anchors[2].outX += dx; edited.anchors[2].outY += dy;
      VB.computeStrokeBboxes(edited); // DO NOT reassign dab distances!

      // Compute allowed changed region = union of old & new seg 1 and seg 2 bboxes + brush pad
      const pad = Math.ceil(scatteredBrush.size * 2 + scatteredBrush.scatter + 4);
      let allowed = null;
      for (const s of [stroke, edited]) {
        for (const segIdx of [1, 2]) {
          const sb = s._segBboxes[segIdx];
          allowed = VR.unionBboxes(allowed, {
            minX: sb.minX - pad, minY: sb.minY - pad,
            maxX: sb.maxX + pad, maxY: sb.maxY + pad
          });
        }
      }

      const layAfter = C.createVectorLayerNode(W, H, 'After');
      layAfter.strokes = [edited];
      VR.rerenderVectorLayerFull(layAfter);

      let insideChanged = 0, outsideChanged = 0, maxOutsideDiff = 0;
      const a = layBefore.pixels, b = layAfter.pixels;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4;
          const m = Math.max(Math.abs(a[o] - b[o]), Math.abs(a[o + 1] - b[o + 1]), Math.abs(a[o + 2] - b[o + 2]), Math.abs(a[o + 3] - b[o + 3]));
          if (m === 0) continue;
          const inAllowed = (x >= Math.floor(allowed.minX) && x <= Math.ceil(allowed.maxX) && y >= Math.floor(allowed.minY) && y <= Math.ceil(allowed.maxY));
          if (inAllowed) insideChanged++;
          else { outsideChanged++; if (m > maxOutsideDiff) maxOutsideDiff = m; }
        }
      }

      // Fault proof: re-measuring dab distances from start slides segments 3 & 4 -> changes pixels outside allowed!
      const faultStroke = VB.cloneVectorStroke(edited);
      VB.assignInitialDabDistances(faultStroke);
      const layFault = C.createVectorLayerNode(W, H, 'Fault');
      layFault.strokes = [faultStroke];
      VR.rerenderVectorLayerFull(layFault);
      let faultOutsideChanged = 0;
      const f = layFault.pixels;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (x >= Math.floor(allowed.minX) && x <= Math.ceil(allowed.maxX) && y >= Math.floor(allowed.minY) && y <= Math.ceil(allowed.maxY)) continue;
          const o = (y * W + x) * 4;
          if (a[o] !== f[o] || a[o + 1] !== f[o + 1] || a[o + 2] !== f[o + 2] || a[o + 3] !== f[o + 3]) faultOutsideChanged++;
        }
      }

      const pass = insideChanged > 100 && outsideChanged === 0 && faultOutsideChanged > 100;
      check('VS4', 'Moving 1 anchor changes pixels ONLY around its 2 segments (+ fault proof)', pass,
        `insideChanged=${insideChanged}px, outsideChanged=${outsideChanged}px (maxDiff=${maxOutsideDiff}) | faultReassignOutside=${faultOutsideChanged}px`);
    }

    // ==================== VS5: Determinism, save/reload, seed controls scatter, newer engine refused & locked ====================
    {
      const W = 320, H = 180;
      const strokeA = VB.createVectorStroke({
        brush: scatteredBrush, seed: 424242, closed: false, assignDabDistances: true,
        anchors: [
          { x: 30, y: 90, inX: 30, inY: 90, outX: 120, outY: 30, corner: true, pressure: 0.7 },
          { x: 290, y: 90, inX: 200, inY: 150, outX: 290, outY: 90, corner: true, pressure: 0.7 }
        ]
      });

      // 1. Two renders of same stroke -> identical
      const l1 = C.createVectorLayerNode(W, H, 'R1'); l1.strokes = [strokeA]; VR.rerenderVectorLayerFull(l1);
      const l2 = C.createVectorLayerNode(W, H, 'R2'); l2.strokes = [strokeA]; VR.rerenderVectorLayerFull(l2);
      const diffSame = maxPixelDiff(l1.pixels, l2.pixels);

      // 2. Deterministic canonical JSON & round-trip pixel equality
      const json1 = VB.serializeVectorData([strokeA]);
      const json2 = VB.serializeVectorData([strokeA]);
      const reloaded = VB.deserializeVectorData(json1);
      const l3 = C.createVectorLayerNode(W, H, 'Reload'); l3.strokes = reloaded.strokes; VR.rerenderVectorLayerFull(l3);
      const diffReload = maxPixelDiff(l1.pixels, l3.pixels);

      // 3. Different seed changes scatter!
      const strokeB = VB.cloneVectorStroke(strokeA);
      strokeB.seed = 999999;
      const l4 = C.createVectorLayerNode(W, H, 'SeedB'); l4.strokes = [strokeB]; VR.rerenderVectorLayerFull(l4);
      const diffSeed = maxPixelDiff(l1.pixels, l4.pixels);

      // 4. Newer engine version (99) is flagged, NOT rendered, and refused for editing!
      const futureStroke = VB.cloneVectorStroke(strokeA);
      futureStroke.engineVersion = 99;
      const futureJson = VB.serializeVectorData([futureStroke]);
      const futureParsed = VB.deserializeVectorData(futureJson);
      const lFuture = C.createVectorLayerNode(W, H, 'Future');
      lFuture.strokes = futureParsed.strokes;
      lFuture.newerEngineLocked = futureParsed.hasNewerEngine;
      lFuture.locked = futureParsed.hasNewerEngine;
      VR.rerenderVectorLayerFull(lFuture);
      const futureRenderedPx = countNonZeroAlpha(lFuture.pixels);

      // Also verify renderStrokeIntoRegion directly refuses engineVersion > CURRENT_ENGINE_VERSION
      const rawBuf = new Uint8ClampedArray(W * H * 4);
      VR.renderStrokeIntoRegion(futureParsed.strokes[0], rawBuf, W, H, { x: 0, y: 0, w: W, h: H });
      const futureDirectPx = countNonZeroAlpha(rawBuf);

      // Verify CompositingHistory refuses editing a newerEngineLocked layer
      const doc = new C.CompositingDocument(W, H, { initialLayers: 1 });
      const hist = new C.CompositingHistory(doc);
      const vl = hist.addVectorLayerAboveActive('FutureVec');
      vl.newerEngineLocked = true;
      vl.locked = true;
      const perm = hist.checkEditPermission('paint');
      const addRes = hist.addVectorStroke(vl.id, strokeA);

      // Fault proof: verify that if engineVersion were 1 (current), it WOULD draw > 100 pixels
      const okBuf = new Uint8ClampedArray(W * H * 4);
      VR.renderStrokeIntoRegion(strokeA, okBuf, W, H, { x: 0, y: 0, w: W, h: H });
      const okDirectPx = countNonZeroAlpha(okBuf);

      const pass = diffSame.maxDiff === 0
        && json1 === json2
        && !reloaded.hasNewerEngine
        && diffReload.maxDiff === 0
        && diffSeed.diffPixels > 100
        && futureParsed.hasNewerEngine === true
        && futureRenderedPx === 0
        && futureDirectPx === 0
        && okDirectPx > 100
        && !perm.ok
        && !addRes.ok;

      check('VS5', 'Determinism, canonical JSON reload, seed controls scatter, newer engine refused (+ fault proof)', pass,
        `sameDiff=${diffSame.maxDiff}, jsonDet=${json1 === json2}, reloadDiff=${diffReload.maxDiff}, seedDiffPx=${diffSeed.diffPixels}, futureFlag=${futureParsed.hasNewerEngine}, futurePx=${futureRenderedPx}/${futureDirectPx}, currentPx=${okDirectPx}, editRefused=${!perm.ok && !addRes.ok}`);
    }

    // ==================== Bonus Undo/Redo check for Vector Layers in CompositingHistory ====================
    {
      const doc = new C.CompositingDocument(300, 200, { initialLayers: 1 });
      const hist = new C.CompositingHistory(doc);
      const vl = hist.addVectorLayerAboveActive('Vector 1');
      const st = VB.createVectorStroke({
        brush: baseBrush, seed: 55, closed: false, assignDabDistances: true,
        anchors: [
          { x: 30, y: 100, inX: 30, inY: 100, outX: 120, outY: 40, corner: true, pressure: 0.8 },
          { x: 260, y: 100, inX: 180, inY: 160, outX: 260, outY: 100, corner: true, pressure: 0.8 }
        ]
      });
      hist.addVectorStroke(vl.id, st);
      const pxAfterDraw = countNonZeroAlpha(vl.pixels);
      hist.undo();
      const pxAfterUndo = countNonZeroAlpha(vl.pixels);
      const strokesAfterUndo = vl.strokes.length;
      hist.redo();
      const pxAfterRedo = countNonZeroAlpha(vl.pixels);
      // Rasterize and undo back to vector!
      hist.rasterizeVectorLayer(vl.id);
      const isVecAfterRast = vl.isVector;
      const pxAfterRast = countNonZeroAlpha(vl.pixels);
      hist.undo();
      const isVecAfterUndoRast = vl.isVector;
      const strokesRestored = vl.strokes ? vl.strokes.length : 0;

      const pass = pxAfterDraw > 200 && pxAfterUndo === 0 && strokesAfterUndo === 0
        && pxAfterRedo === pxAfterDraw && !isVecAfterRast && pxAfterRast === pxAfterDraw
        && isVecAfterUndoRast && strokesRestored === 1;
      check('VEC-UNDO', 'Vector stroke add/undo/redo and rasterize/undo preserve pixels & strokes', pass,
        `drawPx=${pxAfterDraw}, undoPx=${pxAfterUndo}, redoPx=${pxAfterRedo}, rastVec=${isVecAfterRast}, undoRastVec=${isVecAfterUndoRast}, strokes=${strokesRestored}`);
    }

    const passed = results.filter(r => r.pass).length;
    const allPass = passed === results.length;
    const out = { done: true, stage: 'stage-5a-vector', dpr: window.devicePixelRatio || 1, passed, total: results.length, allPass, results };
    global.__selftest = out;
    global.__selftestResult = out;

    const ov = document.getElementById('selftest-overlay');
    if (ov) {
      ov.textContent = '';
      const h = document.createElement('div');
      h.style.cssText = 'font-weight:700;margin-bottom:8px;color:' + (allPass ? '#4ade80' : '#f87171');
      h.textContent = `Stage 5A Vector Core: ${passed}/${results.length} PASS (dpr=${out.dpr})`;
      ov.appendChild(h);
      for (const r of results) {
        const line = document.createElement('div');
        line.className = r.pass ? 'st-pass' : 'st-fail';
        line.textContent = `${r.pass ? 'PASS' : 'FAIL'} [${r.id}] ${r.name} — ${r.detail}`;
        ov.appendChild(line);
      }
    }
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  window.addEventListener('load', () => setTimeout(runVectorSelfTest, 30));
})(window);
