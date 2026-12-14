(function (global) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  if (!params.has('selftest')) return;

  function runSelfTest() {
    const app = global.__stage5BApp;
    const C = global.PenKernel.compositing;
    const VB = global.PenKernel.vectorBezier;
    const VR = global.PenKernel.vectorRenderer;
    const VE = global.PenKernel.vectorEraser;
    const VS = global.PenKernel.vectorShapes;
    const Ed = global.PenKernel.vectorEditor;
    const Fl = global.PenKernel.fill;
    const Ora = global.PenKernel.openraster;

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

    function resetToDoc(w, h, name) {
      const ids = app.docManager.sessions.map(s => s.id);
      for (const id of ids) app.docManager.closeImmediate(id);
      app.docManager.createDocument({ width: w, height: h, initialLayers: 1, name: name || 'Test5B', background: 'white' });
      app.syncActiveSession();
    }

    (async function () {
      const dpr = window.devicePixelRatio || 1;
      const roundCfg = Object.assign({}, app.brushConfigs.round, { size: 10, opacity: 1, hardness: 1 });
      const scatteredCfg = {
        id: 'scattered', label: 'Scattered', size: 12, opacity: 1, flow: 1, hardness: 0.7, spacing: 2.0,
        minWidth: 2, taper: 0, tip: 'round', angleMode: 'fixed', angleDeg: 0, scatter: 14,
        texture: 'paper', textureStrength: 0.6, textureScale: 1,
        dynamics: [{ input: 'random', setting: 'scatter', enabled: true, curve: { low: 0, high: 1, bend: 0 } }],
        color: { r: 0.06, g: 0.06, b: 0.1 }
      };

      // ==================== 1. WF-5B: Full Stage 5B Workflow ====================
      {
        resetToDoc(700, 520, 'Workflow5B');
        const doc = app.getDoc();
        const hist = app.getHistory();
        const flatLay = doc.rootChildren[0];
        const vecLay = app.addVectorLayer('Ink5B');
        hist.setNodeProp(vecLay.id, 'reference', true);

        // 1. Panel border (Rectangle) + speech balloon (Ellipse) + scattered closed shape
        const border = VS.createRectangleStroke(20, 20, 660, 480, { brush: roundCfg, color: { r: 0.05, g: 0.05, b: 0.08 }, seed: 101 });
        const balloon = VS.createEllipseStroke(210, 170, 95, 65, { brush: roundCfg, color: { r: 0.05, g: 0.05, b: 0.08 }, seed: 102 });
        const scatEll = VS.createEllipseStroke(490, 220, 85, 65, { brush: scatteredCfg, color: { r: 0.05, g: 0.05, b: 0.08 }, seed: 103 });
        hist.addVectorStroke(vecLay.id, border);
        hist.addVectorStroke(vecLay.id, balloon);
        hist.addVectorStroke(vecLay.id, scatEll);

        // 2. Object tool: select balloon, transform (move +20, +10), restyle to thinner brush preserving seed!
        app.setTool('object');
        app.setObjectSelectedIds([balloon.id]);
        const origBalloonSeed = balloon.seed;
        app.setObjectScaleLineWidth(false);
        app.startObjectTransform();
        const trState = { tx: 20, ty: 10 };
        // Apply move via sidebar input event simulation
        const txEl = document.getElementById('tr-x-num'), tyEl = document.getElementById('tr-y-num');
        txEl.value = '20'; txEl.dispatchEvent(new Event('change'));
        tyEl.value = '10'; tyEl.dispatchEvent(new Event('change'));
        app.applyTransform();
        app.setTool('object');
        app.setObjectSelectedIds([balloon.id]);
        app.applyObjectRestyle({ size: 5, color: { r: 0.12, g: 0.12, b: 0.45 } });
        const movedBalloon = vecLay.strokes.find(s => s.id === balloon.id);
        const balloonMovedOk = Boolean(movedBalloon && movedBalloon.seed === origBalloonSeed && movedBalloon.brush.size === 5 && Math.abs(movedBalloon.anchors[0].x - (210 + 95 + 20)) < 1.0);

        // 3. Control Point tool: add anchor, move anchor, toggle corner, thin line end!
        const chinLine = VB.createVectorStroke({
          brush: roundCfg, seed: 104, closed: false, assignDabDistances: true,
          anchors: [
            { x: 100, y: 360, inX: 100, inY: 360, outX: 150, outY: 420, corner: true, pressure: 0.8 },
            { x: 260, y: 400, inX: 210, inY: 430, outX: 310, outY: 370, corner: false, pressure: 0.8 },
            { x: 380, y: 360, inX: 350, inY: 390, outX: 380, outY: 360, corner: true, pressure: 0.8 }
          ]
        });
        hist.addVectorStroke(vecLay.id, chinLine);
        const addedChin = Ed.addAnchorAtS(chinLine, 0.5).stroke;
        const movedChin = Ed.moveAnchor(addedChin, 1, 0, -18).stroke;
        const cornerChin = Ed.toggleAnchorCorner(movedChin, 2).stroke;
        const thinnedChin = Ed.adjustAnchorWidth(cornerChin, cornerChin.anchors.length - 1, 0.2).stroke;
        hist.replaceVectorStrokes(vecLay.id, vecLay.strokes.map(s => s.id === chinLine.id ? thinnedChin : s));

        // 4. Simplify a wobbly line
        const wobPts = [];
        for (let i = 0; i <= 120; i++) {
          const u = i / 120;
          wobPts.push({ x: 80 + u * 300, y: 455 + 1.5 * Math.sin(u * Math.PI * 20), pressure: 0.7 });
        }
        const wob = VB.fitPointsToStroke(wobPts, { posTol: 0.5, pressureTol: 0.05, brush: roundCfg, seed: 105 });
        hist.addVectorStroke(vecLay.id, wob);
        app.setObjectSelectedIds([wob.id]);
        app.simplifySelectedStrokes(3.0);
        const simpWob = vecLay.strokes.find(s => s.id === wob.id);
        const simpOk = Boolean(simpWob && simpWob.anchors.length <= Math.floor(wob.anchors.length * 0.5));

        // 5. On pixel layer below, Fill up to vector path inside balloon & inside scattered ellipse!
        doc.activeLayerId = flatLay.id;
        const fillBalloon = Fl.bucketFill(doc, hist, 230, 180, {
          color: { r: 0.98, g: 0.95, b: 0.65 }, opacity: 1, tolerance: 16,
          referenceMode: 'reference', fillToVectorPath: true, includeVectorPath: true, closeGapsPx: 0, expandPx: 0
        });
        const fillScat = Fl.bucketFill(doc, hist, 490, 220, {
          color: { r: 0.55, g: 0.85, b: 0.98 }, opacity: 1, tolerance: 16,
          referenceMode: 'reference', fillToVectorPath: true, includeVectorPath: true, closeGapsPx: 0, expandPx: 0
        });
        const outsideLeak = flatLay.pixels[(40 * 700 + 40) * 4 + 3];

        // 6. Save .ora & reopen -> verify every stroke, widthScale, and flat pixel matches 0/255!
        const saved = await Ora.writeOra(doc);
        const opened = await Ora.readOra(saved.bytes);
        const reVec = opened.doc.rootChildren.find(n => n.name === 'Ink5B');
        const reFlat = opened.doc.rootChildren.find(n => n.name === flatLay.name);
        const vecDiff = reVec ? maxPixelDiff(vecLay.pixels, reVec.pixels).maxDiff : 999;
        const flatDiff = reFlat ? maxPixelDiff(flatLay.pixels, reFlat.pixels).maxDiff : 999;
        const reThin = reVec ? reVec.strokes.find(s => s.seed === 104) : null;
        const widthPreserved = Boolean(reThin && Math.abs(reThin.anchors[reThin.anchors.length - 1].widthScale - 0.2) < 1e-6);

        const pass = balloonMovedOk && simpOk && fillBalloon.filledPixels > 12000 && fillScat.filledPixels > 12000
          && outsideLeak === 0 && vecDiff === 0 && flatDiff === 0 && widthPreserved;
        check('WF-5B', 'Spec 5B full workflow (shapes, object move+restyle, control pts+width, simplify, fill-to-vec, save/reopen)', pass,
          `balloon=${balloonMovedOk}, simp=${wob.anchors.length}->${simpWob ? simpWob.anchors.length : '?'}, fillB=${fillBalloon.filledPixels}, fillS=${fillScat.filledPixels}, leak=${outsideLeak}, reopenDiff(vec=${vecDiff},flat=${flatDiff}), widthSaved=${widthPreserved}`);
      }

      // ==================== 2. SHAPES-PIXEL-AND-VECTOR ====================
      {
        resetToDoc(400, 300, 'ShapesPV');
        const doc = app.getDoc();
        const hist = app.getHistory();
        const pixLay = doc.rootChildren[0];
        const stPix = VS.createRectangleStroke(40, 40, 120, 80, { brush: roundCfg, color: { r: 0.8, g: 0.1, b: 0.1 }, seed: 201 });
        doc.activeLayerId = pixLay.id;
        app.commitShapeStroke(stPix);
        const pixDrawn = pixLay.pixels[(40 * 400 + 80) * 4 + 3] > 200;
        app.doUndo();
        const pixUndone = pixLay.pixels[(40 * 400 + 80) * 4 + 3] === 0;

        // Vector rectangle crossed by line -> erase up to intersection -> 1 open stroke -> Connect closes it!
        const vecLay = app.addVectorLayer('ShapeVec');
        const stVec = VS.createRectangleStroke(60, 60, 180, 120, { brush: roundCfg, color: { r: 0.1, g: 0.1, b: 0.1 }, seed: 202 });
        const bar = VS.createLineStroke(20, 120, 280, 120, { brush: roundCfg, color: { r: 0.1, g: 0.1, b: 0.1 }, seed: 203 });
        hist.addVectorStroke(vecLay.id, stVec);
        hist.addVectorStroke(vecLay.id, bar);
        const er = VE.evaluateSwipeOnSnapshot(vecLay.strokes, vecLay.strokes, [{ x: 150, y: 60 }], 'intersection', 10);
        const openR = er.strokes.find(s => s.seed === 202);
        const reclosed = openR ? Ed.connectChosenEnds([openR], { strokeId: openR.id, isEnd: false }, { strokeId: openR.id, isEnd: true }) : null;

        const pass = pixDrawn && pixUndone && Boolean(openR && !openR.closed) && Boolean(reclosed && reclosed.joinedStroke.closed);
        check('SHAPES-PIXEL-AND-VECTOR', 'Shapes paint on pixel layers (with undo) & act as ordinary erasable/connectable vector strokes', pass,
          `pixDrawn=${pixDrawn}, pixUndone=${pixUndone}, rectOpened=${Boolean(openR && !openR.closed)}, reclosed=${Boolean(reclosed && reclosed.joinedStroke.closed)}`);
      }

      // ==================== 3. CROWDED-ENDS-5B (20 strand ends within 10 px via app Control Point Connect) ====================
      {
        resetToDoc(400, 400, 'Crowd5B');
        const doc = app.getDoc();
        const hist = app.getHistory();
        const vecLay = app.addVectorLayer('Hair');
        const fan = [];
        for (let i = 0; i < 20; i++) {
          const ang = (i / 20) * Math.PI * 2;
          const ix = 200 + 4.5 * Math.cos(ang), iy = 200 + 4.5 * Math.sin(ang);
          const ox = 200 + 95 * Math.cos(ang), oy = 200 + 95 * Math.sin(ang);
          fan.push((i % 2 === 0)
            ? VS.createLineStroke(ox, oy, ix, iy, { brush: roundCfg, seed: 300 + i })
            : VS.createLineStroke(ix, iy, ox, oy, { brush: roundCfg, seed: 300 + i }));
        }
        hist.replaceVectorStrokes(vecLay.id, fan);
        app.setTool('points');
        app.setControlPointMode('select-ends');

        // Pick strand 2 (isEnd=true) and strand 13 (isEnd=false) -> Connect via app command -> undo -> try another pair!
        app.setControlPointSelectedEnds([{ strokeId: fan[2].id, isEnd: true }, { strokeId: fan[13].id, isEnd: false }]);
        const ok1 = app.connectSelectedControlPointEnds();
        const countAfter = vecLay.strokes.length;
        const joinedFound = vecLay.strokes.some(s => s.seed === fan[2].seed) && !vecLay.strokes.some(s => s.seed === fan[13].seed);
        app.doUndo();
        const undoRestored = vecLay.strokes.length === 20;

        check('CROWDED-ENDS-5B', 'Crowded 20-strand fan within 10 px: Control Point choose-ends Connect joins exact pair in 1 undo step',
          ok1 && countAfter === 19 && joinedFound && undoRestored,
          `connected=${ok1}, strokes=${countAfter}/19, exactPair=${joinedFound}, undo=${undoRestored}`);
      }

      // ==================== 4. FILL-NO-HALO-5B (Zero paper halo under scattered ink + zero leak) ====================
      {
        resetToDoc(300, 300, 'FillHalo5B');
        const doc = app.getDoc();
        const hist = app.getHistory();
        const flatLay = doc.rootChildren[0];
        const vecLay = app.addVectorLayer('ScatLine');
        vecLay.reference = true;
        const ell = VS.createEllipseStroke(150, 150, 75, 60, { brush: scatteredCfg, color: { r: 0.05, g: 0.05, b: 0.08 }, seed: 400 });
        hist.addVectorStroke(vecLay.id, ell);
        doc.activeLayerId = flatLay.id;
        const res = Fl.bucketFill(doc, hist, 150, 150, {
          color: { r: 0.15, g: 0.55, b: 0.85 }, opacity: 1, tolerance: 16,
          referenceMode: 'reference', fillToVectorPath: true, includeVectorPath: true, closeGapsPx: 0, expandPx: 0
        });
        doc.markDirty({ x: 0, y: 0, w: 300, h: 300 });
        app.flushDirtyDocument();

        // Check composite over white paper: ZERO white halo pixels inside the ellipse (r_norm <= 0.99)!
        let whiteHaloPx = 0;
        for (let y = 90; y <= 210; y++) {
          for (let x = 75; x <= 225; x++) {
            const rn = Math.hypot((x - 150) / 75, (y - 150) / 60);
            if (rn > 0.98) continue;
            const c = doc.sampleCompositePixel(x, y, true);
            if (c[0] > 235 && c[1] > 235 && c[2] > 235) whiteHaloPx++;
          }
        }
        const cornerClean = flatLay.pixels[(5 * 300 + 5) * 4 + 3] === 0;
        check('FILL-NO-HALO-5B', 'Fill up to vector path under scattered ink: zero leaks & zero paper-coloured halo inside',
          res.filledPixels > 12000 && cornerClean && whiteHaloPx === 0,
          `filled=${res.filledPixels}, cornerClean=${cornerClean}, whiteHaloPx=${whiteHaloPx}`);
      }

      // ==================== 5. PERF-5B: Anchor drag on long stroke inside 2000-stroke 4000x3000 layer at 2.5x + restyle 500 strokes + 0 hotkey conflicts ====================
      {
        resetToDoc(4000, 3000, 'Perf5B');
        const doc = app.getDoc();
        const vl = app.addVectorLayer('2000Vec');
        const strokes = [];
        for (let r = 0; r < 40; r++) {
          for (let c = 0; c < 50; c++) {
            const x0 = 40 + c * 78, y0 = 40 + r * 72;
            strokes.push(VS.createLineStroke(x0, y0, x0 + 60, y0 + 24, { brush: roundCfg, seed: r * 50 + c + 1 }));
          }
        }
        // Add a long 12-segment stroke to drag an anchor on
        const longAnchors = [];
        for (let i = 0; i <= 12; i++) {
          const x = 300 + i * 240, y = 1200 + (i % 2 ? -60 : 60);
          longAnchors.push({ x, y, inX: x - 60, inY: y, outX: x + 60, outY: y, corner: false, pressure: 0.8 });
        }
        const longSt = VB.createVectorStroke({ brush: scatteredCfg, seed: 9999, closed: false, assignDabDistances: true, anchors: longAnchors });
        strokes.push(longSt);
        vl.strokes = strokes;
        VR.rerenderVectorLayerFull(vl, doc);
        app.flushDirtyDocument();

        const view = app.getView();
        view.setActualPixels(app.viewCanvas.width, app.viewCanvas.height);
        view.setZoomAbout(2.5, app.viewCanvas.width * 0.5, app.viewCanvas.height * 0.5);
        app.setVectorPaths({ show: true, color: '#ff5a1f', scope: 'current' });

        // Drag anchor 6 across 20 frames!
        const dragTimes = [];
        let curSt = longSt;
        for (let f = 0; f < 20; f++) {
          const t0 = performance.now();
          const res = Ed.moveAnchor(curSt, 6, 4, -3);
          vl.strokes[vl.strokes.length - 1] = res.stroke;
          VR.rerenderVectorLayerRegion(vl, VR.bboxToRect(res.dirtyBbox), doc);
          app.flushDirtyDocument();
          app.drawPersistentOverlay();
          curSt = res.stroke;
          dragTimes.push(performance.now() - t0);
        }
        dragTimes.sort((a, b) => a - b);
        const dragMed = dragTimes[Math.floor(dragTimes.length * 0.5)];
        const dragMax = dragTimes[dragTimes.length - 1];

        // Restyle 500 selected strokes!
        const ids500 = new Set(strokes.slice(0, 500).map(s => s.id));
        const tR0 = performance.now();
        const r500 = Ed.restyleSelectedStrokes(vl.strokes, ids500, { size: 6, color: { r: 0.7, g: 0.1, b: 0.2 } });
        vl.strokes = r500.strokes;
        VR.rerenderVectorLayerRegion(vl, VR.bboxToRect(r500.dirtyBbox), doc);
        const restyle500Ms = performance.now() - tR0;

        const hkConflicts = app.hotkeys.getConflicts().length;
        const pass = dragMed < 16.7 && restyle500Ms < 1000 && hkConflicts === 0;
        check('PERF-5B', '4000×3000 2000-stroke layer at 2.5×: anchor drag < 16.7ms, restyle 500 < 1000ms, 0 hotkey conflicts', pass,
          `anchorDrag(med=${dragMed.toFixed(2)}ms,max=${dragMax.toFixed(2)}ms), restyle500=${restyle500Ms.toFixed(1)}ms, hkConflicts=${hkConflicts}`);
      }

      // Restore clean default doc
      resetToDoc(1920, 1080, 'Untitled 1');
      app.setVectorPaths({ show: false });

      const passed = results.filter(r => r.pass).length;
      const allPass = passed === results.length;
      const out = { done: true, stage: 'stage-5b', dpr, passed, total: results.length, allPass, results };
      global.__selftest = out;
      global.__selftestResult = out;

      const ov = document.getElementById('selftest-overlay');
      if (ov) {
        ov.style.display = 'block';
        ov.textContent = '';
        const h = document.createElement('div');
        h.style.cssText = 'font-weight:700;margin-bottom:6px;color:' + (allPass ? '#4ade80' : '#f87171');
        h.textContent = `Stage 5B Self-Test: ${passed}/${results.length} PASS (dpr=${dpr})`;
        ov.appendChild(h);
        for (const r of results) {
          const line = document.createElement('div');
          line.className = r.pass ? 'st-pass' : 'st-fail';
          line.textContent = `${r.pass ? 'PASS' : 'FAIL'} [${r.id}] ${r.name} — ${r.detail}`;
          ov.appendChild(line);
        }
      }
      console.log(`SELFTEST ${passed}/${results.length}`);
    })().catch(err => {
      const failObj = { done: true, stage: 'stage-5b', allPass: false, passed: 0, total: 1, results: [{ id: 'ERR', name: 'Uncaught selftest error', pass: false, detail: String(err && err.stack || err) }] };
      global.__selftest = failObj;
      global.__selftestResult = failObj;
    });
  }

  if (global.__penAppReady) setTimeout(runSelfTest, 40);
  else window.addEventListener('load', () => setTimeout(runSelfTest, 80));
})(window);
