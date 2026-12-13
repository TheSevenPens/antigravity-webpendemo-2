(function (global) {
  'use strict';

  function shouldRun() {
    return new URLSearchParams(window.location.search).has('selftest');
  }

  async function waitFrames(n) {
    for (let i = 0; i < (n || 2); i++) {
      await new Promise(r => requestAnimationFrame(r));
    }
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  async function runChecks() {
    const app = global.__stage2App;
    const V = global.PenKernel.view;
    const Doc = global.PenKernel.document;
    const H = global.PenKernel.history;
    const viewCanvas = app.viewCanvas;
    const display = app.display;

    await display.readyPromise;
    await waitFrames(2);

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail });
    }

    const origDoc = app.getDoc();
    const origHist = app.getHistory();

    // ==================== STEP 5: VIEW CHECKS (V1-V8, V10-V13, PF7) ====================
    {
      const views = [
        new V.ViewTransform({ zoom: 2.5, angleDeg: 37, flipH: false, flipV: false, panX: 412.75, panY: -183.25 }),
        new V.ViewTransform({ zoom: 0.33, angleDeg: -125, flipH: true, flipV: false, panX: 1200.5, panY: 850.125 }),
        new V.ViewTransform({ zoom: 4.0, angleDeg: 90, flipH: false, flipV: true, panX: -500, panY: 2000 }),
        new V.ViewTransform({ zoom: 1.75, angleDeg: 180, flipH: true, flipV: true, panX: 15000.3, panY: -9400.7 })
      ];
      let maxErr = 0;
      for (const vw of views) {
        for (const [dx, dy] of [[0, 0], [123.456, 789.123], [3999.875, 2999.625]]) {
          const vp = vw.docToView(dx, dy);
          const back = vw.viewToDoc(vp.x, vp.y);
          maxErr = Math.max(maxErr, Math.hypot(back.x - dx, back.y - dy));
        }
      }
      check('V1', 'Screen->doc is exact inverse of doc->screen across 4 views (<=1e-6 px)',
        maxErr <= 1e-6, `maxErr=${maxErr.toExponential(2)}`);

      const vw2 = new V.ViewTransform({ zoom: 0.73, angleDeg: 12, flipH: false, flipV: false, panX: 180.4, panY: 95.6 });
      const ax = 345.25, ay = 211.75;
      const docB = vw2.viewToDoc(ax, ay);
      vw2.setZoomAbout(1.63, ax, ay);
      const e1 = Math.hypot(vw2.docToView(docB.x, docB.y).x - ax, vw2.docToView(docB.x, docB.y).y - ay);
      vw2.setAngleAbout(47.5, ax, ay);
      const e2 = Math.hypot(vw2.docToView(docB.x, docB.y).x - ax, vw2.docToView(docB.x, docB.y).y - ay);
      vw2.toggleFlipHAbout(ax, ay);
      const e3 = Math.hypot(vw2.docToView(docB.x, docB.y).x - ax, vw2.docToView(docB.x, docB.y).y - ay);
      vw2.toggleFlipVAbout(ax, ay);
      const e4 = Math.hypot(vw2.docToView(docB.x, docB.y).x - ax, vw2.docToView(docB.x, docB.y).y - ay);
      check('V2', 'Zooming, rotating, and flipping about a point keep anchor in place',
        Math.max(e1, e2, e3, e4) <= 1e-6, `maxErr=${Math.max(e1, e2, e3, e4).toExponential(2)}`);

      const d3 = new Doc.PainterDocument(200, 200, { initialLayers: 1 });
      const lp3 = d3.layers[0].pixels;
      for (const [cx, cy, r, g, b] of [[40, 50, 255, 0, 0], [150, 40, 0, 200, 0], [120, 160, 0, 80, 255]]) {
        for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
          const o = (y * 200 + x) * 4; lp3[o] = r; lp3[o + 1] = g; lp3[o + 2] = b; lp3[o + 3] = 255;
        }
      }
      app.replaceDocument(d3);
      app.view.zoom = 1.8; app.view.angleDeg = 35; app.view.flipH = true; app.view.flipV = false;
      app.view.panX = viewCanvas.width * 0.55; app.view.panY = viewCanvas.height * 0.25;
      app.renderViewFull();
      let maxDiff3 = 0;
      for (const [dx, dy, er, eg, eb] of [[40, 50, 255, 0, 0], [150, 40, 0, 200, 0], [120, 160, 0, 80, 255]]) {
        const vp = app.view.docToView(dx + 0.5, dy + 0.5);
        const px = display.ctx.getImageData(Math.floor(vp.x), Math.floor(vp.y), 1, 1).data;
        maxDiff3 = Math.max(maxDiff3, Math.abs(px[0] - er), Math.abs(px[1] - eg), Math.abs(px[2] - eb));
      }
      check('V3', 'Coloured doc marks appear on screen where mapping predicts', maxDiff3 <= 3, `maxColorDiff=${maxDiff3}`);

      const d4 = new Doc.PainterDocument(64, 64, { initialLayers: 1 });
      const lp4 = d4.layers[0].pixels;
      let seed = 12345;
      for (let i = 0; i < 64 * 64; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; lp4[i * 4] = (seed >>> 24) & 255;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; lp4[i * 4 + 1] = (seed >>> 24) & 255;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; lp4[i * 4 + 2] = (seed >>> 24) & 255;
        lp4[i * 4 + 3] = 255;
      }
      app.replaceDocument(d4);
      let bad0 = 0, bad90 = 0;
      app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.zoom = 1.0; app.view.panX = 120.4; app.view.panY = 80.7; app.view.snapPanIfExact();
      app.renderViewFull();
      const r0 = display.ctx.getImageData(app.view.panX, app.view.panY, 64, 64).data;
      for (let i = 0; i < lp4.length; i++) if (r0[i] !== lp4[i]) bad0++;
      app.view.angleDeg = 90; app.view.zoom = 1.0; app.view.panX = 250.3; app.view.panY = 80.6; app.view.snapPanIfExact();
      app.renderViewFull();
      const r90 = display.ctx.getImageData(app.view.panX - 64, app.view.panY, 64, 64).data;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const sO = (y * 64 + x) * 4, dO = (x * 64 + (63 - y)) * 4;
        if (r90[dO] !== lp4[sO] || r90[dO + 1] !== lp4[sO + 1] || r90[dO + 2] !== lp4[sO + 2]) bad90++;
      }
      check('V4', 'At 100% and 100% turned 90 deg, all 4096 random pixels copy unchanged',
        bad0 === 0 && bad90 === 0, `bad0=${bad0}, bad90=${bad90}`);

      const d5 = new Doc.PainterDocument(64, 64, { initialLayers: 1 });
      const lp5 = d5.layers[0].pixels;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const v = ((x + y) & 1) === 0 ? 0 : 255;
        const o = (y * 64 + x) * 4; lp5[o] = v; lp5[o + 1] = v; lp5[o + 2] = v; lp5[o + 3] = 255;
      }
      app.replaceDocument(d5);
      app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.zoom = 4.0; app.view.panX = 40; app.view.panY = 40; app.renderViewFull();
      const b400 = display.ctx.getImageData(40, 40, 16, 16).data;
      let bad400 = 0;
      for (let vy = 0; vy < 16; vy++) for (let vx = 0; vx < 16; vx++) {
        if (b400[(vy * 16 + vx) * 4] !== ((((vx >> 2) + (vy >> 2)) & 1) === 0 ? 0 : 255)) bad400++;
      }
      app.view.zoom = 0.25; app.renderViewFull();
      const mid25 = display.ctx.getImageData(48, 48, 1, 1).data[0];
      check('V5', 'At 400% solid 4x4 blocks; at 25% checkerboard averages to grey',
        bad400 === 0 && mid25 > 80 && mid25 < 175, `bad400=${bad400}, mid25=${mid25}`);

      const v90 = new V.ViewTransform({ zoom: 1, angleDeg: 90 });
      const vFlip = new V.ViewTransform({ zoom: 1, flipH: true });
      check('V6', 'Tilt azimuth converted by view rotation and flip',
        Math.abs(v90.viewAzimuthToDoc(0) - (-Math.PI / 2)) < 1e-6 && Math.abs(Math.abs(vFlip.viewAzimuthToDoc(0)) - Math.PI) < 1e-6,
        'rot90=-90deg, flipH=180deg');

      const d7 = new Doc.PainterDocument(300, 300, { initialLayers: 1 });
      app.replaceDocument(d7);
      app.setBrush('round'); app.setBrushSize(10);
      app.view.zoom = 2.5; app.view.angleDeg = 33; app.view.flipH = true; app.view.flipV = false;
      app.view.panX = viewCanvas.width * 0.6; app.view.panY = viewCanvas.height * 0.2;
      app.renderViewFull();
      const cA = display.docToClient(app.view.docToView(100, 120).x, app.view.docToView(100, 120).y);
      const cB = display.docToClient(app.view.docToView(160, 150).x, app.view.docToView(160, 150).y);
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true, clientX: cA.x, clientY: cA.y, buttons: 1, pressure: 0.8 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true, clientX: cB.x, clientY: cB.y, buttons: 1, pressure: 0.8 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true, clientX: cB.x, clientY: cB.y, buttons: 0, pressure: 0 }));
      check('V7', 'Pen stroke through 250% rotated flipped view lands on target doc pixels',
        d7.layers[0].pixels[(135 * 300 + 130) * 4 + 3] > 200 && d7.layers[0].pixels[(40 * 300 + 40) * 4 + 3] === 0,
        `midA=${d7.layers[0].pixels[(135 * 300 + 130) * 4 + 3]}`);

      const d8 = new Doc.PainterDocument(200, 200, { initialLayers: 1 });
      app.replaceDocument(d8);
      app.setBrush('pencil'); app.setBrushSize(28);
      app.view.zoom = 1.0; app.view.angleDeg = 90; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 300; app.view.panY = 80; app.renderViewFull();
      const vp8 = app.view.docToView(100, 100), cp8 = display.docToClient(vp8.x, vp8.y);
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 202, pointerType: 'pen', isPrimary: true, clientX: cp8.x, clientY: cp8.y, buttons: 1, pressure: 0.9, tiltX: 55, tiltY: 0 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 202, pointerType: 'pen', isPrimary: true, clientX: cp8.x, clientY: cp8.y, buttons: 0, pressure: 0, tiltX: 55, tiltY: 0 }));
      let minX = 200, maxX = 0, minY = 200, maxY = 0;
      for (let y = 40; y < 160; y++) for (let x = 40; x < 160; x++) {
        if (d8.layers[0].pixels[(y * 200 + x) * 4 + 3] > 60) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
      check('V8', 'Tilted pen stroke through 90 deg view stretches along doc Y axis',
        (maxY - minY + 1) > (maxX - minX + 1) * 1.6, `docSpan=${maxX - minX + 1}x${maxY - minY + 1}`);
      app.setBrush('round'); app.setBrushSize(16);

      const vw10 = new V.ViewTransform();
      vw10.fitDocument(4000, 3000, 1000, 700);
      let saw100 = false, onLadder = true;
      for (let i = 0; i < 15; i++) {
        const z = vw10.stepZoomIn(500, 350);
        if (Math.abs(z - 1.0) < 1e-9) saw100 = true;
        if (!V.ZOOM_LADDER.some(r => Math.abs(r - z) < 1e-9)) onLadder = false;
        if (z >= 4.0) break;
      }
      check('V10', 'Zoom steps from Fit pass through exact 100% and land only on rungs', saw100 && onLadder, `saw100=${saw100}`);

      const vw11 = new V.ViewTransform({ zoom: 1, angleDeg: 0 });
      let inR = true, whole = true;
      for (let i = 0; i < 24; i++) {
        const a = vw11.stepRotateAbout(15, 300, 200);
        if (a < -180 || a > 180) inR = false;
        if (Math.abs(a - Math.round(a)) > 1e-9) whole = false;
      }
      const back0 = vw11.angleDeg === 0;
      vw11.stepRotateAbout(45, 300, 200); vw11.resetRotationAbout(300, 200);
      check('V11', 'Rotation steps whole deg in [-180,180], 24x15->0, reset->0',
        inR && whole && back0 && vw11.angleDeg === 0, `back0=${back0}`);

      const d12 = new Doc.PainterDocument(120, 120, { initialLayers: 1 });
      for (let y = 96; y <= 104; y++) for (let x = 56; x <= 64; x++) {
        const o = (y * 120 + x) * 4; d12.layers[0].pixels[o + 2] = 255; d12.layers[0].pixels[o + 3] = 255;
      }
      app.replaceDocument(d12);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = true;
      app.view.panX = 100; app.view.panY = 200; app.renderViewFull();
      const vTop = app.view.docToView(60, 20), vBot = app.view.docToView(60, 100);
      const pxBot = display.ctx.getImageData(Math.floor(vBot.x), Math.floor(vBot.y), 1, 1).data;
      check('V12', 'Mirroring top-to-bottom: upside down, exact inverse, tilt mirrored',
        vBot.y < vTop.y && pxBot[2] > 240 && Math.abs(app.view.viewAzimuthToDoc(Math.PI / 4) - (-Math.PI / 4)) < 1e-6,
        `vTopY=${vTop.y}, vBotY=${vBot.y}`);

      app.replaceDocument(origDoc, origHist);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.view.setZoomAbout(1.35, viewCanvas.width * 0.5, viewCanvas.height * 0.5);
      app.renderViewFull();
      const dcBefore = app.view.viewToDoc(viewCanvas.width * 0.5, viewCanvas.height * 0.5);
      const wBefore = viewCanvas.width;
      app.toggleCanvasOnly();
      await waitFrames(3);
      const wHidden = viewCanvas.width;
      const shiftPx = Math.hypot(
        app.view.docToView(dcBefore.x, dcBefore.y).x - viewCanvas.width * 0.5,
        app.view.docToView(dcBefore.x, dcBefore.y).y - viewCanvas.height * 0.5
      );
      app.toggleCanvasOnly();
      await waitFrames(3);
      check('V13', 'Tab canvas-only hides panels keeping doc centre within 1 devPx',
        wHidden > wBefore && shiftPx <= 1.0, `width=${wBefore}->${wHidden}, shift=${shiftPx.toFixed(3)}`);
    }

    // ==================== STEP 6: LAYERS, ERASER, UNDO, IMPORT/EXPORT (L1-L7, LM, PF6) ====================
    {
      // L1: 100% red on 50% opacity layer over white paper -> (255, 128, 128)
      const dl1 = new Doc.PainterDocument(32, 32, { initialLayers: 1 });
      dl1.layers[0].opacity = 0.5;
      const px1 = dl1.layers[0].pixels;
      for (let i = 0; i < 32 * 32; i++) { px1[i * 4] = 255; px1[i * 4 + 3] = 255; }
      const c1 = dl1.sampleCompositePixel(16, 16, true);
      check('L1', 'Red 100% on 50% layer over white paper composites to (255, 128, 128)',
        c1[0] === 255 && Math.abs(c1[1] - 128) <= 1 && Math.abs(c1[2] - 128) <= 1,
        `rgba=[${c1.join(',')}]`);

      // L2: Erasing top layer shows blue layer below while erasing AND after; top alpha becomes 0
      const dl2 = new Doc.PainterDocument(64, 64, { initialLayers: 2 });
      const bot = dl2.layers[0].pixels, top = dl2.layers[1].pixels;
      for (let i = 0; i < 64 * 64; i++) {
        bot[i * 4 + 2] = 255; bot[i * 4 + 3] = 255; // solid blue bottom
        top[i * 4] = 255; top[i * 4 + 3] = 255;     // solid red top
      }
      dl2.activeLayerId = dl2.layers[1].id;
      dl2.beginStroke({ erase: true, opacity: 1.0, blend: 'max' });
      dl2.stampMaskRound(32, 32, 12, 1.0, 1.0);
      const midDuring = dl2.sampleCompositePixel(32, 32, true);
      dl2.commitStroke();
      const midAfter = dl2.sampleCompositePixel(32, 32, true);
      const topAlphaAfter = top[(32 * 64 + 32) * 4 + 3];
      check('L2', 'Erasing top layer reveals blue layer below (live and committed); top alpha=0',
        midDuring[0] === 0 && midDuring[2] === 255 && midAfter[0] === 0 && midAfter[2] === 255 && topAlphaAfter === 0,
        `during=[${midDuring.join(',')}], after=[${midAfter.join(',')}], topA=${topAlphaAfter}`);

      // L3: Committing an airbrush stroke (stroke opacity 0.6, layer opacity 0.7) changes no pixel > 2/255
      const dl3 = new Doc.PainterDocument(64, 64, { initialLayers: 2 });
      const b3 = dl3.layers[0].pixels;
      for (let i = 0; i < 64 * 64; i++) { b3[i * 4 + 1] = 180; b3[i * 4 + 2] = 220; b3[i * 4 + 3] = 255; }
      dl3.layers[1].opacity = 0.7;
      dl3.activeLayerId = dl3.layers[1].id;
      dl3.beginStroke({ color: { r: 0.9, g: 0.2, b: 0.1 }, opacity: 0.6, erase: false, blend: 'flow' });
      for (let k = 0; k < 6; k++) dl3.stampMaskRound(32, 32, 18, 0.2, 0.3);
      const beforeImg = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
      const afterImg = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
      dl3.composeToImageData(beforeImg, 0, 0, 64, 64, true);
      dl3.commitStroke();
      dl3.composeToImageData(afterImg, 0, 0, 64, 64, true);
      let l3MaxDiff = 0;
      for (let i = 0; i < beforeImg.data.length; i++) {
        l3MaxDiff = Math.max(l3MaxDiff, Math.abs(beforeImg.data[i] - afterImg.data[i]));
      }
      check('L3', 'Committing airbrush stroke (0.6 on 0.7 layer) changes no pixel > 2/255',
        l3MaxDiff <= 2, `maxDiff=${l3MaxDiff}/255`);

      // L4: Undo gives exact original pixels; redo gives exact painted pixels
      const dl4 = new Doc.PainterDocument(128, 128, { initialLayers: 1 });
      const hl4 = new H.HistoryManager(dl4);
      const snapEmpty = new Uint8ClampedArray(dl4.layers[0].pixels);
      dl4.beginStroke({ color: { r: 0.2, g: 0.5, b: 0.8 }, opacity: 0.85, blend: 'max' });
      dl4.stampMaskRound(64, 64, 15, 1.0, 0.7);
      hl4.commitActiveStroke();
      const snapPainted = new Uint8ClampedArray(dl4.layers[0].pixels);
      hl4.undo();
      const afterUndoMatch = arraysEqual(dl4.layers[0].pixels, snapEmpty);
      hl4.redo();
      const afterRedoMatch = arraysEqual(dl4.layers[0].pixels, snapPainted);
      check('L4', 'Undo restores exact before-pixels; redo restores exact after-pixels',
        afterUndoMatch && afterRedoMatch, `undoMatch=${afterUndoMatch}, redoMatch=${afterRedoMatch}`);

      // L5: 60-pixel stroke on 2048x2048 document stores at most a few tiles (not 16 MB)
      const dl5 = new Doc.PainterDocument(2048, 2048, { initialLayers: 1 });
      const hl5 = new H.HistoryManager(dl5);
      dl5.beginStroke({ color: { r: 0, g: 0, b: 0 }, opacity: 1.0, blend: 'max' });
      for (let x = 200; x <= 260; x += 2) dl5.stampMaskRound(x, 220, 6, 1.0, 1.0);
      const c5 = hl5.commitActiveStroke();
      check('L5', '60px stroke on 2048x2048 stores only a few touched tiles (<100 KB)',
        c5.tilesCommitted >= 1 && c5.tilesCommitted <= 6 && c5.undoBytes < 100 * 1024,
        `tiles=${c5.tilesCommitted}, bytes=${(c5.undoBytes / 1024).toFixed(1)} KB`);

      // L6: Opacity, visibility, add, rename, duplicate, reorder (with stable identity!), delete all undo & redo
      const dl6 = new Doc.PainterDocument(64, 64, { initialLayers: 2 });
      const hl6 = new H.HistoryManager(dl6);
      const idA = dl6.layers[0].id;
      const idB = dl6.layers[1].id;
      dl6.activeLayerId = idA;
      dl6.beginStroke({ color: { r: 1, g: 0, b: 0 }, opacity: 1 });
      dl6.stampMaskRound(20, 20, 6, 1, 1);
      hl6.commitActiveStroke();
      const aPixels = new Uint8ClampedArray(dl6.layers[0].pixels);
      hl6.setLayerProp(idA, 'name', 'InkA');
      hl6.setLayerProp(idA, 'opacity', 0.4, 1.0);
      hl6.reorderLayer(idA, 1); // move A above B
      const added = hl6.addLayerAboveActive('Temp');
      const dup = hl6.duplicateActiveLayer();
      hl6.deleteActiveLayer(); // delete dup
      const orderBeforeUndo = dl6.layers.map(l => l.id).join(',');
      // Undo all 7 steps back to initial blank
      for (let s = 0; s < 7; s++) hl6.undo();
      const backToInitial = dl6.layers.length === 2 && dl6.layers[0].id === idA && dl6.layers[0].name === 'Layer 1' &&
        dl6.layers[0].opacity === 1.0 && dl6.layers[0].pixels[(20 * 64 + 20) * 4 + 3] === 0;
      // Redo all 7 steps
      for (let s = 0; s < 7; s++) hl6.redo();
      const layAAfter = dl6.getLayerById(idA);
      const forwardRestored = dl6.layers.map(l => l.id).join(',') === orderBeforeUndo &&
        layAAfter.name === 'InkA' && Math.abs(layAAfter.opacity - 0.4) < 1e-6 &&
        arraysEqual(layAAfter.pixels, aPixels) && dl6.getLayerById(added.id) !== null && dl6.getLayerById(dup.id) === null;
      check('L6', 'Add, rename, opacity, reorder (stable identity), duplicate, delete all undo & redo',
        backToInitial && forwardRestored, `backToInitial=${backToInitial}, forwardRestored=${forwardRestored}`);

      // L7: 40 strokes under 300 KB budget: oldest dropped, <= budget, undo all kept = exact checkpoint, redo = exact final; deleted layer charged
      const dl7 = new Doc.PainterDocument(512, 512, { initialLayers: 2 });
      const hl7 = new H.HistoryManager(dl7, { budgetBytes: 300 * 1024 });
      const checkpoints = [];
      for (let i = 0; i < 40; i++) {
        checkpoints.push(new Uint8ClampedArray(dl7.getActiveLayer().pixels));
        dl7.beginStroke({ color: { r: (i % 5) / 4, g: 0.3, b: 0.6 }, opacity: 1 });
        const cx = 32 + (i % 7) * 64, cy = 32 + Math.floor(i / 7) * 64;
        dl7.stampMaskRound(cx, cy, 8, 1, 1);
        hl7.commitActiveStroke();
      }
      const finalSnap = new Uint8ClampedArray(dl7.getActiveLayer().pixels);
      const kept = hl7.undoStack.length;
      const dropped = hl7.droppedCount;
      const underBudget = hl7.totalBytes <= 300 * 1024;
      const expectedOldestIdx = 40 - kept;
      for (let i = 0; i < kept; i++) hl7.undo();
      const oldestExact = arraysEqual(dl7.getActiveLayer().pixels, checkpoints[expectedOldestIdx]);
      for (let i = 0; i < kept; i++) hl7.redo();
      const finalExact = arraysEqual(dl7.getActiveLayer().pixels, finalSnap);
      // Deleted layer charged to budget: 512x512x4 = 1 MB > 300 KB -> must charge & stay under budget or drop!
      const dl7b = new Doc.PainterDocument(256, 256, { initialLayers: 2 }); // 256 KB per layer
      const hl7b = new H.HistoryManager(dl7b, { budgetBytes: 512 * 1024 });
      hl7b.deleteActiveLayer();
      const delCharged = hl7b.totalBytes >= 256 * 1024;
      check('L7', '40 strokes under 300KB budget drop oldest, keep exact undo/redo, charge deleted layer',
        dropped > 0 && kept > 0 && underBudget && oldestExact && finalExact && delCharged,
        `kept=${kept}, dropped=${dropped}, bytes=${(hl7.totalBytes / 1024).toFixed(0)}KB, oldestExact=${oldestExact}, finalExact=${finalExact}, delCharged=${delCharged}`);

      // LM-Refuse: hidden and locked layers refuse paint/erase/clear and add 0 history
      const dlR = new Doc.PainterDocument(64, 64, { initialLayers: 1 });
      const hlR = new H.HistoryManager(dlR);
      dlR.layers[0].locked = true;
      const rLockP = hlR.checkEditPermission('paint');
      const rLockC = hlR.clearActiveLayer();
      dlR.layers[0].locked = false;
      dlR.layers[0].visible = false;
      const rHidP = hlR.checkEditPermission('paint');
      const rHidC = hlR.clearActiveLayer();
      check('LM-Refuse', 'Hidden and locked layers refuse paint/clear with reason and 0 history added',
        !rLockP.ok && !rLockC.ok && !rHidP.ok && !rHidC.ok && hlR.undoStack.length === 0,
        `lock="${rLockP.reason}", hidden="${rHidP.reason}"`);

      // LM-AlphaLock: recolour alpha 0, 128, 255 preserving alpha; erasing does nothing
      const dlA = new Doc.PainterDocument(16, 16, { initialLayers: 1 });
      const pA = dlA.layers[0].pixels;
      // Pixel (4,4): alpha 0; (5,4): alpha 128 red (64,0,0,128); (6,4): alpha 255 red (255,0,0,255)
      pA[(4 * 16 + 5) * 4] = 64; pA[(4 * 16 + 5) * 4 + 3] = 128;
      pA[(4 * 16 + 6) * 4] = 255; pA[(4 * 16 + 6) * 4 + 3] = 255;
      dlA.layers[0].alphaLock = true;
      dlA.beginStroke({ color: { r: 0, g: 1, b: 0 }, opacity: 1.0, erase: false, blend: 'max' });
      dlA.stampMaskRound(5.5, 4.5, 4, 1.0, 1.0);
      dlA.commitStroke();
      const a0 = pA[(4 * 16 + 4) * 4 + 3];
      const pHalf = [pA[(4 * 16 + 5) * 4], pA[(4 * 16 + 5) * 4 + 1], pA[(4 * 16 + 5) * 4 + 3]];
      const pFull = [pA[(4 * 16 + 6) * 4], pA[(4 * 16 + 6) * 4 + 1], pA[(4 * 16 + 6) * 4 + 3]];
      // Attempt erase under alpha lock -> pixels unchanged
      const beforeErase = new Uint8ClampedArray(pA);
      dlA.beginStroke({ erase: true, opacity: 1.0, blend: 'max' });
      dlA.stampMaskRound(5.5, 4.5, 4, 1.0, 1.0);
      dlA.commitStroke();
      const eraseNoop = arraysEqual(pA, beforeErase);
      check('LM-AlphaLock', 'Alpha lock recolours without changing alpha 0/128/255; erasing does nothing',
        a0 === 0 && pHalf[2] === 128 && pHalf[1] >= 126 && pFull[2] === 255 && pFull[1] === 255 && eraseNoop,
        `a0=${a0}, half=[${pHalf.join(',')}], full=[${pFull.join(',')}], eraseNoop=${eraseNoop}`);

      // LM-ImportExport: import transparent image & oversized image; export PNG on paper & transparent (white stays opaque white!)
      const dlIE = new Doc.PainterDocument(120, 80, { initialLayers: 1 });
      const hlIE = new H.HistoryManager(dlIE);
      // Create a 40x20 source canvas with left half transparent, middle 40% black, right half opaque white
      const srcC = document.createElement('canvas');
      srcC.width = 40; srcC.height = 20;
      const sc = srcC.getContext('2d');
      sc.fillStyle = 'rgba(0,0,0,0.4)'; sc.fillRect(10, 0, 10, 20);
      sc.fillStyle = 'rgba(255,255,255,1)'; sc.fillRect(20, 0, 20, 20);
      const impLay = hlIE.importImageAsLayer(srcC, 'Sketch');
      // Also test oversized image (400x200 into 120x80 -> scaled proportionally to 120x60!)
      const bigC = document.createElement('canvas');
      bigC.width = 400; bigC.height = 200;
      bigC.getContext('2d').fillStyle = '#00ff00'; bigC.getContext('2d').fillRect(0, 0, 400, 200);
      const bigLay = hlIE.importImageAsLayer(bigC, 'Oversized');
      const scaledTopBlank = bigLay.pixels[(2 * 120 + 60) * 4 + 3] === 0; // letterboxed top bar
      const scaledMidGreen = bigLay.pixels[(40 * 120 + 60) * 4 + 1] === 255;
      hlIE.undo(); // remove Oversized in 1 undo step, leaving Sketch

      app.replaceDocument(dlIE, hlIE);
      const transBlob = await app.exportPngBlob(false);
      const paperBlob = await app.exportPngBlob(true);
      const transBmp = await createImageBitmap(transBlob);
      const tc = document.createElement('canvas'); tc.width = 120; tc.height = 80;
      tc.getContext('2d').drawImage(transBmp, 0, 0);
      const tData = tc.getContext('2d').getImageData(0, 0, 120, 80).data;
      // Centered 40x20 sits at x=[40..80), y=[30..50)
      const emptyPx = tData[(5 * 120 + 5) * 4 + 3];             // empty -> 0
      const partialPx = tData[(40 * 120 + 55) * 4 + 3];         // 40% black -> ~102
      const whiteOff = (40 * 120 + 70) * 4;                     // painted white -> (255,255,255,255)
      const whiteOk = tData[whiteOff] === 255 && tData[whiteOff + 1] === 255 && tData[whiteOff + 2] === 255 && tData[whiteOff + 3] === 255;
      const paperBmp = await createImageBitmap(paperBlob);
      const pc = document.createElement('canvas'); pc.width = 120; pc.height = 80;
      pc.getContext('2d').drawImage(paperBmp, 0, 0);
      const paperCornerA = pc.getContext('2d').getImageData(5, 5, 1, 1).data[3];
      check('LM-ImportExport', 'Import preserves transparency & scales oversized; PNG transparent keeps opaque white',
        scaledTopBlank && scaledMidGreen && emptyPx === 0 && Math.abs(partialPx - 102) <= 2 && whiteOk && paperCornerA === 255 && impLay !== null,
        `emptyA=${emptyPx}, partialA=${partialPx}, whiteOk=${whiteOk}, paperA=${paperCornerA}, scaledOk=${scaledTopBlank && scaledMidGreen}`);

      // PF6: Compose 256x256 of 3 layers + long diagonal stroke commit on 2048x2048
      const dPf6 = new Doc.PainterDocument(2048, 2048, { initialLayers: 3 });
      const hPf6 = new H.HistoryManager(dPf6);
      // Put some paint on bottom 2 layers so compositing loop does real work
      dPf6.layers[0].pixels.fill(128, 0, 2048 * 256 * 4);
      dPf6.layers[1].opacity = 0.6;
      dPf6.layers[1].pixels.fill(100, 0, 2048 * 256 * 4);
      const tmp256 = app.docCtx.createImageData(256, 256);
      dPf6.composeToImageData(tmp256, 0, 0, 256, 256, true); // warmup
      const tComp0 = performance.now();
      for (let i = 0; i < 10; i++) dPf6.composeToImageData(tmp256, 0, 0, 256, 256, true);
      const comp256Ms = (performance.now() - tComp0) / 10;

      // Warmup + timed long diagonal stroke commit (including tile undo capture!)
      for (let pass = 0; pass < 2; pass++) {
        dPf6.beginStroke({ color: { r: 0.1, g: 0.1, b: 0.1 }, opacity: 0.9, blend: 'max' });
        for (let i = 0; i <= 300; i++) {
          const t = i / 300;
          dPf6.stampMaskRound(100 + t * 1800, 100 + t * 1800, 8, 1.0, 1.0);
        }
        if (pass === 0) {
          hPf6.commitActiveStroke();
        } else {
          const tCom0 = performance.now();
          const ci = hPf6.commitActiveStroke();
          const comMs = performance.now() - tCom0;
          check('PF6', '3-layer 256x256 compose & 2048x2048 diagonal commit+undo within budget',
            comp256Ms < 10 && comMs < 20,
            `compose256=${comp256Ms.toFixed(2)}ms, diagCommit+Undo=${comMs.toFixed(2)}ms (${ci.tilesCommitted} tiles, ${(ci.undoBytes / 1024).toFixed(0)}KB)`);
        }
      }

      // Restore original doc cleanly
      app.replaceDocument(origDoc, origHist);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.renderViewFull();
    }

    // PF7 at end on restored 4000x3000 doc
    {
      const smallDocRect = { x: 1800, y: 1300, w: 128, h: 128 };
      app.renderViewDirtyDocRect(smallDocRect);
      display.ctx.getImageData(0, 0, 1, 1);
      const n = 10;
      const tSmall0 = performance.now();
      for (let i = 0; i < n; i++) { app.renderViewDirtyDocRect(smallDocRect); display.ctx.getImageData(0, 0, 1, 1); }
      const smallMs = (performance.now() - tSmall0) / n;
      const tFull0 = performance.now();
      for (let i = 0; i < n; i++) { app.renderViewFull(); display.ctx.getImageData(0, 0, 1, 1); }
      const fullMs = (performance.now() - tFull0) / n;
      check('PF7', 'Clipped dirty view redraw vs full view redraw (with 1px sync readback)',
        smallMs < 15 && fullMs < 40, `smallDirty=${smallMs.toFixed(2)}ms vs fullView=${fullMs.toFixed(2)}ms`);
    }

    const passed = results.filter(r => r.pass).length;
    const report = { done: true, stage: 'stage-2-step-6', passed, total: results.length, results };
    global.__selftest = report;

    const overlay = document.getElementById('selftest-overlay');
    if (overlay) {
      overlay.style.display = 'block';
      overlay.textContent = `SELFTEST ${passed}/${results.length}\n` +
        results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    }
    console.log(`SELFTEST ${passed}/${results.length} ` + results.map(r => `${r.id}:${r.pass ? 'OK' : 'FAIL'}`).join(' '));
  }

  if (shouldRun()) {
    requestAnimationFrame(function () {
      runChecks().catch(function (err) {
        console.error('SELFTEST ERROR:', err);
        global.__selftest = { done: true, passed: 0, total: 1, results: [{ id: 'ERR', name: 'Uncaught error', pass: false, detail: String(err) }] };
      });
    });
  }
})(window);
