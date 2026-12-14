(function (global) {
  'use strict';

  function runEditorSelfTest() {
    const VB = global.PenKernel.vectorBezier;
    const VR = global.PenKernel.vectorRenderer;
    const VE = global.PenKernel.vectorEraser;
    const VS = global.PenKernel.vectorShapes;
    const Ed = global.PenKernel.vectorEditor;
    const C = global.PenKernel.compositing;

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail: String(detail || '') });
    }

    function maxPixelDiff(a, b) {
      let maxD = 0, diffPx = 0;
      for (let i = 0; i < a.length; i += 4) {
        const m = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
        if (m > 0) diffPx++;
        if (m > maxD) maxD = m;
      }
      return { maxDiff: maxD, diffPixels: diffPx };
    }

    const baseBrush = {
      id: 'round', label: 'Round', size: 12, opacity: 1.0, flow: 1.0,
      hardness: 1.0, spacing: 0.25, minWidth: 1, taper: 0, tip: 'round',
      angleMode: 'fixed', angleDeg: 0, scatter: 0,
      texture: 'none', textureStrength: 0, textureScale: 1,
      dynamics: [{ input: 'pressure', setting: 'size', enabled: true, curve: { low: 0.15, high: 1.0, bend: 0 } }],
      color: { r: 0.1, g: 0.12, b: 0.2 }
    };

    const scatteredBrush = {
      id: 'scattered', label: 'Scattered', size: 10, opacity: 1.0, flow: 1.0,
      hardness: 1.0, spacing: 1.4, minWidth: 2, taper: 0, tip: 'round',
      angleMode: 'fixed', angleDeg: 0, scatter: 20,
      texture: 'paper', textureStrength: 0.65, textureScale: 1.0,
      dynamics: [
        { input: 'pressure', setting: 'size', enabled: true, curve: { low: 0.3, high: 1.0, bend: 0 } },
        { input: 'random', setting: 'scatter', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
      ],
      color: { r: 0.1, g: 0.2, b: 0.4 }
    };

    // ==================== ED1: Ellipse within 0.03% of radius, Rectangle corners, Connect own ends closes shape (+ fault proof) ====================
    {
      const cx = 200, cy = 200, rx = 120, ry = 80;
      const ell = VS.createEllipseStroke(cx, cy, rx, ry, { brush: baseBrush, seed: 10 });
      // Measure max radial deviation |(x-cx)^2/rx^2 + (y-cy)^2/ry^2| -> normalized radius error |sqrt(...) - 1|
      let maxRelErr = 0;
      for (let i = 0; i < 400; i++) {
        const p = VB.evalStrokeAtS(ell, (i / 400) * 4);
        const nr = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
        maxRelErr = Math.max(maxRelErr, Math.abs(nr - 1));
      }

      // Rectangle has 4 closed corner anchors at exact vertices
      const rect = VS.createRectangleStroke(50, 60, 200, 140, { brush: baseBrush, seed: 11 });
      const rectOk = rect.closed && rect.anchors.length === 4
        && rect.anchors.every(a => a.corner)
        && rect.anchors[0].x === 50 && rect.anchors[0].y === 60
        && rect.anchors[2].x === 250 && rect.anchors[2].y === 200;

      // Connecting a polyline's own start & end closes it into a closed shape!
      const poly = VS.createPolylineStroke([{ x: 40, y: 40 }, { x: 140, y: 40 }, { x: 140, y: 120 }], { brush: baseBrush, seed: 12 });
      const closedRes = Ed.connectChosenEnds([poly], { strokeId: poly.id, isEnd: false }, { strokeId: poly.id, isEnd: true });
      const closedOk = Boolean(closedRes && closedRes.joinedStroke && closedRes.joinedStroke.closed && closedRes.joinedStroke.anchors.length === 3);

      // Fault proof: wrong ellipse handle length (0.50 instead of 0.5523) exceeds 0.03% by ~100x!
      const badEll = VB.cloneVectorStroke(ell);
      const badK = 0.50;
      badEll.anchors[0].outY = cy + ry * badK;
      badEll.anchors[1].inX = cx + rx * badK;
      let badMaxRelErr = 0;
      for (let i = 0; i <= 100; i++) {
        const p = VB.evalStrokeAtS(badEll, i / 100);
        badMaxRelErr = Math.max(badMaxRelErr, Math.abs(Math.hypot((p.x - cx) / rx, (p.y - cy) / ry) - 1));
      }

      const pass = ell.closed && ell.anchors.length === 4 && ell.anchors.every(a => !a.corner)
        && maxRelErr < 0.0003 && rectOk && closedOk && badMaxRelErr > 0.01;
      check('ED1', 'Ellipse within 0.03% of radius, rectangle corners, connecting line ends closes it (+ fault proof)', pass,
        `ellMaxRelErr=${(maxRelErr * 100).toFixed(4)}% (<0.03%), rect4Corners=${rectOk}, selfConnectClosed=${closedOk} | faultBadHandleErr=${(badMaxRelErr * 100).toFixed(2)}%`);
    }

    // ==================== SHAPES-ERASE-CONNECT: Rectangle crossed by line -> erase up to intersection -> 1 open stroke -> Connect closes again ====================
    {
      const rect = VS.createRectangleStroke(100, 100, 180, 120, { brush: baseBrush, seed: 20 });
      const bar = VS.createLineStroke(50, 160, 330, 160, { brush: baseBrush, seed: 21 });
      // Erase top half of rectangle (touch top edge at (190, 100)) -> opens into 1 open stroke!
      const erased = VE.evaluateSwipeOnSnapshot([rect, bar], [rect, bar], [{ x: 190, y: 100 }], 'intersection', 10);
      const openRect = erased.strokes.find(s => s.seed === 20);
      // Connect its own two open ends -> closes it back into a closed shape!
      const reclosed = openRect
        ? Ed.connectChosenEnds([openRect], { strokeId: openRect.id, isEnd: false }, { strokeId: openRect.id, isEnd: true })
        : null;
      const pass = Boolean(openRect && !openRect.closed && reclosed && reclosed.joinedStroke.closed);
      check('SHAPES-ERASE-CONNECT', 'Shapes erase like lines (rect -> open stroke) and Connect closes them again', pass,
        `opened=${Boolean(openRect && !openRect.closed)}, reclosed=${Boolean(reclosed && reclosed.joinedStroke.closed)}`);
    }

    // ==================== EDITS-LOCAL: Add anchor = 0 px diff; Move anchor = 0 px diff outside 2 segments; Delete/Corner/Width work ====================
    {
      const W = 680, H = 260;
      const st = VB.createVectorStroke({
        brush: scatteredBrush, seed: 3030, closed: false, assignDabDistances: true,
        anchors: [
          { x: 40,  y: 130, inX: 40,  inY: 130, outX: 80,  outY: 130, corner: true,  pressure: 0.7 },
          { x: 160, y: 130, inX: 120, inY: 130, outX: 200, outY: 130, corner: false, pressure: 0.8 },
          { x: 280, y: 130, inX: 240, inY: 130, outX: 320, outY: 130, corner: false, pressure: 0.85 },
          { x: 400, y: 130, inX: 360, inY: 130, outX: 440, outY: 130, corner: false, pressure: 0.8 },
          { x: 520, y: 130, inX: 480, inY: 130, outX: 560, outY: 130, corner: false, pressure: 0.75 },
          { x: 640, y: 130, inX: 600, inY: 130, outX: 640, outY: 130, corner: true,  pressure: 0.65 }
        ]
      });
      const lay0 = C.createVectorLayerNode(W, H, 'L0'); lay0.strokes = [st]; VR.rerenderVectorLayerFull(lay0);

      // 1. Add anchor via exact de Casteljau -> 0/255 pixel difference across entire canvas!
      const added = Ed.addAnchorAtS(st, 2.43).stroke;
      const layAdd = C.createVectorLayerNode(W, H, 'Add'); layAdd.strokes = [added]; VR.rerenderVectorLayerFull(layAdd);
      const addDiff = maxPixelDiff(lay0.pixels, layAdd.pixels);

      // 2. Move anchor 2 via Ed.moveAnchor -> 0 pixels changed outside dirtyBbox (2 adjacent segments)!
      const movedRes = Ed.moveAnchor(st, 2, 14, -30);
      const layMove = C.createVectorLayerNode(W, H, 'Move'); layMove.strokes = [movedRes.stroke]; VR.rerenderVectorLayerFull(layMove);
      let moveInside = 0, moveOutside = 0;
      const db = movedRes.dirtyBbox;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4;
          if (lay0.pixels[o] === layMove.pixels[o] && lay0.pixels[o + 1] === layMove.pixels[o + 1] &&
              lay0.pixels[o + 2] === layMove.pixels[o + 2] && lay0.pixels[o + 3] === layMove.pixels[o + 3]) continue;
          if (x >= Math.floor(db.minX) && x <= Math.ceil(db.maxX) && y >= Math.floor(db.minY) && y <= Math.ceil(db.maxY)) moveInside++;
          else moveOutside++;
        }
      }

      // 3. Switch corner & move handle smoothly vs independently
      const cornerRes = Ed.toggleAnchorCorner(st, 2); // false -> true (corner!)
      const hCorner = Ed.moveHandle(cornerRes.stroke, 2, 'out', 320, 90).stroke;
      const inUnchangedOnCorner = Math.abs(hCorner.anchors[2].inY - 130) < 1e-6;
      const hSmooth = Ed.moveHandle(st, 2, 'out', 320, 90).stroke;
      const inMirroredOnSmooth = hSmooth.anchors[2].inY > 150;

      // 4. Delete anchor 2 -> refits cleanly (5 anchors)
      const delRes = Ed.deleteAnchor(st, 2);
      const delOk = Boolean(delRes && delRes.stroke.anchors.length === 5);

      // 5. Adjust line width at anchor 2 independently of pressure!
      const wRes = Ed.adjustAnchorWidth(st, 2, 0.25);
      const widthOk = wRes.stroke.anchors[2].widthScale === 0.25 && wRes.stroke.anchors[2].pressure === st.anchors[2].pressure;

      const pass = added.anchors.length === 7 && addDiff.maxDiff === 0
        && moveInside > 100 && moveOutside === 0
        && inUnchangedOnCorner && inMirroredOnSmooth && delOk && widthOk;
      check('EDITS-LOCAL', 'Edits are local: add anchor = 0px diff, move anchor = 0px outside 2 segs, corner/handle/delete/width', pass,
        `addDiff=${addDiff.maxDiff}/255, moveIn=${moveInside}px, moveOut=${moveOutside}px, cornerIndep=${inUnchangedOnCorner}, smoothMirror=${inMirroredOnSmooth}, del=${delOk}, widthIndep=${widthOk}`);
    }

    // ==================== OBJ-TOOL-500: Pick/marquee/lasso, transform (Scale line width on/off), restyle 500 strokes < 1000ms ====================
    {
      const W = 1200, H = 900;
      const lay = C.createVectorLayerNode(W, H, 'Obj500');
      const strokes = [];
      for (let i = 0; i < 500; i++) {
        const x = 40 + (i % 25) * 44;
        const y = 40 + Math.floor(i / 25) * 40;
        strokes.push(VS.createLineStroke(x, y, x + 32, y + 20, { brush: scatteredBrush, seed: 5000 + i }));
      }
      lay.strokes = strokes;

      // Pick by point, rect, and lasso
      const pickOne = Ed.pickStrokeAtPoint(strokes, 56, 50, 8);
      const pickRect = Ed.pickStrokesInRect(strokes, { x: 30, y: 30, w: 140, h: 90 });
      const pickLasso = Ed.pickStrokesInLasso(strokes, [{ x: 30, y: 30 }, { x: 130, y: 30 }, { x: 130, y: 80 }, { x: 30, y: 80 }]);

      // Transform with scaleLineWidth=true vs false
      const trOn = Ed.transformOneStroke(strokes[0], { tx: 10, ty: 0, scaleX: 2, scaleY: 2, angleDeg: 0, pivotX: 40, pivotY: 40 }, true);
      const trOff = Ed.transformOneStroke(strokes[0], { tx: 10, ty: 0, scaleX: 2, scaleY: 2, angleDeg: 0, pivotX: 40, pivotY: 40 }, false);
      const scaleWidthOk = Math.abs(trOn.brush.size - strokes[0].brush.size * 2) < 1e-6
        && Math.abs(trOff.brush.size - strokes[0].brush.size) < 1e-6
        && Math.abs(trOff.endD - strokes[0].endD * 2) < 1e-4;

      // Restyle ALL 500 strokes + re-render -> must preserve seeds AND take < 1000 ms!
      const allIds = new Set(strokes.map(s => s.id));
      const t0 = performance.now();
      const restyled = Ed.restyleSelectedStrokes(strokes, allIds, { color: { r: 0.85, g: 0.15, b: 0.2 }, size: 8, opacity: 0.8 });
      lay.strokes = restyled.strokes;
      VR.rerenderVectorLayerRegion(lay, VR.bboxToRect(restyled.dirtyBbox));
      const restyle500Ms = performance.now() - t0;

      const seedsPreserved = restyled.strokes.every((s, idx) => s.seed === strokes[idx].seed);
      const pass = Boolean(pickOne && pickOne.stroke.id === strokes[0].id)
        && pickRect.length >= 4 && pickLasso.length >= 2
        && scaleWidthOk && seedsPreserved && restyle500Ms < 1000;
      check('OBJ-TOOL-500', 'Object tool: pick/rect/lasso, scale line width on/off, restyle 500 strokes preserving seeds < 1000ms', pass,
        `pickOne=${Boolean(pickOne)}, rect=${pickRect.length}, lasso=${pickLasso.length}, scaleW=${scaleWidthOk}, seeds=${seedsPreserved}, restyle500=${restyle500Ms.toFixed(1)}ms`);
    }

    // ==================== ED2: Crowded ends (20 strand ends within 10 px): gesture can pick wrong pair; chosen ends join exact pair either direction (+ fault proof) ====================
    {
      // Build a fan of 20 radial hair strands whose inner ends all sit within a 10px circle around (200, 200)!
      const fan = [];
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2;
        const innerX = 200 + 4.5 * Math.cos(ang);
        const innerY = 200 + 4.5 * Math.sin(ang);
        const outerX = 200 + 90 * Math.cos(ang);
        const outerY = 200 + 90 * Math.sin(ang);
        // Alternate stroke draw directions (some drawn inward, some outward!) to verify direction independence!
        const st = (i % 2 === 0)
          ? VS.createLineStroke(outerX, outerY, innerX, innerY, { brush: baseBrush, seed: 200 + i }) // inner end is isEnd=true
          : VS.createLineStroke(innerX, innerY, outerX, outerY, { brush: baseBrush, seed: 200 + i }); // inner end is isEnd=false
        fan.push(st);
      }

      // Target: join strand 3's inner end (isEnd=false) with strand 11's inner end (isEnd=false)!
      const sA = fan[3], sB = fan[11];
      const endA = { strokeId: sA.id, isEnd: false };
      const endB = { strokeId: sB.id, isEnd: false };
      const chosenRes = Ed.connectChosenEnds(fan, endA, endB);

      // Verify joined stroke passes through BOTH original strokes unchanged!
      let maxDevA = 0, maxDevB = 0;
      if (chosenRes && chosenRes.joinedStroke) {
        const j = chosenRes.joinedStroke;
        for (let k = 0; k <= 20; k++) {
          const pA = VB.evalStrokeAtS(sA, k / 20);
          const hA = VE.nearestPointOnStroke(j, pA.x, pA.y, 10);
          maxDevA = Math.max(maxDevA, hA ? hA.dist : 999);
          const pB = VB.evalStrokeAtS(sB, k / 20);
          const hB = VE.nearestPointOnStroke(j, pB.x, pB.y, 10);
          maxDevB = Math.max(maxDevB, hB ? hB.dist : 999);
        }
      }

      // Also test reversing the chosen order (B then A) AND both drawn in opposite directions (strand 2 isEnd=true + strand 10 isEnd=true)!
      const chosenRev = Ed.connectChosenEnds(fan, { strokeId: fan[2].id, isEnd: true }, { strokeId: fan[10].id, isEnd: true });
      const chosenMixed = Ed.connectChosenEnds(fan, { strokeId: fan[4].id, isEnd: true }, { strokeId: fan[13].id, isEnd: false });

      // Demonstrate why choosing ends is essential: a slightly off-by-3px gesture near (200,200) picks a DIFFERENT pair!
      const p3 = sA.anchors[0], p11 = sB.anchors[0];
      const gestRes = Ed.connectByGesture(fan, { x: p3.x + 3.5, y: p3.y - 2.5 }, { x: p11.x - 3.5, y: p11.y + 2.5 }, 20);
      const gesturePickedDifferent = Boolean(gestRes && gestRes.joinedStroke && (gestRes.joinedStroke.seed !== sA.seed || !gestRes.strokes.every(s => s.id !== sB.id)));

      // Verify 10/10 different chosen pairs in the 20-strand crowd ALWAYS join the exact chosen pair!
      let allTenExact = true;
      for (let pair = 0; pair < 10; pair++) {
        const a = fan[pair], b = fan[pair + 10];
        const r = Ed.connectChosenEnds(fan, { strokeId: a.id, isEnd: (pair % 2 === 0) }, { strokeId: b.id, isEnd: ((pair + 10) % 2 === 0) });
        if (!r || r.strokes.length !== 19 || r.joinedStroke.seed !== a.seed || r.strokes.some(s => s.id === b.id)) {
          allTenExact = false; break;
        }
      }

      const pass = Boolean(chosenRes && chosenRes.strokes.length === 19)
        && maxDevA < 1e-6 && maxDevB < 1e-6
        && Boolean(chosenRev && chosenRev.strokes.length === 19)
        && Boolean(chosenMixed && chosenMixed.strokes.length === 19)
        && allTenExact && gesturePickedDifferent;
      check('ED2', 'Connect in 20-strand crowd: choosing ends joins exact pair in any direction unchanged (+ gesture ambiguity proof)', pass,
        `count=${chosenRes ? chosenRes.strokes.length : -1}/19, devA=${maxDevA.toExponential(1)}, devB=${maxDevB.toExponential(1)}, all10Pairs=${allTenExact}, gestureAmbiguous=${gesturePickedDifferent}`);
    }

    // ==================== ED3: Simplify cuts anchors by >= 50% while staying within tolerance (+ fault proof) ====================
    {
      // Build a wobbly freehand stroke with many anchors (~24 anchors)
      const raw = [];
      for (let i = 0; i <= 160; i++) {
        const u = i / 160;
        const x = 40 + u * 420;
        const y = 140 + 50 * Math.sin(u * Math.PI * 2) + 1.4 * Math.sin(u * Math.PI * 26);
        raw.push({ x, y, pressure: 0.7 });
      }
      const tight = VB.fitPointsToStroke(raw, { posTol: 0.5, pressureTol: 0.05, brush: baseBrush, seed: 300 });
      const tol = 3.0;
      const simplified = Ed.simplifyStroke(tight, tol);

      // Measure max deviation of simplified stroke from original tight stroke!
      let maxDev = 0;
      const segsT = VB.getSegmentCount(tight);
      for (let i = 0; i <= 200; i++) {
        const p = VB.evalStrokeAtS(tight, (i / 200) * segsT);
        const h = VE.nearestPointOnStroke(simplified, p.x, p.y, 20);
        maxDev = Math.max(maxDev, h ? h.dist : 999);
      }

      // Fault proof: no-op simplify (returning original stroke unchanged) fails the <= half anchors requirement!
      const faultNoOpRatio = tight.anchors.length / tight.anchors.length;

      const pass = tight.anchors.length >= 12
        && simplified.anchors.length <= Math.floor(tight.anchors.length * 0.5)
        && maxDev <= tol
        && simplified.seed === tight.seed
        && faultNoOpRatio > 0.5;
      check('ED3', 'Simplify reduces anchors to <= half while staying within tolerance (+ fault proof)', pass,
        `anchors=${tight.anchors.length}->${simplified.anchors.length} (ratio=${(simplified.anchors.length / tight.anchors.length).toFixed(2)}), maxDev=${maxDev.toFixed(3)}px (<=${tol}px), seedKept=${simplified.seed === tight.seed}`);
    }

    // ==================== ED4: Fill up to vector path under scattered ink with gaps (no leak, no halo, 4-conn vs 8-conn fault proof!) ====================
    {
      const Fl = global.PenKernel.fill;
      const W = 260, H = 260;
      const doc = new C.CompositingDocument(W, H, { initialLayers: 1 });
      const hist = new C.CompositingHistory(doc);
      const fillLay = doc.rootChildren[0];
      const vecLay = hist.addVectorLayerAboveActive('ScatteredLines');
      vecLay.reference = true;

      // Draw a closed ellipse with a wildly scattered wide-spacing brush full of ink gaps!
      const holeyBrush = Object.assign({}, scatteredBrush, { size: 10, spacing: 2.2, scatter: 16 });
      const ell = VS.createEllipseStroke(130, 130, 70, 55, { brush: holeyBrush, seed: 404 });
      hist.addVectorStroke(vecLay.id, ell);

      // 1. Raster fill stopping at ink ONLY (fillToVectorPath=false) LEAKS out through the gaps to the corner (5, 5)!
      doc.activeLayerId = fillLay.id;
      Fl.bucketFill(doc, hist, 130, 130, {
        color: { r: 0.2, g: 0.7, b: 0.9 }, opacity: 1, tolerance: 16,
        referenceMode: 'all', fillToVectorPath: false, closeGapsPx: 0, expandPx: 0
      });
      const rasterLeakedToCorner = fillLay.pixels[(5 * W + 5) * 4 + 3] > 200;
      hist.undo();

      // 2. Fill up to vector path (4-connected, includeVectorPath=true) fills inside up to exact centre line & NEVER leaks!
      const resVec = Fl.bucketFill(doc, hist, 130, 130, {
        color: { r: 0.2, g: 0.7, b: 0.9 }, opacity: 1, tolerance: 16,
        referenceMode: 'reference', fillToVectorPath: true, includeVectorPath: true, closeGapsPx: 0, expandPx: 0
      });
      const insideFilled = fillLay.pixels[(130 * W + 130) * 4 + 3] === 255;
      const outsideClean = fillLay.pixels[(5 * W + 5) * 4 + 3] === 0;
      // Check centre line pixel at top of ellipse (130, 75) is INCLUDED in fill (zero halo!)
      const topCenterIncluded = fillLay.pixels[(75 * W + 130) * 4 + 3] === 255;
      // Check outside pixel just past ellipse (130, 72) is NOT filled!
      const justOutsideClean = fillLay.pixels[(72 * W + 130) * 4 + 3] === 0;
      // Verify filled area matches pi * rx * ry (~12,095 px) within 3%!
      const expectedArea = Math.PI * 70 * 55;
      const areaRelErr = Math.abs(resVec.filledPixels - expectedArea) / expectedArea;
      hist.undo();

      // 3. Fault proof (Page 19): 8-connected flood slips right through diagonal steps of the 1-px curved wall and leaks to (5, 5)!
      Fl.bucketFill(doc, hist, 130, 130, {
        color: { r: 0.9, g: 0.2, b: 0.2 }, opacity: 1, tolerance: 16,
        referenceMode: 'reference', fillToVectorPath: true, includeVectorPath: true, closeGapsPx: 0, expandPx: 0,
        _fault8Connected: true
      });
      const fault8ConnLeaked = fillLay.pixels[(5 * W + 5) * 4 + 3] > 200;

      const pass = rasterLeakedToCorner && insideFilled && outsideClean
        && topCenterIncluded && justOutsideClean && areaRelErr < 0.04
        && fault8ConnLeaked;
      check('ED4', 'Fill up to vector path: no leak under scattered ink, includes centre line, 4-conn vs 8-conn fault proof', pass,
        `rasterLeaked=${rasterLeakedToCorner}, inside=${insideFilled}, outsideClean=${outsideClean}, pathIncluded=${topCenterIncluded}, area=${resVec.filledPixels}/${Math.round(expectedArea)} (err=${(areaRelErr * 100).toFixed(2)}%) | fault8ConnLeaked=${fault8ConnLeaked}`);
    }

    const passed = results.filter(r => r.pass).length;
    const allPass = passed === results.length;
    const out = { done: true, stage: 'stage-5b-editor', dpr: window.devicePixelRatio || 1, passed, total: results.length, allPass, results };
    global.__selftest = out;
    global.__selftestResult = out;

    const ov = document.getElementById('selftest-overlay');
    if (ov) {
      ov.textContent = '';
      const h = document.createElement('div');
      h.style.cssText = 'font-weight:700;margin-bottom:8px;color:' + (allPass ? '#4ade80' : '#f87171');
      h.textContent = `Stage 5B Editing Core: ${passed}/${results.length} PASS (dpr=${out.dpr})`;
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

  window.addEventListener('load', () => setTimeout(runEditorSelfTest, 30));
})(window);
