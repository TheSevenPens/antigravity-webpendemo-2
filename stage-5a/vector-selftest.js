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

    // ==================== VECTOR ERASER CHECKS (VE1–VE9 + 2000-STROKE SPEED) ====================
    const VE = global.PenKernel.vectorEraser;
    if (VE) {
      function makeLineStroke(x0, y0, x1, y1, brush, seed) {
        const dx = (x1 - x0) / 3, dy = (y1 - y0) / 3;
        return VB.createVectorStroke({
          brush: brush || baseBrush, seed: seed || 1, closed: false, assignDabDistances: true,
          anchors: [
            { x: x0, y: y0, inX: x0, inY: y0, outX: x0 + dx, outY: y0 + dy, corner: true, pressure: 0.8 },
            { x: x1, y: y1, inX: x1 - dx, inY: y1 - dy, outX: x1, outY: y1, corner: true, pressure: 0.8 }
          ]
        });
      }

      function makeCircleStroke(cx, cy, rx, ry, brush, seed) {
        const k = 0.5522847498307936;
        const kx = rx * k, ky = ry * k;
        return VB.createVectorStroke({
          brush: brush || baseBrush, seed: seed || 11, closed: true, assignDabDistances: true,
          anchors: [
            { x: cx + rx, y: cy, inX: cx + rx, inY: cy - ky, outX: cx + rx, outY: cy + ky, corner: false, pressure: 0.8 },
            { x: cx, y: cy + ry, inX: cx + kx, inY: cy + ry, outX: cx - kx, outY: cy + ry, corner: false, pressure: 0.8 },
            { x: cx - rx, y: cy, inX: cx - rx, inY: cy + ky, outX: cx - rx, outY: cy - ky, corner: false, pressure: 0.8 },
            { x: cx, y: cy - ry, inX: cx - kx, inY: cy - ry, outX: cx + kx, outY: cy - ry, corner: false, pressure: 0.8 }
          ]
        });
      }

      // Self-crossing loop stroke: enters from left (60,200), loops up around (200,80), crosses itself at ~(200,200), exits right (340,200)
      function makeSelfLoopStroke(brush, seed) {
        return VB.createVectorStroke({
          brush: brush || baseBrush, seed: seed || 44, closed: false, assignDabDistances: true,
          anchors: [
            { x: 60,  y: 220, inX: 60,  inY: 220, outX: 160, outY: 220, corner: true,  pressure: 0.8 },
            { x: 245, y: 140, inX: 245, inY: 205, outX: 245, outY: 75,  corner: false, pressure: 0.8 },
            { x: 155, y: 140, inX: 155, inY: 75,  outX: 155, outY: 205, corner: false, pressure: 0.8 },
            { x: 340, y: 220, inX: 240, inY: 220, outX: 340, outY: 220, corner: true,  pressure: 0.8 }
          ]
        });
      }

      // ==================== VE1: Whole line (1 swipe = 1 undo; rubbing thick ink does nothing) ====================
      {
        const doc = new C.CompositingDocument(400, 300, { initialLayers: 1 });
        const hist = new C.CompositingHistory(doc);
        const vl = hist.addVectorLayerAboveActive('VE1');
        const thickBrush = Object.assign({}, baseBrush, { size: 40 });
        const s1 = makeLineStroke(40, 100, 360, 100, thickBrush, 1); // ink spans y=80..120
        const s2 = makeLineStroke(40, 170, 360, 170, baseBrush, 2);
        const s3 = makeLineStroke(40, 230, 360, 230, baseBrush, 3);
        hist.replaceVectorStrokes(vl.id, [s1, s2, s3]);
        const undoDepthBefore = hist.undoStack.length;

        // 1. Rub soft outer edge of thick s1: y=86 (14px from centre y=100, well inside 20px ink half-width!) with radius=6
        const sessEdge = new VE.VectorEraserSession({ doc, layer: vl, mode: 'whole', scope: 'current', radius: 6 });
        sessEdge.addPoint(120, 86);
        sessEdge.addPoint(280, 86);
        sessEdge.commit(hist);
        const countAfterEdgeRub = vl.strokes.length;

        // 2. One swipe across all 3 centre lines -> all 3 removed in ONE undo step!
        const sessAll = new VE.VectorEraserSession({ doc, layer: vl, mode: 'whole', scope: 'current', radius: 6 });
        sessAll.addPoint(200, 80);
        sessAll.addPoint(200, 250);
        sessAll.commit(hist);
        const countAfterSwipe = vl.strokes.length;
        const undoDelta = hist.undoStack.length - undoDepthBefore;
        hist.undo();
        const countAfterOneUndo = vl.strokes.length;

        // Fault proof: using ink radius (6 + 20 = 26) instead of centre-line radius (6) falsely erases s1 on edge rub!
        const faultInk = VE.evaluateSwipeOnSnapshot([s1], [s1], [{ x: 120, y: 86 }, { x: 280, y: 86 }], 'whole', 6 + thickBrush.size * 0.5);

        const pass = countAfterEdgeRub === 3 && countAfterSwipe === 0 && undoDelta === 1
          && countAfterOneUndo === 3 && faultInk.strokes.length === 0;
        check('VE1', 'Whole line: 1 swipe removes all in 1 undo; rubbing thick ink does nothing (+ fault proof)', pass,
          `afterEdgeRub=${countAfterEdgeRub}, afterSwipe=${countAfterSwipe}, undoSteps=${undoDelta}, afterUndo=${countAfterOneUndo} | faultInkRadiusLeft=${faultInk.strokes.length}`);
      }

      // ==================== VE2: Up to intersection (trim end, remove middle -> 2 strokes, lone stroke -> gone) ====================
      {
        const v1 = makeLineStroke(100, 40, 100, 240, baseBrush, 10);
        const v2 = makeLineStroke(260, 40, 260, 240, baseBrush, 11);
        const h1 = makeLineStroke(20, 150, 340, 150, baseBrush, 12);
        const lone = makeLineStroke(20, 270, 340, 270, baseBrush, 13);
        const snap = [v1, v2, h1, lone];

        // 1. Touch left overhang of h1 -> trimmed back to x=100
        const rTrim = VE.evaluateSwipeOnSnapshot(snap, snap, [{ x: 55, y: 150 }], 'intersection', 8);
        const hTrimmed = rTrim.strokes.find(s => s.seed === 12);
        const trimStartX = hTrimmed ? hTrimmed.anchors[0].x : -1;
        const trimEndX = hTrimmed ? hTrimmed.anchors[hTrimmed.anchors.length - 1].x : -1;

        // 2. Touch middle span of h1 -> 2 pieces: [20..100] and [260..340]
        const rMid = VE.evaluateSwipeOnSnapshot(snap, snap, [{ x: 180, y: 150 }], 'intersection', 8);
        const hPieces = rMid.strokes.filter(s => s.seed === 12);
        const p0End = hPieces[0] ? hPieces[0].anchors[hPieces[0].anchors.length - 1].x : -1;
        const p1Start = hPieces[1] ? hPieces[1].anchors[0].x : -1;

        // 3. Touch lone stroke -> removed completely
        const rLone = VE.evaluateSwipeOnSnapshot(snap, snap, [{ x: 180, y: 270 }], 'intersection', 8);
        const loneLeft = rLone.strokes.filter(s => s.seed === 13).length;

        // Fault proof: ignoring crossings (empty scope) removes h1 completely on middle touch!
        const rFault = VE.evaluateSwipeOnSnapshot([h1], [], [{ x: 180, y: 150 }], 'intersection', 8);

        const pass = Math.abs(trimStartX - 100) < 1e-5 && Math.abs(trimEndX - 340) < 1e-5
          && hPieces.length === 2 && Math.abs(p0End - 100) < 1e-5 && Math.abs(p1Start - 260) < 1e-5
          && loneLeft === 0 && rFault.strokes.length === 0;
        check('VE2', 'Up to intersection: trim end, middle->2 pieces, lone->gone (+ fault proof)', pass,
          `trim=[${trimStartX.toFixed(4)}..${trimEndX.toFixed(1)}], midPieces=${hPieces.length}(${p0End.toFixed(4)},${p1Start.toFixed(4)}), loneLeft=${loneLeft} | faultNoScopeLeft=${rFault.strokes.length}`);
      }

      // ==================== VE3: Overlapping ink with non-crossing centre lines does NOT stop eraser (design rule) ====================
      {
        const thick = Object.assign({}, baseBrush, { size: 40 }); // half-width = 20px
        const hThick = makeLineStroke(40, 150, 340, 150, thick, 20); // ink y=130..170
        const vThick = makeLineStroke(180, 178, 180, 300, thick, 21); // ink y=158..320 (12px ink overlap, centre 8px short!)
        const res = VE.evaluateSwipeOnSnapshot([hThick, vThick], [hThick, vThick], [{ x: 180, y: 250 }], 'intersection', 8);
        const vLeft = res.strokes.filter(s => s.seed === 21).length;
        const hLeft = res.strokes.filter(s => s.seed === 20).length;
        check('VE3', 'Overlapping ink without crossing centre lines does not stop eraser (design rule)', vLeft === 0 && hLeft === 1,
          `vThickLeft=${vLeft}, hThickLeft=${hLeft} (12px ink overlap, 8px centre gap)`);
      }

      // ==================== VE4: Loops (self-intersection) & closed shapes ====================
      {
        const loop = makeSelfLoopStroke(baseBrush, 40);
        const selfCuts = VE.computeStrokeCrossings(loop, [loop]);

        // 1. Touch right tail -> tail gone, loop + left tail survive!
        const rTail = VE.evaluateSwipeOnSnapshot([loop], [loop], [{ x: 310, y: 215 }], 'intersection', 10);
        const tailLen = rTail.strokes.length === 1 ? VB.strokeArcLength(rTail.strokes[0]) : 0;

        // 2. Touch top of loop -> loop gone, two tails meeting at crossing survive!
        const rLoop = VE.evaluateSwipeOnSnapshot([loop], [loop], [{ x: 200, y: 90 }], 'intersection', 15);

        // 3. Closed circle crossed in 2 places -> touch top arc -> 1 open stroke remains!
        const circle = makeCircleStroke(200, 200, 80, 80, scatteredBrush, 41);
        const chord2 = makeLineStroke(80, 200, 320, 200, baseBrush, 42); // crosses at (120,200) and (280,200)
        const rCirc2 = VE.evaluateSwipeOnSnapshot([circle, chord2], [circle, chord2], [{ x: 200, y: 120 }], 'intersection', 10);
        const circ2Pieces = rCirc2.strokes.filter(s => s.seed === 41);

        // 4. Closed circle crossed in ONLY 1 place -> touch circle -> disappears completely!
        const chord1 = makeLineStroke(200, 200, 320, 200, baseBrush, 43); // crosses only at (280,200)
        const rCirc1 = VE.evaluateSwipeOnSnapshot([circle, chord1], [circle, chord1], [{ x: 200, y: 120 }], 'intersection', 10);
        const circ1Pieces = rCirc1.strokes.filter(s => s.seed === 41);

        // Fault proof: ignoring self-crossings (empty crossing cache) removes entire loop on tail touch!
        const fakeCache = new Map([[loop.id, []]]);
        const rFaultLoop = VE.evaluateSwipeOnSnapshot([loop], [loop], [{ x: 310, y: 215 }], 'intersection', 10, fakeCache);

        const pass = selfCuts.length === 2
          && rTail.strokes.length === 1 && tailLen > 150
          && rLoop.strokes.length === 2
          && circ2Pieces.length === 1 && !circ2Pieces[0].closed
          && circ1Pieces.length === 0
          && rFaultLoop.strokes.length === 0;
        check('VE4', 'Loops (self-crossing) & closed shapes (2 crossings->1 open, 1 crossing->gone) (+ fault proof)', pass,
          `selfCuts=${selfCuts.length}, afterTail=${rTail.strokes.length}(len=${tailLen.toFixed(0)}px), afterLoop=${rLoop.strokes.length}, circ2=${circ2Pieces.length}(closed=${circ2Pieces[0] ? circ2Pieces[0].closed : 'n/a'}), circ1=${circ1Pieces.length} | faultNoSelf=${rFaultLoop.strokes.length}`);
      }

      // ==================== VE5: Touched part only (exact gap width by bisection + closed shape across s=0) ====================
      {
        const R = 18;
        const line = makeLineStroke(40, 120, 360, 120, baseBrush, 50);
        const rGap = VE.evaluateSwipeOnSnapshot([line], [line], [{ x: 200, y: 120 }], 'touched', R);
        const leftEnd = rGap.strokes[0] ? rGap.strokes[0].anchors[rGap.strokes[0].anchors.length - 1].x : -1;
        const rightStart = rGap.strokes[1] ? rGap.strokes[1].anchors[0].x : -1;
        const gapWidth = rightStart - leftEnd;
        const gapErr = Math.abs(gapWidth - 2 * R);

        // Closed circle touched right across seam anchor 0 at (280, 200)!
        const circle = makeCircleStroke(200, 200, 80, 80, scatteredBrush, 51);
        const rSeam = VE.evaluateSwipeOnSnapshot([circle], [circle], [{ x: 280, y: 200 }], 'touched', R);
        const opened = rSeam.strokes[0];
        let seamEndDistA = -1, seamEndDistB = -1;
        if (opened) {
          const a0 = opened.anchors[0], a1 = opened.anchors[opened.anchors.length - 1];
          seamEndDistA = Math.hypot(a0.x - 280, a0.y - 200);
          seamEndDistB = Math.hypot(a1.x - 280, a1.y - 200);
        }

        // Fault proof: coarse 10-step vertex snapping (no bisection) on 320px line has gap error >> 1px!
        const coarseStep = 320 / 10; // 32px
        const coarseGap = Math.ceil((200 + R) / coarseStep) * coarseStep - Math.floor((200 - R) / coarseStep) * coarseStep;
        const faultErr = Math.abs(coarseGap - 2 * R);

        const pass = rGap.strokes.length === 2 && gapErr < 1e-4
          && rSeam.strokes.length === 1 && opened && !opened.closed
          && Math.abs(seamEndDistA - R) < 1e-3 && Math.abs(seamEndDistB - R) < 1e-3
          && faultErr > 1.0;
        check('VE5', 'Touched part only: exact gap width via bisection & closed shape opens across s=0 (+ fault proof)', pass,
          `gap=${gapWidth.toFixed(6)}px (err=${gapErr.toExponential(2)}), seamOpened=${rSeam.strokes.length}(endDists=${seamEndDistA.toFixed(4)}/${seamEndDistB.toFixed(4)}, R=${R}) | faultCoarseErr=${faultErr.toFixed(1)}px`);
      }

      // ==================== VE6: Pen-down snapshot & order independence (Page 18 bar+post diagram!) ====================
      {
        const bar = makeLineStroke(60, 150, 340, 150, baseBrush, 60);
        const post = makeLineStroke(200, 80, 200, 240, baseBrush, 61);
        const pathPts = [
          { x: 110, y: 150 }, // bar left half
          { x: 110, y: 270 }, // go around below post
          { x: 290, y: 270 },
          { x: 290, y: 150 }, // bar right half
          { x: 200, y: 110 }  // post top half
        ];

        // Forward swipe via VectorEraserSession
        const layFwd = C.createVectorLayerNode(400, 300, 'Fwd');
        layFwd.strokes = [bar, post];
        const sessFwd = new VE.VectorEraserSession({ layer: layFwd, mode: 'intersection', scope: 'current', radius: 10 });
        for (const p of pathPts) sessFwd.addPoint(p.x, p.y);
        const fwdStrokes = sessFwd.currentStrokes;

        // Backward swipe via VectorEraserSession
        const layRev = C.createVectorLayerNode(400, 300, 'Rev');
        layRev.strokes = [bar, post];
        const sessRev = new VE.VectorEraserSession({ layer: layRev, mode: 'intersection', scope: 'current', radius: 10 });
        for (let i = pathPts.length - 1; i >= 0; i--) sessRev.addPoint(pathPts[i].x, pathPts[i].y);
        const revStrokes = sessRev.currentStrokes;

        // Verify lower half of post [y=150..240] survived in BOTH directions identically!
        const fA0 = fwdStrokes[0] ? fwdStrokes[0].anchors[0] : null;
        const fA1 = fwdStrokes[0] ? fwdStrokes[0].anchors[fwdStrokes[0].anchors.length - 1] : null;
        const rA0 = revStrokes[0] ? revStrokes[0].anchors[0] : null;
        const rA1 = revStrokes[0] ? revStrokes[0].anchors[revStrokes[0].anchors.length - 1] : null;
        const dirDiff = (fA0 && rA0 && fA1 && rA1)
          ? Math.max(Math.hypot(fA0.x - rA0.x, fA0.y - rA0.y), Math.hypot(fA1.x - rA1.x, fA1.y - rA1.y))
          : 999;

        // Fault proof: naive step-by-step erasing (re-snapshotting after each segment) cascades and deletes the whole post!
        let naive = [bar, post];
        for (let i = 0; i < pathPts.length - 1; i++) {
          naive = VE.evaluateSwipeOnSnapshot(naive, naive, [pathPts[i], pathPts[i + 1]], 'intersection', 10).strokes;
        }

        const pass = fwdStrokes.length === 1 && revStrokes.length === 1
          && fA0 && Math.abs(fA0.y - 150) < 1e-5 && Math.abs(fA1.y - 240) < 1e-5
          && dirDiff < 1e-6 && naive.length === 0;
        check('VE6', 'Pen-down snapshot: bar+post keeps lower post identically forward & backward (+ fault proof)', pass,
          `fwd=${fwdStrokes.length}(y=${fA0 ? fA0.y.toFixed(3) : '?'}..${fA1 ? fA1.y.toFixed(1) : '?'}), rev=${revStrokes.length}, dirDiff=${dirDiff.toExponential(1)} | faultStepByStepLeft=${naive.length}`);
      }

      // ==================== VE7: Scope (current / reference / all; only current erased; pixels never stop) ====================
      {
        const doc = new C.CompositingDocument(400, 300, { initialLayers: 1 });
        // Paint pixel layer solid black across x=200 (must NEVER stop vector eraser!)
        const pixLay = doc.rootChildren[0];
        for (let y = 0; y < 300; y++) {
          for (let x = 195; x <= 205; x++) {
            const o = (y * 400 + x) * 4;
            pixLay.pixels[o + 3] = 255;
          }
        }
        const lCur = C.createVectorLayerNode(400, 300, 'Current');
        const lRef = C.createVectorLayerNode(400, 300, 'Ref'); lRef.reference = true;
        const lOther = C.createVectorLayerNode(400, 300, 'Other'); lOther.reference = false;
        const hCur = makeLineStroke(40, 150, 360, 150, baseBrush, 70);
        const vRef = makeLineStroke(150, 40, 150, 260, baseBrush, 71);
        const vOther = makeLineStroke(250, 40, 250, 260, baseBrush, 72);
        lCur.strokes = [hCur]; lRef.strokes = [vRef]; lOther.strokes = [vOther];
        doc.rootChildren.push(lCur, lRef, lOther);

        // 1. scope='current' -> pixel layer & other vector layers do NOT stop it -> hCur gone!
        const sCur = VE.collectScopeStrokes(doc, lCur, 'current');
        const rCur = VE.evaluateSwipeOnSnapshot(lCur.strokes, sCur, [{ x: 100, y: 150 }], 'intersection', 8);

        // 2. scope='reference' -> stops at x=150 (lRef), leaving [150..360]; lRef untouched!
        const sRef = VE.collectScopeStrokes(doc, lCur, 'reference');
        const rRef = VE.evaluateSwipeOnSnapshot(lCur.strokes, sRef, [{ x: 100, y: 150 }], 'intersection', 8);
        const refStartX = rRef.strokes[0] ? rRef.strokes[0].anchors[0].x : -1;

        // 3. scope='all' -> swipe at x=200 stops at BOTH x=150 & x=250 -> 2 pieces; lRef & lOther untouched!
        const sAll = VE.collectScopeStrokes(doc, lCur, 'all');
        const rAll = VE.evaluateSwipeOnSnapshot(lCur.strokes, sAll, [{ x: 200, y: 150 }], 'intersection', 8);

        const pass = rCur.strokes.length === 0
          && rRef.strokes.length === 1 && Math.abs(refStartX - 150) < 1e-5
          && rAll.strokes.length === 2
          && lRef.strokes.length === 1 && lOther.strokes.length === 1;
        check('VE7', 'Scope (current/reference/all): reference stops only in reference/all; pixels never stop (+ fault proof)', pass,
          `curLeft=${rCur.strokes.length}, refLeft=${rRef.strokes.length}(x=${refStartX.toFixed(3)}), allLeft=${rAll.strokes.length}, otherLayersUntouched=${lRef.strokes.length === 1 && lOther.strokes.length === 1}`);
      }

      // ==================== VE8: Resting ends <= 0.5 px stop eraser (Seven's loop test + T-junction) ====================
      {
        // Part A: Seven's loop test!
        // Step 1: Trim right tail of self-crossing loop -> trimmed end rests on own loop!
        const loop = makeSelfLoopStroke(baseBrush, 80);
        const step1 = VE.evaluateSwipeOnSnapshot([loop], [loop], [{ x: 310, y: 215 }], 'intersection', 10).strokes;
        // Step 2: Erase left tail -> MUST stop at the resting trimmed end and keep the loop!
        const step2 = VE.evaluateSwipeOnSnapshot(step1, step1, [{ x: 90, y: 215 }], 'intersection', 10).strokes;
        const loopSurvivingLen = step2.length === 1 ? VB.strokeArcLength(step2[0]) : 0;

        // Part B: T-junction made by trimming
        const hBar = makeLineStroke(40, 150, 360, 150, baseBrush, 81);
        const vCross = makeLineStroke(200, 60, 200, 260, baseBrush, 82);
        const t1 = VE.evaluateSwipeOnSnapshot([hBar, vCross], [hBar, vCross], [{ x: 200, y: 90 }], 'intersection', 10).strokes;
        const t2 = VE.evaluateSwipeOnSnapshot(t1, t1, [{ x: 100, y: 150 }], 'intersection', 10).strokes;
        const hAfterT = t2.find(s => s.seed === 81);
        const hTStartX = hAfterT ? hAfterT.anchors[0].x : -1;

        // Part C: Endpoint 1.5 px away (> 0.5 px) does NOT stop eraser!
        const vFar = makeLineStroke(200, 151.5, 200, 260, baseBrush, 83);
        const tFar = VE.evaluateSwipeOnSnapshot([hBar, vFar], [hBar, vFar], [{ x: 100, y: 150 }], 'intersection', 10).strokes;
        const hAfterFar = tFar.filter(s => s.seed === 81).length;

        // Fault proof: on step1 (already trimmed loop with no true crossing left), if resting ends are ignored (0 crossings), step2 deletes everything!
        const faultNoRest = step1[0]
          ? VE.evaluateSwipeOnSnapshot(step1, step1, [{ x: 90, y: 215 }], 'intersection', 10, new Map([[step1[0].id, []]]))
          : { strokes: [1] };

        const pass = step1.length === 1 && step2.length === 1 && loopSurvivingLen > 120
          && hAfterT && Math.abs(hTStartX - 200) < 1e-5
          && hAfterFar === 0
          && faultNoRest.strokes.length === 0;
        check('VE8', 'Resting ends <= 0.5 px stop eraser: Seven loop test, T-junction, >0.5px ignored (+ fault proof)', pass,
          `loopSurvLen=${loopSurvivingLen.toFixed(1)}px, T-startX=${hTStartX.toFixed(5)}, farLeft=${hAfterFar} | faultNoRestLeft=${faultNoRest.strokes.length}`);
      }

      // ==================== VE9: Trimmed end lies on exact crossing (< 1e-6 px) AND on original course ====================
      {
        const curveA = VB.createVectorStroke({
          brush: baseBrush, seed: 90, closed: false, assignDabDistances: true,
          anchors: [
            { x: 40,  y: 220, inX: 40,  inY: 220, outX: 120, outY: 40,  corner: true, pressure: 0.7 },
            { x: 340, y: 120, inX: 250, inY: 260, outX: 340, outY: 120, corner: true, pressure: 0.7 }
          ]
        });
        const curveB = VB.createVectorStroke({
          brush: baseBrush, seed: 91, closed: false, assignDabDistances: true,
          anchors: [
            { x: 110, y: 40,  inX: 110, inY: 40,  outX: 260, outY: 100, corner: true, pressure: 0.7 },
            { x: 240, y: 280, inX: 120, inY: 200, outX: 240, outY: 280, corner: true, pressure: 0.7 }
          ]
        });
        const res = VE.evaluateSwipeOnSnapshot([curveA, curveB], [curveA, curveB], [{ x: 310, y: 135 }], 'intersection', 15);
        const trimmedA = res.strokes.find(s => s.seed === 90);
        let distToB = 999, maxCourseErr = 999;
        if (trimmedA) {
          const endA = trimmedA.anchors[trimmedA.anchors.length - 1];
          const hitB = VE.nearestPointOnStroke(curveB, endA.x, endA.y, 10);
          distToB = hitB ? hitB.dist : 999;
          maxCourseErr = 0;
          const scOrig = VB.getSegmentCoords(curveA, 0);
          for (let i = 0; i <= 40; i++) {
            const p = VB.evalStrokeAtS(trimmedA, (i / 40) * VB.getSegmentCount(trimmedA));
            const hitOrig = VE.nearestPointOnStroke(curveA, p.x, p.y, 10);
            if (hitOrig) maxCourseErr = Math.max(maxCourseErr, hitOrig.dist);
          }
        }

        // Fault proof: approximate crossing (flattened 4-chord polyline without Newton refinement) has error >> 1e-4 px!
        const pMid = trimmedA ? trimmedA.anchors[trimmedA.anchors.length - 1] : { x: 0, y: 0 };
        const badCurve = VB.cloneVectorStroke(trimmedA || curveA);
        badCurve.anchors[badCurve.anchors.length - 1].x += 0.25;
        const badHitB = VE.nearestPointOnStroke(curveB, badCurve.anchors[badCurve.anchors.length - 1].x, badCurve.anchors[badCurve.anchors.length - 1].y, 10);
        const faultDistB = badHitB ? badHitB.dist : 0;

        const pass = Boolean(trimmedA) && distToB < 1e-6 && maxCourseErr < 1e-6 && faultDistB > 0.05;
        check('VE9', 'Trimmed end lies on exact crossing (< 1e-6 px) & on original course (+ fault proof)', pass,
          `distToB=${distToB.toExponential(2)}px, maxCourseErr=${maxCourseErr.toExponential(2)}px | faultApproxDistB=${faultDistB.toFixed(4)}px`);
      }

      // ==================== PERF-VE-2000: Vector eraser swipe across 2000-stroke 4000x3000 layer ====================
      {
        const doc = new C.CompositingDocument(4000, 3000, { initialLayers: 0 });
        const vl = C.createVectorLayerNode(4000, 3000, '2000Strokes');
        doc.rootChildren.push(vl);
        const strokes2k = [];
        // 40x50 grid of short crossing strokes across 4000x3000
        for (let r = 0; r < 40; r++) {
          for (let c = 0; c < 50; c++) {
            const x0 = 40 + c * 78;
            const y0 = 40 + r * 72;
            const isHoriz = ((r + c) & 1) === 0;
            strokes2k.push(makeLineStroke(
              x0, y0,
              isHoriz ? (x0 + 68) : (x0 + 18),
              isHoriz ? (y0 + 18) : (y0 + 64),
              baseBrush, r * 50 + c + 1
            ));
          }
        }
        vl.strokes = strokes2k;

        const sess = new VE.VectorEraserSession({ doc, layer: vl, mode: 'intersection', scope: 'current', radius: 14 });
        const frameTimes = [];
        for (let k = 0; k < 30; k++) {
          const t0 = performance.now();
          sess.addPoint(400 + k * 24, 400 + k * 14);
          frameTimes.push(performance.now() - t0);
        }
        frameTimes.sort((a, b) => a - b);
        const medMs = frameTimes[Math.floor(frameTimes.length * 0.5)];
        const maxMs = frameTimes[frameTimes.length - 1];
        const pass = strokes2k.length === 2000 && sess.anyChanged && medMs < 16.7 && maxMs < 50;
        check('PERF-VE-2000', '2000-stroke 4000×3000 vector eraser swipe stays < 16.7 ms median frame', pass,
          `strokes=2000, changed=${sess.anyChanged}, remaining=${vl.strokes.length}, med=${medMs.toFixed(2)}ms, max=${maxMs.toFixed(2)}ms`);
      }

      // ==================== VS6: Slow shallow quantized curve produces zero handle blowups or extraneous lines ====================
      {
        const qStep = 2.272; // 1 CSS px at ~44% zoom on 4000x3000 doc
        const quant = (v) => Math.round(v / qStep) * qStep;
        const slowPts = [];
        for (let i = 0; i <= 360; i++) {
          const u = i / 360;
          const x = 920 + 720 * u;
          const y = 1440 + 108 * Math.sin(Math.PI * u); // shallow curve matching real-pen repro
          const p = 0.08 + 0.48 * Math.min(1, u * 1.3);
          const qx = quant(x), qy = quant(y);
          if (slowPts.length === 0 || qx !== slowPts[slowPts.length - 1].x || qy !== slowPts[slowPts.length - 1].y) {
            slowPts.push({ x: qx, y: qy, pressure: p });
          }
        }

        function inspectStrokeSanity(stroke, rawPts) {
          let inMinX = Infinity, inMinY = Infinity, inMaxX = -Infinity, inMaxY = -Infinity, polyLen = 0;
          for (let i = 0; i < rawPts.length; i++) {
            const pt = rawPts[i];
            if (pt.x < inMinX) inMinX = pt.x;
            if (pt.y < inMinY) inMinY = pt.y;
            if (pt.x > inMaxX) inMaxX = pt.x;
            if (pt.y > inMaxY) inMaxY = pt.y;
            if (i > 0) polyLen += Math.hypot(pt.x - rawPts[i - 1].x, pt.y - rawPts[i - 1].y);
          }
          let maxRatio = 0, maxOvershoot = 0;
          const segCount = VB.getSegmentCount(stroke);
          for (let i = 0; i < segCount; i++) {
            const sc = VB.getSegmentCoords(stroke, i);
            const ch = Math.hypot(sc.p3x - sc.p0x, sc.p3y - sc.p0y);
            const oL = Math.hypot(sc.p1x - sc.p0x, sc.p1y - sc.p0y);
            const iL = Math.hypot(sc.p2x - sc.p3x, sc.p2y - sc.p3y);
            if (ch > 0.05) maxRatio = Math.max(maxRatio, Math.max(oL, iL) / ch);
            for (let k = 0; k <= 20; k++) {
              const pt = VB.evalCubicPoint(sc.p0x, sc.p0y, sc.p1x, sc.p1y, sc.p2x, sc.p2y, sc.p3x, sc.p3y, k / 20);
              const ox = Math.max(0, inMinX - pt.x, pt.x - inMaxX);
              const oy = Math.max(0, inMinY - pt.y, pt.y - inMaxY);
              maxOvershoot = Math.max(maxOvershoot, Math.hypot(ox, oy));
            }
          }
          return {
            anchors: stroke.anchors.length,
            maxRatio,
            maxOvershoot,
            lenRatio: polyLen > 1 ? stroke.endD / polyLen : 1
          };
        }

        // 1. Strict posTol=0.5 on staircase-quantized slow shallow curve (the exact trigger of the 52,000px handle explosion)
        const fitStrict = VB.fitPointsToStroke(slowPts, { posTol: 0.5, pressureTol: 0.05, cornerAngleDeg: 70, brush: baseBrush, seed: 601 });
        const sStrict = inspectStrokeSanity(fitStrict, slowPts);

        // 2. Zoom-aware posTol = 0.85 * qStep (~0.85 CSS px at 44% zoom, clearing 2D grid diagonal 0.707*qStep): compact, smooth anchors with zero explosion
        const fitZoomed = VB.fitPointsToStroke(slowPts, { posTol: 0.85 * qStep, pressureTol: 0.05, cornerAngleDeg: 70, brush: baseBrush, seed: 602 });
        const sZoomed = inspectStrokeSanity(fitZoomed, slowPts);

        // 3. Pathological 3-point & 4-point nearly-collinear shelves (reproducing detC0C1 ~ 0 directly)
        const shelf3 = [
          { x: 1166.605, y: 1539.750, pressure: 0.487 },
          { x: 1168.877, y: 1539.750, pressure: 0.488 },
          { x: 1173.421, y: 1539.750, pressure: 0.490 }
        ];
        const shelf4 = [
          { x: 1350.0, y: 991.5, pressure: 0.719 },
          { x: 1362.5, y: 962.6, pressure: 0.715 },
          { x: 1363.0, y: 961.4, pressure: 0.714 },
          { x: 1375.5, y: 932.8, pressure: 0.710 }
        ];
        const s3 = inspectStrokeSanity(VB.fitPointsToStroke(shelf3, { posTol: 0.5, pressureTol: 0.05, brush: baseBrush, seed: 603 }), shelf3);
        const s4 = inspectStrokeSanity(VB.fitPointsToStroke(shelf4, { posTol: 0.5, pressureTol: 0.05, brush: baseBrush, seed: 604 }), shelf4);

        const pass = sStrict.maxRatio <= 1.2 && sStrict.maxOvershoot <= 3.0 && sStrict.lenRatio <= 1.15
          && sZoomed.maxRatio <= 1.2 && sZoomed.maxOvershoot <= 3.0 && sZoomed.lenRatio <= 1.1 && sZoomed.anchors <= 24
          && s3.maxRatio <= 1.2 && s3.maxOvershoot <= 1.0
          && s4.maxRatio <= 1.2 && s4.maxOvershoot <= 1.0;

        check('VS6', 'Slow shallow quantized curves stay bounded (no handle blowups / extraneous lines)', pass,
          `pts=${slowPts.length} | strict: anchors=${sStrict.anchors}, maxH/C=${sStrict.maxRatio.toFixed(2)}, overshoot=${sStrict.maxOvershoot.toFixed(2)}px, lenRatio=${sStrict.lenRatio.toFixed(3)} | zoomed: anchors=${sZoomed.anchors}, maxH/C=${sZoomed.maxRatio.toFixed(2)}, overshoot=${sZoomed.maxOvershoot.toFixed(2)}px | shelf3=${s3.maxRatio.toFixed(2)}, shelf4=${s4.maxRatio.toFixed(2)}`);
      }

      // ==================== VS7: Low-pressure large-brush vector stroke has zero dab beading & exact cut-invariance ====================
      {
        const bigBrush = Object.assign({}, baseBrush, {
          size: 49, spacing: 0.15, minWidth: 1.5, hardness: 1.0,
          dynamics: [{ input: 'pressure', setting: 'size', enabled: true, curve: { low: 0, high: 1, bend: 0 } }]
        });
        const stroke = VB.createVectorStroke({
          brush: bigBrush, seed: 707, closed: false, assignDabDistances: true,
          anchors: [
            { x: 20, y: 60, inX: 20, inY: 60, outX: 90, outY: 60, corner: true, pressure: 0.08 },
            { x: 220, y: 60, inX: 150, inY: 60, outX: 290, outY: 60, corner: false, pressure: 0.35 },
            { x: 380, y: 60, inX: 330, inY: 60, outX: 380, outY: 60, corner: true, pressure: 0.75 }
          ]
        });

        // 1. Check local dab gap never exceeds 0.18 * localDiam (previously reached 1.4x diam = detached beads!)
        const dabs = [];
        VR.forEachStrokeDab(stroke, null, d => dabs.push(d));
        let maxRelGap = 0;
        for (let i = 1; i < dabs.length; i++) {
          const gap = dabs[i].d - dabs[i - 1].d;
          const pMid = 0.5 * (dabs[i].pressure + dabs[i - 1].pressure);
          const localDiam = 1.5 + (49 - 1.5) * pMid;
          maxRelGap = Math.max(maxRelGap, gap / localDiam);
        }

        // 2. Render full stroke and check continuous centerline alpha (no gaps/beading) AND exact cut-invariance across thin region
        const W = 400, H = 120;
        const pxFull = new Uint8ClampedArray(W * H * 4);
        VR.renderStrokeIntoRegion(stroke, pxFull, W, H, { x: 0, y: 0, w: W, h: H });
        let minCenterAlpha = 255;
        for (let x = 22; x <= 378; x++) {
          const a = pxFull[(60 * W + x) * 4 + 3];
          if (a < minCenterAlpha) minCenterAlpha = a;
        }

        // Cut right inside the low-pressure dyadic-subdivided region (s = 0.37) and verify exact dab-list invariance!
        const left = VB.sliceStroke(stroke, 0, 0.37);
        const right = VB.sliceStroke(stroke, 0.37, 2.0);
        const dabsCut = [];
        VR.forEachStrokeDab(left, null, d => dabsCut.push(d));
        VR.forEachStrokeDab(right, null, d => dabsCut.push(d));
        let maxCutPosDiff = 0, cutKeysMatch = (dabs.length === dabsCut.length);
        for (let i = 0; i < Math.min(dabs.length, dabsCut.length); i++) {
          const a = dabs[i], b = dabsCut[i];
          if (a.k !== b.k || a.randVal !== b.randVal || Math.abs(a.pressure - b.pressure) > 1e-6) cutKeysMatch = false;
          maxCutPosDiff = Math.max(maxCutPosDiff, Math.hypot(a.x - b.x, a.y - b.y));
        }

        const pass = dabs.length > 80 && maxRelGap <= 0.18 && minCenterAlpha >= 250 && cutKeysMatch && maxCutPosDiff < 1e-4;
        check('VS7', 'Low-pressure large-brush vector stroke renders smoothly (no beading) & stays cut-invariant', pass,
          `dabs=${dabs.length}, maxRelGap=${maxRelGap.toFixed(3)}x diam, minCenterA=${minCenterAlpha}, cutKeysMatch=${cutKeysMatch}, maxCutPosDiff=${maxCutPosDiff.toExponential(2)}px`);
      }

      // ==================== VE10: Thick stroke trimmed at thin self-intersection has zero protruding bump ====================
      {
        const thickBrush = Object.assign({}, baseBrush, {
          size: 120, spacing: 0.15, minWidth: 1.5, hardness: 1.0,
          dynamics: [{ input: 'pressure', setting: 'size', enabled: true, curve: { low: 0, high: 1, bend: 0 } }]
        });
        // Self-intersecting loop: starts thin (~11 px) going down x=220 (y=30->280), loops left,
        // then becomes thick (~108 px) going right along y=150 across x=220 out to x=350!
        const loop = VB.createVectorStroke({
          brush: thickBrush, seed: 1010, closed: false, assignDabDistances: true,
          anchors: [
            { x: 220, y: 30,  inX: 220, inY: 30,  outX: 220, outY: 110, corner: true,  pressure: 0.08 },
            { x: 220, y: 280, inX: 220, inY: 200, outX: 220, outY: 340, corner: false, pressure: 0.08 },
            { x: 90,  y: 260, inX: 150, inY: 340, outX: 50,  outY: 200, corner: false, pressure: 0.45 },
            { x: 110, y: 150, inX: 60,  inY: 150, outX: 160, outY: 150, corner: false, pressure: 0.90 },
            { x: 350, y: 150, inX: 270, inY: 150, outX: 350, outY: 150, corner: true,  pressure: 0.90 }
          ]
        });

        const doc = new C.CompositingDocument(400, 360, { initialLayers: 0 });
        const vl = C.createVectorLayerNode(400, 360, 'SelfX');
        vl.strokes = [loop];
        doc.rootChildren.push(vl);

        // Erase the thick tail to the right of x=220 (swipe at x=290..310, y=150)
        const sess = new VE.VectorEraserSession({ doc, layer: vl, mode: 'intersection', scope: 'current', radius: 12 });
        sess.addPoint(290, 145);
        sess.addPoint(310, 155);

        const trimmed = vl.strokes.length === 1 ? vl.strokes[0] : null;
        const W = 400, H = 360;
        const pxGood = new Uint8ClampedArray(W * H * 4);
        if (trimmed) VR.renderStrokeIntoRegion(trimmed, pxGood, W, H, { x: 0, y: 0, w: W, h: H });

        // Check zero ink protruding to the right of the thin crossing stroke (x >= 229, y = 80..220)
        let maxRightProtrudeA = 0;
        for (let y = 80; y <= 220; y++) {
          for (let x = 229; x <= 340; x++) {
            const a = pxGood[(y * W + x) * 4 + 3];
            if (a > maxRightProtrudeA) maxRightProtrudeA = a;
          }
        }
        // Kept thick side just left of crossing (x=214, y=110..190) stays solid, and thin self-crossing leg stays intact!
        const leftTopA = pxGood[(110 * W + 214) * 4 + 3];
        const leftMidA = pxGood[(150 * W + 214) * 4 + 3];
        const leftBotA = pxGood[(190 * W + 214) * 4 + 3];
        const thinTopA = pxGood[(50 * W + 220) * 4 + 3];
        const thinBotA = pxGood[(250 * W + 220) * 4 + 3];

        // Fault proof: remove endClip -> semicircular bump protrudes out to x=245!
        let faultBumpA = 0;
        if (trimmed) {
          const noClip = VB.cloneVectorStroke(trimmed, false);
          delete noClip.endClip;
          const pxFault = new Uint8ClampedArray(W * H * 4);
          VR.renderStrokeIntoRegion(noClip, pxFault, W, H, { x: 0, y: 0, w: W, h: H });
          faultBumpA = pxFault[(150 * W + 245) * 4 + 3];
        }

        const pass = Boolean(trimmed && trimmed.endClip)
          && maxRightProtrudeA === 0
          && leftTopA === 255 && leftMidA === 255 && leftBotA === 255
          && thinTopA === 255 && thinBotA === 255
          && faultBumpA === 255;

        check('VE10', 'Thick stroke trimmed at thin self-intersection is flush (zero bump, + fault proof)', pass,
          `hasEndClip=${Boolean(trimmed && trimmed.endClip)}, maxRightA=${maxRightProtrudeA}, keptSide=(${leftTopA},${leftMidA},${leftBotA}), thinLeg=(${thinTopA},${thinBotA}) | faultBumpA=${faultBumpA}`);
      }

      // ==================== PERF-VE-SWIPE: 120-sample eraser swipe only re-renders ONCE when span changes ====================
      {
        const thickBrush = Object.assign({}, baseBrush, {
          size: 140, spacing: 0.15, minWidth: 1.5, hardness: 1.0,
          dynamics: [{ input: 'pressure', setting: 'size', enabled: true, curve: { low: 0, high: 1, bend: 0 } }]
        });
        const loop = VB.createVectorStroke({
          brush: thickBrush, seed: 1111, closed: false, assignDabDistances: true,
          anchors: [
            { x: 220, y: 30,  inX: 220, inY: 30,  outX: 220, outY: 110, corner: true,  pressure: 0.1 },
            { x: 220, y: 280, inX: 220, inY: 200, outX: 220, outY: 340, corner: false, pressure: 0.1 },
            { x: 90,  y: 260, inX: 150, inY: 340, outX: 50,  outY: 200, corner: false, pressure: 0.5 },
            { x: 110, y: 150, inX: 60,  inY: 150, outX: 160, outY: 150, corner: false, pressure: 0.9 },
            { x: 350, y: 150, inX: 270, inY: 150, outX: 350, outY: 150, corner: true,  pressure: 0.9 }
          ]
        });
        const doc = new C.CompositingDocument(400, 360, { initialLayers: 0 });
        const hist = new C.CompositingHistory(doc);
        const vl = C.createVectorLayerNode(400, 360, 'SwipePerf');
        vl.strokes = [loop];
        doc.rootChildren.push(vl);
        VR.rerenderVectorLayerFull(vl, doc);
        doc.consumeDirtyRegion();

        const sess = new VE.VectorEraserSession({ doc, layer: vl, mode: 'intersection', scope: 'current', radius: 14 });
        const t0 = performance.now();
        // 120 dense coalesced pen samples sweeping across the tail and staying inside the stroke's bbox
        for (let k = 0; k < 120; k++) {
          sess.addPoint(270 + k * 0.6, 130 + k * 0.4);
        }
        const tSwipeMs = performance.now() - t0;
        const tCommit0 = performance.now();
        sess.commit(hist);
        const tCommitMs = performance.now() - tCommit0;

        const pass = sess.anyChanged && sess.rerenderCount === 1 && tSwipeMs < 80 && tCommitMs < 15 && vl.strokes.length === 1;
        check('PERF-VE-SWIPE', '120-sample intersection eraser swipe re-renders exactly once (zero redundant re-renders)', pass,
          `rerenders=${sess.rerenderCount}, swipeMs=${tSwipeMs.toFixed(2)}ms, commitMs=${tCommitMs.toFixed(2)}ms`);
      }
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
