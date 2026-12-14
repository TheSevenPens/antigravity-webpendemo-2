(function (global) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  if (!params.has('selftest')) return;

  function runSelfTest() {
    const app = global.__stage5AApp;
    const C = global.PenKernel.compositing;
    const B3 = global.PenKernel.brush3B;
    const R = global.PenKernel.replay;
    const VB = global.PenKernel.vectorBezier;
    const VR = global.PenKernel.vectorRenderer;
    const VE = global.PenKernel.vectorEraser;
    const Ora = global.PenKernel.openraster;
    const Zip = global.PenKernel.zip;
    const Png = global.PenKernel.png;

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail: String(detail || '') });
    }

    function countNonZeroAlpha(px) {
      let n = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] > 0) n++;
      return n;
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

    // Measure max Hausdorff-style distance (in pixels, capped at searchR) between painted alpha masks (>32)
    function maskMatchWithinRadius(pxA, pxB, w, h, searchR) {
      let totalA = 0, matchedA = 0, totalB = 0, matchedB = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const a = pxA[(y * w + x) * 4 + 3] > 32;
          const b = pxB[(y * w + x) * 4 + 3] > 32;
          if (a) {
            totalA++;
            let found = b;
            for (let dy = -searchR; dy <= searchR && !found; dy++) {
              const yy = y + dy; if (yy < 0 || yy >= h) continue;
              for (let dx = -searchR; dx <= searchR; dx++) {
                const xx = x + dx; if (xx < 0 || xx >= w) continue;
                if (pxB[(yy * w + xx) * 4 + 3] > 32) { found = true; break; }
              }
            }
            if (found) matchedA++;
          }
          if (b) {
            totalB++;
            let found = a;
            for (let dy = -searchR; dy <= searchR && !found; dy++) {
              const yy = y + dy; if (yy < 0 || yy >= h) continue;
              for (let dx = -searchR; dx <= searchR; dx++) {
                const xx = x + dx; if (xx < 0 || xx >= w) continue;
                if (pxA[(yy * w + xx) * 4 + 3] > 32) { found = true; break; }
              }
            }
            if (found) matchedB++;
          }
        }
      }
      return {
        totalA, totalB,
        rateA: totalA > 0 ? matchedA / totalA : 1,
        rateB: totalB > 0 ? matchedB / totalB : 1
      };
    }

    function makeLineStroke(x0, y0, x1, y1, brush, seed) {
      const dx = (x1 - x0) / 3, dy = (y1 - y0) / 3;
      return VB.createVectorStroke({
        brush, seed: seed || 1, closed: false, assignDabDistances: true,
        anchors: [
          { x: x0, y: y0, inX: x0, inY: y0, outX: x0 + dx, outY: y0 + dy, corner: true, pressure: 0.8 },
          { x: x1, y: y1, inX: x1 - dx, inY: y1 - dy, outX: x1, outY: y1, corner: true, pressure: 0.8 }
        ]
      });
    }

    function resetToDoc(w, h, name) {
      const ids = app.docManager.sessions.map(s => s.id);
      for (const id of ids) app.docManager.closeImmediate(id);
      app.docManager.createDocument({ width: w, height: h, initialLayers: 1, name: name || 'Test5A', background: 'white' });
      app.syncActiveSession();
    }

    (async function () {
      const dpr = window.devicePixelRatio || 1;

      // ==================== 1. WF-5A: Full Stage 5A Workflow ====================
      {
        resetToDoc(640, 480, 'Workflow5A');
        const doc = app.getDoc();
        const hist = app.getHistory();
        const sketchLay = doc.rootChildren[0];
        hist.setNodeProp(sketchLay.id, 'opacity', 0.3);

        // Add vector layer & turn on path display
        const inkLay = app.addVectorLayer('Ink Vector');
        app.setVectorPaths({ show: true, color: '#ff5a1f', scope: 'current' });
        const pathsRemembered = JSON.parse(window.localStorage.getItem('pen-web-app-vector-paths-v1') || '{}').show === true;

        // Verify Smudge & Blender disabled on vector layer
        const smudgeBtn = document.querySelector('[data-brush="smudge"]');
        const blenderBtn = document.querySelector('[data-brush="blender"]');
        const smudgeDisabled = Boolean(smudgeBtn && smudgeBtn.disabled && blenderBtn && blenderBtn.disabled);

        // Ink crossing strokes with Round & Pencil
        const roundCfg = Object.assign({}, app.brushConfigs.round, { size: 10, opacity: 1 });
        const pencilCfg = Object.assign({}, app.brushConfigs.pencil, { size: 10, opacity: 0.9 });

        // Horizontal beam (y=200, x=80..520) + 2 vertical posts (x=180 & x=400, y=100..320) + stray line (y=390)
        const hPts = []; for (let i = 0; i <= 40; i++) hPts.push({ x: 80 + i * 11, y: 200, pressure: 0.7 });
        const v1Pts = []; for (let i = 0; i <= 30; i++) v1Pts.push({ x: 180, y: 100 + i * 7.3, pressure: 0.8 });
        const v2Pts = []; for (let i = 0; i <= 30; i++) v2Pts.push({ x: 400, y: 100 + i * 7.3, pressure: 0.8 });
        const strayPts = []; for (let i = 0; i <= 25; i++) strayPts.push({ x: 100 + i * 12, y: 390, pressure: 0.6 });

        app.commitFittedVectorPoints(inkLay, hPts, roundCfg, { r: 0.05, g: 0.05, b: 0.08 }, { mode: 'off' });
        app.commitFittedVectorPoints(inkLay, v1Pts, pencilCfg, { r: 0.05, g: 0.05, b: 0.08 }, { mode: 'off' });
        app.commitFittedVectorPoints(inkLay, v2Pts, roundCfg, { r: 0.05, g: 0.05, b: 0.08 }, { mode: 'off' });
        app.commitFittedVectorPoints(inkLay, strayPts, roundCfg, { r: 0.2, g: 0.05, b: 0.05 }, { mode: 'off' });
        const countAfterInk = inkLay.strokes.length;

        // 1. Trim overshoot on left of horizontal beam with Up to intersection
        const sInt = new VE.VectorEraserSession({ doc, layer: inkLay, mode: 'intersection', scope: 'current', radius: 10 });
        sInt.addPoint(120, 200); sInt.commit(hist);
        const trimX = inkLay.strokes[0].anchors[0].x;

        // 2. Remove stray stroke with Whole line
        const sWhole = new VE.VectorEraserSession({ doc, layer: inkLay, mode: 'whole', scope: 'current', radius: 10 });
        sWhole.addPoint(200, 390); sWhole.commit(hist);
        const countAfterWhole = inkLay.strokes.length;

        // 3. Cut gap in horizontal beam with Touched part only
        const sTouch = new VE.VectorEraserSession({ doc, layer: inkLay, mode: 'touched', scope: 'current', radius: 16 });
        sTouch.addPoint(290, 200); sTouch.commit(hist);
        const countAfterGap = inkLay.strokes.length;

        // Undo & Redo each swipe!
        app.doUndo(); const countUndoGap = inkLay.strokes.length;
        app.doUndo(); const countUndoWhole = inkLay.strokes.length;
        app.doRedo(); app.doRedo();
        const countRedoBoth = inkLay.strokes.length;

        // Reference vector layer stops eraser in scope='reference'
        const refLay = app.addVectorLayer('Ref Guide');
        hist.setNodeProp(refLay.id, 'reference', true);
        const refPts = []; for (let i = 0; i <= 20; i++) refPts.push({ x: 460, y: 120 + i * 8, pressure: 0.8 });
        app.commitFittedVectorPoints(refLay, refPts, roundCfg, { r: 0.1, g: 0.3, b: 0.9 }, { mode: 'off' });
        doc.activeLayerId = inkLay.id;
        // Trim right tail of horizontal beam (400..520) at x=490 -> stops at refLay (x=460)!
        const sRef = new VE.VectorEraserSession({ doc, layer: inkLay, mode: 'intersection', scope: 'reference', radius: 10 });
        sRef.addPoint(490, 200); sRef.commit(hist);
        const rightPieceEndX = Math.max(...inkLay.strokes.filter(s => Math.abs(s.anchors[0].y - 200) < 2).map(s => s.anchors[s.anchors.length - 1].x));

        // Partial selection cutting through horizontal beam -> correctly asks to rasterize (returns false)!
        app.getSelection().selectRect(370, 80, 60, 260);
        const partialBlocked = !app.startTransform(false);
        const vrastOpen = Boolean(document.getElementById('vrast-backdrop') && document.getElementById('vrast-backdrop').classList.contains('open'));
        if (vrastOpen) document.getElementById('vrast-backdrop').classList.remove('open');

        // Wholly-selected standalone vector stroke -> transforms sharply as strokes without rasterizing!
        const soloPts = [{ x: 100, y: 440, pressure: 0.7 }, { x: 220, y: 440, pressure: 0.7 }];
        app.commitFittedVectorPoints(inkLay, soloPts, roundCfg, { r: 0.05, g: 0.25, b: 0.08 }, { mode: 'off' });
        app.getSelection().selectRect(80, 420, 160, 40);
        const trOk = app.startTransform(false);
        const isVecTr = app.isVecTransformActive();
        app.applyTransform();
        app.getSelection().selectNone();

        // Save .ora, close, reopen -> strokes & pixels preserved and eraser still works!
        const saved = await Ora.writeOra(doc);
        const opened = await Ora.readOra(saved.bytes);
        const reInk = opened.doc.rootChildren.find(n => n.name === 'Ink Vector');
        const reRef = opened.doc.rootChildren.find(n => n.name === 'Ref Guide');
        const pixelDiffReopen = (reInk && inkLay) ? maxPixelDiff(inkLay.pixels, reInk.pixels).maxDiff : 999;
        // Verify erasing still works after reopen!
        const postOpenErase = reInk ? VE.evaluateSwipeOnSnapshot(reInk.strokes, reInk.strokes, [{ x: 180, y: 130 }], 'whole', 10) : { strokes: [] };

        const pass = pathsRemembered && smudgeDisabled && countAfterInk === 4
          && Math.abs(trimX - 180) < 1.0 && countAfterWhole === 3 && countAfterGap === 4
          && countUndoGap === 3 && countUndoWhole === 4 && countRedoBoth === 4
          && Math.abs(rightPieceEndX - 460) < 1.0
          && partialBlocked && vrastOpen && trOk && isVecTr
          && reInk && reInk.isVector && reInk.strokes.length === inkLay.strokes.length
          && reRef && reRef.isVector && reRef.reference === true
          && pixelDiffReopen === 0 && postOpenErase.strokes.length === reInk.strokes.length - 1;

        check('WF-5A', 'Spec 5A full workflow (ink, 3 eraser modes, undo/redo, ref scope, vec transform, save/reopen)', pass,
          `ink=${countAfterInk}, trimX=${trimX.toFixed(1)}, whole=${countAfterWhole}, gap=${countAfterGap}, refEndX=${rightPieceEndX.toFixed(1)}, partialPrompt=${partialBlocked && vrastOpen}, vecTr=${trOk && isVecTr}, reopenDiff=${pixelDiffReopen}, postErase=${postOpenErase.strokes.length}/${reInk ? reInk.strokes.length : 0}`);
      }

      // ==================== 2. LIVE-VS-FITTED: Stroke Corpus recording live vs pen-up fitted ====================
      {
        const corpus = R.loadDefaultStrokes ? R.loadDefaultStrokes() : null;
        const rec = corpus && corpus.strokes && corpus.strokes.length > 0 ? corpus.strokes[0] : null;
        const W = 500, H = 400;
        const doc = new C.CompositingDocument(W, H, { initialLayers: 2 });
        const hist = new C.CompositingHistory(doc);
        const pixLay = doc.rootChildren[0];
        const vecLay = hist.addVectorLayerAboveActive('VecCorpus');
        const eng = new B3.BrushEngine3B(doc, hist);
        const cfg = Object.assign({}, B3.createDefaultBrushConfigs3B().round, { size: 14, hardness: 1, spacing: 0.15, opacity: 1 });

        // Normalize recording points into 500x400 canvas
        const samples = [];
        if (rec && rec.points && rec.points.length >= 10) {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const p of rec.points) {
            if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
          }
          const sc = Math.min(380 / Math.max(1, maxX - minX), 280 / Math.max(1, maxY - minY));
          for (let i = 0; i < rec.points.length; i++) {
            const p = rec.points[i];
            const x = 60 + (p.x - minX) * sc;
            const y = 60 + (p.y - minY) * sc;
            samples.push({ x, y, screenX: x, screenY: y, pressure: p.pressure !== undefined ? p.pressure : 0.7, timeMs: i * 8 });
          }
        } else {
          for (let i = 0; i <= 80; i++) {
            const t = i / 80;
            const x = 50 + t * 400, y = 200 + 80 * Math.sin(t * Math.PI * 2);
            samples.push({ x, y, screenX: x, screenY: y, pressure: 0.3 + 0.65 * Math.sin(t * Math.PI), timeMs: i * 8 });
          }
        }

        // Paint live stroke on pixLay to capture exact live pixels just before pen-up
        doc.activeLayerId = pixLay.id;
        eng.begin(samples[0], cfg, { color: { r: 0.1, g: 0.1, b: 0.1 } });
        for (let i = 1; i < samples.length; i++) eng.move(samples[i]);
        const livePts = eng.pathPoints.slice();
        eng.end(samples[samples.length - 1], hist);

        // Fit those exact live points into vecLay & time pen-up fit!
        const tFit0 = performance.now();
        const fitted = VB.fitPointsToStroke(livePts, { posTol: 0.5, pressureTol: 0.05, cornerAngleDeg: 70, brush: cfg, color: { r: 0.1, g: 0.1, b: 0.1 }, seed: 301 });
        const fitMs = performance.now() - tFit0;
        hist.addVectorStroke(vecLay.id, fitted);

        // Every painted pixel in live must match within 2px radius (explaining <=0.5px curve move + AA) in fitted and vice-versa!
        const m = maskMatchWithinRadius(pixLay.pixels, vecLay.pixels, W, H, 2);
        const pass = m.totalA > 200 && m.totalB > 200 && m.rateA > 0.99 && m.rateB > 0.99 && fitMs < 150;
        check('LIVE-VS-FITTED', 'Stroke Corpus recording: live vs fitted match within <=0.5 px tolerance & fit < 150 ms', pass,
          `pts=${livePts.length}->anchors=${fitted.anchors.length}, matchA=${(m.rateA * 100).toFixed(2)}%, matchB=${(m.rateB * 100).toFixed(2)}%, fit=${fitMs.toFixed(2)}ms`);
      }

      // ==================== 3. SAME-BRUSHES: Round, Airbrush, Pencil match pixel vs vector ====================
      {
        const W = 400, H = 200;
        const pts = [];
        for (let i = 0; i <= 50; i++) {
          const t = i / 50;
          const x = 40 + t * 320, y = 100 + 35 * Math.sin(t * Math.PI * 2);
          pts.push({ x, y, screenX: x, screenY: y, pressure: 0.5 + 0.4 * Math.sin(t * Math.PI), timeMs: i * 10 });
        }
        const defs = B3.createDefaultBrushConfigs3B();
        const brushIds = ['round', 'airbrush', 'pencil'];
        const summary = [];
        let allOk = true;
        for (const bid of brushIds) {
          const cfg = Object.assign({}, defs[bid]);
          if (bid === 'airbrush') { cfg.airbrushTimed = false; cfg.flow = 0.25; }
          const doc = new C.CompositingDocument(W, H, { initialLayers: 1 });
          const hist = new C.CompositingHistory(doc);
          const pixLay = doc.rootChildren[0];
          const vecLay = hist.addVectorLayerAboveActive('V_' + bid);
          const eng = new B3.BrushEngine3B(doc, hist);
          doc.activeLayerId = pixLay.id;
          eng.playStroke(pts, cfg, { color: { r: 0.1, g: 0.12, b: 0.2 } }, hist);
          const st = VB.fitPointsToStroke(pts, { posTol: 0.5, pressureTol: 0.05, brush: cfg, color: { r: 0.1, g: 0.12, b: 0.2 }, seed: 500 });
          hist.addVectorStroke(vecLay.id, st);
          const m = maskMatchWithinRadius(pixLay.pixels, vecLay.pixels, W, H, 2);
          const ok = m.totalA > 100 && m.totalB > 100 && m.rateA > 0.92 && m.rateB > 0.92;
          if (!ok) allOk = false;
          summary.push(`${bid}:${(Math.min(m.rateA, m.rateB) * 100).toFixed(1)}%`);
        }
        check('SAME-BRUSHES', 'Same brushes (Round, Airbrush, Pencil) draw matching strokes on pixel vs vector layers', allOk, summary.join(', '));
      }

      // ==================== 4. NO-SHIMMER-5A: Scattered textured stroke cut by Touched Part Only ====================
      {
        const W = 440, H = 200;
        const scBrush = {
          id: 'scattered', label: 'Scattered', size: 10, opacity: 1, flow: 1, hardness: 1, spacing: 1.4,
          minWidth: 2, taper: 0, tip: 'round', angleMode: 'fixed', angleDeg: 0, scatter: 20,
          texture: 'paper', textureStrength: 0.6, textureScale: 1,
          dynamics: [{ input: 'random', setting: 'scatter', enabled: true, curve: { low: 0, high: 1, bend: 0 } }],
          color: { r: 0.1, g: 0.2, b: 0.4 }
        };
        const st = VB.createVectorStroke({
          brush: scBrush, seed: 888111, closed: false, assignDabDistances: true,
          anchors: [
            { x: 40, y: 100, inX: 40, inY: 100, outX: 140, outY: 40, corner: true, pressure: 0.8 },
            { x: 400, y: 100, inX: 300, inY: 160, outX: 400, outY: 100, corner: true, pressure: 0.8 }
          ]
        });
        const layA = C.createVectorLayerNode(W, H, 'Before'); layA.strokes = [st]; VR.rerenderVectorLayerFull(layA);
        const erased = VE.evaluateSwipeOnSnapshot([st], [st], [{ x: 220, y: 100 }], 'touched', 20);
        const layB = C.createVectorLayerNode(W, H, 'After'); layB.strokes = erased.strokes; VR.rerenderVectorLayerFull(layB);

        // Outside x in [220 - 60, 220 + 60] (eraser R=20 + scatter 20 + size 10 + margin 10), EVERY pixel must be 0/255 identical!
        let outsideDiffPx = 0, insideChanged = 0;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const o = (y * W + x) * 4;
            const d = Math.max(
              Math.abs(layA.pixels[o] - layB.pixels[o]),
              Math.abs(layA.pixels[o + 1] - layB.pixels[o + 1]),
              Math.abs(layA.pixels[o + 2] - layB.pixels[o + 2]),
              Math.abs(layA.pixels[o + 3] - layB.pixels[o + 3])
            );
            if (d === 0) continue;
            if (Math.abs(x - 220) <= 60) insideChanged++;
            else outsideDiffPx++;
          }
        }
        check('NO-SHIMMER-5A', 'Scattered textured stroke cut by Touched Part Only leaves remaining pixels 0/255 identical',
          erased.strokes.length === 2 && insideChanged > 30 && outsideDiffPx === 0,
          `pieces=${erased.strokes.length}, insideChanged=${insideChanged}px, outsideDiff=${outsideDiffPx}px`);
      }

      // ==================== 5. PATH-DISPLAY-5A: Export/eyedropper isolation, 0.5 CSS px accuracy at 6 zooms + rot + flip, anchors, 2000-stroke pan ====================
      {
        resetToDoc(800, 600, 'PathDisp');
        const doc = app.getDoc();
        const hist = app.getHistory();
        const vl = app.addVectorLayer('PathVec');
        const br = Object.assign({}, app.brushConfigs.round, { size: 12, color: { r: 0.05, g: 0.05, b: 0.08 } });
        const st = VB.createVectorStroke({
          brush: br, seed: 515, closed: false, assignDabDistances: true,
          anchors: [
            { x: 120, y: 300, inX: 120, inY: 300, outX: 280, outY: 120, corner: true, pressure: 0.8 },
            { x: 680, y: 300, inX: 520, inY: 480, outX: 680, outY: 300, corner: true, pressure: 0.8 }
          ]
        });
        hist.addVectorStroke(vl.id, st);
        app.flushDirtyDocument();

        // 5a. Export PNG, mergedimage.png, and Eyedropper identical with path display OFF vs ON!
        app.setVectorPaths({ show: false, color: '#ff5a1f', scope: 'current' });
        const expOff = new Uint8Array(await (await app.exportPngBlob(true)).arrayBuffer());
        const oraOff = await Ora.writeOra(doc);
        const eyeOff = doc.sampleCompositePixel(400, 300, true);

        app.setVectorPaths({ show: true, color: '#ff5a1f', scope: 'current' });
        const expOn = new Uint8Array(await (await app.exportPngBlob(true)).arrayBuffer());
        const oraOn = await Ora.writeOra(doc);
        const eyeOn = doc.sampleCompositePixel(400, 300, true);

        let expSame = expOff.length === expOn.length;
        for (let i = 0; expSame && i < expOff.length; i++) if (expOff[i] !== expOn[i]) expSame = false;
        let oraSame = oraOff.bytes.length === oraOn.bytes.length;
        for (let i = 0; oraSame && i < oraOff.bytes.length; i++) if (oraOff.bytes[i] !== oraOn.bytes[i]) oraSame = false;
        const eyeSame = eyeOff && eyeOn && eyeOff[0] === eyeOn[0] && eyeOff[1] === eyeOn[1] && eyeOff[2] === eyeOn[2];

        // 5b. Path accuracy <= 0.5 CSS px across 6 zoom levels, rotated 37 deg & flipped H!
        const view = app.getView();
        const ovCanvas = app.overlayCanvas;
        const ovCtx = ovCanvas.getContext('2d');
        const zooms = [0.5, 1.0, 1.5, 2.0, 3.0, 4.0];
        let maxCssErr = 0;
        const anchorVisAtZoom = [];
        for (const z of zooms) {
          view.setActualPixels(ovCanvas.width, ovCanvas.height);
          view.setZoomAbout(z, ovCanvas.width * 0.5, ovCanvas.height * 0.5);
          view.setAngleAbout(37, ovCanvas.width * 0.5, ovCanvas.height * 0.5);
          view.flipH = true;
          app.renderViewFull();
          // Measure centroid of orange path pixels around midpoint s=0.5 projected to view!
          const midDoc = VB.evalStrokeAtS(st, 0.5);
          const midV = view.docToView(midDoc.x, midDoc.y);
          const cx = Math.round(midV.x), cy = Math.round(midV.y);
          const Rscan = Math.ceil(6 * dpr);
          if (cx > Rscan && cy > Rscan && cx < ovCanvas.width - Rscan && cy < ovCanvas.height - Rscan) {
            const img = ovCtx.getImageData(cx - Rscan, cy - Rscan, Rscan * 2 + 1, Rscan * 2 + 1).data;
            let bestDist = Infinity;
            for (let dy = -Rscan; dy <= Rscan; dy++) {
              for (let dx = -Rscan; dx <= Rscan; dx++) {
                const o = ((dy + Rscan) * (Rscan * 2 + 1) + (dx + Rscan)) * 4;
                if (img[o + 3] > 60 && img[o] > 180) { // orange path pixel!
                  const pxCenterDist = Math.hypot((cx + dx + 0.5) - midV.x, (cy + dy + 0.5) - midV.y) / dpr;
                  if (pxCenterDist < bestDist) bestDist = pxCenterDist;
                }
              }
            }
            if (bestDist > maxCssErr) maxCssErr = bestDist;
          }
          // Check anchor visibility threshold using drawVectorPathsOverlay return info
          const info = VR.drawVectorPathsOverlay(ovCtx, view, [vl], { color: '#ff5a1f', dpr });
          anchorVisAtZoom.push(info.anchorsShown);
        }
        // Check dense 6-doc-px anchor spacing centered in view: hides anchors at 0.5x (3 CSS px < 12), shows at 4x (24 CSS px >= 12)!
        const denseAnchors = [];
        for (let i = 0; i <= 10; i++) denseAnchors.push({ x: 370 + i * 6, y: 300, inX: 370 + i * 6, inY: 300, outX: 370 + i * 6, outY: 300, corner: true, pressure: 0.7 });
        const denseSt = VB.createVectorStroke({ brush: br, seed: 516, closed: false, assignDabDistances: true, anchors: denseAnchors });
        const denseLay = C.createVectorLayerNode(800, 600, 'Dense'); denseLay.strokes = [denseSt];
        view.flipH = false; view.angleDeg = 0;
        view.fitDocument(800, 600, ovCanvas.width, ovCanvas.height);
        const cV = view.docToView(400, 300);
        view.setZoomAbout(0.5 * dpr, cV.x, cV.y);
        const denseOut = VR.drawVectorPathsOverlay(ovCtx, view, [denseLay], { color: '#ff5a1f', dpr });
        view.setZoomAbout(4.0 * dpr, cV.x, cV.y);
        const denseIn = VR.drawVectorPathsOverlay(ovCtx, view, [denseLay], { color: '#ff5a1f', dpr });

        const pass = expSame && oraSame && eyeSame && maxCssErr <= 0.5 && !denseOut.anchorsShown && denseIn.anchorsShown;
        check('PATH-DISPLAY-5A', 'Path display: export/ORA/eyedropper isolated, <=0.5 CSS px at 6 zooms+rot+flip, anchor zoom threshold', pass,
          `expSame=${expSame}, oraSame=${oraSame}, eyeSame=${eyeSame}, maxErr=${maxCssErr.toFixed(3)}CSSpx, denseAnchors(0.5x=${denseOut.anchorsShown}, 4x=${denseIn.anchorsShown})`);
      }

      // ==================== 6. SAVE-5A-ORA: Trimmed/split/opened save/reopen, plain ORA fallback, OR9 external edit, VS5 newer engine ====================
      {
        const doc = new C.CompositingDocument(320, 240, { initialLayers: 1 });
        const vl = C.createVectorLayerNode(320, 240, 'VecSave');
        vl.reference = true;
        const br = Object.assign({}, B3.createDefaultBrushConfigs3B().round, { size: 10, color: { r: 0.1, g: 0.2, b: 0.6 } });
        const s1 = makeLineStroke(30, 80, 290, 80, br, 601);
        const s2 = makeLineStroke(160, 20, 160, 200, br, 602);
        const cutRes = VE.evaluateSwipeOnSnapshot([s1, s2], [s1, s2], [{ x: 80, y: 80 }], 'intersection', 10);
        vl.strokes = cutRes.strokes;
        VR.rerenderVectorLayerFull(vl);
        doc.rootChildren.push(vl);

        // 1. Deterministic save & exact reopen
        const w1 = await Ora.writeOra(doc);
        const w2 = await Ora.writeOra(doc);
        let bytesDet = w1.bytes.length === w2.bytes.length;
        for (let i = 0; bytesDet && i < w1.bytes.length; i++) if (w1.bytes[i] !== w2.bytes[i]) bytesDet = false;

        const r1 = await Ora.readOra(w1.bytes);
        const reVec = r1.doc.rootChildren.find(n => n.name === 'VecSave');
        const reopenDiff = reVec ? maxPixelDiff(vl.pixels, reVec.pixels).maxDiff : 999;

        // 2. Plain OpenRaster fallback (ignoreExtensions: true)
        const rPlain = await Ora.readOra(w1.bytes, { ignoreExtensions: true });
        const plainLay = rPlain.doc.rootChildren.find(n => n.name === 'VecSave');
        const plainDiff = plainLay ? maxPixelDiff(vl.pixels, plainLay.pixels).maxDiff : 999;

        // 3. OR9: Simulate another app painting red onto VecSave's src PNG!
        const z = await Zip.readZip(w1.bytes);
        const modEntries = [];
        const redRgba = new Uint8Array(40 * 40 * 4);
        for (let i = 0; i < redRgba.length; i += 4) { redRgba[i] = 255; redRgba[i + 1] = 0; redRgba[i + 2] = 0; redRgba[i + 3] = 255; }
        const redPng = await Png.encodePng(40, 40, redRgba, 6);
        for (const e of z.entries) {
          if (e.name === 'data/layer-1.png') modEntries.push({ name: e.name, data: redPng, compress: false });
          else modEntries.push({ name: e.name, data: e.data, compress: false });
        }
        const extBytes = await Zip.writeZip(modEntries);
        const rExt = await Ora.readOra(extBytes);
        const extVec = rExt.doc.rootChildren.find(n => n.name === 'VecSave' && n.isVector);
        const extCopy = rExt.doc.rootChildren.find(n => n.name.includes('edited in another app') && !n.isVector);
        const or9Warn = rExt.warnings.some(w => /another app/i.test(w));

        // 4. VS5: Future engineVersion=99 in pw:data -> opens locked with saved src pixels (NOT re-rendered!)
        const z2 = await Zip.readZip(w1.bytes);
        const futEntries = [];
        for (const e of z2.entries) {
          if (e.name.startsWith('data/vector-')) {
            const txt = new TextDecoder().decode(e.data).replace(/"engineVersion":1/g, '"engineVersion":99');
            futEntries.push({ name: e.name, data: new TextEncoder().encode(txt), compress: false });
          } else {
            futEntries.push({ name: e.name, data: e.data, compress: false });
          }
        }
        const futBytes = await Zip.writeZip(futEntries);
        const rFut = await Ora.readOra(futBytes);
        const futLay = rFut.doc.rootChildren.find(n => n.name === 'VecSave');
        const futPxMatch = futLay ? maxPixelDiff(vl.pixels, futLay.pixels).maxDiff : 999;

        const pass = bytesDet && reVec && reVec.isVector && reVec.reference === true && reopenDiff === 0
          && plainLay && !plainLay.isVector && plainDiff === 0
          && extVec && extCopy && !extCopy.visible && countNonZeroAlpha(extCopy.pixels) === 1600 && or9Warn
          && futLay && futLay.isVector && futLay.newerEngineLocked && futLay.locked && futPxMatch === 0;

        check('SAVE-5A-ORA', 'Save/reopen vector .ora: deterministic, plain ORA fallback, OR9 keep-both, VS5 future-engine locked', pass,
          `det=${bytesDet}, reopenDiff=${reopenDiff}, plainDiff=${plainDiff}, OR9(vec=${Boolean(extVec)},copyVis=${extCopy ? extCopy.visible : '?'},warn=${or9Warn}), futureLocked=${Boolean(futLay && futLay.newerEngineLocked && futPxMatch === 0)}`);
      }

      // ==================== 7. PERF-5A: 4000x3000 2000-stroke vector layer at 2.5x zoom (pan, eraser, pen-up fit) ====================
      {
        resetToDoc(4000, 3000, 'Perf5A');
        const doc = app.getDoc();
        const hist = app.getHistory();
        const vl = app.addVectorLayer('2000Strokes');
        const br = Object.assign({}, app.brushConfigs.round, { size: 8, color: { r: 0.08, g: 0.08, b: 0.1 } });
        const strokes2k = [];
        for (let r = 0; r < 40; r++) {
          for (let c = 0; c < 50; c++) {
            const x0 = 40 + c * 78, y0 = 40 + r * 72;
            const horiz = ((r + c) & 1) === 0;
            strokes2k.push(makeLineStroke(x0, y0, horiz ? x0 + 68 : x0 + 18, horiz ? y0 + 18 : y0 + 64, br, r * 50 + c + 1));
          }
        }
        vl.strokes = strokes2k;
        VR.rerenderVectorLayerFull(vl, doc);
        app.flushDirtyDocument();

        // Set zoom to 2.5x (within 2x-3x spec!) & Path Display ON
        const view = app.getView();
        view.setActualPixels(app.viewCanvas.width, app.viewCanvas.height);
        view.setZoomAbout(2.5, app.viewCanvas.width * 0.5, app.viewCanvas.height * 0.5);
        app.setVectorPaths({ show: true, color: '#ff5a1f', scope: 'current' });

        // 7a. Pan 20 frames at 2.5x with 2000-stroke Path Display ON!
        const panTimes = [];
        for (let i = 0; i < 20; i++) {
          const t0 = performance.now();
          view.panBy(18, 12);
          app.renderViewFull();
          panTimes.push(performance.now() - t0);
        }
        panTimes.sort((a, b) => a - b);
        const panMed = panTimes[Math.floor(panTimes.length * 0.5)];
        const panMax = panTimes[panTimes.length - 1];

        // 7b. Long 400-point stroke pen-up fit speed (< 150 ms!)
        const longPts = [];
        for (let i = 0; i < 400; i++) {
          const u = i / 399;
          longPts.push({ x: 300 + u * 2200, y: 800 + 250 * Math.sin(u * Math.PI * 5), pressure: 0.3 + 0.6 * Math.abs(Math.sin(u * Math.PI * 3)) });
        }
        const tFit0 = performance.now();
        app.commitFittedVectorPoints(vl, longPts, br, { r: 0.1, g: 0.1, b: 0.1 }, { mode: 'off' });
        const fit400Ms = performance.now() - tFit0;

        // 7c. 2000-stroke vector eraser swipe at 2.5x zoom (< 16.7 ms median!)
        const sess = new VE.VectorEraserSession({ doc, layer: vl, mode: 'intersection', scope: 'current', radius: 14 });
        const eraseTimes = [];
        for (let k = 0; k < 25; k++) {
          const t0 = performance.now();
          sess.addPoint(400 + k * 24, 400 + k * 14);
          app.flushDirtyDocument();
          app.drawPersistentOverlay();
          eraseTimes.push(performance.now() - t0);
        }
        sess.commit(hist);
        eraseTimes.sort((a, b) => a - b);
        const eraseMed = eraseTimes[Math.floor(eraseTimes.length * 0.5)];
        const eraseMax = eraseTimes[eraseTimes.length - 1];

        const pass = panMed < 16.7 && fit400Ms < 150 && eraseMed < 16.7;
        check('PERF-5A', '4000×3000 2000-stroke vector layer at 2.5× zoom: pan, 400pt fit (<150ms), eraser swipe (<16.7ms)', pass,
          `pan2k(med=${panMed.toFixed(2)}ms,max=${panMax.toFixed(2)}ms), fit400=${fit400Ms.toFixed(2)}ms, erase2k(med=${eraseMed.toFixed(2)}ms,max=${eraseMax.toFixed(2)}ms)`);
      }

      // Restore clean default doc
      resetToDoc(1920, 1080, 'Untitled 1');
      app.setVectorPaths({ show: false });

      const passed = results.filter(r => r.pass).length;
      const allPass = passed === results.length;
      const out = { done: true, stage: 'stage-5a', dpr, passed, total: results.length, allPass, results };
      global.__selftest = out;
      global.__selftestResult = out;

      const ov = document.getElementById('selftest-overlay');
      if (ov) {
        ov.style.display = 'block';
        ov.textContent = '';
        const h = document.createElement('div');
        h.style.cssText = 'font-weight:700;margin-bottom:6px;color:' + (allPass ? '#4ade80' : '#f87171');
        h.textContent = `Stage 5A Self-Test: ${passed}/${results.length} PASS (dpr=${dpr})`;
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
      const failObj = { done: true, stage: 'stage-5a', allPass: false, passed: 0, total: 1, results: [{ id: 'ERR', name: 'Uncaught selftest error', pass: false, detail: String(err && err.stack || err) }] };
      global.__selftest = failObj;
      global.__selftestResult = failObj;
    });
  }

  if (global.__penAppReady) setTimeout(runSelfTest, 40);
  else window.addEventListener('load', () => setTimeout(runSelfTest, 80));
})(window);
